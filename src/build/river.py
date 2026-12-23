"""Generalize a single west-to-east river for a north-bank atlas wash."""
import numpy as np
from scipy.ndimage import gaussian_filter1d, map_coordinates
from shapely.geometry import LineString, Point, Polygon, shape
from shapely.ops import linemerge, unary_union


def river_wash(features, bounds, elevation):
    # Work in CSS pixels at the reference scale of the overview.
    scale = 256 * 2**10.5 / 360
    west, south, east, north = bounds

    def mercator(lat):
        return np.degrees(np.arcsinh(np.tan(np.radians(lat))))

    width = scale * (east - west)
    height = scale * (mercator(north) - mercator(south))
    river = linemerge(unary_union([shape(f['geometry']) for f in features
                                  if f['properties']['kind'] == 'river']))
    if river.geom_type != 'LineString':
        raise ValueError('The north-bank wash requires a continuous river')
    points = [(scale * (lon - west), scale * (mercator(north) - mercator(lat)))
              for lon, lat in river.coords]
    if points[0][0] > points[-1][0]:
        points.reverse()

    def sample(line, step):
        return np.array([line.interpolate(t).coords[0] for t in np.arange(0, line.length, step)])

    line = LineString(gaussian_filter1d(sample(LineString(points), .4), 2.15, axis=0)).simplify(.16)
    centers = sample(line, 1)
    x, y = centers.T

    def altitude(x, y):
        return map_coordinates(elevation, [y / height * elevation.shape[0],
                                           x / width * elevation.shape[1]], order=1, mode='nearest')

    # Constrict the wash in steep canyons and widen it on open floodplains.
    hills = [altitude(x + 10*np.cos(a), y + 10*np.sin(a))
             for a in np.linspace(0, 2*np.pi, 16, endpoint=False)]
    relief = gaussian_filter1d(np.percentile(hills, 80, axis=0) - altitude(x, y), 12)
    low, high = np.percentile(relief, [12, 87])
    openness = np.clip((high - relief) / max(high - low, 1), 0, 1)
    radii = 3.8 + 8.2 * gaussian_filter1d(openness, 8)
    band = unary_union([Point(p).buffer(float(r), quad_segs=6) for p, r in zip(centers, radii)])
    band = band.buffer(.65).buffer(-.65).buffer(-1).buffer(1).simplify(.13)
    bank = Polygon(list(line.coords) + [(line.coords[-1][0], -20), (-20, -20),
                                        (-20, line.coords[0][1])]).buffer(0)
    wash = band.intersection(bank).buffer(0)

    def path(geometry):
        if geometry.geom_type == 'Polygon':
            return path(geometry.exterior) + 'Z'
        if hasattr(geometry, 'geoms'):
            return ' '.join(path(g) for g in geometry.geoms if g.area > .7)
        return 'M' + 'L'.join('%.2f %.2f' % p for p in geometry.coords)

    return dict(width=width, height=height, line=path(line), fill=path(wash))
