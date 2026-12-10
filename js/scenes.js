/* scenes.js: scenes (saved setups) and the timeline that plays them in turn.
 *
 * Defines: SCENE_KEYS, SCENE_TRANSITIONS, Scenes
 *
 * A scene is a saved setup: the grid, the cells and their sources, and the Transitions (swaps), Look, Frame, Logos and Mosh
 * settings (SCENE_KEYS). Output size, frame rate, sound, render length and loop stay the project's. The timeline
 * plays scenes one after another for set lengths, repeating after the last, with a whole-frame transition at
 * each change: a cut, a dip to black or white, or one of the TV transitions (drawn out on the outgoing scene up
 * to the change and in on the incoming one after it, so only one scene is ever drawn).
 *
 * Scenes.at(project, time) gives the project to draw at `time`: the project itself, or (timeline on) a copy
 * made from the scene playing then, cached until the project changes. Clips keep counting the project's time,
 * so a scene that comes back carries on where its clips would be. Compositor.finish draws the transitions
 * (Scenes.drawTransition), so the preview and the render get the same ones.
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
  cache: { base: null, stamp: -1, items: new Map() },

  snapshot(project) {
    const data = {};
    for (const key of SCENE_KEYS) data[key] = JSON.parse(JSON.stringify(project[key]));
    return data;
  },

  find(project, id) {
    return (project.scenes || []).find((scene) => scene.id === id) || null;
  },

  /* the timeline's playable items: a scene that exists and a length */
  items(project) {
    const timeline = project.timeline;
    if (!timeline) return [];
    return timeline.items.filter((item) => item.length > 0 && this.find(project, item.scene));
  },

  on(project) {
    return !!(project.timeline && project.timeline.on && this.items(project).length);
  },

  total(project) {
    return this.items(project).reduce((sum, item) => sum + item.length, 0);
  },

  /* where `time` falls → { index, start, end, cycle } in the project's time, or null */
  span(project, time) {
    if (!this.on(project)) return null;
    const items = this.items(project);
    const total = this.total(project);
    const cycle = Math.floor(time / total + 1e-9);
    let start = cycle * total;
    for (let index = 0; index < items.length; index++) {
      const end = start + items[index].length;
      if (time < end - 1e-9 || index === items.length - 1)
        return { index, start, end, cycle, count: items.length };
      start = end;
    }
    return null;
  },

  /* the project to draw at `time` */
  at(project, time) {
    if (project.sceneItem !== undefined || !this.on(project)) return project;
    const span = this.span(project, time);
    if (!span) return project;
    const cache = this.cache;
    if (cache.base !== project || cache.stamp !== this.stamp) {
      cache.base = project;
      cache.stamp = this.stamp;
      cache.items = new Map();
    }
    let made = cache.items.get(span.index);
    if (!made) {
      const scene = this.find(project, this.items(project)[span.index].scene);
      const data = JSON.parse(JSON.stringify(Object.assign({}, project, scene.data)));
      made = Project.normalise(data);
      // a timeline loops scene by scene (see drawTransition), not cell by cell
      made.loop = Object.assign({}, made.loop, { on: false });
      made.sceneItem = span.index;
      made.sceneName = scene.name;
      cache.items.set(span.index, made);
    }
    return made;
  },

  /* the scene change around `time` → { name, amount (0 → 1 across the change), length } or null */
  transitionAt(project, time) {
    const timeline = project.timeline;
    if (!timeline || timeline.transition === 'cut' || !(timeline.length > 0)) return null;
    const span = this.span(project, time);
    if (!span) return null;
    const loop = project.loop && project.loop.on;
    const length = Math.min(timeline.length, span.end - span.start);
    const half = length / 2;
    // the very start and end of the render only get a transition when it loops, or the timeline repeats
    if (time - span.start < half) {
      if (span.index === 0 && span.cycle === 0 && !loop) return null;
      return { name: timeline.transition, amount: 0.5 + (time - span.start) / length, length };
    }
    if (span.end - time <= half) {
      const last = span.index === span.count - 1;
      if (last && !loop && span.end >= project.exportDuration - 1e-6) return null;
      return { name: timeline.transition, amount: 0.5 - (span.end - time) / length, length };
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
