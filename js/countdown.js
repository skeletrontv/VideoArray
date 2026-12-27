/* countdown.js: the New Year countdown. The time left until midnight, HH:MM:SS:cc, across screens 1–4 (hours,
 * minutes, seconds, hundredths), each pair drawn as glowing seven-segment digits over its cell. Glitch
 * transitions (transitions.js) break up the screens more and more often as midnight nears, every screen on each
 * of the last ten seconds; at midnight the new year's sequence plays (newyear.js: to black, a strobe, fireworks;
 * without it a glitch carries 00 over to the year, 2 · 0 · 2 · 7), and the year stays up for a while with a glitch now and then, then the countdown to the next midnight comes back. With `appear` the
 * digits come in with the build-up: hidden before it, then shown more and more often until always at midnight.
 * With `checks` the time left also shows for ten seconds at every whole ten minutes before midnight, flashing once a
 * second and without glitches, whether the digits are showing just then or not (see check).
 * The digits' colours (`colours`, `across`) and how see-through they are (`clear`) can each follow the sound, as reactions of
 * the Sound effects section (countColour, countClear); the sound never makes them hard to read when it matters (see skin).
 * `fourThree` keeps them inside the middle 4:3 of each screen, for 4:3 monitors that crop the 16:9 cell.
 *
 * Defines: Countdown
 *
 * Settings: Project.data.countdown (Countdown.defaults). Drawn by Compositor.finish → Countdown.draw, after the
 * Frame and the logos, so the preview and the render both get it. The time it counts from:
 *   - Clock 'live' in the preview: the computer's clock (plus Countdown.offset, the Demo's jump, which belongs
 *     to this browser and is never saved). The preview sets Countdown.live only while it draws a frame.
 *   - Otherwise (Clock 'timeline', and every render): the composition time, starting `lead` seconds before
 *     midnight, so a render hits midnight `lead` seconds in, whatever the time is when it's made.
 * Glitches are a pure function of that time and `seed` (40 ms slots, hashed), never Math.random(), so a
 * timeline preview and its render glitch alike. A glitch is a transition painter given the screen's own picture
 * as both sides (like the sound's glitch reactions), its amount running 0 → 1 across the glitch.
 *
 * Screens 1–4 are the wall's screens labelled 1–4 that a cell feeds (panels/wall.js), else cells 1–4.
 * With `over` 'row' it is three screens instead: hours, minutes and seconds over the wall's row of three (the arms of a cross).
 * From midnight the year is on the outer two (20 · 27), pulsing on the beat, and the middle one shows its picture.
 * `scene` is a scene (project.scenes) that plays from midnight for as long as the year is up, whatever played before
 * (nightScene, asked by Scenes.at; `border`: with that one round the screens all the while; on the grid that is there already; with the new year's sequence, once that is black).
 * With `again`, once it is no longer up (`hold`) the year comes back now and then through the NIGHT, over what plays then
 * (`rest` in state); the countdown to the next midnight waits till that is over.
 * With `grid` a code grid takes over every screen from a second before midnight, then black, and the new year starts after that
 * (midnightgrid.js).
 */
'use strict';

