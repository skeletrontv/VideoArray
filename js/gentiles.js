/* gentiles.js: the Screens style's "Tiled desktop": a small computer of black and white dots whose windows share one
 * grid. Whichever the pointer goes to grows and pushes all the others small.
 *
 * Defines: TileBits, GenTiles; adds `desktop` to GenScreens.DESKS
 *
 * Nothing here is drawn by the canvas: TileBits is a picture of one byte a dot (0 the background, 1 the paper, 2 the
 * accent), filled in by plain loops and handed over whole, so it costs the graphics card one upload and has no soft edges. A dot is
 * a whole number of the cell's output pixels (`paint`), so preview and render have the same dots.
 *
 * `plan` splits the desktop into windows, from the seed alone; `sizes` says how big each is now. Every gen.every
 * beats (`d.turn`) the next window in `order` is the big one: the pointer sets out for it in the last part of the turn before
 * (`TRAVEL`), then it opens. gen.amount: how much it takes and how far the hits push the windows; gen.density: how many there are;
 * gen.zoom: the size of a dot. The picture is a function of the state, like every desk's.
 *
 * A window is a function on WINDOWS, (b, x, y, w, h, u): it draws into the box it's given, whatever its shape (b clips to
 * it). `u`: the bands, `flow` (beats), `t` (seconds), `hits`, `on` (0–1: it's the big one), `hash`. Those in DARK have a dark
 * ground. All they say is invented; Title is the user's.
 *
 * gen.scans brings in the windows of gentilescans.js (off, all is as it was before them), and over a wall every screen then has windows of its
 * own (`regions`: a plan, a dock and a pointer each), half a beat after the one before; every fourth turn FLYOVER opens on all of
 * them, one land across the wall.
 */
'use strict';

class TileBits {
  constructor(w, h, data) {
    Object.assign(this, { w, h, data, x0: 0, y0: 0, x1: w, y1: h });
  }
  static BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);

  /* the accent, or with one colour only `other`: whichever of 0 and 1 shows there */
  hot(other) {
    return this.plain ? other : 2;
  }

  /* only this box from now on */
  clip(x, y, w, h) {
    this.x0 = clamp(Math.round(x), 0, this.w);
    this.y0 = clamp(Math.round(y), 0, this.h);
    this.x1 = clamp(Math.round(x + w), this.x0, this.w);
    this.y1 = clamp(Math.round(y + h), this.y0, this.h);
  }
  free() {
    this.clip(0, 0, this.w, this.h);
  }

  dot(x, y, c) {
    x = Math.round(x);
    y = Math.round(y);
    if (x >= this.x0 && x < this.x1 && y >= this.y0 && y < this.y1) this.data[y * this.w + x] = c;
  }
  fill(x, y, w, h, c) {
    const from = Math.max(this.x0, Math.round(x));
    const to = Math.min(this.x1, Math.round(x + w));
    const last = Math.min(this.y1, Math.round(y + h));
    if (to <= from) return;
    for (let j = Math.max(this.y0, Math.round(y)); j < last; j++)
      this.data.fill(c, j * this.w + from, j * this.w + to);
  }
  box(x, y, w, h, c) {
    this.fill(x, y, w, 1, c);
    this.fill(x, y + h - 1, w, 1, c);
    this.fill(x, y, 1, h, c);
    this.fill(x + w - 1, y, 1, h, c);
  }
  /* a picture in dots: `light(across, down)` is 0–1 at a dot of the box */
  shade(x, y, w, h, light, c = 1, back = 0) {
    [x, y, w, h] = [x, y, w, h].map(Math.round);
    const { BAYER } = TileBits;
    const [from, to, last] = [Math.max(x, this.x0), Math.min(x + w, this.x1), Math.min(y + h, this.y1)];
    for (let j = Math.max(y, this.y0); j < last; j++)
      for (let i = from, n = j * this.w + from; i < to; i++, n++)
        this.data[n] = light(i - x, j - y) > BAYER[(j & 3) * 4 + (i & 3)] ? c : back;
  }
  /* one even grey: four rows, and those again all the way down */
  tone(x, y, w, h, light, c = 1, back = 0) {
    const top = Math.max(Math.round(y), this.y0);
    const last = Math.min(Math.round(y) + Math.round(h), this.y1);
    this.shade(x, top, w, Math.min(4, last - top), () => light, c, back);
    const from = Math.max(Math.round(x), this.x0);
    const to = Math.min(Math.round(x) + Math.round(w), this.x1);
    if (to <= from) return;
    for (let j = top + 4; j < last; j++) {
      const above = (j - 4) * this.w;
      this.data.copyWithin(j * this.w + from, above + from, above + to);
    }
  }
  line(x0, y0, x1, y1, c, on = 1, off = 0) {
    const n = Math.min(4000, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)));
    for (let i = 0; i <= n; i++)
      if (i % (on + off) < on) this.dot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c);
  }
  disc(x, y, r, c) {
    for (let j = -Math.floor(r); j <= r; j++) {
      const half = Math.sqrt(r * r - j * j);
      this.fill(Math.round(x - half), Math.round(y) + j, Math.round(half * 2) || 1, 1, c);
    }
  }
  ring(x, y, r, c, on = 1, off = 0) {
    const n = Math.max(8, Math.ceil(r * 6.3));
    for (let i = 0; i < n; i++)
      if (i % (on + off) < on)
        this.dot(x + Math.cos((i / n) * 2 * Math.PI) * r, y + Math.sin((i / n) * 2 * Math.PI) * r, c);
  }

  /* text with its top at y, each letter 6 × 10 dots × k. bold: a dot wider; space: more between the letters */
  text(text, x, y, c, { k = 1, bold = false, space = 0, align = 'left' } = {}) {
    text = this.garble ? this.garble(String(text)) : String(text);
    const step = (6 + space) * k;
    if (align !== 'left') x -= (text.length * step - space * k) * (align === 'right' ? 1 : 0.5);
    x = Math.round(x);
    y = Math.round(y);
    if (y >= this.y1 || y + 10 * k <= this.y0) return;
    for (let n = 0; n < text.length; n++, x += step) {
      if (x + 6 * k < this.x0) continue;
      if (x >= this.x1) return;
      const code = text.charCodeAt(n);
      const at = code >= 32 && code < 127 ? code - 32 : code >= 160 && code < 256 ? code - 65 : 31; // (31: '?')
      if (!at) continue;
      for (let j = 0; j < 10; j++) {
        const row = TileBits.ROWS[at * 10 + j];
        for (let i = 0; row && i < 6; i++)
          if (row & (32 >> i)) this.fill(x + i * k, y + j * k, bold ? k + 1 : k, k, c);
      }
    }
  }
  static ROWS = Uint8Array.from(FIXED_6X10, (one) =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.indexOf(one)
  );
  /* text on a strip of its own */
  strip(text, x, y, c, back) {
    this.fill(x, y, text.length * 6 + 3, 10, back);
    this.text(text, x + 2, y, c);
  }
}

