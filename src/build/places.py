"""Build local geographic candidates from USGS Domestic Names and elevation tiles."""
import csv
import io
import math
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


def refresh_places(archive, bounds, paths, existing):
    """Resolve duplicate GNIS candidates once, before publishing editable geography."""
    features = sorted(candidates(archive, bounds), key=lambda f: f['id'])
    if not features:
        raise ValueError('No GNIS features in terrain bounds')
    elevations(features, paths)
    authored = [p for p in existing if 'featureClass' not in p['properties']]

    names_by_id = {p['id']: p['properties']['name'] for p in existing}

    def key(text):
        if isinstance(text, dict):
            text = text['en']
        return ' '.join(text.lower().split())

    def matches(point, candidate):
        if point['id'] == candidate['id']:
            return True
        props = point['properties']
        names = [props['name'], props.get('label', {}).get('short', '')]
        if key(candidate['properties']['name']) not in map(key, names):
            return False
        x, y = candidate['geometry']['coordinates']
        lon, lat = point['geometry']['coordinates']
        km = 111*math.hypot((x-lon)*math.cos(math.radians(lat)), y-lat)
        return km <= (40 if props['kind'] == 'range' else 5)

    result = list(authored)
    for feature in features:
        if any(matches(p, feature) for p in authored):
            continue
        props = feature['properties']
        old = names_by_id.get(feature['id'])
        if isinstance(old, dict) and old['en'] == props['name']:
            props['name'] = old
        kind = props.pop('preset')
        feature['properties'] = dict(kind=kind, **props, priority=3)
        if kind != 'peak':
            feature['properties']['zoom'] = {'min': 12}
        result.append(feature)
    return result
