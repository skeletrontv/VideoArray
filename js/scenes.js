/* scenes.js: scenes (named, saved setups) and the sequence: bars of scenes and random takeovers on layers.
 *
 * Defines: SCENE_KEYS, SCENE_TRANSITIONS, Scenes
 *
 * A scene is a saved setup: the grid, the cells and their sources (matrix groups included), and the Transitions
 * (swaps), Look, Frame, Logos and Mosh settings (SCENE_KEYS). Output size, frame rate, sound, render length, loop
 * and the wall stay the project's. A scene is a snapshot: its `data` shares nothing with the working setup or
 * another scene, and only Save (Scenes.save, the open scene) or the sequencer's own bar edits change a scene.
 * The open scene (project.openScene) is the one the Scenes view opened into the working setup; edits change the
 * working setup only, and Scenes.dirty says when it differs from the saved scene.
 *
 * The sequence (project.timeline) is bars on layers, and it only ever plays saved scenes, never the working
 * setup. Layer 0 is the base: the scene its bar names plays the whole grid (its own grid, look and settings);
 * where no base bar plays the grid is empty (Scenes.gap). A bar on a higher layer only takes over the cells it
 * claims: a scene bar the whole picture (claim 'all': its grid, cells, look and settings) or only the cells of
 * its matrix groups ('groups'; those cells carry the scene's filter and on/off choices, see ownCell; a scene
 * without groups, or on another grid, covers all); a random bar is a rule (every, lasts, screens, chance, source)
 * that the seed rolls into takeovers,
 * each claiming some cells for a while with one source, as a matrix group when the wall has screens. Higher
 * layers win. The sequence repeats after its last bar. Its random rolls come only from timeline.seed, the bar's
 * salt and the pass (Scenes.events), never from Math.random(), so a render matches the preview and the same seed
 * gives the same file. With timeline.live the preview adds its lap count, so each lap rolls fresh.
 *
 * Scenes.at(project, time, lap) gives the project to draw at `time`: the project itself, or (sequence on) a copy
 * built from what plays then, cached until the project changes. Clips keep counting the project's time, so a
 * scene that comes back carries on where its clips would be. Base scene changes get a whole-frame transition (a
 * cut, a dip to black or white, or a TV transition, drawn by Compositor.finish through Scenes.drawTransition);
 * takeovers cut in and out.
 */
'use strict';

const SCENE_KEYS = [
  'cols',
  'rows',
  'cellShape',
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
];

const SCENE_TRANSITIONS = {
  cut: 'Cut',
  black: 'Dip to black',
  white: 'Dip to white',
  ...Object.fromEntries(Object.entries(TRANSITIONS).map(([name, [label]]) => [name, label])),
};

