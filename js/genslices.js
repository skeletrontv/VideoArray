/* genslices.js: the live sources' Picture slices style: black and white stills of a folder of yours, nearly all black. Each hit shows
 * another slice of the picture's brightness (only the sky, only the stone, only the shadows), its edge crumbling into grain.
 *
 * Defines: GEN_SLICE_ORDERS, GEN_SLICE_GAPS, GEN_SLICE_LINES, GEN_SLICE_TONES, GEN_SLICE_WALLS, GEN_SLICE_SOUND, GEN_SLICE_DEFAULTS,
 *          GenSlices (and adds its looks to GEN_LOOKS, its shader to GenShapes)
 *
 * What the sound does, each by a setting that says which hits (GEN_SOURCES):
 *   cutOn    another slice, bright for two frames, then dull; till the next hit it stutters on (hold, swap, drop)
 *   fillOn   some of the windows fill in for a few frames, white on black or black on white
 *   lineOn   one frame of the thin outline
 * Every gen.every beats the next picture comes, after a few black frames. With nothing to hear one slice slides evenly through each
 * picture and nothing flashes.
 *
 * What a picture needs is worked out once, when it is loaded (`prepare`, gensliceprep.js, in a worker; a render does it on the spot).
 * Without a folder it plays the drawn ones of genslicepictures.js.
 *
 * Time goes in ticks, about 30 a second (`rate`). `moment` is what one picture shows at a tick: a function of the recipe, the
 * hits and the tick alone. The flash limit needs to know what came before: `limited` plays the ticks forward and dims those that would
 * flash a part of a screen more than MOST_FLASHES times within a second (`Flashes`); from fixed places on (ERA), so a jump and a render
 * give the same.
 *
 * On a wall (GenWeave.wall: a video matrix group, or the Live view's Wall) each screen has a picture of its own, or one goes across all.
 */
'use strict';

const GEN_SLICE_ORDERS = { turn: 'In turn', shuffle: 'Shuffled' };
const GEN_SLICE_GAPS = { mix: 'Mix', 2: '2', 3: '3', 4: '4', 5: '5' };
const GEN_SLICE_LINES = { off: 'Off', hits: 'Hits', always: 'All' };
const GEN_SLICE_TONES = { mix: 'Mix', white: 'White', black: 'Black' };
const GEN_SLICE_WALLS = { turns: 'In turn', each: 'One each', one: 'Across all' };
const GEN_SLICE_SOUND = { cutOn: 'Slices on', fillOn: 'Windows on', lineOn: 'Outline on' };
const GEN_SLICE_DEFAULTS = {
  pictures: '', //        a folder of the image library (its id); '': the drawn ones
  pictureOrder: 'turn', // a GEN_SLICE_ORDERS name
  blackFor: 'mix', //     frames of black before the next picture: a GEN_SLICE_GAPS name
  cutOn: 'bass',
  fillOn: 'mid',
  lineOn: 'high',
  cutWidth: 0.5, //       0–1: the slices' width (0.5: as they are in SLICES)
  cutPlace: 0.5, //       0–1: darker or lighter ones
  cutSlide: 0.5, //       0–1: how far a slice slides while it shows
  cutHold: 0.38, //       what comes after a slice until the next hit: shares of holding it…
  cutSwap: 0.37, //       …another one…
  cutDrop: 0.25, //       …and black
  filmGrain: 0.5, //      0–1
  clumps: 0.5, //         0–1: the soft noise that eats into the edge in patches
  dull: 0.54, //          0–1: how bright it stays after a hit
  outlines: 'hits', //    a GEN_SLICE_LINES name
  fillShare: 0.5, //      0–1: how many of the windows
  fillTone: 'mix', //     a GEN_SLICE_TONES name
  closeUp: true, //       a close-up halfway through each picture
  whiteFlash: false, //   a white frame as a picture comes
  flashLimit: true,
  acrossWall: 'turns', // a GEN_SLICE_WALLS name
};
Object.assign(GEN_LOOK_BASE, GEN_SLICE_DEFAULTS);

Object.assign(
  GEN_LOOKS,
  Object.fromEntries(
    [
      ['stills', 'Picture slices', {}],
      ['stillsoutline', 'Picture slices, outlines', { outlines: 'always', cutWidth: 0.3, cutDrop: 0.5 }],
      ['stillsred', 'Picture slices, red', { colour: '#ff3a24', back: '#080202' }],
    ].map(([key, label, more]) => [
      key,
      [label, { style: 'stills', every: 4, vary: 'own', colour: '#f0ede9', back: '#080808', ...more }],
    ])
  )
);

/* ── the flash limit ── */

/* Counts how often each part of the screens gets brighter, and says how far a frame must be dimmed so that none does so more than
   GenSlices.MOST_FLASHES times within a second. A flash is a rise in brightness of a tenth of white or more and the fall
   after it (WCAG 2.3.1); STEP is half of that, since what is measured here is an estimate, and what may still show is judged by the
   most it could be. */
class Flashes {
  STEP = 0.05;
  constructor(count, rate) {
    this.rate = rate; //                         ticks a second
    this.low = new Float32Array(count); //       the darkest since the last fall, or while `up` the brightest since the rise
    this.up = new Uint8Array(count);
    this.rises = new Int32Array(count * GenSlices.MOST_FLASHES).fill(-1e6); // the ticks of the latest ones, the oldest first
    this.caps = new Map(); //                    what was dimmed stays so for as long as it shows
  }

  /* → how much of `light` (each part's brightness, 0–1, linear; `most`: at most) may show at `tick`: 1, or less. `id`: what is showing. */
  allow({ light, most: peak }, tick, id) {
    const most = GenSlices.MOST_FLASHES;
    let share = this.caps.get(id) ?? 1;
    for (let i = 0; i < light.length; i++)
      if (
        !this.up[i] &&
        tick - this.rises[i * most] <= this.rate &&
        peak[i] * share - this.low[i] >= this.STEP
      )
        share = Math.min(share, (this.low[i] + this.STEP * 0.8) / peak[i]);
    if (share < 1) this.caps.set(id, share);
    for (let i = 0; i < light.length; i++) {
      const now = light[i] * share;
      if (this.up[i]) {
        if (now > this.low[i]) this.low[i] = now;
        else if (this.low[i] - now >= this.STEP) {
          this.up[i] = 0;
          this.low[i] = now;
        }
      } else if (now - this.low[i] >= this.STEP) {
        this.up[i] = 1;
        this.low[i] = now;
        this.rises.copyWithin(i * most, i * most + 1, (i + 1) * most);
        this.rises[(i + 1) * most - 1] = tick;
      } else if (now < this.low[i]) this.low[i] = now;
    }
    return share;
  }
}

