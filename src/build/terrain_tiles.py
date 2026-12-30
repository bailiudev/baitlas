"""Render adjacent close-up tiles on one continuous Web Mercator DEM."""
import math
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryFile

import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.warp import transform_geom, reproject, Resampling
from shapely.geometry import shape

from relief import shade_strip, facets, contours
from terrain_svg import RADIUS, surface, write_sheets

# Approximately six projected metres per sample. Read a halo around each
# cell so horizons and smoothing run across the visible tile boundaries.
SIZE, HALO, BLEED = 1632, 288, 8
WGS, MERC = 'EPSG:4326', 'EPSG:3857'


def build_tiles(spec, out, sources, context, color):
    park = transform_geom(WGS, MERC, {'type': 'Polygon', 'coordinates': [spec['boundary']]})
    w, s, e, n = shape(park).bounds
    span = 2 * RADIUS / 4096
    step = span / SIZE
    x0 = math.floor((w+RADIUS-2000)/span)
    y0 = math.floor((RADIUS-n-2000)/span)
    cols = math.ceil((e+RADIUS+2000)/span)-x0
    rows = math.ceil((RADIUS-s+2000)/span)-y0
    west, north = x0*span-RADIUS, RADIUS-y0*span
    transform = rasterio.transform.from_origin(west-HALO*step, north+HALO*step, step, step)
    metres = step * math.cos(math.radians((spec['bounds'][1]+spec['bounds'][3])/2))

    def render(cell):
        y, x = cell
        length = SIZE+2*HALO
        dem = grid[y*SIZE:y*SIZE+length, x*SIZE:x*SIZE+length]
        crop = slice(HALO-BLEED, BLEED-HALO)
        bands = shade_strip(dem, metres)[crop, crop]
        origin = rasterio.Affine.translation(x*SIZE+HALO-BLEED, y*SIZE+HALO-BLEED)
        body = surface(spec, color, transform*origin, SIZE+2*BLEED, SIZE+2*BLEED)
        body += facets(bands, spec['overview'].get('shadowStrength', .8), tile=True)
        body += contours(dem[crop, crop])
        return x0+x, y0+y, SIZE, BLEED, body

    with TemporaryFile() as backing:
        grid = np.memmap(backing, mode='w+', dtype='float32',
                         shape=(rows*SIZE+2*HALO, cols*SIZE+2*HALO))
        grid[:] = np.nan
        for path in sources:
            with rasterio.open(path) as src:
                reproject(rasterio.band(src, 1), grid, dst_transform=transform, dst_crs=MERC,
                          resampling=Resampling.bilinear, init_dest_nodata=False)
        # Check the actual park, including the river boundary, before filling
        # any surrounding areas outside the US survey with Copernicus data.
        for start in range(0, len(grid), SIZE):
            strip = grid[start:start+SIZE]
            affine = transform * rasterio.Affine.translation(0, start)
            missing = np.isnan(strip)
            if not missing.any():
                continue
            inside = rasterize([park], out_shape=strip.shape, transform=affine)
            gaps = np.count_nonzero(missing & (inside > 0))
            if gaps:
                raise ValueError(f'{gaps} missing park DEM samples in row {start}')
            fill = np.full_like(strip, np.nan)
            for path in context:
                with rasterio.open(path) as src:
                    reproject(rasterio.band(src, 1), fill, dst_transform=affine, dst_crs=MERC,
                              resampling=Resampling.bilinear, init_dest_nodata=False)
            strip[missing] = fill[missing]
            if not np.isfinite(strip).all():
                raise ValueError('Incomplete terrain context')
        with ThreadPoolExecutor(max_workers=3) as pool:
            write_sheets(out, pool.map(render, np.ndindex(rows, cols)))
