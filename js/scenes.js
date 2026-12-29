/* scenes.js: scenes (named, saved setups) and the sequence: bars of scenes and random takeovers on layers.
 *
 * Defines: SCENE_KEYS, COMPOSITION_KEYS, SCENE_TRANSITIONS, Scenes
 *
 * A scene is a saved setup: the grid, the cells and their sources (matrix groups included), and the Transitions
 * (swaps), Look, Frame, Logos, Mosh and Gothic edge settings (SCENE_KEYS). Output size, frame rate, sound, render length, loop
 * and the wall stay the project's. A scene's `data` is its own copy: it shares nothing with the working setup or
 * another scene. The open scene (project.openScene) is the one the Scenes view edits: every edit is copied back
 * into it (Scenes.syncOpen, from Project.changed); nothing else changes a scene but the sequencer's bar edits.
 *
 * The sequence (project.timeline) is bars on layers, and it only ever plays scenes, never the working setup. Layer 0
 * is the base: the scene its bar names plays the whole grid (its cells, look and settings); where no base bar
 * plays the grid is empty (Scenes.gap). A bar on a higher layer only takes over the cells it claims: a scene bar the
 * whole picture (claim 'all': its cells, look and settings) or only the cells of its matrix groups ('groups';
 * those cells carry the scene's filter and on/off choices, see ownCell; a scene without groups, or on another grid,
 * covers all); a random bar is a rule (every, lasts, screens, chance, source) that the seed rolls into takeovers,
 * each claiming some cells for a while with one source, as a matrix group when the wall has screens, or (rule.takes 'scenes')
 * the whole picture with one of its scenes, each in turn, coming and going with the sequence's Change. Higher layers
 * win. The sequence repeats after its last bar. Its random rolls come only from timeline.seed, the bar's salt and
 * the pass (Scenes.events), never from Math.random(), so a render matches the preview and the same seed gives the
 * same file. With timeline.live the preview adds its lap count, so each lap rolls fresh. A mask bar (masks.js) is black over
 * the layers below it and opens onto them; it takes no cells, and is drawn over the picture.
 *
 * One grid for the whole show: what the Composition section sets (COMPOSITION_KEYS) is the project's (project.composition), and
 * every scene plays and opens on it, its cells in their places (Scenes.dataOf, regrid). Only a scene with `ownGrid` keeps the
 * grid in its data. Cells that don't fit on a smaller grid wait in the scene's `data.spare`, for when it grows again.
 *
 * Scenes.at(project, time, lap) gives the project to draw at `time`: the project itself, or (sequence on) a copy
 * built from what plays then, cached until the project changes. Clips keep counting the project's time, so a
 * scene that comes back carries on where its clips would be. Base scene changes get a whole-frame transition (a
 * cut, a dip to black or white, or a TV transition, drawn by Compositor.finish through Scenes.drawTransition);
 * takeovers of cells cut in and out. Past midnight the countdown's own scene plays instead (Countdown.nightScene), on the grid that is
 * there already.
 */
'use strict';

const SCENE_KEYS = [
  'ownGrid',
  'cols',
  'rows',
  'cellShape',
  'cellsFill',
  'gap',
  'background',
  'fourThree',
  'cells',
  'spans',
  'spanBezel',
  'swaps',
  'look',
  'frame',
  'logos',
  'mosh',
  'gothic',
];

/* what the Composition section sets of those: the same for every scene without `ownGrid` (project.composition), and for the
   midnight scene (Countdown.nightScene) */
const COMPOSITION_KEYS = ['cols', 'rows', 'cellShape', 'cellsFill', 'gap', 'fourThree'];

const average = ([a, b]) => (a + b) / 2;

const SCENE_TRANSITIONS = {
  cut: ['Cut', 'Plain'],
  black: ['Dip to black', 'Plain'],
  white: ['Dip to white', 'Plain'],
  ...TRANSITIONS,
};

