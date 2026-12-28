"""Build local geographic candidates from USGS Domestic Names and elevation tiles."""
import csv
import io
import json
from zipfile import ZipFile

import rasterio
from rasterio.windows import Window


KINDS = {
    'Summit': 'peak', 'Gap': 'terrain', 'Valley': 'terrain', 'Ridge': 'terrain',
    'Cliff': 'terrain', 'Flat': 'terrain', 'Basin': 'terrain', 'Range': 'terrain',
    'Pillar': 'landmark', 'Arch': 'landmark', 'Falls': 'landmark',
}


def candidates(archive, bounds):
    west, south, east, north = bounds
    with ZipFile(archive) as source:
        [table] = [name for name in source.namelist() if name.endswith('.txt')]
        with source.open(table) as raw:
            for row in csv.DictReader(io.TextIOWrapper(raw, encoding='utf-8-sig'), delimiter='|'):
                kind, name = row['feature_class'], row['feature_name']
                if kind not in KINDS or '(historical)' in name:
                    continue
                x, y = float(row['prim_long_dec']), float(row['prim_lat_dec'])
                if west <= x <= east and south <= y <= north:
                    yield dict(type='Feature', id='gnis-'+row['feature_id'],
                               properties=dict(name=name, featureClass=kind, preset=KINDS[kind]),
                               geometry=dict(type='Point', coordinates=[x, y]))


def elevations(features, paths):
    # Prefer the finer 3DEP sources. Sample a small neighborhood because
    # gazetteer coordinates need not fall on the highest raster cell.
    pending = [f for f in features if f['properties']['preset'] == 'peak']
    for path in paths:
        with rasterio.open(path) as dem:
            for feature in pending:
                y, x = dem.index(*feature['geometry']['coordinates'])
                if not (0 <= x < dem.width and 0 <= y < dem.height):
                    continue
                radius = round(0.00045 / dem.res[0])
                cells = dem.read(1, window=Window(x-radius, y-radius, 2*radius+1, 2*radius+1), masked=True)
                if cells.count():
                    feature['properties']['elevationFt'] = round(float(cells.max()) / 0.3048)
        pending = [f for f in pending if 'elevationFt' not in f['properties']]
        if not pending:
            return
    if pending:
        raise ValueError('Missing summit elevations for ' + str([f['id'] for f in pending]))


def write_places(archive, bounds, paths, out):
    features = sorted(candidates(archive, bounds), key=lambda f: f['id'])
    if not features:
        raise ValueError('No GNIS features in terrain bounds')
    elevations(features, paths)
    rows = [json.dumps(f, ensure_ascii=False, separators=(',', ':')) for f in features]
    out.write_text('{"type":"FeatureCollection","features":[\n' + ',\n'.join(rows) + '\n]}\n')