const GenSlices = {
  SIDE: 1024, //   a prepared picture's texture
  COARSE: 128, //   …and its small copy, for the flash limit
  KEEP: 40, //     prepared pictures kept (4 MB each)
  TEXTURES: 24, // …and those on the graphics card
  FILL: 0.45, //   an edge brighter than this goes on beside the picture, a darker one ends in black

  /* the slices: from, to (spread brightness, 0–1; past 1: no upper end) */
  SLICES: [
    [0.68, 1.3], // the sky
    [0.4, 0.68], // the middle
    [0.13, 0.4], // the dark
    [0.52, 0.62], // a thin one
    [0.3, 1.3], // most of it
  ],
  FRAMES: [4, 6, 9, 13], //              how long one stays
  SLIDES: [0, 0.006, -0.006, 0.012], //  how far one slides a frame
  NEAR: 0.06, // seconds: a hit this close to a new picture is the picture's

  normalise(out, pick) {
    out.pictures = typeof out.pictures === 'string' ? out.pictures : '';
    out.pictureOrder = pick(out.pictureOrder, GEN_SLICE_ORDERS, 'turn');
    out.blackFor = pick(String(out.blackFor), GEN_SLICE_GAPS, 'mix');
    out.outlines = pick(out.outlines, GEN_SLICE_LINES, 'hits');
    out.fillTone = pick(out.fillTone, GEN_SLICE_TONES, 'mix');
    out.acrossWall = pick(out.acrossWall, GEN_SLICE_WALLS, 'turns');
    for (const key of Object.keys(GEN_SLICE_SOUND)) out[key] = pick(out[key], GEN_SOURCES, 'off');
    for (const key of this.AMOUNTS) out[key] = clamp(Number(out[key]) || 0, 0, 1);
    out.closeUp = out.closeUp !== false;
    out.whiteFlash = out.whiteFlash === true;
    out.flashLimit = out.flashLimit !== false;
    if (out.style === 'stills') out.finish = 'plain'; // (it has no other)
  },
  AMOUNTS: Object.keys(GEN_SLICE_DEFAULTS).filter((key) => typeof GEN_SLICE_DEFAULTS[key] === 'number'),

  /* a number 0–1 that whole numbers decide */
  hash(...numbers) {
    let h = 0x811c9dc5;
    for (const n of numbers) {
      h = Math.imul(h ^ (n | 0), 0x01000193);
      h ^= h >>> 15;
    }
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  },

  /* ── the pictures ── */

  /* those it plays → [{ key, image (null: a drawn one) }] */
  list(gen) {
    if (!gen.pictures) return SLICE_PICTURES.map((name) => ({ key: `drawn:${name}`, name, image: null }));
    return Images.listFor({ kind: 'images', id: gen.pictures }).map((image) => ({ key: image.id, image }));
  },
  /* why there is nothing to see, or '' */
  problem(gen) {
    if (this.list(gen).length) return '';
    const name = gen.pictures.split('/').pop();
    const folder = Images.folder(gen.pictures);
    if (!folder) return `The folder "${name}" isn't loaded. Add it again, or pick another.`;
    const loading = folder.imageIds.some((id) => Images.image(id).status === 'loading');
    return loading ? `Reading "${name}"…` : `No pictures in "${name}".`;
  },

  prepared: new Map(), // key → { image, side, pixels, small, sides, spots, windows, aspect, texture, gl }, the last used last
  queue: [], //           those asked for, the first next
  busy: null,
  worker: null,
  noWorker: false,
  version: 0, //          counts those prepared

  /* its pixels, at most SIDE long */
  read(one) {
    const { bitmap, width, height } = one.image || {};
    const canvas = one.image ? null : SlicePictures.canvas(one.name);
    const [w, h] = canvas ? [canvas.width, canvas.height] : [width, height];
    const k = Math.min(1, this.SIDE / Math.max(w, h));
    const size = [w, h].map((v) => Math.max(16, Math.round(v * k)));
    const own = new OffscreenCanvas(...size).getContext('2d', { willReadFrequently: true });
    own.imageSmoothingQuality = 'high';
    own.fillStyle = '#000';
    own.fillRect(0, 0, ...size);
    own.drawImage(canvas || bitmap, 0, 0, ...size);
    return { data: own.getImageData(0, 0, ...size).data, w: size[0], h: size[1], aspect: w / h };
  },
  keep(one, aspect, made) {
    this.prepared.set(one.key, { ...made, key: one.key, image: one.image, aspect, texture: null, gl: null });
    for (const [key, old] of this.prepared) {
      if (this.prepared.size <= this.KEEP) break;
      this.prepared.delete(key);
      if (old.texture && old.gl === Generators.gl) old.gl.deleteTexture(old.texture);
    }
    this.version++;
  },

  /* `one` of the list, prepared; or null: it's being done (never while rendering) */
  get(one) {
    const have = this.prepared.get(one.key);
    if (have && have.image === one.image) {
      this.prepared.delete(one.key);
      this.prepared.set(one.key, have);
      return have;
    }
    if (Cameras.live && !this.noWorker) {
      if (!this.queue.some(({ key }) => key === one.key)) this.queue.push(one);
      this.next();
      return null;
    }
    const { data, w, h, aspect } = this.read(one);
    this.keep(one, aspect, slicePrep(data, w, h, this.SIDE, this.COARSE));
    return this.prepared.get(one.key);
  },
  /* the next one waiting to the worker */
  next() {
    if (this.busy) return;
    const one = this.queue.shift();
    if (!one) {
      if (this.worker) this.worker.terminate();
      this.worker = null;
      return;
    }
    if (one.image && one.image.status !== 'ready') return this.next();
    try {
      this.worker ||= this.startWorker();
      const { data, w, h, aspect } = this.read(one);
      this.busy = { one, aspect };
      this.worker.postMessage([data, w, h, this.SIDE, this.COARSE], [data.buffer]);
    } catch (error) {
      console.warn('No picture for Picture slices:', error);
      this.busy = null;
      this.noWorker = !this.worker;
      Preview.dirty = true;
    }
  },
  /* (from the function's own source: `file://` can't load worker files) */
  startWorker() {
    const source = `'use strict';
      ${slicePrep}
      onmessage = ({ data }) => {
        const made = slicePrep(...data);
        postMessage(made, [made.pixels.buffer, made.small.buffer]);
      };`;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = ({ data }) => {
      const { one, aspect } = this.busy;
      this.busy = null;
      this.keep(one, aspect, data);
      Preview.dirty = true;
      this.next();
    };
    worker.onerror = () => {
      this.noWorker = true; // done on the page instead
      this.busy = this.worker = null;
      this.queue = [];
      Preview.dirty = true;
    };
    return worker;
  },

  /* before a render: until its folder's files are read (10 s at most) */
  async ready(gen) {
    const folder = gen.pictures && Images.folder(gen.pictures);
    const loading = () =>
      folder && folder.imageIds.some((id) => (Images.image(id) || {}).status === 'loading');
    for (let tries = 0; loading() && tries < 200; tries++)
      await new Promise((resolve) => setTimeout(resolve, 50));
  },

  /* Which picture screen `slot` of `slots` has in a turn: of the first `count`, no two screens the same while there are enough */
  picked(gen, seed, turn, slot, slots, count) {
    const from = turn * slots;
    const lap = Math.floor(from / count);
    const place = (from % count) + slot;
    if (gen.pictureOrder === 'turn') return (place + (slots > 1 ? lap : 0)) % count;
    const deal = (n) => {
      const order = Array.from({ length: count }, (_, i) => i);
      const random = seededRandom((seed * 31 + n * 7919 + 17) >>> 0);
      for (let i = count - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      return order;
    };
    const order = deal(lap);
    // (not the one that was just there)
    if (slots === 1 && lap && count > 1 && order[0] === deal(lap - 1)[count - 1] && place < 2)
      return order[1 - place];
    return order[place % count];
  },

  /* ── when ── */

  /* ticks a second: the composition's frames, or every other one above 30 */
  rate: (project) =>
    project.fps > 30 ? project.fps / Math.ceil(project.fps / 30) : Math.max(8, project.fps),

  /* the latest hit of `source` at `time` → { index, time } or null */
  hit(project, time, source) {
    if (source === 'off') return null;
    const kept = Sound.liveHits(project, source);
    if (kept) {
      const last = kept.findLast((one) => one.clock <= time + 1e-6);
      return last ? { index: last.index, time: last.clock } : null;
    }
    return Sound.lastHit(project, time, source, Generators.beatAt(project, time));
  },

  /* What there is to go by at `time` → { silent, turn, start, next (seconds; next Infinity: nobody knows), half (seconds, or null),
     hits: { cutOn, fillOn, lineOn }, first (the number of the slices' hit that came with the picture) } */
  heard(gen, project, time, vary, silent) {
    const beat = Generators.beatAt(project, time);
    const index = Math.max(0, beat.index);
    const turn = Math.floor((index + vary.phase) / gen.every);
    const from = turn * gen.every - vary.phase; // (its first beat)
    const at = (number) => (number <= 0 ? 0 : GenScenes.timeAt(project, number));
    let start = at(from);
    if (start < 0) start = time - 1000; // (a live input only knows its last beats)
    const middle = from + Math.floor(gen.every / 2);
    const half = gen.closeUp && gen.every > 1 && index >= middle && middle > 0 ? at(middle) : null;
    const hits = {};
    for (const key of Object.keys(GEN_SLICE_SOUND)) {
      const hit = silent ? null : this.hit(project, time, gen[key]);
      hits[key] = hit && hit.time > start - this.NEAR ? hit : null;
    }
    const with_ = silent ? null : this.hit(project, start + this.NEAR, gen.cutOn);
    return {
      silent,
      turn,
      start,
      next: this.expected(project, index, from + gen.every, time),
      half,
      hits,
      first: with_ ? with_.index : -1,
    };
  },
  /* When beat `number` will come. A live input can't say: as far apart as its latest were, and if it's late, any moment now. */
  expected(project, index, number, time) {
    if (!Sound.liveBeats(project)) return GenScenes.timeAt(project, number);
    if (number !== index + 1) return Infinity;
    const clocks = Sound.liveHits(project, 'beat')
      .map((one) => one.clock)
      .filter((clock) => clock <= time + 1e-6)
      .slice(-5);
    if (clocks.length < 3) return Infinity;
    const gaps = clocks.slice(1).map((clock, i) => clock - clocks[i]);
    const gap = gaps.sort((a, b) => a - b)[gaps.length >> 1];
    const next = clocks.at(-1) + gap;
    return gap < 0.2 || gap > 1.5 || time > next + 0.12 ? Infinity : Math.max(next, time);
  },

  /* ── what ── */

  /* slice `kind` as the settings have it → [from, to] */
  slice(gen, kind, slide) {
    let [low, high] = this.SLICES[kind];
    const wide = Math.pow(4, gen.cutWidth - 0.5);
    const shift = (gen.cutPlace - 0.5) * 0.6 + slide;
    if (high > 1) low = 1 - (1 - low) * wide;
    else {
      const [middle, half] = [(low + high) / 2, ((high - low) / 2) * wide];
      [low, high] = [middle - half, middle + half + shift];
    }
    low = clamp(low + shift, 0.06, 0.95);
    return [low, Math.max(high, low + 0.03)];
  },
  /* which slice the nth of a picture is: the sky, the middle and the dark in some order, then any but the last one */
  kind(seed, turn, n) {
    if (n < 3) {
      const first = Math.floor(this.hash(seed, turn, 1) * 3);
      const way = this.hash(seed, turn, 2) < 0.5 ? 1 : 2;
      return (first + n * way) % 3;
    }
    const roll = (one) => Math.floor(this.hash(seed, turn, one, 3) * this.SLICES.length);
    const last = n === 3 ? this.kind(seed, turn, 2) : roll(n - 1);
    return roll(n) === last ? (last + 1) % this.SLICES.length : roll(n);
  },
  other(than, roll) {
    const list = this.SLICES.map((_, i) => i).filter((i) => i !== than);
    return list[Math.floor(roll * list.length)];
  },

  /* What one picture shows at `tick` (`seed`: the screen's own) → { id (what is showing), close, low, high, age (frames), level, line,
     white, fill (−1–1: below 0 the windows are black), fillFrom, fillShare, dirt (where in the clouds) } */
  moment(gen, heard, tick, rate, seed) {
    const { turn, start, half, hits } = heard;
    const out = { id: '', close: half !== null, low: 0, high: 0, age: 0, level: 0, line: 0, white: 0, fill: 0, fillFrom: 0, fillShare: 0, dirt: 0 }; // prettier-ignore
    const since = (time) => tick - Math.ceil(time * rate - 1e-4); // frames
    const black =
      gen.blackFor === 'mix' ? 2 + Math.floor(this.hash(seed, turn, 4) * 4) : Number(gen.blackFor);
    if (since(heard.next) >= -black) return { ...out, id: 'black' };
    if (heard.silent) {
      // a slice as wide as the middle one, once down through the picture
      const long = Math.max(0.1, heard.next - start);
      const way = clamp((tick / rate - start) / long, 0, 1);
      const wide = 0.28 * Math.pow(4, gen.cutWidth - 0.5);
      const low = 0.84 - (0.84 - 0.08) * way + (gen.cutPlace - 0.5) * 0.3;
      return { ...out, id: 'still', low, high: low + wide, age: 6, level: 0.5 + 0.5 * gen.dull, line: gen.outlines === 'always' ? 0.3 : 0 }; // prettier-ignore
    }

    // the latest of: the picture coming, its close-up, a hit
    const cut = half === null ? start : half;
    const hit = hits.cutOn && hits.cutOn.time > cut + this.NEAR ? hits.cutOn : null;
    const latest = hits.cutOn && hits.cutOn.time > start + this.NEAR ? hits.cutOn.index - heard.first : 0;
    const nth = Math.max(0, latest) + (half === null ? 0 : 1);
    const n = Math.max(0, since(hit ? hit.time : cut));
    const event = this.hash(seed, turn, nth, 5) * 1e9;

    // …and what it has come to since: held, another one, or black
    let kind = this.kind(seed, turn, nth);
    let born = 0;
    let off = false;
    let part = 0;
    const all = gen.cutHold + gen.cutSwap + gen.cutDrop;
    for (let at = 0; part < 500; ) {
      at += this.FRAMES[Math.floor(this.hash(event, part, 6) * this.FRAMES.length)];
      if (n < at) break;
      part++;
      const roll = this.hash(event, part, 7) * all;
      off = all > 0 && roll >= gen.cutHold + gen.cutSwap;
      if (!(all > 0) || roll < gen.cutHold) continue;
      if (off) continue;
      kind = this.other(kind, this.hash(event, part, 8));
      born = at;
    }
    const age = n - born;
    const slide = this.SLIDES[Math.floor(this.hash(event, born, 9) * this.SLIDES.length)] * 2 * gen.cutSlide;
    [out.low, out.high] = this.slice(gen, kind, slide * Math.min(age, 40));
    const dirt = Math.floor(this.hash(event, born, 17) * 997); // (the clumps: their own for each slice)
    Object.assign(out, { id: `${turn}:${nth}:${part}`, dirt, age, level: off ? 0 : n < 2 ? 1 : gen.dull });

    const { fillOn, lineOn } = hits;
    if (fillOn) {
      const ago = since(Math.max(fillOn.time, start));
      const own = (salt) => this.hash(seed, fillOn.index, salt);
      const long = 3 + Math.floor(own(10) * 3);
      if (ago >= 0 && ago < long && gen.fillShare > 0) {
        const dark = gen.fillTone === 'black' || (gen.fillTone === 'mix' && own(11) < 0.5);
        const level = ago < 2 ? 0.96 : 0.8;
        const fillShare = clamp((0.18 + 0.32 * own(12)) * 2 * gen.fillShare, 0, 1);
        Object.assign(out, { fill: dark ? -1 : level, fillFrom: own(13), fillShare });
        // (white on black, or black in all there is to see)
        if (dark) Object.assign(out, { low: 0.1, high: 1.6, level: level * 0.9 });
        else out.level *= 0.3;
        out.id += `:${fillOn.index}`;
      }
    }
    if (gen.outlines !== 'off') {
      const now = lineOn && since(Math.max(lineOn.time, start)) === 0;
      out.line = now ? 0.62 : gen.outlines === 'always' ? 0.3 : 0;
      if (now) out.id += 'l';
    }
    if (gen.whiteFlash && !hit && half === null && n === 0) out.white = 0.9;
    return out;
  },

  /* The part of a picture a screen shows → [x, y, w, h], 0–1 across it, y down; it may reach past the picture's sides
     (`aspect` the screen's, width ÷ height). An upright picture on a wide screen isn't cropped to a strip: its sides are filled.
     `across` a wall: closer, and past its sides comes its mirror image, so no screen is left without. */
  view(picture, aspect, close, seed, turn, across) {
    const ratio = picture.aspect / aspect;
    let [w, h] = [1, 1];
    const shown = (share) => (across ? Math.max(share, 0.45) : share >= 0.6 ? share : 0.8);
    if (ratio < 1) {
      h = shown(ratio);
      w = h / ratio;
    } else {
      w = shown(1 / ratio);
      h = w * ratio;
    }
    if (!close) return [0.5 - w / 2, 0.5 - h / 2, w, h];
    const { spots } = picture;
    const [x, y] = spots[Math.floor(this.hash(seed, turn, 14) * spots.length)] || [0.5, 0.5];
    const zoom = (across ? 1.3 : 1.9) + (across ? 0.3 : 0.7) * this.hash(seed, turn, 15);
    const place = (middle, size) => (size >= 1 ? 0.5 - size / 2 : clamp(middle - size / 2, 0, 1 - size));
    return [place(x, w / zoom), place(y, h / zoom), w / zoom, h / zoom];
  },

  /* ── a whole frame ── */

  /* All that is drawn at `tick`, before the flash limit → [{ seed, moment, picture, screens: [{ at, view }] }] (at: a place in the whole
     picture, 0–1, y down); `late`: some are still being prepared */
  units(gen, heard, tick, rate, vary, aspect) {
    const { wall } = GenWeave;
    const whole = [[0, 0, 1, 1]];
    const screens = wall ? wall.screens : whole;
    const { turn } = heard;
    const across = gen.acrossWall === 'one' || (gen.acrossWall === 'turns' && turn % 2 === 1);
    const list = this.list(gen);
    const each = wall && !across;
    const slots = each ? screens.length : 1;
    const shift = wall || vary.cell === null ? 0 : Math.floor(this.hash(vary.cell, 16) * 997); // (cells side by side start at different ones)
    const out = [];
    let late = false;
    for (let slot = 0; slot < slots; slot++) {
      const seed = vary.seed + slot * 7919;
      const pick = (n) =>
        list[this.picked(gen, vary.seed, n + shift, slot, wall ? screens.length : 1, list.length)];
      let picture = this.get(pick(turn));
      if (!picture) {
        late = true;
        picture = list.map(({ key }) => this.prepared.get(key)).find(Boolean); // (any that's there, meanwhile)
      }
      this.ahead.add(pick(turn + 1));
      if (!picture) continue;
      const moment = this.moment(gen, heard, tick, rate, seed);
      if (!picture.windows && moment.fill) this.unfilled(gen, moment);
      const shape = each ? (screens[slot][2] * wall.aspect) / screens[slot][3] : wall ? wall.aspect : aspect;
      const [x, y, w, h] = this.view(picture, shape, moment.close, seed, turn, wall && !each);
      const part = (at) => ({ at, view: [x + at[0] * w, y + at[1] * h, at[2] * w, at[3] * h] });
      out.push({
        seed,
        moment,
        picture,
        folds: !!wall && !each,
        screens: each ? [{ at: screens[slot], view: [x, y, w, h] }] : screens.map(part),
      });
    }
    return { units: out, late };
  },
  ahead: new Set(),
  /* (no windows in this picture: the slice as it was) */
  unfilled(gen, moment) {
    if (moment.fill > 0) moment.level /= 0.3;
    moment.fill = 0;
  },

  /* ── the flash limit ── */

  MOST_FLASHES: 3, // a second, on any part of any screen
  ERA: 20, //     seconds: played forward from every one of these…
  BEFORE: 8, //   …beginning this much earlier
  runs: [], //    [{ key, era, tick, screens: Map(unit → Flashes), frame, next }], the last used last

  POINTS: [36, 24], // measured on a screen, in parts of
  PART: [6, 6],

  looks: new Map(), // a picture and a view → its brightness, outline and windows at the points
  look(picture, view, folds) {
    // (the view to the last digit: two that only nearly agree would each get whichever came first)
    const key = `${folds}|${picture.key}|${view.join()}`;
    let look = this.looks.get(key);
    if (look && look.small === picture.small) return look;
    const [across, down] = this.POINTS;
    const { small, sides } = picture;
    const N = this.COARSE;
    // (`part`: which part of the screen a point is in; `light` 0–255, or 256 and up: past the picture's nth side; `line` 0–255)
    look = { small, light: new Uint16Array(across * down), line: new Uint8Array(across * down), own: new Uint8Array(across * down), part: new Uint8Array(across * down) }; // prettier-ignore
    look.sides = Float32Array.from(sides, (v) => (v > this.FILL ? v : 0));
    for (let j = 0; j < down; j++)
      for (let i = 0; i < across; i++) {
        const place = [view[0] + ((i + 0.5) / across) * view[2], view[1] + ((j + 0.5) / down) * view[3]];
        const [x, y] = folds ? place.map((v) => 1 - Math.abs(1 - (((v % 2) + 2) % 2))) : place;
        const beside = [x < 0, x > 1, y < 0, y > 1].findIndex(Boolean);
        const [px, py] = [x, y].map((v) => clamp(Math.floor(v * N), 0, N - 1));
        const at = (py * N + px) * 3;
        const n = j * across + i;
        look.part[n] = Math.floor(j / this.PART[1]) * (across / this.PART[0]) + Math.floor(i / this.PART[0]);
        if (beside >= 0) look.light[n] = 256 + beside;
        else {
          look.light[n] = small[at];
          look.line[n] = small[at + 1];
          look.own[n] = small[at + 2];
        }
      }
    if (this.looks.size > 80) this.looks.clear();
    this.looks.set(key, look);
    return look;
  },
  kinds: {
    lights: Float32Array.from({ length: 256 }, (_, n) => n / 255),
    slices: new Float64Array(260),
    peaks: new Float64Array(260),
    overs: new Float64Array(256),
    fills: new Uint8Array(256),
  },
  /* how bright each part of a unit's screens is, before its dimming (linear, 0–1) → { light, most (with what lies just outside the slice) } */
  measure(gen, { moment, picture, screens, folds }) {
    const [across, down] = this.POINTS;
    const [pw, ph] = this.PART;
    const cols = across / pw;
    const parts = cols * (down / ph);
    const out = new Float32Array(parts * screens.length);
    const peak = new Float32Array(parts * screens.length);
    const { low, high, level, fill, fillFrom, fillShare, line, white } = moment;
    if (!(level || fill || line || white)) return { light: out, most: peak };
    const { grain, clump } = this.noise(gen, moment.age);
    const top = Math.min(high, 1) - low;
    const size = pw * ph;
    const near = 0.02 + 0.15 * clump;
    // every point is one of a few kinds, so what each comes to is worked out once: this runs for thousands of points a frame,
    // and for all the frames of an era when a render or a jump begins
    const { lights, slices, peaks, overs, fills } = this.kinds;
    const flash = Math.pow(white, 2.2);
    const drawn = Math.pow(line, 2.2);
    for (let n = 0; n < 256; n++) overs[n] = Math.max(lights[n] * drawn, flash);
    if (fill) for (let n = 1; n < 256; n++) fills[n] = (n / 256 + fillFrom) % 1 < fillShare ? 1 : 0;
    else fills.fill(0);
    const filled = fill > 0 ? Math.pow(fill, 2.2) : 0;
    const slice = (light, n) => {
      slices[n] = peaks[n] = 0;
      if (!(light > 0.05 && level)) return;
      // the share of its pixels the noise leaves in the slice
      const loose = Math.max(0.02, 0.6 * grain + 0.6 * clump * (light * 0.6 + 0.4));
      const inside = (near) => clamp((light - low + near) / loose + 0.5, 0, 1) * clamp((high - light + near) / loose + 0.5, 0, 1); // prettier-ignore
      const share = inside(near);
      if (!share) return; // (nor without `near` then; most are outside, and Math.pow is what takes long)
      const tone = Math.min(1, level * (0.62 + 0.38 * clamp((light - low) / top, 0, 1)));
      const bright = Math.pow(tone, 2.2);
      slices[n] = bright * inside(0);
      peaks[n] = bright * share;
    };
    for (let n = 0; n < 256; n++) slice(lights[n], n);
    screens.forEach(({ view }, s) => {
      const look = this.look(picture, view, folds);
      look.sides.forEach((light, n) => slice(light, 256 + n));
      const { light, line, own, part } = look;
      const from = s * parts;
      for (let n = 0; n < light.length; n++) {
        const over = overs[line[n]];
        const window = fills[own[n]];
        const most = window ? filled : peaks[light[n]];
        if (!(most > 0 || over > 0)) continue; // (dark: most of a picture)
        const lit = window ? filled : slices[light[n]];
        const to = from + part[n];
        out[to] += (lit > over ? lit : over) / size;
        peak[to] += (most > over ? most : over) / size;
      }
    });
    return { light: out, most: peak };
  },
  noise(gen, age) {
    const t = Math.min(age, 45);
    return { grain: 0.32 * gen.filmGrain * (1 + t * 0.072), clump: 0.68 * gen.clumps * (1 + t * 0.036) };
  },

  /* The frame at `tick`, every unit with its `share` of the brightness. `make(tick)`: units() there; `again`: a run can start anywhere
     (a live input's hits can't be played again: from here on, then). While it plays the run of the next era gets ready, a little
     a frame, so nothing holds up as it begins; one that comes on later has been made ready before (getReady). */
  limited(gen, key, tick, rate, again, make) {
    const run = this.run(key, tick, rate, again);
    if (run.tick === tick && run.version !== this.version) run.tick--; // (a picture has arrived since)
    while (run.tick < tick) this.step(gen, run, rate, make(run.tick + 1));
    const next = again && Cameras.live && this.following(run, tick, rate);
    for (let n = 0; next && n < 2 && next.tick < next.end; n++)
      this.step(gen, next, rate, make(next.tick + 1));
    return run.frame;
  },
  /* the run for `key` at `tick`, now the last used: its era's, from wherever that has got to, else a new one from the era's start.
     (One that can't be played again, `again` false, goes on for up to 3 s without being asked for.) */
  run(key, tick, rate, again) {
    const long = Math.floor(this.ERA * rate);
    const era = again ? Math.floor(tick / long) : null;
    const fits = (one) =>
      !!one && one.era === era && tick >= one.tick && (again || tick - one.tick <= 3 * rate);
    const at = this.runs.findIndex((one) => one.key === key && (fits(one) || fits(one.next)));
    let run = at < 0 ? null : this.runs.splice(at, 1)[0];
    if (run && !fits(run)) run = run.next;
    run ||= this.begin(key, era, again ? Math.max(0, era * long - Math.floor(this.BEFORE * rate)) : tick);
    this.runs.push(run);
    if (this.runs.length > 80) this.runs.shift();
    return run;
  },
  begin(key, era, from) {
    return { key, era, tick: from - 1, screens: new Map(), frame: null, next: null };
  },
  /* the next era's run, once it's time to begin it (`end`: how far it may go), or null */
  following(run, tick, rate) {
    const long = Math.floor(this.ERA * rate);
    const before = Math.floor(this.BEFORE * rate);
    const end = (run.era + 1) * long;
    if (end - tick >= before) return null;
    run.next ||= this.begin(run.key, run.era + 1, end - before);
    run.next.end = end - 1;
    return run.next;
  },
  /* a run's next tick: `frame` is units() there */
  step(gen, run, rate, frame) {
    run.tick++;
    run.version = this.version;
    run.frame = frame;
    for (const unit of frame.units) {
      const light = this.measure(gen, unit);
      const which = `${unit.screens.length}:${unit.seed}`;
      if (!run.screens.has(which)) run.screens.set(which, new Flashes(light.light.length, rate));
      const allowed = run.screens.get(which).allow(light, run.tick, unit.moment.id);
      unit.share = Math.pow(allowed, 1 / 2.2);
    }
  },

  /* ── ready before it comes on ──
     A run begins up to ERA + BEFORE seconds back: hundreds of ticks at once, a hitch as a source comes on (up to 330 ms for five of them on
     the user's laptop). So while the preview plays it looks LEAD seconds ahead for the ones coming, and keeps their runs up with
     the time from then on, SHARE ms a frame. They end up with the same as without. */
  LEAD: 8,
  EVERY: 400, // ms between two looks ahead
  SHARE: 2, //  ms a frame
  planning: null, // while Compositor.rehearse runs: the jobs found, key → { gen, rate, make, until }
  jobs: new Map(),
  lookedAt: 0,
  getReady(project, { time, lap = 0 }, scale) {
    const started = performance.now();
    if (!Generators.sent(project).some((gen) => gen.style === 'stills' && gen.flashLimit) || Sound.liveOn()) {
      this.jobs.clear();
      return;
    }
    if (started - this.lookedAt >= this.EVERY || started < this.lookedAt) {
      this.lookedAt = started;
      this.plan(project, time, lap, scale);
    }
    if (!this.jobs.size) return;
    for (const [key, job] of this.jobs) {
      if (started > job.until) {
        this.jobs.delete(key);
        continue;
      }
      if (performance.now() - started > this.SHARE) break;
      const tick = Math.floor(time * job.rate + 1e-4);
      const run = this.run(key, tick, job.rate, true);
      const catchUp = (one, to) => {
        while (one.tick < to) {
          if (performance.now() - started > this.SHARE) return false;
          const frame = job.make(one.tick + 1);
          if (frame.late) return true; // (its picture is being prepared: on with it when that's there)
          this.step(job.gen, one, job.rate, frame);
        }
        return true;
      };
      const next = catchUp(run, tick) && this.following(run, tick, job.rate);
      if (next) catchUp(next, next.end);
      // (the others first the next time)
      this.jobs.delete(key);
      this.jobs.set(key, job);
    }
    this.ahead.clear();
  },
  /* the limited sources on screen LEAD seconds from now → jobs */
  plan(project, time, lap, scale) {
    let at = time + this.LEAD;
    if (!showing(project) && at >= project.exportDuration) {
      at -= project.exportDuration;
      lap++;
      if (at >= project.exportDuration) return;
    }
    const seen = Scenes.lap;
    this.planning = new Map();
    try {
      const shown = Scenes.at(project, at, lap);
      Compositor.rehearse(shown, Layout.compute(shown), at, scale);
      const until = performance.now() + (this.LEAD + 2) * 1000;
      for (const [key, job] of this.planning) this.jobs.set(key, { ...job, until });
    } finally {
      this.planning = null;
      Scenes.lap = seen;
    }
  },

  /* ── what the style adds to Generators.state ── */

  state(gen, project, now, look, vary, u) {
    const rate = this.rate(project);
    const tick = Math.floor(now * rate + 1e-4);
    const { silent } = u;
    const own = { ...vary, cell: look.cell === undefined || gen.vary === 'off' ? null : look.cell };
    const aspect = look.aspect || 16 / 9;
    const sound = `${Sound.version}|${JSON.stringify(project.audio)}|${project.exportDuration}`;
    if (this.sound !== sound) Object.assign(this, { sound, listened: new Map() });
    const which = `${gen.every}|${gen.cutOn}|${gen.fillOn}|${gen.lineOn}|${gen.closeUp}|${vary.phase}|${silent}|${!!look.test}|${rate}`;
    const heard = (n) => {
      // (the same for every screen and cell: asked for once)
      const key = `${which}|${n}`;
      let kept = this.listened.get(key);
      if (!kept || Sound.liveOn()) {
        if (this.listened.size > 6000) this.listened.clear();
        kept = this.heard(gen, project, (n + 1e-3) / rate, vary, silent);
        this.listened.set(key, kept);
      }
      return kept;
    };
    this.ahead.clear();
    u.wall = GenWeave.wall ? GenWeave.wall.key : '';
    u.version = this.version;
    if (!this.list(gen).length) {
      u.slices = null;
      return;
    }
    const make = (n) => this.units(gen, heard(n), n, rate, own, aspect);
    let frame;
    if (gen.flashLimit) {
      const settings = GEN_SLICE_KEYS.map((key) => gen[key]).join();
      const key = [gen.id, which, settings, own.cell, own.seed, u.wall, aspect.toFixed(3), sound].join('|');
      if (this.planning) {
        const { wall } = GenWeave;
        this.planning.set(key, { gen, rate, make: (n) => GenWeave.with(wall, () => make(n)) });
        return;
      }
      frame = this.limited(gen, key, tick, rate, !Sound.liveOn(), make);
    } else if (this.planning) return;
    else frame = make(tick);
    // (for the next picture: prepared, and on the graphics card, before its beat)
    for (const one of this.ahead) this.get(one);
    u.late = frame.late;
    u.slices = frame.units.flatMap(({ seed, moment, picture, screens, folds, share = 1 }) => {
      const { grain, clump } = this.noise(gen, moment.age);
      const { low, high, level, line, white, fill, fillFrom, fillShare, dirt } = moment;
      const values = [low, high, grain, clump, level * share, line * share, white * share, fill * share, fillFrom, fillShare]; // prettier-ignore
      return screens.map(({ at, view }) => ({ picture: picture.key, at, view, folds, values, frame: (tick >> 1) % 997, dirt })); // prettier-ignore
    });
  },
  listened: new Map(),

  /* ── drawing ── */

  /* a prepared picture on the graphics card */
  texture(gl, picture) {
    if (picture.gl === gl) return picture.texture;
    const { side, pixels } = picture;
    picture.texture = this.square(gl, side, pixels, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    picture.gl = gl;
    const there = [...this.prepared.values()].filter((one) => one.gl === gl);
    for (const old of there.slice(0, Math.max(0, there.length - this.TEXTURES))) {
      if (old === picture) continue;
      gl.deleteTexture(old.texture);
      old.gl = old.texture = null;
    }
    return picture.texture;
  },
  square(gl, side, pixels, filter) {
    const texture = Generators.texture(gl, filter);
    const flipped = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipped);
    return texture;
  },
  dust: null, // { gl, texture }: random numbers, for the noise
  dusty(gl) {
    if (!this.dust || this.dust.gl !== gl) {
      const random = seededRandom(2027);
      const texture = this.square(gl, 256, Uint8Array.from({ length: 256 * 256 * 4 }, () => random() * 256), gl.LINEAR); // prettier-ignore
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      this.dust = { gl, texture };
    }
    return this.dust.texture;
  },

  /* a screen at a time (Generators.drawShape has set the rest) */
  draw(gl, u, gen, state, cols, rows) {
    const [back, ink] = [gen.back, gen.colour].map((hex) => GenShapes.rgb(hex));
    const dust = this.dusty(gl);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, cols, rows);
    gl.clearColor(...back, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const { picture, at, view, folds, values, frame, dirt } of state.slices) {
      const [left, right] = [at[0], at[0] + at[2]].map((v) => Math.round(v * cols));
      const [low, high] = [1 - at[1] - at[3], 1 - at[1]].map((v) => Math.round(v * rows));
      if (right <= left || high <= low) continue;
      if (!(values[4] > 0 || values[5] > 0 || values[6] > 0 || values[7] > 0)) continue; // (black: it is cleared to that)
      const made = this.prepared.get(picture);
      const texture = this.texture(gl, made);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, dust);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(u.uPicture, 0);
      gl.uniform1i(u.uDust, 1);
      gl.scissor(left, low, right - left, high - low);
      gl.uniform4f(u.uAt, left, low, right - left, high - low);
      gl.uniform4f(u.uView, ...view);
      gl.uniform4f(u.uSides, ...made.sides.map((v) => (v > this.FILL ? 1 : 0)));
      gl.uniform4f(u.uSlice, ...values.slice(0, 4));
      gl.uniform3f(u.uLight, ...values.slice(4, 7));
      gl.uniform3f(u.uFill, ...values.slice(7));
      gl.uniform3f(u.uNoise, frame, dirt, folds ? 1 : 0);
      // (the grain: pixels, coarser on a big screen)
      gl.uniform1f(u.uDot, Math.max(1, Math.round((high - low) / 540)));
      gl.uniform3f(u.uInk, ...ink);
      gl.uniform3f(u.uBack, ...back);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
    // one that is wanted next, so its beat doesn't wait for the upload
    for (const one of this.ahead) {
      const made = this.prepared.get(one.key);
      if (!made || made.gl === gl) continue;
      this.texture(gl, made);
      break;
    }
  },

  /* in the picture's place, in the preview: what is wrong */
  say(ctx, rect, gen) {
    const text = Cameras.live && this.problem(gen);
    if (!text) return;
    const size = Math.max(9, Math.min(rect.h / 14, rect.w / (text.length * 0.62)));
    ctx.save();
    ctx.fillStyle = gen.colour;
    ctx.font = `${size}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w * 0.94);
    ctx.restore();
  },
};

const GEN_SLICE_KEYS = Object.keys(GEN_SLICE_DEFAULTS);

/* uAt: the screen, in pixels from the bottom left; uView: the part of the picture on it (y down); uSlice: from, to, grain, clumps;
   uLight: the slice's level, the outline's, a white frame's; uFill: the windows' (−: black), which ones, how many;
   uNoise: the grain's frame, where in the clouds, 1: past the picture comes its mirror image */
GenShapes.CODE.stills = `
#extension GL_EXT_shader_texture_lod : enable
precision highp float;
uniform sampler2D uPicture, uDust;
uniform vec4 uAt, uView, uSides, uSlice;
uniform vec3 uLight, uFill, uInk, uBack;
uniform vec3 uNoise;
uniform float uDot;
#ifdef GL_EXT_shader_texture_lod
#define LOOK(picture, p) texture2DLodEXT(picture, p, 0.)
#else
#define LOOK(picture, p) texture2D(picture, p)
#endif
${GEN_HASH}
// soft noise, 0-1: a value a unit of p
float soft(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return LOOK(uDust, (i + f + .5) / 256.).r; }
void main(){
  vec2 p = (gl_FragCoord.xy - uAt.xy) / uAt.zw;
  p.y = 1. - p.y;
  vec2 at = uView.xy + p * uView.zw;
  // (across a wall the picture goes on as its mirror image)
  at = mix(at, 1. - abs(1. - mod(at, 2.)), uNoise.z);
  vec2 in_ = clamp(at, .004, .996);
  vec3 seen = texture2D(uPicture, in_).rgb;
  // past the picture's sides: its edge going on, out of focus, or black
  vec2 past = max(-at, at - 1.);
  float out_ = max(past.x, past.y);
  float side = past.x > past.y ? (at.x < .5 ? uSides.x : uSides.y) : (at.y < .5 ? uSides.z : uSides.w);
  float edge = texture2D(uPicture, in_, 5.).r;
  float beside = smoothstep(-.05, 0., out_) * side;
  float light = mix(seen.r, edge, beside);
  float inside = 1. - step(0., out_);
  light *= max(inside, side);

  vec2 dots = floor((gl_FragCoord.xy - uAt.xy) / uDot);
  float grain = hash(dots + uNoise.x * vec2(3.1, 7.7) + 11.), fine = hash(dots.yx + uNoise.x * vec2(5.3, 2.9) + 51.);
  // the clouds, half of all the work, only where they can put a point in the slice or out of it
  float most = .5 * abs(uSlice.z) + .6 * abs(uSlice.w) * (light * .6 + .4) + .01;
  float cloud = 0.;
  if (uLight.x > 0. && light >= .05 && light + most > uSlice.x && light - most < uSlice.y && !(light - most > uSlice.x && light + most < uSlice.y)) {
    vec2 c = p * vec2(uAt.z / uAt.w, 1.) + uNoise.y * vec2(.37, .73);
    cloud = .4 * soft(c * 6.) + .28 * soft(c * 13. + 31.) + .19 * soft(c * 29. + 67.) + .13 * soft(c * 61. + 113.);
    cloud = clamp((cloud - .5) * 1.7, -.6, .6);
  }

  float v = light + uSlice.z * (grain - .5) + uSlice.w * cloud * (light * .6 + .4);
  float m = clamp((v - uSlice.x) / .012 + .5, 0., 1.) * clamp((uSlice.y - v) / .012 + .5, 0., 1.) * step(.05, light);
  float tone = m * (.62 + .38 * clamp((light - uSlice.x) / (min(uSlice.y, 1.) - uSlice.x), 0., 1.)) * uLight.x;
  // the windows: each has a number, so a run of numbers is some of them
  float own = floor(LOOK(uPicture, (floor(in_ * 1024.) + .5) / 1024.).b * 255. + .5);
  float filled = step(.5, own) * inside * step(fract(own / 256. + uFill.y), uFill.z - 1e-4);
  tone = uFill.x < 0. ? tone * (1. - filled) : max(tone, filled * uFill.x);
  tone *= 1. + .22 * (fine - .5) * 2.;
  tone = max(tone, min(1., seen.g * 1.3) * inside * uLight.y);
  tone = max(tone, uLight.z);
  gl_FragColor = vec4(mix(uBack, uInk, clamp(tone, 0., 1.)), 1.);
}`;
