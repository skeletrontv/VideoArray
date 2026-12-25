/* borders.js: when the borders show. A border is drawn round the screens over whatever plays: the Gothic edge (gothic.js) or
 * the Outline (WallEdge, edge.js). Only one is ever there, and it comes and goes: it arrives, stays for a while following the
 * sound, leaves the way it came, and then there is none till the next visit.
 *
 * Defines: BORDER_WAYS, Borders
 *
 * Which border a scene has are its own settings (gothic.on, look.edge > 0; with both they take turns, a visit each). When
 * they come is the project's (project.borders, Borders.defaults), so a visit goes on across a change of scenes.
 *
 * The ways to come and go (BORDER_WAYS):
 *   glitch  one screen after another, in a random order, each breaking up on a hit, till all have it
 *   strobe  all together, flashing in time with the tempo (never more than SAFE a second) for longer and longer
 *   fade    all together, brighter on every hit
 * All of it is a function of the time, the seed and the sound's hits, never of the frame before, so a render matches the
 * preview. In a seamless loop whole visits fit in the loop. `asked` (the panel's Show now) is a visit out of turn: the preview's
 * alone, never saved or rendered.
 */
'use strict';

const BORDER_WAYS = { mix: 'Mix', glitch: 'Glitch', strobe: 'Strobe', fade: 'Fade' };

