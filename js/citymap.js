/* citymap.js: a map of any place on Earth for the Maps style: its streets, water, heights and neighbourhoods, downloaded
 * once and then kept, so it plays offline.
 *
 * Defines: CityMap
 *
 * A recipe with `land: 'city'` keeps what it needs: `city` (what was typed), `at` ("latitude, longitude") and `km` (found
 * by Cities), `cityName`, and `spots`, the places of a list (placelists.js). Places hands its key here (`load`), and gets a land like
 * those packed with the app (Places.make) with some more on it:
 *   picks   where the zoom-in map goes: the list's places, or else neighbourhoods picked here (`choose`: where streets
 *           are dense, not far from the middle, apart from each other)
 *   and texture() has the streets and shore round one of them, many times finer than the whole land's, for the shader,
 *   signs() the names of streets near a place, for its callouts
 *
 * From MapTiles: streets of the whole place at zoom 13 and round each pick at 14 (all of them, with their names), water at
 * 12, neighbourhoods at 10 and 11. Each is made small (`small`: whole numbers, gzipped) and kept in PlaceStore: one record a
 * place ("city …"), one a close tile ("near …"). Bundle saves them with the project (`keys`).
 *
 * Overture Maps Foundation, © OpenStreetMap contributors, ODbL. Heights: Terrain Tiles.
 */
'use strict';

