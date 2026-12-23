"""Packs the real places of the Maps style into places/<id>.js (js/places.js reads them). Not part of the app or of
`npm test`: run it again to add a place (put it in PLACES in js/places.js first) or to take newer data.

    pip install pyarrow shapely scipy pillow
    python3 tools/places/pack.py [id ...]        (none: all of them)

Heights: Terrain Tiles on AWS Open Data. Water, streets, buildings and names: Overture Maps on AWS (RELEASE below; it
keeps only the last few, so use the newest), read straight from its Parquet files: only the rows round each place.
"""
import base64, concurrent.futures as pool, io, json, math, os, re, sys, urllib.request, zlib
from functools import lru_cache
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.fs as pafs
import pyarrow.parquet as pq
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage

RELEASE = '2026-12-16.0'
ROOT = Path(__file__).resolve().parents[2]
N = 512  # heights each way; water twice that
TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium'
UNITS = 8192  # streets are kept to an 8192nd of the place

options = dict(anonymous=True, region='us-west-2')
if os.environ.get('HTTPS_PROXY'):
    options['proxy_options'] = os.environ['HTTPS_PROXY']
if os.environ.get('SSL_CERT_FILE'):
    options['tls_ca_file_path'] = os.environ['SSL_CERT_FILE']
S3 = pafs.S3FileSystem(**options)


def places():
    text = (ROOT / 'js/places.js').read_text()
    number = r'(-?[\d.]+)'
    row = rf"^  (\w+): \[['\"](.+?)['\"], '\w+', {number}, {number}, {number},"
    return {m[1]: (m[2], *map(float, m.groups()[2:])) for m in re.finditer(row, text, re.M)}


@lru_cache(None)
def groups(kind):
    """every row group of a type with its bounds: [(file, group, west, east, south, north)]"""
    folder = f'overturemaps-us-west-2/release/{RELEASE}/{kind}'
    files = [f.path for f in S3.get_file_info(pafs.FileSelector(folder)) if f.size]

    def read(path):
        meta = pq.ParquetFile(S3.open_input_file(path)).metadata
        columns = {meta.row_group(0).column(i).path_in_schema: i for i in range(meta.num_columns)}
        out = []
        for g in range(meta.num_row_groups):
            stat = lambda name: meta.row_group(g).column(columns[f'bbox.{name}']).statistics
            out.append((path, g, stat('xmin').min, stat('xmax').max, stat('ymin').min, stat('ymax').max))
        return out

    with pool.ThreadPoolExecutor(16) as jobs:
        return [one for some in jobs.map(read, files) for one in some]


def rows(kind, box, columns, keep=None):
    west, east, south, north = box
    wanted = {}
    for path, g, x0, x1, y0, y1 in groups(kind):
        if x1 >= west and x0 <= east and y1 >= south and y0 <= north:
            wanted.setdefault(path, []).append(g)

    def read(item):
        path, some = item
        file = pq.ParquetFile(S3.open_input_file(path), pre_buffer=True)
        table = file.read_row_groups(some, columns=[*columns, 'bbox'])
        side = lambda name: pc.struct_field(table['bbox'].combine_chunks(), name)
        across = pc.and_(pc.greater_equal(side('xmax'), west), pc.less_equal(side('xmin'), east))
        up = pc.and_(pc.greater_equal(side('ymax'), south), pc.less_equal(side('ymin'), north))
        table = table.filter(pc.and_(across, up))
        return table.filter(pc.is_in(table['class'], pa.array(sorted(keep)))) if keep else table

    with pool.ThreadPoolExecutor(6) as jobs:
        return pa.concat_tables(jobs.map(read, wanted.items()))


def shapes(table):
    return shapely.from_wkb(table['geometry'].to_numpy(zero_copy_only=False))


@lru_cache(4096)
def tile(zoom, x, y):
    data = urllib.request.urlopen(f'{TILES}/{zoom}/{x}/{y}.png', timeout=30).read()
    rgb = np.asarray(Image.open(io.BytesIO(data)).convert('RGB')).astype(np.float32)
    return rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768


