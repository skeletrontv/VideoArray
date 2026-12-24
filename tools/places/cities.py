"""Packs the names and positions of the world's towns into places/cities.js, which finds a place typed in by name
(js/cities.js reads it, with nothing asked of any server). Not part of the app: run it again to take newer data.

    pip install pyarrow
    python3 tools/places/cities.py

Overture Maps' divisions (RELEASE in pack.py), © OpenStreetMap contributors, ODbL: cities and towns, and whatever has at
least FEWEST people. For each: its name, an English one if that differs, its region and country, where it is, how many
live there, and how far it reaches.
"""
import base64, json, math, unicodedata, zlib

import pyarrow.compute as pc
import pyarrow.dataset as ds

from pack import RELEASE, ROOT, S3, numbers

FEWEST = 1500
FOLDER = f'overturemaps-us-west-2/release/{RELEASE}/theme=divisions/'


def table(kind, keep, columns):
    return ds.dataset(FOLDER + kind, filesystem=S3, format='parquet').to_table(filter=keep, columns=columns).to_pylist()


def latin(text):
    letters = [c for c in text if c.isalpha()]
    return all('LATIN' in unicodedata.name(c, '') for c in letters)


def named(names):
    """→ (the name shown, another it is known by or '')"""
    own = names['primary']
    english = dict(names['common'] or []).get('en') or ''
    if not latin(own):
        return (english, '') if english and latin(english) else (own, '')
    return own, english if english and english.lower() != own.lower() else ''


is_ = lambda name, value: pc.field(name) == value
regions = {
    row['region']: named(row['names'])[0]
    for row in table('type=division', is_('subtype', 'region'), ['region', 'names'])
    if row['region'] and row['names']
}
reach = {}
for row in table('type=division_area', is_('subtype', 'locality') & is_('class', 'land'), ['division_id', 'bbox']):
    reach[row['division_id']] = row['bbox']
wanted = pc.field('class').isin(['city', 'town']) | (pc.field('population') >= FEWEST)
rows = table(
    'type=division',
    is_('subtype', 'locality') & wanted,
    ['id', 'names', 'country', 'region', 'population', 'bbox', 'class'],
)
groups = {}
for row in rows:
    if row['names'] and row['names']['primary']:
        groups.setdefault((row['country'] or '', row['region'] or ''), []).append(row)

heads, names, others, out = [], [], {}, []
for (country, region), some in sorted(groups.items()):
    heads.append([country, regions.get(region, ''), len(some)])
    some.sort(key=lambda row: (round(row['bbox']['ymin'], 1), row['bbox']['xmin']))
    y = x = 0
    for row in some:
        name, other = named(row['names'])
        if other:
            others[len(names)] = other
        names.append(name)
        box = row['bbox']
        lat, lon = [round((box[a] + box[b]) * 500) for a, b in (('ymin', 'ymax'), ('xmin', 'xmax'))]
        people = row['population'] or (2000 if row['class'] == 'town' else 20000)
        # how many live there, in steps of a tenth of a doubling; 0 at the end: nobody says how far it reaches
        out += [lat - y, lon - x, round(math.log2(max(1, people)) * 10)]
        y, x = lat, lon
        area = reach.get(row['id'])
        if area:
            sides = [round((area[k] - v / 1000) * 100) for k, v in (('xmin', lon), ('xmax', lon), ('ymin', lat), ('ymax', lat))]
            out += [1, *sides]
        else:
            out.append(0)

packed = lambda data: base64.b64encode(zlib.compress(data, 9)).decode()
text = lambda value: json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()
(ROOT / 'places/cities.js').write_text(
    '/* The names and positions of towns. Overture Maps, © OpenStreetMap contributors (ODbL).'
    ' Packed by tools/places/cities.py. */\n'
    f'Places.arrived("cities", {{\nheads: "{packed(text(heads))}",\nnames: "{packed(text(names))}",\n'
    f'others: "{packed(text(others))}",\nnumbers: "{packed(numbers(out))}",\n}});\n'
)
print(len(names), 'towns in', len(heads), 'regions,', len(others), 'with another name')