const Scenes = {
  stamp: 0, // bumped on every project change: copies made before it are stale
  cache: { of: new WeakMap(), events: new Map() }, // project → { stamp, items: what at() made }; events()

  snapshot(project) {
    const data = {};
    for (const key of SCENE_KEYS) data[key] = JSON.parse(JSON.stringify(project[key]));
    return data;
  },

  find(project, id) {
    return (project.scenes || []).find((scene) => scene.id === id) || null;
  },

  /* Copy the working setup into the open scene (after every edit, so the open scene is always what you see). */
  syncOpen(project) {
    const scene = this.find(project, project.openScene);
    if (!scene) {
      project.openScene = null;
      return;
    }
    const { cells = [], spare = [] } = scene.data || {};
    scene.data = this.snapshot(project);
    const rest = [...cells, ...spare].slice(scene.data.cells.length);
    if (rest.length) scene.data.spare = rest;
  },

  /* ── several scenes picked in the Scenes list: an edit of the open one goes to the others too ── */

  picked: () => [], // their ids (the list says: panels/scenes.js)

  /* the picked scenes beside the open one; none while the open one isn't among them */
  others(project) {
    const ids = this.picked();
    if (ids.length < 2 || !ids.includes(project.openScene)) return [];
    return project.scenes.filter((scene) => scene.id !== project.openScene && ids.includes(scene.id));
  },

  /* What is the cell's place in its scene rather than a setting: an edit of these stays in the open scene. */
  CELL_OWN: ['source', 'order', 'synced', 'offset', 'matrix', 'seed'],

  /* The edit just made to the working setup (against the open scene, not synced yet), made to `others` as well: only the
     settings it changed, or all of the keys in `whole` (a preset). Their cells keep what they play; a cell's own settings go
     to the cell in the same place. `composition`: the shared grid before the edit. */
  editAll(project, others, whole, composition) {
    const open = this.find(project, project.openScene);
    const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const plain = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
    const merge = (target, before, after) => {
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (same(before[key], after[key])) continue;
        if (plain(before[key]) && plain(after[key]) && plain(target[key]))
          merge(target[key], before[key], after[key]);
        else if (after[key] === undefined) delete target[key];
        else target[key] = clone(after[key]);
      }
    };
    const pick = (data, keys) => Object.fromEntries(keys.map((key) => [key, data[key]]));

    const settings = SCENE_KEYS.filter(
      (key) => !COMPOSITION_KEYS.includes(key) && !['ownGrid', 'cells', 'spans', ...whole].includes(key)
    );
    const [was, is] = [pick(open.data, settings), pick(project, settings)];
    const gridWas = open.data.ownGrid ? open.data : composition || open.data;
    const grid = {};
    for (const key of COMPOSITION_KEYS) if (!same(gridWas[key], project[key])) grid[key] = project[key];
    const ownGrid = !!open.data.ownGrid !== !!project.ownGrid;
    const resized = open.data.cells.length !== project.cells.length || 'cols' in grid || 'rows' in grid;

    for (const { data } of others) {
      // (one from an older project may lack a whole section)
      if (settings.some((key) => data[key] === undefined && !same(was[key], is[key]))) {
        const full = Project.normalise(clone(data));
        for (const key of settings) data[key] ??= clone(full[key]);
      }
      merge(data, was, is);
      for (const key of whole) data[key] = clone(project[key]);
      if (!resized)
        project.cells.forEach((cell, i) => {
          const [before, own] = [open.data.cells[i], data.cells[i]];
          if (!own || before.seed !== cell.seed || !same(before.source, cell.source)) return; // (another cell came here)
          const keys = Object.keys(cell).filter((key) => !this.CELL_OWN.includes(key));
          merge(own, pick(before, keys), pick(cell, keys));
        });
      if (ownGrid) {
        if (project.ownGrid) this.moveGrid(project, data, composition || project);
        data.ownGrid = project.ownGrid;
      } else if (data.ownGrid) this.moveGrid(project, data, { ...data, ...grid });
      else if (project.ownGrid) Object.assign(project.composition, grid); // (its grid is the shared one)
    }
  },

  /* a scene's own data on another grid; the cells that don't fit wait in `spare` */
  moveGrid(project, data, grid) {
    const { cells, spare = [] } = data;
    this.regrid(project, data, grid, spare);
    const rest = [...cells, ...spare].slice(data.cells.length);
    if (rest.length) data.spare = rest;
    else delete data.spare;
  },

  /* ── the grid all scenes share ── */

  composition: (project) => Object.fromEntries(COMPOSITION_KEYS.map((key) => [key, project[key]])),

  /* A saved project's: as it was, or for one from before there was one the grid of the open scene, else of the first
     scene of the sequence (or of all), else the working setup's. */
  compositionOf(project, saved) {
    const own = this.composition(project);
    if (saved && typeof saved === 'object') {
      for (const key of COMPOSITION_KEYS) if (saved[key] !== undefined) own[key] = saved[key];
    } else if (!this.find(project, project.openScene)) {
      const first = this.baseBars(project).find((bar) => bar.kind === 'scene');
      const scene = (first && this.find(project, first.scene)) || project.scenes[0];
      for (const key of COMPOSITION_KEYS) if (scene?.data?.[key] !== undefined) own[key] = scene.data[key];
    }
    return own;
  },

  /* After every edit (Project.changed): the working setup's grid is everybody's, unless the open scene has its own. */
  keepGrid(project) {
    if (project.ownGrid && this.find(project, project.openScene)) return;
    if (project.ownGrid) {
      project.ownGrid = false; // (the scene that had it isn't open any more)
      this.regrid(project, project, project.composition);
    }
    project.composition = this.composition(project);
  },

  /* a scene's settings, a copy, on the grid it plays on */
  dataOf(project, scene) {
    const { spare = [], ...data } = JSON.parse(JSON.stringify(scene.data));
    if (!data.ownGrid) this.regrid(project, data, project.composition || project, spare);
    return data;
  },

  /* ── 4:3 mode everywhere (the play bar's button) ── */

  /* 'on' or 'off' when every cell that plays something, in every scene and the working setup, is; else 'mixed' (a scene
     with a grid of its own, a cell, or an older project's matrix groups say otherwise) */
  fourThree(project) {
    const shared = project.composition || project;
    let [on, off] = [false, false];
    const fed = new Set(project.wall.screens.map((screen) => screen.cell));
    for (const data of [project, ...project.scenes.map((scene) => scene.data)]) {
      const mode = { fourThree: data === project || data.ownGrid ? data.fourThree : shared.fourThree };
      (data.cells || []).forEach((cell, index) => {
        const grouped = cell.matrix && fed.has(index);
        if (!cell.source && !grouped) return;
        if (Compositor.fourThreeOn(cell, mode) || (grouped && project.groupsFit)) on = true;
        else off = true;
      });
    }
    if (!on && !off) return shared.fourThree ? 'on' : 'off'; // (nothing plays yet)
    return on && off ? 'mixed' : on ? 'on' : 'off';
  },

  /* The same for everything: the shared setting, scenes with a grid of their own, a live source or camera that goes out by
     itself, and every cell back to following its scene. */
  setFourThree(project, on) {
    for (const data of [project, ...project.scenes.map((scene) => scene.data)]) {
      data.fourThree = on;
      for (const cell of [...(data.cells || []), ...(data.spare || [])]) cell.fourThree = 'auto';
    }
    if (project.composition) project.composition.fourThree = on;
    project.program.fourThree = on;
    project.groupsFit = false;
  },

  /* 'cols×rows' as it plays */
  gridName(project, scene) {
    const { cols, rows } = scene.data.ownGrid ? scene.data : project.composition || project;
    return `${cols}×${rows}`;
  },

  /* a new bar's rule for random takeovers */
  ruleDefaults() {
    return {
      every: [10, 30],
      last: [5, 15],
      screens: [2, 6],
      chance: 70,
      source: null,
      salt: 0,
      takes: 'cells',
      scenes: [],
    };
  },

  /* what a random bar takes over with: its scenes that are still there ('scenes'), or its source; null: nothing yet */
  takes(project, rule) {
    if (!rule) return null;
    if (rule.takes !== 'scenes') return rule.source;
    const scenes = rule.scenes.filter((id) => this.find(project, id));
    return scenes.length ? scenes : null;
  },

  /* The sequence's playable bars: a length, and a scene that exists (scene bars) or a source (random bars);
     a mask always plays (never on the base layer). */
  bars(project) {
    const timeline = project.timeline;
    if (!timeline || !Array.isArray(timeline.bars)) return [];
    return timeline.bars.filter(
      (bar) =>
        bar.length > 0 &&
        (bar.kind === 'mask'
          ? (bar.layer || 0) > 0
          : bar.kind === 'random'
            ? this.takes(project, bar.rule)
            : this.find(project, bar.scene))
    );
  },

  on(project) {
    return !!(project.timeline && project.timeline.on && this.bars(project).length);
  },

  /* one pass of the sequence: to the end of its last bar */
  total(project) {
    return this.bars(project).reduce((end, bar) => Math.max(end, bar.start + bar.length), 0);
  },

  /* the base layer's bars, in order of start */
  baseBars(project) {
    return this.bars(project)
      .filter((bar) => (bar.layer || 0) === 0)
      .sort((a, b) => a.start - b.start);
  },

  /* the base bar playing at `t` (time within a pass), or null (the working setup plays) */
  baseAt(project, t) {
    let found = null;
    for (const bar of this.baseBars(project))
      if (t >= bar.start - 1e-9 && t < bar.start + bar.length - 1e-9) found = bar;
    return found;
  },

  /* which time round the sequence is at `time`: how long one is, the pass's number and the time in it */
  passAt(project, time) {
    const total = this.total(project);
    const cycle = Math.floor(time / total + 1e-9);
    return { total, cycle, t: time - cycle * total };
  },

  /* The stretch of the base layer around `time`, in the project's time → { bar (or null), index (its place in
     the base layer, -1 for a gap), start, end, cycle, count }, or null with the sequence off. */
  span(project, time) {
    if (!this.on(project)) return null;
    const { total, cycle, t } = this.passAt(project, time);
    const base = this.baseBars(project);
    const bar = this.baseAt(project, t);
    let start = 0;
    let end = total;
    if (bar) {
      start = bar.start;
      end = Math.min(total, bar.start + bar.length);
    } else {
      for (const other of base) {
        const otherEnd = other.start + other.length;
        if (otherEnd <= t + 1e-9) start = Math.max(start, otherEnd);
        if (other.start > t) end = Math.min(end, other.start);
      }
    }
    return {
      bar,
      index: bar ? base.indexOf(bar) : -1,
      start: cycle * total + start,
      end: cycle * total + end,
      cycle,
      count: base.length,
    };
  },

  /* A random bar's takeovers in one pass → [{ start, end, cells: [indices], index }], in the pass's time.
     With 'scenes' each also has its `scene`: all of them once, in an order of the seed's, before any comes again.
     The order of the random() calls below decides what a saved sequence shows: keep it. */
  events(project, bar, pass, cellCount) {
    const rolled = this.roll(project, bar, pass, cellCount);
    if (bar.rule.takes !== 'scenes') return rolled;
    // two bars of scenes: never one over the other, a takeover waits till the one before has been gone for a while
    const bars = this.bars(project).filter((one) => one.kind === 'random' && one.rule.takes === 'scenes');
    if (bars.length < 2 || !bars.includes(bar)) return rolled;
    const lists = bars.map((one) => (one === bar ? rolled : this.roll(project, one, pass, 1)));
    const key = JSON.stringify(['turns', bars.map((one) => one.start + one.length), lists]);
    const cache = this.cache.events;
    if (!cache.has(key)) {
      const all = lists.flatMap((list, n) => list.map((event) => ({ ...event, n })));
      let free = 0;
      const out = bars.map(() => []);
      for (const event of all.sort((a, b) => a.start - b.start || a.n - b.n)) {
        const start = Math.max(event.start, free);
        const end = Math.min(start + event.end - event.start, bars[event.n].start + bars[event.n].length);
        if (end - start < 1) continue;
        free = end + this.APART;
        out[event.n].push({ ...event, start, end });
      }
      cache.set(key, out);
    }
    return cache.get(key)[bars.indexOf(bar)];
  },
  APART: 8, // seconds between two takeovers by scenes

  /* …as the bar's own rule has them */
  roll(project, bar, pass, cellCount) {
    const rule = bar.rule;
    const scenes = rule.takes === 'scenes' ? this.takes(project, rule) || [] : null;
    if (scenes) cellCount = 1; // (it takes them all: when must not hang on how many there are)
    // a random bar cut or trimmed from the left keeps rolling from where it first started (`rollIn` seconds
    // before its start), so its takeovers stay where they were
    const from = bar.start - (bar.rollIn || 0);
    const key = JSON.stringify([
      project.timeline.seed,
      from,
      bar.start,
      bar.length,
      rule,
      pass,
      cellCount,
      scenes,
    ]);
    const cache = this.cache.events;
    if (cache.has(key)) return cache.get(key);
    const random = seededRandom(
      (project.timeline.seed ^
        Math.imul((rule.salt || 0) + 1, 0x9e3779b1) ^
        Math.imul(pass + 1, 0x85ebca77)) >>>
        0
    );
    const between = ([lo, hi]) => lo + random() * Math.max(0, hi - lo);
    const end = bar.start + bar.length;
    const out = [];
    let t = from + between(rule.every) / 2;
    for (let index = 0; t < end && index < 10000; index++) {
      const length = Math.max(0.5, between(rule.last));
      const count = clamp(Math.round(between(rule.screens)), 1, cellCount);
      const fire = random() * 100 < rule.chance;
      const order = [...Array(cellCount).keys()];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      if (fire)
        out.push({
          start: t,
          end: Math.min(end, t + length),
          cells: order.slice(0, count).sort((a, b) => a - b),
          index,
        });
      t += length + Math.max(0.5, between(rule.every));
    }
    if (scenes && scenes.length) {
      // on from pass to pass, so a short sequence gets round to all of them as well
      const pick = seededRandom((project.timeline.seed ^ Math.imul((rule.salt || 0) + 5, 0x27d4eb2d)) >>> 0);
      const order = [...scenes];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(pick() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const usual = Math.max(1, Math.round(bar.length / (average(rule.every) + average(rule.last))));
      out.forEach((event, i) => (event.scene = order[mod(pass * usual + i, order.length)]));
    }
    if (cache.size > 500) cache.clear();
    cache.set(key, out);
    return out;
  },

  /* the pass that random bars roll for: the sequence's own repeats, and (live) the preview's laps */
  pass(project, cycle, lap) {
    return cycle + (project.timeline.live ? (lap || 0) * 7919 : 0);
  },

  /* What plays at `t` in a pass → { base (bar or null), over: [{ bar, event? }] } (lowest layer first; without the masks,
     which are drawn over the picture: Masks.playing). */
  playing(project, t, pass) {
    const bars = this.bars(project);
    const over = [];
    for (const bar of bars.filter((b) => (b.layer || 0) > 0).sort((a, b) => a.layer - b.layer)) {
      if (bar.kind === 'mask' || t < bar.start || t >= bar.start + bar.length) continue;
      if (bar.kind === 'random') {
        const event = this.events(project, bar, pass, project.cells.length).find(
          (e) => t >= e.start && t < e.end
        );
        if (event) over.push({ bar, event });
      } else over.push({ bar });
    }
    return { base: this.baseAt(project, t), over };
  },

  /* the project to draw at `time` (`lap`: the preview's count of laps, for live rolls) */
  at(project, time, lap = 0) {
    if (project.sceneItem !== undefined) return project;
    this.lap = lap;
    const night = Countdown.nightScene(project, time);
    if (!night && !this.on(project)) return project;
    let cache = this.cache.of.get(project);
    if (!cache || cache.stamp !== this.stamp)
      this.cache.of.set(project, (cache = { stamp: this.stamp, items: new Map() }));
    const { cycle, t } = this.on(project) ? this.passAt(project, time) : { cycle: 0, t: 0 };
    const pass = this.pass(project, cycle, lap);
    const now = this.on(project) ? this.playing(project, t, pass) : null;
    if (night) {
      // on the grid that is there already: the one of what the sequence plays, or the one in Composition
      const base = now && now.base && this.find(project, now.base.scene);
      const grid = !now
        ? project
        : base && base.data.ownGrid
          ? base.data
          : (!base && this.gap(project)) || project.composition || project;
      const kept = COMPOSITION_KEYS.map((name) => grid[name] ?? project[name]);
      const { border } = project.countdown;
      const key = `midnight ${night.id} ${border} ${kept.join()}`;
      let made = cache.items.get(key);
      if (!made) {
        made = this.build(project, { base: { scene: night.id }, over: [] }, 0, grid);
        if (border) {
          Borders.choose(made, border);
          made.borders.comes = false; // (there all the time)
        }
        made.timeline.on = false; // (no scene changes of the sequence's over it)
        cache.items.set(key, made);
      }
      return made;
    }
    const bars = project.timeline.bars;
    const key = [
      bars.indexOf(now.base),
      ...now.over.map(
        (o) => `${bars.indexOf(o.bar)}.${o.event ? o.event.scene || `${pass}.${o.event.index}` : ''}`
      ),
    ].join('|');
    let made = cache.items.get(key);
    if (!made) {
      made = this.build(project, now, pass);
      if (cache.items.size > 200) cache.items.clear();
      cache.items.set(key, made);
    }
    return made;
  },

  lap: 0, // the preview's lap that at() was asked for last (transitionAt)

  /* While the sequence plays, its takeovers' scenes made ready before they come (Generators.warm), one after the other: a
     shader first made as a scene comes in leaves the screens empty for seconds. */
  prepare(project, time) {
    if (!this.on(project)) return;
    const now = performance.now();
    if (now < this.preparing.at) return;
    this.preparing.at = now + 500;
    const { done } = this.preparing;
    for (const bar of this.bars(project)) {
      if (bar.kind !== 'random' || bar.rule.takes !== 'scenes') continue;
      const id = bar.rule.scenes.find((id) => this.find(project, id) && !(done.get(id) >= this.TRIES));
      if (!id) continue;
      const ready = Generators.warm(project, this.find(project, id), time);
      done.set(id, ready ? this.TRIES : (done.get(id) || 0) + 1);
      return;
    }
  },
  preparing: { at: 0, done: new Map() }, // scene id → how often it was tried (TRIES: enough)
  TRIES: 40,

  /* Where no base bar plays: an empty grid (nothing from the working setup), the shape of the first base
     scene (the first scene on any layer, or the working grid when the sequence has no scenes at all), so
     takeovers have cells to take. */
  gap(project) {
    const first =
      this.baseBars(project).find((bar) => bar.kind === 'scene') ||
      this.bars(project).find((bar) => bar.kind === 'scene');
    const scene = first && this.find(project, first.scene);
    const shape = scene ? this.dataOf(project, scene) : project;
    const defaults = Project.defaults();
    const data = {};
    for (const key of SCENE_KEYS) data[key] = defaults[key];
    for (const key of [...COMPOSITION_KEYS, 'background'])
      if (shape[key] !== undefined) data[key] = shape[key];
    data.cells = [];
    data.spans = [];
    return data;
  },

  /* A cell a 'groups' scene bar puts over another scene: its 'auto' settings follow its own scene, not the
     scene below, as far as a cell can say so (its filter and what is on or off; amounts are the picture's). */
  ownCell(cell, sceneData) {
    const data = Project.normalise(JSON.parse(JSON.stringify(sceneData)));
    const own = JSON.parse(JSON.stringify(cell));
    const set = (key, value) => {
      if (own[key] === 'auto' || own[key] === undefined) own[key] = value;
    };
    set('filter', data.look.filter);
    set('filterOn', data.look.filterOn);
    set('swaps', data.swaps.on ? 'on' : 'off');
    set('fourThree', data.fourThree ? 'on' : 'off');
    set('bulge', data.look.bulge ? 'on' : 'off');
    if (!(data.look.grain > 0 || data.look.dust > 0 || data.look.scanlines > 0 || data.look.vhs > 0))
      set('effects', 'off');
    if (!Effects.frameItemsOn(data) || data.frame.scope !== 'cell') set('frame', 'off');
    if (!data.logos.on) set('logo', 'off');
    if (!data.mosh.on) set('mosh', 'off');
    return own;
  },

  /* a scene's cells on another grid: each in its place in the order, then the `spare` ones, and over again where there are
     more places than cells */
  regrid(project, data, grid, spare = []) {
    const { cols, rows } = data;
    const cells = [...data.cells, ...spare];
    for (const name of COMPOSITION_KEYS) data[name] = grid[name] ?? project[name];
    if (data.cols === cols && data.rows === rows) return;
    data.spans = [];
    data.cells = Array.from({ length: data.cols * data.rows }, (_, i) => {
      if (i < cells.length || !cells.length) return cells[i] || newCell();
      const cell = JSON.parse(JSON.stringify(cells[i % cells.length]));
      return Object.assign(cell, { matrix: '', seed: (cell.seed ^ Math.imul(i, 0x9e3779b1)) >>> 0 });
    });
  },

  /* the project for what plays (see playing); `grid`: on that composition instead of the scene's own */
  build(project, now, pass, grid = null) {
    const clone = (value) => JSON.parse(JSON.stringify(value));
    const baseScene = now.base && this.find(project, now.base.scene);
    const data = clone(
      Object.assign({}, project, baseScene ? this.dataOf(project, baseScene) : this.gap(project))
    );
    if (!baseScene) data.cells = Array.from({ length: data.cols * data.rows }, newCell);
    if (grid) this.regrid(project, data, grid);
    const names = [baseScene ? baseScene.name : 'gap'];
    const claimed = []; // { layer, cells (null: all) }: what the higher layers took, which a mask below them leaves alone
    const free = () => MATRIX_GROUPS.find((name) => !data.cells.some((cell) => cell.matrix === name)) || '';
    for (const { bar, event } of now.over) {
      const layer = bar.layer;
      if (event && !event.scene) {
        claimed.push({ layer, cells: event.cells });
        const group = event.cells.length > 1 ? free() : '';
        for (const index of event.cells) {
          if (index >= data.cells.length) continue;
          data.cells[index] = Object.assign(newCell(), {
            source: clone(bar.rule.source),
            order: 'shuffle',
            swaps: 'off',
            matrix: group,
            seed:
              (project.timeline.seed ^
                Math.imul(event.index + 1, 0x27d4eb2d) ^
                Math.imul(pass + 3, 0x165667b1) ^
                ((bar.rule.salt || 0) << 7)) >>>
              0,
          });
        }
        names.push('takeover');
        continue;
      }
      const scene = this.find(project, event ? event.scene : bar.scene);
      const own = this.dataOf(project, scene);
      const { cells } = own;
      const sameGrid = cells.length === data.cells.length && own.cols === data.cols;
      const letters = new Set(cells.map((cell) => cell.matrix).filter(Boolean));
      if (bar.claim === 'groups' && sameGrid && letters.size) {
        // the scene's groups take letters the cells below don't use (once the cells they replace are gone)
        claimed.push({ layer, cells: cells.flatMap((cell, index) => (cell.matrix ? [index] : [])) });
        cells.forEach((cell, index) => {
          if (cell.matrix) data.cells[index] = Object.assign(this.ownCell(cell, own), { matrix: '' });
        });
        for (const letter of letters) {
          const to = free();
          cells.forEach((cell, index) => {
            if (cell.matrix === letter) data.cells[index].matrix = to;
          });
        }
      } else {
        claimed.push({ layer, cells: null });
        // the whole picture is this scene: its grid, cells, look and settings
        for (const key of SCENE_KEYS) data[key] = own[key]; // (undefined: saved before there was one)
      }
      names.push(scene.name);
    }
    data.ownGrid = true; // (what it's on by now is what it's drawn on)
    const made = Project.normalise(data);
    // a sequence loops scene by scene (see drawTransition), not cell by cell
    made.loop = Object.assign({}, made.loop, { on: false });
    made.sceneItem = now.base ? project.timeline.bars.indexOf(now.base) : -1;
    made.sceneName = names.join(' + ');
    made.claimed = claimed;
    return made;
  },

  /* The scene change around `time` → { name, amount (0 → 1 across the change), length } or null. Changes are
     the edges of scene bars (any layer) and of takeovers by scenes where the scenes playing before differ from those playing after. */
  transitionAt(project, time) {
    const timeline = project.timeline;
    if (!timeline || timeline.transition === 'cut' || !(timeline.length > 0) || !this.on(project))
      return null;
    const { total, cycle, t } = this.passAt(project, time);
    const loop = looping(project);
    const rolls = this.pass(project, cycle, this.lap);
    // the edges of every scene bar, on any layer, and of the takeovers by scenes (those of cells cut in and out)
    const edges = new Set([0, total]);
    for (const bar of this.bars(project)) {
      if (bar.kind === 'random' && bar.rule.takes === 'scenes')
        for (const event of this.events(project, bar, rolls, 1)) edges.add(event.start).add(event.end);
      if (bar.kind !== 'scene') continue;
      edges.add(bar.start);
      edges.add(Math.min(total, bar.start + bar.length));
    }
    // what the scene bars show at `at`: a change is where this differs on the two sides of an edge, so a bar cut
    // in two (B in the Sequencer) or two bars of the same scene end to end play on without one
    const look = (at, pass) => {
      const now = this.playing(project, at, pass);
      return [
        now.base ? now.base.scene : '',
        ...now.over
          .filter((o) => !o.event || o.event.scene)
          .map(
            (o) => `${o.bar.layer}:${o.event ? o.event.scene : o.bar.scene}:${o.event ? 'all' : o.bar.claim}`
          ),
      ].join('|');
    };
    const half = timeline.length / 2;
    for (const edge of edges) {
      if (Math.abs(t - edge) >= half) continue;
      const before = edge === 0 ? look(total - 1e-6, rolls - 1) : look(edge - 1e-6, rolls);
      if (before === (edge === total ? look(0, rolls + 1) : look(edge, rolls))) continue;
      const at = cycle * total + edge;
      // the very start and end of the render only get a transition when it loops
      if (!loop && (at < 1e-6 || (!showing(project) && at > project.exportDuration - 1e-6))) continue;
      return {
        name: timeline.transition,
        amount: 0.5 + (t - edge) / timeline.length,
        length: timeline.length,
      };
    }
    return null;
  },

  scratch: null,
  /* over the finished frame, in output coordinates (`ctx` may be scaled) */
  drawTransition(ctx, project, time) {
    if (project.sceneItem === undefined) return;
    const transition = this.transitionAt(project, time);
    if (!transition) return;
    const amount = clamp(transition.amount, 0, 1);
    const peak = 1 - Math.abs(amount - 0.5) * 2; // 0 → 1 at the change → 0
    const { width, height } = project;
    ctx.save();
    if (transition.name === 'black' || transition.name === 'white') {
      ctx.globalAlpha = peak;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = transition.name === 'black' ? '#000' : '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
      return;
    }
    // a TV transition: from and to are both this frame; it only shows `from` before the change, `to` after
    const scale = ctx.getTransform().a || 1;
    const canvas = ctx.canvas;
    if (!this.scratch || this.scratch.width !== canvas.width || this.scratch.height !== canvas.height)
      this.scratch = new OffscreenCanvas(canvas.width, canvas.height);
    const scratch = Compositor.use(this.scratch).getContext('2d');
    scratch.drawImage(canvas, 0, 0);
    const frameNo = Math.floor(time * project.fps + 1e-6);
    const random = seededRandom(
      (project.look.seed ^
        Math.imul(frameNo + 1, 0x85ebca77) ^
        Math.imul(project.sceneItem + 3, 0x9e3779b1)) >>>
        0
    );
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    Transitions.draw(
      ctx,
      transition.name,
      this.scratch,
      this.scratch,
      scale,
      { x: 0, y: 0, w: width, h: height },
      amount,
      random,
      `scene${project.sceneItem}`,
      project
    );
    ctx.restore();
  },
};

Bus.on('project', () => Scenes.stamp++);
