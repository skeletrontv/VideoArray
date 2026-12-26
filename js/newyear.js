/* newyear.js: what happens when the countdown (countdown.js) reaches midnight. The screens glitch to black, the
 * year strobes in TV static, then fireworks go up behind the year; after them the clips fade back in under it, and
 * the year stays for the rest of the countdown's `hold` (Shown for).
 *
 * Defines: NewYear
 *
 * Settings: in Project.data.countdown (NewYear.defaults, part of Countdown.defaults). Countdown.draw calls it, so the
 * preview and the render both get it, and it follows the countdown's clock (the Demo's jumps included).
 * Everything is a function of the ms since midnight and countdown.seed (hashed), never Math.random(): a timeline
 * preview and its render match, and it can be joined at any moment.
 *
 * The year is on screens 1–4 (Countdown.cells). With `partyAll` every other screen goes black and gets fireworks too.
 * There are only SKIES different fireworks displays: each is drawn once a frame and copied to its screens, every
 * other one mirrored, so a wall of 16 costs little more than one of 4.
 *
 * The strobe is all screens flashing at once. More than 3 flashes a second can set off seizures in people with
 * photosensitive epilepsy, so 3 is the default (NewYear.SAFE); the static inside the digits keeps its overall
 * brightness while it moves.
 */
'use strict';

