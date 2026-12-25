/* genangels.js: the live sources' Angels style: biblically accurate ones, meant to unsettle.
 *   throne  three feathered wheels lined with eyes turning about one big eye
 *   reach   limbs lined with eyes, spikes along both sides, closing on a far bigger eye from outside the picture
 *   iris    rings of feathers and eyes, closed like a pupil over the eye behind
 *   land    a map whose hills are eyes and wings
 *   strands bare shafts with loose hairs from behind one eye, an eye at the end of each
 *
 * Defines: GEN_ANGELS, GEN_ANGEL_INKS, GEN_STRIKES, GEN_RESTS, GEN_ANGEL_SOUND, GEN_ANGEL_DEFAULTS, GenAngels (and adds its ready-made looks to
 *          GEN_LOOKS; the shaders are in genangelshaders.js)
 *
 * It is played by the sound's hits, each by a setting that says which (GEN_SOURCES):
 *   strikeOn  the wheels are thrown out past the picture, the outer first, then the middle, then the inner
 *             (`stagger` seconds apart), and snap back tight round the eye, trembling. All eyes open wide and turn to
 *             the viewer, one of them late. That is the Burst; `strike` picks others (GEN_STRIKES, STRIKES).
 *             Reach: the limbs lash in at the eye, one after another within `stagger`, tear it open and recoil.
 *             The Feather iris bursts open; Under the land throws its wings open and ripples; Strands are whipped straight.
 *   turnOn    the wheels turn a notch, each its own way; the limbs and strands swing over to the other side,
 *             the iris' rings twist, three of the land's buried eyes wake
 *   gazeOn    the eyes jump to look somewhere else
 *   tenseOn   loudness: the eyes open further, feathers and wheels shiver
 *
 * All of it is a function of the latest hits' ages (`Generators.recent`) and the time, never counted up, so a render
 * matches the preview. With nothing to listen to (Generators.silent) the wheels turn evenly, the limbs sway and the eyes look
 * about by themselves; nothing strikes.
 *
 * Eyelids get thinner as an eye opens (LID in the shader): wide open there is next to nothing left of them.
 */
'use strict';

/* the order is the shaders' pattern number: add new ones at the end */
const GEN_ANGELS = {
  throne: 'Throne',
  reach: 'Reach',
  iris: 'Feather iris',
  land: 'Under the land',
  strands: 'Strands',
};
/* how it's drawn; the order is the shaders' uInk */
const GEN_ANGEL_INKS = { dither: 'Dither', engraved: 'Etched', smooth: 'Smooth' };
/* what a strike does to the Throne (GenAngels.STRIKES); 'mix' shuffles all the others */
const GEN_STRIKES = {
  burst: 'Burst',
  clench: 'Clench',
  lunge: 'Lunge',
  tumble: 'Tumble',
  halo: 'Halo',
  slash: 'Slash',
  bristle: 'Bristle',
  judder: 'Judder',
  mix: 'Another each hit',
};
/* the angles the Throne's wheels stand at between strikes (GenAngels.stands) */
const GEN_RESTS = { fixed: 'Always the same', own: 'Its own', strike: 'New after each strike' };
/* what the sound does, each by a GEN_SOURCES name */
const GEN_ANGEL_SOUND = {
  strikeOn: 'Strikes on',
  turnOn: 'Turns on',
  gazeOn: 'Looks on',
  tenseOn: 'Tenses with',
};

const GEN_ANGEL_DEFAULTS = {
  angel: 'throne', // a GEN_ANGELS name
  ink: 'dither', //   a GEN_ANGEL_INKS name
  grain: 0.4, //      0–1: how big the dots are, or how far apart the lines
  strike: 'burst', // a GEN_STRIKES name (Throne)
  rest: 'fixed', //   a GEN_RESTS name (Throne)
  strikeOn: 'bass',
  turnOn: 'mid',
  gazeOn: 'high',
  tenseOn: 'bass',
  stagger: 0.09, //   seconds between one wheel's strike and the next's, or that the limbs' are spread over
};
Object.assign(GEN_LOOK_BASE, GEN_ANGEL_DEFAULTS);