def heights(lat, lon, km):
    round_ = math.cos(math.radians(lat))
    degrees = km / 111.32
    zoom = min(14, max(7, round(math.log2(40075 * round_ / 256 / (km / N)) + 0.3)))
    at = (np.arange(N) + 0.5) / N - 0.5
    world = 256 * 2**zoom
    px = (lon + at * degrees / round_ + 180) / 360 * world
    r = np.radians(lat + at * degrees)
    py = (1 - np.log(np.tan(r) + 1 / np.cos(r)) / np.pi) / 2 * world
    xs = range(int(px.min() // 256), int(px.max() // 256) + 1)
    ys = range(int(py.min() // 256), int(py.max() // 256) + 1)
    with pool.ThreadPoolExecutor(12) as jobs:
        got = {(x, y): jobs.submit(tile, zoom, x, y) for x in xs for y in ys}
        whole = np.vstack([np.hstack([got[x, y].result() for x in xs]) for y in ys])
    if px[1] - px[0] > 1.2:
        whole = ndimage.gaussian_filter(whole, (px[1] - px[0]) * 0.4)
    x, y = np.meshgrid(px - xs[0] * 256 - 0.5, py - ys[0] * 256 - 0.5)
    return ndimage.map_coordinates(whole, [y, x], order=1, mode='nearest')


def packed(data):
    return base64.b64encode(zlib.compress(data, 9)).decode()


def numbers(values):
    """signed whole numbers, 7 bits a byte, the sign in the lowest (Places.numbers)"""
    values = np.asarray(values, dtype=np.int64)
    out = bytearray()
    for v in ((values << 1) ^ (values >> 63)).tolist():
        while v > 127:
            out.append(v & 127 | 128)
            v >>= 7
        out.append(v)
    return bytes(out)


def pack(key, label, lat, lon, km):
    round_ = math.cos(math.radians(lat))
    degrees = km / 111.32
    box = (
        lon - degrees / 2 / round_,
        lon + degrees / 2 / round_,
        lat - degrees / 2,
        lat + degrees / 2,
    )
    to = lambda a: np.column_stack([(a[:, 0] - lon) * round_ / degrees + 0.5, (a[:, 1] - lat) / degrees + 0.5])

    # water
    mask = Image.new('L', (2048, 2048))
    draw = ImageDraw.Draw(mask)
    clip = shapely.box(box[0], box[2], box[1], box[3])
    for shape in shapes(rows('theme=base/type=water', box, ['geometry'])):
        if shape.geom_type not in ('Polygon', 'MultiPolygon'):
            continue
        shape = shapely.intersection(shape if shape.is_valid else shapely.make_valid(shape), clip)
        for part in getattr(shape, 'geoms', [shape]):
            if part.geom_type != 'Polygon' or part.is_empty:
                continue
            for i, ring in enumerate([part.exterior, *part.interiors]):
                draw.polygon([tuple(p) for p in to(np.array(ring.coords)) * 2048], fill=0 if i else 255)
    wet = np.asarray(mask.resize((N * 2, N * 2), Image.BOX)) > 127
    patches, _ = ndimage.label(wet)
    wet &= (np.bincount(patches.ravel()) > 14)[patches]  # no puddles

    # streets: main ones, the others, the metro
    main = {'motorway', 'trunk', 'primary'}
    small = {'secondary', 'tertiary'} if km <= 52 else {'secondary'}
    if km <= 12:
        small |= {'residential', 'unclassified', 'pedestrian', 'living_street'}
    metro = {'subway', 'light_rail'}
    if km <= 5:
        metro |= {'standard_gauge'}  # (close enough to see the railway too)
    table = rows('theme=transportation/type=segment', box, ['geometry', 'class'], main | small | metro)
    kinds = [[], [], []]
    for shape, name in zip(shapes(table), table['class'].to_pylist()):
        kind = 2 if name in metro else 0 if name in main else 1
        kinds[kind].append(shapely.LineString(to(shapely.get_coordinates(shape))))
    streets = []
    for kind, lines in enumerate(kinds):
        if not lines:
            streets.append('')
            continue
        inside = shapely.intersection(np.array(lines), shapely.box(0, 0, 1, 1))
        merged = shapely.line_merge(shapely.union_all(inside, grid_size=1 / UNITS))
        least = 0.004 if kind == 1 else 0.001
        parts = [p for p in getattr(merged, 'geoms', [merged]) if p.geom_type == 'LineString' and p.length > least]
        parts = list(shapely.simplify(np.array(parts), 0.35 / 1024))
        parts.sort(key=lambda p: (int(p.coords[0][1] * 24), p.coords[0][0]))
        out, x, y = [len(parts)], 0, 0
        for part in parts:
            points = np.rint(shapely.get_coordinates(part) * UNITS).astype(int).tolist()
            out.append(len(points))
            for px, py in points:
                out += [px - x, py - y]
                x, y = px, py
        streets.append(packed(numbers(out)))

    # buildings: how many, and the tallest, in 64 squares each way
    count, tall = np.zeros((64, 64), int), np.zeros((64, 64))
    table = rows('theme=buildings/type=building', box, ['height'])
    side = lambda name: (
        pc.struct_field(table['bbox'].combine_chunks(), name).to_numpy(zero_copy_only=False).astype(float)
    )
    middle = to(np.column_stack([(side('xmin') + side('xmax')) / 2, (side('ymin') + side('ymax')) / 2]))
    ok = ((middle >= 0) & (middle < 1)).all(1)
    i, j = (middle[ok] * 64).astype(int).T
    np.add.at(count, (j, i), 1)
    high = np.nan_to_num(table['height'].to_numpy(zero_copy_only=False).astype(float))[ok]
    np.maximum.at(tall, (j, i), high)
    built = count.astype('<u2').tobytes() + np.minimum(tall, 255).astype('u1').tobytes()

    # names: [kind, name, x, y, metres or people]
    found = {'peak': {}, 'town': {}, 'area': {}, 'station': {}}

    def add(kind, names, shape, value=0):
        name = names and names['primary']
        point = shape.centroid
        x, y = to(np.array([[point.x, point.y]]))[0]
        if name and not name.startswith('TOD ') and 0.02 < min(x, y) and max(x, y) < 0.98:
            found[kind].setdefault(name, [kind, name, round(x, 4), round(y, 4), round(value or 0)])

    towns = {'locality', 'localadmin', 'borough'}
    for row in rows('theme=divisions/type=division', box, ['geometry', 'names', 'subtype', 'population']).to_pylist():
        if row['subtype'] in towns | {'macrohood', 'neighborhood'}:
            kind = 'town' if row['subtype'] in towns else 'area'
            add(kind, row['names'], shapely.from_wkb(row['geometry']), row['population'])
    peaks = rows('theme=base/type=land', box, ['geometry', 'names', 'class', 'elevation'], {'peak', 'volcano', 'hill'})
    for row in peaks.to_pylist():
        add('peak', row['names'], shapely.from_wkb(row['geometry']), row['elevation'])
    stations = rows('theme=base/type=infrastructure', box, ['geometry', 'names', 'class'], {'subway_station'})
    for row in stations.to_pylist():
        add('station', row['names'], shapely.from_wkb(row['geometry']))
    most = {'peak': 26, 'town': 30, 'area': 40 if km <= 52 else 0, 'station': 90}
    names = [n for kind in found for n in sorted(found[kind].values(), key=lambda n: -n[4])[: most[kind]]]

    metres = heights(lat, lon, km)
    low = float(metres.min())
    step = max(0.1, (float(metres.max()) - low) / 4000)
    q = np.rint((metres - low) / step).astype(int)
    guess = np.zeros_like(q)
    guess[1:, 1:] = q[1:, :-1] + q[:-1, 1:] - q[:-1, :-1]
    guess[0, 1:] = q[0, :-1]
    guess[1:, 0] = q[:-1, 0]
    data = {
        'low': round(low, 1),
        'step': round(step, 6),
        'heights': packed(numbers((q - guess).ravel())),
        'water': packed(np.packbits(wet).tobytes()),
        'streets': streets,
        'built': packed(built) if count.any() else '',
        'names': names,
    }
    text = lambda value: json.dumps(value, ensure_ascii=False)
    (ROOT / 'places' / f'{key}.js').write_text(
        f'/* {label}. Heights: Terrain Tiles. Streets, water, buildings, names: Overture Maps, © OpenStreetMap'
        ' contributors (ODbL).\n * Packed by tools/places/pack.py. */\n'
        f'Places.arrived({text(key)}, {{\n' + ''.join(f'{k}: {text(v)},\n' for k, v in data.items()) + '});\n'
    )
    print(f'{key}: {low:.0f} to {metres.max():.0f} m, {count.sum()} buildings, {len(names)} names')


# whose buildings are kept one by one, for the wireframe (places/<id>-blocks.js: Places.blocks)
BLOCKS = ['downtownmontreal']


def pack_blocks(key, label, lat, lon, km):
    """each building's outline in half metres from the middle, its height, and its name if it is a tall one"""
    round_ = math.cos(math.radians(lat))
    each = 111320 * 2  # half metres a degree
    half = km / 2 / 111.32
    box = (lon - half / round_, lon + half / round_, lat - half, lat + half)
    table = rows('theme=buildings/type=building', box, ['geometry', 'height', 'num_floors', 'names', 'is_underground'])
    found = []
    for shape, row in zip(shapes(table), table.drop(['geometry', 'bbox']).to_pylist()):
        if row['is_underground'] or shape.is_empty:
            continue
        shape = shapely.transform(shape, lambda a: (a - [lon, lat]) * [round_ * each, each])
        shape = max(getattr(shape, 'geoms', [shape]), key=lambda part: part.area)
        # (rough is enough: corners 2 m from a straight line go, and sheds)
        outline = shapely.simplify(shapely.Polygon(shape.exterior), 4)
        if outline.area < 45 * 4:
            continue
        floors = row['num_floors']
        high = row['height'] or (floors * 3.6 + 1 if floors else 0)
        found.append([shapely.orient_polygons(outline), high, (row['names'] or {}).get('primary') or ''])
    # no height given: the usual one of the nearest that have one, less for a small one
    middles = np.array([[one[0].centroid.x, one[0].centroid.y] for one in found])
    known = np.array([one[1] for one in found], float)
    has = np.flatnonzero(known > 0)
    guessed = 0
    out, text = [len(found)], {}
    for k, (outline, high, name) in enumerate(found):
        guess = not high
        if guess:
            guessed += 1
            near = has[np.argsort(((middles[has] - middles[k]) ** 2).sum(1))[:7]]
            high = float(np.clip(np.median(known[near]), 6, 9 + math.sqrt(outline.area / 4) * 0.8))
        points = np.rint(shapely.get_coordinates(outline)[:-1]).astype(int)
        out += [len(points), round(high * 2) * 2 + guess]
        x = y = 0
        for px, py in points.tolist():
            out += [px - x, py - y]
            x, y = px, py
        if name and high > 30:
            text[k] = name
    (ROOT / 'places' / f'{key}-blocks.js').write_text(
        f'/* {label}: its buildings. Overture Maps, © OpenStreetMap contributors (ODbL).'
        ' Packed by tools/places/pack.py. */\n'
        f'Places.arrived({json.dumps(key + "-blocks")}, {{\n'
        f'lat: {lat},\nlon: {lon},\nkm: {km},\nblocks: "{packed(numbers(out))}",\n'
        f'names: {json.dumps(text, ensure_ascii=False)},\n}});\n'
    )
    print(f'{key}: {len(found)} buildings, {guessed} heights guessed, the highest {known.max():.0f} m')


if __name__ == '__main__':
    known = places()
    for one in sys.argv[1:] or known:
        pack(one, *known[one])
        if one in BLOCKS:
            pack_blocks(one, *known[one])
