"""Prepare hiking relief and linework offline from cached public data."""
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys

import numpy as np
from PIL import Image, ImageColor
import rasterio
from rasterio.features import rasterize
from rasterio.warp import transform_bounds, reproject, Resampling
from scipy.ndimage import gaussian_filter as smooth
import shapefile
from shapely.geometry import Polygon, box, shape, mapping
import yaml
from relief import overview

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
        tmp = path.with_suffix('.part')
        subprocess.run(['curl', '-fsSL', '--retry', '3', '-o', tmp, url], check=True)
        tmp.replace(path)
    return path


def tiles(bounds, step):
    west, south, east, north = bounds
    for lat in range(math.floor(south / step)*step, math.ceil(north), step):
        for lon in range(math.floor(west / step)*step, math.ceil(east), step):
            y = f"{'N' if lat >= 0 else 'S'}{abs(lat):02}"
            x = f"{'E' if lon >= 0 else 'W'}{abs(lon):03}"
            if step == 1:
                name = f'Copernicus_DSM_COG_10_{y}_00_{x}_00_DEM'
                yield download(f'https://copernicus-dem-30m.s3.amazonaws.com/{name}/{name}.tif')
            else:
                yield download(f'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{y}{x}_Map.tif')


def terrain(spec, out, inset=None, wide=False):
    bounds = spec['bounds']
    projected = transform_bounds('EPSG:4326', 'EPSG:3857', *bounds)
    w = 4096 if inset is None else round((projected[2]-projected[0])/6)
    if wide:
        w = 2800
    h = round(w * (projected[3]-projected[1]) / (projected[2]-projected[0]))
    transform = rasterio.transform.from_bounds(*projected, w, h)
    elevation = np.zeros((h, w), 'float32')
    cover = np.zeros((h, w), 'uint8')
    for step, grid, method in [(1, elevation, Resampling.bilinear), (3, cover, Resampling.nearest)]:
        paths = [download(spec['dem'])] if step == 1 and inset is not None else tiles(bounds, step)
        for path in paths:
            with rasterio.open(path) as src:
                reproject(rasterio.band(src, 1), grid, dst_transform=transform,
                          dst_crs='EPSG:3857', resampling=method, init_dest_nodata=False)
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
        tints[code] = color(role)
    paper = color('paper')
    metres = transform.a * math.cos(math.radians((bounds[1]+bounds[3])/2))
    if wide:
        image = overview(elevation, metres, transform, mask, cover, tints, color, spec.get('overview', {}))
        image.save(out/'overview.webp', lossless=True)
        return
    level, radius = ('detail', 2) if inset is None else (f'inset-{inset}', 3)
    # Combine fine ridges with broad slopes, illuminated from upper left.
    shade = np.zeros_like(elevation)
    for sigma, strength in [(min(radius*.35, 1.3), .68), (min(radius*1.8, 7), .55)]:
        dy, dx = np.gradient(smooth(elevation, sigma), metres)
        shade += strength * (dx+dy-.35*(dx*dx+dy*dy)) / np.sqrt(1+dx*dx+dy*dy)
    relief = np.tanh(shade*2.4)
    rgb = np.empty((h,w,3), 'uint8')
    focus = smooth(mask.astype('float32'), 1.2)
    # Feather the outer edge into the same paper as the Leaflet canvas.
    edge = np.minimum(np.arange(w), np.arange(w)[::-1])[None,:]
    vertical = np.minimum(np.arange(h), np.arange(h)[::-1])[:,None]
    fade = np.clip(np.minimum(edge,vertical).astype('float32') / 240, 0, 1)
    if inset is not None:
        # Antialiased 40 m form lines, suppressed on steep cliffs.
        dy, dx = np.gradient(elevation)
        grad = np.hypot(dx, dy).clip(.5, 12)
        contours = np.clip(1-abs((elevation+20)%40-20)/grad,0,1)*focus
    for i in range(3):
        pigment = smooth(tints[:,i][cover], radius)
        if 'woodlandElevation' in spec:
            low, high = spec['woodlandElevation']
            blend = np.clip((elevation-low)/(high-low),0,1) * (cover != 80)
            pigment += blend * ((color('shrub')[i]+color('forest')[i])*.5-pigment)
        value = (pigment-paper[i]) * (.035+.46*focus)
        value += relief * np.where(relief > 0, 25, 65).astype('float32') * (.28+.72*focus)
        if inset is not None:
            value -= contours * 22
        rgb[:,:,i] = np.clip(paper[i]+(fade if inset is None else 1)*value,0,255)
    image = Image.fromarray(rgb)
    if inset is not None:
        image.putalpha(Image.fromarray((fade*255).astype('uint8')))
    image.save(out/f'{level}.webp', quality=91)


def vectors(spec, out):
    clip = box(*spec['bounds'])
    focus = Polygon(spec['boundary']).buffer(0) if spec.get('boundary') else clip
    features = []
    for kind, url in spec['vectors'].items():
        path = download(url)
        if path.suffix == '.zip':
            reader = shapefile.Reader(str(path))
            lines = (r.shape.__geo_interface__ for r in reader.iterShapeRecords(bbox=clip.bounds)
                     if r.record.FULLNAME and r.record.MTFCC in ('S1100','S1200','S1400'))
        else:
            data = json.loads(path.read_text())
            if data.get('exceededTransferLimit'):
                raise ValueError(f'Incomplete vector response for {kind}')
            lines = (f['geometry'] for f in data['features'])
        for line in lines:
            part = shape(line).intersection(clip).simplify(.000055)
            if not part.is_empty and part.geom_type in ('MultiLineString','LineString'):
                pieces = [(kind, part)]
                if kind == 'road' and spec.get('boundary'):
                    pieces = [('road', part.intersection(focus)), ('context', part.difference(focus))]
                for role, piece in pieces:
                    if not piece.is_empty and piece.geom_type in ('LineString', 'MultiLineString'):
                        features.append(dict(type='Feature', properties=dict(kind=role), geometry=mapping(piece)))
    (out/'lines.geojson').write_text(json.dumps(dict(type='FeatureCollection', features=features), separators=(',',':')))


for config in sorted((ROOT/'data/projects').glob('*/maps/terrain.yaml')):
    if sys.argv[1:] and config.parents[1].name not in sys.argv[1:]:
        continue
    spec = yaml.safe_load(config.read_text())
    out = config.parent/'atlas'
    out.mkdir(exist_ok=True)
    if spec.get('mask'):
        regions = yaml.safe_load((config.parent/'regions.yaml').read_text())['regions']
        spec['boundary'] = next(r['boundary'] for r in regions if r['id'] == spec['mask'])
    vectors(spec, out)
    wide = spec.get('overview', {})
    if wide.get('washes'):
        wide['washes'] = json.loads((config.parent/wide['washes']).read_text())['features']
    terrain(spec, out, wide=True)
    terrain(spec, out)
    for index, inset in enumerate(spec.get('insets', [])):
        terrain({**spec, **inset}, out, index)
