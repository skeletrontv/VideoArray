/* genscreens.js: the live sources' Screens style: whole interfaces that run by themselves.
 *
 * Defines: GEN_DESKS, GEN_PANED, GEN_TERRAINS, GenScreens, DeskPen
 *
 * Drawn in 2D: each desk is a function on GenScreens.DESKS, (d, state) with d a DeskPen: the cell's canvas in output
 * pixels, the recipe's four colours, three typefaces (vendor/screenfonts.js) and small parts (chips, meters, tables,
 * typed code, wireframes). Everything it shows is a function of Generators.state: uTime, the beats gone by (`flow`),
 * the bands, each band's latest hit (`hits`) and hashes of uOwn, never a counter, so a render matches the preview.
 * Every `gen.every` beats a desk moves on (`d.turn`, `d.since`): another view, another layout, another window.
 *
 * Those in GEN_PANED have several layouts, and change between them every `gen.panes` beats (GenScreens.panes).
 *
 * A desk lays itself out by the cell's output pixels: `d.t` is the text's height, `d.small` a cell under 360 px high
 * (less of everything, the letters bigger for its size), `d.tall` one higher than wide.
 *
 * The Code grid takes words of the user's own (gen.words, gen.wordShare): `worded` puts them in place of whole words and numbers.
 *
 * Then the monitor (gen.crt): the picture goes through a WebGL pass that bulges it, pulls the colours apart towards the
 * edges and lays scan lines over it. The typefaces load when a desk is first drawn; a render waits (Generators.settle).
 */
'use strict';

const GEN_DESKS = {
  mission: 'Mission control',
  code: 'Code grid',
  nodes: 'Node windows',
  cad: 'CAD drafting',
  console: 'Control desk',
  hud: 'Target finder',
  popups: 'Pop-up windows',
  desktop: 'Tiled desktop', // (gentiles.js; Auto leaves it and those after it out: Generators.picks)
  field: 'Scan field', // (genscans.js, these three)
  index: 'Index',
  carapace: 'Carapace',
};
/* the Scan field's (GenScans.land): beats till another land */
/* those that can set their panes out anew (gen.panes) */
const GEN_PANED = ['mission', 'nodes', 'cad', 'console', 'index'];
const GEN_TERRAINS = {
  4: 'Every 4 beats',
  8: 'Every 8 beats',
  16: 'Every 16 beats',
  mixed: 'Mixed: 4, 8 and 16',
  off: 'Never',
};

GenShapes.CODE.crt = `
precision highp float;
uniform sampler2D uPicture;
uniform vec2 uDim, uTex;
uniform float uCrt, uBend, uLine, uTime, uPulse, uGlitch, uSeed;
uniform vec3 uBack;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 at(vec2 p){ return texture2D(uPicture, vec2(p.x * uTex.x, 1. - (1. - p.y) * uTex.y)).rgb; }
void main(){
  vec2 p = gl_FragCoord.xy / uDim, q = p * 2. - 1.;
  q *= 1. + uBend * .13 * dot(q.yx, q.yx) * vec2(.8, 1.); // the glass bulges
  q *= 1. - uBend * .05;
  vec2 e = 1. - abs(q);
  float edge = uBend > 0. ? smoothstep(0., .012, min(e.x, e.y)) : 1.;
  p = q * .5 + .5;
  vec2 pull = q * dot(q, q) * uCrt * .0018;
  vec3 c = vec3(at(p + pull).r, at(p).g, at(p - pull).b);
  float line = .5 + .5 * cos(gl_FragCoord.y / uLine * 6.2831853);
  c *= 1. - uCrt * .5 * line * (1. - .45 * max(c.r, max(c.g, c.b)));
  float roll = fract(p.y + uTime * .07);
  c += uCrt * .035 * smoothstep(.9, 1., roll) + uCrt * .03 * (hash(gl_FragCoord.xy + fract(uTime) * 61.) - .5);
  c *= 1. - uBend * .38 * smoothstep(.5, 1.9, dot(q, q));
  gl_FragColor = vec4(mix(uBack * (1. - .6 * uCrt), c, edge), 1.);
}`;