Object.assign(GEN_LOOKS, {
  throne: ['Throne', { style: 'angels', rest: 'strike', colour: '#f0f0ec' }],
  thronegold: [
    'Throne, etched',
    {
      style: 'angels',
      rest: 'strike',
      ink: 'engraved',
      palette: 'two',
      colour: '#a8864a',
      colour2: '#fff3d0',
      back: '#070503',
    },
  ],
  throneblood: [
    'Throne, blood',
    {
      style: 'angels',
      rest: 'strike',
      palette: 'two',
      colour: '#a3101c',
      colour2: '#ffd9c8',
      back: '#050001',
      glow: 0.6,
    },
  ],
  thronemix: [
    'Throne, restless',
    { style: 'angels', rest: 'strike', strike: 'mix', ink: 'smooth', colour: '#d8d8d2', back: '#030303' },
  ],
  throneblocks: [
    'Throne in blocks',
    { style: 'angels', rest: 'strike', finish: 'ascii', chars: 'blocks', rows: 90, colour: '#e8ece4' },
  ],
  reach: ['Reach', { style: 'angels', angel: 'reach', colour: '#f0f0ec' }],
  reachpale: [
    'Reach, pale',
    { style: 'angels', angel: 'reach', ink: 'smooth', colour: '#c3cbbd', back: '#060806', glow: 0.5 },
  ],
  reachgold: [
    'Reach, etched',
    {
      style: 'angels',
      angel: 'reach',
      ink: 'engraved',
      palette: 'two',
      colour: '#a8864a',
      colour2: '#fff3d0',
      back: '#070503',
    },
  ],
  reachblood: [
    'Reach, blood',
    {
      style: 'angels',
      angel: 'reach',
      palette: 'two',
      colour: '#a3101c',
      colour2: '#ffd9c8',
      back: '#050001',
      glow: 0.6,
    },
  ],
  iris: ['Feather iris', { style: 'angels', angel: 'iris', colour: '#ff3420', back: '#040000' }],
  irisash: [
    'Feather iris, ash',
    { style: 'angels', angel: 'iris', ink: 'smooth', colour: '#d8d8d2', back: '#030303' },
  ],
  irisgold: [
    'Feather iris, etched',
    {
      style: 'angels',
      angel: 'iris',
      ink: 'engraved',
      palette: 'two',
      colour: '#a8864a',
      colour2: '#fff3d0',
      back: '#070503',
    },
  ],
  land: ['Under the land', { style: 'angels', angel: 'land', ink: 'engraved', colour: '#f0f0ec' }],
  landrelief: [
    'Under the land, relief',
    { style: 'angels', angel: 'land', ink: 'smooth', colour: '#cfd2c6', back: '#050605' },
  ],
  landdots: ['Under the land, dots', { style: 'angels', angel: 'land', colour: '#ff3420', back: '#040000' }],
  strands: ['Strands', { style: 'angels', angel: 'strands', ink: 'engraved', colour: '#f0f0ec' }],
  strandssmooth: [
    'Strands, pale',
    { style: 'angels', angel: 'strands', ink: 'smooth', colour: '#c3cbbd', back: '#060806' },
  ],
  strandsdots: ['Strands, dots', { style: 'angels', angel: 'strands', colour: '#f0f0ec' }],
});