const GenTiles = {
  MOST: 18, //      windows
  ROOM: 10500, //   dots of desktop a window has to itself, at Density 50
  TRAVEL: 0.4, //   the share of a turn the pointer is on its way to the next window (at most 1.5 beats)
  GAP: 3,
  HEAD: 12, //      a title bar

  NAMES: {
    camera: 'CAMERA',
    levels: 'LEVELS',
    terminal: 'TERMINAL',
    files: 'FILES',
    photos: 'PHOTOS',
    steps: 'STEPS',
    chat: 'CHAT',
    scope: 'SCOPE',
    title: 'POSTER',
    map: 'MAP',
    code: 'CODE',
    record: 'RECORD',
    numbers: 'NUMBERS',
    pulse: 'PULSE',
    wire: 'MODEL',
    count: 'COUNT',
    inbox: 'INBOX',
    clock: 'CLOCK',
  },
  DARK: new Set(['camera', 'levels', 'terminal', 'scope', 'code', 'record', 'wire', 'photos', 'terrain', 'relief', 'specimen', 'signal']), // prettier-ignore
  /* the band a window swells with */
  BAND: { levels: 0, pulse: 0, count: 0, record: 0, title: 0, camera: 1, scope: 1, chat: 1, photos: 1, map: 1, wire: 1, inbox: 1, terrain: 0, relief: 1, specimen: 1 }, // prettier-ignore

  FILES: [
    ['cross-7.mov', '88 MB'],
    ['static.wav', '12 MB'],
    ['iris.tif', '4 MB'],
    ['night-map.kml', '31 KB'],
    ['rack.stl', '2 MB'],
    ['bells.wav', '9 MB'],
    ['loop-31.mov', '64 MB'],
    ['doors.txt', '1 KB'],
    ['halo.obj', '7 MB'],
    ['black.png', '3 KB'],
  ],
  SHELL: [
    '$ wall --screens 7',
    'found 7, all awake',
    '$ sync --to kick',
    'drift 0.4 ms',
    '$ play cross-7.mov',
    'frame 1 of forever',
    '$ ls /night',
    'bells  doors  halo',
    '$ dim house 100',
    'house is dark',
    '$ who',
    'you, and the crowd',
    '$ hold --till sunrise',
    'holding',
  ],
  CHAT: [
    'are the tubes warm?',
    'six of seven',
    'kick the last one',
    'ok it woke up',
    'more grain on the left',
    'like this?',
    'worse. perfect',
    'doors in ten',
    'who drew the eye',
    'it drew itself',
    'leave it on',
  ],
  MAIL: [
    ['Projection', 'Your lamp has 9 hours left'],
    ['Venue', 'Load in is at the side door'],
    ['Tape club', 'New arrivals: all of them hiss'],
    ['Night desk', 'The noise was us, sorry'],
    ['Archive', 'Reel 14 has been found'],
    ['Weather', 'Snow until further notice'],
  ],

  data: new Uint8Array(0),
  dots: null, // the last ImageData, used again while the size stays
  small: null, // the canvases: the dots …
  large: null, // … and the dots brought up, where a dot isn't a whole number of drawn pixels
  canvas(...all) {
    return GenShow.canvas.apply(this, all);
  },

  /* ── the desk ── */

  paint(d, state) {
    // a dot in output pixels: letters are 10 dots high, a little bigger than on the other desks (in a small cell that is also
    // much less to fill in)
    const dot = Math.max(1, Math.ceil(d.t / 9 - 0.15));
    const [W, H] = [Math.max(24, Math.ceil(d.w / dot)), Math.max(24, Math.ceil(d.h / dot))];
    if (this.data.length < W * H) this.data = new Uint8Array(W * H);
    const b = new TileBits(W, H, this.data);
    b.garble = (text) => d.garble(text);
    // the colours: the background, the palette's furthest from it, and its first (or last) as the accent
    const colours = [0, 1, 2, 3].map((i) => d.stops.slice(i * 3, i * 3 + 3));
    const light = ([r, g, bl]) => 0.3 * r + 0.59 * g + 0.11 * bl;
    const far = (one) => Math.abs(light(one) - light(d.ground));
    const paper = colours.reduce((a, one) => (far(one) > far(a) ? one : a));
    const accent = colours[0] === paper ? colours[3] : colours[0];
    b.plain = String(accent) === String(paper);
    this.desktop(b, d, state, dot);
    const ink = [d.ground, paper, accent].map(
      ([r, g, bl]) => ((255 << 24) | (Math.round(bl * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(r * 255)) >>> 0
    ); // prettier-ignore
    if (!this.dots || this.dots.width !== W || this.dots.height !== H) this.dots = new ImageData(W, H);
    const out = new Uint32Array(this.dots.data.buffer);
    for (let i = 0; i < out.length; i++) out[i] = ink[this.data[i]];
    const small = this.canvas('small', W, H);
    small.putImageData(this.dots, 0, 0);
    // onto the cell: sharp where a dot is whole pixels, else brought up sharp and then down softly
    const { ctx } = d;
    const drawn = dot * ctx.getTransform().a;
    ctx.save();
    if (Math.abs(drawn - Math.round(drawn)) < 0.01 || drawn < 1) {
      ctx.imageSmoothingEnabled = drawn < 0.99;
      ctx.drawImage(small.canvas, 0, 0, W, H, 0, 0, W * dot, H * dot);
    } else {
      const k = Math.ceil(drawn);
      const large = this.canvas('large', W * k, H * k);
      large.imageSmoothingEnabled = false;
      large.drawImage(small.canvas, 0, 0, W, H, 0, 0, W * k, H * k);
      ctx.drawImage(large.canvas, 0, 0, W * k, H * k, 0, 0, W * dot, H * dot);
    }
    ctx.restore();
  },

  /* Which windows there are and how they share the desktop → a tree: { kind, n } or { across, parts }. `r`: which region */
  plan(d, W, H, r = 0, many = 1) {
    const { gen } = d;
    const random = seededRandom(d.own * 131 + 7 + r * 7919);
    const shuffled = (list) => {
      list = [...list];
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    };
    const names = Object.keys(this.NAMES);
    const count = clamp(Math.round((W * H * (0.5 + gen.density)) / this.ROOM), 2, this.MOST);
    // those with the most to look at first
    let kinds = [...shuffled(names.slice(0, 9)), ...shuffled(names.slice(9))];
    if (gen.title) kinds = ['title', ...kinds.filter((kind) => kind !== 'title')];
    if (gen.scans) {
      // two windows in five; the land always
      let scans = Object.keys(this.SCANS).slice(1);
      if (many > 1) {
        // each screen others: dealt out from one pack
        const deal = seededRandom(d.own * 131 + 8);
        const pack = names.map((name, i) => [name, deal() + (i < 9 ? 0 : 1)]).sort((a, b) => a[1] - b[1]);
        const all = pack.map(([name]) => name).filter((name) => name !== 'title' || !gen.title);
        if (gen.title) all.unshift('title');
        kinds = [
          ...all.filter((_, i) => i % many === r % many),
          ...all.filter((_, i) => i % many !== r % many),
        ];
        scans = scans.map((_, i) => scans[(i + r) % scans.length]);
      } else scans = shuffled(scans);
      kinds = ['terrain', ...scans.slice(0, Math.ceil(count * 0.4) - 1), ...kinds];
    }
    kinds = shuffled(kinds.slice(0, count));
    let n = 0;
    const split = (list, w, h) => {
      if (list.length === 1) return { kind: list[0], n: n++ };
      const across = w > h * (0.9 + 0.4 * random());
      const most = list.length < 4 ? list.length : 3;
      const into = list.length < 4 && random() < 0.6 ? most : 2 + Math.floor(random() * (most - 1));
      const parts = [];
      for (let i = 0, at = 0; i < into; i++) {
        const left = list.length - at;
        const share = left / (into - i);
        const take =
          i === into - 1 ? left : clamp(Math.round(share * (0.6 + 0.8 * random())), 1, left - (into - 1 - i));
        const k = take / list.length;
        parts.push(split(list.slice(at, at + take), across ? w * k : w, across ? h : h * k));
        at += take;
      }
      return { across, parts };
    };
    const tree = split(kinds, W, H);
    return { tree, kinds, order: shuffled(kinds.map((_, i) => i)) };
  },

  /* the boxes of its windows now, by their numbers. want(leaf) → { big: 0–1, swell } */
  sizes(tree, want, x, y, w, h) {
    const { GAP, HEAD } = this;
    const about = (node) => {
      if (node.kind) {
        const { big, swell } = want(node);
        return Object.assign(node, { big, swell, count: 1, least: [22, HEAD + 5] });
      }
      const parts = node.parts.map(about);
      const total = (side) => {
        const all = parts.map((part) => part.least[side]);
        return node.across === !side ? all.reduce((a, v) => a + v + GAP, -GAP) : Math.max(...all);
      };
      return Object.assign(node, {
        big: Math.max(...parts.map((part) => part.big)),
        swell: parts.reduce((a, part) => a + part.swell, 0) / parts.length,
        count: parts.reduce((a, part) => a + part.count, 0),
        least: [total(0), total(1)],
      });
    };
    about(tree);
    const boxes = [];
    const lay = (node, bx, by, bw, bh) => {
      if (node.kind) {
        boxes[node.n] = { kind: node.kind, n: node.n, x: bx, y: by, w: bw, h: bh };
        return;
      }
      const side = node.across ? 0 : 1;
      const room = (side ? bh : bw) - GAP * (node.parts.length - 1);
      const plain = node.parts.map((part) => part.count ** 0.7);
      const all = plain.reduce((a, v) => a + v, 0);
      const weights = node.parts.map((part, i) =>
        Math.max(0.05, plain[i] * (1 + part.swell) + part.big * (all - plain[i]))
      );
      const sum = weights.reduce((a, v) => a + v, 0);
      const least = node.parts.map((part) => part.least[side]);
      const needed = least.reduce((a, v) => a + v, 0);
      const spare = Math.max(0, room - needed);
      const tight = Math.min(1, room / needed);
      let at = 0;
      node.parts.forEach((part, i) => {
        const from = Math.round(at) + GAP * i;
        at += least[i] * tight + (spare * weights[i]) / sum;
        const size = Math.max(1, Math.round(at) + GAP * i - from);
        if (side) lay(part, bx, by + from, bw, size);
        else lay(part, bx + from, by, size, bh);
      });
    };
    lay(tree, x, y, w, h);
    return boxes;
  },

  /* the parts of the desktop with windows of their own, in dots: all of it, or a wall's screens */
  regions(d, W, H, dot) {
    if (!d.gen.scans || !GenWeave.wall) return [{ x: 0, y: 0, w: W, h: H }];
    return GenScans.screens(d).map((one) => {
      const [x, y] = [one.x, one.y].map((v) => Math.max(0, Math.round(v / dot)));
      return {
        x,
        y,
        w: Math.min(W, Math.round((one.x + one.w) / dot)) - x,
        h: Math.min(H, Math.round((one.y + one.h) / dot)) - y,
      };
    });
  },
  nameOf(kind) {
    return this.NAMES[kind] || this.SCANS[kind];
  },

  desktop(b, d, state, dot = 1) {
    const { w: W, h: H } = b;
    const { flow } = state;
    b.tone(0, 0, W, H, 0.5);
    const regions = this.regions(d, W, H, dot);
    let land;
    if (d.gen.scans) {
      const now = GenScans.land(d, state);
      const { name, fast } = GenScans.LANDS[now.kind];
      const place = Math.floor(d.hash(now.n, 137) * 5);
      const from = [174, 175].map((by) => d.hash(place, by) * 20);
      land = { kind: now.kind, name, fast, place, from, torn: GenScans.breaking(d, state, now) };
    }
    const open = regions.map((region, r) => this.share(b, d, state, region, r, regions.length, land));

    // the bar along the top
    const [first] = regions;
    const bar = first.h >= 90 ? 13 : 0;
    if (bar) {
      const X = first.x;
      b.fill(0, 0, W, bar - 1, 1);
      b.fill(0, bar - 1, W, 1, 0);
      b.fill(X + 4, 3, 6, 6, 0);
      b.fill(X + 6, 5, 2, 2, b.hot(1));
      b.text('ARRAY/OS', X + 15, 1, 0, { space: 1 });
      const beat = Math.floor(flow);
      const clock = `${String(Math.floor(beat / 4) % 1000).padStart(3, '0')}:${(beat % 4) + 1}`;
      if (first.w > 130) b.text(clock, W - 5, 1, 0, { align: 'right' });
      if (first.w > 240) b.text(this.nameOf(open[0]), X + 82, 1, 0);
      if (first.w > 380)
        ['File', 'Edit', 'View', 'Window'].forEach((name, i) => b.text(name, X + 150 + i * 38, 1, 0));
    }
  },

  /* one region: its windows, its pointer and its dock → the kind of window that is open */
  share(b, d, state, region, r, many, land) {
    const { gen } = d;
    const { x: X, y: Y, w: W, h: H } = region;
    const { flow, hits } = state;
    const bar = H >= 90 && Y < 13 ? 13 : 0;
    const dock = H >= 200 && W >= 200 ? 17 : 0;
    const edge = Math.round(clamp(Math.min(W, H) * 0.03, 3, 12));
    const salt = r * 200;

    // whose turn it is
    const { tree, kinds, order } = this.plan(d, W, H, r, many);
    const N = kinds.length;
    const at = (flow - r * 0.5) / gen.every;
    const turn = Math.floor(at);
    const together = (n) => many > 1 && ((n % 4) + 4) % 4 === 3;
    const place = (n) => (together(n) ? kinds.indexOf('terrain') : order[((n % N) + N) % N]);
    const [was, now, next] = [-1, 0, 1].map((by) => place(turn + by));
    const part = at - turn;
    const beats = part * gen.every;
    const k = clamp(beats / Math.min(1.5, gen.every * 0.5), 0, 1);
    const open = 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2; // (a little past it, and back)
    const force = (n) => (0.8 + 2.2 * gen.amount) * (together(n) ? 2.5 : 1);
    const ages = ['bass', 'mid', 'high'].map((band) => hits[band][1]);
    const boxes = this.sizes(
      tree,
      ({ n, kind }) => ({
        big: (n === now ? force(turn) * open : 0) + (n === was ? force(turn - 1) * (1 - open) : 0),
        swell:
          0.14 * Math.sin(state.uTime * (0.4 + 0.5 * d.hash(n, 131)) + 6.28 * d.hash(n, 132)) +
          gen.amount * 1.1 * Math.exp(-ages[this.BAND[kind] ?? 2] * 5),
      }),
      X + edge,
      Y + bar + edge,
      W - edge * 2,
      H - bar - dock - edge * 2
    );

    const u = {
      flow,
      hits,
      ages,
      t: state.uTime,
      bass: state.uBass,
      mid: state.uMid,
      high: state.uHigh,
      pulse: state.uPulse,
      title: gen.title || 'STAY TILL LIGHT',
      land,
      view: many > 1 ? { mid: b.w / 2, far: H * 1.4 } : null, // (one land behind all of them)
      hash: (n, by = 0) => d.hash(n, 140 + by + salt), // (each region's own)
    };
    for (const box of boxes) this.window(b, box, box.n === now, { ...u, on: box.n === now ? k : 0 });

    // the pointer: to the next window while this turn ends; now and then it takes a file along
    const travel = Math.min(this.TRAVEL, 1.5 / gen.every);
    const go = clamp((part - (1 - travel)) / (travel * 0.85), 0, 1);
    const way = go * go * (3 - 2 * go);
    const spot = (n, turn) => {
      const { x, y, w, h } = boxes[n];
      const [fx, fy] = [0.3 + 0.4 * d.hash(turn, 133 + salt), 0.35 + 0.35 * d.hash(turn, 134 + salt)];
      return [
        x + w * fx + Math.sin(state.uTime * 0.9 + turn) * w * 0.05,
        y + h * fy + Math.cos(state.uTime * 0.7 + turn) * h * 0.05,
      ];
    };
    const [from, to] = [spot(now, turn), spot(next, turn + 1)];
    const [px, py] = [0, 1].map((i) => Math.round(from[i] + (to[i] - from[i]) * way));
    b.clip(X, Y, W, H);
    if (W >= 200 && way > 0 && d.hash(turn, 135 + salt) < 0.55) {
      const [name] = this.FILES[Math.floor(d.hash(turn, 136 + salt) * this.FILES.length)];
      const wide = name.length * 6 + 20;
      b.fill(px - 7, py - 7, wide, 17, 0);
      b.fill(px - 10, py - 10, wide, 17, 1);
      b.box(px - 10, py - 10, wide, 17, 0);
      this.page(b, px - 7, py - 8);
      b.text(name, px + 5, py - 7, 0);
    }
    this.pointer(b, px, py);

    if (dock) {
      const wide = Math.min(24, Math.floor((W - edge * 2 - 4) / N) - 2);
      const all = N * (wide + 2) + 2;
      const x = X + Math.round((W - all) / 2);
      const y = Y + H - dock - 2;
      b.fill(x, y, all, dock - 1, 1);
      b.box(x, y, all, dock - 1, 0);
      kinds.forEach((kind, i) => {
        const at = x + 2 + i * (wide + 2);
        const lit = i === now;
        b.fill(at, y + 2, wide, dock - 5, lit ? 0 : 1);
        b.box(at, y + 2, wide, dock - 5, 0);
        const said = this.nameOf(kind).slice(0, Math.max(1, Math.floor((wide - 3) / 6)));
        b.text(said, at + wide / 2 + 0.5, y + 3, lit ? 1 : 0, { align: 'center' });
      });
    }
    b.free();
    return kinds[now];
  },

  window(b, { kind, x, y, w, h }, front, u) {
    const { HEAD } = this;
    b.free();
    b.fill(x + 1, y + 1, w, h, 0); // (its shadow)
    b.fill(x, y, w, h, 1);
    b.box(x, y, w, h, 0);
    b.clip(x + 1, y + 1, w - 2, HEAD - 2);
    const name = this.nameOf(kind);
    const wide = name.length * 7;
    if (front) {
      for (let j = 2; j < HEAD - 2; j += 2) b.fill(x + 3, y + j, w - 6, 1, 0);
      b.fill(x + w / 2 - wide / 2 - 4, y + 1, wide + 7, HEAD - 2, 1);
      if (w > wide + 30) {
        b.fill(x + 5, y + 2, 9, 8, 1);
        b.fill(x + 6, y + 2, 7, 7, 0);
        b.fill(x + 7, y + 3, 5, 5, b.hot(1));
      }
    }
    b.text(name, x + w / 2, y + 1, 0, { space: 1, align: 'center' });
    b.free();
    b.fill(x, y + HEAD - 1, w, 1, 0);
    const [ix, iy, iw, ih] = [x + 2, y + HEAD + 1, w - 4, h - HEAD - 3];
    if (iw < 4 || ih < 3) return;
    b.clip(ix, iy, iw, ih);
    if (this.DARK.has(kind)) b.fill(ix, iy, iw, ih, 0);
    this.WINDOWS[kind].call(this, b, ix, iy, iw, ih, u);
  },

  /* a sheet of paper with a corner turned */
  page(b, x, y, c = 0, back = 1) {
    b.fill(x, y + 1, 9, 11, c);
    b.fill(x + 1, y + 2, 7, 9, back);
    b.fill(x + 6, y + 1, 3, 3, back);
    b.line(x + 6, y + 1, x + 8, y + 3, c);
    b.fill(x + 2, y + 6, 5, 1, c);
    b.fill(x + 2, y + 8, 4, 1, c);
  },
  POINTER: ['X', 'XX', 'XoX', 'XooX', 'XoooX', 'XooooX', 'XoooooX', 'XooooooX', 'XoooooXXX', 'XooXooX', 'XoX XooX', 'XX  XooX', '     XX'], // prettier-ignore
  pointer(b, x, y) {
    this.POINTER.forEach((row, j) =>
      [...row].forEach((one, i) => one !== ' ' && b.dot(x + i, y + j, one === 'X' ? 1 : 0))
    );
  },
  /* where a list n lines long and `rows` high stands: a new line a beat or so */
  shown: (lines, from, rows) =>
    Array.from({ length: Math.max(0, rows) }, (_, i) => {
      const n = from - rows + 1 + i;
      return [lines[((n % lines.length) + lines.length) % lines.length], n];
    }),

  /* ── the pictures: light 0–1 at p, q (−1 to 1 in the shorter way) ── */

  PICTURES: {
    /* an eye that looks about; the bass opens its pupil */
    eye(u) {
      const look = Math.floor(u.flow / 2);
      const ease = clamp((u.flow % 2) * 4, 0, 1);
      const at = (salt) => u.hash(look, salt) * ease + u.hash(look - 1, salt) * (1 - ease) - 0.5;
      const [gx, gy] = [at(1) * 0.8, at(2) * 0.3];
      const shut = u.flow % 7 > 6.7 ? 0.12 : 1;
      const open = 0.72 * shut * (0.85 + 0.25 * u.mid);
      const pupil = 0.17 + 0.16 * u.bass;
      return (p, q) => {
        const lid = 1 - (p / 1.5) ** 2;
        const top = lid > 0 ? open * lid : 0;
        const over = Math.abs(q + 0.05) - top;
        if (over > 0) {
          const crease = Math.abs(over - 0.17 - 0.05 * p * p);
          return (
            (over < 0.05 ? 0.02 : 0.62 - 0.32 * Math.abs(p) * 0.6 - 0.25 * Math.abs(q)) -
            (crease < 0.03 ? 0.35 : 0)
          );
        }
        const [x, y] = [p - gx, q - gy];
        const r = Math.hypot(x, y);
        if (Math.hypot(x + 0.14, y + 0.16) < 0.075) return 1;
        if (r < pupil) return 0;
        if (r < 0.5) {
          const a = Math.atan2(y, x);
          return r > 0.45 ? 0.05 : 0.2 + 0.55 * r + 0.28 * Math.sin(a * 21 + Math.sin(r * 17) * 1.5);
        }
        return 0.98 + 1.6 * Math.min(0, -over - 0.22) - 0.25 * Math.abs(p);
      };
    },
    moon(u) {
      const a = u.t * 0.25;
      const pits = Array.from({ length: 9 }, (_, i) => [
        u.hash(i, 3) * 1.6 - 0.8,
        u.hash(i, 4) * 1.6 - 0.8,
        0.08 + 0.2 * u.hash(i, 5) ** 2,
      ]);
      const [lx, lz] = [Math.cos(a), 0.45 + 0.3 * Math.sin(a)];
      return (p, q) => {
        const r = (p * p + q * q) / 0.7;
        if (r > 1) return 0.04;
        let light = 0.75 * p * lx - 0.25 * q + lz * Math.sqrt(1 - r);
        for (const [x, y, size] of pits) {
          const near = Math.hypot(p - x, q - y) / size;
          if (near < 1) light -= 0.24 * (near > 0.75 ? -0.8 : 1);
        }
        return light;
      };
    },
    /* a cross with the light behind it */
    cross(u) {
      const burst = 0.5 + 0.5 * u.bass;
      return (p, q) => {
        const arm = Math.min(Math.max(Math.abs(p) - 0.13, Math.abs(q) - 0.82), Math.max(Math.abs(p) - 0.5, Math.abs(q + 0.25) - 0.13)); // prettier-ignore
        if (arm < 0) return arm > -0.035 ? 0.85 : 0.06;
        const a = Math.atan2(q + 0.25, p);
        const r = Math.hypot(p, q + 0.25);
        return (
          (1 - r * 0.62) * (0.55 + 0.45 * Math.sin(a * 16 + u.t * 0.8)) * burst + 0.35 * Math.exp(-arm * 9)
        );
      };
    },
    torus(u) {
      const [lx, ly] = [Math.cos(u.t), Math.sin(u.t)];
      return (p, q) => {
        const r = Math.hypot(p, q) || 1e-3;
        const k = (r - 0.55) / 0.32;
        if (Math.abs(k) > 1) return 0.9;
        return 0.12 + 0.5 * Math.sqrt(1 - k * k) + 0.5 * k * ((p * lx + q * ly) / r);
      };
    },
    /* three ridges going by under a moon */
    hills(u) {
      const ridge = (p, i) => {
        const x = p * (1.1 + i * 0.3) + u.t * 0.12 * i + i * 9;
        return 0.55 - i * 0.24 + 0.16 * Math.sin(x * 2.1) + 0.07 * Math.sin(x * 5.3 + i);
      };
      return (p, q) => {
        for (const i of [1, 2, 3]) {
          const under = q - ridge(p, i);
          if (under > 0) return 0.75 - i * 0.12 - under * 1.3;
        }
        return Math.hypot(p - 0.45, q + 0.55) < 0.22 ? 1 : 0.15 - 0.35 * q;
      };
    },
  },
  picture(b, name, x, y, w, h, u) {
    const light = this.PICTURES[name](u);
    const r = Math.max(1, Math.min(w, h) / 2);
    b.shade(x, y, w, h, (i, j) => light((i - w / 2) / r, (j - h / 2) / r));
  },

  /* ── the windows ── */

  WINDOWS: {
    camera(b, x, y, w, h, u) {
      const r = Math.max(h, w * 0.6);
      const light = this.PICTURES.eye(u);
      b.shade(x, y, w, h, (i, j) => light(((i - w / 2) / r) * 2, ((j - h / 2) / r) * 2));
      if (w < 44 || h < 26) return;
      if (u.flow % 1 < 0.6) b.disc(x + 7, y + 8, 2, b.hot(1));
      b.strip('LIVE', x + 13, y + 3, 0, 1);
      if (h < 60 || w < 90) return;
      const s = Math.min(w, h) * 0.08;
      for (const [cx, cy, dx, dy] of [
        [x + 4, y + h - 5, 1, -1],
        [x + w - 5, y + h - 5, -1, -1],
        [x + w - 5, y + 4, -1, 1],
      ]) {
        b.line(cx, cy, cx + dx * s, cy, 1);
        b.line(cx, cy, cx, cy + dy * s, 1);
      }
      const [n] = u.hits.mid;
      b.strip(`F${2 + (n % 7)}.${n % 10}`, x + w - 34, y + h - 17, 1, 0);
    },
    photos(b, x, y, w, h, u) {
      const names = ['moon', 'cross', 'torus', 'hills'];
      const across = w > h * 2.4 ? 4 : h > w * 2.4 ? 1 : 2;
      const down = 4 / across;
      const [sw, sh] = [(w + 2) / across, (h + 2) / down];
      b.fill(x, y, w, h, 1);
      const picked = Math.floor(u.flow / 2) % 4;
      names.forEach((name, i) => {
        const [px, py] = [Math.round(x + (i % across) * sw), Math.round(y + Math.floor(i / across) * sh)];
        const [pw, ph] = [Math.round(sw) - 2, Math.round(sh) - 2];
        this.picture(b, name, px, py, pw, ph, u);
        if (i === picked && pw > 14 && ph > 14) {
          b.box(px + 1, py + 1, pw - 2, ph - 2, 0);
          b.box(px + 2, py + 2, pw - 4, ph - 4, b.hot(1));
          b.box(px + 3, py + 3, pw - 6, ph - 6, 0);
        }
      });
    },
    levels(b, x, y, w, h, u) {
      const count = clamp(Math.floor(w / 9), 3, 28);
      const slot = Math.floor(u.t * 14);
      const step = w / count;
      for (let i = 0; i < count; i++) {
        const at = (i / count) * 3;
        const band = [u.bass, u.mid, u.high][Math.floor(at)];
        const rest = 0.07 + 0.05 * Math.sin(u.t * 2 + i * 0.7);
        const v = clamp(rest + band * (0.45 + 0.55 * u.hash(slot * 31 + i, 6)), 0, 1);
        const high = Math.max(1, Math.round((h - 4) * v));
        const bx = Math.round(x + i * step + 1);
        const bw = Math.max(1, Math.round(step) - 3);
        b.fill(bx, y + h - 1 - high, bw, high, 1);
        if (v > 0.82) b.fill(bx, y + h - 1 - high, bw, 3, b.hot(1));
        const peak = clamp(v + 0.1 + 0.1 * u.hash(i, 7), 0, 1);
        b.fill(bx, y + h - 2 - (h - 4) * peak, bw, 1, 1);
      }
    },
    scope(b, x, y, w, h, u) {
      const mid = y + h / 2;
      for (let i = 0; i < w; i += 4) b.dot(x + i, mid, 1);
      for (let i = 1; i < 6; i++) for (let j = 0; j < h; j += 5) b.dot(x + (w * i) / 6, y + j, 1);
      const slot = Math.floor(u.t * 24);
      let last = mid;
      for (let i = 0; i < w; i++) {
        const p = i / w;
        const v =
          Math.sin(p * 13 + u.t * 7) * (0.12 + 0.75 * u.bass) +
          Math.sin(p * 47 - u.t * 11) * 0.45 * u.mid +
          (u.hash(slot * 997 + i, 8) - 0.5) * 1.1 * u.high;
        const now = mid + clamp(v, -1, 1) * h * 0.44 * Math.sin(Math.PI * p) ** 0.5;
        b.line(x + i, last, x + i, now, 1);
        last = now;
      }
      if (w > 70 && h > 34) b.strip(`${(20 + 400 * u.mid).toFixed(0)} Hz`, x + 3, y + 3, 0, 1);
    },
    terminal(b, x, y, w, h, u) {
      const rows = Math.floor((h - 2) / 11);
      const beats = u.flow * 1.25;
      this.shown(this.SHELL, Math.floor(beats), rows).forEach(([line, n], i) => {
        const last = i === rows - 1;
        const typed =
          last && line[0] === '$' ? line.slice(0, 1 + Math.floor((beats % 1) * line.length * 1.6)) : line;
        const ly = y + 2 + i * 11;
        const lit = u.hash(n, 9) > 0.8;
        b.strip(typed, x + 2, ly, 0, lit ? b.hot(1) : 1);
        if (last && u.flow % 1 < 0.6) b.fill(x + 7 + typed.length * 6, ly, 5, 10, 1);
      });
    },
    code(b, x, y, w, h, u) {
      const lines = GenScreens.CODE;
      const rows = Math.floor((h + 6) / 11);
      const from = Math.floor(u.flow * 2);
      this.shown(lines, from, rows).forEach(([line, n], i) => {
        const ly = y + 1 + i * 11;
        b.strip(String(((n % 90) + 90) % 90).padStart(2, '0'), x + 1, ly, 0, 1);
        if (!line) return;
        const inset = line.length - line.trimStart().length;
        const said = i === rows - 1 ? line.slice(0, inset + Math.floor((u.flow * 2) % 1 * 40)) : line; // prettier-ignore
        if (u.hash(n, 10) < 0.35) b.strip(said.trimStart(), x + 20 + inset * 6, ly, 0, 1);
        else b.text(said, x + 22, ly, 1);
      });
    },
    files(b, x, y, w, h, u) {
      const top = h > 44 ? 17 : 1;
      const turn = Math.floor(u.flow);
      const picked = turn % this.FILES.length;
      if (h > 44) {
        b.box(x + 2, y + 2, w - 4, 13, 0);
        b.ring(x + 9, y + 7, 3, 0);
        b.line(x + 11, y + 10, x + 13, y + 12, 0);
        const word = this.FILES[Math.floor(turn / 4) % 10][0].split(/[-.]/)[0];
        const typed = word.slice(0, Math.ceil((u.flow % 4) * 2.5));
        b.text(typed, x + 17, y + 3, 0);
        if (u.flow % 1 < 0.5) b.fill(x + 18 + typed.length * 6, y + 4, 1, 9, 0);
      }
      this.FILES.forEach(([name, size], i) => {
        const ly = y + top + i * 14;
        const lit = i === picked;
        if (lit) b.fill(x, ly, w, 13, 0);
        this.page(b, x + 4, ly, lit ? 1 : 0, lit ? 0 : 1);
        b.text(name, x + 18, ly + 2, lit ? 1 : 0);
        if (w > 140) b.text(size, x + w - 4, ly + 2, lit ? 1 : 0, { align: 'right' });
      });
    },
    steps(b, x, y, w, h, u) {
      const cols = w < 60 ? 8 : 16;
      const rows = clamp(Math.floor(h / 11), 2, 8);
      const [sw, sh] = [w / cols, h / rows];
      const pos = Math.floor(u.flow * 4) % cols;
      const bar = Math.floor(u.flow / 16);
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const on = u.hash(r * 64 + c + bar * 997, 11) < (r ? 0.26 : c % 4 ? 0.06 : 1);
          const [bx, by] = [Math.round(x + c * sw), Math.round(y + r * sh)];
          const [bw, bh] = [Math.round(x + (c + 1) * sw) - bx - 1, Math.round(y + (r + 1) * sh) - by - 1];
          if (on) b.fill(bx, by, bw, bh, c === pos ? b.hot(1) : 0);
          else b.tone(bx, by, bw, bh, c === pos ? 0.4 : c % 4 ? 0.95 : 0.8);
          if (on && c === pos) b.box(bx, by, bw, bh, 0);
        }
    },
    chat(b, x, y, w, h, u) {
      const at = u.flow / 3;
      const now = Math.floor(at);
      const most = Math.max(4, Math.floor((w - 16) / 6)); // letters a line
      let foot = y + h - 3 + Math.round((1 - clamp((at % 1) * 7, 0, 1)) * 16);
      for (let i = 0; i < 12 && foot > y; i++) {
        const n = now - i;
        const line = this.CHAT[((n % this.CHAT.length) + this.CHAT.length) % this.CHAT.length];
        const said = [''];
        for (const word of line.split(' ')) {
          const last = said[said.length - 1];
          if (last && last.length + 1 + word.length > most) said.push(word);
          else said[said.length - 1] = last ? `${last} ${word}` : word;
        }
        const mine = n % 2 !== 0;
        const wide = Math.max(...said.map((one) => one.length)) * 6 + 9;
        const high = said.length * 10 + 4;
        const bx = mine ? x + w - wide - 3 : x + 3;
        const by = foot - high;
        b.fill(bx + 1, by, wide - 2, high, 0);
        b.fill(bx, by + 1, wide, high - 2, 0);
        if (!mine) b.fill(bx + 1, by + 1, wide - 2, high - 2, 1);
        // the latest is being typed
        let left = i ? Infinity : Math.ceil(line.length * clamp((at % 1) * 2.2, 0, 1));
        said.forEach((one, j) => {
          b.text(one.slice(0, Math.max(0, left)), bx + 5, by + 2 + j * 10, mine ? 1 : 0);
          left -= one.length + 1;
        });
        foot = by - 3;
      }
    },
    title(b, x, y, w, h, u) {
      // as big as fits: a word a line if that makes it bigger
      const words = u.title.split(/\s+/).filter(Boolean).slice(0, 6);
      const one = [words.join(' ')];
      const fit = (lines) =>
        Math.min(
          (w - 8) / (Math.max(...lines.map((line) => line.length)) * 6),
          (h - 10) / (lines.length * 10)
        );
      const lines = fit(words) > fit(one) ? words : one;
      const k = Math.max(1, Math.floor(fit(lines)));
      const top = Math.round(y + (h - lines.length * 10 * k) / 2);
      const hit = Math.exp(-u.ages[0] * 4);
      const block = Math.min(w, h) * (0.3 + 0.25 * u.bass);
      b.tone(x + w - block - 3, y + 3, block, block, 0.45);
      const push = Math.round(hit * k * 1.5);
      lines.forEach((line, i) => {
        const at = [x + w / 2, top + i * 10 * k];
        if (push) b.text(line, at[0] + push, at[1] + push, b.hot(0), { k, align: 'center' });
        b.text(line, ...at, 0, { k, bold: k > 1, align: 'center' });
      });
      b.fill(x + 4, y + h - 5, (w - 8) * ((u.flow / 8) % 1), 2, 0);
    },
    map(b, x, y, w, h, u) {
      const s = 0.028;
      const [ox, oy] = [u.t * 2.2, u.hash(1, 12) * 900];
      const height = (i, j) => {
        const [p, q] = [(i + ox) * s, (j + oy) * s];
        return Math.sin(p + 1.7 * Math.sin(q * 0.8)) + Math.sin(q * 1.3 - 0.9 * Math.sin(p * 0.7)) * 0.8 + 0.3 * Math.sin((p + q) * 2.3); // prettier-ignore
      };
      b.shade(x, y, w, h, (i, j) => {
        const v = height(i, j);
        if (v < -0.8) return 0.55;
        const level = (v * 3.2 + 9) % 1;
        return level < 0.13 ? 0 : 1;
      });
      // a way across it, and who is on it
      const points = Array.from({ length: 7 }, (_, i) => [
        x + (w * (i + 0.3)) / 6.6,
        y + h * (0.2 + 0.6 * u.hash(i, 13)),
      ]);
      const at = (u.flow / 16) % 1;
      points.slice(1).forEach(([px, py], i) => {
        for (const by of [0, 1]) b.line(points[i][0], points[i][1] + by, px, py + by, 0, 4, 3);
      });
      const leg = Math.min(5, Math.floor(at * 6));
      const k = at * 6 - leg;
      const [mx, my] = [0, 1].map((c) => points[leg][c] + (points[leg + 1][c] - points[leg][c]) * k);
      b.disc(mx, my, 6 + 5 * u.bass, 1);
      b.ring(mx, my, 6 + 5 * u.bass, 0);
      b.disc(mx, my, 3, 0);
      b.disc(mx, my, 2, b.hot(1));
    },
    record(b, x, y, w, h, u) {
      const r = Math.min(w, h) * 0.46;
      const [cx, cy] = [w / 2, h / 2];
      const turn = u.t * 2.1;
      b.shade(x, y, w, h, (i, j) => {
        const [p, q] = [i - cx, j - cy];
        const k = Math.hypot(p, q) / r;
        if (k > 1 || k < 0.09) return 0;
        const a = Math.atan2(q, p);
        if (k < 0.34) return Math.cos(a - turn) > 0.2 ? 1 : 0.35;
        const shine = Math.abs(Math.cos(a - 0.6)) ** 7;
        return 0.12 + 0.7 * shine + 0.14 * Math.sin(k * r * 1.1) + 0.2 * u.bass * Math.sin(k * 40 - a);
      });
      if (r < 14) return;
      const [ax, ay] = [x + cx + r * 1.02, y + cy - r * 0.95];
      const to = [x + cx + r * (0.62 - 0.2 * ((u.flow / 64) % 1)), y + cy + r * 0.45];
      for (const by of [-1, 0, 1]) b.line(ax + by, ay, to[0] + by, to[1], by ? 0 : 1);
      b.disc(ax, ay, 4, 1);
      b.fill(to[0] - 2, to[1] - 2, 5, 7, b.hot(1));
    },
    numbers(b, x, y, w, h, u) {
      const rows = Math.ceil(h / 11);
      const from = Math.floor(u.flow * 2);
      const cols = Math.max(1, Math.floor((w - 22) / 30));
      const lit = u.hits.high[0] % Math.max(1, rows);
      for (let i = 0; i < rows; i++) {
        const n = from + i;
        const ly = y + 1 + i * 11;
        const on = i === lit;
        if (on) b.fill(x, ly, w, 10, 0);
        b.text(String(n % 100).padStart(2, '0'), x + 3, ly, on ? 1 : 0);
        for (let c = 0; c < cols; c++)
          b.text(String(Math.floor(u.hash(n * 8 + c, 14) * 999)), x + 44 + c * 30, ly, on ? 1 : 0, { align: 'right' }); // prettier-ignore
      }
    },
    pulse(b, x, y, w, h, u) {
      const r = Math.min(w, h) * 0.46;
      const [cx, cy] = [x + w / 2, y + h / 2];
      for (let i = 0; i < 4; i++) {
        const k = (u.flow / 4 + i / 4) % 1;
        b.ring(cx, cy, r * k, 0, 1, 1 + Math.floor(k * 4));
      }
      const size = r * (0.28 + 0.42 * u.bass);
      b.disc(cx, cy, size, 0);
      b.disc(cx, cy, size * 0.6, 1);
      b.disc(cx, cy, size * 0.4, b.hot(0));
    },
    wire(b, x, y, w, h, u) {
      const r = Math.min(w, h) * (0.3 + 0.08 * u.mid);
      const [a, c] = [u.t * 0.7, 0.5 + 0.3 * Math.sin(u.t * 0.4)];
      const at = ([p, q, s]) => {
        const [X, Z] = [p * Math.cos(a) + s * Math.sin(a), s * Math.cos(a) - p * Math.sin(a)];
        const Y = q * Math.cos(c) - Z * Math.sin(c);
        const k = 3.4 / (3.4 - q * Math.sin(c) - Z * Math.cos(c));
        return [x + w / 2 + X * r * k, y + h / 2 - Y * r * k];
      };
      const corner = (n, size) => [n & 1 ? size : -size, n & 2 ? size : -size, n & 4 ? size : -size];
      const inner = 0.45 + 0.35 * u.bass;
      for (let n = 0; n < 8; n++) {
        b.line(...at(corner(n, 1)), ...at(corner(n, inner)), 1, 1, 2);
        for (const bit of [1, 2, 4])
          if (!(n & bit))
            for (const size of [1, inner])
              b.line(...at(corner(n, size)), ...at(corner(n | bit, size)), size === 1 ? 1 : b.hot(1));
        const [px, py] = at(corner(n, 1));
        b.fill(px - 1, py - 1, 3, 3, 1);
      }
      if (w > 80 && h > 50) b.text(`${Math.floor(((a * 57.3) % 360))} deg`, x + 3, y + h - 11, 1); // prettier-ignore
    },
    count(b, x, y, w, h, u) {
      const beat = Math.floor(u.flow) % 4;
      const foot = h > 40 ? 9 : 0;
      const k = Math.max(1, Math.floor(Math.min((w - 4) / 6, (h - foot - 2) / 8)));
      b.text(beat + 1, x + w / 2 + k / 2, y + (h - foot - 7 * k) / 2 - k, 0, {
        k,
        bold: true,
        align: 'center',
      });
      if (!foot) return;
      const wide = (w - 4) / 4;
      for (let i = 0; i < 4; i++) {
        b.fill(x + 2 + i * wide, y + h - 8, wide - 2, 6, 0);
        if (i !== beat) b.fill(x + 3 + i * wide, y + h - 7, wide - 4, 4, 1);
        else b.fill(x + 3 + i * wide, y + h - 7, wide - 4, 4, b.hot(0));
      }
    },
    inbox(b, x, y, w, h, u) {
      const at = u.flow / 8;
      const slide = Math.round((1 - clamp((at % 1) * 8, 0, 1)) * 25);
      for (let i = 0; i * 25 - slide < h; i++) {
        const n = Math.floor(at) - i + 600;
        const [who, what] = this.MAIL[n % this.MAIL.length];
        const ly = y + 3 + i * 25 - slide;
        if (!i) b.disc(x + 5, ly + 5, 2, b.hot(0)), b.ring(x + 5, ly + 5, 3, 0);
        b.text(who, x + 12, ly, 0, { bold: true, space: 1 });
        b.text(what, x + 12, ly + 10, 0);
        for (let p = x + 2; p < x + w - 2; p += 2) b.dot(p, ly + 22, 0);
      }
    },
    clock(b, x, y, w, h, u) {
      const r = Math.min(w, h) * 0.46;
      const [cx, cy] = [x + w / 2, y + h / 2];
      b.ring(cx, cy, r, 0);
      b.ring(cx, cy, r - 1, 0);
      const hand = (turn, long, c, thick) => {
        const a = turn * 2 * Math.PI - Math.PI / 2;
        for (let i = -thick; i <= thick; i++)
          b.line(cx - Math.sin(a) * i, cy + Math.cos(a) * i, cx + Math.cos(a) * r * long, cy + Math.sin(a) * r * long, c); // prettier-ignore
      };
      for (let i = 0; i < 12; i++) {
        const a = (i / 6) * Math.PI;
        const from = i % 3 ? 0.88 : 0.76;
        b.line(cx + Math.cos(a) * r * from, cy + Math.sin(a) * r * from, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0); // prettier-ignore
      }
      // the second hand goes a step a beat, with a little throw
      const beat = Math.floor(u.flow);
      const k = Math.min(1, (u.flow % 1) * 5);
      hand(((u.flow / 3600) % 1) * 5 + u.hash(3, 15), 0.5, 0, 1);
      hand(((u.flow / 240) % 1) + u.hash(4, 15), 0.75, 0, 1);
      hand((beat - 1 + k + 0.35 * Math.sin(k * Math.PI)) / 60, 0.86, b.hot(0), 0);
      b.disc(cx, cy, 2, 0);
    },
  },
};

GenScreens.DESKS.desktop = (d, state) => GenTiles.paint(d, state);