const GenScreens = {
  /* ── the typefaces ── */
  font: null, // 'loading' | 'ready' | 'failed'
  loaded: null,
  loadFonts() {
    if (this.loaded) return this.loaded;
    this.font = 'loading';
    const faces = Object.entries(SCREEN_FONTS).map(async ([name, data]) => {
      document.fonts.add(await new FontFace(name, `url(data:font/woff2;base64,${data})`).load());
    });
    return (this.loaded = Promise.all(faces).then(
      () => {
        this.font = 'ready';
        this.last = '';
        Preview.dirty = true;
        Bus.emit('livefont');
      },
      (error) => {
        this.font = 'failed'; // the computer's own stand in
        console.warn('The screens use the computer’s own typefaces:', error);
      }
    ));
  },

  /* ── a cell ── */
  last: '', // what the canvas holds: cells playing one recipe alike cost one drawing
  paint(ctx, rect, gen, state) {
    this.loadFonts();
    const m = ctx.getTransform();
    const scale = Math.hypot(m.a, m.b) * (Compositor.quality === 'low' ? 0.75 : 1);
    const w = clamp(Math.ceil(rect.w * scale), 1, 4096);
    const h = clamp(Math.ceil(rect.h * scale), 1, 4096);
    const { desk, style, title, zoom, density, amount, glow, crt, palette, colour, colour2, back, every } =
      gen;
    const { words, wordShare, terrain, panes, scans, scenes } = gen;
    const look = [
      desk,
      style,
      title,
      zoom,
      density,
      amount,
      glow,
      crt,
      palette,
      colour,
      colour2,
      back,
      every,
      words,
      wordShare,
      terrain,
      panes,
      scans,
      scenes,
    ];
    const key = JSON.stringify([state, look, rect.w, rect.h, w, h, this.font]);
    const own = this.canvas('scratch', w, h);
    if (key !== this.last) {
      own.setTransform(1, 0, 0, 1, 0, 0);
      own.globalAlpha = 1;
      own.globalCompositeOperation = 'source-over';
      own.fillStyle = gen.back;
      own.fillRect(0, 0, w, h);
      own.setTransform(w / rect.w, 0, 0, h / rect.h, 0, 0);
      own.save();
      const pen = new DeskPen(own, gen, state, rect.w, rect.h);
      this.DESKS[Object.keys(GEN_DESKS)[state.uPattern]].call(this, pen, state);
      own.restore();
      own.globalAlpha = 1;
      if (glow > 0 && !Compositor.light && !GenMaps.bright(back)) GenShow.glow.call(this, own, w, h, glow);
      own.setTransform(1, 0, 0, 1, 0, 0);
      this.hits(own, w, h, gen, state);
      this.last = pen.late ? '' : key; // (a picture in it is still being made)
    }
    if (crt > 0 && this.monitor(ctx, rect, gen, state, own.canvas, w, h, scale)) return;
    ctx.drawImage(own.canvas, 0, 0, w, h, rect.x, rect.y, rect.w, rect.h);
  },
  scratch: null,
  small: null,
  canvas(...all) {
    return GenShow.canvas.apply(this, all);
  },

  /* what a glitch and a hit do to the picture: rows out of place, inverted, black or white */
  hits(ctx, w, h, gen, state) {
    const torn = Math.max(state.uGlitch * 0.5, state.uCorrupt * 0.7);
    if (torn > 0.02) {
      const random = seededRandom(state.uSeed * 53 + Math.floor(state.uTime * 12));
      for (let i = 0; i < 14; i++) {
        const y = Math.floor(random() * h);
        const high = Math.max(1, Math.floor((0.004 + random() * 0.05) * h));
        const by = (random() - 0.5) * torn * 0.3 * w;
        if (random() < 0.4 + torn) ctx.drawImage(ctx.canvas, 0, y, w, high, by, y, w, high);
      }
    }
    const over = (colour, alpha, mode = 'source-over') => {
      ctx.globalCompositeOperation = mode;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    };
    if (state.uInvert) over('#fff', 1, 'difference');
    if (state.uBlack) over(gen.back, 1);
    if (state.uWhite > 0) over('#fff', clamp(state.uWhite, 0, 1));
  },

  /* the picture through the glass of an old monitor → drawn (false: its program isn't there yet) */
  texture: null,
  flat: false, // the cell is bulged (bulge.js): the lines and colours here, not the curve
  monitor(ctx, rect, gen, state, picture, w, h, scale) {
    const gl = Generators.gl;
    const shape = GenShapes.program(gl, 'crt', !Cameras.live);
    if (!shape) return false;
    if (!Generators.warmUp(gl)) return false;
    Generators.drawn = ''; // (its canvas is about to hold this)
    const canvas = gl.canvas;
    if (canvas.width < w || canvas.height < h) {
      canvas.width = Math.max(canvas.width, w);
      canvas.height = Math.max(canvas.height, h);
    }
    gl.activeTexture(gl.TEXTURE0);
    if (!this.texture || this.texture.gl !== gl) this.texture = { gl, t: Generators.texture(gl, gl.LINEAR) };
    gl.bindTexture(gl.TEXTURE_2D, this.texture.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(shape.p);
    const { u } = shape;
    gl.uniform1i(u.uPicture, 0);
    gl.uniform2f(u.uDim, w, h);
    gl.uniform2f(u.uTex, w / picture.width, h / picture.height);
    // lines a whole number of drawn pixels apart, so they don't beat against the screen's
    const uLine = Math.max(2, Math.round(Math.max(3, rect.h / 270) * scale));
    Generators.set(gl, u, { ...state, uCrt: gen.crt, uBend: this.flat ? 0 : gen.crt, uLine });
    gl.uniform3fv(u.uBack, GenShapes.rgb(gen.back));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.drawImage(canvas, 0, canvas.height - h, w, h, rect.x, rect.y, rect.w, rect.h);
    return true;
  },

  /* ── what they say (all invented) ── */

  SKY: ['VESTA', 'HALCYON', 'ORRERY', 'MERIDIAN', 'TALLOW', 'KESTREL', 'UMBRA', 'PALLAS', 'CORVID', 'LUMEN'],
  LOG: [
    'UPLINK OPEN / RAW RETURN',
    'CARRIER LOCK 8.42 GHZ',
    'EPHEMERIS LOADED 2162 REC',
    'STAR TRACKER A NOMINAL',
    'GYRO BIAS CORRECTED',
    'TELEMETRY FRAME SYNC',
    'CLOSE APPROACH FLAGGED',
    'AMBIENT CHANNEL ARMED',
    'DOPPLER RESIDUAL 0.03',
    'SOLAR WIND 412 KM/S',
    'BUS VOLTAGE 28.1 V',
    'ANTENNA SLEW COMPLETE',
    'CATALOGUE STREAM RESUMED',
    'MEMORY SCRUB PASS 7',
    'RANGE GATE SET',
    'SAFE MODE DISARMED',
  ],
  CODE: [
    '#!/usr/bin/env python',
    '# coding: utf-8',
    '',
    'import os, json',
    'import numpy as np',
    'from grid import Cell, Wall',
    '',
    'cells = [Cell(i) for i in range(16)]',
    'seed = 20931',
    '',
    'def blend(a, b, k):',
    '    k = k * k * (3 - 2 * k)',
    '    return a + (b - a) * k',
    '',
    '# find the loudest band',
    'def peak(frame):',
    '    bands = np.fft.rfft(frame)',
    '    return int(np.argmax(np.abs(bands)))',
    '',
    'for cell in cells:',
    '    cell.source = pick(sources, seed)',
    '    if cell.age > limit:',
    '        cell.swap(next(queue))',
    '',
    'with open("wall.json") as f:',
    '    wall = Wall(**json.load(f))',
    '',
    'state = {"open": [], "seen": set()}',
    'while state["open"]:',
    '    node = state["open"].pop()',
    '    expand(node, depth=4)',
    '',
    'mask = field > field.mean()',
    'out = np.where(mask, field, 0)',
    'save("frame_%05d.png" % n, out)',
    'print("done", len(cells))',
  ],
  NOTES: [
    'Cluster size: 4',
    '  + Keeping 1 existing blob',
    "    ['rocky outcrop']",
    '  - Removing 2 new blobs',
    '    []',
    '',
    'Expanding blob: 3',
    'Tail: []',
    'State: (0, 1, 2, 7)',
    'Overlapping blobs in state: [0]',
    '=== FILL IN ===',
    '  steps: 30',
    '  source: (1392, 1976)',
    'Creating session...',
    '',
    'Loaded data:',
    '  - Blobs: 15',
    '  - Transitions: 8',
  ],
  WORDS: [
    'crown',
    'her hands',
    'a person',
    'human face',
    'books',
    'window',
    'water',
    'statue',
    'trees',
    'bird',
  ],
  WINDOWS: [
    ['SYSTEM', 'The signal has left the building.', ['OK', 'CANCEL']],
    ['WARNING', 'Memory is remembering something else.', ['IGNORE', 'RETRY']],
    ['COPYING', 'frame_00482.tif to /void', ['STOP']],
    ['ERROR 0x3F', 'Colour not found.', ['ABORT', 'RETRY']],
    ['MESSAGE', 'Are you still watching?', ['YES', 'YES']],
    ['UPDATE', 'Installing more pixels…', ['LATER']],
    ['NETWORK', 'Host is dreaming. Reconnect?', ['WAIT', 'WAKE']],
    ['DISK', 'Drive W: is full of light.', ['EMPTY', 'KEEP']],
  ],

  /* 'mixed': how 16 beats are shared out */
  MIXES: [[16], [8, 8], [8, 4, 4], [4, 4, 8], [4, 8, 4], [4, 4, 4, 4]],
  /* What comes round every `how` beats (a GEN_TERRAINS name) → { n: which one in all, ago, left: beats } */
  due(d, flow, how, salt) {
    if (how === 'off') return { n: 0, ago: 99, left: 99 };
    if (how !== 'mixed') {
      const n = Math.floor(flow / Number(how));
      return { n, ago: flow - n * how, left: how - (flow - n * how) };
    }
    const block = Math.floor(flow / 16);
    const into = flow - block * 16;
    let from = 0;
    let part = 16;
    for (part of this.MIXES[Math.floor(d.hash(block, salt) * this.MIXES.length)]) {
      if (into < from + part) break;
      from += part;
    }
    return { n: block * 4 + from / 4, ago: into - from, left: from + part - into };
  },

  /* ── layouts: a desk of panes sets itself out anew (gen.panes) ── */

  /* Which of `count` layouts there is now, and which before it. The first is how the desk always was; never the same twice
     running: they come round in an order of the source's own */
  arranged(d, state, count) {
    const { n, ago } = this.due(d, state.flow, d.gen.panes, 171);
    if (d.gen.panes === 'off') return { now: 0, old: 0, ago };
    const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => d.hash(a, 172) - d.hash(b, 172));
    // ('mixed' leaves numbers out, which could give the same one again)
    const step = d.gen.panes === 'mixed' ? this.turns(d, state.flow) : n;
    const pick = (k) => order[((k % count) + count) % count];
    // (with the project's transitions the change is theirs)
    return { now: pick(step), old: pick(step - 1), ago: d.gen.scenes === 'own' ? ago : 99 };
  },
  /* how many 'mixed' changes there were in the last while, counted from a fixed place, so that it is the same at every asking */
  turns(d, flow) {
    const block = Math.floor(flow / 16);
    let sum = 0;
    const parts = (b) => this.MIXES[Math.floor(d.hash(b, 171) * this.MIXES.length)];
    for (let b = Math.floor(block / 64) * 64; b < block; b++) sum += parts(b).length;
    let from = 0;
    for (const part of parts(block)) {
      if (flow - block * 16 < from + part) break;
      from += part;
      sum++;
    }
    return sum;
  },
  /* how far pane i has got to its new place, 0–1: one after another */
  settling: (d, ago, i) => d.ease(clamp((ago - i * 0.1) / 0.6, 0, 1)),
  between: (a, b, k) => a.map((v, i) => v + (b[i] - v) * k),
  /* The panes now, from a list of layouts: { name: [x, y, w, h], … } each → { …the same, moving, at: which layout } */
  panes(d, state, layouts) {
    const { now, old, ago } = this.arranged(d, state, layouts.length);
    if (d.gen.panes !== 'off') layouts = layouts.map((one) => this.onWall(d, one));
    const out = { at: now, moving: 0 };
    Object.keys(layouts[now]).forEach((name, i) => {
      const k = this.settling(d, ago, i);
      out.moving = Math.max(out.moving, 1 - k);
      out[name] = k < 1 ? this.between(layouts[old][name], layouts[now][name], k) : layouts[now][name];
    });
    return out;
  },
  /* Over a row of screens, the upright edges between panes go on the gaps between the screens (nothing is cut in two there),
     if every pane keeps its place that way */
  onWall(d, layout) {
    const screens = GenScans.screens(d);
    if (screens.length < 3 || screens.some((s) => s.y > screens[0].h * 0.5)) return layout;
    // the gap nearest to x: [where the screen before it ends, where the next one starts]
    const gaps = screens.slice(1).map((s, i) => [screens[i].x + screens[i].w, s.x]);
    const to = (x, side) =>
      x < d.w * 0.1 || x > d.w * 0.9
        ? x
        : gaps.reduce((a, b) => (Math.abs(b[0] + b[1] - 2 * x) < Math.abs(a[0] + a[1] - 2 * x) ? b : a))[
            side
          ];
    const out = {};
    for (const [name, [x, y, w, h]] of Object.entries(layout)) {
      out[name] = [to(x, 1), y, to(x + w, 0) - to(x, 1), h];
      if (w > 1 && out[name][2] < 1) return layout;
    }
    return out;
  },
  /* where a pane's own middle is, from its left edge: over a row of screens, the middle of the screen nearest to it */
  centre(d, [x, , w]) {
    if (d.gen.panes === 'off' || !GenWeave.wall) return w / 2;
    const mids = GenScans.screens(d).map((s) => s.x + s.w / 2 - x);
    return mids.reduce((a, b) => (Math.abs(b - w / 2) < Math.abs(a - w / 2) - 1 ? b : a));
  },
  /* draw in a pane as if it were the whole picture: draw(w, h) */
  within(d, [x, y, w, h], draw, clip = true) {
    if (w < 2 || h < 2) return;
    const inside = () => {
      d.ctx.save();
      d.ctx.translate(x, y);
      draw(w, h);
      d.ctx.restore();
    };
    if (clip) d.clip(x, y, w, h, inside);
    else inside();
  },

  DESKS: {
    /* ── Mission control: a big view (a globe, a craft, the sky), a timeline, a feed and a log ── */
    mission(d, state) {
      const { w, h, t } = d;
      const pad = t * 0.9;
      const feed = !d.tall && !d.small;
      const thin = h * 0.1;
      const p = this.panes(
        d,
        state,
        feed
          ? [
              // (the big view, the timeline, the small views, the lists)
              { main: [0, 0, w * 0.66, h * 0.74], bar: [0, h * 0.74, w * 0.66, thin], views: [0, h * 0.84, w * 0.66, h * 0.16], lists: [w * 0.66, 0, w * 0.34, h] }, // prettier-ignore
              { main: [w * 0.3, h * 0.24, w * 0.7, h * 0.66], bar: [w * 0.3, h * 0.9, w * 0.7, thin], views: [w * 0.3, 0, w * 0.7, h * 0.24], lists: [0, 0, w * 0.3, h] }, // prettier-ignore
              { main: [w * 0.2, 0, w * 0.52, h * 0.9], bar: [w * 0.2, h * 0.9, w * 0.52, thin], views: [0, 0, w * 0.2, h], lists: [w * 0.72, 0, w * 0.28, h] }, // prettier-ignore
              { main: [0, thin, w, h * 0.56], bar: [0, 0, w, thin], views: [w * 0.36, h * 0.66, w * 0.64, h * 0.34], lists: [0, h * 0.66, w * 0.36, h * 0.34] }, // prettier-ignore
              { main: [0, 0, w * 0.5, h * 0.9], bar: [0, h * 0.9, w, thin], views: [w * 0.5, h * 0.5, w * 0.5, h * 0.4], lists: [w * 0.5, 0, w * 0.5, h * 0.5] }, // prettier-ignore
            ]
          : d.small
            ? [{ main: [0, 0, w, h], bar: [0, h, w, 0], views: [0, h, w, 0], lists: [0, h, w, 0] }]
            : [{ main: [0, 0, w, h * 0.56], bar: [0, h * 0.56, w, h * 0.075], views: [0, h * 0.635, w, h * 0.085], lists: [0, h * 0.72, w, h * 0.28] }] // prettier-ignore
      );
      const [left, up, right, low] = p.main;
      const middle = this.centre(d, p.main);
      const views = ['globe', 'craft', 'sky'];
      const view = views[(d.turn + Math.floor(d.hash(1) * 3)) % 3];
      const heard = this.heard(d, state);

      // the view
      d.ctx.save();
      d.ctx.translate(left, up);
      d.clip(0, 0, right, low, () => {
        d.stars(0, 0, right, low, 60 + 120 * d.gen.density, 11);
        const r = Math.min(right, low) * (d.small ? 0.4 : 0.36);
        const zoom = (1 + 0.35 * (1 - d.ease(Math.min(1, d.since / 1.5)))) * (1 + 0.17 * heard.bass.hit);
        this[view](d, state, middle, low * 0.52, r * zoom);
        this.signals(d, heard, right, low, r, middle);
      });
      const name = { globe: 'GEOCENTRIC', craft: 'CRAFT', sky: 'HELIOCENTRIC' }[view];
      d.chip(name, pad, pad, 0);
      const title = (
        d.gen.title || `${this.SKY[Math.floor(d.hash(2) * 10)]}: DEEP FIELD WATCH`
      ).toUpperCase();
      if (d.small) {
        d.text(title.slice(0, Math.floor((w - pad * 2) / (t * 0.45))), pad, h - pad - t, { c: 3 });
        d.meter(pad, h - pad * 0.7, w - pad * 2, t * 0.12, heard.bass.level, 1);
        d.ctx.restore();
        return;
      }
      d.text(title, right - pad, pad * 0.9, { k: 1.5, c: 3, align: 'right' });
      d.text(
        `TRACKED ${84 + (d.turn % 9)}   PLOTTED 22   FLAGGED ${1 + (state.hits.bass[0] % 9)}`,
        right - pad,
        pad + t * 1.7,
        {
          c: 1,
          a: 0.8,
          align: 'right',
        }
      );
      d.text('SRC OPEN CATALOGUE / 2162 REC', right - pad, pad + t * 2.8, { c: 2, a: 0.7, align: 'right' });
      if (d.blink(1.2)) d.dot(pad + t * 0.4, pad + t * 2.55, t * 0.2, 2);
      d.text('AUDIO ON', pad + t, pad + t * 2.05, { c: 2, a: 0.8 });
      d.ctx.restore();
      if (p.at) for (const name of ['main', 'bar', 'views', 'lists']) d.box(...p[name], 1, 0.9);
      if (p.moving) for (const name of ['main', 'views', 'lists']) d.box(...p[name], 3, p.moving, 0.12);

      // the timeline
      const [barX, y, barW, bar] = p.bar;
      d.ctx.save();
      d.ctx.translate(barX, 0);
      d.line(0, y, barW, y, 1, 0.9);
      const day = Math.floor(state.flow / 4);
      const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
      const minute = Math.floor((state.flow % 4) * 360);
      const clock = [minute / 60, minute % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
      const date = `2031-${months[Math.floor(day / 28) % 12]}-${String((day % 28) + 1).padStart(2, '0')} ${clock}Z`;
      const mid = y + bar * 0.3;
      d.box(pad, mid, t * 1.6, t * 1.5, 0, 0.9);
      d.poly(
        [
          [pad + t * 0.55, mid + t * 0.35],
          [pad + t * 1.15, mid + t * 0.75],
          [pad + t * 0.55, mid + t * 1.15],
        ],
        0
      );
      d.chip('NOW', pad + t * 2.2, mid, 0);
      d.text('MISSION TIME', pad + t * 5.4, mid - t * 0.1, { c: 1, a: 0.7 });
      d.text(date, barW - pad, mid - t * 0.25, { c: 3, k: 1.15, align: 'right', font: 'mono' });
      const x0 = pad + t * 5.4;
      const x1 = barW - pad;
      d.line(x0, mid + t * 1.45, x1, mid + t * 1.45, 0, 0.9, 0.09);
      for (let i = 0; i <= 24; i++)
        d.line(x0 + ((x1 - x0) * i) / 24, mid + t * 1.3, x0 + ((x1 - x0) * i) / 24, mid + t * 1.45, 0, 0.5);
      const at = x0 + (x1 - x0) * ((state.flow / 64) % 1);
      const s = t * (0.36 + 0.15 * state.uPulse);
      d.poly(
        [
          [at - s, mid + t * 1.7],
          [at - s, mid + t * 1.1],
          [at, mid + t * 0.75],
          [at + s, mid + t * 1.1],
          [at + s, mid + t * 1.7],
        ],
        2
      );
      d.ctx.restore();

      // small views, side by side or one over the other
      const [vx, vy, vw, vh] = p.views;
      d.line(vx, vy, vx + vw, vy, 1, 0.6);
      const count = d.tall ? 2 : 3;
      const over = vh > vw;
      for (let i = 0; i < count; i++) {
        const x = vx + (over ? 0 : (vw / count) * i);
        const bw = over ? vw : vw / count;
        const top = vy + (over ? (vh / count) * i : 0);
        const strip = over ? vh / count : vh;
        const own = heard[['bass', 'mid', 'high'][i]]; // each of the three hears a band of its own
        d.clip(x, top, bw, strip, () => {
          d.stars(x, top, bw, strip, 26, 40 + i);
          const r = Math.min(bw, strip) * 0.36 * (1 + 0.3 * own.hit);
          this[views[(views.indexOf(view) + 1 + i) % 3]](
            d,
            state,
            x + bw * 0.55,
            top + strip * 0.55,
            r,
            true
          );
        });
        if (i) d.line(x, top, over ? x + bw : x, over ? top : top + strip, 1, 0.6);
        d.text(['VGR-2', 'NH-4', 'PSP'][i], x + pad * 0.6, top + pad * 0.4, { c: 0 });
        d.text('LIVE', x + bw - pad * 0.6, top + pad * 0.4, {
          c: d.blink(0.9 + i * 0.3) ? 3 : 2,
          k: 0.8,
          align: 'right',
        });
        if (i) d.diamond(x, top, t * 0.35, 2);
        if (own.hit > 0.03)
          d.box(x + t * 0.3, top + t * 0.3, bw - t * 0.6, strip - t * 0.6, i, own.hit, 0.12);
        if (own.level > 0)
          d.ladder(x + pad * 0.6, top + strip - t * 0.75, bw - pad * 1.2, t * 0.35, own.level, i);
      }

      // the feed and the log
      const [fx, fy, fw, fh] = p.lists;
      const end = fy + fh;
      d.line(fx, fy, feed ? fx : w, feed ? end : fy, 1, 0.9);
      const both = feed && fh > h * 0.6; // (room for the log too)
      const split = both ? fy + fh * 0.58 : end;
      const fp = pad * 0.9;
      d.chip('OBJECT FEED', fx + fp, fy + fp, 0);
      const row = t * 1.18;
      const first = fy + fp + t * 2;
      const lines = Math.floor((split - first - t * 0.4) / row);
      const from = Math.floor(state.flow / 2);
      const slide = d.ease(clamp((state.flow % 2) * 2, 0, 1));
      d.clip(fx, first, fw, lines * row, () => {
        for (let i = 0; i <= lines; i++) {
          const n = from + i;
          const ry = first + (i + 1 - slide - 1) * row;
          const hot = d.hash(n, 21) > 0.86;
          const c = hot ? 0 : i > lines - 2 ? 3 : 2;
          // a row for every high hit, lit from end to end
          if (heard.high.hit > 0.03 && i < lines && i === heard.high.n % Math.max(1, lines))
            d.fill(fx + fp * 0.5, ry, fw - fp, row * 0.94, 1, 0.6 * heard.high.hit);
          const code = `${String(n % 1000).padStart(3, '0')}  20${20 + (n % 12)} ${'ABCDEFGHKLMNPQRSTUVWXYZ'[Math.floor(d.hash(n, 22) * 23)]}${'ABCDEFGHKLMNPQRSTUVWXYZ'[Math.floor(d.hash(n, 23) * 23)]}${Math.floor(d.hash(n, 24) * 40)}`;
          d.text(code, fx + fp, ry, { c });
          d.text((d.hash(n, 25) * 20).toFixed(2), fx + fw * 0.72, ry, { c, align: 'right' });
          d.text((d.hash(n, 26) * 25).toFixed(1), fx + fw - fp, ry, { c, align: 'right', a: 0.8 });
        }
      });
      if (!both) return;
      d.line(fx, split, fx + fw, split, 1, 0.9);
      d.diamond(fx, split, t * 0.4, 2);
      d.chip('SOURCE LOG', fx + fp, split + fp, 0);
      const ly = split + fp + t * 2;
      const rows = Math.floor((end - ly - t * 2.4) / row);
      const beat = Math.floor(state.flow);
      for (let i = 0; i < rows; i++) {
        const n = beat - rows + 1 + i;
        const line = `▸ ${this.LOG[Math.floor(d.hash(n, 31) * this.LOG.length)]}`;
        const typed = i === rows - 1 ? line.slice(0, Math.floor((state.flow % 1) * 50)) : line;
        if (i === rows - 1 && heard.mid.hit > 0.03)
          d.fill(fx + fp * 0.5, ly + i * row, fw - fp, row * 0.94, 0, 0.5 * heard.mid.hit);
        d.text(typed, fx + fp, ly + i * row, { c: d.hash(n, 32) > 0.8 ? 1 : 2, a: 0.5 + (0.5 * i) / rows });
      }
      ['bass', 'mid', 'high'].forEach((band, i) =>
        d.meter(fx + fp, end - t * 1.7 + i * t * 0.45, fw - fp * 2, t * 0.2, heard[band].level, i)
      );
    },

    /* ── Code grid: panels that split and slide, each typing, scrolling or marking something ── */
    code(d, state) {
      const { w, h, t } = d;
      const m = t * 0.8;
      const deep = d.small ? 2 : 3;
      const least = t * (d.small ? 5 : 6.5);
      const k = d.ease(clamp(d.since / 0.55, 0, 1));
      const panels = [];
      const split = (x, y, pw, ph, id, level) => {
        const across = pw > ph * (0.9 + 0.7 * d.hash(id, 1));
        const size = across ? pw : ph;
        if (
          level >= deep + Math.round(d.gen.density) ||
          size < least * 2 ||
          (level > 1 && d.hash(id, 2) < 0.18)
        )
          return panels.push([x, y, pw, ph, id]);
        // where it splits: somewhere new at each change, for some of them
        const at = (turn) => 0.22 + 0.56 * d.hash(id * 31 + Math.floor((turn + d.hash(id, 3) * 2) / 2), 4);
        const share = at(d.turn - 1) + (at(d.turn) - at(d.turn - 1)) * k;
        if (across) {
          split(x, y, pw * share, ph, id * 2, level + 1);
          split(x + pw * share, y, pw * (1 - share), ph, id * 2 + 1, level + 1);
        } else {
          split(x, y, pw, ph * share, id * 2, level + 1);
          split(x, y + ph * share, pw, ph * (1 - share), id * 2 + 1, level + 1);
        }
      };
      split(m, m, w - m * 2, h - m * 2, 1, 0);
      for (const [x, y, pw, ph, id] of panels) {
        d.ticks(x, y, pw, ph, t * 0.7, 3, 0.35);
        const kinds = ['type', 'table', 'marked', 'type', 'dense', 'grey'];
        const own = Math.floor((d.turn + d.hash(id, 5) * 3) / 3);
        const kind = kinds[Math.floor(d.hash(id * 7 + own, 6) * kinds.length)];
        const big = d.hash(id * 7 + own, 7);
        const size = kind === 'dense' ? t * 0.62 : t * (big > 0.75 ? 1.45 : big > 0.3 ? 1 : 0.8);
        d.clip(x, y, pw, ph, () =>
          this.panel(d, state, kind, x + t * 0.5, y + t * 0.45, pw - t, ph - t * 0.8, id + own * 64, size)
        );
      }
    },

    /* ── Node windows: rails, chips and a plan with windows sliding over it, leaving ghosts ── */
    nodes(d, state) {
      const { w, h, t } = d;
      const wide = d.small ? 0 : t * 1.9;
      const pad = t * 0.7;
      // rails down the sides
      if (wide) {
        for (const x of [0, w - wide]) {
          d.fill(x, 0, wide, h, 2, 0.32);
          for (let i = 0; i < 5; i++) {
            const y = ((i / 5 + (x ? 0.13 : 0) + state.flow * 0.002) % 1) * h;
            d.fill(x, y, wide, wide, 2, 0.85);
            d.text(String(2 + (i % 3)), x + wide / 2, y + wide * 0.2, {
              c: 3,
              align: 'center',
              font: 'wide',
              k: 1.1,
            });
            d.fill(x, y + wide * 1.05, wide, wide, 2, 0.55);
            d.text('FKLN'[i % 4], x + wide / 2, y + wide * 1.25, { c: 3, align: 'center', font: 'wide' });
            d.text('MODULE', x + wide / 2, y + wide * 2.3, {
              c: 3,
              a: 0.7,
              k: 0.42,
              align: 'center',
              font: 'wide',
            });
            d.text(`0${1 + i}`, x + wide / 2, y + wide * 2.6, {
              c: 3,
              a: 0.7,
              k: 0.6,
              align: 'center',
              font: 'wide',
            });
          }
        }
      }
      const x0 = wide + pad;
      const x1 = w - wide - pad;
      const foot = d.small ? 0 : t * 3.4;
      const tools = d.small ? 0 : d.tall ? t * 3 : t * 8;
      // the header, the strip, the plan and the log, from the top in another order in every layout; the plan's tools left or right
      const [headH, stripH] = [t * 2.7, t * 1.5];
      const stack = (order, side) => {
        const out = {};
        const high = { head: headH, strip: stripH, foot, plan: h - foot - pad * 3.2 - headH - stripH };
        let y = pad;
        for (const name of order) {
          out[name] = [x0, y, x1 - x0, high[name]];
          y += high[name] + pad * 0.6;
        }
        const own = side ? t * 2.6 : 0; // (the rows' names)
        out.plan = [x0 + (side ? own : tools), out.plan[1], x1 - x0 - tools - own, out.plan[3]];
        out.tools = [side ? x1 - tools : x0, 0, 0, 0];
        return out;
      };
      const first = { head: [0, pad, 0, 0], strip: [0, pad * 1.6 + headH, 0, 0], foot: [0, h - foot, 0, 0], tools: [x0, 0, 0, 0] }; // prettier-ignore
      const from0 = d.small ? pad : pad * 2.6 + headH + stripH;
      first.plan = [x0 + tools, from0, x1 - x0 - tools, h - foot - pad - from0];
      const p = this.panes(
        d,
        state,
        d.small
          ? [first]
          : [
              first,
              stack(['foot', 'plan', 'strip', 'head'], 1),
              stack(['strip', 'plan', 'head', 'foot'], 0),
              stack(['head', 'foot', 'strip', 'plan'], 1),
            ]
      );
      let top = p.head[1];
      if (!d.small) {
        const head = headH;
        const cut = x0 + (x1 - x0) * 0.68;
        d.fill(x0, top, cut - x0 - pad * 0.4, head, 2, 0.4);
        d.fill(x0, top, t * 0.6, head, 3, 0.85);
        d.text('NODE FAMILY', x0 + t * 1.3, top + t * 0.35, { c: 3, a: 0.7, k: 0.55, font: 'wide' });
        const title = (d.gen.title || `NETWORK ${'FGHKLM'[d.turn % 6]}`).toUpperCase();
        d.text(title, x0 + t * 1.3, top + t * 1.05, { c: 3, k: 1.15, font: 'wide', space: 0.12 });
        d.poly(
          [
            [cut - t * 2, top + t * 1.15],
            [cut - t * 1.2, top + t * 1.15],
            [cut - t * 1.6, top + t * 1.6],
          ],
          3
        );
        d.fill(cut, top, x1 - cut, head, 0, 0.75);
        d.text('TACTICAL PLAN VIEW', cut + t, top + t * 0.35, { c: 3, a: 0.75, k: 0.55, font: 'wide' });
        d.text(`PLAN VIEW ${90 + (d.turn % 9)}E`, cut + t, top + t * 1.05, {
          c: 3,
          k: 1.15,
          font: 'wide',
          space: 0.12,
        });
        top = p.strip[1];
        // the session strip: chevrons that move along with the beats
        const strip = stripH;
        d.fill(x0, top, x1 - x0, strip, 2, 0.28);
        const names = ['CONTROL SET', 'SESSION', 'CANYON RUN', 'LEAD TIME', 'NODE LOCK'];
        const on = Math.floor(state.flow) % 4;
        for (let i = 0; i < 4; i++) {
          const cw = (x1 - x0) * 0.17;
          const cx = x0 + i * cw;
          d.poly(
            [
              [cx, top],
              [cx + cw - t * 0.5, top],
              [cx + cw, top + strip / 2],
              [cx + cw - t * 0.5, top + strip],
              [cx, top + strip],
            ],
            i === on ? 1 : 0,
            i === on ? 1 : 0.55 - i * 0.08
          );
          d.text(names[(i + d.turn) % 5], cx + t * 0.8, top + strip * 0.28, { c: 3, k: 0.7, font: 'wide' });
        }
        for (let i = 0; i < 6; i++) {
          const n = d.hash(Math.floor(state.flow * 2 + i * 0.7), 9 + i) * 99;
          d.text(n.toFixed(2), x1 - pad - i * t * 3.1, top + strip * 0.28, {
            c: 3,
            k: 0.65,
            a: 0.85,
            align: 'right',
            font: 'wide',
          });
        }
      }
      const g = { x: p.plan[0], y: p.plan[1], w: p.plan[2], h: p.plan[3] };
      const tx = p.tools[0] + (p.tools[0] > x0 ? t * 1.5 : 0);
      // the plan's grid
      const step = Math.max(t * 2.6, g.h / 10);
      for (let i = 0; i * step <= g.h + 1; i++) {
        d.line(g.x, g.y + i * step, g.x + g.w, g.y + i * step, 2, i % 5 ? 0.35 : 0.7);
        if (!d.small) {
          const lit = Math.floor(state.flow) % Math.ceil(g.h / step) === i;
          d.text('+ 001', g.x - t * 0.6, g.y + i * step - t * 0.3, {
            c: 3,
            k: 0.65,
            a: lit ? 1 : 0.55,
            align: 'right',
            font: 'wide',
          });
          d.dot(g.x + step * 0.5, g.y + i * step, t * 0.12, 3);
        }
      }
      for (let i = 0; i * step <= g.w + 1; i++)
        d.line(g.x + i * step, g.y, g.x + i * step, g.y + g.h, 2, i % 5 ? 0.35 : 0.7);
      d.box(g.x, g.y, g.w, g.h, 3, 0.8);
      if (!d.small && !d.tall) {
        d.text('NAV', tx + t * 2.4, g.y + t * 1.5, { c: 3, k: 0.8, align: 'center', font: 'wide' });
        const way = state.hits.mid[0] % 4;
        [
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0],
        ].forEach(([dx, dy], i) => {
          const cx = tx + t * 2.4 + dx * t * 1.1;
          const cy = g.y + t * 4 + dy * t * 1.1;
          const r = t * 0.4;
          d.poly(
            [
              [cx + dx * r, cy + dy * r],
              [cx + dy * r, cy - dx * r],
              [cx - dy * r, cy + dx * r],
            ],
            i === way ? 1 : 3,
            i === way ? 1 : 0.7
          );
        });
        d.text('ZOOM', tx + t * 2.4, g.y + t * 7, { c: 3, k: 0.8, align: 'center', font: 'wide' });
        d.fader(tx + t * 2.4, g.y + t * 8.4, g.h * 0.22, 0.5 + 0.4 * Math.sin(state.uTime * 0.5));
        d.text('NODE LOCK', tx + t * 0.4, g.y + g.h - t * 3, { c: 3, k: 0.7, font: 'wide' });
        d.text(d.turn % 2 ? 'ON' : 'OFF', tx + t * 5, g.y + g.h - t * 3, { c: 1, k: 0.7, font: 'wide' });
      }
      // the windows, the newest in front; each leaves copies of itself where it came from
      d.clip(g.x, g.y, g.w, g.h, () => {
        const count = Math.round((d.small ? 2 : 3) + 3 * d.gen.density);
        for (let i = count - 1; i >= 0; i--) {
          const n = d.turn - i;
          const place = (k) => {
            const big = d.hash(k, 41) > 0.6 ? 0.62 : 0.4;
            const ww = g.w * big * (d.tall ? 1.3 : 1);
            const wh = Math.min(g.h, ww * (d.tall ? 0.62 : 0.5));
            return [g.x + (g.w - ww) * d.hash(k, 42), g.y + (g.h - wh) * d.hash(k, 43), ww, wh];
          };
          const to = place(n);
          const from = [
            to[0] + g.w * (d.hash(n, 44) - 0.5) * 0.5,
            to[1] - g.h * (0.15 + 0.3 * d.hash(n, 45)),
            to[2],
            to[3],
          ];
          const age = i ? 1 : clamp(d.since / 0.9, 0, 1);
          const drift = i * 0.04 + (d.since / 60) * 0.04;
          for (let e = 5; e >= 0; e--) {
            const k = d.ease(clamp(age * 1.4 - e * 0.09, 0, 1));
            const fade = e ? (i ? 0.05 : 0.16 * (1 - e / 6)) : i ? Math.max(0.35, 1 - i * 0.17) : 1;
            if (e && k >= 1 && (i || age >= 1) && e > 3) continue;
            const x = from[0] + (to[0] - from[0]) * k + e * t * 0.5 * d.gen.amount;
            const y = from[1] + (to[1] - from[1]) * k - e * t * 1.1 * d.gen.amount + drift * g.h * 0.2;
            this.nodeWindow(d, state, x, y, to[2], to[3], n, fade, e > 0);
          }
        }
      });
      if (d.small) return;
      const fy = p.foot[1];
      d.text(`IDF SYS LOG  -00:${String(59 - (Math.floor(state.flow) % 60)).padStart(2, '0')}:41`, x0, fy, {
        c: 3,
        k: 0.75,
        font: 'wide',
      });
      d.line(x0, fy + t * 1.05, x1, fy + t * 1.05, 3, 0.6);
      d.fill(x0, fy + t * 0.98, (x1 - x0) * ((state.flow / 16) % 1), t * 0.16, 1);
      const half = (x1 - x0) / 2;
      ['LOGS N-T', `NODE NETWORK ${'FGHKLM'[(d.turn + 1) % 6]}`].forEach((name, i) => {
        const x = x0 + half * i;
        d.wave(x, fy + t * 1.5, half * 0.3, t * 1.3, i ? state.uMid : state.uBass, 1, i);
        d.text('NEXT ▸', x + half * 0.36, fy + t * 1.75, { c: 3, k: 0.65, a: 0.8, font: 'wide' });
        d.text(name, x + half * 0.36 + t * 3.6, fy + t * 1.5, { c: 3, k: 1.1, font: 'wide' });
      });
    },

    /* ── CAD drafting: a drawing of land under a ribbon of tools, a cursor working its way across ── */
    cad(d, state) {
      const { w, h, t } = d;
      const top = d.small ? 0 : t * 4.6;
      const foot = d.small ? 0 : t * 2.6;
      // the land, the ribbon, the command line, and in some layouts the layers beside the land
      const mid = h - top - foot;
      const side = Math.min(w * 0.3, t * 17);
      const p = this.panes(
        d,
        state,
        d.small || d.tall
          ? [
              {
                land: [0, top, w, mid],
                ribbon: [0, 0, w, top],
                line: [0, h - foot, w, foot],
                layers: [w, top, 0, mid],
              },
            ]
          : [
              {
                land: [0, top, w, mid],
                ribbon: [0, 0, w, top],
                line: [0, h - foot, w, foot],
                layers: [w, top, 0, mid],
              },
              { land: [0, top, w - side, mid], ribbon: [0, 0, w, top], line: [0, h - foot, w, foot], layers: [w - side, top, side, mid] }, // prettier-ignore
              { land: [side, foot, w - side, mid], ribbon: [0, h - top, w, top], line: [0, 0, w, foot], layers: [0, foot, side, mid] }, // prettier-ignore
              {
                land: [0, foot, w, mid],
                ribbon: [0, h - top, w, top],
                line: [0, 0, w, foot],
                layers: [w, foot, 0, mid],
              },
            ]
      );
      const v = { x: p.land[0], y: p.land[1], w: p.land[2], h: p.land[3] };
      // the land, by the maps' own shader
      const map = {
        ...d.gen,
        style: 'maps',
        map: 'contour',
        land: 'mountains',
        finish: 'plain',
        play: 'drift',
      };
      const { uTime } = state;
      // (`hops` and what follows: MapMotion.state gives them to maps only, and without them there is no land)
      const still = { hops: 0, stops: 0, punch: 0, sweep: -1, uLift: 0, uScan: 0 };
      const land = { ...state, ...still, uPattern: 0, uTime: uTime * 0.6, small: d.small ? 1 : 0 };
      Generators.paintPicture(d.ctx, v, map, land);
      d.clip(v.x, v.y, v.w, v.h, () => {
        // the grid slides with the land's slow drift
        const step = v.h / (d.small ? 2.4 : 2.8);
        const [ox, oy] = [(state.uTime * 4) % step, (state.uTime * 2.3) % step];
        for (let x = v.x + ox; x < v.x + v.w; x += step) d.line(x, v.y, x, v.y + v.h, 2, 0.75);
        for (let y = v.y + oy; y < v.y + v.h; y += step) d.line(v.x, y, v.x + v.w, y, 2, 0.75);
        // a polyline drawn point by point, one a beat
        const beats = state.flow;
        const run = Math.floor(beats / 16);
        const spot = (n) => [
          v.x + v.w * (0.12 + 0.7 * d.hash(run * 40 + n, 51)),
          v.y + v.h * (0.15 + 0.7 * d.hash(run * 40 + n, 52)),
        ];
        const n = Math.floor(beats % 16);
        const k = d.ease(clamp((beats % 1) * 1.8, 0, 1));
        const points = [];
        for (let i = Math.max(0, n - 6); i <= n; i++) points.push(spot(i));
        const next = spot(n + 1);
        const [cx, cy] = [
          points.at(-1)[0] + (next[0] - points.at(-1)[0]) * k,
          points.at(-1)[1] + (next[1] - points.at(-1)[1]) * k,
        ];
        d.path([...points, [cx, cy]], 1, 0.9, 0.1);
        for (const [x, y] of points) d.box(x - t * 0.25, y - t * 0.25, t * 0.5, t * 0.5, 1);
        // the cursor, its box and what it reads
        const r = t * (d.small ? 2.2 : 3);
        d.line(cx - r, cy, cx + r, cy, 3);
        d.line(cx, cy - r, cx, cy + r, 3);
        d.box(cx - t * 0.25, cy - t * 0.25, t * 0.5, t * 0.5, 3);
        const read = `${(cx * 2.31).toFixed(2)}, ${(cy * 1.87).toFixed(2)}`;
        const say = d.small
          ? read
          : ['Specify next point', 'Snap: endpoint', 'Offset distance', 'Trim to edge'][n % 4] + `   ${read}`;
        const tw = d.measure(say, 0.9) + t;
        const tx = Math.min(cx + t * 0.8, v.x + v.w - tw);
        d.fill(tx, cy + t * 0.8, tw, t * 1.4, 3);
        d.text(say, tx + t * 0.5, cy + t * 0.98, { back: true, k: 0.9 });
        // a window selection, now and then on the mids
        const [pick, since] = state.hits.mid;
        if (since < 0.9) {
          const [x, y] = [
            v.x + v.w * (0.1 + 0.5 * d.hash(pick, 53)),
            v.y + v.h * (0.1 + 0.5 * d.hash(pick, 54)),
          ];
          const g = d.ease(clamp(since * 4, 0, 1));
          const [sw, sh] = [v.w * 0.25 * g, v.h * 0.3 * g];
          d.fill(x, y, sw, sh, 2, 0.2 * (1 - since / 0.9) + 0.05);
          d.box(x, y, sw, sh, 2, 1 - since);
        }
        if (!d.small) this.compass(d, v.x + v.w - t * 4.6, v.y + t * 4.4, t * 2.6, state.uTime * 0.25);
      });
      if (d.small) return;
      // the layers: one is being worked on, and one lights up with every high hit
      this.within(d, p.layers, (lw, lh) => {
        d.fill(0, 0, lw, lh, 2, 0.16);
        d.line(p.layers[0] > 0 ? 0 : lw, 0, p.layers[0] > 0 ? 0 : lw, lh, 3, 0.7);
        d.text('LAYERS', t * 0.8, t * 0.7, { c: 3, k: 0.95 });
        const names = ['CONTOUR-MAJOR', 'CONTOUR-MINOR', 'SHORE', 'BOUNDARY', 'SPOT HEIGHTS', 'GRID', 'ROAD-CL', 'DRAIN', 'TREES', 'NOTES', 'SECTION A', 'SECTION B', 'HATCH', 'VIEWPORT']; // prettier-ignore
        const row = t * 1.5;
        const rows = Math.floor((lh - t * 7) / row);
        const [n, since] = state.silent ? [0, 9] : state.hits.high;
        for (let i = 0; i < rows; i++) {
          const y = t * 2.4 + i * row;
          if (i === d.turn % rows) d.fill(t * 0.4, y - t * 0.2, lw - t * 0.8, row * 0.94, 2, 0.6);
          if (i === n % rows)
            d.fill(t * 0.4, y - t * 0.2, lw - t * 0.8, row * 0.94, 1, 0.7 * Math.exp(-since / 0.2));
          d.fill(t * 0.9, y + t * 0.1, t * 0.7, t * 0.7, i % 4, d.hash(i, 57) > 0.2 ? 1 : 0.25);
          d.text(names[i % names.length], t * 2.1, y, { c: 3, k: 0.8 });
          d.text((d.hash(i, 58) * 0.7).toFixed(2), lw - t * 0.9, y, {
            c: 3,
            k: 0.75,
            a: 0.7,
            align: 'right',
          });
        }
        [state.uBass, state.uMid, state.uHigh].forEach((level, i) => d.meter(t * 0.8, lh - t * (2.6 - i * 0.7), lw - t * 1.6, t * 0.35, level, i)); // prettier-ignore
      });
      // the ribbon
      d.ctx.save();
      d.ctx.translate(0, p.ribbon[1]);
      d.fill(0, 0, w, top, 2, 0.45);
      d.fill(0, 0, w, t * 1.35, 2, 0.35);
      const tabs = ['HOME', 'INSERT', 'ANNOTATE', 'ANALYZE', 'VIEW', 'MANAGE', 'OUTPUT', 'SURVEY', 'HELP'];
      let x = t;
      tabs.forEach((tab, i) => {
        const tw = d.measure(tab, 0.75);
        if (x + tw > w - t) return;
        if (i === d.turn % tabs.length) d.fill(x - t * 0.4, t * 0.15, tw + t * 0.8, t * 1.2, 2, 0.8);
        d.text(tab, x, t * 0.32, { c: 3, k: 0.75, a: 0.9 });
        x += tw + t * 1.3;
      });
      const groups = [
        ['Draw', 9],
        ['Modify', 9],
        ['Layers', 8],
        ['Annotation', 6],
        ['Block', 6],
        ['Properties', 6],
        ['Utilities', 6],
      ];
      x = t * 0.6;
      let tool = 0;
      const using = state.hits.high[0] % 40;
      for (const [name, count] of groups) {
        const cols = Math.ceil(count / 2);
        const gw = cols * t * 1.55 + t * 0.6;
        if (x + gw > w) break;
        for (let i = 0; i < count; i++) {
          const [ix, iy] = [x + (i % cols) * t * 1.55, t * 1.55 + Math.floor(i / cols) * t * 1.05];
          if (tool === using) d.fill(ix - t * 0.1, iy - t * 0.05, t * 1.4, t, 1, 0.9);
          d.icon(tool++, ix + t * 0.15, iy + t * 0.05, t * 0.8, 3);
        }
        d.text(name, x + gw / 2 - t * 0.3, t * 3.7, { c: 3, k: 0.65, a: 0.7, align: 'center' });
        d.line(x + gw - t * 0.3, t * 1.6, x + gw - t * 0.3, top - t * 0.3, 3, 0.3);
        x += gw;
      }
      const edge = p.ribbon[1] > 0 ? 0 : top;
      d.line(0, edge, w, edge, 3, 0.7);
      d.ctx.restore();
      // the command line
      d.ctx.save();
      d.ctx.translate(0, p.line[1] - (h - foot));
      d.fill(0, h - foot, w, foot, 2, 0.3);
      d.line(0, h - foot, w, h - foot, 3, 0.7);
      const commands = [
        'PLINE',
        'OFFSET 2.50',
        'TRIM',
        'HATCH ANSI31',
        'EXTEND',
        'ZOOM E',
        'LAYER CONTOUR-MAJOR',
        'ARRAY 4 6',
      ];
      const c = Math.floor(state.flow / 4);
      d.text(`Command: ${commands[(c + 7) % 8]}`, t, h - foot + t * 0.2, {
        c: 3,
        k: 0.85,
        a: 0.55,
        font: 'mono',
      });
      const typed = `Command: ${commands[c % 8]}`.slice(0, 9 + Math.floor((state.flow % 4) * 10));
      d.text(typed + (d.blink(0.8) ? '█' : ''), t, h - foot + t * 1.3, { c: 3, k: 0.85, font: 'mono' });
      d.text('MODEL   GRID   SNAP   ORTHO   POLAR   1:500', w - t, h - foot + t * 1.3, {
        c: 3,
        k: 0.75,
        a: 0.8,
        align: 'right',
      });
      d.ctx.restore();
    },

    /* ── Control desk: a step sequencer, faders, knobs and meters, all on the sound ── */
    console(d, state) {
      const { w, h, t } = d;
      const pad = t * 0.9;
      const bands = [state.uBass, state.uMid, state.uHigh];
      const cols = d.tall || d.small ? 8 : 16;
      const rows = d.small ? 4 : 8;
      const top = d.small ? pad : pad + t * 2.2;
      const gh = d.small ? h - pad * 2 - t * 1.6 : d.tall ? h * 0.42 : h * 0.5;
      const pos = Math.floor(state.flow * 2) % cols;
      const part = (state.flow * 2) % 1;
      if (!d.small) {
        d.text((d.gen.title || 'STEP DESK').toUpperCase(), pad, pad * 0.8, {
          c: 3,
          k: 1.3,
          font: 'wide',
          space: 0.1,
        });
        d.text(
          `PATTERN ${String((d.turn % 16) + 1).padStart(2, '0')}   BAR ${Math.floor(state.flow / 4) % 100}.${(Math.floor(state.flow) % 4) + 1}`,
          w - pad,
          pad,
          { c: 3, a: 0.8, align: 'right', font: 'wide' }
        );
      }
      // the steps, the faders, the knobs and the scope with its meters
      const y0 = top + gh + pad;
      const rest = h - y0 - pad;
      const inner = w - pad * 2;
      const block = d.tall ? inner : inner * 0.42;
      const old = { steps: [pad, top, inner, gh], faders: [pad, y0, block, d.tall ? rest * 0.45 : rest] };
      const under = old.faders[1] + old.faders[3] + pad * 0.5;
      old.knobs = d.tall ? [pad, under, inner, rest * 0.25] : [pad * 2 + block, y0, inner * 0.25, rest];
      const mx0 = d.tall ? pad : old.knobs[0] + old.knobs[2] + pad;
      const my0 = d.tall ? under + rest * 0.25 + pad * 0.5 : y0;
      old.scope = [mx0, my0, w - pad - mx0, h - pad - my0];
      const all = h - top - pad;
      const [side, gap] = [inner * 0.34, pad * 1.4];
      const wide = inner - side - gap;
      const p = this.panes(
        d,
        state,
        d.small || d.tall
          ? [old]
          : [
              old,
              // the steps at the bottom
              { steps: [pad, h - pad - gh, inner, gh], faders: [w - pad - block, top, block, rest], knobs: [pad + inner * 0.31, top, inner * 0.24, rest], scope: [pad, top, inner * 0.29, rest] }, // prettier-ignore
              // a column on the left, the steps beside it
              { steps: [pad + side + gap, top, wide, all * 0.56], faders: [pad + side + gap, top + all * 0.56 + gap, wide, all * 0.44 - gap], knobs: [pad, top + all * 0.5, side, all * 0.5], scope: [pad, top, side, all * 0.46] }, // prettier-ignore
              // the faders as high as it goes, the steps small
              { steps: [pad, top, wide * 0.8, all * 0.46], faders: [pad + wide * 0.8 + gap, top, inner - wide * 0.8 - gap, all], knobs: [pad, top + all * 0.46 + gap, wide * 0.36, all * 0.54 - gap], scope: [pad + wide * 0.4, top + all * 0.46 + gap, wide * 0.4, all * 0.54 - gap] }, // prettier-ignore
            ]
      );
      if (p.moving)
        for (const name of ['steps', 'faders', 'knobs', 'scope']) d.box(...p[name], 3, p.moving, 0.12);
      const [labelX, stepsY, stepsW, stepsH] = p.steps;
      const gw = stepsW - (d.small ? 0 : t * 4.2);
      const gx = labelX + stepsW - gw;
      const [sx, sy] = [gw / cols, stepsH / rows];
      const names = ['KICK', 'SNARE', 'CLAP', 'HAT', 'OPEN', 'TOM', 'BLIP', 'NOISE'];
      for (let r = 0; r < rows; r++) {
        const band = r < rows * 0.3 ? 0 : r < rows * 0.7 ? 1 : 2;
        if (!d.small)
          d.text(names[r], labelX, stepsY + r * sy + sy * 0.5 - t * 0.4, {
            c: 3,
            k: 0.7,
            a: 0.55 + 0.45 * bands[band],
            font: 'wide',
          });
        for (let c = 0; c < cols; c++) {
          const on =
            d.hash(r * 64 + c + Math.floor((d.turn + r * 0.13) / 1) * 999, 61) <
            0.16 + 0.22 * d.gen.density + (c % 4 === 0 && r === 0 ? 0.8 : 0);
          const [x, y] = [gx + c * sx, stepsY + r * sy];
          const g = Math.min(sx, sy) * 0.1;
          const now = c === pos;
          if (on) {
            const hit = now ? 1 - part : 0;
            d.fill(
              x + g,
              y + g,
              sx - g * 2,
              sy - g * 2,
              now ? 3 : band === 0 ? 1 : band === 1 ? 2 : 0,
              now ? 0.6 + 0.4 * hit : 0.6 + 0.3 * bands[band]
            );
          } else d.fill(x + g, y + g, sx - g * 2, sy - g * 2, 2, now ? 0.35 : c % 4 ? 0.1 : 0.17);
        }
      }
      d.line(
        gx + (pos + part) * sx,
        stepsY - t * 0.3,
        gx + (pos + part) * sx,
        stepsY + stepsH + t * 0.3,
        3,
        0.9
      );
      if (d.small) {
        bands.forEach((v, i) => d.meter(pad, y0 + i * t * 0.55 - t * 0.3, w - pad * 2, t * 0.3, v, i));
        return;
      }
      const [fx, fy, fw, fh] = p.faders;
      // faders
      const count = 8;
      for (let i = 0; i < count; i++) {
        const x = fx + (fw / count) * (i + 0.5);
        const k = d.ease(clamp(d.since / 0.6, 0, 1));
        const at = d.hash(d.turn * 9 + i, 62) * k + d.hash((d.turn - 1) * 9 + i, 62) * (1 - k);
        d.fader(
          x,
          fy + t * 0.4,
          fh - t * 1.6,
          clamp(at * 0.7 + 0.3 * bands[i % 3] * d.gen.amount, 0, 1),
          bands[i % 3]
        );
        d.text(String(i + 1), x, fy + fh - t * 0.8, { c: 3, k: 0.65, a: 0.7, align: 'center', font: 'wide' });
      }
      // knobs
      const [kx, ky, kw, kh] = p.knobs;
      const [kc, kr] = d.tall ? [6, 1] : [3, 2];
      for (let i = 0; i < 6; i++) {
        const r = Math.min(kw / kc, kh / kr) * 0.32;
        const cx = kx + (kw / kc) * ((i % kc) + 0.5);
        const cy = ky + (kh / kr) * (Math.floor(i / kc) + 0.45);
        d.knob(
          cx,
          cy,
          r,
          0.5 + 0.45 * Math.sin(state.uTime * (0.2 + 0.5 * d.hash(i, 63)) + i) * (0.5 + 0.5 * bands[i % 3]),
          i % 3
        );
        d.text(['CUT', 'RES', 'ENV', 'LFO', 'DLY', 'REV'][i], cx, cy + r * 1.15, {
          c: 3,
          k: 0.6,
          a: 0.7,
          align: 'center',
          font: 'wide',
        });
      }
      // the scope and the meters
      const [mx, my, mw, mh] = p.scope;
      d.box(mx, my, mw, mh * 0.56, 2, 0.6);
      d.wave(mx, my + mh * 0.05, mw, mh * 0.46, 0.25 + 0.75 * state.uBass, 3, 5);
      bands
        .concat(bands)
        .forEach((v, i) =>
          d.ladder(
            mx,
            my + mh * 0.64 + (i * mh * 0.36) / 6,
            mw,
            mh * 0.045,
            clamp(v * (i > 2 ? 0.86 : 1), 0, 1),
            i % 3
          )
        );
    },

    /* ── Target finder: a viewfinder with a horizon, a compass, and boxes that lock on to what moves ── */
    hud(d, state) {
      const { w, h, t } = d;
      const [cx, cy] = [w / 2, h / 2];
      const tm = state.uTime;
      const short = Math.min(w, h);
      // the horizon and its ladder, rolling
      const roll = 0.16 * Math.sin(tm * 0.31) + 0.05 * Math.sin(tm * 0.9);
      const pitch = short * 0.12 * Math.sin(tm * 0.23);
      d.turned(cx, cy, roll, () => {
        const gap = short * 0.13;
        for (let i = -4; i <= 4; i++) {
          const y = i * gap + (pitch % gap);
          const half = short * (i ? 0.13 : 0.75);
          for (const s of [-1, 1]) {
            d.line(s * short * 0.09, y, s * (short * 0.09 + half), y, 2, i ? 0.6 : 0.8);
            if (i)
              d.line(
                s * (short * 0.09 + half),
                y,
                s * (short * 0.09 + half),
                y - Math.sign(i) * t * 0.5,
                2,
                0.6
              );
            if (i && !d.small)
              d.text(String(Math.abs(i) * 10), s * (short * 0.09 + half + t * 0.9), y - t * 0.4, {
                c: 2,
                k: 0.7,
                a: 0.8,
                align: 'center',
              });
          }
        }
      });
      // the reticle opens on the bass
      const r = short * (0.075 + 0.05 * state.uBass * d.gen.amount + 0.02 * state.uPulse);
      d.ring(cx, cy, r, 3, 0.9);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        d.line(
          cx + Math.cos(a) * r * 1.2,
          cy + Math.sin(a) * r * 1.2,
          cx + Math.cos(a) * r * 2,
          cy + Math.sin(a) * r * 2,
          3
        );
      }
      d.dot(cx, cy, t * 0.12, 3);
      // targets: one gets locked with every change
      const count = Math.round((d.small ? 3 : 5) + 6 * d.gen.density);
      const locked = d.turn % count;
      for (let i = 0; i < count; i++) {
        const f = (m) => d.hash(i, 70 + m);
        const x = w * (0.5 + 0.4 * Math.sin(tm * (0.1 + 0.25 * f(1)) + 6.28 * f(2)));
        const y = h * (0.5 + 0.34 * Math.sin(tm * (0.12 + 0.22 * f(3)) + 6.28 * f(4)));
        const lock = i === locked;
        const k = lock ? d.ease(clamp(d.since / 0.5, 0, 1)) : 1;
        const s = short * (0.03 + 0.035 * f(5)) * (lock ? 3 - 1.6 * k : 1);
        const c = lock ? 0 : 1;
        d.turned(x, y, lock ? (1 - k) * 1.5 : 0, () =>
          d.ticks(-s, -s, s * 2, s * 2, s * 0.6, c, lock ? 1 : 0.75, 0.13)
        );
        d.poly(
          [
            [x, y - t * 0.3],
            [x + t * 0.3, y],
            [x, y + t * 0.3],
            [x - t * 0.3, y],
          ],
          c,
          lock ? 1 : 0.7
        );
        if (lock) d.line(cx, cy, x, y, 0, 0.45 + 0.4 * state.uPulse);
        if (d.small && !lock) continue;
        const name = `T-${String(Math.floor(f(6) * 900) + 100)}`;
        d.text(name, x + s + t * 0.4, y - s, { c, k: 0.9 });
        if (d.small) continue;
        d.text(`${(x * 0.31).toFixed(1)} / ${(y * 0.27).toFixed(1)}`, x + s + t * 0.4, y - s + t, {
          c,
          k: 0.75,
          a: 0.75,
        });
        if (lock)
          d.text(
            k < 1 ? 'ACQUIRING' : `LOCK ${(d.since * 10).toFixed(0)}`,
            x + s + t * 0.4,
            y - s + t * 1.85,
            { c: d.blink(0.25) || k >= 1 ? 0 : 3, k: 0.85 }
          );
      }
      // the compass along the top
      const heading = (((tm * 5 + d.hash(3) * 360) % 360) + 360) % 360;
      const cw = w * (d.tall ? 0.8 : 0.5);
      d.clip(cx - cw / 2, 0, cw, t * 3.4, () => {
        for (let a = -60; a <= 60; a += 5) {
          const deg = Math.round(heading / 5) * 5 + a;
          const x = cx + ((deg - heading) / 100) * cw;
          const big = ((deg % 30) + 30) % 30 === 0;
          d.line(x, t * 1.6, x, t * (big ? 2.4 : 2), 2, 0.8);
          const at = ((deg % 360) + 360) % 360;
          if (big)
            d.text({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[at] || String(at), x, t * 0.6, {
              c: 3,
              k: 0.85,
              align: 'center',
            });
        }
      });
      d.poly(
        [
          [cx, t * 2.5],
          [cx - t * 0.4, t * 3.2],
          [cx + t * 0.4, t * 3.2],
        ],
        3
      );
      d.ticks(t, t, w - t * 2, h - t * 2, short * 0.08, 3, 0.7);
      if (d.small) return;
      // tapes at the sides, and the corners' readouts
      for (const [side, value, label] of [
        [-1, 340 + 60 * Math.sin(tm * 0.4) + 80 * state.uBass, 'SPD'],
        [1, 12400 + 900 * Math.sin(tm * 0.17), 'ALT'],
      ]) {
        const x = cx + side * w * (d.tall ? 0.42 : 0.33);
        const unit = side < 0 ? 10 : 100;
        d.clip(x - t * 4, h * 0.27, t * 8, h * 0.46, () => {
          for (let i = -8; i <= 8; i++) {
            const n = Math.round(value / unit) + i;
            const y = cy - (n - value / unit) * t * 1.5;
            d.line(x, y, x + side * t * (n % 5 ? 0.5 : 1), y, 2, 0.8);
            if (n % 5 === 0)
              d.text(String(n * unit), x + side * t * 1.4, y - t * 0.4, {
                c: 2,
                k: 0.8,
                align: side < 0 ? 'right' : 'left',
              });
          }
        });
        d.fill(side < 0 ? x - t * 4.4 : x + t * 1.2, cy - t * 0.7, t * 3.2, t * 1.4, 3);
        d.text(String(Math.round(value)), side < 0 ? x - t * 1.5 : x + t * 4.1, cy - t * 0.45, {
          back: true,
          align: 'right',
        });
        d.text(label, x + side * t * 1.4, h * 0.27 - t * 1.3, {
          c: 3,
          k: 0.8,
          align: side < 0 ? 'right' : 'left',
        });
      }
      if (d.blink(1)) d.dot(t * 2.3, t * 2.4, t * 0.3, 0);
      d.text((d.gen.title || 'REC').toUpperCase(), t * 3, t * 1.9, { c: 3 });
      d.text(
        `${String(Math.floor(tm / 60) % 60).padStart(2, '0')}:${String(Math.floor(tm) % 60).padStart(2, '0')}:${String(Math.floor((tm % 1) * 25)).padStart(2, '0')}`,
        w - t * 2,
        t * 1.9,
        { c: 3, align: 'right', font: 'mono' }
      );
      ['BASS', 'MID', 'HIGH'].forEach((name, i) => {
        d.text(name, t * 2, h - t * (4.8 - i * 1.1), { c: 2, k: 0.75 });
        d.meter(
          t * 4.6,
          h - t * (4.55 - i * 1.1),
          w * 0.12,
          t * 0.4,
          [state.uBass, state.uMid, state.uHigh][i],
          i
        );
      });
      d.text(
        `TGT ${locked + 1}/${count}   RNG ${(2 + 9 * d.hash(d.turn, 77)).toFixed(2)} KM`,
        w - t * 2,
        h - t * 2.6,
        { c: 3, align: 'right' }
      );
    },

    /* ── Pop-up windows: an old desktop that fills with messages, one more on every beat ── */
    popups(d, state) {
      const { w, h, t } = d;
      const step = Math.max(3, Math.round(t * 0.5));
      // the desktop's pattern: dots; its icons down the side
      d.ctx.fillStyle = d.c(2, 0.4);
      for (let y = 0; y < h; y += step)
        for (let x = (y / step) % 2 ? step : 0; x < w; x += step * 2)
          d.ctx.fillRect(x, y, step * 0.4, step * 0.4);
      const bar = d.small ? t * 1.3 : t * 1.7;
      if (!d.small)
        for (let i = 0; i < Math.floor((h - bar * 2) / (t * 4.4)); i++) {
          const [x, y] = [w - t * 3.6, bar + t + i * t * 4.4];
          d.fill(x, y, t * 2.2, t * 2.2, -1);
          d.box(x, y, t * 2.2, t * 2.2, 3);
          d.icon(i * 3 + 1, x + t * 0.45, y + t * 0.45, t * 1.3, 3);
          d.fill(x - t * 0.5, y + t * 2.4, t * 3.2, t, -1);
          d.text(['DISK W', 'LOOPS', 'NOISE', 'TRASH', 'LIGHT', 'WALL'][i % 6], x + t * 1.1, y + t * 2.45, {
            c: 3,
            k: 0.7,
            align: 'center',
            font: 'mono',
          });
        }
      // a pile that grows for `every` beats, then clears
      const beats = state.flow / Math.max(1, d.gen.every);
      const inside = (beats % 1) * d.gen.every;
      const most = Math.round(5 + 14 * d.gen.density);
      const pace = Math.max(0.25, d.gen.every / most);
      const count = Math.min(most, Math.floor(inside / pace) + 1);
      const chain = d.hash(d.turn, 81) > 0.45; // one after the other down a diagonal, or anywhere
      for (let i = 0; i < count; i++) {
        const id = d.turn * 64 + i;
        const age = (inside - i * pace) / 1;
        const kind =
          chain && i
            ? Math.floor(d.hash(d.turn, 82) * this.WINDOWS.length)
            : Math.floor(d.hash(id, 82) * this.WINDOWS.length);
        const ww = clamp(w * (chain ? 0.42 : 0.3 + 0.22 * d.hash(id, 83)), t * 12, w * 0.8);
        const wh = Math.max(t * (d.small ? 5 : 6.4), h * 0.24);
        let x = (w - ww) * d.hash(id, 84);
        let y = bar + (h - bar * 2 - wh) * d.hash(id, 85);
        if (chain) {
          const room = Math.max(1, Math.floor((h - bar * 2 - wh) / (t * 1.5)));
          x = (w * 0.04 + i * t * 1.7 + Math.floor(i / room) * t * 4) % Math.max(1, w - ww);
          y = bar + t * 0.4 + (i % room) * t * 1.5;
        }
        this.popup(d, state, x, y, ww, wh, this.WINDOWS[kind], i === count - 1, age, id);
      }
      // the menu bar and the task bar
      d.fill(0, 0, w, bar, 3);
      const menu = d.small ? ['FILE', 'EDIT'] : ['▚', 'FILE', 'EDIT', 'VIEW', 'SIGNAL', 'SPECIAL', 'HELP'];
      let x = t;
      for (const name of menu) {
        d.text(name, x, bar / 2 - t * 0.42, { back: true, k: 0.85, font: 'mono' });
        x += d.measure(name, 0.85, 'mono') + t * 1.4;
      }
      d.text(`${count} OPEN`, w - t, bar / 2 - t * 0.42, {
        back: true,
        k: 0.85,
        align: 'right',
        font: 'mono',
      });
      // the pointer goes from button to button
      const n = Math.floor(state.flow);
      const k = d.ease(clamp((state.flow % 1) * 1.6, 0, 1));
      const at = (m, axis) => (axis ? h : w) * (0.15 + 0.7 * d.hash(m, 87 + axis));
      d.pointer(at(n, 0) + (at(n + 1, 0) - at(n, 0)) * k, at(n, 1) + (at(n + 1, 1) - at(n, 1)) * k, t * 1.5);
    },
  },

  /* ── parts of the desks ── */

  /* What Mission control hears: per band the hit's number `n`, the seconds `since`, `hit` (1 at it, soon gone) and `level`
     (a BPM alone has no levels: its hits stand in). All 0 with nothing to hear. */
  heard(d, state) {
    const out = {};
    for (const [band, uniform] of [
      ['bass', 'uBass'],
      ['mid', 'uMid'],
      ['high', 'uHigh'],
    ]) {
      const [n, since] = state.silent ? [0, 99] : state.hits[band];
      const hit = Math.exp(-since / 0.17) * (0.35 + 0.65 * d.gen.amount);
      out[band] = { n, since, hit, level: state.silent ? 0 : Math.max(state[uniform], 0.75 * hit) };
    }
    return out;
  },

  /* …and what that sets off over its view: a corona of levels, a ring going out from every bass hit, a lock that jumps with
     the mids */
  signals(d, { bass, mid, high }, w, h, r, x = w * 0.5) {
    const { t, ctx } = d;
    const y = h * 0.52;
    if (bass.level + mid.level + high.level > 0) {
      const spokes = d.small ? 48 : 96;
      const inner = r * 1.24;
      for (const [k, { n, level }] of [bass, mid, high].entries()) {
        ctx.beginPath();
        for (let i = k; i < spokes; i += 3) {
          const a = (i / spokes) * 2 * Math.PI - Math.PI / 2;
          const long = r * 0.5 * level * (0.25 + 0.75 * d.hash(i + n * 97, 41 + k));
          ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
          ctx.lineTo(x + Math.cos(a) * (inner + long), y + Math.sin(a) * (inner + long));
        }
        d.stroke(k, 0.9, 0.22);
      }
    }
    for (const late of [0, 0.09]) {
      const p = (bass.since - late) / 0.75;
      if (p > 0 && p < 1)
        d.ring(x, y, r * (1 + 2.4 * d.ease(p)), 0, (1 - p) * (late ? 0.5 : 1), 0.2 * (1 - p) + 0.05);
    }
    if (d.small || mid.since > 1.4) return;
    const at = (m) => 0.5 + (d.hash(mid.n, m) - 0.5) * 0.72;
    const from = (m) => 0.5 + (d.hash(mid.n - 1, m) - 0.5) * 0.72;
    const p = d.ease(clamp(mid.since / 0.14, 0, 1));
    const [lx, ly] = [w * (from(43) + (at(43) - from(43)) * p), h * (from(44) + (at(44) - from(44)) * p)];
    const size = t * (1.5 + 2.2 * (1 - p) + 1.6 * d.hash(mid.n, 45));
    const alpha = clamp((1.4 - mid.since) / 0.4, 0, 1);
    d.line(0, ly, lx - size, ly, 1, 0.45 * alpha);
    d.line(lx + size, ly, w, ly, 1, 0.45 * alpha);
    d.line(lx, 0, lx, ly - size, 1, 0.45 * alpha);
    d.line(lx, ly + size, lx, h, 1, 0.45 * alpha);
    d.box(lx - size, ly - size, size * 2, size * 2, 3, alpha, 0.14);
    d.fade(alpha, () => {
      d.chip(`LOCK ${String(mid.n % 1000).padStart(3, '0')}`, lx + size + t * 0.4, ly - size, 0);
      d.text(
        `${(at(43) * 360).toFixed(1)}  ${(at(44) * 180 - 90).toFixed(1)}`,
        lx + size + t * 0.4,
        ly - size + t * 1.7,
        {
          c: 3,
          k: 0.85,
        }
      );
    });
  },

  globe(d, state, x, y, r, small) {
    const turn = state.uTime * 0.18;
    const tilt = 0.41;
    const at = (lat, lon, k = 1) => {
      const [cx, cy, cz] = [
        Math.cos(lat) * Math.sin(lon + turn),
        Math.sin(lat),
        Math.cos(lat) * Math.cos(lon + turn),
      ];
      const yy = cy * Math.cos(tilt) - cz * Math.sin(tilt);
      return [x + cx * r * k, y - yy * r * k, cy * Math.sin(tilt) + cz * Math.cos(tilt)];
    };
    d.ring(x, y, r, 2, 0.5);
    const lines = small ? 5 : 11;
    for (let i = 1; i < lines; i++) {
      const run = (point) => {
        let path = [];
        for (let j = 0; j <= 40; j++) {
          const p = point(j / 40);
          if (p[2] > 0) path.push(p);
          else if (path.length) d.path(path, 1, 0.35), (path = []);
        }
        if (path.length > 1) d.path(path, 1, 0.35);
      };
      run((k) => at((i / lines - 0.5) * Math.PI, k * 2 * Math.PI));
      run((k) => at((k - 0.5) * Math.PI, (i / lines) * 2 * Math.PI));
    }
    // land: where a few waves over the sphere add up
    const count = small ? 200 : Math.round(700 + 900 * d.gen.density);
    const own = d.hash(5) * 9;
    const { bass, mid, high } = this.heard(d, state);
    const size = Math.max(1, d.t * (small ? 0.09 : 0.12));
    const rise = new Path2D(); // the land stands up in columns with the sound
    const ctx = d.ctx;
    for (const lit of [0, 1]) {
      ctx.fillStyle = d.c(lit ? 3 : 2, 0.9);
      for (let i = 0; i < count; i++) {
        if ((i % 7 === 0) !== !!lit) continue;
        const lat = Math.asin(1 - (2 * (i + 0.5)) / count);
        const lon = i * 2.39996;
        const land =
          Math.sin(lon * 2 + own) * Math.cos(lat * 3 + own) + 0.6 * Math.sin(lon * 3 - lat * 5 + own * 2);
        const sat = lit; // (a shell of satellites round it)
        if (!sat && land < 0.15) continue;
        const p = at(
          lat,
          lon + (sat ? state.uTime * 0.12 : 0),
          sat ? 1.1 + 0.05 * state.uHigh + 0.3 * high.hit * d.hash(i, 46) : 1
        );
        if (p[2] < 0 && !sat) continue;
        if (p[2] < -0.3) continue;
        const up =
          sat || small ? 0 : (i % 2 ? bass : mid).level * d.hash(i + (i % 2 ? bass : mid).n * 53, 47) ** 2;
        if (up > 0.04) {
          const [tx, ty] = at(lat, lon, 1 + 0.42 * up);
          rise.moveTo(p[0], p[1]);
          rise.lineTo(tx, ty);
        }
        ctx.fillRect(p[0] - size / 2, p[1] - size / 2, size, size);
      }
    }
    if (small) return;
    ctx.strokeStyle = d.c(0, 0.9);
    ctx.lineWidth = Math.max(1, d.t * 0.1);
    ctx.stroke(rise);
    for (let i = 0; i < 3; i++)
      d.orbit(
        x,
        y,
        r * (1.35 + 0.35 * i),
        0.25 + 0.12 * i,
        0.5 * i - 0.4,
        state.uTime * (0.4 - 0.1 * i) + i * 2,
        i ? 1 : 0,
        `${this.SKY[(i + 3) % 10]}-${i + 1}`
      );
  },

  sky(d, state, x, y, r, small) {
    const { bass, mid, high } = this.heard(d, state);
    const pulse = 1 + 0.3 * state.uBass + 0.9 * bass.hit;
    d.dot(x, y, r * 0.09 * pulse, 3);
    d.ring(x, y, r * 0.13 * pulse, 1, 0.6);
    const count = small ? 3 : 5 + Math.round(4 * d.gen.density);
    for (let i = 0; i < count; i++) {
      const f = (m) => d.hash(i, 90 + m);
      const own = [bass, mid, high][i % 3];
      const size = r * (0.3 + (small ? 0.3 : 0.24) * i) * (1 + 0.12 * own.hit);
      if (own.hit > 0.03) d.ring(x, y, size * 0.06 + r * 0.02 * i, i % 3, own.hit * 0.6, 0.1);
      const code = `2031 ${'QMRXV'[i % 5]}${'KTHBD'[(i * 2) % 5]}${Math.floor(f(1) * 9)}`;
      d.orbit(
        x,
        y,
        size,
        0.3 + 0.25 * f(2),
        -0.25 + 0.3 * f(3),
        state.uTime * (0.9 / (1 + i)) + 6.3 * f(4),
        i % 3 === 0 ? 2 : i % 3 === 1 ? 0 : 1,
        small ? '' : code
      );
    }
    if (small) return;
    // long tracks cutting through
    for (let i = 0; i < 5; i++) {
      const a = d.hash(i, 96) * Math.PI + state.uTime * 0.01;
      const off = (d.hash(i, 97) - 0.5) * r * 2;
      const [dx, dy] = [Math.cos(a), Math.sin(a)];
      d.line(
        x - dy * off - dx * r * 5,
        y + dx * off - dy * r * 5,
        x - dy * off + dx * r * 5,
        y + dx * off + dy * r * 5,
        i % 2,
        0.45 + (i === mid.n % 5 ? 0.55 * mid.hit : 0),
        0.06 + (i === mid.n % 5 ? 0.3 * mid.hit : 0)
      );
    }
  },

  craft(d, state, x, y, r, small) {
    if (!small) d.orbit(x, y, r * 1.7, 0.16, -0.05, state.uTime * 0.5, 0, '');
    const { points, lines } = this.model();
    const [a, b] = [state.uTime * 0.35, 0.35 + 0.25 * Math.sin(state.uTime * 0.21)];
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    const { bass, mid, high } = this.heard(d, state);
    const seen = points.map(([ox, oy, oz], i) => {
      // it comes apart on the bass and springs back; the mids wring it
      const out =
        1 + bass.hit * (0.12 + 0.4 * d.hash(i, 48)) + 0.06 * high.hit * (d.hash(i + high.n * 31, 49) - 0.5);
      const wring = mid.hit * 0.5 * oy * (mid.n % 2 ? 1 : -1);
      const [cw, sw] = [Math.cos(wring), Math.sin(wring)];
      const [px, py, pz] = [(ox * cw - oz * sw) * out, oy * out, (ox * sw + oz * cw) * out];
      const X = px * ca + pz * sa;
      const Z = -px * sa + pz * ca;
      const Y = py * cb - Z * sb;
      const k = 3.6 / (3.6 - (py * sb + Z * cb));
      return [x + X * r * k * 0.8, y - Y * r * k * 0.8];
    });
    const { ctx } = d;
    ctx.beginPath();
    const shown = small ? 1 : clamp(d.since / 1.2, 0, 1); // it's drawn line by line
    lines.slice(0, Math.ceil(lines.length * shown)).forEach(([i, j]) => {
      ctx.moveTo(...seen[i]);
      ctx.lineTo(...seen[j]);
    });
    d.stroke(2, 0.75 + 0.25 * state.uPulse, small ? 0.03 : 0.05);
  },
  /* a probe: a dish on a six-sided body, a mast, a boom and struts → { points, lines } */
  kept: null,
  model() {
    if (this.kept) return this.kept;
    const points = [];
    const lines = [];
    const add = (...p) => points.push(p) - 1;
    const hoop = (r, y, n, before) => {
      const ring = [];
      for (let i = 0; i < n; i++)
        ring.push(add(Math.cos((i / n) * 2 * Math.PI) * r, y, Math.sin((i / n) * 2 * Math.PI) * r));
      ring.forEach((p, i) => {
        lines.push([p, ring[(i + 1) % n]]);
        if (before) lines.push([p, before[i]], [p, before[(i + 1) % n]]);
      });
      return ring;
    };
    let ring = hoop(0.1, 0.28, 24);
    for (const r of [0.3, 0.5, 0.7, 0.88]) ring = hoop(r, 0.28 + r * r * 0.42, 24, ring);
    const feed = add(0, 1.02, 0);
    for (let i = 0; i < 24; i += 8) lines.push([ring[i], feed]);
    hoop(0.09, 0.98, 8);
    let body = hoop(0.42, 0.22, 6);
    for (const y of [0.02, -0.18]) body = hoop(0.42, y, 6, body);
    let truss = body;
    for (const [r, y] of [
      [0.32, -0.42],
      [0.2, -0.66],
    ])
      truss = hoop(r, y, 6, truss);
    const boom = (dx, dy, dz, n, size) => {
      let last = null;
      for (let i = 0; i <= n; i++) {
        const k = 0.42 + (i / n) * size;
        const now = [
          [0, 0.05, 0],
          [0, -0.035, 0.05],
          [0, -0.035, -0.05],
        ].map(([, ay, az]) => add(dx * k - dz * az, dy * k + ay, dz * k + dx * az));
        now.forEach((p, j) => {
          lines.push([p, now[(j + 1) % 3]]);
          if (last) lines.push([p, last[j]], [p, last[(j + 1) % 3]]);
        });
        last = now;
      }
    };
    boom(1, 0, 0, 9, 1.15);
    boom(-0.8, -0.15, 0.6, 5, 0.6);
    // a flat panel at the short boom's end
    const c = [-0.95, -0.17, 0.72];
    const grid = [];
    for (let i = 0; i <= 5; i++)
      for (let j = 0; j <= 3; j++)
        grid.push(add(c[0] + (i - 2.5) * 0.02, c[1] + (j - 1.5) * 0.14, c[2] + (i - 2.5) * 0.1));
    for (let i = 0; i <= 5; i++)
      for (let j = 0; j <= 3; j++) {
        if (i < 5) lines.push([grid[i * 4 + j], grid[i * 4 + 4 + j]]);
        if (j < 3) lines.push([grid[i * 4 + j], grid[i * 4 + j + 1]]);
      }
    return (this.kept = { points, lines });
  },

  compass(d, x, y, r, turn) {
    d.ring(x, y, r * 1.15, 3, 0.35, 0.35);
    d.fill(x - r * 0.45, y - r * 0.45, r * 0.9, r * 0.9, 3, 0.85);
    d.text('TOP', x, y - d.t * 0.42, { back: true, k: 0.85, align: 'center' });
    ['N', 'E', 'S', 'W'].forEach((name, i) => {
      const a = (i * Math.PI) / 2 - Math.PI / 2 + 0.3 * Math.sin(turn);
      d.text(name, x + Math.cos(a) * r * 1.15, y + Math.sin(a) * r * 1.15 - d.t * 0.5, {
        c: 3,
        align: 'center',
        k: 1.1,
      });
    });
  },

  /* ── the code grid's own words ── */

  WORDS_MOST: 600, // characters of them kept
  given: { from: '', list: [] },
  /* gen.words as a list */
  wordList(gen) {
    const from = gen.words || '';
    if (this.given.from !== from) {
      const list = from.split(/[,\n]/).map((word) => word.trim().slice(0, 60));
      this.given = { from, list: list.filter(Boolean) };
    }
    return this.given.list;
  },
  /* the one that takes the place of whatever is number n there, or '' (salts 106 and 107 are theirs) */
  wordAt(d, n) {
    const list = d.gen.wordShare > 0 ? this.wordList(d.gen) : [];
    if (!list.length || d.hash(n, 106) >= d.gen.wordShare) return '';
    return list[Math.floor(d.hash(n, 107) * list.length)];
  },
  /* a line with them in it (n: which line) */
  worded(d, line, n) {
    let i = 0;
    return line.replace(/\S+/g, (one) => this.wordAt(d, n * 32 + i++) || one);
  },

  /* one panel of the code grid */
  panel(d, state, kind, x, y, w, h, id, size) {
    const k = size / d.t;
    const row = size * 1.28;
    const rows = Math.max(1, Math.floor(h / row));
    const wide = size * 0.6;
    const cols = Math.max(1, Math.floor(w / wide));
    const mono = { k, font: 'mono', c: 3 };
    const beats = state.flow + d.hash(id, 101) * 40;
    if (kind === 'type') {
      // code being typed: line after line, the window following the last
      const speed = 26 * (0.5 + d.gen.amount); // characters a beat
      const lines = this.CODE.map((line, i) => this.worded(d, line, id * 64 + i));
      const start = Math.floor(d.hash(id, 102) * lines.length);
      const total = lines.reduce((n, line) => n + line.length + 6, 0);
      let left = (beats * speed) % total;
      const done = [];
      for (let i = 0; ; i++) {
        const line = lines[(start + i) % lines.length];
        if (left < line.length + 6) {
          done.push([line.slice(0, Math.floor(left)), true, i]);
          break;
        }
        left -= line.length + 6;
        done.push([line, false, i]);
      }
      done.slice(-rows).forEach(([line, last, n], i) => {
        const ly = y + i * row;
        const note = line.trimStart().startsWith('#');
        d.text(line, x, ly, { ...mono, a: note ? 0.55 : 0.95 });
        if (last) d.fill(x + line.length * wide, ly - size * 0.02, wide, size * 1.05, 3);
        else if (line && d.hash(id * 50 + n + Math.floor(beats / 2), 103) > 0.93) {
          // a word picked out
          const word = line.trimStart().split(' ')[0];
          const at = line.indexOf(word);
          d.fill(x + at * wide, ly - size * 0.02, word.length * wide, size * 1.05, 3);
          d.text(word, x + at * wide, ly, { ...mono, back: true });
        }
      });
    } else if (kind === 'marked') {
      // a log whose lines light up in colours that change with the hits
      const [hit, since] = state.hits[['bass', 'mid', 'high'][id % 3]];
      const from = Math.floor(beats * 1.5);
      for (let i = 0; i < rows; i++) {
        const line = this.worded(d, this.NOTES[(from + i) % this.NOTES.length], from + i).slice(0, cols);
        if (!line) continue;
        const ly = y + i * row;
        const indent = line.length - line.trimStart().length;
        const c = Math.floor(d.hash(Math.floor((from + i) / 6) * 13 + indent + hit * 7, 104) * 3);
        d.fill(x, ly - size * 0.08, line.length * wide, row, c, 0.55 + 0.45 * Math.exp(-since * 3));
        const colon = line.indexOf(':');
        if (colon > 0) d.fill(x + colon * wide, ly - size * 0.08, wide * 2, row, (c + 1) % 3, 0.95);
        d.text(line, x, ly, mono);
      }
    } else {
      // a table of numbers rolling by; 'grey' on a lit ground
      const grey = kind === 'grey';
      const from = Math.floor(beats * (kind === 'dense' ? 5 : 3));
      const lit = state.hits.high[0] % rows;
      if (grey) d.fill(x, y - size * 0.1, w, rows * row, 3, 0.6 + 0.25 * state.uMid);
      const typed = kind === 'dense' ? Math.floor(((beats * 5) % 1) * cols) : cols;
      for (let i = 0; i < rows; i++) {
        const n = from + i;
        const word = (j) => this.wordAt(d, n * 32 + j);
        let line = (word(20) || String(n % 1000)).padStart(3);
        for (let j = 0; line.length < cols && j < 14; j++) {
          const v = d.hash(n * 16 + j, 105);
          line += v < 0.12 ? '     ' : ` ${(word(j) || String(Math.floor(v * 1500))).padStart(4)}`;
          if (j === 5) line += `  ${(word(21) || this.WORDS[Math.floor(v * 10)]).padEnd(11)}`;
        }
        line = line.slice(0, i === rows - 1 ? typed : cols);
        const ly = y + i * row;
        if (i === lit && !grey) {
          d.fill(x, ly - size * 0.08, line.length * wide, row, 3, 0.9);
          d.text(line, x, ly, { ...mono, back: true });
        } else
          d.text(line, x, ly, grey ? { ...mono, back: true } : { ...mono, a: kind === 'dense' ? 0.7 : 0.9 });
      }
    }
  },

  /* one of the node windows; `ghost`: only its outline and bars */
  nodeWindow(d, state, x, y, w, h, n, alpha, ghost) {
    const { t } = d;
    const head = Math.min(h * 0.2, t * 2.2);
    d.fade(alpha, () => {
      if (!ghost) d.fill(x, y, w, h, -1, 0.88);
      d.fill(x, y, w, h, 0, ghost ? 0.12 : 0.3);
      d.fill(x, y, w, head * 0.3, 0, 1);
      d.fill(x, y + head * 0.3, w * 0.17, head * 0.7, 0, 0.55);
      d.fill(x + w * 0.17, y + head * 0.3, w * 0.83, head * 0.7, 0, 0.95);
      const run = (state.flow / 8 + d.hash(n, 111)) % 1;
      d.fill(x + w * (0.32 + 0.1 * run), y + head * 0.45, w * 0.18, head * 0.3, 1);
      d.fill(x, y + head * 0.92, w * (0.4 + 0.6 * run), head * 0.08, 3, 0.9);
      d.fill(x, y + h - head * 0.45, w, head * 0.45, 0, 0.8);
      d.fill(x + w * 0.62, y + h - head * 0.12, w * 0.12, head * 0.1, 3);
      if (!ghost) {
        const k = clamp(head / t / 1.9, 0.4, 1.1);
        d.text(`0${1 + (n % 9)}${'ABC'[((n % 3) + 3) % 3]}`, x + w * 0.085, y + head * 0.45, {
          c: 3,
          k,
          align: 'center',
          font: 'wide',
        });
        if (head > t * 1.1) {
          d.text('INPUT', x + w * 0.03, y + h * 0.5, { c: 3, k: 0.5, font: 'wide' });
          d.text('OUTPUT', x + w * 0.97, y + h * 0.5, { c: 3, k: 0.5, align: 'right', font: 'wide' });
          d.text((d.hash(Math.floor(state.flow * 2), 112) * 90).toFixed(2), x + w * 0.97, y + head * 0.42, {
            c: 3,
            k: 0.55,
            align: 'right',
            font: 'wide',
          });
        }
        // the bars inside, wider with the sound
        const count = 9;
        for (let i = 0; i < count; i++) {
          const band = [state.uBass, state.uMid, state.uHigh][i % 3];
          const at =
            0.18 + 0.66 * ((d.hash(n * 16 + i, 113) + state.uTime * 0.02 * (i % 2 ? 1 : -1) + 9) % 1);
          d.fill(
            x + w * at,
            y + head,
            w * (0.003 + 0.05 * d.hash(n * 16 + i, 114) * (0.3 + band)),
            h - head * 1.45,
            i % 4 ? 1 : 3,
            0.12 + 0.25 * band
          );
        }
        for (const side of [x - t * 0.6, x + w + t * 0.2])
          for (let i = 0; i < 4; i++)
            d.box(
              side,
              y + h * (0.35 + i * 0.09),
              t * 0.4,
              t * 0.4,
              i === Math.floor(state.flow) % 4 ? 1 : 0
            );
      }
      d.box(x, y, w, h, ghost ? 0 : 1, ghost ? 1 : 0.7);
    });
  },

  popup(d, state, x, y, w, h, [title, words, buttons], front, age, id) {
    const { t } = d;
    const k = clamp(age * 6, 0, 1); // it opens in a few steps
    if (k < 1) {
      const s = Math.ceil(k * 3) / 3;
      d.box(x + (w * (1 - s)) / 2, y + (h * (1 - s)) / 2, w * s, h * s, 3);
      return;
    }
    const head = t * 1.35;
    d.fill(x + t * 0.35, y + t * 0.35, w, h, -1, 0.85);
    d.fill(x, y, w, h, front ? 3 : 2, 1);
    d.fill(x + 2, y + 2, w - 4, h - 4, -1, front ? 1 : 0.86);
    const c = title.startsWith('ERROR') || title === 'WARNING' ? 0 : front ? 1 : 2;
    d.fill(x + 2, y + 2, w - 4, head, c);
    const fits = (text, k2, room) => text.slice(0, Math.max(0, Math.floor(room / (t * k2 * 0.6))));
    d.text(fits(title, 0.85, w - t * 3), x + t * 0.6, y + t * 0.3, { back: true, k: 0.85, font: 'mono' });
    d.fill(x + w - t * 1.3, y + t * 0.3, t * 0.9, t * 0.9, -1);
    d.text('×', x + w - t * 0.85, y + t * 0.25, { c: 3, k: 0.95, align: 'center', font: 'mono' });
    d.clip(x, y, w, h, () => {
      const ty = y + head + t * 0.8;
      d.icon(id % 12, x + t * 0.8, ty, t * 1.8, c);
      const room = w - t * 4.2;
      const line = Math.max(6, Math.floor(room / (t * 0.54)));
      const said = [''];
      for (const word of words.split(' ')) {
        if ((said.at(-1) + word).length > line) said.push('');
        said[said.length - 1] += `${word} `;
      }
      said
        .slice(0, 2)
        .forEach((text, i) => d.text(text, x + t * 3.4, ty + i * t * 1.2, { c: 2, k: 0.9, font: 'mono' }));
      if (buttons.length === 1) {
        const done = clamp(age / (3 + 4 * d.hash(id, 86)), 0, 1);
        const by = y + h - t * 3.1;
        d.box(x + t * 0.9, by, w - t * 1.8, t * 0.9, 3);
        const blocks = Math.floor((w - t * 2) / (t * 0.7));
        for (let i = 0; i < blocks * done; i++)
          d.fill(x + t * 1.05 + i * t * 0.7, by + t * 0.15, t * 0.5, t * 0.6, 1);
      }
      buttons.forEach((name, i) => {
        const bw = t * 4.6;
        const bx = x + w - t * 0.8 - (buttons.length - i) * (bw + t * 0.5) + t * 0.5;
        const by = y + h - t * 1.85;
        if (bx < x) return;
        const lit = front && Math.floor(state.flow * 2) % buttons.length === i;
        if (lit) d.fill(bx, by, bw, t * 1.3, 3);
        d.box(bx, by, bw, t * 1.3, 3);
        d.text(name, bx + bw / 2, by + t * 0.24, {
          ...(lit ? { back: true } : { c: 3 }),
          k: 0.8,
          align: 'center',
          font: 'mono',
        });
      });
    });
  },
};

