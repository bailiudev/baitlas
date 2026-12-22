"""Print trail label data from original AllTrails exports, without publishing GPS logs."""
import math
import statistics
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def distance(a, b):
    lat, lon = a
    lat2, lon2 = b
    h = (math.sin((lat2-lat)/2)**2
         + math.cos(lat)*math.cos(lat2)*math.sin((lon2-lon)/2)**2)
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


def ascent(samples):
    # Reject isolated GPS spikes. Count a rise once a 5 m descent confirms
    # the peak, so small oscillations on a climb aren't added repeatedly.
    low = high = None
    gain = 0
    for i in range(len(samples)):
        z = statistics.median(samples[max(0, i-10):i+11])
        if low is None:
            low = high = z
        high = max(high, z)
        if high - z >= 5:
            if high - low >= 5:
                gain += high - low
            high = low = z
        low = min(low, z)
    return gain + (high - low if high - low >= 5 else 0)


def stats(path):
    length = gain = 0
    for segment in ET.parse(path).iterfind('.//{*}trkseg'):
        points = segment.findall('{*}trkpt')
        if len(points) < 2:
            continue
        coords = [(math.radians(float(p.attrib['lat'])), math.radians(float(p.attrib['lon']))) for p in points]
        length += sum(distance(a, b) for a, b in zip(coords, coords[1:]))
        gain += ascent([float(p.findtext('{*}ele')) for p in points])
    if not length:
        raise ValueError(f'No track in {path}')
    return length / 1609.344, gain / 0.3048


if __name__ == '__main__':
    for file in map(Path, sys.argv[1:]):
        miles, feet = stats(file)
        print(f'{file.name}: {miles:.1f} mi · {feet:,.0f} ft')
