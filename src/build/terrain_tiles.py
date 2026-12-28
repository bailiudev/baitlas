"""Render adjacent close-up tiles on one continuous Web Mercator DEM."""
import json
import math
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryFile

import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.warp import transform_bounds, transform_geom, reproject, Resampling
from shapely.geometry import shape

from relief import shade_strip, stepped_relief, write_tile_contours, write_tile_facets

# Match the original close-up sampling. The halo covers the horizon, smoothing
# kernels and connected-component filters. SVG clips beyond the visible edge.
STEP, SIZE, HALO, BLEED = 6, 1536, 288, 8
WGS, MERC = 'EPSG:4326', 'EPSG:3857'


def build_tiles(spec, out, sources, context, color):
    park = transform_geom(WGS, MERC, {'type': 'Polygon', 'coordinates': [spec['boundary']]})
    w, s, e, n = shape(park).bounds
    span = SIZE * STEP
    cols, rows = [math.ceil((length+4000)/span) for length in (e-w, n-s)]
    west, north = (w+e-cols*span)/2, (s+n+rows*span)/2
    transform = rasterio.transform.from_origin(west-HALO*STEP, north+HALO*STEP, STEP, STEP)
    metres = STEP * math.cos(math.radians((spec['bounds'][1]+spec['bounds'][3])/2))
    style = spec['overview']
    folder = out/'tiles'
    folder.mkdir(exist_ok=True)

    def render(cell):
        y, x = cell
        offset = rasterio.Affine.translation(x*SIZE, y*SIZE)
        length = SIZE+2*HALO
        dem = grid[y*SIZE:y*SIZE+length, x*SIZE:x*SIZE+length]
        # Keep context around the crop for the washes and SVG paths.
        crop = slice(HALO-BLEED, BLEED-HALO)
        bands = shade_strip(dem, metres, facets=True)[crop, crop]
        base_crop = slice(HALO-16, 16-HALO)
        local = dem[base_crop, base_crop]
        affine = transform * offset * rasterio.Affine.translation(HALO-16, HALO-16)
        mask = rasterize([park], out_shape=local.shape, transform=affine)
        image = stepped_relief(local, metres, affine, mask, None, None, color, style, vector=True)
        name = f'{x}-{y}'
        image.crop((16, 16, SIZE+16, SIZE+16)).save(folder/f'{name}.webp', lossless=True)
        write_tile_facets(bands, folder/f'{name}-facets.svg', style.get('shadowStrength', .8), BLEED)
        write_tile_contours(dem[crop, crop], folder/f'{name}-contours.svg', BLEED)
        print('Rendered', name, flush=True)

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
            list(pool.map(render, np.ndindex(rows, cols)))
    bounds = transform_bounds(MERC, WGS, west, north-rows*span, west+cols*span, north)
    (folder/'grid.json').write_text(json.dumps(dict(bounds=bounds, cols=cols, rows=rows))+'\n')