/* What the desks draw with: one cell's canvas (0, 0 to w, h in output pixels). Colours are numbers: 0–3 along the recipe's
   palette, -1 the background. */
class DeskPen {
  constructor(ctx, gen, state, w, h) {
    const short = Math.min(w, h);
    // letters a share of the cell, bigger in a small one
    const share = 0.024 + 0.026 * clamp((620 - short) / 400, 0, 1);
    const t = Math.max(5, short * share * (0.55 + gen.zoom));
    Object.assign(this, { ctx, gen, state, w, h, t, small: short < 360, tall: h > w * 1.05 });
    const own = state.uOwn;
    this.own = own;
    this.stops = GenShapes.stops(gen);
    if (gen.palette === 'one') this.weights = [0.75, 0.85, 0.6, 1]; // one colour: lighter and darker instead
    this.ground = GenShapes.rgb(gen.back);
    this.turn = Math.floor(state.flow / gen.every); // which view, layout or window it's on
    // seconds it has been, as near as the beats tell (120 a minute: half a second each)
    this.since = ((state.flow / gen.every) % 1) * gen.every * 0.5;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'miter';
  }

  hash(n, salt = 0) {
    // (cheap: hundreds a frame)
    let x =
      (Math.imul(Math.floor(n) + 1, 374761393) +
        Math.imul(salt + 1, 668265263) +
        Math.imul(this.own + 1, 2147483647)) |
      0;
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    x = Math.imul(x ^ (x >>> 16), 2246822519);
    return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
  }
  ease(x) {
    return 1 - (1 - x) ** 3;
  }
  blink(seconds) {
    return (this.state.uTime / seconds) % 1 < 0.6;
  }

