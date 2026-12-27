/* eventname.js: the event's name over three screens side by side (the arms of a cross), a word on each: now and then two lines
 * of up to three words come over whatever plays, the first only briefly, breaking up into the second.
 *
 * Defines: EventName
 *
 * Settings: Project.data.eventName (EventName.defaults), the project's, not a scene's. Drawn by Compositor.finishOver after the
 * scene changes, the masks and the countdown. The screens are the countdown's row of three (Countdown.row). The lettering is the
 * Gothic edge's own (Gothic.word), so there is no typeface to wait for, and each word is drawn once and kept.
 *
 * When it comes: every so many seconds (`every`, the first one FIRST seconds in), and each time the sequence comes to a scene (`scene`,
 * `after` seconds into it); where the two would meet, or nearly, only the scene's comes. With `apart` the first line comes with the scene alone, and at any other time there is only the second. It gives way to the countdown whenever that matters (blocked):
 * its checks, the last ten minutes, midnight and the year. Digits that only flicker by before that wait instead (takes).
 * All of it is a function of the time, the settings and the countdown's clock, so a render matches the preview. `asked` (the panel's
 * Show now) is a visit out of turn: the preview's alone, never saved or rendered.
 */
'use strict';

const EventName = {
  FIRST: 5, //     seconds in, the first of the regular ones comes
  GLITCH: 0.45, // seconds a screen breaks up: as it comes, between the two lines and as it goes
  APART: 0.12, //  …each screen so much after the one left of it
  LAST: 600000, // ms before midnight from which the screens are the countdown's
  GLITCHES: ['static', 'channel', 'power', 'storm', 'squash', 'tear', 'vhs', 'glitch'],
  MIX: ['static', 'storm', 'squash', 'tear'], // what Mix takes from: Very light ones without colours of their own
  asked: null, //  the time Show now was pressed at

  defaults() {
    return {
      on: false,
      first: '', //           what comes first, a word a screen ('|' between them where a screen has more)
      name: '', //            …and what that breaks up into
      brief: 2, //            seconds of the first
      stay: 5, //             …of the second
      every: 180, //          seconds from one to the next (0: only with the scene)
      scene: '', //           a scene's id: also each time the sequence comes to it
      after: 8, //            …so many seconds into it
      apart: true, //         the first line comes with the scene alone (once there is one)
      colour: '#ffffff',
      colour2: '#ffffff', //  the second line's
      backdrop: 0.7, //       how dark the picture gets behind the words
      glitch: 'mix', //       one of GLITCHES, or 'mix'
      seed: newSeed(),
    };
  },
  normalise(saved) {
    const fallback = this.defaults();
    const out = { ...fallback, ...(saved && typeof saved === 'object' ? saved : {}) };
    const within = (key, min, max) =>
      (out[key] = Number.isFinite(out[key]) ? clamp(out[key], min, max) : fallback[key]);
    out.on = !!out.on;
    out.apart = out.apart !== false;
    for (const key of ['first', 'name', 'scene']) out[key] = String(out[key] ?? '');
    within('brief', 1, 60);
    within('stay', 1, 60);
    within('every', 0, 3600);
    within('after', 0, 3600);
    within('backdrop', 0, 1);
    for (const key of ['colour', 'colour2']) if (!/^#[0-9a-f]{6}$/i.test(out[key])) out[key] = fallback[key];
    if (out.glitch !== 'mix' && !this.GLITCHES.includes(out.glitch)) out.glitch = fallback.glitch;
    if (!Number.isFinite(out.seed)) out.seed = fallback.seed;
    return out;
  },

  /* the lines a visit has, in turn → [{ words: one a screen, seconds, colour }] (`usual`: one of the regular ones, with a scene for the others) */
  lines(e, usual = false) {
    const skips = usual && e.apart;
    return [
      { words: this.words(e.first), seconds: e.brief, colour: e.colour },
      { words: this.words(e.name), seconds: e.stay, colour: e.colour2 },
    ].filter(({ words }, n) => words.some(Boolean) && !(skips && n === 0));
  },
  /* a line shared out over three screens: a word each, one alone in the middle, two on the outer ones; more than three so that
     the longest part is as short as can be */
  words(text) {
    const plain = (part) => part.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toUpperCase(); // prettier-ignore
    if (text.includes('|')) return [0, 1, 2].map((i) => plain(text.split('|')[i] || ''));
    const words = plain(text).split(' ').filter(Boolean);
    if (words.length < 2) return ['', words[0] || '', ''];
    if (words.length === 2) return [words[0], '', words[1]];
    let best = null;
    for (let a = 1; a < words.length - 1; a++)
      for (let b = a + 1; b < words.length; b++) {
        const parts = [words.slice(0, a), words.slice(a, b), words.slice(b)].map((part) => part.join(' '));
        const longest = Math.max(...parts.map((part) => part.length));
        if (!best || longest < best.longest) best = { parts, longest };
      }
    return best.parts;
  },

  on(project) {
    const e = project.eventName;
    return !!(e && e.on && this.lines(e).length);
  },
  /* seconds a visit lasts */
  long: (lines) => lines.reduce((sum, line) => sum + line.seconds, 0),
  cells: (project) => Countdown.row((project.wall && project.wall.screens) || [], project.cells.length),

  /* ── when ── */

  /* when it comes with its scene, of the visits that are there at some moment from `from` to `to` */
  withScene(project, from, to) {
    const e = project.eventName;
    if (!e.scene || !Scenes.on(project)) return [];
    const long = this.long(this.lines(e));
    const bars = Scenes.baseBars(project).filter((bar) => bar.scene === e.scene && bar.length > e.after);
    const { total, cycle } = Scenes.passAt(project, Math.max(0, from - long));
    const out = [];
    if (!bars.length) return out;
    for (let n = cycle; n * total <= to; n++)
      for (const bar of bars) {
        const start = n * total + bar.start + e.after;
        if (start <= to && start + long > from) out.push(start);
      }
    return out;
  },

  /* the visit going on at `time` → { at: seconds into it, lines }, or null; with nothing said of the countdown yet */
  visit(project, time) {
    const e = project.eventName;
    const lines = this.lines(e);
    const long = this.long(lines);
    if (Countdown.live && this.asked !== null) {
      const at = time - this.asked;
      if (at >= 0 && at < long) return { at, lines };
      this.asked = null;
    }
    const length = looping(project) ? project.exportDuration : Infinity;
    if (length < Infinity) time = mod(time, length);
    const whole = (start, lasts = long) => start + lasts <= length; // (none is cut off by the loop)
    const scene = this.withScene(project, time, time).filter((start) => whole(start));
    if (scene.length) return { at: time - scene[scene.length - 1], lines };
    const usual = this.lines(e, !!Scenes.find(project, e.scene));
    const lasts = this.long(usual);
    if (!(e.every > 0) || !usual.length) return null;
    const every = Math.max(e.every, lasts + 1);
    const start = this.FIRST + Math.floor((time - this.FIRST) / every) * every;
    if (start < this.FIRST || time >= start + lasts || !whole(start, lasts)) return null;
    const near = every / 3; // (no two soon after each other)
    const close = this.withScene(project, start - near, start + lasts + near).some((one) => whole(one));
    return close ? null : { at: time - start, lines: usual };
  },

  /* do the screens belong to the countdown at some time in a visit? */
  blocked(project, time, { at, lines }) {
    const c = project.countdown;
    if (!c.on) return false;
    const long = this.long(lines) * 1000;
    const begun = Countdown.clockAt(project, time) - at * 1000;
    const needs = (s) => s.grid !== undefined || (s.since >= 0 ? !(s.rest > 0) : s.left <= this.LAST);
    const first = Countdown.state(c, begun);
    return needs(first) || needs(Countdown.state(c, begun + long)) || Countdown.nextCheck(c, first) < long;
  },

  /* what shows now → null, or { at: seconds into it, lines, n: names this visit } */
  now(project, time) {
    if (!this.on(project)) return null;
    const visit = this.visit(project, time);
    if (!visit || this.blocked(project, time, visit)) return null;
    const { at, lines } = visit;
    return { at, lines, n: Math.round((time - at) * 10) };
  },

  /* the cells whose digits wait while the name is up (Countdown.drawScreens) */
  takes(project, time) {
    return this.now(project, time) ? this.cells(project) : [];
  },

  /* Screen i `at` seconds into a visit → { from, to: indexes of the lines (-1: none), gone: 0–1 through breaking up, or null }. */
  screenAt(lines, at, i) {
    const late = i * this.APART;
    let start = 0;
    for (let n = 0; n <= lines.length; n++) {
      const last = n === lines.length;
      // (the last one breaks up before the end, so all are gone by then)
      const turn = last ? start - this.GLITCH - (2 - i) * this.APART : start + late;
      const gone = (at - turn) / this.GLITCH;
      if (gone < 0) return { from: n - 1, to: n - 1, gone: null };
      if (gone < 1) return { from: n - 1, to: last ? -1 : n, gone };
      if (last) return { from: -1, to: -1, gone: null };
      const next = start + lines[n].seconds;
      const until = n + 1 === lines.length ? next - this.GLITCH - (2 - i) * this.APART : next + late;
      if (at < until) return { from: n, to: n, gone: null };
      start = next;
    }
    return { from: -1, to: -1, gone: null };
  },

  /* ── drawing ── */

  draw(ctx, project, layout, time) {
    const now = this.now(project, time);
    if (!now) return;
    const e = project.eventName;
    const scale = Math.abs(ctx.getTransform().a) || 1;
    this.cells(project).forEach((cell, i) => {
      const rect = cell >= 0 && layout.rects[cell];
      if (!rect) return;
      const { from, to, gone } = this.screenAt(now.lines, now.at, i);
      if (gone === null) {
        if (to >= 0) this.screen(ctx, rect, scale, e, now.lines[to], i);
        return;
      }
      // the screen before and after, one breaking up into the other
      const side = (line, place) => {
        const canvas = Compositor.copyOf(ctx, rect, place);
        if (line < 0) return canvas;
        const own = canvas.getContext('2d');
        own.save();
        own.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
        this.screen(own, rect, scale, e, now.lines[line], i);
        own.restore();
        return canvas;
      };
      const [before, after] = [side(from, 3), side(to, 4)];
      const seed = e.seed >>> 0;
      const pick = Countdown.hash(seed, i, now.n * 4 + to + 1, 91);
      const name = e.glitch === 'mix' ? this.MIX[Math.floor(pick * this.MIX.length)] : e.glitch;
      const random = seededRandom((seed ^ Math.floor(now.at * 25 + 1e-6) ^ Math.imul(i + 1, 7919)) >>> 0);
      Transitions.draw(ctx, name, before, after, scale, rect, gone, random, `eventname${i}`, project);
    });
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  },

  /* how wide a word is, in the lettering's own measure (as Gothic.word lays it out) */
  measure(word) {
    const wide = (letter) => {
      const lines = GOTHIC_FONT[letter];
      return lines ? Math.max(...lines.flatMap((line) => line.filter((_, i) => !(i % 2)))) : 2;
    };
    return [...word].reduce((sum, letter) => sum + wide(letter) + 1.75, 0) - 1.75 + 2.2;
  },

  /* one screen's word over its picture; the letters of a line are equally big on all three, inside the middle 4:3 */
  screen(ctx, rect, scale, e, line, i) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.globalAlpha = e.backdrop;
    ctx.fillStyle = '#000';
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.globalAlpha = 1;
    const word = line.words[i];
    if (!word) return;
    const box = Countdown.fourThree(rect);
    const high = 0.62 * box.h;
    const unit = Math.min(
      (0.9 * box.w) / Math.max(...line.words.filter(Boolean).map(this.measure)),
      high / 9
    );
    const w = unit * this.measure(word);
    const h = Math.min(high, unit * 8.2 * 2.4);
    const drawn = Gothic.word(line.colour, word, w * scale, h * scale);
    ctx.drawImage(drawn, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
  },

  /* ── for the panel ── */

  /* a visit now: as it comes while playing, the last line already there while paused */
  showNow(time) {
    const lines = this.lines(Project.data.eventName);
    const before = lines.slice(0, -1).reduce((sum, line) => sum + line.seconds, 0);
    this.asked = Clock.playing ? time : time - before - this.GLITCH - 2 * this.APART - 0.01;
    Preview.dirty = true;
  },
  /* what it does at `time`, in a few words */
  status(project, time) {
    const e = project.eventName;
    if (!e.on) return 'Off';
    if (!this.on(project)) return 'No words yet';
    const was = Countdown.live;
    Countdown.live = true;
    const visit = this.visit(project, time);
    const blocked = this.blocked(project, time, visit || { at: 0, lines: this.lines(e) });
    Countdown.live = was;
    if (blocked) return 'Gives way to the countdown';
    if (visit) return `Up for ${fmtTime(this.long(visit.lines) - visit.at, 0)}`;
    if (!(e.every > 0)) return e.scene ? 'Comes with its scene' : 'Only with Show now';
    return 'Waiting';
  },
};
