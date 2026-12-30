"""Prepare hiking relief and linework offline from cached public data."""
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys

import numpy as np
from PIL import ImageColor
import rasterio
from rasterio.warp import transform_bounds, reproject, Resampling
import shapefile
from shapely.geometry import Polygon, box, shape, mapping
import yaml

from places import refresh_places
from terrain_svg import write_background
from terrain_tiles import build_tiles
from atlas_coverage import coverage_bounds
from river import river_wash

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / '.atlas-cache'
CACHE.mkdir(exist_ok=True)
palette = json.loads((ROOT / 'data/shared/colors/hiking.json').read_text())


def color(role):
    return np.array(ImageColor.getrgb(palette['pigments'][palette['roles'][role]]), np.float32)


def download(url):
    filename = hashlib.sha256(url.encode()).hexdigest() + Path(url.split('?')[0]).suffix
    path = CACHE / filename
    if not path.exists():
        if url.startswith('https://copernicus-dem-90m.s3.amazonaws.com/'):
            url = url.replace('.s3.amazonaws.com/', '.s3.eu-central-1.amazonaws.com/')
        tmp = path.with_suffix('.part')
        subprocess.run(['curl', '-fsSL', '--retry', '3', '-o', tmp, url], check=True)
        tmp.replace(path)
    return path


def tiles(bounds, regional=False):
    west, south, east, north = bounds
    for lat in range(math.floor(south), math.ceil(north)):
        for lon in range(math.floor(west), math.ceil(east)):
            y = f"{'N' if lat >= 0 else 'S'}{abs(lat):02}"
            x = f"{'E' if lon >= 0 else 'W'}{abs(lon):03}"
            size, code = (90, 30) if regional else (30, 10)
            name = f'Copernicus_DSM_COG_{code}_{y}_00_{x}_00_DEM'
            yield download(f'https://copernicus-dem-{size}m.s3.amazonaws.com/{name}/{name}.tif')


def elevation_grid(bounds, paths, width=4096, regional=False):
    projected = transform_bounds('EPSG:4326', 'EPSG:3857', *bounds)
    dx, dy = projected[2]-projected[0], projected[3]-projected[1]
    resolution = (max(dx, dy) if regional else dx)/width
    w, h = round(dx/resolution), round(dy/resolution)
    transform = rasterio.transform.from_bounds(*projected, w, h)
    elevation = np.zeros((h, w), 'float32')
    for path in paths:
        with rasterio.open(path) as src:
            reproject(rasterio.band(src, 1), elevation, dst_transform=transform,
                      dst_crs='EPSG:3857', resampling=Resampling.bilinear, init_dest_nodata=False)
    metres = transform.a * math.cos(math.radians((bounds[1]+bounds[3])/2))
    return elevation, transform, metres


def vectors(spec):
    clip = box(*spec['bounds'])
    focus = Polygon(spec['boundary']).buffer(0) if spec.get('boundary') else clip
    features = []
    for kind, url in spec['vectors'].items():
        path = download(url)
        if path.suffix == '.zip':
            reader = shapefile.Reader(str(path))
            lines = ((r.shape.__geo_interface__, r.record.FULLNAME) for r in reader.iterShapeRecords(bbox=clip.bounds)
                     if r.record.FULLNAME and r.record.MTFCC in ('S1100','S1200','S1400'))
        else:
            data = json.loads(path.read_text())
            if data.get('exceededTransferLimit'):
                raise ValueError(f'Incomplete vector response for {kind}')
            lines = ((f['geometry'], f['properties'].get('name')) for f in data['features'])
        for line, name in lines:
            part = shape(line).intersection(clip).simplify(.000055)
            if not part.is_empty and part.geom_type in ('MultiLineString','LineString'):
                pieces = [(kind, part)]
                if kind == 'road' and spec.get('boundary'):
                    outside = 'approach' if name in spec.get('approachRoads', []) else 'context'
                    pieces = [('road', part.intersection(focus)), (outside, part.difference(focus))]
                for role, piece in pieces:
                    if not piece.is_empty and piece.geom_type in ('LineString', 'MultiLineString'):
                        features.append(dict(type='Feature', properties=dict(kind=role), geometry=mapping(piece)))
    return features