  c(i, alpha = 1) {
    const from = i < 0 ? this.ground : this.stops.slice(i * 3, i * 3 + 3);
    const k = i >= 0 && this.weights ? this.weights[i] : 1;
    const mixed = from.map((v, n) => Math.round((v * k + this.ground[n] * (1 - k)) * 255));
    return `rgba(${mixed},${alpha})`;
  }

  /* text with its top at y; `k` × the text's height. back: in the background's colour (on a lit block) */
  text(text, x, y, { k = 1, c = 3, a = 1, align = 'left', font = 'narrow', back = false, space = 0 } = {}) {
    const { ctx, t } = this;
    const size = t * k;
    if (!text || size < 1.5) return;
    const name = {
      narrow: '"Saira Condensed", "Arial Narrow"',
      wide: '"Chakra Petch", Bahnschrift',
      mono: '"JetBrains Mono", Consolas, monospace',
    }[font];
    ctx.font = `${font === 'mono' ? 400 : 500} ${size * (font === 'narrow' ? 1.15 : 1)}px ${name}, sans-serif`;
    ctx.letterSpacing = `${size * space}px`;
    ctx.textAlign = align;
    ctx.fillStyle = back ? this.c(-1) : this.c(c, a);
    ctx.fillText(this.garble(text), x, y + size * 0.82);
    ctx.textAlign = 'left';
  }
  measure(text, k = 1, font = 'narrow') {
    return text.length * this.t * k * (font === 'mono' ? 0.6 : 0.53);
  }
  /* some letters swapped for a moment by a glitch */
  garble(text) {
    const share = Math.max(this.state.uGlitch * 0.35, this.state.uCorrupt * 0.5);
    if (share < 0.02) return text;
    const slot = Math.floor(this.state.uTime * 12) * 64 + this.state.uSeed;
    return [...text]
      .map((one, i) => (one !== ' ' && this.hash(slot + i, text.length) < share ? '#%@*/=+-01'[i % 10] : one))
      .join('');
  }

