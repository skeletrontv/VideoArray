/* countdown.js: the New Year countdown. A clock time code HH:MM:SS:cc across screens 1–4 (hours, minutes,
 * seconds, hundredths), each pair drawn as glowing seven-segment digits over its cell; random flashes come
 * more and more often as midnight nears, the last ten seconds flash on every second, and at midnight the
 * screens show the year (2 · 0 · 2 · 7) for a while, then go back to the clock.
 *
 * Defines: Countdown
 *
 * Settings: Project.data.countdown (Countdown.defaults). Drawn by Compositor.finish → Countdown.draw, after the
 * Frame and the logos, so the preview and the render both get it. The time it shows:
 *   - Clock 'live' in the preview: the computer's clock (plus Countdown.offset, the Demo's jump, which belongs
 *     to this browser and is never saved). The preview sets Countdown.live only while it draws a frame.
 *   - Otherwise (Clock 'timeline', and every render): the composition time, starting `lead` seconds before
 *     midnight, so a render hits midnight `lead` seconds in, whatever the time is when it's made.
 * Flashes are a pure function of that time and `seed` (40 ms slots, hashed), never Math.random(), so a
 * timeline preview and its render flash alike.
 *
 * Screens 1–4 are the wall's screens labelled 1–4 that a cell feeds (panels/wall.js), else cells 1–4.
 */
'use strict';

