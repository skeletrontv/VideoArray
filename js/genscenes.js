/* genscenes.js: a live source's own scene changes played with the project's Transitions (gen.scenes 'project').
 *
 * Defines: GEN_SCENES, GenScenes
 *
 * `changes` lists the latest moments a recipe went on to something else, one for each thing in it that does: another
 * pattern, shape, map or screen picked by Auto; a shot of a sequence; the next place of a tour; a journey's globe, map and
 * city; the next place of a wireframe, and its map becoming the city; a survey's next area, and its zoom in; a screen's
 * next view, layout or window; the Scan field's next land. `last` is the latest of them, in composition time.
 *
 * From there on, for the Transitions' Length (`swaps.transition`; at most half the way to the next change), `paint` mixes
 * two pictures with one of the effects picked in Transitions (`swaps.blends`; 'clip' needs a deck, so it is left out):
 * the recipe as it is now, and as it was on the last frame before the change. That one is a still, drawn once
 * and kept (`before`), so a change costs one more drawing and then only the mixing. It is drawn from the recipe at that
 * moment, never copied from what the screen showed, so a render, and a jump into the middle, match. Drawing it may meet
 * an earlier change still going on, which is then in it.
 *
 * Everything is worked out in Generators.paint, so cells, folders, matrix groups and the Live view all get it.
 */
'use strict';

const GEN_SCENES = { own: 'Its own', cut: 'Cut', project: 'Your Transitions' };

