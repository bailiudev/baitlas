"""Shared stepped relief for all map scales in Web Mercator."""
import numpy as np
from PIL import Image
from rasterio.features import rasterize
from rasterio.warp import transform_geom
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
    bands *= .5 + .5*ramp((smooth(hills, 3) - .054)*12)
    return smooth(bands, .47)


def shading(elevation, metres):
    # Overlap strips beyond the largest connected-area test and filter radius.
    shade = np.empty_like(elevation)
    for start in range(0, len(elevation), 768):
        end = min(start + 768, len(elevation))
        top = max(0, start - 192)
        strip = shade_strip(elevation[top:end+192], metres)
        shade[start:end] = strip[start-top:end-top]
    return shade


def feather(shape):
    h, w = shape
    y, x = np.ogrid[:h, :w]
    x, y = x.astype('float32')/w, y.astype('float32')/h
    return ramp(np.minimum(np.minimum(x, 1-x), np.minimum(y, 1-y))/.062)


def contours(elevation, metres):
    """Independent 50 m ink layer. Estimate line width in pixels from local slope."""
    height = smooth(elevation, 2.5)
    slope = np.hypot(*np.gradient(height))
    distance = abs((height + 25) % 50 - 25) / np.maximum(slope, .001)
    alpha = np.exp(-.5*(distance/.68)**2)
    # Taper in flat terrain and where steep slopes compress adjacent contours.
    alpha *= ramp(slope/(metres*.05)) * (.14 - .04*ramp((slope/metres-.07)/.23))
    alpha *= ramp(12.5 / np.maximum(slope, .001)) * feather(height.shape)
    image = Image.new('RGBA', height.shape[::-1])
    image.putalpha(Image.fromarray((alpha*255).round().astype('uint8')))
    return image


def stepped_relief(elevation, metres, transform, mask, cover, tints, color, spec, *, inset=False):
    h, w = elevation.shape
    shade = shading(elevation, metres)
    paper = color('exteriorPaper')
    exterior = spec.get('exteriorStrength', .65)
    if mask is None:
        rgb = paper + (exterior*shade)[:, :, None]
        return Image.fromarray(np.clip(rgb+.5, 0, 255).astype('uint8'))
    fade = feather(mask.shape)
    focus = smooth(mask.astype('float32'), .9)
    shade *= exterior + focus*(spec.get('shadowStrength', .8)/.8 - exterior)
    washes = spec.get('washes')
    if washes:
        # Optional editorial polygons are layered in drawing order.
        roles = list(dict.fromkeys(f['properties']['role'] for f in washes))
        polygons = [(transform_geom('EPSG:4326', 'EPSG:3857', f['geometry']),
                     roles.index(f['properties']['role'])+1) for f in washes]
        zones = rasterize(polygons, out_shape=mask.shape, transform=transform)
        colors = np.array([color(spec['ground']), *map(color, roles)])
    rgb = np.empty((h, w, 3), 'uint8')
    for i, background in enumerate(paper):
        if washes:
            base = smooth(colors[:, i][zones], 3)
        else:
            base = .54*color('paper')[i] + .46*smooth(tints[:, i][cover], 10)
        inside = background + focus*(base-background) + shade
        # Blend inset edges into the underlying map, never into a white frame.
        value = inside if inset else background + fade*(inside-background)
        rgb[:, :, i] = np.clip(value+.5, 0, 255)
    image = Image.fromarray(rgb)
    if inset:
        image.putalpha(Image.fromarray((fade*255).astype('uint8')))
    return image
