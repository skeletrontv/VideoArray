/* statues.js: the scanned statues of the live sources' Statues style, packed with the app (statues/<id>.js, made by
 * tools/statues/pack.py), and what is built from them: their stone at five levels of detail, wireframes and blocks.
 *
 * Defines: STATUES, Statues
 *
 * A statue is 2 high, stands on 0 and looks along z. Its file is loaded (a <script>, so it works from file://) when a
 * recipe first asks for it: Statues.has(ids) → are they all there; the preview shows the background until then, and a
 * render waits (Generators.settle → Statues.ready). Everything here is plain numbers; genstatues.js puts them on the
 * graphics card.
 *
 * Where the scans come from: statues/LICENSE.md.
 */
'use strict';

/* id → who it is of */
const STATUES = {
  mary: 'Penelope, a mourning woman under a veil',
  shepherd: 'A shepherd boy',
  altar: 'Saint Anne with Mary and the child Jesus',
  eve: 'Eve',
  satan: 'Pan, a goat-legged god',
  christ: 'The crucified Christ, without his cross',
  pieta: "Michelangelo's Pietà",
};

const Statues = {
  scans: new Map(), //   id → { levels: [{ points, triangles, at }], bytes, from, size, steps }
  loading: new Map(), // id → the promise of it
  failed: new Map(), //  id → why
  waiting: {}, //        id → what to do with its file

  /* called by statues/<id>.js */
  arrived(id, data) {
    if (this.waiting[id]) this.waiting[id](data);
  },

  /* Are all of these there? Asks for those that aren't. */
  has(ids) {
    const missing = ids.filter((id) => !this.scans.has(id));
    for (const id of missing) this.load(id).catch(() => {});
    return !missing.length;
  },

  /* before a render */
  async ready(ids) {
    for (const id of ids) await this.load(id).catch(() => {});
  },

  load(id) {
    if (this.scans.has(id)) return Promise.resolve(this.scans.get(id));
    if (this.failed.has(id)) return Promise.reject(this.failed.get(id));
    if (this.loading.has(id)) return this.loading.get(id);
    const loading = this.unpacked(id)
      .then((scan) => {
        this.scans.set(id, scan);
        return scan;
      })
      .catch((error) => {
        this.failed.set(id, error);
        Diagnostics.note('statue missing');
        console.warn(`No statue ${id}:`, error);
        throw error;
      })
      .finally(() => {
        this.loading.delete(id);
        Preview.dirty = true;
      });
    this.loading.set(id, loading);
    return loading;
  },

  /* what is in statues/<id>.js */
  async file(id) {
    const data = await new Promise((resolve, reject) => {
      this.waiting[id] = resolve;
      const script = el('script', { src: `statues/${id}.js` });
      script.onerror = () => reject(new Error(`statues/${id}.js is missing`));
      script.onload = () => script.remove();
      document.head.append(script);
    });
    delete this.waiting[id];
    return data;
  },

  async unpacked(id) {
    const data = await this.file(id);
    const bytes = await Places.inflate(data.data);
    let at = 0;
    const levels = data.levels.map(([points, triangles]) => {
      const level = { points, triangles, at };
      at += triangles * 3 * 2 + points * (5 * 3 + 2);
      return level;
    });
    return { ...data, levels, bytes, data: null };
  },

  /* bytes of a point in `mesh`: its place (3 × 16 bits), how much light reaches it and how thick the stone is (8 each), its
     normal (3 × 16, and 2 spare) */
  STRIDE: 16,

  /* a level of detail → { points: an ArrayBuffer, index: a Uint16Array, scale, from } (a place × scale + from) */
  mesh(id, which) {
    const scan = this.scans.get(id);
    const { points, triangles, at } = scan.levels[which];
    const { bytes } = scan;
    const index = new Uint16Array(triangles * 3);
    let from = at;
    for (let i = 0, high = -1; i < index.length; i++) {
      index[i] = high + 1 - (bytes[from + i] | (bytes[from + index.length + i] << 8));
      if (index[i] > high) high = index[i];
    }
    from += index.length * 2;
    const buffer = new ArrayBuffer(points * this.STRIDE);
    const whole = new Uint16Array(buffer);
    const small = new Uint8Array(buffer);
    const signed = new Int16Array(buffer);
    // each kept as how far it is from the one before
    const column = (each) => {
      for (let i = 0, value = 0; i < points; i++) {
        const d = bytes[from + i] | (bytes[from + points + i] << 8) | (bytes[from + 2 * points + i] << 16);
        value += d & 1 ? -(d + 1) / 2 : d / 2;
        each(i, value);
      }
      from += points * 3;
    };
    for (let k = 0; k < 3; k++) column((i, value) => (whole[i * 8 + k] = value));
    const across = new Uint16Array(points);
    column((i, value) => (across[i] = value));
    column((i, value) => {
      // a normal is a place on a square folded into eight sides
      let x = (across[i] / 1023) * 2 - 1;
      let y = (value / 1023) * 2 - 1;
      const z = 1 - Math.abs(x) - Math.abs(y);
      if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
      const long = 32767 / Math.hypot(x, y, z);
      signed.set([x * long, y * long, z * long], i * 8 + 4);
    });
    for (let k = 0; k < 2; k++, from += points)
      for (let i = 0; i < points; i++) small[i * this.STRIDE + 6 + k] = bytes[from + i];
    // (WebGL hands over 16 bits as 0–1)
    return { points: buffer, index, scale: (65535 / scan.steps) * scan.size, from: scan.from };
  },

  /* a level's triangles one by one, for their edges → numbers: place, normal, which corner (0–2) */
  wires(id, which) {
    const { points, index, scale, from } = this.mesh(id, which);
    const whole = new Uint16Array(points);
    const signed = new Int16Array(points);
    const out = new Float32Array(index.length * 7);
    index.forEach((point, i) => {
      for (let k = 0; k < 3; k++) {
        out[i * 7 + k] = (whole[point * 8 + k] / 65535) * scale + from[k];
        out[i * 7 + 3 + k] = signed[point * 8 + 4 + k] / 32767;
      }
      out[i * 7 + 6] = i % 3;
    });
    return out;
  },

  /* ── its blocks ── */

  made: new Map(), // "id many" → blocks()'s answer, the last used last
  MADE: 14,
  asked: new Set(),
  worker: null,
  noWorker: false,

  /* blocks(), kept: on the page it takes up to a quarter of a second */
  cubes(id, many) {
    const key = `${id} ${many}`;
    const out = this.made.get(key) || this.blocks(id, many);
    this.keep(key, out);
    return out;
  },
  keep(key, blocks) {
    this.made.delete(key);
    this.made.set(key, blocks);
    if (this.made.size > this.MADE) this.made.delete(this.made.keys().next().value);
  },
  /* …made by a worker, for a scan that's there and will be shown soon */
  getReady(id, many) {
    const key = `${id} ${many}`;
    if (this.made.has(key) || this.asked.has(key) || this.noWorker) return;
    try {
      this.worker ||= this.startWorker();
    } catch {
      this.noWorker = true;
      return;
    }
    this.asked.add(key);
    const scan = this.scans.get(id);
    const level = scan.levels.at(-1);
    const bytes = scan.bytes.slice(level.at);
    this.worker.postMessage(
      [key, id, many, { ...scan, levels: [{ ...level, at: 0 }], bytes }],
      [bytes.buffer]
    );
  },
  /* (from the functions' own source, as `file://` can't load worker files: `mesh` and `blocks` may use nothing else) */
  startWorker() {
    const source = `'use strict';
      const maker = { scans: new Map(), STRIDE: ${this.STRIDE}, ${this.mesh}, ${this.blocks} };
      onmessage = ({ data: [key, id, many, scan] }) => {
        maker.scans.set(id, scan);
        const blocks = maker.blocks(id, many);
        maker.scans.clear();
        postMessage([key, blocks], [blocks.buffer]);
      };`;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    const end = () => {
      worker.terminate();
      this.worker = null;
      this.asked.clear();
    };
    worker.onmessage = ({ data: [key, blocks] }) => {
      if (!this.made.has(key)) this.keep(key, blocks);
      this.asked.delete(key);
      if (!this.asked.size) end();
    };
    worker.onerror = () => {
      this.noWorker = true; // made as they're drawn instead
      end();
    };
    return worker;
  },

  /* its surface in cubes, `many` to its height → numbers for each: middle, normal, how much light reaches it */
  blocks(id, many) {
    const { points, index, scale, from } = this.mesh(id, this.scans.get(id).levels.length - 1);
    const whole = new Uint16Array(points);
    const small = new Uint8Array(points);
    const signed = new Int16Array(points);
    const size = 2 / many;
    const cells = new Map();
    const add = (x, y, z, point) => {
      const at = [x, y, z].map((value) => Math.floor(value / size));
      const key = (at[0] + 512) * 1048576 + (at[1] + 512) * 1024 + at[2] + 512;
      let cell = cells.get(key);
      if (!cell) cells.set(key, (cell = { at, sum: [0, 0, 0, 0], n: 0 }));
      for (let k = 0; k < 3; k++) cell.sum[k] += signed[point * 8 + 4 + k];
      cell.sum[3] += small[point * this.STRIDE + 6] / 255;
      cell.n++;
    };
    const place = (point) => [0, 1, 2].map((k) => (whole[point * 8 + k] / 65535) * scale + from[k]);
    for (let i = 0; i < index.length; i += 3) {
      const corners = [0, 1, 2].map((k) => place(index[i + k]));
      const [a, b, c] = corners;
      // enough points of a triangle that no cube it goes through is missed by much
      const long = Math.max(
        ...[a, b, c].map((p, k) => Math.hypot(...p.map((v, j) => v - corners[(k + 1) % 3][j])))
      );
      const steps = Math.min(12, Math.ceil(long / size) + 1);
      for (let u = 0; u <= steps; u++)
        for (let v = 0; u + v <= steps; v++) {
          const [p, q] = [u / steps, v / steps];
          const r = 1 - p - q;
          const nearest = r >= p && r >= q ? 0 : p >= q ? 1 : 2;
          add(...[0, 1, 2].map((k) => a[k] * r + b[k] * p + c[k] * q), index[i + nearest]);
        }
    }
    const out = new Float32Array(cells.size * 7);
    let i = 0;
    for (const { at, sum, n } of cells.values()) {
      const long = Math.hypot(sum[0], sum[1], sum[2]) || 1;
      out.set([...at.map((value) => (value + 0.5) * size), sum[0] / long, sum[1] / long, sum[2] / long, sum[3] / n], i); // prettier-ignore
      i += 7;
    }
    return out;
  },
};