const Countdown = {
  live: false, //  true only while the preview draws a frame (see above)
  offset: 0, //    ms added to the computer's clock by the Demo buttons (this browser only)
  DAY: 86400000,
  SLOT: 40, //     ms per flash slot
  FINAL: 10000, // the last ten seconds flash all screens on every second

  defaults() {
    return {
      on: false,
      clock: 'live', //  'live' (the computer's clock, in the preview) | 'timeline' (composition time)
      at: '00:00', //    midnight: HH:MM, local time (any time, to try it out)
      show: 'time', //   'time' (the time of day) | 'left' (time left until midnight)
      year: '', //       shown from midnight: '' = the year that starts then
      buildup: 10, //    minutes before midnight the flashes start
      hold: 10, //       minutes the year stays up after midnight
      flashes: 0.6, //   0–1: how wild the flashing gets
      backdrop: 0.6, //  0–1: darkens each screen behind its digits
      colour: '#ffffff',
      lead: 30, //       a render (and Clock: timeline) starts this many seconds before midnight
      seed: newSeed(),
    };
  },

  /* Today's midnight (the `at` time) for a timestamp: a local Date's milliseconds. */
  midnightOn(ms, at) {
    const [h, m] = String(at || '00:00')
      .split(':')
      .map((n) => parseInt(n, 10) || 0);
    const day = new Date(ms);
    day.setHours(clamp(h, 0, 23), clamp(m, 0, 59), 0, 0);
    return day.getTime();
  },

  /* The next midnight after a timestamp. */
  nextMidnight(ms, at) {
    let t = this.midnightOn(ms, at);
    while (t <= ms) t += this.DAY;
    return t;
  },

  /* The clock's timestamp (ms) at composition time `time`. */
  clockAt(project, time) {
    const c = project.countdown;
    if (this.live && c.clock === 'live') return Date.now() + this.offset;
    // a fixed midnight (the next one when first asked) so a long render doesn't jump
    if (!this.anchor || this.anchor.at !== c.at)
      this.anchor = { at: c.at, ms: this.nextMidnight(Date.now(), c.at) };
    const midnight = this.anchor.ms;
    return midnight - c.lead * 1000 + time * 1000;
  },

  /* Where the clock stands: { ms, left (ms to the next midnight), since (ms after the last, or -1),
     midnight (the one counted to or celebrated) }. */
  state(c, ms) {
    const hold = Math.max(0, c.hold) * 60000;
    const today = this.midnightOn(ms, c.at);
    for (const t of [today - this.DAY, today]) {
      if (ms >= t && ms < t + Math.max(hold, 1)) return { ms, since: ms - t, left: 0, midnight: t };
    }
    const next = this.nextMidnight(ms, c.at);
    return { ms, since: -1, left: next - ms, midnight: next };
  },

  /* The year a midnight brings in: the one starting next (so a demo on 20 December shows next year too). */
  newYear(midnight) {
    return String(new Date(midnight - 1000).getFullYear() + 1);
  },

  /* The text of each of the four screens. */
  texts(c, s) {
    if (s.since >= 0) {
      const year = String(c.year || '').trim() || this.newYear(s.midnight);
      // one digit a screen for a four-digit year; otherwise shared out as evenly as it goes
      const parts = [];
      for (let i = 0, from = 0; i < 4; i++) {
        const to = Math.round(((i + 1) * year.length) / 4);
        parts.push(year.slice(from, to));
        from = to;
      }
      return parts;
    }
    const two = (n) => String(Math.floor(n)).padStart(2, '0');
    if (c.show === 'left') {
      const left = Math.ceil(s.left / 10) * 10; // hundredths, rounded up: 00:00:00:00 only at midnight
      return [two(left / 3600000), two((left / 60000) % 60), two((left / 1000) % 60), two((left / 10) % 100)];
    }
    const d = new Date(s.ms);
    return [two(d.getHours()), two(d.getMinutes()), two(d.getSeconds()), two(d.getMilliseconds() / 10)];
  },

  /* 0–1 for slot k of screen i (a hash: the same answer every time). */
  hash(seed, i, k, salt = 0) {
    let h = (seed ^ Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)) >>> 0;
    h = Math.imul(h ^ (k >>> 0), 0xcc9e2d51);
    h = Math.imul(h ^ (h >>> 15), 0x1b873593);
    h ^= Math.floor(k / 4294967296);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  },

  /* Flashes a second on one screen with `left` ms to midnight: none before the build-up, then faster and
     faster (about 1 every 20 s ten minutes out, 1 a second at 25 s, 5 a second in the last second). */
  rate(c, left) {
    if (left > Math.max(0.05, c.buildup) * 60000) return 0;
    return (6 / (left / 5000 + 1)) * (0.2 + 1.6 * c.flashes);
  },

  /* Is screen i flashing? A flash starts in a slot with the chance its rate gives, and lasts 1–3 slots. */
  flashing(c, s, i) {
    const slot = Math.floor(s.ms / this.SLOT);
    const seed = c.seed >>> 0;
    if (s.since >= 0) {
      // the first seconds after midnight strobe, then now and then a sparkle while the year is up
      if (s.since < 6000) return this.hash(seed, i, slot, 3) < 0.55 - (s.since / 6000) * 0.3;
      return this.hash(seed, i, Math.floor(s.ms / 120), 4) < 0.012 * (0.2 + 1.6 * c.flashes);
    }
    if (s.left <= this.FINAL && s.left % 1000 > 1000 - 140) return true; // every second of the last ten
    for (let back = 0; back < 3; back++) {
      const k = slot - back;
      const r = this.rate(c, s.left + back * this.SLOT);
      if (!r) continue;
      if (
        this.hash(seed, i, k) < r * (this.SLOT / 1000) &&
        back < 1 + Math.floor(this.hash(seed, i, k, 1) * 3)
      )
        return true;
    }
    return false;
  },

  /* The cells showing screens 1–4: the wall's screens labelled 1–4 that a cell feeds, else cells 1–4. */
  cells(project) {
    const count = project.cells.length;
    const screens = (project.wall && project.wall.screens) || [];
    return [1, 2, 3, 4].map((n) => {
      const screen = screens.find(
        (s) => String(s.label).trim() === String(n) && s.cell >= 0 && s.cell < count
      );
      return screen ? screen.cell : n - 1 < count ? n - 1 : -1;
    });
  },

  /* A short line for the panel: the clock now and what comes next. */
  status(project) {
    const c = project.countdown;
    const was = this.live;
    this.live = true;
    const s = this.state(c, this.clockAt(project, 0));
    this.live = was;
    const texts = this.texts(c, s);
    if (s.since >= 0)
      return `${texts.join('')} · back to the clock in ${fmtTime((c.hold * 60000 - s.since) / 1000, 0)}`;
    return `${texts.join(':')} · midnight in ${fmtTime(s.left / 1000, 0)}`;
  },

  /* Draw the four screens over the finished picture (Compositor.finish). ctx draws in output pixels. */
  draw(ctx, project, layout, time) {
    const c = project.countdown;
    if (!c || !c.on) return;
    const s = this.state(c, this.clockAt(project, time));
    const texts = this.texts(c, s);
    const scale = Math.abs(ctx.getTransform().a) || 1; // shadowBlur is in device pixels
    this.cells(project).forEach((index, i) => {
      const rect = index >= 0 && layout.rects[index];
      if (!rect) return;
      const flash = this.flashing(c, s, i);
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.w, rect.h);
      ctx.clip();
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'none';
      ctx.shadowBlur = 0;
      ctx.globalAlpha = flash ? 1 : clamp(c.backdrop, 0, 1);
      ctx.fillStyle = flash ? c.colour : '#000';
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.globalAlpha = 1;
      this.digits(ctx, rect, texts[i], flash ? '#000' : c.colour, !flash, scale);
      ctx.restore();
    });
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  },

  /* Segments a b c d e f g (top, top right, bottom right, bottom, bottom left, top left, middle) per digit. */
  SEGMENTS: {
    0: 'abcdef',
    1: 'bc',
    2: 'abged',
    3: 'abgcd',
    4: 'fgbc',
    5: 'afgcd',
    6: 'afgedc',
    7: 'abc',
    8: 'abcdefg',
    9: 'abcdfg',
    '-': 'g',
    ' ': '',
  },

  /* `text` centred in rect as seven-segment digits; glow and faint unlit segments when `glow`. */
  digits(ctx, rect, text, colour, glow, scale) {
    if (!text) return;
    const n = text.length;
    let h = rect.h * (n === 1 ? 0.8 : 0.7);
    const ratio = 0.56; // digit width ÷ height
    const gap = 0.22; //   between digits, × height
    const fit = (rect.w * 0.88) / (n * ratio + (n - 1) * gap);
    h = Math.min(h, fit);
    const w = h * ratio;
    const total = n * w + (n - 1) * gap * h;
    let x = rect.x + (rect.w - total) / 2;
    const y = rect.y + (rect.h - h) / 2;
    ctx.fillStyle = colour;
    for (const ch of text) {
      const lit = this.SEGMENTS[ch];
      if (lit === undefined) {
        x += w + gap * h;
        continue;
      }
      if (glow) {
        ctx.globalAlpha = 0.07;
        ctx.shadowBlur = 0;
        this.segments(ctx, x, y, w, h, 'abcdefg');
      }
      ctx.globalAlpha = 1;
      ctx.shadowColor = colour;
      ctx.shadowBlur = glow ? h * 0.08 * scale : 0;
      this.segments(ctx, x, y, w, h, lit);
      x += w + gap * h;
    }
    ctx.shadowBlur = 0;
  },

  /* Fill the named segments of one digit (box x, y, w, h) as six-sided bars. */
  segments(ctx, x, y, w, h, names) {
    const t = h * 0.13; //  thickness
    const g = t * 0.12; //  the gap where segments meet
    const half = t / 2;
    const mid = y + h / 2;
    const bar = (x0, y0, x1, y1) => {
      // a bar from (x0, y0) to (x1, y1) along one axis, pointed at both ends
      ctx.beginPath();
      if (y0 === y1) {
        ctx.moveTo(x0 + g, y0);
        ctx.lineTo(x0 + g + half, y0 - half);
        ctx.lineTo(x1 - g - half, y0 - half);
        ctx.lineTo(x1 - g, y0);
        ctx.lineTo(x1 - g - half, y0 + half);
        ctx.lineTo(x0 + g + half, y0 + half);
      } else {
        ctx.moveTo(x0, y0 + g);
        ctx.lineTo(x0 + half, y0 + g + half);
        ctx.lineTo(x0 + half, y1 - g - half);
        ctx.lineTo(x0, y1 - g);
        ctx.lineTo(x0 - half, y1 - g - half);
        ctx.lineTo(x0 - half, y0 + g + half);
      }
      ctx.closePath();
      ctx.fill();
    };
    const left = x + half;
    const right = x + w - half;
    const top = y + half;
    const bottom = y + h - half;
    for (const name of names) {
      if (name === 'a') bar(left, top, right, top);
      else if (name === 'b') bar(right, top, right, mid);
      else if (name === 'c') bar(right, mid, right, bottom);
      else if (name === 'd') bar(left, bottom, right, bottom);
      else if (name === 'e') bar(left, mid, left, bottom);
      else if (name === 'f') bar(left, top, left, mid);
      else if (name === 'g') bar(left, mid, right, mid);
    }
  },
};
