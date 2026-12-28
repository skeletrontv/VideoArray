/* genbio.js: the live sources' Biology style: what lives under a microscope and in a dish. Bacteria that divide, cells
 * in mitosis, blood, a Petri dish filling up, mould and leaf veins that branch, plant tissue, diatoms, pollen.
 *
 * Defines: GEN_BIO, GEN_BIO_GROUPS, GEN_SCOPES, GEN_BIO_READOUTS, GEN_BIO_SOUND, GEN_BIO_DEFAULTS, GenBio (and adds
 *          its ready-made looks to GEN_LOOKS; the shaders are in genbioshaders.js)
 *
 * Everything runs on `state.steps`: a number that climbs by one every `gen.pace` beats (or hits of a band, gen.grow),
 * eased, so things grow and divide on the music. It is worked out from the time, never counted up, so a render
 * matches the preview.
 *
 * Specimens made of many separate things (BODIES: name → what is where now) hand the shader a list of them in one
 * texture and, in another, which of them reach into each tile of the picture: a pixel only looks at those in its tile
 * (8 at most), however many there are. A colony is simulated once per seed (`colony`: rods or round cells that grow,
 * split and push each other apart; ~50 ms) and played back; at the end of a cycle the view dives into one cell, which
 * is the first of the next. Mould and veins (`branches`) are grown once too, into a texture that says how far the nearest
 * branch is and when it got there. Reordering the random() calls of either changes saved looks.
 *
 * How it's lit is `gen.scope`, the same for all of them (genbioshaders.js). The scale bar and the callouts are drawn in
 * 2D over it (`over`); their numbers follow the magnification, but nothing here is a real sample.
 */
'use strict';

/* the order is the shaders' pattern number, and Auto picks by it: add new ones at the end */
const GEN_BIO = {
  bacteria: 'Dividing bacteria',
  mitosis: 'Cell division',
  swimmers: 'Swimming bacteria',
  blood: 'Blood cells',
  petri: 'Petri dish',
  mould: 'Branching mould',
  leafcells: 'Plant cells',
  stem: 'Stem slice',
  stomata: 'Leaf pores',
  veins: 'Leaf veins',
  diatoms: 'Diatoms',
  pollen: 'Pollen',
};
/* …as the panel lists them */
const GEN_BIO_GROUPS = {
  'Under the microscope': ['bacteria', 'mitosis', 'swimmers', 'blood'],
  'In the dish': ['petri', 'mould'],
  Plants: ['leafcells', 'stem', 'stomata', 'veins', 'diatoms', 'pollen'],
};
/* how it's lit; the order is the shaders' uScope */
const GEN_SCOPES = { glow: 'Glow', electron: 'Electron', stain: 'Stained', lines: 'Lines' };
const GEN_BIO_READOUTS = { off: 'Off', scale: 'Scale', full: 'Full' };
/* what the sound does, each by a GEN_SOURCES name */
const GEN_BIO_SOUND = { grow: 'Grows on', swell: 'Swells on', stir: 'Stirs on', flash: 'Lights on' };

const GEN_BIO_DEFAULTS = {
  bio: 'bacteria', // a GEN_BIO name, or 'auto'
  scope: 'glow', //   a GEN_SCOPES name
  grow: 'beat', //    what it grows, divides and turns on ('off': steadily)
  swell: 'bass',
  stir: 'mid',
  flash: 'high',
  readout: 'scale', // a GEN_BIO_READOUTS name
};
Object.assign(GEN_LOOK_BASE, GEN_BIO_DEFAULTS);

Object.assign(GEN_LOOKS, {
  bacteria: ['Dividing bacteria', { style: 'bio', bio: 'bacteria', palette: 'acid', readout: 'full' }],
  bacteriasem: [
    'Bacteria, electron',
    { style: 'bio', bio: 'bacteria', scope: 'electron', colour: '#e8ece9', readout: 'full', density: 0.4 },
  ],
  mitosis: [
    'Cell division',
    { style: 'bio', bio: 'mitosis', palette: 'neon', readout: 'full', back: '#02030a', glow: 0.45 },
  ],
  mitosisstain: [
    'Stained cells',
    {
      style: 'bio',
      bio: 'mitosis',
      scope: 'stain',
      palette: 'two',
      colour: '#e58ab4',
      colour2: '#4a1f86',
      back: '#f6edf1',
      glow: 0,
    },
  ],
  swimmers: ['Swimming bacteria', { style: 'bio', bio: 'swimmers', palette: 'ice', back: '#01060a' }],
  blood: [
    'Blood stream',
    {
      style: 'bio',
      bio: 'blood',
      scope: 'electron',
      palette: 'two',
      colour: '#c4152a',
      colour2: '#ff8a6a',
      back: '#0c0103',
      pace: 1,
    },
  ],
  petri: [
    'Petri dish',
    { style: 'bio', bio: 'petri', palette: 'phosphor', readout: 'full', back: '#030504', pace: 2 },
  ],
  petriwarm: [
    'Agar plate',
    {
      style: 'bio',
      bio: 'petri',
      scope: 'stain',
      palette: 'two',
      colour: '#c8371e',
      colour2: '#f2c14a',
      back: '#eadfc6',
      glow: 0,
      density: 0.75,
      pace: 2,
    },
  ],
  mould: ['Branching mould', { style: 'bio', bio: 'mould', palette: 'sunset', glow: 0.5, pace: 2 }],
  leafcells: [
    'Plant cells',
    {
      style: 'bio',
      bio: 'leafcells',
      palette: 'two',
      colour: '#1f9a4c',
      colour2: '#d8ff5a',
      back: '#010a04',
    },
  ],
  stem: ['Stem slice', { style: 'bio', bio: 'stem', palette: 'neon', back: '#04030a' }],
  stemsem: ['Stem, electron', { style: 'bio', bio: 'stem', scope: 'electron', colour: '#dfe6e2', zoom: 0.7 }],
  stomata: [
    'Leaf pores',
    {
      style: 'bio',
      bio: 'stomata',
      scope: 'electron',
      palette: 'two',
      colour: '#5f9a5a',
      colour2: '#f0f7c8',
      swell: 'beat',
    },
  ],
  veins: [
    'Leaf veins',
    { style: 'bio', bio: 'veins', palette: 'two', colour: '#35d06a', colour2: '#f3ffd0', pace: 2 },
  ],
  diatoms: ['Diatoms', { style: 'bio', bio: 'diatoms', palette: 'ice', back: '#020812' }],
  diatomssem: ['Diatoms, electron', { style: 'bio', bio: 'diatoms', scope: 'electron', palette: 'metal' }],
  pollen: ['Pollen', { style: 'bio', bio: 'pollen', scope: 'electron', palette: 'sunset', back: '#07040c' }],
  pollenascii: [
    'ASCII pollen',
    {
      style: 'bio',
      bio: 'pollen',
      scope: 'electron',
      finish: 'ascii',
      chars: 'detail',
      rows: 60,
      colour: '#7dff9a',
      glow: 0,
      readout: 'off',
    },
  ],
});

