/* ahead.js: what the live sources about to come on need, made before they do, so no frame is late as they appear.
 *
 * Defines: Ahead
 *
 * While the preview plays, Preview.drawFrame calls `getReady` once a frame. It looks along the time to come, in steps of
 * EVERY s up to LEAD s from now (a step a frame after a jump), and asks Compositor.rehearse what will be on screen there: that goes through all the drawing as far as Generators.paint, which hands each
 * source to `heard` instead of drawing it. What they need is then made a little a frame:
 *   Picture slices  the flash limit's runs (GenSlices.catchUp)
 *   Statues         the scans loaded, their blocks (Statues.getReady: a worker)
 *   Maps            the land loaded, and the numbers and wireframe cities on it (GenShow.getReady)
 * All of it lands in the caches the drawing looks in anyway, and is the same as made there: a render, which never comes here,
 * shows the same.
 */
'use strict';

const Ahead = {
  LEAD: 14, //  s
  EVERY: 0.4, // s between two looks
  SHARE: 2, //  ms a frame (what can't be split may take longer: one such piece a frame)
  STYLES: new Set(['stills', 'statues', 'maps']),
  planning: false, // while Compositor.rehearse runs
  reached: -1, // the time looked at last
  waiting: new Map(), // "recipe|cell|time" → { gen, project, now, look, rect, until, tries }

  getReady(project, { time, lap = 0 }, scale) {
    const started = performance.now();
    if (!Generators.sent(project).some((gen) => this.STYLES.has(gen.style))) return this.clear();
    if (Sound.liveOn()) GenSlices.jobs.clear(); // (nobody knows what it will hear)
    if (this.reached < time || this.reached > time + this.LEAD) this.reached = time; // (begun, or jumped)
    if (this.reached + this.EVERY <= time + this.LEAD) {
      this.reached += this.EVERY;
      this.plan(project, this.reached, lap, scale);
    }
    GenSlices.catchUp(time, started + this.SHARE);
    // (at least one a frame, however long the slices take)
    for (const [key, one] of [...this.waiting]) {
      if (started > one.until || this.make(one)) this.waiting.delete(key);
      if (performance.now() - started > this.SHARE) break;
    }
  },
  clear() {
    this.waiting.clear();
    GenSlices.jobs.clear();
  },

  /* asks for everything on screen at a time to come */
  plan(project, at, lap, scale) {
    if (!showing(project) && at >= project.exportDuration) {
      at -= project.exportDuration;
      lap++;
      if (at >= project.exportDuration) return;
    }
    const seen = Scenes.lap;
    this.planning = true;
    try {
      const shown = Scenes.at(project, at, lap);
      Compositor.rehearse(shown, Layout.compute(shown), at, scale);
    } finally {
      this.planning = false;
      Scenes.lap = seen;
    }
  },
  /* from Generators.paint: `gen` will be drawn like this */
  heard(rect, gen, project, now, look) {
    if (gen.style === 'stills') {
      if (!Sound.liveOn()) Generators.state(gen, project, now, { ...look, aspect: rect.w / rect.h });
    } else if (this.STYLES.has(gen.style)) {
      const until = performance.now() + this.LEAD * 1000;
      this.waiting.set(`${gen.id}|${look.cell ?? ''}|${now.toFixed(1)}`, {
        gen,
        project,
        now,
        look,
        rect,
        until,
        tries: 0,
      });
    }
  },

  /* one source's needs, as far as they fit in this frame → is it all there? */
  make(one) {
    const { gen, project, now, look, rect } = one;
    // (what is there already takes next to nothing, so each try gets further; on a slow computer too)
    const end = performance.now() + this.SHARE + one.tries++ * 0.5;
    if (gen.style === 'statues') {
      if (!Statues.has(GenStatues.scans(gen))) return false;
      GenStatues.getReady(gen, Generators.state(gen, project, now, look));
      return true;
    }
    const { gen: its, state } = Generators.playing(gen, project, now, look);
    if (!GenMaps.ready(its) || !GenMaps.land(its)) return false;
    if (its.play === 'drift' || Sound.liveOn()) return true;
    return GenShow.getReady(its, state, { ...rect, x: 0, y: 0 }, () => performance.now() > end);
  },
};