  fill(x, y, w, h, c, a = 1) {
    this.ctx.fillStyle = this.c(c, a);
    this.ctx.fillRect(x, y, w, h);
  }
  stroke(c, a = 1, width = 0.06) {
    this.ctx.strokeStyle = this.c(c, a);
    this.ctx.lineWidth = Math.max(1, this.t * width);
    this.ctx.stroke();
  }
  line(x0, y0, x1, y1, c, a = 1, width) {
    this.ctx.beginPath();
    this.ctx.moveTo(x0, y0);
    this.ctx.lineTo(x1, y1);
    this.stroke(c, a, width);
  }
  path(points, c, a = 1, width) {
    this.ctx.beginPath();
    points.forEach(([x, y], i) => (i ? this.ctx.lineTo(x, y) : this.ctx.moveTo(x, y)));
    this.stroke(c, a, width);
  }
  poly(points, c, a = 1) {
    this.ctx.beginPath();
    points.forEach(([x, y], i) => (i ? this.ctx.lineTo(x, y) : this.ctx.moveTo(x, y)));
    this.ctx.closePath();
    this.ctx.fillStyle = this.c(c, a);
    this.ctx.fill();
  }
  box(x, y, w, h, c, a = 1, width) {
    this.ctx.beginPath();
    this.ctx.rect(x, y, w, h);
    this.stroke(c, a, width);
  }
  ring(x, y, r, c, a = 1, width) {
    this.ctx.beginPath();
    this.ctx.arc(x, y, Math.max(0, r), 0, 2 * Math.PI);
    this.stroke(c, a, width);
  }
  dot(x, y, r, c, a = 1) {
    this.ctx.beginPath();
    this.ctx.arc(x, y, Math.max(0, r), 0, 2 * Math.PI);
    this.ctx.fillStyle = this.c(c, a);
    this.ctx.fill();
  }
  diamond(x, y, r, c) {
    const points = [
      [x, y - r],
      [x + r, y],
      [x, y + r],
      [x - r, y],
    ];
    this.poly(points, -1);
    this.path([...points, points[0]], c);
  }
  /* a box's four corners */
  ticks(x, y, w, h, r, c, a, width) {
    const { ctx } = this;
    ctx.beginPath();
    for (const [cx, cy, sx, sy] of [
      [x, y, 1, 1],
      [x + w, y, -1, 1],
      [x + w, y + h, -1, -1],
      [x, y + h, 1, -1],
    ]) {
      ctx.moveTo(cx + sx * r, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * r);
    }
    this.stroke(c, a, width);
  }
  clip(x, y, w, h, draw) {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    draw();
    ctx.restore();
  }
  turned(x, y, angle, draw) {
    this.ctx.save();
    this.ctx.translate(x, y);
    this.ctx.rotate(angle);
    draw();
    this.ctx.restore();
  }
  fade(alpha, draw) {
    this.ctx.save();
    this.ctx.globalAlpha *= alpha;
    draw();
    this.ctx.restore();
  }

