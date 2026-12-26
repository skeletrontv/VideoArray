/* genloop.js: live sources and the end of the composition: how a recipe gets from the last moment of a Clip back to its
 * first (gen.atLoop), and how it goes on in a Show that runs for hours.
 *
 * Defines: GEN_AT_LOOP, GenLoop
 *
 * With Seamless loop on (`looping`, core.js), Generators.drawCell hands every live cell to `draw`:
 *   'fit'         its movement is timed to end where it began. Turns, swings and drifts of the shaders become whole ones
 *                 (they are made again with LOOP: GEN_LAP in generators.js); a map that goes from place to place makes a
 *                 whole number of its cycles, the first place following the last (`cycles`, `wrap`).
 *   'transition'  for what never comes back, such as an endless scroll: for the loop's blend (project.loop.blend) from
 *                 time 0 on, what would follow the end goes over into the start with gen.loopEffect, a BLEND_MODES or
 *                 TRANSITIONS name. So the first frame follows from the last, as for clips (Schedule.loopBlend).
 *   'cut'         it just starts again.
 * 'auto' is Fit where that's possible without rushing or dragging it (`suits`), else Transition.
 *
 * A Show has no end. Shaders count time in 32 bits, which is too coarse after some hours, so there the pattern's own
 * time goes back to 0 every LONG seconds, fading over; each cell at another moment. Maps and screens don't need it.
 */
'use strict';

const GEN_AT_LOOP = { auto: 'Auto', fit: 'Fit', transition: 'Transition', cut: 'Cut' };