const GenBio = {
  BEFORE: 2520,
  MOST: 256, //   bodies in a picture
  TILES: 32, //   along the longer side
  PER_TILE: 8, // bodies a pixel looks at
  R: 0.5, //      half the width of a simulated cell

  normalise(out, pick) {
    if (out.bio !== 'auto') out.bio = pick(out.bio, GEN_BIO, 'bacteria');
    out.scope = pick(out.scope, GEN_SCOPES, 'glow');
    out.readout = pick(out.readout, GEN_BIO_READOUTS, 'scale');
    for (const key of Object.keys(GEN_BIO_SOUND)) out[key] = pick(out[key], GEN_SOURCES, 'off');
  },

  /* ── the sound ── */

  /* what the style adds to Generators.state: steps gone by, and how much it swells, stirs and lights up */
  state(gen, project, now, time, beat, vary, u) {
    const hitOf = (source) => {
      if (source === 'off') return null;
      const hit = Sound.lastHit(project, now, source, beat);
      return hit && { index: hit.index + vary.beats, since: Math.max(0, now - hit.time) };
    };
    const strong = u.silent ? 0 : gen.punch * 1.6; // (nothing to listen to: it only grows, evenly)
    // a band: the hit, then how loud it goes on; beats: the beat
    const level = (source) => {
      const hit = hitOf(source);
      const loud = { bass: u.uBass, mid: u.uMid, high: u.uHigh }[source] || 0;
      return Math.min(1.4, strong * (0.65 * (hit ? Math.exp(-hit.since / 0.18) : 0) + 0.4 * loud));
    };
    let beats;
    if (gen.grow === 'off') beats = 2 * time * gen.speed + vary.beats;
    else if (u.silent) {
      const pace = { bass: 0.5, mid: 0.5, high: 2 }[gen.grow] || 1; // (hits a beat: Sound.lastHit)
      beats = Generators.flowAt(project, now, beat) * pace + vary.beats;
    } else if (gen.grow === 'beat') {
      const flow = Generators.flowAt(project, now, beat) + vary.beats;
      const part = flow - Math.floor(flow);
      beats = Math.floor(flow) + 0.35 * part + 0.65 * (1 - (1 - part) ** 3);
    } else {
      const hit = hitOf(gen.grow);
      beats = hit ? hit.index + 1 - Math.exp(-hit.since * 3.5) : vary.beats;
      // (a live input's hits can come before it is done growing from the one before: it goes on from there, without a jump)
      const kept = hit && Sound.liveHits(project, gen.grow);
      if (kept)
        for (const { index, clock } of kept)
          if (index + vary.beats < hit.index) beats -= Math.exp(-Math.max(0, now - clock) * 3.5);
    }
    // (from a number of whole cycles, however long they are, so none is below 0 and all begin at the start)
    u.steps = beats / gen.pace + this.BEFORE;
    u.uSteps = u.steps;
    u.uSwell = level(gen.swell);
    u.uStir = level(gen.stir);
    const lights = hitOf(gen.flash);
    u.uFlash = lights ? strong * Math.exp(-lights.since / 0.22) : 0;
    u.uFlashed = lights ? lights.index % 997 : 0; // which hit: other ones light up on each
    u.uScope = Object.keys(GEN_SCOPES).indexOf(gen.scope);
    u.uClose = 0.55 + gen.zoom; // 1 at the slider's usual place
  },

  hash(own, n, m = 0) {
    return GenArt.hash(own, n, m);
  },
  ease(x) {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  },

  /* ── a colony: grown once, played back ── */

  kept: new Map(), // what was grown, by what decided it, the latest used last
  keep(key, make) {
    let made = this.kept.get(key);
    if (made) this.kept.delete(key);
    else made = make();
    this.kept.set(key, made);
    if (this.kept.size > 10) {
      const [oldest, gone] = this.kept.entries().next().value;
      if (gone.texture && gone.gl === Generators.gl) gone.gl.deleteTexture(gone.texture);
      this.kept.delete(oldest);
    }
    return made;
  },

  FRAMES: 20, // a generation
  /* Cells from one to 2^`rounds`: `h0`, half the straight part of a newborn one (its ends are round: R).
     → { frames: [[cell…]…], reach: [how far out the colony goes, a frame], pick: the one the view dives into } */
  colony(seed, rounds, h0) {
    const random = seededRandom(seed);
    const R = this.R;
    const full = 2 * h0 + R; // (cut in two there, each half is a newborn)
    let next = 1;
    const born = (x, y, a, age, from) => ({
      id: next++,
      x,
      y,
      a,
      age,
      from,
      takes: 0.93 + 0.14 * random(),
      h: h0,
    });
    let cells = [{ ...born(0, 0, 0, 0, 0), takes: 1 }];
    const frames = [];
    const reach = [];
    for (let f = 0; f <= rounds * this.FRAMES; f++) {
      if (f) {
        const now = [];
        for (const cell of cells) {
          cell.age += 1 / this.FRAMES / cell.takes;
          if (cell.age < 1) {
            now.push(cell);
            continue;
          }
          const [c, s] = [Math.cos(cell.a), Math.sin(cell.a)];
          for (const way of [-1, 1]) {
            const off = way * (h0 + R);
            const bend = (random() - 0.5) * 0.22;
            now.push(born(cell.x + c * off, cell.y + s * off, cell.a + bend, cell.age - 1, cell.id));
          }
        }
        cells = now;
      }
      for (const cell of cells) cell.h = h0 + (full - h0) * cell.age;
      for (let i = 0; i < 5; i++) this.press(cells);
      let [mx, my] = [0, 0];
      for (const { x, y } of cells) ((mx += x / cells.length), (my += y / cells.length));
      let out = 0;
      for (const cell of cells) {
        cell.x -= mx;
        cell.y -= my;
        out += Math.hypot(cell.x, cell.y) / cells.length;
      }
      reach.push(1.5 * out + 1.6 * R + h0 * 0.8);
      frames.push(cells.map((cell) => ({ ...cell })));
    }
    // (how far out, without the jumps)
    const smooth = reach.map((_, i) => {
      const near = reach.slice(Math.max(0, i - 6), i + 7);
      return near.reduce((a, b) => a + b, 0) / near.length;
    });
    // near the middle, and not long born
    const worth = (cell) => Math.hypot(cell.x, cell.y) + 6 * cell.age;
    const pick = cells.reduce((a, b) => (worth(a) <= worth(b) ? a : b));
    return { frames, reach: smooth, pick: { ...pick }, rounds };
  },

  /* push apart those that overlap: along the line between their nearest points, which turns them too */
  press(cells) {
    const R = this.R;
    for (let i = 0; i < cells.length; i++) {
      const a = cells[i];
      for (let j = i + 1; j < cells.length; j++) {
        const b = cells[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const most = a.h + b.h + 2 * R;
        if (dx * dx + dy * dy > most * most) continue;
        let best = Infinity;
        let [ax, ay, bx, by] = [0, 0, 0, 0];
        // the nearest points of two straight lines that don't cross: one of them is an end
        for (const [p, q, flip] of [
          [a, b, false],
          [b, a, true],
        ])
          for (const end of [-1, 1]) {
            const ex = p.x + end * p.h * Math.cos(p.a);
            const ey = p.y + end * p.h * Math.sin(p.a);
            const [c, s] = [Math.cos(q.a), Math.sin(q.a)];
            const along = clamp((ex - q.x) * c + (ey - q.y) * s, -q.h, q.h);
            const [nx, ny] = [q.x + along * c, q.y + along * s];
            const far = Math.hypot(nx - ex, ny - ey);
            if (far < best) {
              best = far;
              [ax, ay, bx, by] = flip ? [nx, ny, ex, ey] : [ex, ey, nx, ny];
            }
          }
        const over = 2 * R - best;
        if (over <= 0) continue;
        let [ux, uy] = best > 1e-4 ? [(bx - ax) / best, (by - ay) / best] : [0, 1];
        const push = over * 0.45;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
        const twist = (cell, px, py, way) =>
          (cell.a +=
            (way * 0.5 * push * ((px - cell.x) * uy - (py - cell.y) * ux)) / (cell.h * cell.h + 0.5));
        twist(a, ax, ay, -1);
        twist(b, bx, by, 1);
      }
    }
  },

  /* the cells of a colony `g` generations in: those of the frame before, on their way to the next */
  colonyAt(colony, g) {
    const at = clamp(g * this.FRAMES, 0, colony.frames.length - 1);
    const f = Math.min(Math.floor(at), colony.frames.length - 2);
    const k = at - f;
    if (k >= 1)
      return { cells: colony.frames[f + 1].map((cell) => ({ ...cell })), reach: colony.reach[f + 1] };
    const [now, then] = [colony.frames[f], colony.frames[f + 1]];
    const after = (colony.index ||= []);
    after[f + 1] ||= new Map(then.map((cell) => [cell.id, cell]));
    const cells = now.map((cell) => {
      const to = after[f + 1].get(cell.id);
      if (!to) {
        // it divides just now: as the two halves will leave it
        const halves = then.filter((one) => one.from === cell.id);
        const [x, y] = [0, 1].map((i) => halves.reduce((sum, one) => sum + (i ? one.y : one.x), 0) / 2);
        const age = Math.min(1, cell.age + k * (1 - cell.age));
        return { ...cell, x: cell.x + (x - cell.x) * k, y: cell.y + (y - cell.y) * k, age };
      }
      const mix = (key) => cell[key] + (to[key] - cell[key]) * k;
      return { ...cell, x: mix('x'), y: mix('y'), a: mix('a'), age: mix('age') };
    });
    return { cells, reach: colony.reach[f] + (colony.reach[f + 1] - colony.reach[f]) * k };
  },

  /* ── what is where now ── */

  /* A body: { x, y, a: angle, h: half its straight part, r: half its width, pinch: 0–1 cut in two, lit, hash, age,
     more, reach: how far from its middle it draws, id }, in the shader's units (1: the shorter side, y up). */
  BODIES: {
    bacteria(gen, state, half) {
      return GenBio.dividing(gen, state, half, clamp(5 + Math.round(gen.density * 4), 5, 7), 0.65, 0);
    },
    mitosis(gen, state, half) {
      return GenBio.dividing(gen, state, half, clamp(3 + Math.round(gen.density * 3), 3, 6), 0.02, 40);
    },

    swimmers(gen, state, [hw, hh]) {
      const own = state.uOwn;
      const h = (n, m) => GenBio.hash(own, n + 700, m);
      const t = state.uFreeze || state.uTime;
      const count = Math.round((12 + 110 * gen.density) * Math.min(3, Math.max(1, (hw * hh) / 0.45)));
      const out = [];
      for (let i = 0; i < Math.min(count, 200); i++) {
        const deep = h(i, 1); // nearer ones are bigger, faster
        const r = (0.008 + 0.014 * deep) * state.uClose;
        const way = h(i, 2) * 2 * Math.PI;
        const [c, s] = [Math.cos(way), Math.sin(way)];
        const gone = t * (0.02 + 0.09 * h(i, 3)) * (0.5 + deep) + state.steps * 0.12 * deep;
        const wide = 0.3 * (0.3 + gen.amount);
        const beat = 0.5 + 0.8 * h(i, 5);
        const sway = wide * 0.35 * Math.sin(t * beat * 0.6 + 6 * h(i, 6));
        const lean = wide * 0.35 * beat * 0.6 * Math.cos(t * beat * 0.6 + 6 * h(i, 6));
        const pace = (0.02 + 0.09 * h(i, 3)) * (0.5 + deep) + 0.05;
        const room = r * 26; // off the edge before it comes back at the other
        const wrap = (v, m) => ((((v + m) % (2 * m)) + 2 * m) % (2 * m)) - m;
        const x = wrap((h(i, 7) * 2 - 1) * (hw + room) + gone * c - sway * s, hw + room);
        const y = wrap((h(i, 8) * 2 - 1) * (hh + room) + gone * s + sway * c, hh + room);
        const kick = state.uStir * (h(i, 9) - 0.5) * 1.6;
        const long = r * (1.2 + 1.6 * h(i, 10)) * (1 + 0.35 * state.uSwell);
        out.push({
          x,
          y,
          a: way + Math.atan2(lean, pace) * 0.7 + kick,
          h: long,
          r: r * (1 + 0.25 * state.uSwell),
          pinch: 0,
          lit: 0.35 + 0.65 * deep,
          age: h(i, 11),
          hash: h(i, 12),
          more: 1 + state.uStir,
          reach: long + r * 17,
          id: i,
        });
      }
      return out;
    },

    blood(gen, state, [hw, hh]) {
      const own = state.uOwn;
      const h = (n, m) => GenBio.hash(own, n + 1900, m);
      const t = state.uFreeze || state.uTime;
      const count = Math.round((14 + 60 * gen.density) * Math.min(3, Math.max(1, (hw * hh) / 0.45)));
      const out = [];
      for (let i = 0; i < Math.min(count, 220); i++) {
        const deep = i / count; // the nearest last
        const r = (0.045 + 0.05 * deep) * state.uClose;
        const room = r * 1.3;
        const m = hw + room;
        const y = (h(i, 1) * 2 - 1) * hh * 1.1;
        const middle = 1 - 0.55 * (y / (hh * 1.1)) ** 2; // slower along the walls
        const gone = (state.steps * 0.16 * (0.4 + gen.amount) + t * 0.05) * (0.45 + 0.75 * deep) * middle;
        const x = ((((h(i, 2) * 2 * m + gone) % (2 * m)) + 2 * m) % (2 * m)) - m;
        const roll = t * (0.25 + 0.5 * h(i, 3)) + state.steps * 0.35 * (h(i, 4) - 0.5) + 6 * h(i, 5);
        const white = h(i, 6) > 0.975; // a white one now and then
        out.push({
          x,
          y: y + 0.02 * Math.sin(t * 0.7 + 6 * h(i, 7)) + state.uStir * 0.05 * (h(i, 8) - 0.5),
          a: 6.3 * h(i, 9) + t * 0.2 * (h(i, 10) - 0.5) + state.uStir * 0.4 * (h(i, 11) - 0.5),
          h: 0,
          r: r * (1 + 0.16 * state.uSwell) * (white ? 1.25 : 1),
          pinch: 0,
          lit: 0.4 + 0.6 * deep,
          age: white ? 1 : 0.16 + 0.84 * Math.abs(Math.cos(roll)), // how far it shows its face
          hash: h(i, 12),
          more: white ? 1 : 0,
          reach: r * 1.5,
          id: i,
          z: deep,
        });
      }
      return out;
    },

    /* dishes in a row: one fills up, then the view goes on to the next */
    petri(gen, state, half) {
      const own = state.uOwn;
      const { big, gap, shift, n, s } = GenBio.dish(state);
      const out = [];
      const from = Math.floor((-half[0] - big - shift) / gap);
      const to = Math.ceil((half[0] + big - shift) / gap);
      const count = Math.round(9 + 42 * gen.density);
      for (let d = from; d <= to; d++) {
        const mid = d * gap + shift;
        if (Math.abs(mid) > half[0] + big) continue;
        const dish = n + d;
        const old = 0.35 + (d < 0 ? GenBio.DISH : d > 0 ? 0 : s); // (steps it has been growing)
        const h = (i, m) => GenBio.hash(own + dish * 31, i, m);
        const drawn = gen.density > 0.62 || h(0, 40) > 0.6; // a loop drawn over the jelly, or drops anywhere
        for (let i = 0; i < count && out.length < GenBio.MOST; i++) {
          let [x, y] = [0, 0];
          if (drawn && i % 4) {
            const k = i / count;
            const line = Math.floor(k * 7);
            const along = (k * 7 - line) * 2 - 1;
            [x, y] = [
              along * 0.78 * (line % 2 ? 1 : -1),
              0.72 - line * 0.24 + 0.07 * along + 0.05 * (h(i, 2) - 0.5),
            ];
            if (Math.hypot(x, y) > 0.84) continue;
          } else {
            const a = 2 * Math.PI * h(i, 1);
            const far = 0.84 * Math.sqrt(h(i, 2));
            [x, y] = [far * Math.cos(a), far * Math.sin(a)];
          }
          const since = old - 5 * h(i, 3) * h(i, 3) - 0.1;
          if (since <= 0) continue;
          const most =
            (drawn ? 0.03 + 0.09 * h(i, 4) ** 2 : 0.05 + 0.2 * h(i, 4) ** 2.5) * (0.7 + 0.6 * gen.amount);
          const r = big * most * (1 - Math.exp(-since * 0.55)) * (1 + 0.14 * state.uSwell * h(i, 5));
          out.push({
            x: mid + x * big,
            y: y * big,
            a: 6.3 * h(i, 6) + state.uStir * 0.12 * (h(i, 7) - 0.5),
            h: 0,
            r,
            pinch: 0,
            lit: 1,
            age: since,
            hash: h(i, 8),
            more: h(i, 9),
            reach: r * 1.35,
            id: dish * 100 + i,
          });
        }
      }
      return out;
    },
  },

  DISH: 9, // steps a dish takes, the last one the way to the next
  dish(state) {
    const n = Math.floor(state.steps / this.DISH);
    const s = state.steps - n * this.DISH;
    const big = 0.46 * state.uClose;
    const gap = big * 2.16;
    return { n, s, big, gap, shift: -gap * this.ease(s - this.DISH + 1) };
  },

  /* a colony through its generations, then into one of its cells */
  dividing(gen, state, [hw, hh], rounds, h0, salt) {
    const cycle = Math.floor(state.steps / (rounds + 1));
    const s = state.steps - cycle * (rounds + 1);
    const seed = state.uOwn * 131 + salt + (((cycle % 3) + 3) % 3) * 17;
    const colony = this.keep(`colony ${seed} ${rounds} ${h0}`, () => this.colony(seed, rounds, h0));
    const { cells, reach } = this.colonyAt(colony, Math.min(s, rounds));
    // the view: it backs off as they multiply, until they fill it from corner to corner
    const wide = Math.hypot(hw, hh);
    const fit = (g, out) => {
      const k = this.ease(g / rounds);
      return ((0.44 + (0.95 * wide - 0.44) * k) / (out + (salt ? 0.55 : 1.4) * (1 - k))) * state.uClose;
    };
    const dive = this.ease(s - rounds);
    const [from, to] = [fit(rounds, colony.reach[colony.reach.length - 1]), fit(0, colony.reach[0])];
    const scale = dive ? from * (to / from) ** dive : fit(s, reach);
    const { pick } = colony;
    // the picked one goes to the middle and turns until it lies like the first
    const spin = dive * Math.atan2(Math.sin(-pick.a), Math.cos(-pick.a));
    const tilt = 0.35 + spin;
    const [c, sn] = [Math.cos(tilt), Math.sin(tilt)];
    const [ox, oy] = [pick.x * from * (1 - dive), pick.y * from * (1 - dive)];
    const [px, py] = dive ? [pick.x, pick.y] : [0, 0];
    const [c0, s0] = [Math.cos(0.35), Math.sin(0.35)];
    const mid = dive ? [ox * c0 - oy * s0, ox * s0 + oy * c0] : [0, 0];
    const stir = state.uStir * 0.09 * (0.4 + gen.amount);
    state.um = (salt ? 24 : 1.1) / scale; // micrometres across the shorter side
    return cells.map((cell) => {
      const age = dive && cell.id === pick.id ? cell.age * (1 - dive) : cell.age;
      const h = h0 + (h0 + this.R) * (salt ? this.ease((age - 0.55) / 0.45) : age);
      const [x, y] = [cell.x - px, cell.y - py];
      const hash = cell.id === 1 || cell.id === pick.id ? 0.4 : this.hash(state.uOwn, cell.id, 3 + salt);
      const swell = 1 + 0.13 * state.uSwell * (0.5 + hash);
      return {
        x: mid[0] + (x * c - y * sn) * scale,
        y: mid[1] + (x * sn + y * c) * scale,
        a: cell.a + tilt + stir * Math.sin(state.uTime * 5 + cell.id * 2.4),
        h: h * scale,
        r: this.R * scale * swell * 0.96,
        pinch: this.ease((age - 0.6) / 0.4),
        lit: cell.id === pick.id ? 1 : 1 - this.ease(dive * 1.7),
        age,
        hash,
        more: 0,
        reach: (h + this.R) * scale * swell,
        id: cell.id,
      };
    });
  },

  /* ── branches: mould from the middle, veins from a midrib ── */

  BRANCH: 640, //  its texture's side; it covers -1…1 each way
  NEAR: 0.05, //  how far from a branch it still says how far
  /* Growing towards food scattered about: every tip goes to what is nearest, what is reached is gone. → { data } */
  branches(seed, kind, density) {
    const random = seededRandom(seed);
    const veins = kind === 'veins';
    const food = [];
    const many = Math.round(500 + 1300 * density);
    for (let i = 0; i < many; i++) {
      const [x, y] = [random() * 2 - 1, random() * 2 - 1];
      if (veins || Math.hypot(x, y) < 0.99) food.push({ x, y, near: 0, far: Infinity });
    }
    const step = 0.02;
    const kill = veins ? 0.034 : 0.028;
    const nodes = [];
    const add = (x, y, from, at, bare = false) => {
      nodes.push({ x, y, from, at, wide: 0, last: true });
      if (from >= 0) nodes[from].last = false;
      if (bare) return; // nothing grows out of it there
      const n = nodes.length - 1;
      for (const one of food) {
        const far = (one.x - x) ** 2 + (one.y - y) ** 2;
        if (far < one.far) ((one.far = far), (one.near = n));
      }
    };
    if (veins) {
      // the midrib, a little bent
      const bend = random() * 0.3 - 0.15;
      for (let i = 0; i <= 2 / step; i++) {
        const x = -1 + i * step;
        add(x, bend * Math.sin((x + 1) * 1.6) - bend * 0.5, i - 1, i * 0.35, i % 9 !== 4);
      }
    } else for (let i = 0; i < 6; i++) add(0.012 * Math.cos(i), 0.012 * Math.sin(i), i ? 0 : -1, 0);
    const first = nodes.length;
    let turn = 1;
    for (; turn < 160 && food.length && nodes.length < 5200; turn++) {
      const pull = new Map();
      for (const one of food) {
        const node = nodes[one.near];
        if (veins && node.at > turn) continue; // the rib isn't that far yet
        if (one.far > (veins ? 0.5 : 0.25)) continue;
        const far = Math.sqrt(one.far) || 1;
        const sum = pull.get(one.near) || [0, 0];
        sum[0] += (one.x - node.x) / far;
        sum[1] += (one.y - node.y) / far;
        pull.set(one.near, sum);
      }
      if (!pull.size && turn > 80) break;
      for (const [n, [x, y]] of pull) {
        const a = Math.atan2(y, x) + (random() - 0.5) * (veins ? 0.35 : 1.1);
        add(nodes[n].x + step * Math.cos(a), nodes[n].y + step * Math.sin(a), n, turn);
      }
      for (let i = food.length - 1; i >= 0; i--)
        if (food[i].far < kill * kill) ((food[i] = food[food.length - 1]), food.pop());
    }
    // the more a branch feeds, the wider it is
    for (let i = nodes.length - 1; i > 0; i--) {
      const node = nodes[i];
      node.wide += node.last ? 1 : 0;
      if (node.from >= 0) nodes[node.from].wide += node.wide;
    }
    const most = nodes.reduce((a, node) => Math.max(a, node.wide), 1);
    const size = this.BRANCH;
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < data.length; i += 4) ((data[i] = 255), (data[i + 1] = 255));
    const edge = new Float32Array(size * size).fill(Infinity); // how far from the nearest one's side
    const reach = (this.NEAR * size) / 2;
    const px = (v) => ((v + 1) / 2) * size - 0.5;
    nodes.forEach((node, i) => {
      if (node.from < 0 || (i < first && !veins)) return;
      const from = nodes[node.from];
      const [ax, ay, bx, by] = [px(from.x), px(from.y), px(node.x), px(node.y)];
      const [dx, dy] = [bx - ax, by - ay];
      const long = dx * dx + dy * dy || 1;
      const share = (node.wide / most) ** 0.38;
      const side = (size / 2) * (veins ? 0.013 * share * share : 0.017 * share); // (as the shaders draw it)
      const tip = node.last ? 255 : 0;
      const [x0, x1] = [
        Math.max(0, Math.floor(Math.min(ax, bx) - reach)),
        Math.min(size - 1, Math.max(ax, bx) + reach),
      ];
      const [y0, y1] = [
        Math.max(0, Math.floor(Math.min(ay, by) - reach)),
        Math.min(size - 1, Math.max(ay, by) + reach),
      ];
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const u = clamp(((x - ax) * dx + (y - ay) * dy) / long, 0, 1);
          const [ex, ey] = [x - ax - dx * u, y - ay - dy * u];
          const far = ex * ex + ey * ey;
          if (far >= reach * reach) continue;
          const d = Math.sqrt(far);
          const n = y * size + x;
          if (d - side >= edge[n]) continue;
          edge[n] = d - side;
          const k = n * 4;
          data[k] = (d / reach) * 255;
          data[k + 1] = Math.min(254, (254 * (from.at + (node.at - from.at) * u)) / turn);
          data[k + 2] = 255 * share;
          data[k + 3] = tip * u;
        }
    });
    return { data };
  },

  BRANCHING: 8, // steps it takes: out, a moment's rest, gone again from where it began
  branchesNow(gen, state, kind) {
    const n = Math.floor(state.steps / this.BRANCHING);
    const s = state.steps - n * this.BRANCHING;
    const seed = state.uOwn * 97 + (((n % 3) + 3) % 3) * 13 + (kind === 'veins' ? 5 : 0);
    const density = Math.round(gen.density * 10) / 10;
    const grown = this.keep(`${kind} ${seed} ${density}`, () => this.branches(seed, kind, density));
    return {
      grown,
      head: 0.06 + 1.1 * clamp(s / 5.6, 0, 1) ** 0.85,
      tail: 1.2 * this.ease((s - 6.6) / 1.4) - 0.05,
    };
  },

  /* ── into the shader ── */

  textures: null, // { gl, bodies, tiles }: this frame's
  data: null,

  bind(gl, u, name, gen, state, w, h) {
    const short = Math.min(w, h);
    const half = [w / short / 2, h / short / 2];
    if (u.uDish) {
      const { big, gap, shift } = this.dish(state);
      gl.uniform3f(u.uDish, shift, gap, big);
    }
    if (u.uBranches) this.bindBranches(gl, u, name, gen, state, half);
    if (u.uBodies) this.bindBodies(gl, u, this.BODIES[name](gen, state, half), gen, state, half);
  },

  bindBranches(gl, u, name, gen, state, half) {
    const { grown, head, tail } = this.branchesNow(gen, state, name);
    gl.activeTexture(gl.TEXTURE5);
    if (grown.gl !== gl) {
      grown.gl = gl;
      grown.texture = Generators.texture(gl, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      const size = this.BRANCH;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, grown.data);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    } else gl.bindTexture(gl.TEXTURE_2D, grown.texture);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u.uBranches, 5);
    // veins fill the picture, a mould only its shorter side (and a bit)
    const size = name === 'veins' ? Math.max(...half) : 0.5 + 0.35 * (Math.max(...half) - 0.5);
    Generators.set(gl, u, { uHead: head, uTail: tail, uSize: size * 1.04 * state.uClose, uNear: this.NEAR });
  },

  bindBodies(gl, u, bodies, gen, state, half) {
    const { MOST, TILES, PER_TILE } = this;
    if (!this.textures || this.textures.gl !== gl) {
      if (!gl.getExtension('OES_texture_float')) return;
      const texture = () => Generators.texture(gl, gl.NEAREST);
      this.textures = { gl, bodies: texture(), tiles: texture() };
      this.data ||= {
        bodies: new Float32Array(MOST * 4 * 4),
        tiles: new Float32Array(TILES * 2 * TILES * 4),
      };
    }
    const tile = (2 * Math.max(...half)) / TILES;
    const margin = 0.02 + 0.09 * gen.glow;
    const seen = bodies
      .filter((b) => Math.abs(b.x) < half[0] + b.reach + margin && Math.abs(b.y) < half[1] + b.reach + margin)
      .slice(0, MOST);
    const flat = this.data.bodies;
    const lists = Array.from({ length: TILES * TILES }, () => []);
    const place = (v) => Math.floor(v / tile + TILES / 2);
    // a hit lights up one in four or so, and always one
    const luck = bodies.map((b) => this.hash(state.uFlashed, b.id, 9)).sort((a, b) => b - a);
    const lucky = luck[Math.floor(luck.length * 0.26)];
    seen.forEach((b, i) => {
      const flash = this.hash(state.uFlashed, b.id, 9) >= lucky ? state.uFlash : 0;
      flat.set([b.x, b.y, Math.cos(b.a), Math.sin(b.a)], i * 4);
      flat.set([b.h, b.r, b.pinch, b.lit], (MOST + i) * 4);
      flat.set([b.hash, b.age, b.more, flash], (MOST * 2 + i) * 4);
      const reach = b.reach + margin;
      const corner = tile * 0.71;
      for (let y = Math.max(0, place(b.y - reach)); y <= Math.min(TILES - 1, place(b.y + reach)); y++)
        for (let x = Math.max(0, place(b.x - reach)); x <= Math.min(TILES - 1, place(b.x + reach)); x++) {
          const [mx, my] = [(x + 0.5 - TILES / 2) * tile - b.x, (y + 0.5 - TILES / 2) * tile - b.y];
          const far = Math.hypot(mx, my) - b.reach;
          if (far < margin + corner) lists[y * TILES + x].push([b.z === undefined ? far : -b.z, i]);
        }
    });
    const tiles = this.data.tiles.fill(-1);
    lists.forEach((list, i) => {
      if (list.length > PER_TILE) list.sort((a, b) => a[0] - b[0]).length = PER_TILE;
      list.forEach(([, body], k) => (tiles[i * 8 + k] = body));
    });
    const send = (unit, texture, w, h, data) => {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.FLOAT, data);
    };
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    send(gl.TEXTURE5, this.textures.bodies, MOST, 4, flat);
    send(gl.TEXTURE6, this.textures.tiles, TILES * 2, TILES, tiles);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u.uBodies, 5);
    gl.uniform1i(u.uTiles, 6);
    gl.uniform1f(u.uTile, tile);
  },

  /* ── over it: the scale bar, the callouts ── */

  /* micrometres across the picture's shorter side */
  across(name, state) {
    if (state.um) return state.um;
    const um = { swimmers: 38, blood: 78, petri: 98000, mould: 24000, leafcells: 190, stem: 2600 };
    Object.assign(um, { stomata: 240, veins: 9000, diatoms: 130, pollen: 95 });
    return um[name] / state.uClose;
  },
  length(um) {
    if (um >= 1000) return `${Number((um / 1000).toPrecision(2))} MM`;
    return um >= 1 ? `${Number(um.toPrecision(2))} UM` : `${Math.round(um * 1000)} NM`;
  },

  /* what is called out: up to `most` bodies, the same ones for as long as they are there */
  marked(name, gen, state, half, most) {
    if (!this.BODIES[name] || gen.mirror !== 'off') return [];
    const turn = Math.floor(state.steps / 2);
    return this.BODIES[name](gen, state, half)
      .filter((b) => b.lit > 0.7 && Math.abs(b.x) < half[0] * 0.72 && Math.abs(b.y) < half[1] * 0.7)
      .filter((b) => b.r > 0.012)
      .map((b) => [this.hash(state.uOwn + 50, b.id, name === 'swimmers' || name === 'blood' ? turn : 0), b])
      .sort((a, b) => a[0] - b[0])
      .slice(0, most)
      .map(([, b]) => b);
  },

  over(ctx, rect, gen, state) {
    if (gen.readout === 'off') return;
    GenMaps.loadFont();
    if (GenMaps.font !== 'ready' || state.uBlack || state.uWhite > 0.5) return;
    const { x, y, w, h } = rect;
    const short = Math.min(w, h);
    if (short < 70) return;
    const name = Object.keys(GEN_BIO)[state.uPattern];
    const half = [w / short / 2, h / short / 2];
    const t = clamp(short * 0.034, 10, 60);
    const stops = GenShapes.stops(gen);
    const css = (at) => `rgb(${stops.slice(at * 3, at * 3 + 3).map((v) => Math.round(v * 255))})`;
    const flip = state.uInvert > 0;
    // the end of the palette that stands out from the background
    const light = ([r, g, b]) => 0.3 * r + 0.6 * g + 0.1 * b;
    const back = light(GenShapes.rgb(gen.back));
    const far = (at) => Math.abs(light(stops.slice(at * 3, at * 3 + 3)) - back);
    const ink = css(far(0) > far(3) ? 0 : 3);
    const paper = flip ? ink : gen.back;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    const pen = new MapPen(ctx, flip ? gen.back : ink, paper, t, state);
    if (this.BODIES[name] && !state.um) this.BODIES[name](gen, state, half); // (a colony says how big it is)
    if (gen.readout === 'full' && short >= 200) {
      const marks = this.marked(name, gen, state, half, short >= 480 ? 3 : 1);
      if (!state.um) state.um = this.across(name, state);
      for (const b of marks) this.callout(pen, rect, short, name, state, b);
    }
    this.scale(pen, rect, short, this.across(name, state));
    ctx.restore();
  },

  callout(pen, rect, short, name, state, b) {
    const { ctx, t } = pen;
    const [x, y] = [rect.x + rect.w / 2 + b.x * short, rect.y + rect.h / 2 - b.y * short];
    const box = (along) => Math.max(t * 0.6, (Math.abs(along) * b.h + b.r) * short * 1.15);
    const [rx, r] = [box(Math.cos(b.a)), box(Math.sin(b.a))];
    const c = Math.min(rx, r) * 0.4;
    ctx.strokeStyle = pen.ink;
    ctx.lineWidth = Math.max(1, t * 0.07);
    ctx.beginPath();
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      ctx.moveTo(x + sx * rx, y + sy * (r - c));
      ctx.lineTo(x + sx * rx, y + sy * r);
      ctx.lineTo(x + sx * (rx - c), y + sy * r);
    }
    ctx.stroke();
    const number = String(1 + (Math.floor(b.id) % 998)).padStart(3, '0');
    const percent = Math.round(Math.min(1, b.age) * 100);
    const words = {
      bacteria: b.pinch > 0.02 ? `DIVIDING ${percent}%` : `CELL ${number}`,
      mitosis: this.phase(b.age),
      petri: `COLONY ${number}`,
      blood: b.more ? 'WHITE CELL' : `RED CELL ${number}`,
      swimmers: `TRACK ${number}`,
    }[name];
    const size = this.length(2 * (b.h + b.r) * state.um);
    const wide = Math.max(pen.width(words), pen.width(size));
    const right = x + rx + t * 0.4 + wide < rect.x + rect.w - t * 0.5;
    const at = right ? x + rx + t * 0.4 : x - rx - t * 0.4 - wide;
    pen.back(at - t * 0.15, y - r, wide + t * 0.3, t * 1.85);
    pen.text(words, at, y - r);
    pen.text(size, at, y - r + t * 0.88);
  },

  /* where in its life a cell is */
  phase(age) {
    const names = [
      [0.4, 'INTERPHASE'],
      [0.52, 'PROPHASE'],
      [0.66, 'METAPHASE'],
      [0.84, 'ANAPHASE'],
    ];
    return (names.find(([until]) => age < until) || [0, 'TELOPHASE'])[1];
  },

  /* a bar as long as a round number, and the magnification */
  scale(pen, rect, short, um) {
    const { t } = pen;
    const room = Math.min(0.3 * short, rect.w * 0.35);
    const most = (um * room) / short;
    const ten = 10 ** Math.floor(Math.log10(most));
    const long = [5, 2, 1].map((k) => k * ten).find((one) => one <= most) || ten;
    const wide = (long / um) * short;
    const small = short < 200;
    const [x, y] = [rect.x + t * 0.9, rect.y + rect.h - t * 0.9];
    const thick = Math.max(1, t * 0.09);
    const label = this.length(long);
    const times = Number((1e5 / um).toPrecision(2)); // (as printed 10 cm high)
    const line = small
      ? label
      : `${label}   X${times >= 10 ? Math.round(times).toLocaleString('en-US') : times}`;
    pen.back(x - t * 0.3, y - t * 1.35, Math.max(wide, pen.width(line)) + t * 0.6, t * 1.7);
    pen.fill(x, y - thick, wide, thick);
    pen.fill(x, y - t * 0.28, thick, t * 0.28);
    pen.fill(x + wide - thick, y - t * 0.28, thick, t * 0.28);
    pen.text(line, x, y - t * 1.25);
  },
};
