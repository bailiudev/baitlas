"""Shared pencil relief for all map scales in Web Mercator."""
import numpy as np
from PIL import Image
from rasterio.features import rasterize
from rasterio.warp import transform_geom
from scipy.ndimage import gaussian_filter as smooth


def ramp(value):
    return np.clip(value, 0, 1)


def ridge_ink(elevation, metres, scale=1):
    """Accumulate elongated crests and incised valleys at three scales."""
    ink = np.zeros_like(elevation)
    for radius, weight in [(2.2, .55), (5, .74), (10, .43)]:
        radius *= scale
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


def pencil_relief(elevation, metres, transform, mask, cover, tints, color, spec, *, inset=False):
    h, w = elevation.shape
    y, x = np.ogrid[:h, :w]
    x, y = x.astype('float32')/w, y.astype('float32')/h
    fade = ramp(np.minimum(np.minimum(x, 1-x), np.minimum(y, 1-y))/.062)
    focus = smooth(mask.astype('float32'), .9) if mask is not None else None
    # Thin the strokes as the ground resolution increases. Suppress broad
    # patches between ridge lines when a trail fills the viewport.
    # Use narrower strokes on the coarser regional grid.
    ink = ridge_ink(elevation, metres, .6 if inset or mask is None else 1)
    if inset:
        ink = .56*ink + .66*np.maximum(ink-smooth(ink, 3), 0)
    ink *= spec.get('shadowStrength', .8)
    # Taper broken pencil marks along steep faces outside the park.
    exterior = None
    if mask is None or not mask.all():
        dy, dx = np.gradient(smooth(elevation, 3 if mask is None else 6), metres)
        slope = np.hypot(dx, dy)
        edge = ramp(1-abs(slope-.21)/(.002+np.hypot(*np.gradient(slope))*1.6))
        exterior = edge*ramp(.49-2*(dx+dy))
    gain = spec.get('exteriorStrength', .65) / .65
    paper = color('exteriorPaper')
    def outside(i):
        return paper[i] - gain*(ink*(36, 39, 41)[i] + exterior*(12, 13, 14)[i])
    # The outer sheet contains only terrain and reaches its edges at full strength.
    if mask is None:
        return Image.fromarray(np.clip(np.stack([outside(i) for i in range(3)], -1), 0, 255).astype('uint8'))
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
    for i, background in enumerate(paper):
        if washes:
            base = smooth(colors[:, i][zones], 3)
        else:
            base = .54*color('paper')[i] + .46*smooth(tints[:, i][cover], 10)
        tint = (1-forest)*color('shadow')[i] + forest*color('forestShadow')[i]
        inside = base - ink*tint
        if exterior is not None:
            inside = inside*focus + outside(i)*(1-focus)
        # Blend inset edges into the underlying map, never into a white frame.
        value = inside if inset else background + fade*(inside-background)
        rgb[:, :, i] = np.clip(value, 0, 255)
    image = Image.fromarray(rgb)
    if inset:
        image.putalpha(Image.fromarray((fade*255).astype('uint8')))
    return image