const Countdown = {
  live: false, //  true only while the preview draws a frame (see above)
  offset: 0, //    ms added to the computer's clock by the Demo buttons (this browser only)
  DAY: 86400000,
  SLOT: 40, //     ms per glitch slot
  FINAL: 10000, // the last ten seconds glitch every screen on each second
  STRETCH: 200, // ms the digits stay shown or hidden at a time while they appear (see visible)
  TICK: 280, //    ms a glitch on the second lasts
  EVERY: 600000, // ms between checks (counted back from midnight)
  CHECK: 10000, // ms a check lasts
  LIT: 750, //     ms of each second of a check its digits are lit: one flash a second (3 is the safety limit)
  READABLE: 0.6, // the least a check darkens the screens behind its digits
  LATE: 600000, // ms before midnight from when the sound may only fade the digits a little
  CLEAREST: 0.15, // how solid the digits stay at least when the sound fades them
  SOLID: 0.7, //   …and in a check, once it's LATE and from midnight
  NIGHT: 8 * 3600000, // ms after midnight till when the year keeps coming back (again)
  VISIT: 20000, // ms it is there each time…
  FLICKER: 1500, // …of which it glitches in, and out again
  TURN: 1200, //   ms of the glitch from 00 to the year at midnight
  GLITCHES: [
    'glitch',
    'storm',
    'pixelate',
    'pixelsort',
    'waves',
    'vhs',
    'static',
    'channel',
    'roll',
    'noise',
  ],

  defaults() {
    return {
      on: false,
      over: 'four', //   'four': screens 1–4 | 'row': the wall's row of three, without hundredths
      clock: 'live', //  'live' (the computer's clock, in the preview) | 'timeline' (composition time)
      at: '00:00', //    midnight: HH:MM, local time (any time, to try it out)
      year: '', //       shown from midnight: '' = the year that starts then
      buildup: 10, //    minutes before midnight the glitches start
      hold: 10, //       minutes the year stays up after midnight
      again: 0, //       after that it comes back about every so many minutes (0: it doesn't)
      glitches: 0.4, //  0–1: how often the screens glitch
      glitch: 'mix', //  a TRANSITIONS name, or 'mix': a different one each time (GLITCHES)
      appear: true, //   the digits show more and more often across the build-up, always from midnight
      checks: false, //  the time left for ten seconds, every ten minutes (check)
      checksFor: 0, //   …only in the last so many minutes (0: all evening)
      fourThree: false, // keep the digits inside the middle 4:3 of each screen (for 4:3 monitors)
      backdrop: 0.6, //  0–1: darkens each screen behind its digits
      colour: '#ffffff',
      colours: 'one', // 'one' (colour) | 'two' (colour and colour2) | a GEN_PALETTES name
      colour2: '#ff3b30', // the second; with 'one', what the sound turns the digits to
      across: 'screens', // where several go: each its 'screens' | 'blend' down the digits | 'midnight': one after another till then
      clear: 0, //       0–0.9: how see-through the digits are
      lead: 30, //       a render (and Clock: timeline) starts this many seconds before midnight
      scene: '', //      a scene's id: what plays from midnight while the year is up ('': what was playing)
      border: '', //     over that scene: '' (as it has them) | 'gothic' | 'edge': that border, all the time
      seed: newSeed(),
      ...NewYear.defaults(), // at midnight
      ...MidnightGrid.defaults(), // …and just before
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
     midnight (the one counted to or celebrated) }. After the year has been up, while it only comes back now and then, also
     rest: ms until it's there again (0: now) and part: ms into this time. While the code grid has the screens (MidnightGrid), also
     grid: ms from midnight; `since` counts from when that is over. */
  state(c, ms) {
    const hold = Math.max(0, c.hold * 60000, NewYear.length(c));
    const today = this.midnightOn(ms, c.at);
    const wait = MidnightGrid.after(c);
    for (const t of [today - this.DAY, today]) {
      const since = ms - t - wait;
      if (ms >= t && since < 0) return { ms, since: -1, left: 0, midnight: t, grid: ms - t };
      if (since >= 0 && since < Math.max(hold, 1)) return { ms, since, left: 0, midnight: t };
    }
    if (c.again > 0)
      for (const t of [today - this.DAY, today]) {
        const since = ms - t - wait;
        if (since >= 0 && since < this.NIGHT) return { ms, since, left: 0, midnight: t, ...this.visit(c, since - hold, t) }; // prettier-ignore
      }
    const next = this.nextMidnight(ms, c.at);
    const left = next - ms;
    if (c.grid && left <= MidnightGrid.BEFORE) return { ms, since: -1, left, midnight: next, grid: -left };
    return { ms, since: -1, left, midnight: next };
  },

  /* The year coming back, `t` ms after it went: once in each `again` minutes, somewhere in their later part, so it never
     comes straight after it left → { rest, part } (state) */
  visit(c, t, midnight) {
    const every = Math.max(c.again * 60000, 2 * this.VISIT);
    const start = (n) => (n + 1) * every - this.VISIT - (every - this.VISIT) * 0.6 * this.hash(c.seed >>> 0, 0, n + Math.floor(midnight / 1000), 12); // prettier-ignore
    const n = Math.floor(t / every);
    const part = t - start(n);
    if (part >= 0 && part < this.VISIT) return { rest: 0, part };
    return { rest: part < 0 ? -part : start(n + 1) - t, part: -1 };
  },

  /* The year a midnight brings in: the one starting next (so a demo on 20 December shows next year too). */
  newYear(midnight) {
    return String(new Date(midnight - 1000).getFullYear() + 1);
  },

  /* The text of each of the screens (four, or a row's three). */
  texts(c, s) {
    const row = c.over === 'row';
    if (s.since >= 0) {
      const year = String(c.year || '').trim() || this.newYear(s.midnight);
      if (row) return [year.slice(0, year.length >> 1), '', year.slice(year.length >> 1)];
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
    if (row) {
      const left = Math.ceil(s.left / 1000); // rounded up: 00:00:00 only at midnight
      return [two(left / 3600), two((left / 60) % 60), two(left % 60)];
    }
    const left = Math.ceil(s.left / 10) * 10; // hundredths, rounded up: 00:00:00:00 only at midnight
    return [two(left / 3600000), two((left / 60000) % 60), two((left / 1000) % 60), two((left / 10) % 100)];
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

  /* Glitches a second on one screen with `left` ms to midnight: none before the build-up, then more and more
     (about 1 every 20 s ten minutes out, 1 a second at 25 s, 5 a second in the last second). */
  rate(c, left) {
    if (left > Math.max(0.05, c.buildup) * 60000) return 0;
    return (6 / (left / 5000 + 1)) * (0.2 + 1.6 * c.glitches);
  },

  /* ── the digits' colours ── */

  /* its colours in order; all but the first of your own are kept light enough to read */
  stops(c) {
    const palette = GEN_PALETTES[c.colours];
    if (palette && palette.length > 1) return palette.slice(1).map((one) => this.light(one));
    return [c.colour, this.light(c.colour2)];
  },
  rgb: (hex) => [1, 3, 5].map((i) => parseInt(String(hex).slice(i, i + 2), 16) || 0),
  mixed(a, b, k) {
    const [from, to] = [this.rgb(a), this.rgb(b)];
    return `#${from
      .map((v, i) =>
        Math.round(v + (to[i] - v) * k)
          .toString(16)
          .padStart(2, '0')
      )
      .join('')}`;
  },
  /* a dark colour with as much white in it as it takes */
  light(hex) {
    const [r, g, b] = this.rgb(hex);
    const bright = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
    return bright >= 0.35 ? hex : this.mixed(hex, '#ffffff', (0.35 - bright) / (1 - bright));
  },
  /* the colour at `place` along the stops: 0 the first, 1 the last, on past it the way back */
  along(stops, place) {
    const p = mod(place, 2);
    const at = (p > 1 ? 2 - p : p) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(at));
    return this.mixed(stops[i], stops[i + 1], at - i);
  },

  /* what the sound does to `name` (countColour, countClear) now → { amount, value (0–1) }, or null */
  heard(project, time, name) {
    const reaction = project.audio.react[name];
    if (!reaction || !(reaction.amount > 0) || !Sound.reacting(project)) return null;
    const values = Sound.values(project, time);
    if (!values) return null;
    const value = Sound.amount(project, values, name) / reaction.amount;
    return { amount: clamp(reaction.amount, 0, 1), value: clamp(value, 0, 1) };
  },

  /* How the digits look now → { paints: each screen's colours, from the top of its digits down, solid: 0–1 }.
     The sound moves the colours along, and lets the digits fade where it is quiet. In a check, from LATE on and after
     midnight it leaves them SOLID, or as solid as they are set. */
  skin(project, s, time) {
    const c = project.countdown;
    const stops = this.stops(c);
    const colour = this.heard(project, time, 'countColour');
    const shift = colour ? colour.amount * colour.value : 0;
    const window = Math.max(0.05, c.buildup) * 60000;
    const near = s.since >= 0 ? 1 : clamp(1 - s.left / window, 0, 1);
    const places = (i) => {
      if (c.colours === 'one') return [0];
      if (c.across === 'midnight') return [near];
      return c.across === 'blend' ? [0, 1 / 3, 2 / 3, 1] : [Math.min(1, i / (c.over === 'row' ? 2 : 3))];
    };
    const paints = [0, 1, 2, 3].map((i) => places(i).map((place) => this.along(stops, place + shift)));

    const set = 1 - clamp(c.clear, 0, 0.9);
    const fade = this.heard(project, time, 'countClear');
    let solid = set;
    if (fade) {
      const late = s.since >= 0 || s.left <= this.LATE;
      solid = Math.max(
        set * (1 - fade.amount * (1 - fade.value)),
        Math.min(set, late ? this.SOLID : this.CLEAREST)
      );
    }
    if (this.check(c, s)) solid = Math.max(solid, this.SOLID);
    return { paints, solid };
  },

  /* How far up the year's digits are in their pulse, 0–1: on each beat heard, else once a second of the clock. */
  pulse(project, s, time) {
    const beat = !Generators.silent(project) && Sound.lastBeat(project, time);
    const since = beat ? time - beat.time : (s.since % 1000) / 1000;
    return Math.exp(-Math.max(0, since) / 0.22);
  },

  /* The scene that plays now because it's past midnight, or null (`scene`). */
  nightScene(project, time) {
    const c = project.countdown;
    const scene = c && c.on && c.scene && Scenes.find(project, c.scene);
    if (!scene) return null;
    const s = this.state(c, this.clockAt(project, time));
    const party = NewYear.phase(c, s.since);
    return s.since >= 0 && s.rest === undefined && !(party && party.name === 'out') ? scene : null;
  },

  /* In the last minute, the midnight scene's live sources drawn small and thrown away until nothing is missing: a
     shader made at midnight itself would leave the screens empty for seconds. */
  prepare(project, s, time) {
    const { scene: id, grid } = project.countdown;
    if (grid && s.since < 0 && s.left <= 60000) MidnightGrid.prepare(project);
    if (!id || s.since >= 0 || s.left > 60000 || this.prepared === `${id}${s.midnight}`) return;
    const now = performance.now();
    if (now < (this.prepareAt || 0)) return;
    this.prepareAt = now + 500;
    const scene = Scenes.find(project, id);
    if (!scene) return;
    if (Generators.warm(project, scene, time)) this.prepared = `${id}${s.midnight}`;
  },

  /* The transition a glitch uses: the chosen one, or one of GLITCHES picked by the hash. */
  glitchName(c, h) {
    if (c.glitch !== 'mix' && TRANSITIONS[c.glitch]) return c.glitch;
    return this.GLITCHES[Math.floor(h * this.GLITCHES.length) % this.GLITCHES.length];
  },

  /* Screen i's glitch at this moment → { name, amount (0 → 1 across it), key } or null. A glitch starts in a
     40 ms slot with the chance its rate gives and lasts 3–8 slots; the last ten seconds glitch every screen on
     each second, and the first seconds of the new year (after the turn) break up often, then now and then. */
  glitchAt(c, s, i) {
    const seed = c.seed >>> 0;
    const row = c.over === 'row';
    if (s.rest > 0) return null;
    if (row && i === 1 && s.since >= 0) return null; // (the year leaves the middle of a row alone)
    const party = NewYear.phase(c, s.since);
    if (party && party.name !== 'fireworks') return null;
    if (s.since < 0 && s.left <= this.FINAL) {
      const into = 1000 - (s.left % 1000 || 1000); // ms since the second ticked over
      if (into < this.TICK) {
        const second = Math.floor(s.left / 1000);
        return {
          name: this.glitchName(c, this.hash(seed, i, second, 5)),
          amount: into / this.TICK,
          key: `t${second}`,
        };
      }
    }
    const check = this.check(c, s);
    if (check) {
      // readable: a glitch as it comes and one as it goes, none between
      const { t, n } = check;
      const into = t < this.TICK ? t : t - (this.CHECK - this.TICK);
      if (into < 0) return null;
      const name = this.glitchName(c, this.hash(seed, i, n, t < this.TICK ? 10 : 11));
      return { name, amount: into / this.TICK, key: `c${n}` };
    }
    const slot = Math.floor(s.ms / this.SLOT);
    for (let back = 0; back < 8; back++) {
      const k = slot - back;
      let chance;
      if (s.since < 0) chance = this.rate(c, s.left + back * this.SLOT) * (this.SLOT / 1000);
      else {
        const since = s.since - back * this.SLOT;
        if (since < this.TURN) continue; // the turn to the year is its own glitch
        chance = (since < 6000 ? 0.5 : row ? 0.12 : 0.04) * (0.2 + 1.6 * c.glitches) * (this.SLOT / 1000) * 4;
      }
      if (!chance || this.hash(seed, i, k) >= chance) continue;
      const length = 3 + Math.floor(this.hash(seed, i, k, 1) * 6);
      if (back >= length) continue;
      return {
        name: this.glitchName(c, this.hash(seed, i, k, 2)),
        amount: (back + (s.ms % this.SLOT) / this.SLOT) / length,
        key: `g${k}`,
      };
    }
    return null;
  },

  /* The check going on → { n: which (n × ten minutes left when it began), t: ms into it, lit: are its digits, in
     their flashing? } or null. The last one is ten minutes before midnight, so none meets the last ten seconds. */
  check(c, s) {
    if (!c.checks || s.since >= 0) return null;
    const n = Math.ceil(s.left / this.EVERY);
    const t = n * this.EVERY - s.left;
    if (c.checksFor > 0 && n * this.EVERY > c.checksFor * 60000) return null;
    return n > 0 && t < this.CHECK && s.left > this.EVERY - this.CHECK
      ? { n, t, lit: t % 1000 < this.LIT }
      : null;
  },

  /* ms until the next check starts (0: one is on; Infinity: none before midnight) */
  nextCheck(c, s) {
    if (!c.checks || s.since >= 0) return Infinity;
    if (this.check(c, s)) return 0;
    const first = c.checksFor > 0 ? s.left - Math.floor((c.checksFor * 60000) / this.EVERY) * this.EVERY : 0;
    if (first > 0) return first;
    return s.left >= this.EVERY ? s.left % this.EVERY : Infinity;
  },

  /* The cells showing screens 1–4: the wall's screens labelled 1–4 that a cell feeds, else cells 1–4. With a row: its three from
     the left, else cells 1–3. */
  cells(project) {
    const count = project.cells.length;
    const screens = (project.wall && project.wall.screens) || [];
    if (project.countdown.over === 'row') return this.row(screens, count);
    return [1, 2, 3, 4].map((n) => {
      const screen = screens.find(
        (s) => String(s.label).trim() === String(n) && s.cell >= 0 && s.cell < count
      );
      return screen ? screen.cell : n - 1 < count ? n - 1 : -1;
    });
  },

  /* the highest three screens side by side (the middle ones of a longer row), as cells */
  row(screens, count) {
    const fed = screens.filter((s) => s.cell >= 0 && s.cell < count).sort((a, b) => a.y - b.y);
    for (const first of fed) {
      const middle = first.y + first.h / 2;
      const beside = fed.filter((s) => Math.abs(s.y + s.h / 2 - middle) < 0.5 * first.h);
      if (beside.length < 3) continue;
      beside.sort((a, b) => a.x - b.x);
      return beside
        .slice((beside.length - 3) >> 1)
        .slice(0, 3)
        .map((s) => s.cell);
    }
    return [0, 1, 2].map((n) => (n < count ? n : -1));
  },

  /* ── for the preview, so it draws only when the screens change ── */

  /* the countdown follows the computer's clock (in the preview) */
  runs(project) {
    const c = project.countdown;
    return !!(c && c.on && c.clock === 'live');
  },

  /* where the computer's clock stands, whoever asks */
  liveState(project, time = 0) {
    const was = this.live;
    this.live = true;
    const s = this.state(project.countdown, this.clockAt(project, time));
    this.live = was;
    return s;
  },

  /* ms until a live countdown can show anything: with `appear` nothing does before the build-up but the checks (0: now,
     or what it drew last has yet to go) */
  quiet(project) {
    const c = project.countdown;
    const s = this.liveState(project);
    if (s.rest === undefined && !c.appear) return 0;
    if ((this.drawnKey || '').replaceAll('|', '')) return 0;
    if (s.rest !== undefined) return Math.min(s.rest, this.NIGHT - s.since);
    if (s.since >= 0) return 0;
    return Math.min(Math.max(0, s.left - Math.max(0.05, c.buildup) * 60000), this.nextCheck(c, s));
  },

  /* what the four screens show at `s`, as text: the same key means the same picture (`skin`: with these looks) */
  key(c, s, skin = null) {
    const shown = this.shown(c, s);
    return skin && shown.replaceAll('|', '')
      ? `${shown}#${skin.paints.join()}#${skin.solid.toFixed(3)}`
      : shown;
  },
  shown(c, s) {
    if (s.grid !== undefined) return MidnightGrid.key(s.grid);
    const party = NewYear.phase(c, s.since);
    if (party) return NewYear.key(c, party, s.ms) + (c.grid && s.since < MidnightGrid.BACK ? s.ms : '');
    if (s.since >= 0 && s.since < this.TURN) return `turn${s.ms}`;
    if (s.rest > 0) return '';
    if (s.since >= 0 && c.over === 'row') return `pulse${s.ms}`;
    const texts = this.texts(c, s);
    const check = this.check(c, s); // (its backdrop stays while its digits are off)
    if (check && !check.lit && !this.glitchAt(c, s, 0)) return `check${check.n}`;
    return texts
      .map((text, i) =>
        this.glitchAt(c, s, i) ? `glitch${s.ms}` : check || this.visible(c, s, i) ? text : ''
      )
      .join('|');
  },
  drawnKey: null, // the key of what draw() drew last

  /* does a live countdown show something else than what was drawn last? */
  changed(project, time) {
    const s = this.liveState(project, time);
    return this.key(project.countdown, s, this.skin(project, s, time)) !== this.drawnKey;
  },

  drawnAll: false, // draw() drew on every screen last, not just 1–4

  /* the rectangles of the layout it draws in, and those it drew in last (output pixels) */
  rects(project, layout) {
    const s = this.liveState(project);
    const party = NewYear.phase(project.countdown, s.since);
    if (
      this.drawnAll ||
      (party && project.countdown.partyAll) ||
      s.grid !== undefined ||
      MidnightGrid.returning(project, layout, s).length
    )
      return layout.rects.filter(Boolean);
    return this.cells(project)
      .map((index) => (index >= 0 ? layout.rects[index] : null))
      .filter(Boolean);
  },

  /* A short line for the panel: the clock now and what comes next. */
  status(project) {
    const c = project.countdown;
    const s = this.liveState(project);
    const texts = this.texts(c, s);
    const year = texts.join('');
    if (s.grid !== undefined) return 'Midnight · code grid';
    const party = NewYear.phase(c, s.since);
    if (party) return `${year} · ${{ out: 'to black', fade: 'clips back' }[party.name] || party.name}`;
    if (s.rest !== undefined)
      return `${year} · ${s.rest ? `back in ${fmtTime(s.rest / 1000, 0)}` : 'now and then'}`;
    if (s.since >= 0)
      return `${year} · ${c.again > 0 ? 'now and then' : 'back to the clock'} in ${fmtTime((Math.max(c.hold * 60000, NewYear.length(c)) - s.since) / 1000, 0)}`;
    const next = this.nextCheck(c, s);
    const check = next === 0 ? ' · check' : next < Infinity ? ` · check in ${fmtTime(next / 1000, 0)}` : '';
    return `${texts.join(':')} ${check ? 'left' : 'to midnight'}${check}`;
  },

  /* Draw the four screens over the finished picture (Compositor.finish). ctx draws in output pixels. */
  draw(ctx, project, layout, time) {
    const c = project.countdown;
    if (!c || !c.on) return;
    const s = this.state(c, this.clockAt(project, time));
    const party = NewYear.phase(c, s.since);
    const skin = this.skin(project, s, time);
    const returning = MidnightGrid.returning(project, layout, s);
    if (this.live) {
      this.drawnKey = this.key(c, s, skin);
      this.drawnAll = (!!party && c.partyAll) || s.grid !== undefined || returning.length > 0;
    }
    if (s.grid !== undefined && MidnightGrid.covers(s.grid)) {
      MidnightGrid.draw(ctx, project, layout, s);
      return;
    }
    this.drawScreens(ctx, project, layout, time, s, party, skin);
    if (s.grid !== undefined) MidnightGrid.draw(ctx, project, layout, s);
    if (returning.length) MidnightGrid.drawBack(ctx, project, returning, s);
  },

  /* …what the digits' own screens show */
  drawScreens(ctx, project, layout, time, s, party, skin) {
    const c = project.countdown;
    const texts = this.texts(c, s);
    if (party && NewYear.draw(ctx, project, layout, s, party, texts, skin)) return;
    // the fireworks are the year's backdrop, until the clips fade back in
    const shade = !party ? 1 : party.name === 'fade' ? party.t / party.length : 0;
    const check = this.check(c, s);
    const look = party
      ? { ...c, backdrop: c.backdrop * shade }
      : check
        ? { ...c, backdrop: Math.max(c.backdrop, this.READABLE) }
        : c;
    if (this.live) this.prepare(project, s, time);
    const pulse = c.over === 'row' && s.since >= 0 ? this.pulse(project, s, time) : 1;
    const m = ctx.getTransform();
    const scale = Math.abs(m.a) || 1; // shadowBlur is in device pixels; scratch canvases hold rect × scale
    const waits = EventName.takes(project, time); // (never in a check, late or after midnight: EventName.blocked)
    this.cells(project).forEach((index, i) => {
      const rect = index >= 0 && layout.rects[index];
      if (!rect || waits.includes(index) || (s.since >= 0 && !texts[i])) return;
      const own = { ...look, paint: skin.paints[i], solid: skin.solid * (0.7 + 0.3 * pulse), pulse };
      if (s.since >= 0 && s.since < this.TURN && !c.party && !c.grid) {
        // midnight: a glitch from 00 to the year (after the code grid it comes with the rest, out of the black)
        const under = Compositor.copyOf(ctx, rect, 3);
        const from = Compositor.copyOf(ctx, rect, 4);
        this.screen(from.getContext('2d'), rect, scale, own, '00', true);
        const to = under; // reuse: the year over the picture underneath
        this.screen(to.getContext('2d'), rect, scale, own, texts[i], true);
        const name = this.glitchName(c, this.hash(c.seed >>> 0, i, Math.floor(s.midnight / 1000), 6));
        const random = seededRandom((c.seed ^ Math.floor(s.ms / this.SLOT) ^ (i * 7919)) >>> 0);
        Transitions.draw(ctx, name, from, to, scale, rect, s.since / this.TURN, random, `countdown${i}`);
        return;
      }
      if (check) this.screen(ctx, rect, scale, own, check.lit ? texts[i] : '', false);
      else if (this.visible(c, s, i)) this.screen(ctx, rect, scale, own, texts[i], false);
      const glitch = this.glitchAt(c, s, i);
      if (!glitch) return;
      const picture = Compositor.copyOf(ctx, rect, 3);
      const random = seededRandom((c.seed ^ Math.floor(s.ms / this.SLOT) ^ (i * 7919)) >>> 0);
      Transitions.draw(
        ctx,
        glitch.name,
        picture,
        picture,
        scale,
        rect,
        glitch.amount,
        random,
        `countdown${i}`
      );
    });
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  },

  /* The middle 4:3 of a rect (all of it if it's narrower), where a 4:3 monitor's crop leaves the digits whole. */
  fourThree(rect) {
    const w = Math.min(rect.w, (rect.h * 4) / 3);
    return { x: rect.x + (rect.w - w) / 2, y: rect.y, w, h: rect.h };
  },

  /* Does screen i show the countdown now? With `appear` the digits come and go in 200 ms stretches across the
     build-up, shown in a share of them that grows from none when it starts to all of them at midnight; before
     the build-up they don't show at all. The year always shows; coming back later, it flickers in and out the same way. */
  visible(c, s, i) {
    if (s.rest > 0) return false;
    if (s.rest === 0) {
      const share = Math.min(s.part, this.VISIT - s.part) / this.FLICKER;
      return this.hash(c.seed >>> 0, i, Math.floor(s.ms / this.STRETCH), 9) < share;
    }
    if (!c.appear || s.since >= 0) return true;
    const window = Math.max(0.05, c.buildup) * 60000;
    if (s.left >= window) return false;
    return this.hash(c.seed >>> 0, i, Math.floor(s.ms / this.STRETCH), 9) < 1 - s.left / window;
  },

  /* One screen: the backdrop and the digits over rect. `local`: ctx is a scratch canvas holding rect at `scale`
     from its top left. `c`: the settings, with this screen's `paint` and how `solid` its digits are (skin). */
  screen(ctx, rect, scale, c, text, local) {
    ctx.save();
    if (local) ctx.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.shadowBlur = 0;
    ctx.globalAlpha = clamp(c.backdrop, 0, 1);
    ctx.fillStyle = '#000';
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.globalAlpha = 1;
    let box = c.fourThree ? this.fourThree(rect) : rect;
    if (c.pulse < 1) {
      const size = 0.84 + 0.16 * c.pulse;
      box = { x: box.x + (box.w * (1 - size)) / 2, y: box.y + (box.h * (1 - size)) / 2, w: box.w * size, h: box.h * size }; // prettier-ignore
    }
    this.digits(ctx, box, text, c.paint, true, scale, c.solid);
    ctx.restore();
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

  /* `text` centred in rect as seven-segment digits; glow and faint unlit segments when `glow`. `paint`: the colours
     from the top of the digits to the bottom. */
  digits(ctx, rect, text, paint, glow, scale, solid = 1) {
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
    ctx.fillStyle = paint[0];
    if (paint.length > 1) {
      const blend = ctx.createLinearGradient(0, y, 0, y + h);
      paint.forEach((colour, i) => blend.addColorStop(i / (paint.length - 1), colour));
      ctx.fillStyle = blend;
    }
    for (const ch of text) {
      const lit = this.SEGMENTS[ch];
      if (lit === undefined) {
        x += w + gap * h;
        continue;
      }
      if (glow) {
        ctx.globalAlpha = 0.07 * solid;
        ctx.shadowBlur = 0;
        this.segments(ctx, x, y, w, h, 'abcdefg');
      }
      ctx.globalAlpha = solid;
      ctx.shadowColor = paint[paint.length >> 1];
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
