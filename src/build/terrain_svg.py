"""Write editable relief sheets. Coordinates within an XYZ sheet are in child tiles."""
import math

import rasterio
from rasterio.warp import transform_geom
from shapely.affinity import affine_transform
from shapely.geometry import box, shape

from relief import shading, contours, facets

RADIUS = math.pi * 6378137
NS = 'http://www.w3.org/2000/svg'


def paint(color, role):
    return '#%02x%02x%02x' % tuple(color(role).astype(int))


def surface(spec, color, transform, width, height):
    """Clip the shared land washes to the artwork, with bleed at tile edges."""
    a, b, c, d, e, f = list(~transform)[:6]
    frame = box(-16, -16, width+16, height+16)

    def cut(geo):
        polygon = shape(transform_geom('EPSG:4326', 'EPSG:3857', geo)).buffer(0)
        return affine_transform(polygon, [a, b, d, e, c, f]).intersection(frame)

    def rect(fill):
        return f'<rect x="-16" y="-16" width="{width+32}" height="{height+32}" fill="{fill}"/>\n'

    def path(polygon, fill):
        if polygon.is_empty:
            return ''
        if polygon.geom_type != 'Polygon':
            return ''.join(path(p, fill) for p in getattr(polygon, 'geoms', []))
        rings = [polygon.exterior, *polygon.interiors]
        lines = ''.join('M'+' '.join(f'{x:.2f},{y:.2f}' for x, y in ring.coords[:-1])+'Z' for ring in rings)
        return f'<path fill="{fill}" fill-rule="evenodd" d="{lines}"/>\n'

    park = cut(dict(type='Polygon', coordinates=[spec['boundary']]))
    paper = paint(color, 'exteriorPaper')
    if park.is_empty:
        return rect(paper)
    style = spec['overview']
    body = rect(paint(color, style['ground']))
    for feature in style['washes']:
        area = cut(feature['geometry'])
        fill = paint(color, feature['properties']['role'])
        body = rect(fill) if area.covers(frame) else body+path(area, fill)
    return body+path(frame.difference(park), paper)


def write_background(out, bounds, elevation, transform, metres, color, spec=None):
    h, w = elevation.shape
    name = 'core' if spec else 'region'
    style = spec['overview'] if spec else {}
    paper = paint(color, 'exteriorPaper')
    shade = facets(shading(elevation, metres), style.get('shadowStrength', .8))
    if spec:
        body = surface(spec, color, transform, w, h)+shade
        for i in range(32):
            u = .062*(i+.5)/32
            body += (f'<path fill="{paper}" fill-opacity="{1/(1+i):.7f}" fill-rule="evenodd" '
                     f'd="M0 0H{w}V{h}H0Z M{w*u:.2f} {h*u:.2f}H{w*(1-u):.2f}V{h*(1-u):.2f}H{w*u:.2f}Z"/>\n')
        body += contours(elevation, tile=False)
        attrs = 'data-detail-zoom="11" data-quality="98"'
    else:
        body = f'<rect width="{w}" height="{h}" fill="{paper}"/>\n'
        body += shade
        attrs = 'data-quality="84"'
    # Smallest XYZ parent containing the entire cropped background.
    for z in range(22, -1, -1):
        size = 2*RADIUS/(2**z)
        x, y = int((transform.c+RADIUS)/size), int((RADIUS-transform.f)/size)
        if transform.c+w*transform.a <= (x+1)*size-RADIUS and transform.f+h*transform.e >= RADIUS-(y+1)*size:
            break
    extent = ' '.join(map(str, bounds))
    (out/f'{z}-{x}-{y}.svg').write_text(
        f'<svg xmlns="{NS}" viewBox="0 0 {w} {h}" data-layer="{name}" data-bounds="{extent}" {attrs}>\n{body}</svg>\n')


def write_sheets(out, cells):
    """Group 4 × 4 zoom-12 cells into one zoom-10 source drawing."""
    sheets = {}
    for x, y, size, bleed, body in cells:
        tile = (f'<svg x="{x%4}" y="{y%4}" width="1" height="1" viewBox="{bleed} {bleed} {size} {size}">\n'
                f'{body}</svg>\n')
        sheets.setdefault((x//4, y//4), []).append(tile)
    for (x, y), tiles in sheets.items():
        (out/f'10-{x}-{y}.svg').write_text(
            f'<svg xmlns="{NS}" viewBox="0 0 4 4" data-min-zoom="12" data-fade="true">\n'
            + ''.join(tiles) + '</svg>\n')
