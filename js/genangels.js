/* genangels.js: the live sources' Angels style: biblically accurate ones, meant to unsettle.
 *   throne  three feathered wheels lined with eyes turning about one big eye
 *   reach   limbs lined with eyes, spikes along both sides, closing on a far bigger eye from outside the picture
 *
 * Defines: GEN_ANGELS, GEN_ANGEL_INKS, GEN_ANGEL_SOUND, GEN_ANGEL_DEFAULTS, GenAngels (and adds its ready-made looks to
 *          GEN_LOOKS; the shaders are in genangelshaders.js)
 *
 * It is played by the sound's hits, each by a setting that says which (GEN_SOURCES):
 *   strikeOn  the wheels are thrown out past the picture, the outer first, then the middle, then the inner
 *             (`stagger` seconds apart), and snap back tight round the eye, trembling. All eyes open wide and turn to
 *             the viewer, one of them late.
 *             Reach: the limbs lash in at the eye, one after another within `stagger`, tear it open and recoil.
 *   turnOn    the wheels turn a notch, each its own way; the limbs swing over to the other side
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
const GEN_ANGELS = { throne: 'Throne', reach: 'Reach' };
/* how it's drawn; the order is the shaders' uInk */
const GEN_ANGEL_INKS = { dither: 'Dither', engraved: 'Etched', smooth: 'Smooth' };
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
  strikeOn: 'bass',
  turnOn: 'mid',
  gazeOn: 'high',
  tenseOn: 'bass',
  stagger: 0.09, //   seconds between one wheel's strike and the next's, or that the limbs' are spread over
};
Object.assign(GEN_LOOK_BASE, GEN_ANGEL_DEFAULTS);

Object.assign(GEN_LOOKS, {
  throne: ['Throne', { style: 'angels', colour: '#f0f0ec' }],
  thronegold: [
    'Throne, etched',
    {
      style: 'angels',
      ink: 'engraved',
      palette: 'two',
      colour: '#a8864a',
      colour2: '#fff3d0',
      back: '#070503',
    },
  ],
  throneblood: [
    'Throne, blood',
    { style: 'angels', palette: 'two', colour: '#a3101c', colour2: '#ffd9c8', back: '#050001', glow: 0.6 },
  ],
  throneblocks: [
    'Throne in blocks',
    { style: 'angels', finish: 'ascii', chars: 'blocks', rows: 90, colour: '#e8ece4' },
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
});

const GenAngels = {
  normalise(out, pick) {
    out.angel = pick(out.angel, GEN_ANGELS, 'throne');
    out.ink = pick(out.ink, GEN_ANGEL_INKS, 'dither');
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
    const hits = (source, count) =>
      source === 'off' || u.silent
        ? []
        : Generators.recent(project, now, source, beat, count, 12).map(({ index, since }) => ({
            index: (index + vary.beats) % 9973,
            since,
          }));
    const strong = u.silent ? 0 : gen.punch / 0.6;
    const ages = hits(gen.strikeOn, 3).map(({ since }) => since);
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
    u.angel = this[gen.angel.toUpperCase()](gen, u, {
      ages,
      notch,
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
  THRONE(gen, u, { ages, notch, strong, tense, t, own }) {
    const slow = t * 0.16 + own;
    // (nothing to listen to: it breathes, very slowly)
    const breath = u.silent ? 0.06 * Math.sin(t * 0.5) : 0;
    const lids = u.silent ? 0.35 + 0.15 * Math.sin(t * 0.31 + own) : 0.2;
    const struck = this.WHEELS.map((_, k) => this.strike(ages, k * gen.stagger) * strong + breath);
    const [a, b, c] = struck;
    const wave = Math.sin;
    const turns = [
      this.turned(
        0.66 + 0.1 * wave(slow * 2) - 0.42 * a,
        0.42 + 0.06 * wave(slow) - 0.3 * a,
        0.4 + 0.05 * wave(own)
      ),
      this.turned(
        1.02 + 0.1 * wave(slow * 1.7) - 0.6 * b,
        0.5 + 0.1 * wave(slow * 2.4) - 0.35 * b,
        -0.5 + slow * 0.5
      ),
      this.turned(-0.36 - 0.14 * wave(slow * 2) + 0.3 * c, 0.78 + slow * 0.4 - 0.6 * c, 0),
    ];
    const spins = [slow, -slow, slow * 1.6];
    const many = 0.55 + 0.9 * gen.density;
    const thick = 0.7 + 1.2 * gen.width;
    const long = 0.4 + gen.amount;
    const rings = [];
    const more = [];
    this.WHEELS.forEach((wheel, k) => {
      const s = struck[k];
      const out = Math.max(0, s);
      const tremble = 1 + 0.006 * wave(t * 61 + k * 2) * clamp(-s * 4 + 0.35 * tense, 0, 1.5);
      const size = (1 + wheel.far * (s > 0 ? s : Math.max(-1, s) * 0.42)) * tremble;
      const fat = (1 + 0.35 * out) * thick;
      const plumes = wheel.plumes * long * Math.max(0.2, s > 0 ? 1 + 1.1 * s : 1 + 0.9 * s);
      rings.push([wheel.r * size, wheel.wide * fat, wheel.deep * fat, plumes]);
      const spin = spins[k] + this.notch(notch, k * 0.04) * wheel.notch;
      const wide = this.opened(ages, k * gen.stagger, 0.05, 0.9) * Math.min(1, strong * 1.5);
      const open = 0.5 + 0.18 * Math.min(1, tense) + 0.5 * wide;
      const count = Math.max(8, Math.round(wheel.eyes * many));
      more.push([count, spin % (2 * Math.PI), open, 0.56 - 0.3 * wide]);
    });
    const late = 2 * gen.stagger + 0.02;
    const hit = Math.min(1, strong * 1.5);
    return {
      turns,
      rings,
      more,
      puff: 1 + 0.28 * Math.max(0, c) - 0.1 * Math.max(0, -c),
      opened: lids + 0.12 * tense + 0.9 * hit * this.opened(ages, late, 0.06, 0.8),
      woken: hit * this.opened(ages, late, 0.05, 0.8),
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

  /* ── into the shader ── */

  /* How many of the picture's pixels (`rect` in output pixels, drawn `scale` times that size) one dot of the dither takes
     each way: whole ones, so the dots never beat against the screen's. 1 for the other inks. */
  dots(rect, gen, scale) {
    if (gen.ink !== 'dither') return 1;
    const dot = (Math.min(rect.w, rect.h) / 1080) * (1 + 5 * gen.grain);
    return Math.max(1, Math.round(Math.max(1, dot) * scale));
  },

  finer: (gen) => (gen.ink === 'dither' ? 1 : 1.5),

  bind(gl, u, gen, state) {
    const { turns, rings, more, limbs, tips, many, near } = state.angel;
    if (limbs) {
      gl.uniform4fv(u.uLimb, limbs.flat());
      gl.uniform4fv(u.uTip, tips.flat());
      Generators.set(gl, u, { uLimbs: many, uLong: 0.4 + gen.amount });
    } else {
      gl.uniformMatrix3fv(u.uTurn, false, turns.flat());
      gl.uniform4fv(u.uRing, rings.flat());
      gl.uniform4fv(u.uMore, more.flat());
    }
    Generators.set(gl, u, { uNear: near * state.uClose, uGrain: gen.grain });
  },
};