def regional_vectors(spec, bounds):
    from shapely.ops import unary_union, linemerge
    outside = box(*bounds).difference(box(*spec['bounds']))
    result = []

    def extend(kind, lines):
        if not lines:
            return
        merged = unary_union(lines)
        if merged.geom_type == 'MultiLineString':
            merged = linemerge(merged)
        part = merged.intersection(outside).simplify(.0008)
        if not part.is_empty:
            result.append(dict(type='Feature', properties=dict(kind=kind), geometry=mapping(part)))

    if spec.get('regionalRiver'):
        lines = []
        url = spec['regionalRiver']
        while True:
            page = json.loads(download(url).read_text())
            if not page.get('features'):
                raise ValueError('Missing regional river geometry')
            lines.extend(shape(f['geometry']) for f in page['features'])
            if not page.get('exceededTransferLimit'):
                break
            url = spec['regionalRiver'] + '&resultOffset=' + str(len(lines))
        extend('regionalRiver', lines)
    if spec.get('approachRoads') and spec['vectors']['road'].endswith('.zip'):
        with shapefile.Reader(str(download(spec['vectors']['road']))) as roads:
            extend('approach', [shape(r.shape.__geo_interface__) for r in roads.iterShapeRecords(bbox=bounds)
                                if r.record.FULLNAME in spec['approachRoads']])
    return result


def prepare(project, args):
    out = project/'map'
    geography = out/'geography.geojson'
    recipe = out/'map.yaml'
    if not recipe.exists():
        return
    config = yaml.safe_load(recipe.read_text())
    if 'preparation' not in config:
        return
    spec = config['preparation']
    data = json.loads(geography.read_text())
    features = data.pop('features')
    places = [f for f in features if f['geometry']['type'] == 'Point']
    areas = [f for f in features if f['geometry']['type'] == 'Polygon']
    lines = [f for f in features if f['geometry']['type'] in ('LineString', 'MultiLineString')
             and not f['properties'].get('regional')]
    spec['boundary'] = next(f['geometry']['coordinates'][0] for f in areas
                            if f['properties'].get('id') == spec['mask'])
    spec['overview'] = dict(spec['overview'], washes=[f for f in areas if f['properties']['kind'] == 'wash'])
    if '--region-only' not in args:
        sources = list(map(download, spec['elevationSources']))
        context = list(tiles(spec['bounds']))
        if spec.get('gnis'):
            places = refresh_places(download(spec['gnis']), spec['bounds'], sources+context, places)
    if '--places-only' in args:
        features = places+[f for f in features if f['geometry']['type'] != 'Point']
    else:
        view = yaml.safe_load((project/(project.name+'.yaml')).read_text()).get('view', {})
        config['bounds'] = view.get('bounds', config['extent'])
        bounds = coverage_bounds(config, spec['bounds'])
        write_background(out, bounds, *elevation_grid(bounds, tiles(bounds, regional=True), regional=True), color)
        regional = regional_vectors(spec, bounds)
        for feature in regional:
            feature['properties']['regional'] = True
        if '--region-only' not in args:
            lines = vectors(spec)
            if spec['overview'].get('northBankWash'):
                elevation, _, _ = elevation_grid(spec['bounds'], context, width=2836)
                data['riverWash'] = river_wash(lines, spec['bounds'], elevation)
            write_background(out, spec['bounds'], *elevation_grid(spec['bounds'], context+sources), color, spec)
            build_tiles(spec, out, sources, context, color)
        features = places+areas+lines+regional

    def encode(item):
        return json.dumps(item, ensure_ascii=False, separators=(',', ':'))
    geography.write_text(encode(data)[:-1]+',\n"features":[\n'+',\n'.join(map(encode, features))+'\n]}\n')


if __name__ == '__main__':
    args = sys.argv[1:]
    projects = [arg for arg in args if not arg.startswith('--')]
    for project in sorted((ROOT/'data/projects').iterdir()):
        if not projects or project.name in projects:
            prepare(project, args)
