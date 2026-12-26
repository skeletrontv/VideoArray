/* places.js: real places for the Maps style: Montreal, Toronto and other parts of Quebec and Ontario, packed with the
 * app, and the heights of anywhere else, downloaded once by latitude and longitude.
 *
 * Defines: PLACES, Places, PlaceStore
 *
 * A place is a square of `km` round a point, flat (its middle's scale all over), south to north like GenMaps' invented
 * lands: 512 × 512 heights, where there's water, streets and metro as distances to the nearest one (so lines stay sharp
 * however close it gets), buildings counted in 64 × 64 squares, and names. `places/<id>.js` holds one, packed by
 * tools/places/pack.py; it is loaded (a <script>, so it works from file://) when a recipe first asks for it.
 * Places.land(gen) → the land GenMaps draws, or null while it's on its way: the preview shows the background until then,
 * and a render waits (Generators.settle → Places.ready).
 *
 * Heights: Terrain Tiles (Mapzen / Tilezen, on AWS Open Data; in Canada from Natural Resources Canada's elevation data).
 * Streets, water, buildings and names: Overture Maps Foundation, © OpenStreetMap contributors, ODbL.
 */
'use strict';

/* id → [name in the list, its group, latitude, longitude, km across, title on the map] */
const PLACES = {
  montreal: ['Montreal', 'Montreal', 45.535, -73.66, 48, 'Montreal'],
  mountroyal: ['Mount Royal and downtown', 'Montreal', 45.508, -73.583, 9, 'Mount Royal'],
  oldmontreal: ['Old Montreal and the islands', 'Montreal', 45.508, -73.545, 6, 'Old Montreal'],
  downtownmontreal: ['Downtown Montreal', 'Montreal', 45.5015, -73.567, 4, 'Downtown Montreal'],
  toronto: ['Toronto', 'Toronto', 43.7, -79.4, 46, 'Toronto'],
  downtowntoronto: ['Downtown and the islands', 'Toronto', 43.648, -79.385, 8, 'Downtown Toronto'],
  donvalley: ['Don Valley', 'Toronto', 43.695, -79.355, 10, 'Don Valley'],
  scarborough: ['Scarborough Bluffs', 'Toronto', 43.72, -79.225, 10, 'Scarborough Bluffs'],
  quebeccity: ['Quebec City', 'Quebec', 46.84, -71.24, 26, 'Quebec City'],
  charlevoix: ['Charlevoix crater', 'Quebec', 47.53, -70.3, 62, 'Charlevoix'],
  saguenay: ['Saguenay fjord', 'Quebec', 48.27, -70.1, 50, 'Saguenay'],
  tremblant: ['Mont-Tremblant', 'Quebec', 46.23, -74.56, 24, 'Mont-Tremblant'],
  orford: ['Mont Orford and Memphremagog', 'Quebec', 45.28, -72.23, 30, 'Mont Orford'],
  chicchocs: ['Chic-Choc mountains', 'Quebec', 48.97, -66.05, 50, 'Chic-Chocs'],
  perce: ['Percé', 'Quebec', 48.52, -64.25, 16, 'Percé'],
  manicouagan: ['Manicouagan crater', 'Quebec', 51.4, -68.7, 110, 'Manicouagan'],
  ottawa: ['Ottawa and Gatineau', 'Ontario', 45.45, -75.76, 36, 'Ottawa Gatineau'],
  niagara: ['Niagara', 'Ontario', 43.13, -79.1, 34, 'Niagara'],
  hamilton: ['Hamilton escarpment', 'Ontario', 43.25, -79.88, 26, 'Hamilton'],
  bluemountains: ['Blue Mountains', 'Ontario', 44.47, -80.32, 34, 'Blue Mountains'],
  sudbury: ['Sudbury basin', 'Ontario', 46.6, -81.15, 76, 'Sudbury Basin'],
  thunderbay: ['Thunder Bay, Sleeping Giant', 'Ontario', 48.38, -89.0, 56, 'Thunder Bay'],
};

