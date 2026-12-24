/* tiles.js: reads the open world map: Overture Maps' vector tiles, a few big files on a public server that a page may read
 * parts of (also from file://, with no key).
 *
 * Defines: MapTiles
 *
 * Each theme (transportation, base, divisions, places) is one PMTiles file of over a hundred gigabytes: a header, an index
 * of tiles by their number along a Hilbert curve (in two steps), then the tiles, each a gzipped Mapbox Vector Tile. Only
 * the few parts asked for are fetched. The server keeps the last two monthly releases, so `release()` looks up the newest.
 *
 * MapTiles.read(theme, zoom, x, y, layers) → { layer: [{ kind, props, lines }] }: `lines` in parts of the tile (0–1, y
 * down), `kind` 1 points, 2 lines, 3 areas.
 *
 * Overture Maps Foundation, © OpenStreetMap contributors, ODbL.
 */
'use strict';

const MapTiles = {
  SERVER: 'https://overturemaps-extras-us-west-2.s3.amazonaws.com',
  AT_ONCE: 8, // questions to the server at a time

  newest: null, //       the promise of the newest release's name
  files: new Map(), //   theme → the promise of its header and first index
  leaves: new Map(), //  the index's second steps, by theme and place
  bytes: 0, //           fetched since the page opened
  asking: 0,
  queue: [],

  async ask(url, headers = {}) {
    if (this.asking >= this.AT_ONCE) await new Promise((go) => this.queue.push(go));
    this.asking++;
    try {
      for (let turn = 0; ; turn++) {
        const answer = await fetch(url, {
          headers,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        }).catch((error) => {
          if (turn > 1) throw error;
        });
        if (answer && answer.ok) {
          const got = await answer.arrayBuffer();
          this.bytes += got.byteLength;
          return got;
        }
        if (turn > 1 || (answer && answer.status < 500))
          throw new Error(`The map server answered ${answer ? answer.status : 'nothing'}`);
        await new Promise((go) => setTimeout(go, 400 * 2 ** turn));
      }
    } finally {
      this.asking--;
      const next = this.queue.shift();
      if (next) next();
    }
  },

  release() {
    this.newest ||= this.ask(`${this.SERVER}/?list-type=2&prefix=tiles/&delimiter=/`)
      .then((got) => {
        const names = new TextDecoder().decode(got).match(/tiles\/\d{4}-\d\d-\d\d\.\d+/g);
        if (!names) throw new Error('The map server has no release');
        return names.sort().pop();
      })
      .catch((error) => {
        this.newest = null;
        throw error;
      });
    return this.newest;
  },

  async part(theme, from, length) {
    const release = await this.release();
    return this.ask(`${this.SERVER}/${release}/${theme}.pmtiles`, {
      Range: `bytes=${from}-${from + length - 1}`,
    });
  },

  async unzip(buffer) {
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  },

  file(theme) {
    if (!this.files.has(theme)) {
      const reading = (async () => {
        const start = await this.part(theme, 0, 16384);
        const view = new DataView(start);
        const at = (k) => Number(view.getBigUint64(k, true));
        if (new TextDecoder().decode(start.slice(0, 7)) !== 'PMTiles' || view.getUint8(7) !== 3)
          throw new Error('The map server has changed its files');
        const root = this.index(await this.unzip(start.slice(at(8), at(8) + at(16))));
        return { root, leaves: at(40), data: at(56), most: view.getUint8(101) };
      })();
      reading.catch(() => this.files.delete(theme));
      this.files.set(theme, reading);
    }
    return this.files.get(theme);
  },

  /* an index: tile numbers, how many in a row are the same tile, and where */
  index(bytes) {
    const from = { bytes, at: 0 };
    const count = this.number(from);
    const list = Array.from({ length: count }, () => ({}));
    let id = 0;
    for (const one of list) one.id = id += this.number(from);
    for (const one of list) one.run = this.number(from);
    for (const one of list) one.length = this.number(from);
    list.forEach((one, i) => {
      const offset = this.number(from);
      one.offset = offset || !i ? offset - 1 : list[i - 1].offset + list[i - 1].length;
    });
    return list;
  },

  /* 7 bits a byte, the lowest first (over 32 bits too) */
  number(from) {
    let value = 0;
    let scale = 1;
    let byte;
    do {
      byte = from.bytes[from.at++];
      value += (byte & 127) * scale;
      scale *= 128;
    } while (byte & 128);
    return value;
  },

  /* a tile's number: all of the zooms before, then along a Hilbert curve */
  id(zoom, x, y) {
    let id = (4 ** zoom - 1) / 3;
    for (let s = 2 ** (zoom - 1); s >= 1; s /= 2) {
      const rx = x & s ? 1 : 0;
      const ry = y & s ? 1 : 0;
      id += s * s * ((3 * rx) ^ ry);
      if (!ry) {
        if (rx) [x, y] = [s - 1 - (x & (s - 1)), s - 1 - (y & (s - 1))];
        [x, y] = [y, x];
      }
    }
    return id;
  },

  /* the last in an index that isn't after a number */
  find(list, id) {
    let [low, high] = [0, list.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (list[middle].id <= id) low = middle;
      else high = middle - 1;
    }
    return list[low];
  },

  async read(theme, zoom, x, y, layers) {
    const file = await this.file(theme);
    const id = this.id(zoom, x, y);
    let list = file.root;
    let one;
    for (let step = 0; step < 4; step++) {
      one = this.find(list, id);
      if (!one || one.id > id) return {};
      if (one.run) break;
      const key = `${theme} ${one.offset}`;
      if (!this.leaves.has(key)) {
        const { offset, length } = one;
        const reading = this.part(theme, file.leaves + offset, length)
          .then((got) => this.unzip(got))
          .then((bytes) => this.index(bytes));
        reading.catch(() => this.leaves.delete(key));
        this.leaves.set(key, reading);
        while (this.leaves.size > 24) this.leaves.delete(this.leaves.keys().next().value);
      }
      list = await this.leaves.get(key);
    }
    if (id >= one.id + one.run) return {}; // (nothing there: open sea)
    return this.decode(await this.unzip(await this.part(theme, file.data + one.offset, one.length)), layers);
  },

  /* ── a tile: Mapbox Vector Tile 2 ── */

  /* the fields of a message: each(number, value or bytes) */
  fields(bytes, each) {
    const from = { bytes, at: 0 };
    while (from.at < bytes.length) {
      const key = this.number(from);
      const type = key & 7;
      if (type === 0) each(key >> 3, this.number(from));
      else if (type === 2) {
        const length = this.number(from);
        each(key >> 3, bytes.subarray(from.at, (from.at += length)));
      } else {
        const length = type === 1 ? 8 : 4;
        each(key >> 3, bytes.slice(from.at, (from.at += length)));
      }
    }
  },

  decode(bytes, layers) {
    const out = {};
    const text = (some) => new TextDecoder().decode(some);
    this.fields(bytes, (n, layer) => {
      if (n !== 3) return;
      let name = '';
      let extent = 4096;
      const [keys, values, features] = [[], [], []];
      this.fields(layer, (k, v) => {
        if (k === 1) name = text(v);
        else if (k === 2) features.push(v);
        else if (k === 3) keys.push(text(v));
        else if (k === 4) values.push(v);
        else if (k === 5) extent = v;
      });
      if (!layers.includes(name)) return;
      const known = new Map();
      const value = (i) => {
        if (!known.has(i))
          this.fields(values[i], (k, v) => {
            const read = (method, size) => new DataView(v.buffer, v.byteOffset, size)[method](0, true);
            known.set(
              i,
              k === 1 ? text(v)
              : k === 2 ? read('getFloat32', 4)
              : k === 3 ? read('getFloat64', 8)
              : k === 6 ? (v % 2 ? -(v + 1) / 2 : v / 2)
              : k === 7 ? !!v
              : v
            ); // prettier-ignore
          });
        return known.get(i);
      };
      out[name] = features.map((feature) => {
        const one = { kind: 0, props: {}, lines: [] };
        let shape = null;
        this.fields(feature, (k, v) => {
          if (k === 2) {
            const from = { bytes: v, at: 0 };
            while (from.at < v.length) one.props[keys[this.number(from)]] = value(this.number(from));
          } else if (k === 3) one.kind = v;
          else if (k === 4) shape = v;
        });
        if (shape) one.lines = this.shape(shape, extent);
        return one;
      });
    });
    return out;
  },

  /* moves and lines → [[x, y, x, y, …], …], an area's rings closed */
  shape(bytes, extent) {
    const from = { bytes, at: 0 };
    const lines = [];
    let [x, y] = [0, 0];
    const step = () => {
      const v = this.number(from);
      return v % 2 ? -(v + 1) / 2 : v / 2;
    };
    while (from.at < bytes.length) {
      const what = this.number(from);
      const line = lines[lines.length - 1];
      if ((what & 7) === 7) line.push(line[0], line[1]);
      else
        for (let n = what >> 3; n > 0; n--) {
          x += step();
          y += step();
          if ((what & 7) === 1) lines.push([x / extent, y / extent]);
          else line.push(x / extent, y / extent);
        }
    }
    return lines;
  },
};