const GenScenes = {
  /* shapes that become another one by themselves: the beats between (as their shaders in genart.js count them) */
  RESETS: { barcode: 4, tiles: 8 },
  /* screens with another view, layout or window every gen.every beats (CAD only lights another tab) */
  MOVES: ['mission', 'code', 'nodes', 'console', 'hud', 'popups'],

  /* While a still from before a change is drawn with a live input: { beat, time }. Its beats are read as they were
     (Generators.beatAt, recent, MapMotion.beats): the input itself only knows the latest. */
  past: null,

  /* ── when ── */

  /* A recipe's latest changes → [{ n (which one), ago (beats since) or since (seconds), every (beats until the next) }] */
  changes(gen, state, project, now, look) {
    const out = [];
    const beat = Generators.beatAt(project, now);
    const flow = Generators.flowAt(project, now, beat);
    const part = flow - Math.floor(flow);
    const index = Math.max(0, beat.index);
    const shots = gen.style === 'maps' && gen.sequence !== 'off';
    const steps = gen.style === 'maps' ? this.steps(gen, state) : null;
    if (steps)
      out.push(...steps.list.map((one) => (one === gen.toured ? one : this.timed(one, state.tempo))));

    // Auto: another one picked, every gen.every beats
    const { phase, seed } = Generators.variation(gen, look.cell);
    const turn = Math.floor((index + phase) / gen.every);
    const inTurn = (index + phase) % gen.every;
    if (index - inTurn >= 1 && !shots && !(steps && steps.hidden)) {
      const [a, b] = Generators.picks(gen, seed, turn);
      const [wasA, wasB] = Generators.picks(gen, seed, turn - 1);
      if (a !== wasA || (b !== wasB && gen.mix > 0))
        out.push({ n: turn, ago: inTurn + part, every: gen.every });
    }
    if (shots && beat.index >= 0) {
      const { shot } = MapMotion.shot(gen, project, now, look);
      if (index - shot.beat >= 1) out.push({ n: index - shot.beat, ago: shot.beat + part, every: shot.long });
    }
    const name = gen.style === 'ascii' ? '' : Object.keys(GenShapes.of(gen))[state.uPattern];
    const reset = ['dots', 'vectors'].includes(gen.style) && this.RESETS[name];
    if (reset) {
      const into = state.uSeed % reset;
      if (index - into >= 1) out.push({ n: Math.floor(state.uSeed / reset), ago: into + part, every: reset });
    }
    if (gen.style === 'screens' && this.MOVES.includes(name)) {
      const n = Math.floor(state.flow / gen.every);
      out.push({ n, ago: state.flow - n * gen.every, every: gen.every });
    }
    if (gen.style === 'screens' && gen.panes !== 'off' && GEN_PANED.includes(name)) {
      const pen = new DeskPen(GenScreens.canvas('scratch', 1, 1), gen, state, 9, 9);
      const { n, ago, left } = GenScreens.due(pen, state.flow, gen.panes, 171);
      out.push({ n, ago, every: ago + left });
    }
    if (gen.style === 'screens' && name === 'field' && gen.terrain !== 'off') {
      const land = GenScans.land(new DeskPen(GenScreens.canvas('scratch', 1, 1), gen, state, 9, 9), state);
      out.push({ n: land.n, ago: land.ago, every: land.ago + land.left });
    }
    return out;
  },

  /* a change `ago` beats at a tempo of its own (Generators.evenFlow; unset: the project's beats), in seconds then */
  timed(one, tempo) {
    if (!tempo || one.ago === undefined) return one;
    return { n: one.n, since: one.ago / tempo, every: one.every / tempo };
  },

  /* …a map's own, by what plays on it; `hidden`: its kind of map isn't in the picture now */
  steps(gen, state) {
    const { play, pace } = gen;
    const list = [];
    let hidden = false;
    // `starts`: the steps of a cycle of `count` that are a change; `whole`: steps gone by in it
    const add = (n, whole, starts, count) => {
      const i = starts.findLastIndex((start) => start <= whole);
      const next = starts[i + 1] ?? count;
      list.push({ n: n * 10 + i, ago: (whole - starts[i]) * pace, every: (next - starts[i]) * pace });
    };
    if (GenTour.on(gen)) {
      const { n, into, every } = GenTour.moved(gen, state.flow);
      list.push({ n, ago: into, every });
    } else if (gen.toured) list.push(gen.toured); // (it follows one: GenLink)
    if (['drift', 'scroll', 'seek'].includes(play)) return { list, hidden };
    const flow = Math.max(0, state.flow);
    if (play === 'survey' && GenCalls.leads(gen, state)) {
      // hits run it: the next area, and closer to the one that is picked
      const turns = gen.callCount + 3;
      const [{ index }] = state.calls;
      const q = index % turns;
      const zoomed = q > gen.callCount;
      const hit = state.calls[zoomed ? q - gen.callCount - 1 : q];
      if (hit) list.push({ n: index - q + (zoomed ? 1 : 0), since: hit.since, every: 2 });
      return { list, hidden };
    }
    const count = play === 'journey' ? 10 : 8;
    let n = Math.floor(flow / pace / count);
    let whole = flow / pace - n * count;
    if (play === 'city' && gen.led) {
      n = gen.led.n;
      whole = Math.max(0, gen.led.into) / pace;
    }
    if (play === 'survey') add(n, whole, [0, 2], count);
    if (play === 'journey') {
      add(n, whole, Object.keys(GenJourney.STAGES).map(Number), count);
      hidden = whole < 3 || whole >= 7;
    }
    if (play === 'city') {
      add(n, whole, gen.start === 'city' ? [0] : [0, 1], Math.max(count, whole + 1));
      hidden = whole >= 1 || gen.start === 'city';
    }
    return { list, hidden };
  },

  /* The composition time at which Generators.flowAt is `flow` (beats, with the part of one) */
  timeAt(project, flow) {
    if (Math.abs(flow - Math.round(flow)) < 1e-4) flow = Math.round(flow);
    const index = Math.floor(flow);
    const part = flow - index;
    if (Sound.liveBeats(project)) {
      const beats = Sound.liveHits(project, 'beat');
      const hit = beats.findLast((one) => one.index === index);
      if (hit) return hit.clock + part * (hit.gap || 0.5);
      const newest = beats.at(-1);
      if (!newest || index < newest.index) return -1; // (long gone)
      return newest.clock + (flow - newest.index) * (newest.gap || 0.5);
    }
    if (!Sound.tempoOn(project) && !Sound.active(project)) return flow / 2;
    const times = Sound.beats(project);
    if (!times.length) return flow / 2;
    if (index < 0) return times[0] + flow / 2;
    if (index + 1 < times.length) return times[index] + part * (times[index + 1] - times[index]);
    const last = times.length - 1;
    const gap = last ? Math.max(0.1, times[last] - times[last - 1]) : 0.5;
    return times[last] + (flow - last) * gap;
  },

  /* The latest change at `now` → { n, time, gap (seconds to the next) }, or null: none yet */
  last(gen, project, now, look) {
    const linked = GenLink.follow(gen, project, now, look);
    if (linked) gen = linked.gen;
    const state = (linked && linked.state) || Generators.state(gen, project, now, look);
    const flow = Generators.flowAt(project, now, Generators.beatAt(project, now));
    let latest = null;
    for (const { n, ago, since, every } of this.changes(gen, state, project, now, look)) {
      const time =
        since === undefined ? this.timeAt(project, flow - ago) : Math.round((now - since) * 1e5) / 1e5;
      if (!(time > 1e-6) || time > now + 1e-6 || (latest && latest.time >= time)) continue;
      const next = since === undefined ? this.timeAt(project, flow - ago + every) : time + every;
      latest = { n, time, gap: next - time };
    }
    return latest;
  },

  /* ── with what ── */

  /* the effects it can pick from: those of Transitions, without transition clips */
  effects({ swaps }) {
    if (!swaps.blends.length || !(swaps.transition > 0)) return [];
    const list = swaps.blends.filter((name) => BLEND_MODES[name] || TRANSITIONS[name]);
    return list.length ? list : ['crossfade'];
  },

  /* what makes one cell's picks and noise differ from another's (cells playing it alike have the same) */
  salt(gen, look) {
    const own = gen.vary === 'off' || look.cell === null || look.cell === undefined ? 0 : Number(look.cell);
    return (Math.imul(gen.seed + 1, 0x9e3779b1) ^ Math.imul(own + 1, 0x85ebca77)) >>> 0;
  },

  /* The transition under way at `now` → { effect, amount (0–1), n, time (when it began) }, or null */
  at(gen, project, now, look) {
    if (gen.scenes !== 'project' || Compositor.light) return null;
    const effects = this.effects(project);
    if (!effects.length) return null;
    const change = this.last(gen, project, now, look);
    if (!change) return null;
    const amount = Math.max(0, now - change.time) / Math.min(project.swaps.transition, change.gap / 2);
    if (!(amount < 1)) return null;
    const random = seededRandom(
      (this.salt(gen, look) ^ project.swaps.seed ^ Math.imul(change.n + 1, 7919)) >>> 0
    );
    return { ...change, amount, effect: effects[Math.floor(random() * effects.length)] };
  },

  /* Is a TV or glitch transition mixing a live cell's picture? (Such a mix has a colour filter setting of its own.) */
  mixing(gen, project, now, look) {
    const change = gen ? this.at(gen, project, now, look) : null;
    return !!change && !!TRANSITIONS[change.effect];
  },

  /* ── drawing ── */

  /* the recipe without transitions of the project's (nor its own) */
  plain(gen) {
    return { ...gen, scenes: 'own', change: 'cut' };
  },

  /* What Generators.paint draws for a recipe whose scenes aren't its own */
  paint(ctx, rect, gen, project, now, look) {
    const plain = this.plain(gen);
    const change = this.at(gen, project, now, look);
    const m = ctx.getTransform();
    const scale = Math.hypot(m.a, m.b);
    const w = clamp(Math.ceil(rect.w * scale - 1e-6), 1, 4096);
    const h = clamp(Math.ceil(rect.h * scale - 1e-6), 1, 4096);
    const old = change && this.before(ctx, rect, w, h, scale, gen, project, now, look, change);
    if (!old) return Generators.paintNow(ctx, rect, plain, project, now, look);
    const box = { x: 0, y: 0, w: rect.w, h: rect.h };
    const { effect, amount, n } = change;
    const fresh = this.scratch('fresh', w, h, scale, gen.back, ctx);
    Generators.paintNow(fresh, box, plain, project, now, look);
    const salt = this.salt(gen, look);
    const id = `${gen.id}:${n}:${salt}`;
    this.mixed(ctx, rect, { name: 'mix', w, h, scale, back: gen.back, effect, amount, old, fresh: fresh.canvas, salt, id, time: now, project }); // prettier-ignore
  },

  /* Draw one picture going over into another (`old`, `fresh`: canvases of w × h) into rect. `name`: the scratch canvas
     to mix in; `salt`, `id`: what makes its noise its own. */
  mixed(ctx, rect, { name, w, h, scale, back, effect, amount, old, fresh, salt, id, time, project }) {
    const box = { x: 0, y: 0, w: rect.w, h: rect.h };
    const mix = this.scratch(name, w, h, scale, back, ctx);
    if (TRANSITIONS[effect]) {
      const frame = Math.floor(time * project.fps + 1e-6);
      const random = Effects.random(project, salt & 0xffff, frame, 23);
      Transitions.draw(mix, effect, old, fresh, scale, box, amount, random, id, project);
    } else {
      // a blend mode, as Compositor.drawLayer has it: mixed in, then on to the new picture alone
      const operation = BLEND_MODES[effect][1];
      const lay = (picture, alpha, how) => {
        mix.globalAlpha = alpha;
        mix.globalCompositeOperation = how;
        mix.drawImage(picture, 0, 0, w, h);
      };
      mix.setTransform(1, 0, 0, 1, 0, 0);
      lay(old, 1, 'source-over');
      if (operation === 'source-over') lay(fresh, amount, operation);
      else {
        lay(fresh, Math.min(1, amount * 2), operation);
        if (amount > 0.5) lay(fresh, amount * 2 - 1, 'source-over');
      }
    }
    ctx.drawImage(mix.canvas, 0, 0, rect.w * scale, rect.h * scale, rect.x, rect.y, rect.w, rect.h);
  },

  scratches: {},
  /* a canvas of w × h pixels, `scale` of them to an output pixel, filled with `back`, scaling pictures as `like` does
     → its context */
  scratch(name, w, h, scale, back, like) {
    const ctx = (this.scratches[name] ||= new OffscreenCanvas(w, h).getContext('2d'));
    return this.clean(ctx, w, h, scale, back, like);
  },
  clean(ctx, w, h, scale, back, like) {
    const canvas = Compositor.use(ctx.canvas);
    sizeCanvas(canvas, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = like.imageSmoothingQuality;
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    return ctx;
  },

  stills: [], // [{ ctx, key, used (performance.now()), busy }]
  KEEP: 1000, // ms a still nobody drew is left alone before its canvas goes to another

  /* The recipe as it was on the last frame before `change`, w × h pixels → its canvas; null while something it is drawn
     with is still being made (a shader, a land: the cell cuts then) */
  before(ctx, rect, w, h, scale, gen, project, now, look, change) {
    const { time } = change;
    const then = (Math.ceil(time * project.fps - 1e-6) - 1) / project.fps;
    if (then < 0) return null;
    const { low, light } = { low: Compositor.quality === 'low', light: Compositor.light };
    const own = { ...look, t: (look.t === undefined ? now : look.t) - (now - then) * (look.rate ?? 1) };
    if (own.t < 0) return null;
    // (`t` a hair off from frame to frame would be another key)
    const how = ctx.imageSmoothingQuality;
    const where = [w, h, rect.w, rect.h, how, low, light, GenScreens.flat, GenMaps.font, GenScreens.font];
    const heard = [look.test, look.strict, Generators.silent(project, look)];
    const key = JSON.stringify([gen, time, look.cell, heard, own.t.toFixed(3), where, project.swaps]);
    const at = performance.now();
    let still = this.stills.find((one) => one.key === key && one.ctx.canvas.width === w);
    if (!still) {
      still = this.stills.find((one) => !one.busy && at - one.used > this.KEEP);
      if (!still)
        this.stills.push((still = { ctx: new OffscreenCanvas(w, h).getContext('2d'), busy: false }));
      still.key = '';
      still.busy = true;
      const { shapes, missing } = Generators;
      const { past } = this;
      if (Sound.liveBeats(project)) {
        const beat = Sound.liveHits(project, 'beat').findLast((one) => one.clock < time - 1e-6);
        this.past = {
          beat: beat
            ? { index: beat.index, time: beat.clock, gap: beat.gap }
            : { index: -1, time: -Infinity },
          time,
        };
      }
      try {
        this.clean(still.ctx, w, h, scale, gen.back, ctx);
        Generators.paint(still.ctx, { x: 0, y: 0, w: rect.w, h: rect.h }, gen, project, then, own);
      } finally {
        this.past = past;
        still.busy = false;
        Generators.shapes = shapes; // (one more drawing now is no reason to work out the next frame smaller)
      }
      if (Generators.missing !== missing || (Generators.gl && !Generators.warm)) return null;
      still.key = key;
    }
    still.used = performance.now();
    return Compositor.use(still.ctx.canvas);
  },

  /* an edit may change what a still was drawn from (its leader, the beats) */
  forget() {
    for (const still of this.stills) still.key = '';
  },

  /* ── for the panel ── */

  /* why nothing would be seen of it, or what will be; '' when there's nothing to say */
  says(gen, project) {
    if (gen.scenes !== 'project') return '';
    if (!project.swaps.blends.length) return 'No effects are picked in Transitions, so it cuts.';
    if (!(project.swaps.transition > 0)) return 'The Blend in Transitions is 0 s, so it cuts.';
    if (!this.any(gen, project)) return this.never(gen);
    const count = this.effects(project).length;
    const only = count === 1 && this.effects(project)[0] === 'crossfade';
    if (only) return 'Only Crossfade is picked in Transitions. Add glitches there.';
    return `One of ${plural(count, 'effect')} from Transitions.`;
  },
  /* does it ever change scene? */
  any(gen, project) {
    if (gen.style === 'ascii') return gen.pattern === 'auto' || (gen.pattern2 === 'auto' && gen.mix > 0);
    if (gen.style === 'maps') {
      if (gen.sequence !== 'off' || ['survey', 'journey', 'city'].includes(gen.play)) return true;
      const leader = gen.link && GenLink.leader(gen, project);
      if (GenTour.on(leader || gen)) return true;
    }
    const picked = GenShapes.picked(gen);
    if (picked === 'auto') return true;
    return gen.style === 'screens'
      ? this.MOVES.includes(picked) ||
          (picked === 'field' && gen.terrain !== 'off') ||
          (GEN_PANED.includes(picked) && gen.panes !== 'off')
      : !!this.RESETS[picked] && gen.style !== 'bio';
  },
  never(gen) {
    if (gen.style === 'maps') return 'This one never changes scene. Try a tour, a sequence, or Map on Auto.';
    if (gen.style === 'screens') return 'This screen never changes scene. Try another, or Auto.';
    if (['angels', 'stills'].includes(gen.style)) return 'This one never changes scene.';
    const what =
      { forms: 'Shape', bio: 'Specimen', statues: 'Statue', crucifix: 'Design' }[gen.style] || 'Pattern';
    return `This one never changes scene. Set ${what} to Auto.`;
  },
};

Bus.on('project', () => GenScenes.forget());
