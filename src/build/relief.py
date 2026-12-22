"""Generalized atlas relief for park-wide views in Web Mercator."""
import numpy as np
from PIL import Image
from rasterio.features import rasterize
from rasterio.warp import transform_geom
from scipy.ndimage import gaussian_filter as smooth


def ramp(value):
    return np.clip(value, 0, 1)


def ridge_ink(elevation, metres):
    """Accumulate elongated crests and incised valleys at three scales."""
    ink = np.zeros_like(elevation)
    for radius, weight in [(2.2, .55), (5, .74), (10, .43)]:
        dy, dx = np.gradient(smooth(elevation, radius), metres)
        yy, xy = np.gradient(dy)
        xx = np.gradient(dx, axis=1)
        # The principal curvatures are nearly equal on round hilltops.
        spread = np.hypot(xx-yy, 2*xy)
        crest = (spread-xx-yy)*.5*radius
        valley = (spread+xx+yy)*.5*radius
        linear = ramp(spread*radius/(abs(crest)+abs(valley)+.015))
        ridge = ramp((crest-.027)*6.8)*linear
        incised = ramp((valley-.035)*6)*linear
        accent = ramp(.55-1.6*(dx+dy))
        offset = round(radius*.68)
        stroke = np.roll(ridge, (offset, offset), axis=(0, 1))
        stroke[:offset, :] = stroke[:, :offset] = 0
        ink += weight*(stroke*accent+.24*incised)
    return .76*np.tanh(ink*1.65)


def overview(elevation, metres, transform, mask, cover, tints, color, spec):
    h, w = elevation.shape
    y, x = np.ogrid[:h, :w]
    x, y = x.astype('float32')/w, y.astype('float32')/h
    fade = ramp(np.minimum(np.minimum(x, 1-x), np.minimum(y, 1-y))/.062)
    focus = smooth(mask.astype('float32'), .9)
    ink = ridge_ink(elevation, metres)*spec.get('shadowStrength', .8)
    washes = spec.get('washes')
    if washes:
        # Optional editorial polygons are layered in drawing order.
        roles = list(dict.fromkeys(f['properties']['role'] for f in washes))
        polygons = [(transform_geom('EPSG:4326', 'EPSG:3857', f['geometry']),
                     roles.index(f['properties']['role'])+1) for f in washes]
        zones = rasterize(polygons, out_shape=mask.shape, transform=transform)
        colors = np.array([color(spec['ground']), *map(color, roles)])
        forest = smooth((zones == roles.index('highland')+1).astype('float32'), 3) if 'highland' in roles else 0
    else:
        forest = smooth((cover == 10).astype('float32'), 10)
    rgb = np.empty((h, w, 3), 'uint8')
    for i, paper in enumerate(color('paper')):
        if washes:
            base = smooth(colors[:, i][zones], 3)
        else:
            base = paper + .46*(smooth(tints[:, i][cover], 10)-paper)
        tint = (1-forest)*color('shadow')[i] + forest*color('forestShadow')[i]
        value = (base-paper)*focus - ink*tint*(.26+.74*focus)
        rgb[:, :, i] = np.clip(paper+fade*value, 0, 255)
    return Image.fromarray(rgb)
