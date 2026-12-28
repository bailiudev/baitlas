"""Prepare hiking relief and linework offline from cached public data."""
import hashlib
import json
import math
from itertools import chain
from pathlib import Path
import subprocess
import sys

import numpy as np
from PIL import Image, ImageColor
import rasterio
from rasterio.features import rasterize
from rasterio.warp import transform_bounds, reproject, Resampling
import shapefile
from shapely.geometry import Polygon, box, shape, mapping
import yaml

from places import write_places
from relief import contours, shading, stepped_relief, write_inset_contours, write_inset_facets
from atlas_coverage import coverage_bounds, regional_relief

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


def tiles(bounds, step, regional=False):
    west, south, east, north = bounds
    for lat in range(math.floor(south / step)*step, math.ceil(north), step):
        for lon in range(math.floor(west / step)*step, math.ceil(east), step):
            y = f"{'N' if lat >= 0 else 'S'}{abs(lat):02}"
            x = f"{'E' if lon >= 0 else 'W'}{abs(lon):03}"
            if step == 1:
                size, code = (90, 30) if regional else (30, 10)
                name = f'Copernicus_DSM_COG_{code}_{y}_00_{x}_00_DEM'
                yield download(f'https://copernicus-dem-{size}m.s3.amazonaws.com/{name}/{name}.tif')
            else:
                yield download(f'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{y}{x}_Map.tif')


def terrain(spec, out, inset=None, wide=False):
    bounds = spec['bounds']
    projected = transform_bounds('EPSG:4326', 'EPSG:3857', *bounds)
    w = 4096 if inset is None else round((projected[2]-projected[0])/6)
    if wide:
        w = 2836
    h = round(w * (projected[3]-projected[1]) / (projected[2]-projected[0]))
    transform = rasterio.transform.from_bounds(*projected, w, h)
    elevation = np.zeros((h, w), 'float32')
    cover = np.zeros((h, w), 'uint8')
    style = spec.get('overview', {})
    sources = [(1, elevation, Resampling.bilinear)]
    if not style.get('washes'):
        sources.append((3, cover, Resampling.nearest))
    for step, grid, method in sources:
        paths = [download(spec['dem'])] if step == 1 and inset is not None else tiles(bounds, step)
        for path in paths:
            with rasterio.open(path) as src:
                reproject(rasterio.band(src, 1), grid, dst_transform=transform,
                          dst_crs='EPSG:3857', resampling=method, init_dest_nodata=False)
    if wide and style.get('northBankWash'):
        from river import river_wash
        lines = out/'lines.geojson'
        data = json.loads(lines.read_text())
        data['riverWash'] = river_wash(data['features'], bounds, elevation)
        lines.write_text(json.dumps(data, separators=(',', ':')))
    if wide:
        return
    mask = np.ones_like(cover)
    if spec.get('boundary'):
        ring = spec['boundary']
        from rasterio.warp import transform_geom
        polygon = transform_geom('EPSG:4326', 'EPSG:3857', {'type':'Polygon','coordinates':[ring]})
        mask = rasterize([polygon], out_shape=cover.shape, transform=transform)
    classes = {10:'forest', 20:'shrub', 30:'grass', 40:'grass', 50:'rock',
               60:'rock', 70:'ice', 80:'river', 90:'wetland', 95:'forest', 100:'grass',
               **spec.get('cover', {})}
    tints = np.tile(color('rock'), (256, 1))
    for code, role in classes.items():
        tints[int(code)] = color(role)
    metres = transform.a * math.cos(math.radians((bounds[1]+bounds[3])/2))
    image = stepped_relief(elevation, metres, transform, mask, cover, tints, color,
                          style, inset=inset is not None)
    level = 'detail' if inset is None else f'inset-{inset}'
    image.save(out/f'{level}.webp', quality=98)
    if inset is None:
        # Derive the overview from the same shaded surface as the detail view.
        image.resize((1220, round(1220*h/w)), Image.Resampling.LANCZOS).save(
            out/'overview.webp', quality=98)
        contours(elevation, metres).save(out/'contours-detail.webp', lossless=True)
    else:
        bands = shading(elevation, metres, facets=True)
        write_inset_facets(bands, out/f'facets-{level}.svg', style.get('shadowStrength', .8))
        write_inset_contours(elevation, out/f'contours-{level}.svg')


def vectors(spec, out):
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
    (out/'lines.geojson').write_text(json.dumps(dict(type='FeatureCollection', features=features), separators=(',',':')))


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


for config in sorted((ROOT/'data').glob('projects/*/base/config.yaml')):
    projects = [arg for arg in sys.argv[1:] if arg not in ('--region-only', '--places-only')]
    if projects and config.parents[1].name not in projects:
        continue
    spec = yaml.safe_load(config.read_text()).get('terrain')
    if not spec:
        continue
    out = config.parent/'atlas'
    out.mkdir(exist_ok=True)
    if spec.get('gnis') and '--region-only' not in sys.argv:
        dems = dict.fromkeys(item['dem'] for item in spec.get('insets', []))
        paths = chain(map(download, dems), tiles(spec['bounds'], 1))
        write_places(download(spec['gnis']), spec['bounds'], paths, out/'places.geojson')
    if '--places-only' in sys.argv:
        continue
    if spec.get('mask'):
        regions = json.loads((config.parent/'regions.geojson').read_text())['features']
        spec['boundary'] = next(r['geometry']['coordinates'][0] for r in regions if r['properties']['id'] == spec['mask'])
    bounds = coverage_bounds(yaml.safe_load((config.parents[1]/'project.yaml').read_text())['view'], spec['bounds'])
    regional_relief(bounds, tiles(bounds, 1, regional=True), out, spec.get('overview', {}), color)
    region = dict(bounds=bounds, features=regional_vectors(spec, bounds))
    (out/'region.json').write_text(json.dumps(region, separators=(',', ':'))+'\n')
    if '--region-only' in sys.argv:
        continue
    vectors(spec, out)
    wide = spec.get('overview', {})
    if wide.get('washes'):
        wide['washes'] = json.loads((config.parent/wide['washes']).read_text())['features']
    if wide.get('northBankWash'):
        terrain(spec, out, wide=True)
    terrain(spec, out)
    for index, inset in enumerate(spec.get('insets', [])):
        terrain({**spec, **inset}, out, index)