const NewYear = {
  FADE: 2000, //   ms the clips take to come back after the fireworks
  STATIC: 50, //   ms a picture of the static stays
  LIT: 0.45, //    the share of each flash that is lit
  SAFE: 3, //      flashes a second
  SKIES: 4,
  GAP: 1000, //    ms between rockets on one screen
  RISE: 900, //    ms a rocket climbs
  BURN: 2300, //   ms its sparks last
  FINALE: 10000, // ms at the end with three times the rockets
  COLOURS: ['#ffd36b', '#ff4d4d', '#5cb8ff', '#6dff8f', '#d58bff', '#ffffff', '#ff8ad0', '#ffa04d'],

  defaults() {
    return {
      party: true, //     the sequence below; off: a glitch from 00 straight to the year
      partyOut: 2, //     seconds of glitching to black
      strobe: 8, //       seconds the year strobes in static
      strobeRate: 3, //   flashes a second
      fireworks: 60, //   seconds
      sparks: 'mixed', // their colours: 'mixed', 'one' (the countdown's colours) or a GEN_PALETTES name
      partyAll: true, //  every screen joins in, not just 1–4
    };
  },

  /* its parts' lengths, in ms */
  parts(c) {
    const ms = (value, most) => clamp(Number(value) || 0, 0, most) * 1000;
    // (the code grid has gone to black already: midnightgrid.js)
    return {
      out: c.grid ? 0 : ms(c.partyOut, 30),
      strobe: ms(c.strobe, 120),
      fireworks: ms(c.fireworks, 3600),
    };
  },

  /* ms from midnight until it's over (0: off) */
  length(c) {
    if (!c.party) return 0;
    const { out, strobe, fireworks } = this.parts(c);
    return out + strobe + fireworks + this.FADE;
  },

  /* Where it stands `since` ms after midnight → { name: 'out' | 'strobe' | 'fireworks' | 'fade', t: ms into that
     part, length } or null. */
  phase(c, since) {
    if (!c.party || since < 0) return null;
    const { out, strobe, fireworks } = this.parts(c);
    let t = since;
    for (const [name, length] of Object.entries({ out, strobe, fireworks, fade: this.FADE })) {
      if (t < length) return { name, t, length };
      t -= length;
    }
    return null;
  },

  /* is the year lit, t ms into the strobe? */
  lit(c, t) {
    const period = 1000 / clamp(Number(c.strobeRate) || this.SAFE, 0.5, 15);
    return (t % period) / period < this.LIT;
  },

  /* what it shows, as text: the same key means the same picture */
  key(c, phase, ms) {
    if (phase.name !== 'strobe') return `party${ms}`;
    return this.lit(c, phase.t) ? `static${Math.floor(phase.t / this.STATIC)}` : 'black';
  },

  /* The screens it's on → [{ rect, digit: 0–3 for the year's four screens, else -1, n: its place in the list }] */
  screens(project, layout) {
    const year = Countdown.cells(project);
    const list = [];
    year.forEach((index, digit) => {
      if (index >= 0 && layout.rects[index]) list.push({ rect: layout.rects[index], digit });
    });
    if (project.countdown.partyAll)
      layout.rects.forEach((rect, index) => {
        if (rect && !year.includes(index)) list.push({ rect, digit: -1 });
      });
    return list.map((screen, n) => ({ ...screen, n }));
  },

  /* Draw this moment's part of it. → true: that's the whole picture; false: Countdown.draw puts the year on top. */
  draw(ctx, project, layout, s, phase, texts, skin) {
    const c = project.countdown;
    const m = ctx.getTransform();
    const scale = Math.abs(m.a) || 1;
    const screens = this.screens(project, layout);
    ctx.save();
    ctx.filter = 'none';
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (phase.name === 'out')
      for (const screen of screens) this.drawOut(ctx, project, screen, s, phase, m, scale, skin);
    else {
      if (phase.name === 'fade') ctx.globalAlpha = 1 - phase.t / phase.length;
      ctx.fillStyle = '#000';
      for (const { rect } of screens) ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.globalAlpha = 1;
      if (phase.name === 'fireworks') this.drawSkies(ctx, c, screens, phase, scale);
      if (phase.name === 'strobe' && this.lit(c, phase.t))
        for (const { rect, digit } of screens)
          if (digit >= 0)
            this.drawStatic(ctx, c, rect, digit, phase.t, texts[digit], scale, skin.paints[digit]);
    }
    ctx.restore();
    return phase.name === 'out' || phase.name === 'strobe';
  },

  /* ── to black: one glitch transition after another, together going from the picture (00 on it) to black ── */

  drawOut(ctx, project, { rect, digit, n }, s, phase, m, scale, skin) {
    const c = project.countdown;
    const seed = c.seed >>> 0;
    const from = Compositor.copyOf(ctx, rect, 3);
    const own = { ...c, paint: skin.paints[digit], solid: skin.solid };
    if (digit >= 0) Countdown.screen(from.getContext('2d'), rect, scale, own, '00', true);
    const black = Compositor.scratch(4, rect, scale);
    const b = black.getContext('2d');
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.globalAlpha = 1;
    b.globalCompositeOperation = 'source-over';
    b.filter = 'none';
    b.fillStyle = '#000';
    b.fillRect(0, 0, black.width, black.height);
    const name = Countdown.glitchName(c, Countdown.hash(seed, n, Math.floor(phase.t / 400), 11));
    const random = seededRandom((seed ^ Math.floor(s.ms / Countdown.SLOT) ^ (n * 7919)) >>> 0);
    const amount = 0.15 + 0.85 * (phase.t / phase.length); // (broken up from the first frame)
    Transitions.draw(ctx, name, from, black, scale, rect, amount, random, `newyear${n}`, project);
  },

  /* ── the year in static ── */

  /* black specks of every strength, to lay over the digits (made once) */
  noise() {
    if (this.snow) return this.snow;
    this.snow = new OffscreenCanvas(256, 256);
    const image = new ImageData(256, 256);
    const random = seededRandom(2027);
    for (let i = 3; i < image.data.length; i += 4) image.data[i] = random() < 0.35 ? 0 : random() * 255;
    this.snow.getContext('2d').putImageData(image, 0, 0);
    return this.snow;
  },

  drawStatic(ctx, c, rect, digit, t, text, scale, paint) {
    const slot = Math.floor(t / this.STATIC);
    const at = (salt, k = slot) => Countdown.hash(c.seed >>> 0, digit, k, salt);
    const canvas = Compositor.scratch(3, rect, scale);
    const d = canvas.getContext('2d');
    d.save();
    d.setTransform(1, 0, 0, 1, 0, 0);
    d.clearRect(0, 0, canvas.width, canvas.height);
    d.globalAlpha = 1;
    d.globalCompositeOperation = 'source-over';
    d.filter = 'none';
    const [w, h] = [rect.w * scale, rect.h * scale];
    const box = { x: 0, y: 0, w, h };
    Countdown.digits(d, c.fourThree ? Countdown.fourThree(box) : box, text, paint, false, 1);
    // the static, somewhere else in it each time, only where the digits are
    const high = 90; // specks down a screen
    const wide = Math.min(250, Math.round((high * rect.w) / rect.h));
    d.globalCompositeOperation = 'source-atop';
    d.imageSmoothingEnabled = false;
    d.drawImage(
      this.noise(),
      Math.floor(at(12) * (256 - wide)),
      Math.floor(at(13) * (256 - high)),
      wide,
      high,
      0,
      0,
      w,
      h
    );
    d.restore();
    // onto the screen in rows, a few of them out of place
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    const rows = 24;
    for (let row = 0; row < rows; row++) {
      const torn = at(14, slot * rows + row) < 0.22 ? (at(15, slot * rows + row) - 0.5) * 0.22 * rect.w : 0;
      const [y0, y1] = [Math.round((row * h) / rows), Math.round(((row + 1) * h) / rows)];
      if (y1 <= y0) continue;
      ctx.drawImage(canvas, 0, y0, w, y1 - y0, rect.x + torn, rect.y + y0 / scale, rect.w, (y1 - y0) / scale);
    }
    ctx.restore();
  },

  /* ── fireworks ── */

  skies: [], // one canvas each

  drawSkies(ctx, c, screens, phase, scale) {
    // each as big as its biggest screen, always 16:9 (a screen of another shape shows the middle of it)
    const used = [];
    for (const { rect, n } of screens) {
      const sky = n % this.SKIES;
      used[sky] = Math.max(used[sky] || 0, rect.h * scale, (rect.w * scale * 9) / 16);
    }
    used.forEach((size, sky) => {
      const h = Math.max(1, Math.ceil(size));
      const w = Math.ceil((h * 16) / 9);
      if (!this.skies[sky]) this.skies[sky] = new OffscreenCanvas(w, h);
      const canvas = Compositor.use(this.skies[sky]);
      sizeCanvas(canvas, w, h);
      const x = canvas.getContext('2d');
      x.globalCompositeOperation = 'source-over';
      x.globalAlpha = 1;
      x.fillStyle = '#000';
      x.fillRect(0, 0, w, h);
      x.globalCompositeOperation = 'lighter';
      x.lineCap = 'round';
      for (const rocket of this.rockets(c, sky, phase)) this.drawRocket(x, w, h, rocket);
    });
    for (const { rect, n } of screens) {
      const canvas = this.skies[n % this.SKIES];
      const k = Math.min(canvas.width / rect.w, canvas.height / rect.h);
      const [w, h] = [rect.w * k, rect.h * k];
      const mirrored = Math.floor(n / this.SKIES) % 2 === 1;
      ctx.save();
      ctx.translate(rect.x + (mirrored ? rect.w : 0), rect.y);
      if (mirrored) ctx.scale(-1, 1);
      ctx.drawImage(canvas, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h, 0, 0, rect.w, rect.h);
      ctx.restore();
    }
  },

  /* The rockets in one sky at this moment → [{ t: ms since launch, random, colours }]. The last one is out by the end. */
  rockets(c, sky, { t, length }) {
    const seed = c.seed >>> 0;
    const life = this.RISE + this.BURN;
    const last = length - life; // the latest launch
    const colours = this.colours(c);
    const list = [];
    for (let k = Math.max(0, Math.floor((t - life) / this.GAP) - 1); k * this.GAP <= t; k++) {
      const many = k * this.GAP > last - this.FINALE && length > this.FINALE * 2 ? 3 : 1;
      for (let j = 0; j < many; j++) {
        const id = k * 3 + j;
        // (the first go up at once)
        const launch = (k + (k ? 0.9 : 0.25) * Countdown.hash(seed, sky, id, 16)) * this.GAP;
        const age = t - launch;
        if (age < 0 || age >= life || launch > last) continue;
        const random = seededRandom(Math.floor(Countdown.hash(seed, sky, id, 17) * 4294967296));
        const pick = () => colours[Math.floor(random() * colours.length)];
        list.push({ t: age, colours: [pick(), pick()], random });
      }
    }
    return list;
  },

  colours(c) {
    if (c.sparks === 'one') return c.colours === 'one' ? [c.colour] : Countdown.stops(c);
    const palette = GEN_PALETTES[c.sparks];
    return palette && palette.length > 1 ? palette.slice(1) : this.COLOURS;
  },

  /* One rocket in a w × h sky: its climb, then its sparks, slowing down and falling. */
  drawRocket(x, w, h, { t, colours, random }) {
    const kind = random(); // < 0.2 a ring, > 0.75 a willow (gold's long drooping trails), else a ball
    const willow = kind > 0.75;
    const [cx, cy] = [w * (0.14 + 0.72 * random()), h * (0.16 + 0.38 * random())];
    const from = cx + (random() - 0.5) * w * 0.12;
    const reach = h * (0.26 + 0.2 * random());
    const thin = Math.max(1, h * 0.0045);
    if (t < this.RISE) {
      const up = (p) => 1 - (1 - p) ** 2;
      const [p, q] = [up(t / this.RISE), up(Math.max(0, t / this.RISE - 0.12))];
      x.beginPath();
      x.moveTo(from + (cx - from) * q, h + (cy - h) * q);
      x.lineTo(from + (cx - from) * p, h + (cy - h) * p);
      x.strokeStyle = '#ffdf9e';
      x.lineWidth = thin;
      x.globalAlpha = 0.8 * (1 - 0.6 * (t / this.RISE));
      x.stroke();
      return;
    }
    const age = (t - this.RISE) / 1000; // s since it burst
    const left = 1 - (t - this.RISE) / this.BURN; // 1 → 0
    const drag = willow ? 1.7 : 2.8;
    const fall = h * (willow ? 0.09 : 0.045);
    const tail = willow ? 0.42 : 0.13; // s
    const tilt = random() * Math.PI;
    const flat = 0.25 + random() * 0.6;
    const spread = (time) => 1 - Math.exp(-drag * Math.max(0, time));
    const drop = (time) => fall * Math.max(0, time) ** 2;
    const [now, was] = [spread(age), spread(age - tail)];
    const [low, lower] = [drop(age - tail), drop(age)];
    const count = willow ? 44 : 60;
    const paths = [new Path2D(), new Path2D()];
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const z = random() * 2 - 1;
      const speed = reach * (0.85 + 0.3 * random());
      let [dx, dy] = [Math.cos(angle) * Math.sqrt(1 - z * z), Math.sin(angle) * Math.sqrt(1 - z * z)];
      if (kind < 0.2) {
        const [a, b] = [Math.cos(angle), Math.sin(angle) * flat];
        dx = a * Math.cos(tilt) - b * Math.sin(tilt);
        dy = a * Math.sin(tilt) + b * Math.cos(tilt);
      }
      const path = paths[i % 2];
      path.moveTo(cx + dx * speed * was, cy + dy * speed * was + low);
      path.lineTo(cx + dx * speed * now, cy + dy * speed * now + lower);
    }
    paths.forEach((path, i) => {
      // near the end the two halves twinkle in turn
      const twinkle = left < 0.4 && Math.floor(t / 70) % 2 === i ? 0.35 : 1;
      const light = Math.min(1, left * 1.6) * twinkle;
      x.strokeStyle = willow ? '#ffcf70' : colours[i];
      if (Compositor.quality !== 'low') {
        x.globalAlpha = 0.22 * light; // its glow
        x.lineWidth = thin * 5;
        x.stroke(path);
      }
      x.globalAlpha = light;
      x.lineWidth = thin;
      x.stroke(path);
      if (age < 0.35) {
        x.strokeStyle = '#ffffff'; // white hot at first
        x.globalAlpha = 1 - age / 0.35;
        x.stroke(path);
      }
    });
  },
};