const GenAngels = {
  normalise(out, pick) {
    out.angel = pick(out.angel, GEN_ANGELS, 'throne');
    out.ink = pick(out.ink, GEN_ANGEL_INKS, 'dither');
    out.strike = pick(out.strike, GEN_STRIKES, 'burst');
    out.rest = pick(out.rest, GEN_RESTS, 'fixed');
    for (const key of Object.keys(GEN_ANGEL_SOUND)) out[key] = pick(out[key], GEN_SOURCES, 'off');
    out.grain = clamp(Number(out.grain) || 0, 0, 1);
    out.stagger = clamp(Number(out.stagger) || 0, 0, 0.3);
  },

  /* ── movement: functions of the seconds since a hit ── */

  ease(x) {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  },
  /* A strike: out to 1 in 0.06 s, held, then back past where it was (below 0: drawn in tight), which lets go slowly */
  OUT: 0.06,
  HELD: 0.1,
  BACK: 0.3,
  blow(s) {
    const { OUT, HELD, BACK } = this;
    if (!(s >= 0)) return 0;
    if (s < OUT) return 1 - (1 - s / OUT) ** 3;
    if (s < OUT + HELD) return 1 - (0.06 * (s - OUT)) / HELD;
    if (s < OUT + HELD + BACK) return 0.94 - 1.26 * this.ease((s - OUT - HELD) / BACK);
    return -0.32 * Math.exp(-(s - OUT - HELD - BACK) * 3.2);
  },
  /* …`late` seconds after the hits (their ages, the newest first): a new one takes over from where the last had it */
  strike(ages, late) {
    const [s, before] = ages.map((age) => age - late).filter((age) => age >= 0);
    if (s === undefined) return 0;
    const now = this.blow(s);
    if (before === undefined || s >= 0.05) return now;
    const old = this.blow(before);
    return old + (now - old) * (s / 0.05);
  },
  /* up in `up` seconds, then falling: how far something is opened by the hits */
  opened(ages, late, up, down) {
    let most = 0;
    for (const age of ages) {
      const s = age - late;
      if (s > 0) most = Math.max(most, Math.min(1, s / up) * Math.exp(-Math.max(0, s - up) / down));
    }
    return most;
  },
  /* notches gone by: the hit's number, reached with a little overshoot */
  notch(hit, late) {
    if (!hit) return 0;
    const s = hit.since - late;
    if (s < 0) return hit.index - 1;
    const k = Math.min(1, s / 0.13);
    const rings = 0.12 * Math.sin(Math.min(1, s / 0.4) * Math.PI * 3) * Math.exp(-s * 9);
    return hit.index - (1 - k) ** 3 + rings;
  },

  /* a turn in space → its 3 × 3 matrix, a column after another: about z, then x, then y */
  turned(ax, ay, az) {
    const [a, b, c, d, e, f] = [ax, ay, az].flatMap((v) => [Math.cos(v), Math.sin(v)]);
    return [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ].flatMap(([x, y, z]) => {
      [x, y] = [x * e - y * f, x * f + y * e];
      [y, z] = [y * a - z * b, y * b + z * a];
      return [x * c + z * d, y, -x * d + z * c];
    });
  },

  /* ── what the style adds to Generators.state ── */

  state(gen, project, now, time, beat, vary, u) {
    const hits = (source, count, within = 12) =>
      source === 'off' || u.silent
        ? []
        : Generators.recent(project, now, source, beat, count, within).map(({ index, since }) => ({
            index: (index + vary.beats) % 9973,
            since,
          }));
    const strong = u.silent ? 0 : gen.punch / 0.6;
    const strikes = hits(gen.strikeOn, 3);
    const ages = strikes.map(({ since }) => since);
    // (a turn is held till the next, however long ago)
    const last = gen.turnOn === 'off' || u.silent ? null : Sound.lastHit(project, now, gen.turnOn, beat);
    const notch = last && { index: last.index + vary.beats, since: Math.max(0, now - last.time) };
    const [jump] = hits(gen.gazeOn, 1);
    const [tensed] = hits(gen.tenseOn, 1);
    const loud = { bass: u.uBass, mid: u.uMid, high: u.uHigh }[gen.tenseOn];
    const tense =
      gen.tenseOn === 'off' || u.silent
        ? 0
        : Math.min(1, loud === undefined ? (tensed ? Math.exp(-tensed.since / 0.3) : 0) : loud) * strong;
    u.uTense = tense;
    u.uJump = jump ? jump.index : 0;
    u.uJumped = jump ? jump.since : 9;
    u.uStare = ages.length && strong > 0 ? ages[0] : 9;
    u.uInk = Object.keys(GEN_ANGEL_INKS).indexOf(gen.ink);
    u.uClose = 0.55 + gen.zoom;
    u.uGrain = gen.grain;
    const drawn = GenWeave.on(gen) ? GenWeave : this;
    u.angel = drawn[drawn === this ? gen.angel.toUpperCase() : 'state'](gen, u, {
      ages,
      kinds: strikes.map(({ index }) => this.strikeOf(gen, index)),
      settled: gen.rest === 'strike' ? hits(gen.strikeOn, 6, 3600) : [],
      unhit: gen.rest === 'strike' ? (vary.beats % 9973) - 1 : 0, // (the pose before the first of them)
      notch,
      woke: hits(gen.turnOn, 3),
      strong,
      tense,
      t: time * gen.speed + vary.time,
      own: u.uOwn,
    });
    u.uOpened = u.angel.opened;
    u.uWoken = u.angel.woken;
    u.uPuff = u.angel.puff;
  },

  /* The Throne's wheels, the outer first. Lengths are shares of the picture's shorter side. → { turns: a matrix each,
     rings: [radius, width along the axis, depth, the feathers' length] each, more: [eyes, spin, how open, pupil] each… } */
  WHEELS: [
    { r: 0.463, wide: 0.0815, deep: 0.0778, eyes: 34, plumes: 0.139, far: 0.62, notch: 0.19 },
    { r: 0.324, wide: 0.0722, deep: 0.0667, eyes: 26, plumes: 0.0889, far: 0.72, notch: -0.26 },
    { r: 0.209, wide: 0.0556, deep: 0.0537, eyes: 20, plumes: 0.0407, far: 0.85, notch: 0.36 },
  ],

  /* Which strike a hit is: with 'mix' all of them in a shuffled order, then in another, never the same twice running */
  strikeOf(gen, index) {
    if (gen.strike !== 'mix') return gen.strike;
    const all = Object.keys(this.STRIKES);
    const round = Math.floor(index / all.length);
    const inRound = (n) => shuffled(all, (gen.seed * 31 + n * 7919) >>> 0);
    const order = inRound(round);
    if (inRound(round - 1).at(-1) === order[0]) [order[0], order[1]] = [order[1], order[0]];
    return order[index - round * all.length];
  },

  /* up to 1 in `up` seconds, held for `held`, back past 0 by `past` in `back`, which lets go slowly */
  thrown(s, up, held, back, past = 0) {
    if (!(s > 0)) return 0;
    if (s < up) return 1 - (1 - s / up) ** 3;
    s -= up + held;
    if (s < 0) return 1;
    return s < back ? 1 - (1 + past) * this.ease(s / back) : -past * Math.exp(-(s - back) * 3.2);
  },

  /* The Throne's strikes: what each does to wheel k (0 the outer), s seconds after it reached it. What it gives is added to
     the wheel at rest (all 0 before the hit and long after it):
       blow    how far it is thrown out (`blow`: what the Burst is made of; below 0 drawn in tight)
       size    its radius, plumes the feathers' length, fat its band: shares more
       tilt    [x, y] turns, on top of how it stands; face: 0–1, how far it is turned flat to the viewer (`edge`: to
               stand on edge instead, as a line at that angle, moving on by `sweep`)
       spin    round its own axis
       shut    0–1, its eyes closed
       puff, lids   (the inner wheel's count) the big eye: how much bigger, how far shut
     `wait` is how long after the hit the eyes are torn open. */
  STRIKES: {
    // out past the picture and back in tight
    burst: { wait: 0, move: (at, s) => ({ blow: at.blow(s) }) },
    // slammed shut round the eye like a cage, bristling, every eye closed; then sprung open
    clench: {
      wait: 0.3,
      move(at, s, k) {
        const e = at.thrown(s, 0.06, 0.26, 0.13, 0.42);
        return {
          size: -[0.5, 0.42, 0.26][k] * e,
          plumes: 1.1 * Math.max(0, e),
          fat: 0.12 * Math.max(0, e),
          shut: at.thrown(s, 0.05, 0.24, 0.05),
          puff: -0.22 * e,
          lids: at.thrown(s, 0.05, 0.22, 0.05),
        };
      },
    },
    // the eye comes at you, the wheels swelling past on all sides
    lunge: {
      wait: 0,
      move(at, s, k) {
        const e = at.thrown(s, 0.09, 0.14, 0.5, 0.12);
        return {
          size: [1.25, 1.2, 1.5][k] * e,
          fat: 0.9 * e,
          plumes: 0.9 * e,
          face: 0.75 * Math.max(0, e),
          puff: 2.4 * e,
        };
      },
    },
    // each flung right over, a whole turn or two, about an axis of its own
    tumble: {
      wait: 0.05,
      move(at, s, k) {
        const left = s > 0 ? -2 * Math.PI * Math.max(0, 1 - s / (0.8 + 0.15 * k)) ** 2.6 : 0;
        const e = at.thrown(s, 0.07, 0.12, 0.55, 0.1);
        return {
          tilt: [
            [left, 0],
            [0, -left],
            [-2 * left, left],
          ][k],
          size: [0.22, 0.2, 0.24][k] * e,
          plumes: 0.5 * e,
        };
      },
    },
    // locked flat to the viewer, one in the other, and held there without a tremble; then let fall
    halo: {
      wait: 0.02,
      move(at, s, k) {
        const e = at.thrown(s, 0.07, 0.42, 0.45, 0.06);
        return {
          face: clamp(e, 0, 1),
          size: [-0.2, -0.17, -0.06][k] * e,
          plumes: [0.1, -0.1, 0.1][k] * e,
          spin: [0.5, -0.7, 0.9][k] * at.thrown(s, 0.05, 0.44, 0.5),
          puff: 0.12 * e,
        };
      },
    },
    // on edge, blades across the picture that sweep over the eye
    slash: {
      wait: 0.04,
      move(at, s, k) {
        const e = at.thrown(s, 0.055, 0.2, 0.4, 0.1);
        return {
          face: clamp(e, 0, 1),
          edge: [0.62, -0.7, 1.75][k],
          sweep: [-0.5, 0.55, 0.6][k] * at.ease(s / 0.42),
          size: [0.75, 0.95, 1.3][k] * e,
          plumes: 0.5 * Math.max(0, e),
        };
      },
    },
    // the feathers shoot out as spines, the wheels stay where they are, eyes narrowed; then all of them open
    bristle: {
      wait: 0.36,
      move(at, s, k) {
        const e = at.thrown(s, 0.05, 0.32, 0.35, 0.25);
        return {
          plumes: [2.6, 2.9, 4.2][k] * e,
          size: -0.1 * e,
          fat: -0.18 * e,
          shut: 0.75 * at.thrown(s, 0.05, 0.3, 0.06),
          puff: -0.1 * e,
          lids: 0.7 * at.thrown(s, 0.05, 0.28, 0.06),
        };
      },
    },
    // out in three jerks, a notch round with each, and dropped back
    judder: {
      wait: 0.02,
      move(at, s, k) {
        const jerk = (n) => at.thrown(s - n * 0.11, 0.028, 0.34 - n * 0.11, 0.22, 0.1);
        const e = (jerk(0) + jerk(1) + jerk(2)) / 3;
        const way = k % 2 ? -1 : 1;
        return {
          size: [0.62, 0.7, 0.8][k] * e,
          tilt: [0.5 * way * (jerk(0) - jerk(1) + 0.6 * jerk(2)), 0.55 * way * (jerk(1) - jerk(2))],
          spin: 0.5 * way * e,
          plumes: 0.6 * e,
          fat: 0.2 * e,
          puff: 0.25 * e,
        };
      },
    },
  },

  /* The nth way the wheels can stand: [x, y] turns each. They lean 35° to 70° from facing the viewer, each to another
     side, so none hides the eye for long and no two lie in one plane. */
  pose(own, n) {
    const chance = (salt) => {
      const x = Math.sin((n + 1) * 12.9898 + salt * 78.233 + own * 3.7) * 43758.5453;
      return x - Math.floor(x);
    };
    const first = chance(1) * 2 * Math.PI;
    const way = chance(2) < 0.5 ? -1 : 1;
    return this.WHEELS.map((_, k) => {
      const side = first + way * (k * 2.1 + 0.8 * (chance(3 + k) - 0.5));
      const lean = [0.62, 0.78, 0.6][k] + 0.44 * chance(6 + k);
      return [
        Math.asin(-Math.sin(lean) * Math.sin(side)),
        Math.atan2(Math.sin(lean) * Math.cos(side), Math.cos(lean)),
      ];
    });
  },
  /* How the wheels stand between strikes, [x, y] turns each, or null for the way they always did. Each strike that reaches a
     wheel sends it on to its next pose while it is thrown about (`settled`: the latest strikes, the newest first). */
  SETTLE: 0.6,
  stands(gen, { settled, unhit, t, own }, silent) {
    if (gen.rest === 'fixed') return null;
    const sway = (stand, k) => [
      stand[0] + 0.08 * Math.sin(t * 0.32 + k * 2),
      stand[1] + 0.08 * Math.sin(t * 0.26 + k * 3 + own),
    ];
    const between = (a, b, part) => a.map((value, i) => value + (b[i] - value) * part);
    if (gen.rest === 'strike' && silent) {
      // (nothing to listen to: slowly from one to the next)
      const at = t / 14;
      const n = Math.floor(at);
      const [a, b] = [this.pose(own, n), this.pose(own, n + 1)];
      return a.map((stand, k) => sway(between(stand, b[k], this.ease((at - n) * 2 - 1)), k));
    }
    if (gen.rest === 'own' || !settled.length) return this.pose(own, unhit).map(sway);
    return this.pose(own, settled.at(-1).index - 1).map((stand, k) => {
      for (const { index, since } of [...settled].reverse()) {
        const part = this.ease((since - k * gen.stagger) / this.SETTLE);
        if (part > 0) stand = between(stand, this.pose(own, index)[k], part);
      }
      return sway(stand, k);
    });
  },

  /* What the latest strikes do to wheel k, which stands at `rest` (its turns about x and y): as `strike`, a new one takes
     over from where the last had it. `held`: how it stood before each of them, if that changes */
  struck(ages, kinds, k, stagger, strong, rest, held = []) {
    const hit = ages.map((age, i) => ({ s: age - k * stagger, i })).filter(({ s }) => s >= 0);
    if (!hit.length || !strong) return null;
    // what the ith of them does s seconds after it reached the wheel
    const moved = (i, s) => {
      const move = this.STRIKES[kinds[i]].move(this, s, k);
      const { face = 0, edge, sweep = 0, tilt = [0, 0] } = move;
      const from = held[i] || rest; // (how it stood as it was hit, so the way round is settled then)
      // (the nearest way round to flat; on edge it lies along the line of sight)
      const to = (angle, aim) => angle + Math.PI * Math.round((aim - angle) / Math.PI);
      const aims =
        edge === undefined
          ? [to(0, from[0]), to(0, from[1])]
          : [to(edge, from[0]) + sweep, to(Math.PI / 2, from[1])];
      const amount = face * Math.min(1, strong * 1.5);
      return {
        ...this.STILL,
        ...move,
        x: tilt[0] + amount * (aims[0] - rest[0]),
        y: tilt[1] + amount * (aims[1] - rest[1]),
      };
    };
    const [{ s, i }, before] = hit;
    const now = moved(i, s);
    if (!before || s >= 0.05) return now;
    const old = moved(before.i, before.s);
    const [now0, old0] = [moved(i, 1e-6), moved(before.i, before.s - s)]; // as the new one came
    const mixed = {};
    for (const key of Object.keys(this.STILL)) {
      // (a turn: the way round that was nearest then)
      const round = key === 'x' || key === 'y' ? 2 * Math.PI : 0;
      const last = old[key] + round * Math.round((now0[key] - old0[key]) / (2 * Math.PI));
      mixed[key] = last + (now[key] - last) * (s / 0.05);
    }
    return mixed;
  },

  STILL: { blow: 0, size: 0, plumes: 0, fat: 0, spin: 0, shut: 0, puff: 0, lids: 0, x: 0, y: 0 },

  THRONE(gen, u, { ages, kinds, settled = [], unhit = -1, notch, strong, tense, t, own }) {
    const slow = t * 0.16 + own;
    // (nothing to listen to: it breathes, very slowly)
    const breath = u.silent ? 0.06 * Math.sin(t * 0.5) : 0;
    const lids = u.silent ? 0.35 + 0.15 * Math.sin(t * 0.31 + own) : 0.2;
    const wave = Math.sin;
    const standing = (slow) => [
      [0.66 + 0.1 * wave(slow * 2), 0.42 + 0.06 * wave(slow), 0.4 + 0.05 * wave(own)],
      [1.02 + 0.1 * wave(slow * 1.7), 0.5 + 0.1 * wave(slow * 2.4), -0.5 + slow * 0.5],
      [-0.36 - 0.14 * wave(slow * 2), 0.78 + slow * 0.4, 0],
    ];
    const stands = standing(slow);
    const posed = this.stands(gen, { settled, unhit, t, own }, u.silent);
    if (posed) posed.forEach((stand, k) => stands[k].splice(0, 2, ...stand));
    // how they stood before each strike
    const before = ages.map((age, i) =>
      settled && settled[i]
        ? this.pose(own, settled[i].index - 1)
        : posed || standing(slow - age * 0.16 * gen.speed)
    );
    const moves = stands.map(
      (rest, k) =>
        this.struck(
          ages,
          kinds,
          k,
          gen.stagger,
          strong,
          rest.slice(0, 2),
          before.map((pose) => pose[k])
        ) || this.STILL
    );
    const struck = moves.map(({ blow }) => blow * strong + breath);
    const leans = [
      [-0.42, -0.3],
      [-0.6, -0.35],
      [0.3, -0.6],
    ];
    const turns = stands.map(([x, y, z], k) =>
      this.turned(x + leans[k][0] * struck[k] + moves[k].x, y + leans[k][1] * struck[k] + moves[k].y, z)
    );
    const [a, , c] = struck;
    // the hits as the eyes have them, which some strikes keep shut a while
    const seen = ages.map((age, i) => age - this.STRIKES[kinds[i]].wait);
    const spins = [slow, -slow, slow * 1.6];
    const many = 0.55 + 0.9 * gen.density;
    const thick = 0.7 + 1.2 * gen.width;
    const long = 0.4 + gen.amount;
    const rings = [];
    const more = [];
    this.WHEELS.forEach((wheel, k) => {
      const s = struck[k];
      const move = moves[k];
      const extra = (key) => move[key] * strong;
      const out = Math.max(0, s);
      const tremble = 1 + 0.006 * wave(t * 61 + k * 2) * clamp(-s * 4 + 0.35 * tense, 0, 1.5);
      const size =
        (1 + wheel.far * (s > 0 ? s : Math.max(-1, s) * 0.42) + Math.max(-0.55, extra('size'))) * tremble;
      const fat = (1 + 0.35 * out + extra('fat')) * thick;
      const plumes =
        wheel.plumes * long * Math.max(0.2, (s > 0 ? 1 + 1.1 * s : 1 + 0.9 * s) + extra('plumes'));
      rings.push([wheel.r * size, wheel.wide * fat, wheel.deep * fat, plumes]);
      const spin = spins[k] + this.notch(notch, k * 0.04) * wheel.notch + extra('spin');
      const wide = this.opened(seen, k * gen.stagger, 0.05, 0.9) * Math.min(1, strong * 1.5);
      const open = (0.5 + 0.18 * Math.min(1, tense) + 0.5 * wide) * (1 - clamp(extra('shut'), 0, 1));
      const count = Math.max(8, Math.round(wheel.eyes * many));
      more.push([count, spin % (2 * Math.PI), open, 0.56 - 0.3 * wide]);
    });
    const late = 2 * gen.stagger + 0.02;
    const hit = Math.min(1, strong * 1.5);
    return {
      turns,
      rings,
      more,
      puff: 1 + 0.28 * Math.max(0, c) - 0.1 * Math.max(0, -c) + Math.max(-0.5, moves[2].puff * strong),
      opened:
        (lids + 0.12 * tense + 0.9 * hit * this.opened(seen, late, 0.06, 0.8)) *
        (1 - clamp(moves[2].lids * strong, 0, 1)),
      woken: hit * this.opened(seen, late, 0.05, 0.8),
      near: 0.96 + 0.05 * Math.max(0, a),
    };
  },

  /* Reach: limbs from outside the picture, closing on one big eye. Each is a curve that says at which angle about the
     middle it is, the further in (`u`, 0–1) the further round, so the shader needs no search for the nearest point.
     → { limbs: [angle, bow, curl, wave] each, tips: [length, width, the wave's phase, how open its eyes are] each }.
     A strike straightens them and throws them at the eye, each `stagger` or so apart, and it is torn open; then they
     recoil, curling at the tips. A turn swings them over to the other side, every other one the other way. */
  MOST_LIMBS: 13,
  REACH(gen, u, { ages, notch, strong, tense, t, own }) {
    const many = clamp(Math.round(5 + 12 * gen.density), 5, this.MOST_LIMBS);
    const chance = (i, salt) => {
      const x = Math.sin((i + 1) * 12.9898 + salt * 78.233 + own * 3.7) * 43758.5453;
      return x - Math.floor(x);
    };
    const { sin } = Math;
    // which place round the eye each has: the first in the list lies in front, so not one after its neighbour
    const places = Array.from({ length: many }, (_, i) => i).sort((a, b) => chance(a, 1) - chance(b, 1));
    const hit = Math.min(1, strong * 1.5);
    const limbs = [];
    const tips = [];
    for (const i of places) {
      const late = gen.stagger * 1.4 * chance(i, 2);
      const s = clamp(this.strike(ages, late) * strong, -1, 1.35);
      const out = clamp(s, 0, 1);
      const turned = this.notch(notch, late * 0.5) + i;
      const side = 1 - 2 * Math.abs((((turned % 2) + 2) % 2) - 1); // from one side to the other and back
      limbs.push([
        ((i + 0.4 * (chance(i, 3) - 0.5)) / many) * 2 * Math.PI,
        side * 0.5 * (1 - 0.8 * out),
        side * 0.9 * Math.max(0.12, -s * 2.4),
        0.2 * (1 - 0.8 * out),
      ]);
      tips.push([
        (0.5 + 0.09 * chance(i, 4)) *
          (1 + (s > 0 ? 0.36 * s : 0.5 * s)) *
          (1 + 0.004 * sin(t * 57 + i * 2) * tense),
        (0.45 + 1.1 * gen.width) * (0.8 + 0.35 * chance(i, 5)) * 0.128,
        (t * 0.75 - i * 1.9) % (2 * Math.PI),
        0.3 + 0.2 * Math.min(1, tense) + 0.6 * hit * this.opened(ages, late, 0.05, 0.7),
      ]);
    }
    const woken = hit * this.opened(ages, 0.4 * gen.stagger + 0.03, 0.05, 0.8);
    const lids = u.silent ? 0.34 + 0.16 * sin(t * 0.31 + own) : 0.2;
    return {
      limbs,
      tips,
      many,
      puff: 1 + 0.1 * woken + 0.004 * sin(t * 61) * Math.min(1, tense + woken),
      opened: lids + 0.14 * tense + 0.95 * woken,
      woken,
      near: 0.96 + 0.04 * woken,
    };
  },

  /* The Feather iris: seven rings of feathers pointing in, the outer ones over the inner, eyes between them, closed like a
     pupil. A strike throws it open on the eye behind, from the inside out; a turn twists the rings, each against the next. */
  IRIS(gen, u, { ages, notch, strong, tense, t }) {
    const rows = [];
    const plumes = [];
    const eyes = [];
    const hit = Math.min(1, strong * 1.5);
    const breath = u.silent ? 0.1 + 0.08 * Math.sin(t * 0.4) : 0;
    const wide = hit * this.opened(ages, 0, 0.05, 0.55);
    for (let r = 0; r < 7; r++) {
      const s = this.strike(ages, r * gen.stagger * 0.4) * strong;
      const open = clamp(0.24 + 0.16 * tense + 0.75 * s + breath, -0.05, 1.15);
      const way = r % 2 ? 1 : -1;
      const long = (0.157 + 0.0315 * r) * (0.7 + 0.5 * gen.amount);
      const root = 0.06 + 0.188 * open + r ** 1.35 * 0.0815 + long;
      const twist = way * (t * 0.03 + this.notch(notch, r * 0.03) * 0.13);
      rows.push([
        root,
        long,
        twist % (4 * Math.PI) /* the eyes turn 1.5 times as far */,
        way * (0.1 + 0.55 * (1 - clamp(open, 0, 1))),
      ]);
      plumes.push([
        (0.078 + 0.0139 * r) * (0.6 + 1.6 * gen.width),
        30 + r * 10,
        (0.55 + 0.07 * r) * (0.95 + 0.35 * Math.max(0, s)),
        clamp(tense * 1.4 - 0.2, 0, 1),
      ]);
      eyes.push([
        r ? Math.round((6 + 3 * r) * (0.55 + 0.9 * gen.density)) : 0,
        (0.028 + 0.0083 * r) * (1 + 0.18 * Math.max(0, s)),
        0.55 + 0.65 * hit * this.opened(ages, r * gen.stagger * 0.4, 0.05, 0.7),
        0.56 - 0.3 * wide,
      ]);
    }
    const lids = u.silent ? 0.3 + 0.2 * Math.sin(t * 0.4) : 0;
    return {
      rows,
      plumes,
      eyes,
      size: 0.15 + 0.075 * Math.max(0, this.strike(ages, 0) * strong),
      puff: 1,
      opened: clamp(
        lids + 0.1 * tense + 1.5 * hit * this.opened(ages, 0.05, 0.05, 0.75) - (u.silent ? 0 : 0.1),
        0,
        1.2
      ),
      woken: wide,
      near: 1,
    };
  },

  /* Under the land: a map whose hills are eyes and wings. The eye in the middle and twelve more: [x, y, half its width,
     its turn], in shares of the picture's shorter side from the middle. A strike throws the wings open, the middle pair
     first, and sends ripples out; each turn wakes three of the others for a while. */
  BURIED: [
    [0, -0.01, 0.278, -0.05],
    [-0.37, -0.222, 0.085, 0.5],
    [0.426, -0.194, 0.104, -0.55],
    [-0.5, 0.093, 0.111, -0.12],
    [0.556, 0.056, 0.078, 0.2],
    [-0.241, 0.287, 0.078, -0.6],
    [0.287, 0.296, 0.093, 0.5],
    [0, -0.37, 0.089, 0.1],
    [-0.009, 0.384, 0.081, -0.15],
    [-0.722, -0.111, 0.069, 0.2],
    [0.741, 0.231, 0.089, 0.4],
    [0.685, -0.269, 0.061, -0.3],
    [-0.676, 0.315, 0.072, -0.4],
  ],
  LAND(gen, u, { ages, woke, strong, tense, t, own }) {
    const hit = Math.min(1, strong * 1.5);
    const spread = (late) => {
      const s = this.strike(ages, late) * strong;
      const slow = u.silent ? 0.18 + 0.14 * Math.sin(t * 0.33 - late * 4) : 0;
      return clamp(0.16 + 0.2 * tense + slow + (s > 0 ? 0.74 * s : 0.2 * s), 0.07, 1.1);
    };
    const wings = [1, -1].flatMap((side) =>
      [
        [-0.62, 0.8, 1],
        [0.02, 0.83, 0],
        [0.66, 0.74, 1],
      ].map(([angle, reach, late]) => {
        const fan = spread(late * gen.stagger);
        return [angle, side, reach * (0.72 + 0.3 * fan), 0.09 + 0.29 * fan];
      })
    );
    const waves = [0, 1, 2].map((i) => {
      const s = ages[i];
      return s === undefined || s > 2 ? [9, 0, 0] : [s * 0.8, 0.2 * Math.exp(-s * 2.4) * strong, 0];
    });
    const opened = hit * this.opened(ages, 0, 0.05, 0.8);
    const pupil = 0.56 - 0.38 * hit * this.opened(ages, 0, 0.06, 0.6);
    const hills = [];
    const wakes = [];
    this.BURIED.forEach(([x, y, size, turn], k) => {
      const push = clamp(this.strike(ages, 0.04 * ((k * 0.618) % 1)) * strong, 0, 1.2);
      const far = 1 + (k ? 0.13 * push : 0);
      hills.push([x * far, y * far, size * (1 + 0.16 * push), turn]);
      if (!k) {
        const lids = u.silent ? 0.45 + 0.2 * Math.sin(t * 0.31 + own) : 0.24 + 0.35 * tense;
        wakes.push([1, Math.max(lids, 1.12 * opened), pupil, 0]);
        return;
      }
      let up = u.silent ? this.ease(1.6 * Math.sin(t * 0.21 + k * 2.4) - 0.3) * 0.8 : 0;
      woke.forEach(({ index, since }) => {
        for (let j = 0; j < 3; j++)
          if (1 + ((index * 3 + j * 4) % 12) === k)
            up = Math.max(up, this.ease(since / 0.09) * (1 - this.ease((since - 1.1) / 0.25)));
      });
      const most = Math.max(up, Math.min(1, push));
      wakes.push([0.45 + 0.55 * most, most * 1.1, pupil, 0]);
    });
    return { wings, waves, hills, wakes, puff: 1, opened, woken: opened, near: 1 + 0.03 * opened };
  },

  /* Strands: bare shafts with loose hairs from behind one eye, an eye curled up at the end of each. A strike runs out
     along them like a whip: they stand straight, then fall back. A turn swings them over to the other side. */
  MOST_STRANDS: 22,
  STRANDS(gen, u, { ages, notch, strong, tense, t, own }) {
    const many = clamp(Math.round(8 + 20 * gen.density), 8, this.MOST_STRANDS);
    const chance = (i, salt) => {
      const x = Math.sin((i + 1) * 12.9898 + salt * 78.233 + own * 3.7) * 43758.5453;
      return x - Math.floor(x);
    };
    const hit = Math.min(1, strong * 1.5);
    const strands = [];
    const whips = [];
    const ends = [];
    const at = [];
    // (in this order those side by side are never one behind the other)
    const places = Array.from({ length: many }, (_, i) => i).sort((a, b) => chance(a, 1) - chance(b, 1));
    places.forEach((i, place) => {
      const late = gen.stagger * (0.3 + 1.1 * chance(i, 2));
      const s = this.strike(ages, late) * strong;
      const turned = this.notch(notch, late * 0.5);
      const side = 1 - 2 * Math.abs((((turned % 2) + 2) % 2) - 1);
      const back = place > many * 0.6; // the last ones are further away, and darker
      strands.push([
        (i / many) * 2 * Math.PI + 0.14 * (chance(i, 3) - 0.5) + 0.05 * Math.sin(t * 0.13),
        (0.44 + 0.3 * chance(i, 4)) * (1 + (s > 0 ? 0.36 * Math.min(1.2, s) : 0.35 * s)),
        side * 0.5,
        (t * 1.5 - i) % (2 * Math.PI),
      ]);
      whips.push(
        [0, 1, 2, 3].map((k) => clamp(1.7 * hit * this.opened(ages, late + k * 0.05, 0.05, 0.4), 0, 1))
      );
      ends.push([
        (0.032 + 0.024 * chance(i, 5)) * (1 + 0.2 * clamp(s, 0, 1)) * (back ? 0.8 : 1),
        0.35 + 0.15 * Math.min(1, tense) + 0.8 * hit * this.opened(ages, late + 0.15, 0.05, 0.7),
        back ? 0.5 : 1,
        i % 2 ? 4 : -4,
      ]);
      // where its end is: as the shader has it (swung, there)
      const [angle, length, bend, phase] = strands[place];
      const [, , , whip] = whips[place];
      const end =
        angle +
        (1 - 0.85 * whip) * (bend / 1.15 + 0.22 * Math.sin(4.2 - phase) + ends[place][3] * (1 - 0.72) ** 2);
      at.push([Math.cos(end) * (0.06 + length), Math.sin(end) * (0.06 + length), 0, 0]);
    });
    const woken = hit * this.opened(ages, 0.03, 0.05, 0.8);
    const lids = u.silent ? 0.35 + 0.15 * Math.sin(t * 0.31 + own) : 0.22;
    return {
      strands,
      whips,
      ends,
      at,
      many,
      puff: 1 + 0.2 * woken,
      opened: lids + 0.14 * tense + 0.9 * woken,
      woken,
      near: 0.98 + 0.03 * woken,
    };
  },

  /* ── into the shader ── */

  /* How many of the picture's pixels (`rect` in output pixels, drawn `scale` times that size) one dot of the dither takes
     each way: whole ones, so the dots never beat against the screen's. 1 for the other inks. */
  dots(rect, gen, scale) {
    if (gen.ink !== 'dither') return 1;
    const dot = (Math.min(rect.w, rect.h) / 1080 / this.high(gen, rect)) * (1 + 5 * gen.grain);
    return Math.max(1, Math.round(Math.max(1, dot) * scale));
  },

  high: (gen, rect) => (GenWeave.on(gen) ? GenWeave.high(rect) : 1), // (over a wall: as big as on one screen)

  // (level lines have smooth edges of their own, and so have a weave's pieces)
  finer: (gen) =>
    gen.ink === 'dither' ||
    (gen.ink === 'smooth' && GenWeave.on(gen)) ||
    (gen.angel === 'land' && gen.ink === 'engraved')
      ? 1
      : 1.5,

  /* the uniforms that are lists of four numbers, and what `state.angel` has for each */
  LISTS: {
    uRing: 'rings',
    uMore: 'more',
    uLimb: 'limbs',
    uTip: 'tips',
    uRow: 'rows',
    uPlumes: 'plumes',
    uRowEyes: 'eyes',
    uWing: 'wings',
    uHill: 'hills',
    uWake: 'wakes',
    uStrand: 'strands',
    uWhip: 'whips',
    uEnd: 'ends',
    uEndAt: 'at',
  },
  bind(gl, u, gen, state, w, h) {
    const { angel } = state;
    if (angel.wall !== undefined) GenWeave.bind(gl, u, gen, w, h);
    if (angel.turns) gl.uniformMatrix3fv(u.uTurn, false, angel.turns.flat());
    for (const [name, key] of Object.entries(this.LISTS))
      if (angel[key]) gl.uniform4fv(u[name], angel[key].flat());
    if (angel.waves) gl.uniform3fv(u.uWave, angel.waves.flat());
    Generators.set(gl, u, {
      uNear: angel.near * state.uClose,
      uLong: 0.4 + gen.amount,
      uIris: angel.size,
      uLimbs: angel.many,
      uStrands: angel.many,
    });
  },
};