const Borders = {
  WAYS: ['glitch', 'strobe', 'fade'], // what Mix takes from
  GLITCHES: ['glitch', 'storm', 'pixelate', 'waves', 'channel'],
  EDGE: 5, //      seconds a border has to come, and to go
  SPREAD: 3.6, //  …over which a glitch's screens are spread
  BREAK: 0.45, //  seconds a screen breaks up
  STROBE: 2.6, //  …the strobe lasts
  FADE: 3.6, //    …the fade lasts
  WAIT: 0.8, //    how long it waits at most for a hit
  SAFE: 3, //      flashes a second at most (the photosensitivity limit)
  asked: null, //  { start, n }: Show now

  defaults() {
    return {
      comes: true, // comes and goes; false: always there
      way: 'mix', //  a BORDER_WAYS name
      stay: 20, //    seconds it stays
      rest: 40, //    seconds without one
      on: 'bass', //  the hits it comes and goes on: a GEN_SOURCES name
      seed: newSeed(),
    };
  },
  normalise(saved) {
    const fallback = this.defaults();
    const out = { ...fallback, ...(saved && typeof saved === 'object' ? saved : {}) };
    out.comes = out.comes !== false;
    if (!BORDER_WAYS[out.way]) out.way = fallback.way;
    if (!GEN_SOURCES[out.on]) out.on = fallback.on;
    out.stay = Number.isFinite(out.stay) ? clamp(out.stay, 1, 3600) : fallback.stay;
    out.rest = Number.isFinite(out.rest) ? clamp(out.rest, 0, 3600) : fallback.rest;
    if (!Number.isFinite(out.seed)) out.seed = fallback.seed;
    return out;
  },

  /* the borders a project (a scene) has: 'gothic', 'edge', both or none */
  kinds: (project) => [Gothic.on(project) && 'gothic', WallEdge.on(project) && 'edge'].filter(Boolean),
  on: (project) => Gothic.on(project) || WallEdge.on(project),

  /* what the panel's one choice sets: '' | 'gothic' | 'edge' | 'turns' */
  choice(project) {
    const kinds = this.kinds(project);
    return kinds.length > 1 ? 'turns' : kinds[0] || '';
  },
  choose(project, choice) {
    project.gothic.on = choice === 'gothic' || choice === 'turns';
    const outline = choice === 'edge' || choice === 'turns';
    project.look.edge = outline ? project.look.edge || 1 : 0;
  },

  /* ── the visits ── */

  /* The visit going on, or the next one → { n, start, at: the time by the same clock, edge, stay (seconds), end }. */
  visit(project, time) {
    const b = project.borders;
    const whole = 2 * this.EDGE + b.stay;
    let next = null;
    if (Countdown.live && this.asked) {
      const { start, n } = this.asked;
      if (time < start - 1e-6)
        this.asked = null; // (gone back)
      else next = { n, start, at: time, edge: this.EDGE, stay: b.stay, end: start + whole };
      if (next && time < next.end) return next;
    }
    const after = next ? next.end : -Infinity;
    const length = looping(project) ? project.exportDuration : 0;
    const at = length ? mod(time, length) : time;
    const cycles = length ? Math.max(1, Math.round(length / (whole + b.rest))) : 0;
    const cycle = length ? length / cycles : whole + b.rest;
    const by = cycle / (whole + b.rest); // whole visits in the loop: all a little longer or shorter
    for (let k = Math.max(0, Math.floor(at / cycle)); ; k++) {
      const n = length ? k % cycles : k;
      // somewhere in the first half of its break, but for the first, which comes at once
      const late = n ? 0.5 * b.rest * Countdown.hash(b.seed >>> 0, 0, n, 81) : 0;
      const start = k * cycle + late * by;
      const end = start + whole * by;
      if (at < end && (length || start >= after))
        return { n, start, at, edge: this.EDGE * by, stay: b.stay * by, end };
    }
  },

  /* which border a visit is */
  kindOf(project, n) {
    const kinds = this.kinds(project);
    return kinds[n % kinds.length];
  },
  wayOf(b, n) {
    if (b.way !== 'mix') return b.way;
    // each once in every three, in an order of its own
    const turn = Math.floor(n / 3);
    const ways = this.shuffled(this.WAYS, (i) => Countdown.hash(b.seed >>> 0, i, turn, 82));
    return ways[n % 3];
  },
  shuffled: (list, key) =>
    list
      .map((one, i) => [key(i), one])
      .sort((a, b) => a[0] - b[0])
      .map(([, one]) => one),

  /* flashes a second: in time with the tempo, SAFE at most */
  rate(project) {
    const bpm = Sound.reacting(project) && !Sound.liveOn() ? Sound.bpmNow(project) : 0; // (a live one's tempo sways)
    if (!(bpm > 0)) return 2.5;
    const beats = bpm / 60;
    return beats > this.SAFE
      ? beats / Math.ceil(beats / this.SAFE)
      : beats * Math.floor(this.SAFE / beats + 1e-6);
  },

  /* The border now → null, or { kind, screen(cell) → { light: 0–1, broken: 0–1 (how far through breaking up) or null, coming } }. */
  now(project, layout, time) {
    if (!this.on(project)) return null;
    const b = project.borders;
    const { n, start, at, edge, stay } = this.visit(project, time);
    const kind = this.kindOf(project, n);
    const all = (light) => ({ kind, n, screen: () => ({ light, broken: null }) });
    if (!b.comes) return all(1);
    if (at < start) return null;
    const leaves = start + edge + stay;
    const coming = at < leaves;
    const from = coming ? start : leaves;
    if (coming && at >= start + edge) return all(1);
    const by = edge / this.EDGE;

    // it waits for a hit, but not for long; with nothing to hear, not at all
    const hears = b.on !== 'off' && Sound.reacting(project);
    const heardAt = Sound.liveOn() && !Clock.playing ? Sound.time() : time;
    const hits = hears ? Gothic.hits(project, heardAt, b.on, 60, at - from + 0.5) : [];
    const moment = (due) => {
      if (at < due) return Infinity;
      if (!hears) return due;
      const wait = due + this.WAIT * by;
      let first = null; // (the newest come first)
      for (const { since } of hits) if (at - since >= due && at - since <= wait) first = at - since;
      return first === null ? (at >= wait ? wait : Infinity) : first;
    };
    const way = this.wayOf(b, n);

    if (way === 'glitch') {
      const cells = this.cells(project, layout);
      const order = this.shuffled(cells, (i) => Countdown.hash(b.seed >>> 0, cells[i], n, coming ? 83 : 84));
      return {
        kind,
        n,
        screen: (cell) => {
          const place = order.indexOf(cell) / Math.max(1, order.length - 1);
          const since = at - moment(from + place * this.SPREAD * by);
          if (since <= 0) return { light: coming ? 0 : 1, broken: null };
          if (since >= this.BREAK * by) return { light: coming ? 1 : 0, broken: null };
          return { light: 1, broken: since / (this.BREAK * by), coming };
        },
      };
    }

    const since = at - moment(from);
    if (since < 0) return all(coming ? 0 : 1);
    const gone = clamp(since / ((way === 'strobe' ? this.STROBE : this.FADE) * by), 0, 1);
    if (gone >= 1) return all(coming ? 1 : 0);
    if (way === 'strobe') {
      const share = coming ? 0.3 + 0.55 * gone : 0.85 - 0.55 * gone; // how much of each flash is lit
      return all(mod(since * this.rate(project), 1) < share ? 1 : 0);
    }
    const part = coming ? gone : 1 - gone;
    const there = part * part * (3 - 2 * part);
    const pulse = hits.length ? Math.exp(-hits[0].since / 0.22) : hears ? 0 : 1;
    return all(there * (1 - 0.6 * (1 - there) * (1 - pulse)));
  },

  /* the cells whose screens have a border */
  cells(project, layout) {
    const fed = Wall.fed(project.wall, project.cells.length)
      .map((screen) => screen.cell)
      .filter((cell) => layout.rects[cell]);
    if (fed.length) return [...new Set(fed)].sort((a, b) => a - b);
    return layout.rects.flatMap((rect, cell) => (rect ? [cell] : []));
  },

  /* ── drawing ── */

  /* Over the finished picture, if it is `kind`'s turn (each has its place in Compositor.finishOver). */
  draw(ctx, project, layout, time, kind) {
    const now = this.now(project, layout, time);
    if (!now || now.kind !== kind) return;
    const painter = kind === 'gothic' ? Gothic : WallEdge;
    const states = new Map(this.cells(project, layout).map((cell) => [cell, now.screen(cell)]));
    const lit = (cell) => (states.has(cell) && states.get(cell).broken === null ? states.get(cell).light : 0);
    if ([...states.keys()].some((cell) => lit(cell) > 0)) painter.draw(ctx, project, layout, time, lit);
    const scale = Math.abs(ctx.getTransform().a) || 1;
    for (const [cell, { broken, coming }] of states) {
      if (broken === null) continue;
      // the screen without it and with it, one breaking up into the other
      const rect = layout.rects[cell];
      const bare = Compositor.copyOf(ctx, rect, 3);
      painter.draw(ctx, project, layout, time, (other) => (other === cell ? 1 : 0));
      const edged = Compositor.copyOf(ctx, rect, 4);
      const { seed } = project.borders;
      const pick = Countdown.hash(seed >>> 0, cell, now.n, coming ? 85 : 86);
      const random = seededRandom((seed ^ Math.floor(time * 25 + 1e-6) ^ Math.imul(cell + 1, 7919)) >>> 0);
      const name = this.GLITCHES[Math.floor(pick * this.GLITCHES.length)];
      const [from, to] = coming ? [bare, edged] : [edged, bare];
      Transitions.draw(ctx, name, from, to, scale, rect, broken, random, `border${cell}`, project);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  },

  /* ── for the panel ── */

  /* a visit now: as it comes while playing, already there while paused */
  showNow(time) {
    const start = Clock.playing ? time : time - this.EDGE - 0.01;
    this.asked = { start, n: Math.floor(Math.random() * 6000) };
    Preview.dirty = true;
  },
  /* what is on the screens at `time`, in a few words */
  status(project, time) {
    if (!this.on(project)) return 'None in this scene';
    const { borders } = project;
    if (!borders.comes) return 'Always there';
    const was = Countdown.live;
    Countdown.live = true;
    const { n, start, at, edge, stay, end } = this.visit(project, time);
    Countdown.live = was;
    const name = this.kindOf(project, n) === 'gothic' ? 'Gothic' : 'Outline';
    if (at < start) {
      return `${name} in ${fmtTime(start - at, 0)}`;
    }
    const way = BORDER_WAYS[this.wayOf(borders, n)].toLowerCase();
    if (at < start + edge) return `${name} comes in · ${way}`;
    if (at < start + edge + stay) return `${name} stays ${fmtTime(start + edge + stay - at, 0)}`;
    return `${name} goes · ${way} · ${fmtTime(end - at, 0)}`;
  },
};
