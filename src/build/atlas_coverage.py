"""Compute a relief envelope in the same projected coordinates as Leaflet."""
import math
from rasterio.warp import transform_bounds

# Include portrait, rotated phones, tablet, and desktop canvases. Each is
# evaluated with the story open/hidden and the key expanded/collapsed.
VIEWPORTS = [(320, 660), (390, 844), (430, 932), (360, 840), (568, 320),
             (844, 390), (932, 430), (768, 1024), (1024, 768), (1440, 900),
             (1920, 1080), (2560, 1080)]


def coverage_bounds(config, core):
    west, south, east, north = transform_bounds('EPSG:4326', 'EPSG:3857', *core)
    (left, bottom), (right, top) = config['bounds']
    l, b, r, t = transform_bounds('EPSG:4326', 'EPSG:3857', left, bottom, right, top)
    cx, cy = (l+r)/2, (b+t)/2
    world = 2 * math.pi * 6378137
    for w, h in VIEWPORTS:
        stacked = w < 768 or h <= 500
        for opened in (False, True):
            panel = min(0.34*w, 500) if opened and not stacked else 0
            sheet = (h/3 + 20 if opened else 72) if stacked else 22
            for key in (30, 78 if w <= 460 else 57 if w < 768 else 30):
                # Match map padding and quarter-step zoom snapping. The extra
                # 15% on each side absorbs layout and safe-area differences.
                x0, x1, y0, y1 = 24, w-panel-24, 76, h-sheet-key-12
                mpp = max((r-l)/max(1, x1-x0), (t-b)/max(1, y1-y0))
                zoom = math.floor(math.log2(world/(256*mpp))*4)/4
                unit = world/(256 * 2**max(config.get('zoom', {}).get('min', 3), zoom))
                x, y = (x0+x1)/2, (y0+y1)/2
                west = min(west, cx-(x+.15*w)*unit)
                east = max(east, cx+(w-x+.15*w)*unit)
                south = min(south, cy-(h-y+.15*h)*unit)
                north = max(north, cy+(y+.15*h)*unit)
    return list(transform_bounds('EPSG:3857', 'EPSG:4326', west, south, east, north))


def regional_relief(bounds, paths, out, style, color):
    """A low-resolution continuous background underneath the existing close views."""
    import numpy as np
    import rasterio
    from rasterio.warp import reproject, Resampling
    from relief import stepped_relief

    projected = transform_bounds('EPSG:4326', 'EPSG:3857', *bounds)
    width, height = projected[2]-projected[0], projected[3]-projected[1]
    resolution = max(width, height)/4096
    w, h = round(width/resolution), round(height/resolution)
    transform = rasterio.transform.from_bounds(*projected, w, h)
    elevation = np.zeros((h, w), 'float32')
    for path in paths:
        with rasterio.open(path) as src:
            reproject(rasterio.band(src, 1), elevation, dst_transform=transform,
                      dst_crs='EPSG:3857', resampling=Resampling.bilinear, init_dest_nodata=False)
    metres = transform.a * math.cos(math.radians((bounds[1]+bounds[3])/2))
    image = stepped_relief(elevation, metres, transform, None, None, None, color, style)
    image.save(out/'region.webp', quality=84)
