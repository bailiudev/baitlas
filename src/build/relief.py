"""Shared stepped relief for all map scales in Web Mercator."""
from contourpy import contour_generator
import numpy as np
from shapely.geometry import LineString
from io import StringIO
from scipy.ndimage import gaussian_filter as smooth, label


def ramp(value):
    return np.clip(value, 0, 1)


def slope_light(elevation, metres, radius):
    dy, dx = np.gradient(smooth(elevation, radius), metres)
    slope = np.hypot(dx, dy)
    return (.76*dx + .65*dy - .12*slope) / np.sqrt(1 + slope*slope), slope


def large_patches(mask, area):
    ids, _ = label(mask, np.ones((3, 3)))
    keep = np.bincount(ids.ravel()) >= area
    keep[0] = False
    return keep[ids]


def shade_strip(elevation, metres):
    """Directional relief with four nested shadow/highlight masks (style P)."""
    fine, slope = slope_light(elevation, metres, .65)
    mid, hills = slope_light(elevation, metres, 2.4)
    broad, _ = slope_light(elevation, metres, 6)
    # Measure the uphill horizon towards the light, without wrapping edges.
    horizon = np.zeros_like(elevation)
    for distance in (2, 4, 7, 12, 20):
        y, x = round(.65*distance), round(.76*distance)
        rise = elevation[:-y, :-x] - elevation[y:, x:]
        np.maximum(horizon[y:, x:], rise/(distance*metres), out=horizon[y:, x:])

    # Preserve small spurs on large slopes, leaving plains unmarked.
    light = np.interp(.49*fine + .78*mid - .35*broad,
                      [-.47, -.455, -.285, -.27, -.15, -.14, -.075, -.065,
                       .07, .08, .165, .18, .31, .32],
                      [-55, -39, -39, -24, -24, -12, -12, 0,
                       0, 9, 9, 16, 16, 23]).astype('float32')
    light *= .76*ramp((.3*slope + .7*hills - .065)*13)
    light -= 16*ramp((horizon - .245)*4.1)*ramp((hills - .05)*14)
    light = smooth(light, 1.16)
    light = .6*light + .4*smooth(light, 2.35)
    bands = np.zeros_like(light)
    # Filter both isolated fragments and pinholes in each tonal band.
    for cut, tone, area in [(-5, -10, 145), (-14, -12, 85), (-26, -11, 48), (5, 9, 125)]:
        selected = large_patches(light < cut if cut < 0 else light > cut, area)
        bands[~large_patches(~selected, area*.55)] += tone
    return bands


def shading(elevation, metres):
    # Overlap strips beyond the largest connected-area test and filter radius.
    shade = np.empty_like(elevation)
    for start in range(0, len(elevation), 768):
        end = min(start + 768, len(elevation))
        top = max(0, start - 192)
        strip = shade_strip(elevation[top:end+192], metres)
        shade[start:end] = strip[start-top:end-top]
    return shade


CONTOUR_INTERVAL = 50


def svg_points(coords):
    """Pixel centres, in tenths of a pixel. Relative commands keep long paths compact."""
    points = ((round((x+.5)*10), round((y+.5)*10)) for x, y in coords)
    x, y = next(points)
    result = [f'M{x} {y}']
    previous = ''
    for u, v in points:
        dx, dy = u-x, v-y
        command = 'v' if not dx else 'h' if not dy else 'l'
        value = dy if not dx else dx
        prefix = command if command != previous else ' ' if value >= 0 else ''
        result.append(prefix+str(value))
        if command == 'l':
            result.append((' ' if dy >= 0 else '')+str(dy))
        previous, x, y = command, u, v
    return ''.join(result)


def facets(bands, strength, tile=False):
    tag = 'class="facets" ' if tile else ''
    with StringIO() as svg:
        svg.write(f'<g {tag}transform="scale(.1)" fill-rule="evenodd">\n')
        for cut, color, opacity in [(-5, 'black', .046), (-16, 'black', .058),
                                    (-27, 'black', .056), (4, 'white', .16)]:
            mask = bands < cut if cut < 0 else bands > cut
            # Trace each band separately so narrow shadows and interior holes survive.
            generator = contour_generator(z=smooth(mask.astype('float32'), .82),
                                          fill_type='OuterOffset')
            polygons, offsets = generator.filled(.5, 2)
            opacity = min(1, max(0, opacity*strength/.8))
            svg.write(f'<g fill="{color}" fill-opacity="{opacity:g}">\n')
            for points, indices in zip(polygons, offsets):
                rings = []
                for start, end in zip(indices, indices[1:]):
                    ring = LineString(points[start:end]).simplify(.53, preserve_topology=False)
                    if len(ring.coords) >= 4:
                        rings.append(svg_points(ring.coords[:-1]) + 'Z')
                if rings:
                    svg.write('<path d="' + ''.join(rings) + '"/>\n')
            svg.write('</g>\n')
        svg.write('</g>\n')
        return svg.getvalue()


def contours(elevation, tile=True):
    height = smooth(elevation, 2.5)
    generator = contour_generator(z=height)
    first = np.ceil(height.min()/CONTOUR_INTERVAL)*CONTOUR_INTERVAL
    width, opacity = (1, .16) if tile else (10, .128)
    effect = ' vector-effect="non-scaling-stroke"' if tile else ''
    with StringIO() as svg:
        svg.write(f'<g class="contours" transform="scale(.1)" fill="none" stroke="black" '
                  f'stroke-opacity="{opacity}" stroke-width="{width}" stroke-linejoin="round">\n')
        for level in np.arange(first, height.max(), CONTOUR_INTERVAL):
            for points in generator.lines(level):
                line = LineString(points).simplify(.24, preserve_topology=False)
                if line.length < 5:
                    continue
                svg.write(f'<path{effect} d="{svg_points(line.coords)}"/>\n')
        svg.write('</g>\n')
        return svg.getvalue()