/* the places whose buildings come one by one, for the wireframe (places/<id>-blocks.js, tools/places/pack.py) */
const PLACE_BLOCKS = ['downtownmontreal'];

/* the heights of places typed in, by "latitude,longitude,km" */
const PlaceStore = new BrowserStore('videoarray-places', 'heights');

const Places = {
  SIDE: 512, //    heights each way
  STREETS: 1024, // points each way of the distances to streets
  REACH: 5, //     how far those go, in points
  KEPT: 6, //      places kept ready
  SQUARES: 64, //  squares each way that buildings and streets are counted in
  TILES: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium',

  lands: new Map(), //   key → land
  loading: new Map(), // key → the promise of it
  failed: new Map(), //  key → why
  waiting: {}, //        id → what to do with its file

  is: (land) => land in PLACES || land === 'anywhere' || land === 'city',

  /* "45.5, -73.6" → { lat, lon }, or null */
  parse(text) {
    const found = String(text || '').match(/^\s*(-?\d+(?:\.\d+)?)[\s,;]+(-?\d+(?:\.\d+)?)\s*$/);
    if (!found) return null;
    const [lat, lon] = [Number(found[1]), Number(found[2])];
    return Math.abs(lat) <= 80 && Math.abs(lon) <= 180 ? { lat, lon } : null;
  },

  key(gen) {
    if (gen.land === 'city') return CityMap.key(gen);
    if (gen.land !== 'anywhere') return gen.land;
    const at = this.parse(gen.at);
    return at && `${at.lat.toFixed(4)},${at.lon.toFixed(4)},${gen.km}`;
  },

  /* the land of a recipe, or null while it loads (or can't) */
  land(gen) {
    const key = this.key(gen);
    if (!key) return null;
    const land = this.lands.get(key);
    if (land) {
      this.lands.delete(key);
      this.lands.set(key, land); // the last asked for is last
      land.used = performance.now();
      return land;
    }
    this.load(key).catch(() => {});
    return null;
  },

  /* before a render: every place the recipes are of */
  async ready(gens) {
    const keys = new Set(
      gens.filter((gen) => gen.style === 'maps' && this.is(gen.land)).map((gen) => this.key(gen))
    );
    // (a render of more places than are kept keeps them all)
    this.KEPT = Math.max(this.KEPT, keys.size);
    for (const key of keys) if (key && !this.lands.has(key)) await this.load(key).catch(() => {});
  },

  load(key) {
    if (this.failed.has(key)) return Promise.reject(this.failed.get(key));
    if (this.loading.has(key)) return this.loading.get(key);
    if (this.lands.has(key)) return Promise.resolve(this.lands.get(key));
    const making =
      key in PLACES ? this.packed(key) : CityMap.asks.has(key) ? CityMap.load(key) : this.fetched(key);
    const loading = making
      .then((land) => {
        this.lands.set(key, land);
        land.used = performance.now();
        while (this.lands.size > this.KEPT) {
          const [old, gone] = this.lands.entries().next().value;
          if (land.used - gone.used < GenMaps.REST) break; // (cells show more places than that)
          this.lands.delete(old);
          GenMaps.release(gone);
        }
        return land;
      })
      .catch((error) => {
        this.failed.set(key, error);
        // a lost connection may come back
        if (!(key in PLACES)) setTimeout(() => this.failed.delete(key), 20000);
        console.warn(`No map of ${key}:`, error);
        throw error;
      })
      .finally(() => {
        this.loading.delete(key);
        Preview.dirty = true;
        if (UI.refreshPlace) UI.refreshPlace();
      });
    this.loading.set(key, loading);
    return loading;
  },

  /* ── the ones packed with the app ── */

  /* called by places/<id>.js */
  arrived(id, data) {
    if (this.waiting[id]) this.waiting[id](data);
  },

  /* what places/<id>.js brings */
  async script(id) {
    const data = await new Promise((resolve, reject) => {
      this.waiting[id] = resolve;
      const script = el('script', { src: `places/${id}.js` });
      script.onerror = () => reject(new Error(`places/${id}.js is missing`));
      script.onload = () => script.remove();
      document.head.append(script);
    });
    delete this.waiting[id];
    return data;
  },

  async packed(id) {
    const data = await this.script(id);
    const [, , lat, lon, km, title] = PLACES[id];
    const [heights, water, built, ...streets] = await Promise.all(
      [data.heights, data.water, data.built, ...data.streets].map((text) => this.inflate(text))
    );
    const N = this.SIDE;
    // each height was packed as how far it is from what its neighbours suggest
    const steps = this.numbers(heights);
    const metres = new Float32Array(N * N);
    const whole = new Int32Array(N * N);
    for (let k = 0; k < N * N; k++) {
      const i = k % N;
      const guess =
        k < N ? (i ? whole[k - 1] : 0) : i ? whole[k - 1] + whole[k - N] - whole[k - N - 1] : whole[k - N];
      whole[k] = guess + steps[k];
      metres[k] = data.low + whole[k] * data.step;
    }
    const wet = new Uint8Array(N * N * 4);
    for (let k = 0; k < wet.length; k++) wet[k] = (water[k >> 3] >> (7 - (k & 7))) & 1;
    const land = this.make({ id, lat, lon, km, title, metres, wet });
    const lines = streets.map((bytes) => this.lines(bytes));
    if (lines.some((list) => list.length)) {
      land.lines = lines; // (for the wireframe city)
      land.ways = this.ways(lines);
      land.streets = this.lengths(lines.slice(0, 2), km);
    }
    if (built) {
      const count = this.SQUARES ** 2;
      land.built = new Uint16Array(built.buffer.slice(0, count * 2));
      land.tall = built.subarray(count * 2);
    }
    this.name(land, data.names);
    await this.standBlocks(land);
    return land;
  },

  blocks: new Map(), // id → the promise of its buildings

  /* The real buildings on a land that has some: land.blocks = [{ x, y (0–1), outline: [east, north, …] metres from there,
     metres, guessed (its height isn't known), area (m²), name }], and land.blocksIn: { x, y, half } where they are. */
  async standBlocks(land) {
    for (const id of PLACE_BLOCKS) {
      const [, , lat, lon, km] = PLACES[id];
      const across = Math.cos((land.lat * Math.PI) / 180);
      const to = (east, north) => [
        0.5 + ((lon + east - land.lon) * 111.32 * across) / land.km,
        0.5 + ((lat + north - land.lat) * 111.32) / land.km,
      ];
      const [x, y] = to(0, 0);
      if (Math.min(x, y, 1 - x, 1 - y) < 0) continue;
      if (!this.blocks.has(id)) this.blocks.set(id, this.readBlocks(id));
      const list = await this.blocks.get(id).catch((error) => console.warn(`No buildings of ${id}:`, error));
      if (!list) continue;
      land.blocksIn = { x, y, half: km / 2 / land.km };
      const wide = 111320 * Math.cos((lat * Math.PI) / 180);
      land.blocks = list.map((one) => {
        const [bx, by] = to(one.east / wide, one.north / 111320);
        return { ...one, x: bx, y: by };
      });
    }
  },

  async readBlocks(id) {
    const data = await this.script(`${id}-blocks`);
    const from = this.numbers(await this.inflate(data.blocks));
    const out = [];
    let at = 1;
    for (let n = 0; n < from[0]; n++) {
      const count = from[at++];
      const high = from[at++];
      const points = [];
      let [x, y] = [0, 0];
      for (let i = 0; i < count; i++) points.push([(x += from[at++]) / 2, (y += from[at++]) / 2]);
      const east = points.reduce((sum, p) => sum + p[0], 0) / count;
      const north = points.reduce((sum, p) => sum + p[1], 0) / count;
      let area = 0;
      points.forEach(([px, py], i) => {
        const [qx, qy] = points[(i + 1) % count];
        area += (px * qy - qx * py) / 2;
      });
      out.push({
        east,
        north,
        outline: points.map(([px, py]) => [px - east, py - north]),
        metres: (high >> 1) / 2,
        guessed: !!(high & 1),
        area: Math.abs(area),
        name: data.names[n] || '',
      });
    }
    return out;
  },

  /* base64 → bytes (a statue is over a million letters: one by one through Uint8Array.from held a frame up for 80 ms) */
  bytes(text) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
    const letters = atob(text);
    const out = new Uint8Array(letters.length);
    for (let i = 0; i < out.length; i++) out[i] = letters.charCodeAt(i);
    return out;
  },
  async inflate(text) {
    if (!text) return null;
    const bytes = this.bytes(text);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  },

  /* signed whole numbers, 7 bits a byte, the sign in the lowest */
  numbers(bytes) {
    const out = [];
    for (let i = 0; i < bytes.length; ) {
      let value = 0;
      let shift = 0;
      let byte;
      do {
        byte = bytes[i++];
        value |= (byte & 127) << shift;
        shift += 7;
      } while (byte & 128);
      out.push((value >>> 1) ^ -(value & 1));
    }
    return out;
  },

  /* → lines, each [x, y, x, y, …] 0–1 */
  lines(bytes) {
    if (!bytes) return [];
    const from = this.numbers(bytes);
    const out = [];
    let at = 1;
    let x = 0;
    let y = 0;
    for (let n = from[0]; n > 0; n--) {
      const line = new Float32Array(from[at++] * 2);
      for (let i = 0; i < line.length; i += 2) {
        line[i] = (x += from[at++]) / 8192;
        line[i + 1] = (y += from[at++]) / 8192;
      }
      out.push(line);
    }
    return out;
  },

  /* how near each point is to a main road (R), another street (G) or the metro (B): 255 on it, 0 from REACH away */
  ways(lists) {
    const N = this.STREETS;
    const out = new Uint8Array(N * N * 4);
    const R = this.REACH;
    lists.forEach((list, channel) => {
      for (const line of list)
        for (let i = 0; i + 3 < line.length; i += 2) {
          const ax = line[i] * N - 0.5;
          const ay = line[i + 1] * N - 0.5;
          const dx = line[i + 2] * N - 0.5 - ax;
          const dy = line[i + 3] * N - 0.5 - ay;
          const long = dx * dx + dy * dy || 1;
          const [x0, x1] = [Math.min(ax, ax + dx) - R, Math.max(ax, ax + dx) + R];
          const [y0, y1] = [Math.min(ay, ay + dy) - R, Math.max(ay, ay + dy) + R];
          for (let y = Math.max(0, Math.ceil(y0)); y <= Math.min(N - 1, y1); y++)
            for (let x = Math.max(0, Math.ceil(x0)); x <= Math.min(N - 1, x1); x++) {
              const t = clamp(((x - ax) * dx + (y - ay) * dy) / long, 0, 1);
              const ex = ax + dx * t - x;
              const ey = ay + dy * t - y;
              const near = 255 * (1 - Math.sqrt(ex * ex + ey * ey) / R);
              const k = (y * N + x) * 4 + channel;
              if (near > out[k]) out[k] = near;
            }
        }
    });
    return out;
  },

  /* km of streets in each square */
  lengths(lists, km) {
    const N = this.SQUARES;
    const out = new Float32Array(N * N);
    for (const line of lists.flat())
      for (let i = 0; i + 3 < line.length; i += 2) {
        const dx = line[i + 2] - line[i];
        const dy = line[i + 3] - line[i + 1];
        const long = Math.hypot(dx, dy);
        const parts = Math.max(1, Math.ceil(long * N * 2));
        for (let p = 0; p < parts; p++) {
          const x = Math.floor((line[i] + (dx * (p + 0.5)) / parts) * N);
          const y = Math.floor((line[i + 1] + (dy * (p + 0.5)) / parts) * N);
          if (x >= 0 && y >= 0 && x < N && y < N) out[y * N + x] += (long * km) / parts;
        }
      }
    return out;
  },

  /* ── any land from its heights in metres and its water (twice as fine) ── */

  make({ id, lat, lon, km, title, metres, wet }) {
    const N = this.SIDE;
    // (a quarry or a wrong point shouldn't flatten the rest)
    const sorted = Float32Array.from(metres).sort();
    const base = sorted[Math.floor(sorted.length * 0.0005)];
    const top = Math.max(20, sorted[sorted.length - 1] - base);
    const h = metres.map((v) => clamp((v - base) / top, 0, 1));
    const far = [1, 0].map((side) => this.distances(wet, side));
    const shore = new Float32Array(N * N);
    let dry = 0;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        let sum = 0;
        for (const k of [0, 1, 2 * N, 2 * N + 1].map((o) => j * 4 * N + i * 2 + o))
          sum += wet[k] ? far[0][k] - 0.5 : 0.5 - far[1][k];
        shore[j * N + i] = sum / 8; // in points of the land, water above 0
        if (sum <= 0) dry++;
      }
    const land = {
      kind: id,
      real: true,
      side: N,
      km,
      lat,
      lon,
      h,
      sea: 0,
      base,
      top,
      shore,
      levels: new Map(),
    };
    land.dry = Math.round((dry * 100) / (N * N));
    land.areas = new Array(10).fill(0);
    for (let k = 0; k < h.length; k++) if (shore[k] <= 0) land.areas[Math.min(9, Math.floor(h[k] * 10))]++;
    land.areas = land.areas.map((count) => (count * 100) / Math.max(1, dry));
    land.name = title;
    land.peaks = [];
    return land;
  },

  /* how far each point is from the nearest one that isn't `side`: two sweeps */
  distances(wet, side) {
    const N = this.SIDE * 2;
    const far = new Float32Array(N * N);
    for (let k = 0; k < far.length; k++) far[k] = wet[k] === side ? 1e4 : 0;
    for (const way of [1, -1])
      for (let n = 0; n < N * N; n++) {
        const k = way > 0 ? n : N * N - 1 - n;
        if (!far[k]) continue;
        const i = k % N;
        const j = (k - i) / N;
        const before = way > 0 ? i > 0 : i < N - 1;
        const after = way > 0 ? i < N - 1 : i > 0;
        let least = before ? far[k - way] + 1 : 1e4;
        if (way > 0 ? j > 0 : j < N - 1) {
          const row = k - way * N;
          least = Math.min(least, far[row] + 1);
          if (before) least = Math.min(least, far[row - way] + Math.SQRT2);
          if (after) least = Math.min(least, far[row + way] + Math.SQRT2);
        }
        if (least < far[k]) far[k] = least;
      }
    return far;
  },

  /* the names on it, the most telling first: [kind, name, x, y, metres or people] each */
  name(land, names) {
    const turns = { peak: [], town: [], area: [], station: [] };
    for (const [kind, name, x, y, value] of names) {
      const h = GenMaps.height(land, x, y);
      const metres = GenMaps.metres(land, h);
      turns[kind].push({
        kind,
        name: name.toUpperCase(),
        x,
        y,
        h,
        metres,
        people: kind === 'town' ? value : 0,
      });
    }
    turns.peak.sort((a, b) => b.metres - a.metres);
    // a few of each in turn, so towns and stations don't wait for every hill
    const city = !!land.ways && land.km < 60;
    const order = city ? ['area', 'station', 'peak', 'town', 'area'] : ['peak', 'town', 'peak', 'area'];
    for (let some = true; some; ) {
      some = false;
      for (const kind of order) {
        const next = turns[kind].shift();
        if (!next) continue;
        some = true;
        land.peaks.push(next);
      }
    }
    if (!land.peaks.length) this.summits(land);
  },

  /* where nothing is named: the highest points */
  summits(land) {
    const N = this.SIDE;
    const found = [];
    const R = 7;
    for (let j = R; j < N - R; j += 1)
      for (let i = R; i < N - R; i += 1) {
        const v = land.h[j * N + i];
        if (v < 0.25) continue;
        let summit = true;
        for (let b = -R; b <= R && summit; b++)
          for (let a = -R; a <= R; a++)
            if (land.h[(j + b) * N + i + a] > v) {
              summit = false;
              break;
            }
        if (summit) found.push({ x: (i + 0.5) / N, y: (j + 0.5) / N, h: v });
      }
    found.sort((a, b) => b.h - a.h);
    for (const one of found) {
      if (land.peaks.length >= 22) break;
      if (land.peaks.some((other) => Math.hypot(one.x - other.x, one.y - other.y) < 0.075)) continue;
      const metres = GenMaps.metres(land, one.h);
      land.peaks.push({ ...one, kind: 'peak', name: `POINT ${land.peaks.length + 1}`, metres });
    }
  },

  /* ── anywhere else ── */

  /* The heights round a point, from the open Terrain Tiles: only the tiles' numbers are asked for, nothing about the
     project. Kept in this browser (PlaceStore), and saved with the clips (Bundle). */
  async fetched(key) {
    const [lat, lon, km] = key.split(',').map(Number);
    const metres = new Float32Array(await this.heights(key, lat, lon, km));
    const title = this.title(lat, lon);
    const land = this.make({ id: 'anywhere', lat, lon, km, title, metres, wet: this.still(metres) });
    this.summits(land);
    return land;
  },
  async heights(key, lat, lon, km) {
    let record = await PlaceStore.get(key).catch(() => null);
    if (!record) {
      record = { key, heights: await this.download(lat, lon, km) };
      PlaceStore.put(record).catch((error) => console.warn('Could not keep the heights', error));
    }
    return record.heights;
  },
  title(lat, lon) {
    const places = [Math.abs(lat).toFixed(2), Math.abs(lon).toFixed(2)];
    return `${places[0]}${lat < 0 ? 'S' : 'N'} ${places[1]}${lon < 0 ? 'W' : 'E'}`;
  },

  async download(lat, lon, km) {
    const N = this.SIDE;
    const round = Math.cos((lat * Math.PI) / 180);
    const degrees = km / 111.32;
    const zoom = clamp(Math.round(Math.log2((40075 * round * N) / 256 / km) + 0.3), 3, 14);
    const world = 256 * 2 ** zoom;
    const px = (x) => ((lon + ((x - 0.5) * degrees) / round + 180) / 360) * world;
    const py = (y) => {
      const r = ((lat + (y - 0.5) * degrees) * Math.PI) / 180;
      return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * world;
    };
    const [x0, x1] = [Math.floor(px(0) / 256), Math.floor(px(1) / 256)];
    const [y0, y1] = [Math.floor(py(1) / 256), Math.floor(py(0) / 256)];
    const wide = (x1 - x0 + 1) * 256;
    const high = (y1 - y0 + 1) * 256;
    const canvas = new OffscreenCanvas(wide, high);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tiles = 2 ** zoom;
    const jobs = [];
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        jobs.push(
          (async () => {
            const across = ((x % tiles) + tiles) % tiles;
            const answer = await fetch(`${this.TILES}/${zoom}/${across}/${y}.png`, {
              credentials: 'omit',
              referrerPolicy: 'no-referrer',
            });
            if (!answer.ok) throw new Error(`The height server answered ${answer.status}`);
            const picture = await createImageBitmap(await answer.blob(), {
              colorSpaceConversion: 'none',
              premultiplyAlpha: 'none',
            });
            ctx.drawImage(picture, (x - x0) * 256, (y - y0) * 256);
          })()
        );
    await Promise.all(jobs);
    const { data } = ctx.getImageData(0, 0, wide, high);
    const at = (x, y) => {
      const k = (clamp(y, 0, high - 1) * wide + clamp(x, 0, wide - 1)) * 4;
      return data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768;
    };
    const out = new Float32Array(N * N);
    for (let j = 0; j < N; j++) {
      const gy = py((j + 0.5) / N) - y0 * 256 - 0.5;
      const y = Math.floor(gy);
      for (let i = 0; i < N; i++) {
        const gx = px((i + 0.5) / N) - x0 * 256 - 0.5;
        const x = Math.floor(gx);
        const [a, b] = [gx - x, gy - y];
        out[j * N + i] =
          (at(x, y) * (1 - a) + at(x + 1, y) * a) * (1 - b) +
          (at(x, y + 1) * (1 - a) + at(x + 1, y + 1) * a) * b;
      }
    }
    return out.buffer;
  },

  /* Heights don't say where the water is: the sea (0 and below), and big stretches that are perfectly level. */
  still(metres) {
    const N = this.SIDE;
    const level = new Uint8Array(N * N);
    for (let k = 0; k < level.length; k++) {
      const i = k % N;
      const v = metres[k];
      const same = (other) => other < 0 || other >= N * N || Math.abs(metres[other] - v) < 0.02;
      level[k] =
        v <= 0 || (same(i ? k - 1 : -1) && same(i < N - 1 ? k + 1 : -1) && same(k - N) && same(k + N));
    }
    const wet = new Uint8Array(N * N * 4);
    const seen = new Uint8Array(N * N);
    for (let start = 0; start < level.length; start++) {
      if (!level[start] || seen[start]) continue;
      const patch = [start];
      seen[start] = 1;
      for (let n = 0; n < patch.length; n++) {
        const k = patch[n];
        const i = k % N;
        for (const next of [i ? k - 1 : -1, i < N - 1 ? k + 1 : -1, k - N, k + N])
          if (next >= 0 && next < N * N && level[next] && !seen[next]) {
            seen[next] = 1;
            patch.push(next);
          }
      }
      if (patch.length < 60) continue;
      for (const k of patch) {
        const i = k % N;
        const at = ((k - i) / N) * 4 * N + i * 2;
        wet[at] = wet[at + 1] = wet[at + 2 * N] = wet[at + 2 * N + 1] = 1;
      }
    }
    return wet;
  },

  /* ── reading it ── */

  /* 45.50884 N 73.58781 W */
  coordinates(land, x, y) {
    const degrees = land.km / 111.32;
    const lat = land.lat + (y - 0.5) * degrees;
    const lon = land.lon + ((x - 0.5) * degrees) / Math.cos((land.lat * Math.PI) / 180);
    return [
      `${Math.abs(lat).toFixed(4)} ${lat < 0 ? 'S' : 'N'}`,
      `${Math.abs(lon).toFixed(4)} ${lon < 0 ? 'W' : 'E'}`,
    ];
  },

  /* buildings and km of streets for each km² of a square, and its tallest building in metres (0: nobody says) */
  counts(land, x, y, side) {
    const N = this.SQUARES;
    const [x0, x1] = [x - side / 2, x + side / 2].map((v) => clamp(Math.floor(v * N), 0, N - 1));
    const [y0, y1] = [y - side / 2, y + side / 2].map((v) => clamp(Math.floor(v * N), 0, N - 1));
    let built = 0;
    let streets = 0;
    let tall = 0;
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const k = j * N + i;
        if (land.built) built += land.built[k];
        if (land.streets) streets += land.streets[k];
        if (land.tall) tall = Math.max(tall, land.tall[k]);
      }
    const area = (((x1 - x0 + 1) * (y1 - y0 + 1)) / N ** 2) * land.km ** 2;
    return { built: built / area, streets: streets / area, tall };
  },

  /* buildings in `n` strips of a square, west to east, smoothed between the squares they're counted in */
  across(land, x, y, side, n) {
    const N = this.SQUARES;
    const at = (i, j) => land.built[clamp(j, 0, N - 1) * N + clamp(i, 0, N - 1)];
    return Array.from({ length: n }, (_, k) => {
      const gx = (x + ((k + 0.5) / n - 0.5) * side) * N - 0.5;
      const i = Math.floor(gx);
      let sum = 0;
      for (let r = 0; r < 8; r++) {
        const j = Math.floor((y + ((r + 0.5) / 8 - 0.5) * side) * N);
        sum += this.mixed(at(i, j), at(i + 1, j), gx - i);
      }
      return sum;
    });
  },
  mixed: (a, b, k) => a + (b - a) * k,
};
