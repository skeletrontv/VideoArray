/* mapmotion.js: how the live sources' maps move: on the beat, by the recipe's sliders, or through a sequence of shots.
 *
 * Defines: MAP_DEFAULTS, MAP_AMOUNTS, MAP_AIMS, MAP_POINTERS, MAP_SCANS, MAP_LAYOUTS, MAP_PANELS, MAP_PLACES,
 * MAP_SEQUENCES, MapMotion
 *
 * Everything is worked out from the beat's number and the seconds since it (`beats`), never counted up from frame to
 * frame, so a render and a jump along the ruler land on the same picture. `hops` and `stops` are numbers that climb by one
 * with every move of the map and of the cursor: their whole part is where it was, the rest how far it has got.
 *
 * A sequence is a list of shots, each some beats long. `shot` finds the one playing and returns the recipe with the shot's
 * own settings over it; the land, colours and movement sliders stay the recipe's. All shots look at one land, so a
 * summit found in one is the summit turning in the next.
 */
'use strict';

const MAP_AIMS = { free: 'Straight on', summits: 'Summit to summit', summit: 'Stay on a summit' };
const MAP_POINTERS = { hunt: 'Searching', summits: 'On summits', centre: 'In the middle', off: 'Off' };
const MAP_SCANS = { height: 'Up the land', ring: 'Out from cursor', across: 'Across' };
const MAP_LAYOUTS = { frame: 'Frame', panels: 'Panels' };
/* the panels: the recipe's setting for where each goes → its name */
const MAP_PANELS = {
  placeTitle: 'Title',
  placeReading: 'Reading',
  placeSection: 'Section',
  placeSummits: 'Summits',
  placeSound: 'Sound',
  placeScale: 'Scale',
};
const MAP_PLACES = {
  off: 'Off',
  tl: 'Top left',
  top: 'Top',
  tr: 'Top right',
  left: 'Left',
  right: 'Right',
  bl: 'Bottom left',
  bottom: 'Bottom',
  br: 'Bottom right',
  cursor: 'Follow the cursor',
  clear: 'Keep clear of it',
  roam: 'Roam',
};

const MAP_DEFAULTS = {
  sequence: 'off', //  a MAP_SEQUENCES name: shots, one after another
  shots: 1, //         how long they are: ½, 1 or 2 ×
  on: 1, //            beats between the map's moves
  step: 0.35, //       0–1: how far each goes
  snap: 0.6, //        0–1: how sudden it is (0: takes until the next)
  jolt: 0.3, //        0–1: closer for a moment on each
  turn: 0.35, //       0–1: how far stacked slices turn with each
  lift: 0.4, //        0–1: bass raises the land, thickens the lines
  glide: 0.15, //      0–1: drifting (and turning) between them, whatever the beat
  scan: 0.6, //        0–1: the light that runs over the land after each
  scanBy: 'height', // which way: a MAP_SCANS name
  aim: 'free', //      where the map goes: a MAP_AIMS name
  pointer: 'hunt', //  the cursor: a MAP_POINTERS name
  stops: 2, //         beats between the cursor's moves, and the panels'
  trail: 0, //         0–1: lines back to where the cursor was
  layout: 'frame', //  the readouts: a MAP_LAYOUTS name
  landPulse: 0, //     0–1: each bass hit lights the land up its slopes (contour maps, also those that move evenly)
  react: 0.5, //       0–1: panels flash, swell and scramble with the beat
  placeTitle: 'tl',
  placeReading: 'cursor',
  placeSection: 'off',
  placeSummits: 'clear',
  placeSound: 'bl',
  placeScale: 'br',
};
const MAP_AMOUNTS = ['step', 'snap', 'jolt', 'turn', 'lift', 'glide', 'scan', 'trail', 'react', 'landPulse'];

/* Name → [label, shots]. A shot: `beats` long; `zoom` from → to, a step a beat; `show`: the panels in it, by place; the rest
   are recipe settings (`density` as with its slider in the middle; `trail` at least that). */