const Scenes = {
  stamp: 0, // bumped on every project change: copies made before it are stale
  cache: { base: null, stamp: -1, items: new Map(), events: new Map() },

  snapshot(project) {
    const data = {};
    for (const key of SCENE_KEYS) data[key] = JSON.parse(JSON.stringify(project[key]));
    return data;
  },

  find(project, id) {
    return (project.scenes || []).find((scene) => scene.id === id) || null;
  },

  /* Save: the working setup becomes the open scene (a fresh copy). Returns the scene, or null. */
  save(project) {
    const scene = this.find(project, project.openScene);
    if (!scene) return null;
    scene.data = this.snapshot(project);
    return scene;
  },

  /* a scene's data as the working setup would hold it (normalised: settings it lacks get their defaults) */
  normalised(data) {
    return this.snapshot(Project.normalise(JSON.parse(JSON.stringify(data))));
  },

  /* Has the working setup changed since the open scene was saved? (cached until the project changes) */
  dirtyCache: { stamp: -1, value: false },
  dirty(project) {
    const scene = this.find(project, project.openScene);
    if (!scene) return false;
    const cache = this.dirtyCache;
    if (cache.stamp === this.stamp && cache.project === project) return cache.value;
    const value = JSON.stringify(this.snapshot(project)) !== JSON.stringify(this.normalised(scene.data));
    Object.assign(cache, { stamp: this.stamp, project, value });
    return value;
  },

  /* a new bar's rule for random takeovers */
  ruleDefaults() {
    return { every: [10, 30], last: [5, 15], screens: [2, 6], chance: 70, source: null, salt: 0 };
  },

  /* The sequence's playable bars: a length, and a scene that exists (scene bars) or a source (random bars). */
  bars(project) {
    const timeline = project.timeline;
    if (!timeline || !Array.isArray(timeline.bars)) return [];
    return timeline.bars.filter(
      (bar) =>
        bar.length > 0 &&
        (bar.kind === 'random' ? bar.rule && bar.rule.source : this.find(project, bar.scene))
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

  /* The stretch of the base layer around `time`, in the project's time → { bar (or null), index (its place in
     the base layer, -1 for a gap), start, end, cycle, count }, or null with the sequence off. */
  span(project, time) {
    if (!this.on(project)) return null;
    const total = this.total(project);
    const cycle = Math.floor(time / total + 1e-9);
    const t = time - cycle * total;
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
     The order of the random() calls below decides what a saved sequence shows: keep it. */
  events(project, bar, pass, cellCount) {
    const rule = bar.rule;
    const key = JSON.stringify([project.timeline.seed, bar.start, bar.length, rule, pass, cellCount]);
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
    let t = bar.start + between(rule.every) / 2;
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
    if (cache.size > 500) cache.clear();
    cache.set(key, out);
    return out;
  },

  /* the pass that random bars roll for: the sequence's own repeats, and (live) the preview's laps */
  pass(project, cycle, lap) {
    return cycle + (project.timeline.live ? (lap || 0) * 7919 : 0);
  },

  /* What plays at `t` in a pass → { base (bar or null), over: [{ bar, event? }] } (lowest layer first). */
  playing(project, t, pass) {
    const bars = this.bars(project);
    const over = [];
    for (const bar of bars.filter((b) => (b.layer || 0) > 0).sort((a, b) => a.layer - b.layer)) {
      if (t < bar.start || t >= bar.start + bar.length) continue;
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
    if (project.sceneItem !== undefined || !this.on(project)) return project;
    const cache = this.cache;
    if (cache.base !== project || cache.stamp !== this.stamp) {
      cache.base = project;
      cache.stamp = this.stamp;
      cache.items = new Map();
    }
    const total = this.total(project);
    const cycle = Math.floor(time / total + 1e-9);
    const t = time - cycle * total;
    const pass = this.pass(project, cycle, lap);
    const now = this.playing(project, t, pass);
    const bars = project.timeline.bars;
    const key = [
      bars.indexOf(now.base),
      ...now.over.map((o) => `${bars.indexOf(o.bar)}.${o.event ? `${pass}.${o.event.index}` : ''}`),
    ].join('|');
    let made = cache.items.get(key);
    if (!made) {
      made = this.build(project, now, pass);
      if (cache.items.size > 200) cache.items.clear();
      cache.items.set(key, made);
    }
    return made;
  },

  /* Where no base bar plays: an empty grid (nothing from the working setup), the shape of the first base
     scene (the first scene on any layer, or the working grid when the sequence has no scenes at all), so
     takeovers have cells to take. */
  gap(project) {
    const first =
      this.baseBars(project).find((bar) => bar.kind === 'scene') ||
      this.bars(project).find((bar) => bar.kind === 'scene');
    const scene = first && this.find(project, first.scene);
    const shape = scene ? scene.data : project;
    const defaults = Project.defaults();
    const data = {};
    for (const key of SCENE_KEYS) data[key] = defaults[key];
    for (const key of ['cols', 'rows', 'cellShape', 'gap', 'background', 'fourThree'])
      if (shape[key] !== undefined) data[key] = shape[key];
    data.cells = [];
    data.spans = [];
    return data;
  },

  /* A cell a 'groups' scene bar puts over another scene: its 'auto' settings follow its own scene, not the
     scene below, as far as a cell can say so (its filter and what is on or off; amounts are the picture's). */
  ownCell(cell, scene) {
    const data = Project.normalise(JSON.parse(JSON.stringify(scene.data)));
    const own = JSON.parse(JSON.stringify(cell));
    const set = (key, value) => {
      if (own[key] === 'auto' || own[key] === undefined) own[key] = value;
    };
    set('filter', data.look.filter);
    set('swaps', data.swaps.on ? 'on' : 'off');
    set('fourThree', data.fourThree ? 'on' : 'off');
    if (!(data.look.grain > 0 || data.look.dust > 0 || data.look.scanlines > 0 || data.look.vhs > 0))
      set('effects', 'off');
    if (!Effects.frameItemsOn(data) || data.frame.scope !== 'cell') set('frame', 'off');
    if (!data.logos.on) set('logo', 'off');
    if (!data.mosh.on) set('mosh', 'off');
    return own;
  },

  /* the project for what plays (see playing) */
  build(project, now, pass) {
    const clone = (value) => JSON.parse(JSON.stringify(value));
    const baseScene = now.base && this.find(project, now.base.scene);
    const data = clone(Object.assign({}, project, baseScene ? baseScene.data : this.gap(project)));
    if (!baseScene) data.cells = Array.from({ length: data.cols * data.rows }, newCell);
    const names = [baseScene ? baseScene.name : 'gap'];
    const free = () => MATRIX_GROUPS.find((name) => !data.cells.some((cell) => cell.matrix === name)) || '';
    for (const { bar, event } of now.over) {
      if (event) {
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
      const scene = this.find(project, bar.scene);
      const cells = scene.data.cells;
      const sameGrid = cells.length === data.cells.length && scene.data.cols === data.cols;
      const letters = new Set(cells.map((cell) => cell.matrix).filter(Boolean));
      if (bar.claim === 'groups' && sameGrid && letters.size) {
        // the scene's groups take letters the cells below don't use (once the cells they replace are gone)
        cells.forEach((cell, index) => {
          if (cell.matrix) data.cells[index] = Object.assign(this.ownCell(cell, scene), { matrix: '' });
        });
        for (const letter of letters) {
          const to = free();
          cells.forEach((cell, index) => {
            if (cell.matrix === letter) data.cells[index].matrix = to;
          });
        }
      } else {
        // the whole picture is this scene: its grid, cells, look and settings
        for (const key of SCENE_KEYS) data[key] = clone(scene.data[key]);
      }
      names.push(scene.name);
    }
    const made = Project.normalise(data);
    // a sequence loops scene by scene (see drawTransition), not cell by cell
    made.loop = Object.assign({}, made.loop, { on: false });
    made.sceneItem = now.base ? project.timeline.bars.indexOf(now.base) : -1;
    made.sceneName = names.join(' + ');
    return made;
  },

  /* The base scene change around `time` → { name, amount (0 → 1 across the change), length } or null. Changes
     are the base layer's boundaries where what plays before differs from what plays after. */
  transitionAt(project, time) {
    const timeline = project.timeline;
    if (!timeline || timeline.transition === 'cut' || !(timeline.length > 0) || !this.on(project))
      return null;
    const total = this.total(project);
    const cycle = Math.floor(time / total + 1e-9);
    const t = time - cycle * total;
    const loop = project.loop && project.loop.on;
    const base = this.baseBars(project);
    const edges = new Set([0, total]);
    for (const bar of base) {
      edges.add(bar.start);
      edges.add(Math.min(total, bar.start + bar.length));
    }
    const half = timeline.length / 2;
    for (const edge of edges) {
      if (Math.abs(t - edge) >= half) continue;
      const before = this.baseAt(project, edge === 0 ? total - 1e-6 : edge - 1e-6);
      const after = this.baseAt(project, edge === total ? 0 : edge);
      if (before === after) continue;
      const at = cycle * total + edge;
      // the very start and end of the render only get a transition when it loops
      if (!loop && (at < 1e-6 || at > project.exportDuration - 1e-6)) continue;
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
    const scratch = this.scratch.getContext('2d');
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
      `scene${project.sceneItem}`
    );
    ctx.restore();
  },
};

Bus.on('project', () => Scenes.stamp++);
