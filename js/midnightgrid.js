/* midnightgrid.js: the code grid that takes over every screen as the countdown (countdown.js) reaches midnight: from one second
 * before it glitches in hard over the picture, screen by screen, until half a second after; then it glitches to black, stays black
 * for `gridBlack` seconds, and only then does the new year start (the year and its scene, or newyear.js's sequence).
 *
 * Defines: MidnightGrid
 *
 * Settings: in Project.data.countdown (MidnightGrid.defaults, part of Countdown.defaults). Countdown.state knows the moment as
 * `grid` (ms from midnight, below 0 before it) and counts `since` from its end (after), so whatever goes by `since` waits for it.
 * Countdown.draw calls it: the preview and the render both get it, and so do the Demo's jumps.
 *
 * What it types is a Code grid of the project's live sources (`gridSource`: its words, colours and text size count), or
 * a plain one. Everything is a function of the ms and countdown.seed (hashed), never Math.random() or the frame before: each
 * screen's picture goes on in steps of STEP ms, not all at the same time, so a frame has only some of them to draw.
 */
'use strict';

const MidnightGrid = {
  BEFORE: 1000, // ms before midnight it starts…
  UNTIL: 500, //   …and after it, when it starts to go
  IN: 300, //      ms a screen takes to be taken over…
  LATE: 150, //    …starting up to this much after the first
  OUT: 300, //     ms it glitches to black
  BACK: 300, //    ms what comes next takes to glitch in from the black
  STEP: 80, //     ms a picture of the grid stays
  VIEWS: 8, //     different grids; more screens than that show them again
  RATE: 8, //      beats a second it runs at (the others: about two)
  BURST: 120, //   ms: the grids break up again and again in stretches of this…
  BURSTS: 0.4, //  …this share of them
  GLITCHES: ['glitch', 'storm', 'channel', 'noise', 'pixelate'],

  defaults() {
    return {
      grid: false,
      gridSource: '', // the live source (a Code grid) it shows; '' or one that's gone: a plain one
      gridBlack: 0.5, // seconds of black before the new year starts
    };
  },

  /* ms after midnight that it's over and the new year starts (0: off) */
  after(c) {
    return c.grid ? this.UNTIL + this.OUT + clamp(Number(c.gridBlack) || 0, 0, 10) * 1000 : 0;
  },

  /* the screens are nothing but it at `t` ms from midnight (before that the picture still shows on some) */
  covers(t) {
    return t >= -this.BEFORE + this.LATE + this.IN;
  },

  /* what it shows, as text: the same key means the same picture */
  key(t) {
    return t >= this.UNTIL + this.OUT ? 'gridblack' : `grid${t}`;
  },

  /* The screens that come back out of the black by a glitch, `since` ms after it: all of them, or those the new year's
     own sequence leaves alone. */
  returning(project, layout, s) {
    const c = project.countdown;
    if (!c.grid || !(s.since >= 0 && s.since < this.BACK) || s.rest !== undefined) return [];
    if (!c.party) return this.screens(layout);
    const taken = new Set(NewYear.screens(project, layout).map(({ rect }) => rect));
    return this.screens(layout).filter(({ rect }) => !taken.has(rect));
  },

  screens(layout) {
    return layout.rects.map((rect, n) => ({ rect, n })).filter(({ rect }) => rect);
  },

  /* the code grids a project can show here */
  sources(project) {
    return Generators.sent(project).filter((gen) => gen.style === 'screens' && gen.desk === 'code');
  },
  recipe(project) {
    const own = this.sources(project).find((gen) => gen.id === project.countdown.gridSource);
    return (
      own || (this.plain ||= { ...Generators.defaults(), ...GEN_LOOK_BASE, ...GEN_LOOKS.code[1], seed: 2027 })
    );
  },

  /* ── drawing ── */

  /* Its part of the moment `t` ms from midnight, over the finished picture. ctx draws in output pixels. */
  draw(ctx, project, layout, s) {
    const c = project.countdown;
    const seed = c.seed >>> 0;
    const t = s.grid;
    const scale = Math.abs(ctx.getTransform().a) || 1;
    const at = (n, k, salt) => Countdown.hash(seed, n, k, salt);
    ctx.save();
    ctx.filter = 'none';
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    for (const { rect, n } of this.screens(layout)) {
      const glitch = (from, to, amount, name) => {
        const random = seededRandom((seed ^ Math.floor(s.ms / Countdown.SLOT) ^ (n * 7919)) >>> 0);
        Transitions.draw(ctx, name, from, to, scale, rect, amount, random, `midnight${n}`, project);
      };
      const out = (t - this.UNTIL) / this.OUT;
      if (out >= 1) {
        ctx.fillStyle = '#000';
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        continue;
      }
      if (out >= 0) {
        glitch(
          this.picture(project, n, rect, scale, t),
          this.black(rect, scale),
          out,
          this.name(c, at(n, 0, 21))
        );
        continue;
      }
      const into = (t + this.BEFORE - at(n, 0, 22) * this.LATE) / this.IN;
      if (into < 0) continue;
      const grid = this.picture(project, n, rect, scale, t);
      if (into < 1) {
        // another glitch every 100 ms, broken up from the first frame
        glitch(
          Compositor.copyOf(ctx, rect, 3),
          grid,
          0.2 + 0.8 * into,
          this.name(c, at(n, Math.floor(into * 3), 23))
        );
        continue;
      }
      const burst = Math.floor((t + this.BEFORE) / this.BURST + at(n, 0, 24));
      const part = ((t + this.BEFORE) / this.BURST + at(n, 0, 24)) % 1;
      if (at(n, burst, 25) < this.BURSTS) glitch(grid, grid, part, this.name(c, at(n, burst, 26)));
      else ctx.drawImage(grid, 0, 0, rect.w * scale, rect.h * scale, rect.x, rect.y, rect.w, rect.h);
    }
    ctx.restore();
  },

  /* what comes next, out of the black (`screens`: returning) */
  drawBack(ctx, project, screens, s) {
    const c = project.countdown;
    const scale = Math.abs(ctx.getTransform().a) || 1;
    for (const { rect, n } of screens) {
      const to = Compositor.copyOf(ctx, rect, 3);
      const random = seededRandom((c.seed ^ Math.floor(s.ms / Countdown.SLOT) ^ (n * 7919)) >>> 0);
      const name = this.name(c, Countdown.hash(c.seed >>> 0, n, 0, 27));
      const amount = s.since / this.BACK;
      Transitions.draw(
        ctx,
        name,
        this.black(rect, scale),
        to,
        scale,
        rect,
        amount,
        random,
        `midnight${n}`,
        project
      );
    }
  },

  name(c, h) {
    if (c.glitch !== 'mix' && TRANSITIONS[c.glitch]) return c.glitch;
    return this.GLITCHES[Math.floor(h * this.GLITCHES.length) % this.GLITCHES.length];
  },

  black(rect, scale) {
    const canvas = Compositor.scratch(4, rect, scale);
    const x = canvas.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalAlpha = 1;
    x.globalCompositeOperation = 'source-over';
    x.filter = 'none';
    x.fillStyle = '#000';
    x.fillRect(0, 0, canvas.width, canvas.height);
    return canvas;
  },

  /* ── the grids ── */

  views: [], // { canvas, key }: what each holds

  /* The code grid of screen n at t → a canvas with it in its first rect × scale pixels */
  picture(project, n, rect, scale, t) {
    const view = n % this.VIEWS;
    const step = Math.floor((t + this.BEFORE) / this.STEP + view / this.VIEWS);
    const gen = this.recipe(project);
    const w = Math.max(1, Math.ceil(rect.w * scale));
    const h = Math.max(1, Math.ceil(rect.h * scale));
    const own = (this.views[view] ||= { canvas: new OffscreenCanvas(w, h), key: '' });
    const key = `${step}|${w}|${h}|${GenScreens.font}|${Compositor.quality}|${JSON.stringify(gen)}`;
    Compositor.use(own.canvas);
    if (own.key === key && own.canvas.width >= w && own.canvas.height >= h) return own.canvas;
    sizeCanvas(own.canvas, w, h);
    const x = own.canvas.getContext('2d');
    x.setTransform(scale, 0, 0, scale, 0, 0);
    x.globalAlpha = 1;
    x.globalCompositeOperation = 'source-over';
    if (gen.crt > 0) Generators.setup();
    GenScreens.paint(x, { x: 0, y: 0, w: rect.w, h: rect.h }, gen, this.state(gen, view, step));
    own.key = key;
    return own.canvas;
  },

  /* A Generators.state of its own: all on fast forward, whatever the sound does (it is over before a bar is). */
  state(gen, view, step) {
    const seconds = (step * this.STEP) / 1000;
    const beat = Math.floor(seconds * this.RATE);
    const hit = (offset) => [beat + offset, (seconds * this.RATE - beat) / this.RATE];
    return {
      uTime: seconds + view * 3,
      uOwn: (gen.seed + view * 131) % 997,
      uSeed: beat + view * 17,
      uPattern: Object.keys(GEN_DESKS).indexOf('code'),
      flow: 64 + view * 5 + seconds * this.RATE,
      uBass: 0.8,
      uMid: 0.6,
      uHigh: 0.7,
      uPulse: 0,
      uGlitch: beat % 3 === 0 ? 0.4 : 0,
      uCorrupt: 0,
      uInvert: 0,
      uBlack: 0,
      uWhite: 0,
      hits: { bass: hit(view), mid: hit(view + 1), high: hit(view + 2) },
    };
  },

  /* in the last minute: its typefaces and its monitor's shader, so that nothing is missing when it comes */
  prepare(project) {
    GenScreens.loadFonts();
    if (this.recipe(project).crt > 0 && Generators.setup()) GenShapes.program(Generators.gl, 'crt', false);
  },
};