const MAP_SEQUENCES = {
  // down from high above to one summit, then round it
  descent: [
    'Descent',
    [
      {
        beats: 8,
        map: 'contour',
        zoom: [0, 0.4],
        aim: 'summit',
        pointer: 'centre',
        scanBy: 'ring',
        show: { placeTitle: 'tl', placeScale: 'br' },
      },
      {
        beats: 8,
        map: 'contour',
        zoom: [0.45, 1],
        aim: 'summit',
        pointer: 'centre',
        scanBy: 'ring',
        show: { placeReading: 'cursor', placeSection: 'bl', placeScale: 'br' },
      },
      {
        beats: 8,
        map: 'flight',
        zoom: [0.5, 0.5],
        pointer: 'off',
        scanBy: 'height',
        show: { placeTitle: 'tl', placeSound: 'br' },
      },
      {
        beats: 8,
        map: 'slices',
        zoom: [0.55, 0.8],
        aim: 'summit',
        pointer: 'off',
        scanBy: 'height',
        show: { placeTitle: 'tl', placeSummits: 'br', placeSound: 'bl' },
      },
    ],
  ],
  // one picture searched, closer and closer, in hard steps
  enhance: [
    'Enhance',
    [
      {
        beats: 4,
        map: 'relief',
        zoom: [0.1, 0.1],
        pointer: 'hunt',
        scanBy: 'across',
        stops: 1,
        show: { placeTitle: 'tl', placeScale: 'br' },
      },
      {
        beats: 4,
        map: 'relief',
        zoom: [0.2, 0.75],
        aim: 'summit',
        pointer: 'centre',
        scanBy: 'ring',
        show: { placeReading: 'tr', placeScale: 'br' },
      },
      {
        beats: 4,
        map: 'heights',
        finish: 'ascii',
        zoom: [0.75, 0.75],
        aim: 'summit',
        pointer: 'centre',
        scanBy: 'across',
        show: { placeReading: 'tr', placeScale: 'br' },
      },
      {
        beats: 4,
        map: 'contour',
        zoom: [0.8, 1.1],
        aim: 'summit',
        pointer: 'centre',
        scanBy: 'ring',
        show: { placeReading: 'cursor', placeSection: 'bottom' },
      },
    ],
  ],
  // the whole country on the big board, targets joined up
  warroom: [
    'War room',
    [
      {
        beats: 8,
        map: 'contour',
        zoom: [0, 0],
        pointer: 'summits',
        scanBy: 'across',
        stops: 2,
        trail: 0.4,
        density: 0.25,
        show: { placeTitle: 'top', placeSound: 'bl' },
      },
      {
        beats: 8,
        map: 'contour',
        zoom: [0, 0],
        pointer: 'summits',
        scanBy: 'ring',
        stops: 1,
        trail: 1,
        density: 0.25,
        show: { placeTitle: 'top', placeReading: 'clear', placeSummits: 'br', placeSound: 'bl' },
      },
      {
        beats: 4,
        map: 'heights',
        finish: 'ascii',
        zoom: [0, 0],
        pointer: 'summits',
        scanBy: 'ring',
        stops: 1,
        trail: 1,
        show: { placeSummits: 'roam', placeSound: 'bl' },
      },
      {
        beats: 4,
        map: 'contour',
        zoom: [0.5, 0.9],
        aim: 'summits',
        pointer: 'centre',
        scanBy: 'ring',
        show: { placeReading: 'cursor' },
      },
    ],
  ],
  // low over the land in the dark, the map checked now and then
  glider: [
    'Night glider',
    [
      {
        beats: 16,
        map: 'flight',
        zoom: [0.35, 0.6],
        pointer: 'off',
        scanBy: 'height',
        show: { placeTitle: 'tl', placeSound: 'br' },
      },
      {
        beats: 4,
        map: 'contour',
        zoom: [0.6, 0.6],
        pointer: 'centre',
        scanBy: 'ring',
        show: { placeReading: 'cursor', placeScale: 'br' },
      },
      {
        beats: 8,
        map: 'flight',
        zoom: [0.8, 0.8],
        pointer: 'off',
        scanBy: 'height',
        density: 0.9,
        show: { placeSection: 'bottom', placeSound: 'tr' },
      },
      {
        beats: 4,
        map: 'slices',
        zoom: [0.6, 0.6],
        aim: 'summit',
        pointer: 'off',
        scanBy: 'height',
        show: { placeTitle: 'tl' },
      },
    ],
  ],
  // a model of the land turning on a table, watched
  table: [
    'Map table',
    [
      {
        beats: 16,
        map: 'slices',
        zoom: [0.1, 0.1],
        aim: 'summit',
        pointer: 'off',
        scanBy: 'height',
        density: 0.7,
        show: { placeTitle: 'tl', placeSummits: 'tr', placeSound: 'bl' },
      },
      {
        beats: 8,
        map: 'relief',
        zoom: [0.2, 0.2],
        pointer: 'summits',
        scanBy: 'ring',
        trail: 0.4,
        show: { placeReading: 'cursor', placeSummits: 'clear', placeScale: 'br' },
      },
      {
        beats: 8,
        map: 'slices',
        zoom: [0.6, 0.9],
        aim: 'summit',
        pointer: 'off',
        scanBy: 'ring',
        density: 0.9,
        show: { placeTitle: 'tl', placeSection: 'br' },
      },
    ],
  ],
  // place to place across the country, stopping to look at each
  journey: [
    'Place to place',
    [
      {
        beats: 12,
        map: 'relief',
        zoom: [0.55, 0.55],
        aim: 'summits',
        on: 4,
        pointer: 'centre',
        scanBy: 'ring',
        show: { placeReading: 'cursor', placeScale: 'br' },
      },
      {
        beats: 4,
        map: 'slices',
        zoom: [0.7, 0.7],
        aim: 'summit',
        pointer: 'off',
        scanBy: 'height',
        show: { placeTitle: 'tl' },
      },
      {
        beats: 12,
        map: 'contour',
        zoom: [0.6, 0.6],
        aim: 'summits',
        on: 4,
        pointer: 'centre',
        scanBy: 'ring',
        show: { placeReading: 'cursor', placeSection: 'bl' },
      },
      {
        beats: 4,
        map: 'flight',
        zoom: [0.5, 0.5],
        pointer: 'off',
        scanBy: 'height',
        show: { placeTitle: 'tl' },
      },
    ],
  ],
};