  /* a label in a rounded outline */
  chip(text, x, y, c) {
    const { ctx, t } = this;
    const w = this.measure(text) + t;
    ctx.beginPath();
    ctx.roundRect(x, y, w, t * 1.5, t * 0.25);
    ctx.fillStyle = this.c(c, 0.16);
    ctx.fill();
    this.stroke(c, 1, 0.1);
    this.text(text, x + w / 2, y + t * 0.24, { c, align: 'center' });
  }
  meter(x, y, w, h, value, c) {
    this.fill(x, y, w, h, c, 0.2);
    this.fill(x, y, w * clamp(value, 0, 1), h, c);
  }
  /* a meter in steps, the last ones hot */
  ladder(x, y, w, h, value, c) {
    const count = Math.max(8, Math.floor(w / (this.t * 0.55)));
    for (let i = 0; i < count; i++)
      this.fill(
        x + (w * i) / count,
        y,
        (w / count) * 0.7,
        h,
        i > count * 0.82 ? 0 : c === 0 ? 1 : c,
        i / count < value ? 1 : 0.14
      );
  }
  fader(x, y, h, value, level = 0) {
    const { t } = this;
    this.fill(x - t * 0.06, y, t * 0.12, h, 3, 0.35);
    this.fill(x - t * 0.06, y + h * (1 - level), t * 0.12, h * level, 1);
    for (let i = 0; i <= 8; i++)
      this.line(x + t * 0.5, y + (h * i) / 8, x + t * 0.8, y + (h * i) / 8, 3, 0.35);
    const at = y + h * (1 - value);
    this.fill(x - t * 0.7, at - t * 0.38, t * 1.4, t * 0.76, -1);
    this.fill(x - t * 0.7, at - t * 0.38, t * 1.4, t * 0.76, 3, 0.85);
    this.fill(x - t * 0.7, at - t * 0.06, t * 1.4, t * 0.12, -1);
  }
  knob(x, y, r, value, c) {
    const { ctx } = this;
    const [from, to] = [Math.PI * 0.75, Math.PI * (0.75 + 1.5 * clamp(value, 0, 1))];
    ctx.beginPath();
    ctx.arc(x, y, r, from, Math.PI * 2.25);
    this.stroke(3, 0.25, 0.22);
    ctx.beginPath();
    ctx.arc(x, y, r, from, to);
    this.stroke(c === 0 ? 1 : c, 1, 0.22);
    this.line(
      x + Math.cos(to) * r * 0.25,
      y + Math.sin(to) * r * 0.25,
      x + Math.cos(to) * r * 0.75,
      y + Math.sin(to) * r * 0.75,
      3,
      1,
      0.14
    );
  }
  /* a trace of the sound: noise as high as `level` */
  wave(x, y, w, h, level, c, salt) {
    const n = Math.max(12, Math.floor(w / (this.t * 0.3)));
    const slot = Math.floor(this.state.uTime * 24);
    const points = [];
    for (let i = 0; i <= n; i++) {
      const env = Math.sin((Math.PI * i) / n) ** 0.7;
      const v =
        (this.hash(slot * 97 + i, 120 + salt) - 0.5) * 0.7 +
        0.5 * Math.sin(i * 0.5 + this.state.uTime * 9 + salt);
      points.push([x + (w * i) / n, y + h / 2 + v * h * 0.5 * level * env]);
    }
    this.path(points, c, 1, 0.08);
  }
  stars(x, y, w, h, count, salt) {
    for (const c of [1, 3]) {
      this.ctx.fillStyle = this.c(c, 0.75);
      for (let i = c; i < count; i += 4) {
        const twinkle = this.hash(i + Math.floor(this.state.uTime * 2 + i) * 131, salt) > 0.12;
        const s = Math.max(1, this.t * 0.1 * (0.5 + this.hash(i, salt + 1)));
        if (twinkle) this.ctx.fillRect(x + this.hash(i, salt + 2) * w, y + this.hash(i, salt + 3) * h, s, s);
      }
    }
  }
  /* an ellipse seen at a tilt, with something going round it */
  orbit(x, y, r, flat, angle, at, c, name) {
    const { ctx, t } = this;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * flat, angle, 0, 2 * Math.PI);
    this.stroke(c, 0.6);
    const [ex, ey] = [Math.cos(at) * r, Math.sin(at) * r * flat];
    const [px, py] = [
      x + ex * Math.cos(angle) - ey * Math.sin(angle),
      y + ex * Math.sin(angle) + ey * Math.cos(angle),
    ];
    this.fill(px - t * 0.2, py - t * 0.2, t * 0.4, t * 0.4, c);
    if (name) this.text(name, px + t * 0.5, py - t * 0.5, { c, k: 0.85 });
  }
  /* a tool's sign, one of twelve */
  icon(n, x, y, s, c) {
    const { ctx } = this;
    const kind = n % 12;
    const p = (...list) =>
      list.forEach(([a, b], i) => (i ? ctx.lineTo(x + a * s, y + b * s) : ctx.moveTo(x + a * s, y + b * s)));
    ctx.beginPath();
    if (kind === 0) p([0.05, 0.95], [0.95, 0.05]);
    if (kind === 1) ctx.rect(x + s * 0.08, y + s * 0.2, s * 0.84, s * 0.6);
    if (kind === 2) ctx.arc(x + s / 2, y + s / 2, s * 0.42, 0, 7);
    if (kind === 3) ctx.arc(x + s * 0.1, y + s * 0.9, s * 0.75, -Math.PI / 2, 0);
    if (kind === 4) p([0.05, 0.9], [0.35, 0.2], [0.6, 0.7], [0.95, 0.1]);
    if (kind === 5) p([0.5, 0], [0.5, 1]), p([0, 0.5], [1, 0.5]), p([0.35, 0.15], [0.5, 0], [0.65, 0.15]);
    if (kind === 6) ctx.rect(x, y, s * 0.6, s * 0.6), ctx.rect(x + s * 0.4, y + s * 0.4, s * 0.6, s * 0.6);
    if (kind === 7) p([0.5, 0.05], [0.95, 0.9], [0.05, 0.9], [0.5, 0.05]);
    if (kind === 8)
      ctx.arc(x + s / 2, y + s / 2, s * 0.4, 0.6, 5.6), p([0.7, 0.05], [0.85, 0.28], [0.6, 0.35]);
    if (kind === 9) for (const a of [0.1, 0.4, 0.7]) p([0, a + 0.1], [1, a + 0.1]);
    if (kind === 10)
      for (const a of [0, 0.4, 0.8])
        for (const b of [0, 0.4, 0.8]) ctx.rect(x + a * s, y + b * s, s * 0.2, s * 0.2);
    if (kind === 11)
      ctx.ellipse(x + s / 2, y + s / 2, s * 0.48, s * 0.26, 0, 0, 7),
        ctx.rect(x + s * 0.4, y + s * 0.4, s * 0.2, s * 0.2);
    this.stroke(c, 0.95, 0.08);
  }
  pointer(x, y, s) {
    const points = [
      [0, 0],
      [0, 0.95],
      [0.24, 0.74],
      [0.4, 1.08],
      [0.56, 1],
      [0.4, 0.68],
      [0.7, 0.66],
    ].map(([a, b]) => [x + a * s, y + b * s]);
    this.poly(points, 3);
    this.path([...points, points[0]], -1, 1, 0.12);
  }
}