const CityMap = {
  BOX: 4.2, //   km across what texture() covers
  MOST: 90, //   close tiles a place may ask for
  LISTED: 400, // …and one with a list in its order
  AREAS: 8, //   neighbourhoods picked
  FINE: 1024, // its points each way
  asks: new Map(), //     key → what the recipe said
  progress: new Map(), // key → { done, all }

  // kinds of streets as they are kept: their place in this list
  CLASSES: [
    'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'living_street', 'unclassified', 'pedestrian',
    'subway', 'light_rail', 'standard_gauge', 'tram', 'other',
  ], // prettier-ignore
  WATER: ['river', 'lake', 'water', 'canal', 'reservoir', 'lagoon', 'strait', 'bay', 'dock', 'ocean', 'sea', 'pond', 'basin', 'stream', 'moat'], // prettier-ignore

  /* ── a recipe's place ── */

  key(gen) {
    const at = Places.parse(gen.at);
    if (!at) return null;
    let key = `city ${at.lat.toFixed(4)},${at.lon.toFixed(4)},${gen.km}`;
    if (gen.spots.length) {
      let sum = 7;
      for (const c of JSON.stringify(gen.spots)) sum = (Math.imul(sum, 31) + c.charCodeAt(0)) | 0;
      key += ` ${sum >>> 0}`;
      // (a list in its order; one of its maps has only some of the turns)
      if (gen.order === 'listed') key += ` listed ${gen.slots ? `${gen.slots.join('.')}/${gen.of}` : ''}`;
    }
    if (!this.asks.has(key)) {
      const { km, cityName: name, spots, town } = gen;
      const centre = town && [town.lat, town.lon];
      const turns = spots.length && gen.order === 'listed' ? { slots: gen.slots, of: gen.of } : null;
      this.asks.set(key, { ...at, km, name, spots, turns, centre, code: town ? town.code : '' });
    }
    return key;
  },

  /* the records a recipe's map is kept in (Bundle) */
  async keys(gen) {
    const key = this.key(gen);
    if (!key) return [];
    const land = await Places.load(key).catch(() => null);
    const place = this.place(this.asks.get(key));
    return land ? [place, `city ${place}`, ...land.tiles.keys()] : [];
  },

  async load(key) {
    const ask = this.asks.get(key);
    return this.watched(key, async (doing) => {
      const { heights, city } = await this.whole(ask, doing);
      const land = this.make(ask, new Float32Array(heights), city);
      land.tiles = new Map();
      const near = land.picks.map((pick) => this.position(land, pick));
      await Promise.all(
        this.around(near, ask).map(([x, y]) => {
          const name = `near ${x}/${y}`;
          land.tiles.set(name, null);
          return doing(this.kept(name, () => this.close(x, y))).then((tile) =>
            land.tiles.set(name, { ...tile, x, y, zoom: 14 })
          );
        })
      );
      PlaceLists.kept.add(key);
      return land;
    });
  },

  /* only keep what a list's map needs, for later (PlaceLists.gather) */
  async gather(key) {
    const ask = this.asks.get(key);
    const { lat, lon, km } = ask;
    const near = ask.spots.length ? ask.spots.filter((spot) => PlaceLists.on(spot, ask, km)) : [];
    if (!near.length) return void (await Places.load(key)); // (where to is worked out from the land)
    const place = this.place(ask);
    const parts = this.around(near, ask).map(([x, y]) => [`near ${x}/${y}`, () => this.close(x, y)]);
    const all = [place, `city ${place}`, ...parts.map(([name]) => name)];
    const there = await PlaceStore.run('readonly', (objects) => objects.getAllKeys());
    const have = new Set(there);
    if (all.every((name) => have.has(name))) return;
    await this.watched(key, async (doing) => {
      if (!have.has(place)) await doing(Places.heights(place, lat, lon, km));
      if (!have.has(`city ${place}`)) await this.kept(`city ${place}`, () => this.download(ask, doing));
      await Promise.all(parts.map(([name, make]) => (have.has(name) ? null : doing(this.kept(name, make)))));
    });
  },

  place: ({ lat, lon, km }) => [lat.toFixed(4), lon.toFixed(4), km].join(),
  async whole(ask, doing) {
    const { lat, lon, km } = ask;
    const place = this.place(ask);
    const [heights, city] = await Promise.all([
      Places.heights(place, lat, lon, km),
      this.kept(`city ${place}`, () => this.download(ask, doing)),
    ]);
    return { heights, city };
  },

  /* `work` with a count of its parts for the panel */
  async watched(key, work) {
    const step = { done: 0, all: 1 };
    this.progress.set(key, step);
    const doing = async (part) => {
      step.all++;
      const got = await part;
      step.done++;
      if (UI.refreshPlace) UI.nextFrame('place', () => UI.refreshPlace());
      return got;
    };
    try {
      return await work(doing);
    } finally {
      if (this.progress.get(key) === step) this.progress.delete(key);
    }
  },

  /* what the browser has under a name, else made now and kept */
  kept(key, make) {
    // (a list's maps are downloaded ahead while one of them may be drawn)
    if (!this.making.has(key))
      this.making.set(key, this.keep(key, make).finally(() => this.making.delete(key))); // prettier-ignore
    return this.making.get(key);
  },
  making: new Map(), // key → the promise of it
  async keep(key, make) {
    const record = await PlaceStore.get(key).catch(() => null);
    if (record) return this.large(record.heights);
    const value = await make();
    PlaceStore.put({ key, heights: await this.small(value) }).catch((error) =>
      console.warn('Could not keep a part of the map', error)
    );
    return value;
  },
  async small(value) {
    const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  },
  large: async (buffer) => JSON.parse(new TextDecoder().decode(await MapTiles.unzip(buffer))),

  /* ── downloading ── */

  /* where on a zoom's tiles a position is */
  tile(lat, lon, zoom) {
    const n = 2 ** zoom;
    const r = (lat * Math.PI) / 180;
    return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
  },
  /* the tiles over a square of km */
  tiles(lat, lon, km, zoom) {
    const up = km / 2 / 111.32;
    const side = up / Math.cos((lat * Math.PI) / 180);
    const [x0, y0] = this.tile(lat + up, lon - side, zoom).map(Math.floor);
    const [x1, y1] = this.tile(lat - up, lon + side, zoom).map(Math.floor);
    const out = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push([x, y]);
    return out;
  },

  async download({ lat, lon, km }, doing) {
    const each = (theme, zoom, layer, read) =>
      Promise.all(
        this.tiles(lat, lon, km, zoom).map(async ([x, y]) => {
          const got = await doing(MapTiles.read(theme, zoom, x, y, [layer]));
          return { x, y, zoom, ...read(got[layer] || []) };
        })
      );
    // (a wide map can do with less of each street)
    const [streets, water, ...areas] = await Promise.all([
      each('transportation', km > 64 ? 11 : 13, 'segment', (some) => this.mend(this.streets(some, 2048))),
      each('base', km > 64 ? 10 : 12, 'water', (some) => ({ water: this.pools(some, km) })),
      ...[10, 11].map((zoom) => each('divisions', zoom, 'division', (some) => ({ areas: this.areas(some) }))),
    ]);
    const named = new Map();
    for (const { x, y, zoom, areas: some } of areas.flat())
      for (const { id, at, ...one } of some) {
        const [px, py] = [(x + at[0]) / 2 ** zoom, (y + at[1]) / 2 ** zoom];
        named.set(id, { ...one, lon: px * 360 - 180, lat: this.north(py) });
      }
    return { streets, water, areas: [...named.values()] };
  },
  north: (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,

  close: async (x, y) =>
    CityMap.streets((await MapTiles.read('transportation', 14, x, y, ['segment'])).segment || [], 2048),

  /* a tile's streets → { units, names, lines: [[kind, name's place + 1 (0: none), x, y, x, y, …]] } */
  streets(segments, units) {
    const names = [];
    const places = new Map();
    const lines = [];
    for (const { props, lines: some } of segments) {
      let kind = this.CLASSES.indexOf(props.class || 'other');
      if (kind < 0) continue;
      const name = kind < 9 ? props['@name'] || '' : '';
      if (name && !places.has(name)) places.set(name, names.push(name));
      for (const line of some) {
        const out = [kind, places.get(name) || 0];
        for (const v of this.straight(line, 0.4 / units)) out.push(Math.round(v * units));
        if (out.length > 5) lines.push(out);
      }
    }
    return { units, names, lines };
  },

  /* At zoom 13 the server leaves out what kind some of the streets are, so a main road is there in pieces. From the end of
     each piece it goes on along the unnamed street that leads straight on, if that comes to another piece. */
  mend(tile) {
    const { units, lines } = tile;
    const other = this.CLASSES.indexOf('other');
    const ends = new Map(); // "x y" → [[line, is it its last point], …]
    const at = (line, last) => (last ? line.slice(-2) : line.slice(2, 4)).join(' ');
    for (const line of lines)
      for (const last of [false, true]) {
        const key = at(line, last);
        if (!ends.has(key)) ends.set(key, []);
        ends.get(key).push([line, last]);
      }
    // the way a line goes as it comes to one of its ends
    const way = (line, last) => {
      const [i, j] = last ? [line.length - 4, line.length - 2] : [4, 2];
      const [dx, dy] = [line[j] - line[i], line[j + 1] - line[i + 1]];
      const long = Math.hypot(dx, dy) || 1;
      return [dx / long, dy / long];
    };
    const edge = (key) => key.split(' ').some((v) => v <= 0 || v >= units);
    for (const start of lines.filter(([kind]) => kind < 5).sort((a, b) => a[0] - b[0]))
      for (const from of [false, true]) {
        const found = [];
        let [line, last] = [start, from];
        for (let step = 0; step < 40; step++) {
          const key = at(line, last);
          const there = ends.get(key).filter(([one]) => one !== line);
          if (there.some(([[kind]]) => kind <= start[0]) || (found.length && edge(key))) {
            for (const one of found) [one[0], one[1]] = [start[0], start[1]];
            break;
          }
          const [dx, dy] = way(line, last);
          let best = null;
          let most = 0.86;
          for (const [one, end] of there) {
            if (one[0] !== other || found.includes(one)) continue;
            const [ex, ey] = way(one, end);
            const straight = -(dx * ex + dy * ey);
            if (straight > most) [most, best] = [straight, [one, !end]];
          }
          if (!best) break;
          [line, last] = best;
          found.push(line);
        }
      }
    return tile;
  },

  /* a line without the points that are nearly on the way between their neighbours */
  straight(line, near) {
    const keep = [0];
    const walk = (a, b) => {
      let [most, at] = [near, 0];
      const [ax, ay] = [line[a], line[a + 1]];
      const [dx, dy] = [line[b] - ax, line[b + 1] - ay];
      const long = Math.hypot(dx, dy);
      for (let i = a + 2; i < b; i += 2) {
        const [px, py] = [line[i] - ax, line[i + 1] - ay];
        const off = long ? Math.abs(px * dy - py * dx) / long : Math.hypot(px, py);
        if (off > most) [most, at] = [off, i];
      }
      if (at) {
        walk(a, at);
        walk(at, b);
      } else keep.push(b);
    };
    if (line.length > 3) walk(0, line.length - 2);
    return keep.flatMap((i) => [line[i], line[i + 1]]);
  },

  /* a tile's water: its areas, those that can be seen, as rings of whole numbers (4096 a tile) */
  pools(water, km) {
    const least = clamp(km / 400, 0.03, 0.2) / 6; // of a tile
    return water
      .filter(({ kind, props }) => kind === 3 && this.WATER.includes(props.class || 'water'))
      .filter(({ lines }) => {
        const side = (from) => {
          const some = (lines[0] || []).filter((_, i) => i % 2 === from);
          return some.length ? Math.max(...some) - Math.min(...some) : 0;
        };
        return Math.max(side(0), side(1)) > least;
      })
      .map(({ lines }) => lines.map((ring) => ring.map((v) => Math.round(v * 4096))));
  },

  areas(divisions) {
    const out = [];
    for (const { props, lines } of divisions) {
      const { id, subtype } = props;
      let name = props['@name'] || '';
      if (!lines[0] || !['locality', 'macrohood', 'neighborhood', 'microhood'].includes(subtype)) continue;
      if (/[^\u0000-\u024f\u2010-\u201f]/.test(name)) {
        // (the terminal's letters are Latin)
        try {
          name = JSON.parse(props.names).common.en || name;
        } catch {} // no English name
      }
      // (parts called by a letter or a number tell nobody anything)
      if (name.length < 3 || /^(secteur|sector|tod|zone|district) .{1,3}$|^TOD /i.test(name)) continue;
      out.push({ id, name, kind: subtype, people: props.population || 0, at: lines[0] });
    }
    return out;
  },

  /* a neighbourhood by its name, on a map of its town → { lat, lon, name } or null */
  quarters: new Map(), // a town's position → the promise of them (a list asks for one after another)
  async whereabouts(part, { lat, lon, km }) {
    const town = [lat, lon, km].join();
    if (!this.quarters.has(town)) this.quarters.set(town, this.quartersOf(lat, lon, km));
    const all = await this.quarters.get(town).catch((error) => {
      this.quarters.delete(town);
      throw error;
    });
    return (
      all.find(({ key }) => key === part) ||
      all.find(({ key }) => key.startsWith(part) || key.endsWith(part)) ||
      all.find(({ key }) => key.includes(part)) ||
      null
    );
  },
  async quartersOf(lat, lon, km) {
    const got = await Promise.all(
      [10, 11].flatMap((zoom) =>
        this.tiles(lat, lon, km * 1.2, zoom).map(async ([x, y]) =>
          this.areas((await MapTiles.read('divisions', zoom, x, y, ['division'])).division || []).map(
            ({ at, name }) => ({
              name,
              lon: ((x + at[0]) / 2 ** zoom) * 360 - 180,
              lat: this.north((y + at[1]) / 2 ** zoom),
            })
          )
        )
      )
    );
    return got.flat().map((one) => ({ ...one, key: Cities.fold(one.name) }));
  },

  /* ── the land ── */

  /* a function from a position to the land's 0–1 */
  onto({ lat, lon, km }) {
    const degrees = km / 111.32;
    const across = Math.cos((lat * Math.PI) / 180) / degrees;
    return (la, lo) => [0.5 + (lo - lon) * across, 0.5 + (la - lat) / degrees];
  },
  /* …and from a point of a tile (in its units) */
  from(ask, { x, y, zoom }, units) {
    const onto = this.onto(ask);
    const n = 2 ** zoom;
    return (px, py) => onto(this.north((y + py / units) / n), ((x + px / units) / n) * 360 - 180);
  },

  make(ask, metres, { streets, water, areas }) {
    const { lat, lon, km } = ask;
    const N = Places.SIDE * 2;
    const wet = this.flood(this.pond(ask, water, 0.5, 0.5, 1), N);
    const title = ask.name.split(',')[0] || Places.title(lat, lon);
    const land = Places.make({ id: 'city', lat, lon, km, title, metres, wet });
    const lists = [[], [], [], [], []]; // main, others, trains, small ones, whatever else
    const named = [];
    for (const tile of streets) {
      const to = this.from(ask, tile, tile.units);
      for (const [kind, name, ...points] of tile.lines) {
        const line = new Float32Array(points.length);
        for (let i = 0; i < points.length; i += 2) [line[i], line[i + 1]] = to(points[i], points[i + 1]);
        // (railways only close up: from afar a yard is one white field)
        const list = kind < 3 ? 0 : kind < 5 ? 1 : kind < 9 ? 3 : kind < 11 ? 2 : 4;
        lists[list].push(line);
        if (name && kind < 5) named.push({ name: tile.names[name - 1], line });
      }
    }
    // (a small place shows its small streets from the start)
    if (km <= 12) lists[1] = [...lists[1], ...lists[3]];
    land.lines = lists.slice(0, 3);
    land.ways = Places.ways(land.lines);
    land.streets = Places.lengths(lists.slice(0, 2), km);
    land.city = ask;
    land.water = water;
    const onto = this.onto(ask);
    const place = (one, kind) => {
      const [x, y] = onto(one.lat, one.lon);
      const h = GenMaps.height(land, clamp(x, 0, 1), clamp(y, 0, 1));
      return {
        kind,
        name: one.name.toUpperCase(),
        x,
        y,
        h,
        metres: GenMaps.metres(land, h),
        people: one.people || 0,
      };
    };
    const inside = ({ x, y }) => Math.min(x, y, 1 - x, 1 - y) > 0.02;
    const all = areas
      .map((one) => ({ ...place(one, one.kind === 'locality' ? 'town' : 'area'), rank: one.kind }))
      .filter(inside);
    if (ask.spots.length) {
      const slots = (ask.turns && ask.turns.slots) || ask.spots.map((_, i) => i);
      land.picks = ask.spots.map((one, i) => ({ ...place(one, 'station'), slot: slots[i] })).filter(inside);
      if (ask.turns && land.picks.length) {
        // (alone on its map, a list skips what isn't on it)
        if (!ask.turns.slots) land.picks.forEach((pick, i) => (pick.slot = i));
        land.listed = { list: land.picks, total: ask.turns.of || land.picks.length };
      }
    }
    if (!land.picks || !land.picks.length) land.picks = this.choose(land, all, lists.flat(), named);
    // the rest of the names: other neighbourhoods and towns, none on top of another
    land.peaks = [...land.picks];
    const apart = (one, far) => land.peaks.every((o) => Math.hypot(o.x - one.x, o.y - one.y) > far);
    if (!ask.spots.length)
      for (const kinds of [['macrohood', 'locality'], ['neighborhood']])
        for (const one of all.filter(({ rank }) => kinds.includes(rank)).sort((a, b) => b.people - a.people))
          if (land.peaks.length < 60 && apart(one, 0.035)) land.peaks.push(one);
    if (!land.peaks.length) Places.summits(land);
    return land;
  },

  /* Where to zoom to when nobody says: neighbourhoods with the most street in the 600 m round them, weighed by how near
     the town's middle they are, a good way from each other; where there are none, the densest spots, by their streets. */
  choose(land, areas, lines, named) {
    const { km } = land;
    const n = Math.max(16, Math.round(km / 0.3));
    const dense = new Float32Array(n * n);
    for (const line of lines)
      for (let i = 0; i + 3 < line.length; i += 2) {
        const long = Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]);
        const parts = Math.max(1, Math.ceil(long * n));
        for (let p = 0; p < parts; p++) {
          const [x, y] = [0, 1].map((k) =>
            Math.floor((line[i + k] + ((line[i + 2 + k] - line[i + k]) * (p + 0.5)) / parts) * n)
          );
          if (x >= 0 && y >= 0 && x < n && y < n) dense[y * n + x] += (long * km) / parts;
        }
      }
    const around = (x, y) => {
      let [sum, dry] = [0, 0];
      const [ci, cj] = [Math.floor(x * n), Math.floor(y * n)];
      for (let j = -2; j <= 2; j++)
        for (let i = -2; i <= 2; i++)
          if (i * i + j * j < 7 && ci + i >= 0 && cj + j >= 0 && ci + i < n && cj + j < n) {
            sum += dense[(cj + j) * n + ci + i];
            if (!GenMaps.wet(land, (ci + i + 0.5) / n, (cj + j + 0.5) / n)) dry++;
          }
      return sum / Math.max(6, dry); // (for the land there is: a harbour is half water)
    };
    const centre = land.city.centre ? this.onto(land.city)(...land.city.centre) : null;
    const heart = centre || [0.5, 0.5];
    const weigh = (one) => {
      const far = Math.hypot(one.x - heart[0], one.y - heart[1]) * km;
      return (
        around(one.x, one.y) *
        (one.rank === 'macrohood' ? 0.85 : 1) *
        Math.exp(-((far / (2.5 + km * 0.12)) ** 2))
      );
    };
    const picks = [];
    const add = (list, apart) => {
      for (const one of list) {
        if (picks.length >= this.AREAS) return;
        if (Math.min(one.x, one.y, 1 - one.x, 1 - one.y) < 0.06) continue;
        if (picks.every((o) => Math.hypot(o.x - one.x, o.y - one.y) * km > apart)) picks.push(one);
      }
    };
    const best = (list) =>
      list
        .map((one) => [weigh(one), one])
        .filter(([v]) => v > 0)
        .sort((a, b) => b[0] - a[0])
        .map(([, one]) => one);
    const apart = clamp(km * 0.02, 0.4, 0.8);
    if (centre) add([this.middle(land, heart)], 0);
    add(best(areas.filter(({ rank }) => rank === 'neighborhood' || rank === 'macrohood')), apart);
    if (picks.length < 5) add(best(areas.filter(({ rank }) => rank === 'microhood')), apart);
    if (picks.length < 5) {
      const cells = [];
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) if (dense[j * n + i]) cells.push({ x: (i + 0.5) / n, y: (j + 0.5) / n });
      const spots = best(cells).slice(0, 400);
      const streets = spots.map((one) => {
        let [least, name] = [0.4 / km, ''];
        for (const street of named)
          for (let i = 0; i < street.line.length; i += 2) {
            const d = Math.hypot(street.line[i] - one.x, street.line[i + 1] - one.y);
            if (d < least) [least, name] = [d, street.name];
          }
        const h = GenMaps.height(land, one.x, one.y);
        return {
          ...one,
          kind: 'area',
          name: name.toUpperCase(),
          h,
          metres: GenMaps.metres(land, h),
          people: 0,
        };
      });
      const seen = new Set();
      add(
        streets.filter(({ name }) => name && !seen.has(name) && seen.add(name)),
        clamp(km * 0.08, 0.5, 2.5)
      );
    }
    return picks;
  },
  middle(land, [x, y]) {
    const h = GenMaps.height(land, x, y);
    const name = ['CA', 'US', 'AU', 'NZ'].includes(land.city.code) ? 'DOWNTOWN' : 'CENTRE';
    return { kind: 'area', name, x, y, h, metres: GenMaps.metres(land, h), people: 0 };
  },

  /* the water in a square `size` of the land across round x, y: areas, each its rings in 0–1 of the square */
  pond(ask, water, x, y, size) {
    const out = [];
    for (const tile of water) {
      const to = this.from(ask, tile, 4096);
      const [[x0, y1], [x1, y0]] = [to(-80, -80), to(4176, 4176)];
      if (x1 < x - size / 2 || x0 > x + size / 2 || y1 < y - size / 2 || y0 > y + size / 2) continue;
      for (const rings of tile.water)
        out.push(
          rings.map((ring) => {
            const line = new Float32Array(ring.length);
            for (let i = 0; i < ring.length; i += 2) {
              const [px, py] = to(ring[i], ring[i + 1]);
              line[i] = (px - x) / size + 0.5;
              line[i + 1] = (py - y) / size + 0.5;
            }
            return line;
          })
        );
    }
    return out;
  },
  /* → 1 where it's wet, in n × n points, south first */
  flood(areas, n) {
    const canvas = new OffscreenCanvas(n, n);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    for (const rings of areas) {
      ctx.beginPath();
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i += 2) ctx[i ? 'lineTo' : 'moveTo'](ring[i] * n, ring[i + 1] * n);
        ctx.closePath();
      }
      ctx.fill('evenodd');
    }
    const { data } = ctx.getImageData(0, 0, n, n);
    const out = new Uint8Array(n * n);
    for (let k = 0; k < out.length; k++) out[k] = data[k * 4 + 3] > 127 ? 1 : 0;
    return out;
  },

  /* ── close up ── */

  /* the close tiles round the picks, the first picks' first */
  around(spots, ask) {
    const most = ask.turns ? this.LISTED : this.MOST;
    const out = new Map();
    for (const { lat, lon } of spots) {
      for (const tile of this.tiles(lat, lon, this.BOX, 14)) {
        if (out.size >= most) return [...out.values()];
        out.set(tile.join('/'), tile);
      }
    }
    return [...out.values()];
  },
  position: ({ lat, lon, km }, { x, y }) => ({
    lat: lat + ((y - 0.5) * km) / 111.32,
    lon: lon + ((x - 0.5) * km) / 111.32 / Math.cos((lat * Math.PI) / 180),
  }),

  /* the streets of the close tiles round a place: [{ kind, name, line }], lines in 0–1 of a square `size` across round it */
  streetsBy(land, { x, y }, size) {
    const out = [];
    for (const tile of land.tiles.values()) {
      if (!tile) continue;
      const to = this.from(land.city, tile, tile.units);
      // (a tile is small enough to be straight)
      const [ax, ay] = to(0, 0);
      const [bx, by] = to(tile.units, tile.units);
      if (bx < x - size / 2 || ax > x + size / 2 || ay < y - size / 2 || by > y + size / 2) continue;
      for (const [kind, name, ...points] of tile.lines) {
        const line = new Float32Array(points.length);
        for (let i = 0; i < points.length; i += 2) {
          line[i] = (ax + ((bx - ax) * points[i]) / tile.units - x) / size + 0.5;
          line[i + 1] = (ay + ((by - ay) * points[i + 1]) / tile.units - y) / size + 0.5;
        }
        out.push({ kind, name: name ? tile.names[name - 1] : '', line });
      }
    }
    return out;
  },

  /* The square round a place: how near each of its points is to a main road (R), another street (G), a train line (B), and
     to the shore (A: over a half in the water). `parts` gathers what is in it, `pixels` draws it (0.15 s: the preview has
     a worker do it before it's needed, so it may use nothing but Places' two functions and flood). */
  parts(land, pick) {
    const size = this.BOX / land.km;
    const lists = [[], [], []];
    for (const { kind, line } of this.streetsBy(land, pick, size))
      if (kind < 12) lists[kind < 4 ? 0 : kind < 9 ? 1 : 2].push(line);
    return { lists, areas: this.pond(land.city, land.water, pick.x, pick.y, size) };
  },
  pixels({ lists, areas }) {
    const out = Places.ways(lists);
    const wet = this.flood(areas, this.FINE);
    const far = [1, 0].map((side) => Places.distances(wet, side));
    for (let k = 0; k < wet.length; k++)
      out[k * 4 + 3] = clamp(127.5 + (wet[k] ? far[0][k] - 0.5 : 0.5 - far[1][k]) * 4, 0, 255);
    return out;
  },

  /* have the next place's made while this one is looked at */
  worker: null,
  waiting: new Map(), // number → what to do with it
  soon(land, pick) {
    const { closer } = land;
    if (this.worker === 'none' || !closer || closer.all.has(pick) || closer.next.has(pick)) return;
    if (!this.worker) {
      const parts = (from, names) => names.map((name) => from[name]).join(',\n');
      const source = `'use strict';
        const clamp = ${clamp};
        const Places = { SIDE: ${Places.SIDE}, STREETS: ${Places.STREETS}, REACH: ${Places.REACH}, ${parts(Places, ['ways', 'distances'])} };
        const maker = { FINE: ${this.FINE}, ${parts(this, ['flood', 'pixels'])} };
        onmessage = ({ data: [n, some] }) => {
          const pixels = maker.pixels(some);
          postMessage([n, pixels], [pixels.buffer]);
        };`;
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      try {
        this.worker = new Worker(url);
      } catch {
        this.worker = 'none'; // made when it's needed instead
        return;
      }
      URL.revokeObjectURL(url);
      this.worker.onmessage = ({ data: [n, pixels] }) => {
        this.waiting.get(n)(pixels);
        this.waiting.delete(n);
      };
      this.worker.onerror = () => {
        this.worker = 'none';
        this.waiting.clear();
      };
    }
    closer.next.clear();
    closer.next.set(pick, null);
    const n = (this.count = (this.count || 0) + 1);
    this.waiting.set(n, (pixels) => closer.next.has(pick) && closer.next.set(pick, pixels));
    this.worker.postMessage([n, this.parts(land, pick)]);
  },

  /* …and the very first one's, before the map comes on (Ahead): after that each is asked for while the one before is shown */
  begin(land, pick) {
    const { gl } = Generators;
    if (land.closer && land.closer.gl === gl) return;
    land.closer = { gl, all: new Map(), next: new Map() };
    this.soon(land, pick);
  },

  /* what a zoom goes to, as a texture → { x, y, size, texture } */
  CLOSE_KEPT: 4,
  texture(gl, land, pick) {
    if (!land.closer || land.closer.gl !== gl) land.closer = { gl, all: new Map(), next: new Map() };
    const { all } = land.closer;
    let one = all.get(pick);
    if (!one) {
      const pixels = land.closer.next.get(pick) || this.pixels(this.parts(land, pick));
      land.closer.next.delete(pick);
      const N = this.FINE;
      one = { x: pick.x, y: pick.y, size: this.BOX / land.km, texture: Generators.texture(gl, gl.LINEAR) };
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      for (const [old, gone] of all) {
        if (all.size < this.CLOSE_KEPT) break;
        all.delete(old);
        gl.deleteTexture(gone.texture);
      }
    }
    all.delete(pick);
    all.set(pick, one); // the last asked for is last
    return one;
  },
  release(land) {
    if (!land.closer || land.closer.gl !== Generators.gl) return;
    for (const { texture } of land.closer.all.values()) land.closer.gl.deleteTexture(texture);
    land.closer = null;
  },

  /* names of streets in a view round a place (`wide` × `high` of the land): [{ x, y, name }], the ones there is most of,
     main ones first, each at one of its own points */
  signs(land, pick, wide, high, hash) {
    const size = this.BOX / land.km;
    const streets = new Map();
    for (const { kind, name, line } of this.streetsBy(land, pick, size)) {
      if (!name) continue;
      for (let i = 0; i + 3 < line.length; i += 2) {
        const [x, y] = [(line[i] + line[i + 2]) / 2 - 0.5, (line[i + 1] + line[i + 3]) / 2 - 0.5];
        if (Math.abs(x * size) > wide / 2 || Math.abs(y * size) > high / 2) continue;
        const long = Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]);
        if (!streets.has(name)) streets.set(name, { name, weight: 0, points: [] });
        const one = streets.get(name);
        one.weight += long * (kind < 4 ? 3 : kind < 5 ? 2 : 1);
        one.points.push([pick.x + x * size, pick.y + y * size]);
      }
    }
    return [...streets.values()]
      .sort((a, b) => b.weight - a.weight)
      .map(({ name, points }, i) => {
        const [x, y] = points[Math.floor(hash(i) * points.length)];
        return { x, y, name: name.toUpperCase() };
      });
  },
};