const MapMotion = {
  /* A recipe from the builds of 23 December that had these movements but no survey: two of its settings have other names
     now, since the survey uses theirs. */
  older(gen) {
    if (gen.sequence === undefined || gen.play !== undefined) return gen;
    const { pace, punch, ...rest } = gen;
    return { ...rest, shots: pace, jolt: punch };
  },

  normalise(gen) {
    const pick = (key, table) => {
      if (!Object.hasOwn(table, gen[key])) gen[key] = MAP_DEFAULTS[key];
    };
    pick('scanBy', MAP_SCANS);
    pick('aim', MAP_AIMS);
    pick('pointer', MAP_POINTERS);
    pick('layout', MAP_LAYOUTS);
    for (const key of Object.keys(MAP_PANELS)) pick(key, MAP_PLACES);
    if (gen.sequence !== 'off') pick('sequence', MAP_SEQUENCES);
    if (gen.play !== 'drift') gen.sequence = 'off'; // (a survey and a journey have shots of their own)
    if (![0.5, 1, 2].includes(gen.shots)) gen.shots = 1;
    for (const key of ['on', 'stops']) if (![1, 2, 4, 8, 16].includes(gen[key])) gen[key] = MAP_DEFAULTS[key];
    for (const key of MAP_AMOUNTS) gen[key] = clamp(Number(gen[key]) || 0, 0, 1);
  },

  /* what of a recipe decides the picture under the lettering, besides Generators.state (for Generators.drawn) */
  key(gen) {
    const { at, km, streets, world } = gen;
    return [
      at,
      km,
      streets,
      world,
      gen.land,
      gen.zoom,
      gen.seed,
      gen.shot,
      gen.aim,
      gen.pointer,
      gen.scanBy,
      gen.step,
      gen.glide,
    ];
  },

  /* Where in the beats `now` is → { n (the beat's number; every 4th is a 1), since (seconds), gap (a beat's length) } */
  beats(gen, project, now, look = {}) {
    const beat = Generators.beatAt(project, now);
    const timed = Sound.tempoOn(project) || Sound.active(project);
    const bpm = timed ? Sound.bpmNow(project) : 120;
    const gap = beat.gap || (bpm > 0 ? clamp(60 / bpm, 0.25, 1.5) : 0.5);
    const at = Sound.countAt(project, now);
    const same = at && (at.index === beat.index || !!GenScenes.past); // (a live input's 1 is where it was)
    const shift = same && at.count % 4 === 0 ? mod(at.index - at.position, 4) : 0;
    let { beats } = Generators.variation(gen, look.cell);
    if (gen.sequence !== 'off') beats -= beats % 4; // cells at other places in it still cut on the 1
    const played = beat.index >= 0;
    return { n: (played ? beat.index - shift : 0) + beats, since: played ? now - beat.time : 99, gap };
  },

  /* how much of a move `since` seconds into it is done (0–1), when there's one every `every` seconds */
  eased(since, every, gap, snap) {
    const k = clamp(since / (every + (Math.min(gap * 0.15, every) - every) * Math.sqrt(snap)), 0, 1);
    return 1 - (1 - k) ** (1 + 2 * snap);
  },

  /* the smooth curve through b and c (a before them, d after), k of the way from b to c */
  curve(a, b, c, d, k) {
    return b + 0.5 * k * (c - a + k * (2 * a - 5 * b + 4 * c - d + k * (3 * (b - c) + d - a)));
  },

  CLIMB: 1.3, // seconds a pulse takes from the lowest land to the highest

  /* what Generators.state adds for a map */
  state(gen, project, now, look, u) {
    const { n, since, gap } = this.beats(gen, project, now, look);
    const climb = (every, snap) => {
      const into = mod(n, every) * gap + since;
      return { into, at: Math.floor(n / every) - 1 + this.eased(into, every * gap, gap, snap) };
    };
    // (with nothing to listen to the map flows on evenly: Generators.silent)
    const map = climb(gen.on, u.silent ? 0 : gen.snap);
    const run = Math.min(1.2, gap * gen.on); // how long the light takes
    u.hops = map.at;
    u.stops = climb(gen.stops, gen.snap).at;
    u.beat = u.silent ? -1 : mod(n, 4);
    u.count = n;
    u.sweep = map.into < run ? map.into / run : -1;
    u.uScan = gen.scan;
    // (only a map on the beat jolts: the other movements' cameras are measured in the widest view, so a jolt threw them about)
    u.punch = gen.play === 'drift' && map.into < 1 ? gen.jolt * Math.exp(-map.into / 0.13) : 0;
    u.uLift = gen.lift * Math.max(u.uBass, u.uPulse * 0.8);
    // an endless scroll and a zoom-in map go by evenly: nothing on their maps moves with each beat
    if (gen.play === 'scroll' || gen.play === 'seek' || u.silent) [u.uLift, u.sweep, u.punch] = [0, -1, 0];
    // …but its light may: the last two hits climb the land, and it glows with the latest (the camera never hears them)
    if (gen.landPulse && !u.silent) {
      const hits = Generators.recent(project, now, 'bass', Generators.beatAt(project, now), 2, this.CLIMB);
      const age = hits.length ? hits[0].since : 9;
      u.waves = [0, 1].map((i) => (hits[i] ? hits[i].since / this.CLIMB : -1));
      u.surge = gen.landPulse * Math.max(Math.min(1, age / 0.04) * Math.exp(-age / 0.28), 0.35 * u.uBass);
    }
    // a new shot's lettering comes in scrambled
    u.fresh = gen.shot ? clamp(1 - (gen.shot.beat * gap + since) / 0.35, 0, 1) : 0;
  },

  /* The recipe as the sequence has it now: the shot's settings over it, and `shot`: { index, beat (since it began), zoom }. */
  shot(gen, project, now, look) {
    const sequence = MAP_SEQUENCES[gen.sequence];
    if (!sequence) return gen;
    const shots = sequence[1];
    const { n, since, gap } = this.beats(gen, project, now, look);
    let beat = mod(
      n,
      shots.reduce((sum, shot) => sum + shot.beats * gen.shots, 0)
    );
    let index = 0;
    while (beat >= shots[index].beats * gen.shots) beat -= shots[index++].beats * gen.shots;
    const { beats, zoom, show, finish, ...settings } = shots[index];
    const snap = Generators.silent(project, look) ? 0 : gen.snap;
    const along = (beat + this.eased(since, gap, gap, snap)) / (beats * gen.shots);
    const near = (gen.zoom - GEN_LOOK_BASE.zoom) * 0.5; // the Zoom slider moves every shot closer or further
    const at = (z) => clamp(z + near, 0, 1.15);
    const out = { ...gen, aim: 'free', ...settings, layout: 'panels' };
    out.trail = Math.max(gen.trail, out.trail);
    if (settings.density) out.density = clamp(settings.density + gen.density - GEN_LOOK_BASE.density, 0, 1);
    out.zoom = at(zoom[0]);
    out.shot = {
      index,
      beat,
      long: beats * gen.shots,
      zoom: at(zoom[0]) + (at(zoom[1]) - at(zoom[0])) * Math.min(1, along),
    };
    if (finish && gen.finish === 'plain') Object.assign(out, { finish, chars: 'map', rows: 54 });
    // its panels, unless the recipe places its own
    if (gen.layout !== 'panels') for (const key of Object.keys(MAP_PANELS)) out[key] = show[key] || 'off';
    return out;
  },

  /* ── where the map is: the middle of the view on the land, and which way it goes ── */

  /* → { x, y, way: [east, north], gone (how far along it), aside (how far to its right) } */
  path(gen, state, land, span) {
    const t = state.uFreeze || state.uTime;
    const random = seededRandom(state.uOwn * 31 + 7);
    const angle = random() * 2 * Math.PI;
    const way = [Math.cos(angle), Math.sin(angle)];
    let start = [random(), random()];
    if (land.real && land.peaks.length) {
      // a real place ends: from one of its high points, a fly-over a little before it
      const { x, y } = land.peaks[state.uOwn % Math.min(3, land.peaks.length)];
      const before = gen.map === 'flight' ? 0.5 : 0;
      start = [x - way[0] * before, y - way[1] * before];
    }
    const from = Math.floor(state.hops);
    const part = state.hops - from;
    if (gen.aim !== 'free' && gen.map !== 'flight' && land.peaks.length) {
      const peaks = land.peaks.slice(0, 8);
      const peak = (hop) =>
        peaks[mod(gen.aim === 'summit' ? state.uOwn % 3 : hop * 3 + state.uOwn, peaks.length)];
      const a = peak(from);
      const b = peak(from + 1);
      const [before, after] = [peak(from - 1), peak(from + 2)];
      const along = (axis) => {
        const to = GenMaps.wrap(b[axis] - a[axis]);
        if (!state.silent) return a[axis] + to * part;
        const back = GenMaps.wrap(before[axis] - a[axis]);
        return a[axis] + this.curve(back, 0, to, to + GenMaps.wrap(after[axis] - b[axis]), part);
      };
      const sway = gen.glide * 0.06 * span; // drifting round it
      return {
        x: along('x') + Math.sin(t * 0.31) * sway,
        y: along('y') + Math.cos(t * 0.23) * sway,
        way,
        gone: 0,
        aside: 0,
      };
    }
    const long = gen.step * 0.3 * span;
    const side = (hop) => (seededRandom(state.uOwn * 53 + hop * 7919)() - 0.5) * long * 1.4;
    const gone = t * gen.glide * 0.047 + state.hops * long;
    const aside = state.silent
      ? this.curve(side(from - 1), side(from), side(from + 1), side(from + 2), part)
      : side(from) + (side(from + 1) - side(from)) * part;
    return {
      x: start[0] + way[0] * gone + way[1] * aside,
      y: start[1] + way[1] * gone - way[0] * aside,
      way,
      gone,
      aside,
    };
  },

  /* ── the cursor ── */

  /* where it is, 0–1 each way of the map's box */
  cursor(view, map, gen, state) {
    const from = Math.floor(state.stops);
    const k = state.stops - from;
    const [x0, y0] = this.stop(view, map, gen, state, from);
    const [x1, y1] = this.stop(view, map, gen, state, from + 1);
    return [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k];
  },

  /* where its stop number `n` is */
  stop(view, map, gen, state, n) {
    if (gen.pointer === 'centre' || gen.pointer === 'off') return [0.5, 0.5];
    const random = seededRandom(state.uOwn * 97 + n * 7919);
    if (gen.pointer === 'summits') {
      const { peaks } = view.land;
      const first = Math.floor(random() * peaks.length);
      for (let i = 0; i < peaks.length; i++) {
        const at = GenMaps.place(view, map, peaks[(first + i) % peaks.length]);
        const x = (at.x - map.x) / map.w;
        const y = (at.y - map.y) / map.h;
        if (at.inside && x > 0.06 && x < 0.94 && y > 0.08 && y < 0.92) return [x, y];
      }
    }
    return [0.16 + 0.68 * random(), 0.18 + 0.64 * random()];
  },
};
