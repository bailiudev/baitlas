"""Print trail label data from original AllTrails exports, without publishing GPS logs."""
import json
import math
import statistics
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo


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


def profile(gpx, vertices):
    zone = ZoneInfo("America/Chicago")  # Big Bend local time
    samples = []
    length = 0
    for segment in ET.parse(gpx).iterfind(".//{*}trkseg"):
        prev = None
        for point in segment.findall("{*}trkpt"):
            lon, lat = [float(point.get(k)) for k in ("lon", "lat")]
            coords = math.radians(lat), math.radians(lon)
            if prev:
                length += distance(prev, coords)
            prev = coords
            stamp = datetime.fromisoformat(point.findtext("{*}time").replace("Z", "+00:00"))
            local = stamp.astimezone(zone)
            seconds = 3600 * local.hour + 60 * local.minute + local.second
            samples.append(([round(lon, 5), round(lat, 5)], length, float(point.findtext("{*}ele")), seconds))
    result = []
    for i, (xy, metres, _, seconds) in enumerate(samples):
        if len(result) == len(vertices):
            break
        if vertices[len(result)] == xy:
            elevation = statistics.median(p[2] for p in samples[max(0, i-10):i+11])
            result.append([round(metres, 1), round(elevation, 1), seconds])
    if len(result) != len(vertices) or result[-1][0] != round(length, 1):
        raise ValueError("GPX does not match the selected line")
    return result


if __name__ == "__main__":
    if sys.argv[1:2] == ["--profile"]:
        import yaml
        lines, route, source = sys.argv[2:]
        line = next(item for item in yaml.safe_load(Path(lines).read_text())["lines"] if item["id"] == route)
        print("    profile: " + json.dumps(profile(Path(source), line["path"]), separators=(",", ":")))
    else:
        for file in map(Path, sys.argv[1:]):
            miles, feet = stats(file)
            print(f'{file.name}: {miles:.1f} mi · {feet:,.0f} ft')