const GenLoop = {
  /* the shapes whose shaders come round (their code uses CYC, LAP, WAY…), or change so fast that nobody sees a cut */
  SHAPES: {
    ascii: ['noise', 'plasma', 'tunnel', 'rain', 'static', 'waves', 'blocks', 'cracks', 'datamosh', 'shards', 'spectrum', 'wireframe', 'bundles', 'contours', 'stretch'], // prettier-ignore
    lines: ['ridges', 'topo', 'warp', 'strings', 'moire', 'tunnel', 'terrain', 'loops'],
    forms: ['blobs', 'liquid', 'voxels', 'city', 'cubes', 'twist', 'gyroid'],
    dots: ['halftone'],
    vectors: ['rings', 'network', 'polygons', 'field'],
  },
  /* the maps' movements that go round in cycles */
  PLAYS: { seek: 'zoom', survey: 'survey', journey: 'journey', city: 'city' },
  SHORT: 10, // seconds of the pattern's own time under which its slow movements would have to rush

  /* While a map that fits is drawn: how many cycles the loop has, and beats; else 0 */
  cycles: 0,
  beats: 0,
  /* cycle `n` (or the nth of `each` things a cycle has), the first again after the last */
  wrap(n, each = 1) {
    return this.cycles ? mod(n, this.cycles * each) : n;
  },
  /* a speed (a beat) along something `long` that comes round: whole rounds a loop */
  pace(speed, long) {
    return this.beats ? (Math.max(1, Math.round((this.beats * speed) / long)) * long) / this.beats : speed;
  },
  /* a speed for sin(), whole turns in `long` seconds (as the shaders' CYC) */
  turns(speed, long) {
    return long ? (Math.max(1, Math.round((speed * long) / (2 * Math.PI))) * 2 * Math.PI) / long : speed;
  },

  /* the angle at `t` of what turns slowly, `speed` radians a second: whole turns in `long` seconds, or where even one would
     be a rush, there and back again */
  turned(speed, t, long) {
    if (!long) return t * speed;
    if (speed * long > Math.PI) return t * this.turns(speed, long);
    return ((speed * long) / 5) * Math.sin((2 * Math.PI * t) / long);
  },

  /* ── which way ── */

  /* can it end where it began? */
  fits(gen, project = Project.data) {
    if (gen.style === 'maps') {
      const linked = gen.link || (project.generators || []).some((one) => one.link && one.link === gen.id);
      return (
        !!this.PLAYS[gen.play] &&
        !linked &&
        gen.map !== 'auto' &&
        gen.sequence === 'off' &&
        gen.onCall === 'off' &&
        !(gen.scenes === 'project' && GenScenes.any(gen, project))
      );
    }
    const shapes = this.SHAPES[gen.style];
    if (!shapes) return false;
    if (gen.style !== 'ascii') return shapes.includes(GenShapes.picked(gen));
    const under = gen.pattern2 === 'none' || !(gen.mix > 0) || shapes.includes(gen.pattern2);
    return shapes.includes(gen.pattern) && under;
  },
  /* a map's whole cycles in `long` seconds, at least one → { count, beats, haste: how much faster than by itself } */
  rounds(gen, project, long) {
    const cycle = GenTour.beats(gen);
    const { tempo } = Generators.evenFlow(project, 0);
    const count = Math.max(1, Math.round((long * tempo) / cycle));
    return { count, beats: count * cycle, haste: (count * cycle) / (long * tempo) };
  },
  /* …without having to rush or drag? */
  suits(gen, project) {
    if (!this.fits(gen, project)) return false;
    const long = project.exportDuration;
    if (gen.style !== 'maps') return long * gen.speed >= this.SHORT;
    const { haste } = this.rounds(gen, project, long);
    return haste > 0.7 && haste < 1.45;
  },
  /* what it does at the loop point: 'fit' | 'transition' | 'cut' */
  way(gen, project) {
    if (gen.atLoop === 'cut' || gen.atLoop === 'transition') return gen.atLoop;
    if (gen.style === 'stills' && gen.atLoop === 'auto') return 'cut'; // (it is all cuts)
    if (gen.atLoop === 'fit') return this.fits(gen, project) ? 'fit' : 'transition';
    return this.suits(gen, project) ? 'fit' : 'transition';
  },

  /* What a recipe that fits adds to Generators.state (`long`: seconds in the loop) */
  state(gen, project, now, long, vary, u) {
    u.uLoop = long * gen.speed;
    if (gen.drift > 0) {
      const turns = Math.max(1, Math.round((long * gen.drift) / 4));
      u.uDrift = (((2 * turns * now) / long) % 2) + 0;
    }
    if (gen.style !== 'maps') return;
    const { beats } = this.rounds(gen, project, long);
    // (from a number of whole loops, so the callouts of the cycles before are there too)
    u.flow = 16 * beats + mod((now / long) * beats + vary.beats, beats);
    u.tempo = beats / long;
  },

  /* ── drawing ── */

  /* the transition going on at `time` → its effect, or null */
  at(gen, project, time) {
    if (!looping(project) || this.way(gen, project) !== 'transition') return null;
    const long = this.length(project);
    if (!(long > 0) || time < 0 || time >= long) return null;
    // (a computer that can't keep up gets the plain one, in the preview)
    return Compositor.light && TRANSITIONS[gen.loopEffect] ? 'crossfade' : gen.loopEffect;
  },
  length: (project) => Math.min(project.loop.blend || 0, project.exportDuration / 2),
  /* Is a TV or glitch transition mixing the picture now? (for the colour filter: Compositor.partNow) */
  mixing(gen, project, time) {
    return !!gen && !!TRANSITIONS[this.at(gen, project, time)];
  },

  /* Do cells differ at `time` by their seeds alone, whatever the recipe's Cells says? (The loop's glitches, and when a Show
     lets a pattern start again: onward) */
  apart(gen, project, time, cell) {
    if (looping(project)) return !['crossfade', null].includes(this.at(gen, project, time));
    return time + (cell.offset || 0) >= (this.LONG / Math.max(1, gen.speed)) * 0.75;
  },

  /* a live cell's picture at `time` in a composition that loops */
  draw(ctx, rect, gen, project, time, cell) {
    const paint = (now, to = ctx, box = rect) =>
      Generators.paint(to, box, gen, project, now, { t: Math.max(0, now), cell: cell.seed });
    if (this.way(gen, project) === 'fit') return this.fitted(ctx, rect, gen, project, time, cell);
    const effect = this.at(gen, project, time);
    if (!effect) return paint(time);
    const amount = time / this.length(project);
    this.over(ctx, rect, gen, project, time, cell, effect, amount, [
      (to, box) => paint(time + project.exportDuration, to, box),
      (to, box) => paint(time, to, box),
    ]);
  },

  fitted(ctx, rect, gen, project, time, cell) {
    const long = project.exportDuration;
    const now = mod(time, long);
    if (gen.style === 'maps') {
      const { count, beats } = this.rounds(gen, project, long);
      Object.assign(this, { cycles: count, beats });
    }
    try {
      Generators.paint(ctx, rect, gen, project, now, { t: now, cell: cell.seed, loop: long });
    } finally {
      Object.assign(this, { cycles: 0, beats: 0 });
    }
  },

  /* one picture over another ([from, to]: functions that draw them into a context and a box) */
  over(ctx, rect, gen, project, time, cell, effect, amount, [from, to]) {
    if (effect === 'crossfade') {
      from(ctx, rect);
      ctx.globalAlpha = amount;
      if (amount > 0) to(ctx, rect);
      ctx.globalAlpha = 1;
      return;
    }
    const m = ctx.getTransform();
    const scale = Math.hypot(m.a, m.b);
    const [w, h] = [rect.w, rect.h].map((v) => clamp(Math.ceil(v * scale - 1e-6), 1, 4096));
    const box = { x: 0, y: 0, w: rect.w, h: rect.h };
    const [old, fresh] = [from, to].map((draw, i) => {
      const side = GenScenes.scratch(i ? 'loopTo' : 'loopFrom', w, h, scale, gen.back, ctx);
      draw(side, box);
      return side.canvas;
    });
    const salt = (Math.imul(gen.seed + 1, 0x9e3779b1) ^ Number(cell.seed)) >>> 0;
    const name = 'loopMix';
    GenScenes.mixed(ctx, rect, { name, w, h, scale, back: gen.back, effect, amount, old, fresh, salt, id: `loop:${gen.id}:${cell.seed}`, time, project }); // prettier-ignore
  },

  /* ── a Show ── */

  LONG: 7200, // seconds of a pattern's own time (at speed 1 or less)
  FADE: 3,
  /* a live cell's picture at `time` in a composition that doesn't loop */
  onward(ctx, rect, gen, project, time, cell) {
    const paint = (t, to = ctx, box = rect) =>
      Generators.paint(to, box, gen, project, time, { t: Math.max(0, t), cell: cell.seed });
    const own = time + (cell.offset || 0);
    const long = this.LONG / Math.max(1, gen.speed);
    if (own < long * 0.75 || ['maps', 'screens', 'stills'].includes(gen.style)) return paint(own);
    const first = long * (1 - 0.25 * seededRandom(Number(cell.seed) * 3 + 77)());
    if (own < first) return paint(own);
    const laps = Math.floor((own - first) / long);
    const t = own - first - laps * long;
    if (t >= this.FADE) return paint(t);
    this.over(ctx, rect, gen, project, time, cell, 'crossfade', t / this.FADE, [
      (to, box) => paint(t + (laps ? long : first), to, box),
      (to, box) => paint(t, to, box),
    ]);
  },

  /* ── for the panel ── */

  says(gen, project) {
    if (Scenes.on(project)) return "The sequence's Change covers its loop.";
    if (showing(project)) return 'A Show has no end, so nothing loops.';
    if (!looping(project)) return 'Seamless loop is off in Render, so it cuts.';
    const way = this.way(gen, project);
    if (way === 'cut') return 'It starts again with a cut.';
    const seconds = Math.round(project.exportDuration * 10) / 10;
    if (way === 'fit') {
      if (gen.style !== 'maps') return `Its movement comes round in ${seconds} s.`;
      const { count } = this.rounds(gen, project, seconds);
      const what = this.PLAYS[gen.play];
      return `${count} ${count === 1 ? what : { city: 'cities' }[what] || `${what}s`} in ${seconds} s, then the first again.`;
    }
    const length = Math.round(this.length(project) * 10) / 10;
    if (!(length > 0)) return 'Loop blend is 0 s in Render, so it cuts.';
    const why = this.fits(gen, project)
      ? gen.atLoop === 'auto'
        ? `It can't come round in ${seconds} s without rushing. `
        : ''
      : 'It never comes back to where it began. ';
    return `${why}The effect takes ${length} s (Loop blend).`;
  },
};
