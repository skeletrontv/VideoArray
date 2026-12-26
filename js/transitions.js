/* transitions.js: TV-style transitions between two clips in a cell, drawn instead of a blend mode.
 *
 * Defines: TRANSITION_COSTS, TRANSITIONS, PIXEL_SORT, Transitions
 *
 * The Glitch group (heavy glitch, static storm, noise dissolve, waves, pixelate, pixel sort, dither) works on small
 * copies of the pictures (Transitions.buffer) whose size comes from the output size, never the preview's, so
 * the blocks, strips and sorted streaks fall in the same places in the preview and the render (except at the
 * preview's Quality Low, which works them out on fewer pixels: see grid). Only pixel sort reads its buffer back (in a
 * preview that plays, the frame before's: pixelreader.js, since waiting for the graphics card stops the page);
 * the others stay where the graphics card draws (a buffer made for reading makes every draw into it a copy
 * from the graphics card to the processor).
 *
 * What one costs is mostly how many of its two pictures it needs: on the user's laptop making one took about 1 ms, what a
 * Very light one then does with it under 0.1 ms. So those look at one picture at a time, draw it about once and lay plain
 * rectangles over it, and never read pixels back; the ones in STRAIGHT need no copy of it either.
 *
 * A swap's blend can be a canvas blend mode (BLEND_MODES in schedule.js), one of these, or 'clip': a clip from
 * the transition folder played over a cut (Schedule.addSegment). Compositor.cells paints what's under the
 * incoming clip into one scratch canvas and the incoming clip into another, then hands both to
 * Transitions.draw with the transition's progress (0 → 1). Everything random comes from the `random` it's given,
 * seeded from the look seed, the cell and the frame number, so the render matches the preview.
 */
'use strict';

/* What transitions cost, the cheapest first: the groups they are listed in. Very light: one picture at a time and a few
   rectangles. Light: both pictures. Medium: both, worked over on small copies or in dots. Heavy: hundreds of strips, or
   pixels read back and sorted. */
const TRANSITION_COSTS = ['Very light', 'Light', 'Medium', 'Heavy'];

/* name → [label, group]. New ones go at the end: a project's swaps.blends keeps this order (the seeded picks
   read it). */
const TRANSITIONS = {
  static: ['Static burst', 'Very light'],
  channel: ['Channel change', 'Very light'],
  power: ['CRT off / on', 'Very light'],
  vhs: ['VHS glitch', 'Light'],
  roll: ['Vertical roll', 'Light'],
  glitch: ['Heavy glitch', 'Medium'],
  storm: ['Static storm', 'Very light'],
  noise: ['Noise dissolve', 'Medium'],
  waves: ['Waves', 'Heavy'],
  pixelate: ['Pixelate', 'Light'],
  pixelsort: ['Pixel sort', 'Heavy'],
  dither: ['Dither', 'Medium'],
  signal: ['No signal', 'Very light'],
  bars: ['Colour bars', 'Very light'],
  squash: ['Side collapse', 'Very light'],
  lines: ['Scanline close', 'Very light'],
  shutter: ['Shutter', 'Very light'],
  skip: ['Signal skip', 'Very light'],
  dropout: ['Dropout', 'Very light'],
  punch: ['Punch in', 'Very light'],
  tear: ['Torn signal', 'Very light'],
  hold: ['Stuck line', 'Very light'],
  sweep: ['Beam sweep', 'Light'],
  interlace: ['Interlace', 'Light'],
};

/* Pixel sort's settings (a project's swaps.pixelsort, set in Transitions → Transition effects under Pixel sort):
   the choices for each and the defaults, which draw the pixel sort as it was before it had settings. */
const PIXEL_SORT = {
  direction: [
    ['down', 'Down'],
    ['up', 'Up'],
    ['right', 'Right'],
    ['left', 'Left'],
    ['mixed', 'Mixed'],
  ],
  sortBy: [
    ['brightness', 'Brightness'],
    ['hue', 'Hue'],
    ['saturation', 'Saturation'],
  ],
  runs: [
    ['bright', 'Bright parts'],
    ['dark', 'Dark parts'],
    ['edges', 'Between edges'],
    ['random', 'Random lengths'],
    ['all', 'Whole lines'],
  ],
  shape: [
    ['peak', 'Peak at the cut'],
    ['build', 'Build up, snap'],
    ['melt', 'Snap, melt away'],
    ['hold', 'Hold'],
  ],
  change: [
    ['dissolve', 'Dissolve'],
    ['cut', 'Cut'],
  ],
  detail: [
    [80, 'Chunky'],
    [160, 'Coarse'],
    [320, 'Fine'],
    [640, 'Finest'],
  ],
  defaults() {
    return {
      direction: 'down', // which way the streaks pour: down | up | right | left | mixed (one per swap)
      sortBy: 'brightness', // what orders a run: brightness | hue | saturation
      runs: 'bright', //    which pixels sort: bright | dark | edges (between them) | random (lengths) | all
      reach: 0.9, //        0–1: how much of the picture joins the runs at full strength
      lines: 1, //          0–1: how many lines sort (some always stay as they are)
      steady: false, //     the same lines for the whole swap (else they flicker frame to frame)
      maxLength: 1, //      0–1 of a line: longer runs are cut into pieces this long
      detail: 320, //       pixels across the cell's shorter side that get sorted
      shape: 'peak', //     how strong over the swap: peak (at the cut) | build | melt | hold
      change: 'dissolve', // how the new clip comes in: dissolve | cut
    };
  },
};

const Transitions = {
  /* Those that only ever draw a picture whole, at its own size (moved at most): Compositor.drawTransition hands them its
     layers to draw straight into the cell, instead of canvases to copy from. */
  STRAIGHT: new Set(['signal', 'bars', 'lines', 'shutter', 'skip', 'dropout', 'sweep']),

  /* 'clip' is a hard cut at the midpoint; the transition clip itself is drawn as its own layer on top */
  isTransition(blend) {
    return !!TRANSITIONS[blend] || blend === 'clip';
  },

  /* from, to: canvases holding the two pictures at `scale` pixels per output pixel, the size of `rect` (for one that is
     STRAIGHT, functions (x, y) that draw them into ctx with their corner there).
     amount: 0 (all `from`) → 1 (all `to`). id: names this transition (the incoming layer's key). project: the
     project drawn, for transitions with settings (Pixel sort); without it they draw with their defaults. */
  draw(ctx, name, from, to, scale, rect, amount, random, id, project = null) {
    this.scale = scale; // for small(): the pictures hold rect.w × scale pixels
    const { x, y, w, h } = rect;
    // draw part of a picture: local output coordinates in, output coordinates out
    const img = (picture, sx, sy, sw, sh, dx, dy, dw, dh) => {
      if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;
      ctx.drawImage(picture, sx * scale, sy * scale, sw * scale, sh * scale, dx, dy, dw, dh);
    };
    // draw a whole picture, by default over the whole rect
    const whole = (picture, dx = x, dy = y, dw = w, dh = h) =>
      typeof picture === 'function' ? picture(dx, dy) : img(picture, 0, 0, w, h, dx, dy, dw, dh);
    const picture = amount < 0.5 ? from : to; // the side showing: before or after the cut

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    // start clean: whatever the last cell drew with must not carry over into this one
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    const paint = this.painters[name];
    if (paint) {
      const peak = amount < 0.5 ? amount * 2 : (1 - amount) * 2; // 0 → 1 → 0: strongest at the cut
      paint.call(this, {
        ctx,
        rect,
        from,
        to,
        picture,
        amount,
        peak,
        random,
        id,
        img,
        whole,
        scale,
        project,
      });
    } else whole(picture); // 'clip': a cut (the transition clip is its own layer on top)
    ctx.restore();
  },

  /* Which of the two pictures transition `name` looks at when it is at `amount` → [from, to]: one that isn't need not
     be drawn (Compositor.drawTransition). It must say so of every picture its painter reads. */
  sides(name, amount, project = null) {
    const cut = [amount < 0.5, amount >= 0.5];
    const fade = (a, b) => [amount < b, amount > a]; // (smooth(a, b, amount) is 1, is 0)
    switch (name) {
      case 'static':
      case 'power':
      case 'storm':
      case 'squash':
      case 'lines':
      case 'shutter':
      case 'skip':
      case 'dropout':
      case 'punch':
      case 'tear':
      case 'hold':
        return cut;
      case 'signal':
        return [amount < 0.3, amount >= 0.7];
      case 'bars':
        return [amount < 0.42, amount >= 0.58];
      case 'channel':
        return [amount < 0.3, amount >= 0.6];
      case 'pixelate':
        return fade(0.4, 0.6);
      case 'pixelsort':
        return this.sortSettings(project).change === 'cut' ? cut : fade(0.4, 0.6);
      case 'waves':
        return [amount < 0.65, amount > 0.35];
    }
    return [true, true];
  },

  /* One function per transition. Each gets { ctx, rect, from, to, picture, amount, peak, random, id, img,
     whole, scale, project } (see draw) and draws inside `rect`, on black. */
  painters: {
    /* snow over the picture, strongest at the cut, with a flash */
    static({ ctx, rect, picture, peak, random, whole }) {
      whole(picture);
      this.snow(ctx, rect, Math.min(1, peak * 1.4), random);
      ctx.globalAlpha = peak * 0.18;
      ctx.fillStyle = '#fff';
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    },

    /* the old channel loses sync and breaks up into snow; the new one rolls in and settles, with its number */
    channel({ ctx, rect, from, to, amount, random, id, img, whole }) {
      const { x, y, w, h } = rect;
      if (amount < 0.3) {
        // the old channel loses sync: jumps and slips
        const k = amount / 0.3;
        const dy = (random() - 0.3) * h * 0.25 * k;
        ctx.fillRect(x, y, w, h);
        whole(from, x + (random() - 0.5) * w * 0.04 * k, y + dy);
        this.snow(ctx, rect, k * 0.6, random);
      } else if (amount < 0.6) {
        // between channels
        ctx.fillRect(x, y, w, h);
        this.snow(ctx, rect, amount < 0.45 ? 1 : 0.35, random);
      } else {
        // the new channel rolls in and settles
        const k = 1 - (amount - 0.6) / 0.4;
        this.rolled(ctx, img, to, rect, k * k * 0.7, h * 0.08);
        this.snow(ctx, rect, k * 0.5, random);
      }
      if (amount > 0.2) this.osd(ctx, rect, `CH ${String(2 + (this.hash(id) % 97)).padStart(2, '0')}`);
    },

    /* the old picture collapses to a bright line, then a dot; the new one opens out the same way */
    power({ ctx, rect, picture, peak, whole }) {
      const { x, y, w, h } = rect;
      ctx.fillRect(x, y, w, h);
      const t = peak; // 0: full picture, 1: dark
      const cx = x + w / 2;
      const cy = y + h / 2;
      if (t < 0.6) {
        // the picture collapses to a bright line
        const k = t / 0.6;
        const lineH = Math.max(h * 0.006, h * (1 - k) * (1 - k));
        whole(picture, x, cy - lineH / 2, w, lineH);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, k * 1.2);
        ctx.fillStyle = '#d8e8ff';
        ctx.fillRect(x, cy - lineH / 2, w, lineH);
      } else {
        // the line shrinks to a dot
        const k = (t - 0.6) / 0.4;
        const lineW = Math.max(h * 0.012, w * (1 - k) * (1 - k));
        const lineH = Math.max(1, h * 0.006);
        ctx.shadowColor = '#bcd4ff';
        ctx.shadowBlur = h * 0.03;
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 1 - k * 0.6;
        ctx.fillRect(cx - lineW / 2, cy - lineH / 2, lineW, lineH);
      }
    },

    /* a ghost to the side, torn slices from both pictures, a noise band and a colour cast */
    vhs({ ctx, rect, from, to, picture, amount, peak, random, img, whole }) {
      const { x, y, w, h } = rect;
      whole(picture);
      ctx.globalCompositeOperation = 'lighten';
      ctx.globalAlpha = 0.6 * peak;
      whole(picture, x + w * 0.025 * peak, y);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      const slices = 3 + Math.floor(peak * 12 * random());
      for (let i = 0; i < slices; i++) {
        const sh = h * (0.015 + random() * 0.1);
        const sy = random() * (h - sh);
        const source = random() < amount ? to : from;
        img(source, 0, sy, w, sh, x + (random() - 0.5) * w * 0.3 * peak, y + sy, w, sh);
      }
      const band = h * 0.12;
      Effects.noiseBand(ctx, x, y + random() * (h - band), w, band, peak, random);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.25 * peak;
      ctx.fillStyle = random() < 0.5 ? '#ff00c8' : '#00e5ff';
      ctx.fillRect(x, y, w, h);
    },

    /* the picture loses vertical hold and rolls up into the next one */
    roll({ ctx, rect, from, to, amount, peak, random, whole }) {
      const { x, y, w, h } = rect;
      const k = amount * amount * (3 - 2 * amount); // eased
      const gap = h * 0.1;
      const offset = k * (h + gap);
      ctx.fillRect(x, y, w, h);
      const jitter = (random() - 0.5) * w * 0.015 * peak;
      whole(from, x + jitter, y - offset);
      whole(to, x + jitter, y - offset + h + gap);
      // the blanking bar between them
      const bar = y - offset + h;
      ctx.globalAlpha = 0.5;
      Effects.noiseBand(ctx, x, bar, w, gap, 0.6, random);
    },

    /* ── Glitch ── */

    /* torn RGB channels, blocks of both pictures thrown sideways, inverted and colour-flashed slabs */
    glitch({ ctx, rect, from, to, picture, amount, peak, random, img }) {
      const { x, y, w, h } = rect;
      const { cols, rows } = this.grid(rect, 360);
      // the picture split into its red, green and blue, each shifted its own way, added back together
      const shift = w * 0.06 * peak * (0.4 + random());
      const lift = h * 0.01 * peak * (random() - 0.5);
      ctx.fillRect(x, y, w, h);
      ctx.globalCompositeOperation = 'lighter';
      const small = this.small('channels', picture, rect, cols, rows); // shrunk once, for all three
      for (const [colour, dx, dy] of [
        ['#f00', -shift, lift],
        ['#0f0', 0, 0],
        ['#00f', shift, -lift],
      ]) {
        const channel = this.buffer('channel', cols, rows);
        channel.ctx.globalCompositeOperation = 'copy';
        channel.ctx.drawImage(small.canvas, 0, 0);
        channel.ctx.globalCompositeOperation = 'multiply';
        channel.ctx.fillStyle = colour;
        channel.ctx.fillRect(0, 0, cols, rows);
        ctx.drawImage(channel.canvas, x + dx, y + dy, w, h);
      }
      ctx.globalCompositeOperation = 'source-over';
      // blocks of either picture, thrown sideways
      const blocks = Math.round(6 + peak * 40);
      for (let i = 0; i < blocks; i++) {
        const bw = w * (0.08 + random() * 0.6);
        const bh = h * (0.005 + random() * random() * 0.12);
        const bx = random() * (w - bw);
        const by = random() * (h - bh);
        const source = random() < amount ? to : from;
        img(source, bx, by, bw, bh, x + bx + (random() - 0.5) * w * 0.5 * peak, y + by, bw, bh);
      }
      // a few slabs inverted, a few flashed with a hard colour
      const slabs = Math.round(peak * 8 * random());
      for (let i = 0; i < slabs; i++) {
        const sh = h * (0.01 + random() * 0.08);
        const sy = y + random() * (h - sh);
        const invert = random() < 0.5;
        ctx.globalCompositeOperation = invert ? 'difference' : 'screen';
        ctx.fillStyle = invert
          ? '#fff'
          : ['#ff00c8', '#00e5ff', '#39ff14', '#fff200'][Math.floor(random() * 4)];
        ctx.globalAlpha = invert ? 1 : 0.6;
        ctx.fillRect(x, sy, w, sh);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      // a band of digital noise
      const band = h * 0.06 * peak;
      if (band > 1) Effects.noiseBand(ctx, x, y + random() * (h - band), w, band, peak, random);
    },

    /* snow takes the screen over: rolling bright bars, the picture breaking through, then the next one */
    storm({ ctx, rect, picture, peak, random, whole }) {
      const { x, y, w, h } = rect;
      ctx.fillRect(x, y, w, h);
      // the picture jumps and slips under the snow
      ctx.globalAlpha = 1 - this.smooth(0.55, 0.95, peak);
      whole(picture, x + (random() - 0.5) * w * 0.05 * peak, y + (random() - 0.5) * h * 0.08 * peak);
      ctx.globalAlpha = 1;
      this.snow(ctx, rect, Math.min(1, peak * 1.6), random);
      // bright sync bars rolling through
      const bars = 1 + Math.floor(random() * 3);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < bars; i++) {
        const bh = h * (0.03 + random() * 0.12);
        ctx.globalAlpha = 0.35 * peak;
        ctx.fillStyle = '#fff';
        ctx.fillRect(x, y + random() * (h - bh), w, bh);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    },

    /* the new picture comes through in blocks, in an order of its own; the edge of the change crackles */
    noise({ ctx, rect, from, to, amount, random, id, whole }) {
      const { x, y, w, h } = rect;
      const { cols, rows } = this.grid(rect, 48);
      const order = seededRandom(this.hash(id) ^ 0x51ed); // the same block order on every frame
      const mask = this.buffer('mask', cols, rows);
      const edge = this.buffer('edge', cols, rows);
      const maskData = mask.ctx.createImageData(cols, rows);
      const edgeData = edge.ctx.createImageData(cols, rows);
      const width = 0.08;
      const reach = amount * (1 + width); // runs past 1 so the last blocks finish
      for (let i = 0; i < cols * rows; i++) {
        const at = order() * (1 - width) + width * ((i % cols) / cols); // a slight sweep across
        if (at < reach - width) maskData.data[i * 4 + 3] = 255;
        else if (at < reach) {
          const k = i * 4;
          const bright = random() < 0.5 ? 255 : 0;
          edgeData.data[k] = random() < 0.7 ? bright : random() * 255;
          edgeData.data[k + 1] = random() < 0.7 ? bright : random() * 255;
          edgeData.data[k + 2] = random() < 0.7 ? bright : random() * 255;
          edgeData.data[k + 3] = 255;
        }
      }
      mask.ctx.putImageData(maskData, 0, 0);
      edge.ctx.putImageData(edgeData, 0, 0);
      whole(from);
      // the new picture through the mask, at full size
      const sw = Math.ceil(w * this.scale);
      const sh = Math.ceil(h * this.scale);
      const through = this.buffer('through', sw, sh);
      through.ctx.drawImage(to, 0, 0, sw, sh, 0, 0, sw, sh);
      through.ctx.globalCompositeOperation = 'destination-in';
      through.ctx.imageSmoothingEnabled = false;
      through.ctx.drawImage(mask.canvas, 0, 0, sw, sh);
      ctx.drawImage(through.canvas, x, y, w, h);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(edge.canvas, x, y, w, h);
    },

    /* the picture bends in waves running down it, strongest at the cut, as the new one fades through */
    waves({ ctx, rect, from, to, amount, peak, random, id, scale }) {
      const { x, y, w, h } = rect;
      const shape = seededRandom(this.hash(id) ^ 0x3a7e);
      const turns = 2 + shape() * 4; // waves down the picture
      const speed = (shape() < 0.5 ? -1 : 1) * (6 + shape() * 8);
      const strips = Math.max(24, Math.round(this.grid(rect, 160).rows));
      const sh = h / strips;
      const swing = w * 0.18 * peak * peak;
      // the new picture comes in a little sooner than that: strips overlap by a pixel, where it used to be laid on twice
      const faded = this.smooth(0.35, 0.65, amount);
      const mix = faded + (faded * (1 - faded)) / Math.max(1, sh);
      // both pictures as one, and that twice side by side: each strip wraps round inside it, so the edge never shows
      // black, and is a single draw (hundreds of strips a cell are what this costs)
      const [cols, rows] = [w, h].map((side) => Math.max(1, Math.round(side * scale)));
      const both = this.buffer('waves', cols * 2, rows);
      const pictures = [[from, mix < 1 || from === to ? 1 : 0]];
      if (from !== to) pictures.push([to, mix]);
      for (const [picture, alpha] of pictures) {
        if (alpha <= 0) continue;
        both.ctx.globalAlpha = alpha;
        for (const at of [0, cols])
          both.ctx.drawImage(picture, 0, 0, w * scale, h * scale, at, 0, cols, rows);
      }
      const [across, down] = [cols / w, rows / h];
      for (let i = 0; i < strips; i++) {
        const sy = i * sh;
        const off =
          swing * Math.sin((sy / h) * turns * Math.PI * 2 + amount * speed) +
          swing * 0.15 * Math.sin((sy / h) * 37 + amount * 40);
        const tall = Math.min(sh + 1, h - sy);
        ctx.drawImage(both.canvas, (off > 0 ? w - off : -off) * across, sy * down, cols, tall * down, x, y + sy, w, tall); // prettier-ignore
      }
      ctx.globalAlpha = 1;
      // the odd bright line where the signal tears
      if (random() < peak) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.25 * peak;
        ctx.fillStyle = '#fff';
        ctx.fillRect(x, y + random() * h, w, Math.max(1, h * 0.004));
      }
    },

    /* the picture breaks into bigger and bigger squares, swaps under them, and sharpens again */
    pixelate({ ctx, rect, from, to, amount, peak, whole }) {
      const { x, y, w, h } = rect;
      const block = Math.max(1, Math.round(Math.min(w, h) * 0.1 * peak * peak));
      const mix = this.smooth(0.4, 0.6, amount);
      if (block <= 1) return whole(mix < 0.5 ? from : to);
      const cols = Math.max(1, Math.round(w / block));
      const rows = Math.max(1, Math.round(h / block));
      const buffer = this.small('pixels', from, rect, cols, rows, to, mix);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(buffer.canvas, x, y, w, h);
    },

    /* the new picture comes through in dots, more and more of them, in the even pattern of an old 1-bit screen */
    dither({ ctx, rect, from, to, amount, whole }) {
      const { x, y, w, h } = rect;
      whole(from);
      const level = Math.round(clamp(amount, 0, 1) * 64);
      if (!level) return;
      if (level === 64) return whole(to);
      const sw = Math.ceil(w * this.scale);
      const sh = Math.ceil(h * this.scale);
      const through = this.buffer('through', sw, sh);
      through.ctx.drawImage(to, 0, 0, sw, sh, 0, 0, sw, sh);
      through.ctx.globalCompositeOperation = 'destination-in';
      through.ctx.imageSmoothingEnabled = false;
      const pattern = this.ditherTile(level);
      pattern.setTransform(new DOMMatrix().scale(this.dot(rect) * this.scale));
      through.ctx.fillStyle = pattern;
      through.ctx.fillRect(0, 0, sw, sh);
      ctx.drawImage(through.canvas, 0, 0, sw, sh, x, y, sw / this.scale, sh / this.scale);
    },

    /* runs of pixels sorted along each line into streaks that pour over the cut; how is up to the project's
       swaps.pixelsort (PIXEL_SORT, Transitions.sortSettings). The defaults draw what it always drew. */
    pixelsort({ ctx, rect, from, to, amount, peak, random, id, whole, project }) {
      const { x, y, w, h } = rect;
      const s = this.sortSettings(project);
      const strength =
        s.shape === 'build'
          ? amount < 0.5
            ? amount * 2
            : 0
          : s.shape === 'melt'
            ? amount < 0.5
              ? 0
              : (1 - amount) * 2
            : s.shape === 'hold'
              ? 1
              : peak;
      const mix = s.change === 'cut' ? (amount < 0.5 ? 0 : 1) : this.smooth(0.4, 0.6, amount);
      if (strength < 0.02) return whole(mix < 0.5 ? from : to);
      const { cols, rows } = this.grid(rect, s.detail);
      // shrunk on the graphics card first, so only a small picture is read back from it, once
      const small = this.small('sorting', from, rect, cols, rows, to, mix);
      const buffer = this.buffer('sort', cols, rows, true);
      let image;
      // a preview that plays doesn't wait for the card: it sorts the picture of the frame before (PixelReader)
      const late =
        Cameras.live && Clock.playing
          ? PixelReader.read(`${id}|${Math.round(x)}|${Math.round(y)}`, small.canvas)
          : undefined;
      if (late) image = new ImageData(new Uint8ClampedArray(late), cols, rows);
      else if (late === null)
        return void ctx.drawImage(small.canvas, x, y, w, h); // (its first frame: nothing to sort yet)
      else {
        buffer.ctx.drawImage(small.canvas, 0, 0);
        image = buffer.ctx.getImageData(0, 0, cols, rows);
      }
      const px = new Uint32Array(image.data.buffer);
      const d = image.data;
      const bright = new Uint8Array(cols * rows); // 0–255: picks the runs
      for (let i = 0; i < px.length; i++)
        bright[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
      const key = s.sortBy === 'brightness' ? bright : this.sortKeys(d, px.length, s.sortBy); // orders them
      // the direction the streaks pour: along columns (down, up) or rows (right, left); Mixed picks one per swap
      const swap = this.hash(id || '');
      const direction = s.direction === 'mixed' ? ['down', 'up', 'right', 'left'][swap % 4] : s.direction;
      const across = direction === 'right' || direction === 'left';
      const reverse = direction === 'up' || direction === 'left';
      const lines = across ? rows : cols;
      const length = across ? cols : rows;
      const step = across ? 1 : cols;
      const idx = new Int32Array(length); // the pixels of the line being sorted, in pouring order
      // the lower the threshold, the more of each line joins a run
      const reach = strength * s.reach;
      const threshold = Math.round((1 - reach) * 255);
      const dark = Math.round(reach * 255);
      const edge = 4 + reach * 40; // a jump in brightness bigger than this ends a run
      const longest = Math.max(2, Math.round(s.maxLength * length));
      // a run sorted without making garbage: each entry packs its key over its place in the run, so a plain
      // numeric sort of the typed array orders them (ties keep their order)
      const keys = new Uint32Array(length);
      const copy = new Uint32Array(length);
      const sortRun = (start, end) => {
        for (let a = start; a < end; a += longest) {
          const n = Math.min(end, a + longest) - a;
          if (n < 2) continue;
          for (let k = 0; k < n; k++) {
            const i = idx[a + k];
            keys[k] = (key[i] << 20) | k;
            copy[k] = px[i];
          }
          const sorted = keys.subarray(0, n).sort();
          for (let k = 0; k < n; k++) px[idx[a + k]] = copy[sorted[k] & 0xfffff];
        }
      };
      // a number in [0, 1) that stays put for this swap: Steady lines, Random runs
      const fixed = (a, b) => (this.mixHash(swap, a, b) >>> 8) / 16777216;
      const share = (0.35 + strength) * s.lines;
      for (let line = 0; line < lines; line++) {
        // some lines stay as they are
        if ((s.steady ? fixed(line, 0) : random()) > share) continue;
        const base = across ? line * cols : line;
        for (let k = 0; k < length; k++) idx[k] = base + (reverse ? length - 1 - k : k) * step;
        if (s.runs === 'all') {
          sortRun(0, length);
          continue;
        }
        if (s.runs === 'random') {
          // runs of random lengths, longer as the transition peaks
          for (let start = 0; start < length;) {
            const run = Math.max(2, Math.round(fixed(line, start + 1) * longest * strength));
            sortRun(start, Math.min(length, start + run));
            start += run;
          }
          continue;
        }
        if (s.runs === 'edges') {
          // every pixel sorts, in runs that end where the brightness jumps
          let start = 0;
          for (let r = 1; r <= length; r++) {
            if (r < length && Math.abs(bright[idx[r]] - bright[idx[r - 1]]) <= edge) continue;
            sortRun(start, r);
            start = r;
          }
          continue;
        }
        let start = -1;
        for (let r = 0; r <= length; r++) {
          const b = r < length ? bright[idx[r]] : -1;
          const inside = r < length && (s.runs === 'dark' ? b <= dark : b >= threshold);
          if (inside && start < 0) start = r;
          else if (!inside && start >= 0) {
            sortRun(start, r);
            start = -1;
          }
        }
      }
      buffer.ctx.putImageData(image, 0, 0);
      ctx.drawImage(buffer.canvas, x, y, w, h);
    },

    /* ── the very light ones: one picture at a time, and plain rectangles ── */

    /* the picture slips and is gone: the blue screen of a set without a signal; then the next one locks in */
    signal({ ctx, rect, from, to, amount, random, whole }) {
      const { x, y, w, h } = rect;
      ctx.fillRect(x, y, w, h);
      if (amount >= 0.3 && amount < 0.7) {
        ctx.fillStyle = '#1a22b8';
        ctx.fillRect(x, y, w, h);
        this.osd(ctx, rect, 'NO SIGNAL');
      } else {
        const k = amount < 0.3 ? amount / 0.3 : (1 - amount) / 0.3; // 0: steady, 1: lost
        whole(
          amount < 0.3 ? from : to,
          x + (random() - 0.5) * w * 0.08 * k,
          y + (random() - 0.5) * h * 0.2 * k * k
        );
      }
      const band = h * 0.1;
      Effects.noiseBand(
        ctx,
        x,
        y + random() * (h - band),
        w,
        band,
        Math.min(1, 3 * Math.min(amount, 1 - amount)),
        random
      );
    },

    /* a test card's colour bars drop over the picture one by one, and drop away from the next */
    bars({ ctx, rect, from, to, amount, id, whole }) {
      const { x, y, w, h } = rect;
      if (amount < 0.42) whole(from);
      else if (amount >= 0.58) whole(to);
      const swap = this.hash(id);
      const colours = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
      const edge = (i) => x + Math.round((w * i) / colours.length);
      colours.forEach((colour, i) => {
        const late = ((this.mixHash(swap, i, 0) >>> 8) / 16777216) * 0.2; // each sets off at its own time
        const down = clamp((amount - late) / 0.2, 0, 1);
        const away = clamp((amount - 0.6 - late) / 0.2, 0, 1);
        const [top, bottom] = [h * away * away, h * down * down];
        if (bottom <= top) return;
        ctx.fillStyle = colour;
        ctx.fillRect(edge(i), y + top, edge(i + 1) - edge(i), bottom - top);
      });
    },

    /* the picture is squeezed from the sides to a bright upright line; the next one opens out of it */
    squash({ ctx, rect, picture, peak, whole }) {
      const { x, y, w, h } = rect;
      ctx.fillRect(x, y, w, h);
      const wide = Math.max(h * 0.008, w * (1 - peak) * (1 - peak));
      const left = x + (w - wide) / 2;
      whole(picture, left, y, wide, h);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = peak * peak;
      ctx.fillStyle = '#d8e8ff';
      ctx.fillRect(left, y, wide, h);
    },

    /* the gaps between the picture's lines grow till they meet, from the top down */
    lines({ ctx, rect, picture, peak, whole }) {
      const { x, y, w, h } = rect;
      whole(picture);
      const count = Math.max(1, Math.min(40, Math.floor(h / 4)));
      const at = (i) => Math.round((h * i) / count);
      for (let i = 0; i < count; i++) {
        const shut = clamp(peak * 1.7 - (0.6 * i) / count, 0, 1);
        const tall = Math.round((at(i + 1) - at(i)) * shut);
        if (tall > 0) ctx.fillRect(x, y + at(i), w, tall);
      }
    },

    /* two black halves with lit edges slam shut over the picture, and open on the next: up and down, or from the sides */
    shutter({ ctx, rect, picture, peak, id, whole }) {
      const { x, y, w, h } = rect;
      whole(picture);
      const sideways = this.hash(id) & 1;
      const long = sideways ? w : h;
      const shut = (long / 2) * peak * peak;
      const line = Math.min(shut, Math.max(1, h * 0.008));
      const box = (at, size) =>
        sideways ? ctx.fillRect(x + at, y, size, h) : ctx.fillRect(x, y + at, w, size);
      box(0, shut);
      box(long - shut, shut);
      ctx.fillStyle = '#d8e8ff';
      box(shut - line, line);
      box(long - shut, line);
    },

    /* the picture jumps from place to place in hard steps, black where it isn't, further and further out */
    skip({ ctx, rect, picture, amount, peak, random, id, whole }) {
      const { x, y, w, h } = rect;
      const step = Math.floor(amount * 14);
      const roll = (n) => (this.mixHash(this.hash(id), step, n) >>> 8) / 16777216;
      const far = step === 0 || step >= 13 ? 0 : 0.15 + 0.85 * peak;
      const upright = roll(0) < 0.4;
      const dx = (roll(1) - 0.5) * w * far * (upright ? 0.08 : 1.1);
      const dy = (roll(2) - 0.5) * h * far * (upright ? 1.1 : 0.04);
      ctx.fillRect(x, y, w, h);
      whole(picture, x + Math.round(dx), y + Math.round(dy));
      // the seam: a line of noise where the picture ends
      const thick = h * 0.05;
      if (far)
        Effects.noiseBand(
          ctx,
          x,
          clamp(y + dy + (dy > 0 ? -thick : h), y, y + h - thick),
          w,
          thick,
          peak,
          random
        );
    },

    /* blocks of the picture go missing till none is left, a few in hard colours as they go; the next comes back in blocks */
    dropout({ ctx, rect, picture, amount, peak, id, whole }) {
      const { x, y, w, h } = rect;
      whole(picture);
      const block = Math.max(1, Math.min(w, h) / 9);
      const [cols, rows] = [Math.max(1, Math.round(w / block)), Math.max(1, Math.round(h / block))];
      const order = seededRandom(this.hash(id) ^ (amount < 0.5 ? 0x2b1d : 0x7c93));
      const reach = peak * 1.15;
      const edge = (i, n, long) => Math.round((long * i) / n);
      const flashed = [];
      for (let r = 0; r < rows; r++) {
        const top = edge(r, rows, h);
        const tall = edge(r + 1, rows, h) - top;
        let start = -1; // blocks side by side are one rectangle
        for (let c = 0; c <= cols; c++) {
          const at = c < cols ? order() : 2;
          if (at < reach) {
            if (start < 0) start = c;
            if (at > reach - 0.12) flashed.push([c, top, tall, at]);
          } else if (start >= 0) {
            ctx.fillRect(x + edge(start, cols, w), y + top, edge(c, cols, w) - edge(start, cols, w), tall);
            start = -1;
          }
        }
      }
      for (const [c, top, tall, at] of flashed) {
        const pick = Math.floor(at * 997) % 7;
        if (pick > 3) continue; // (the rest go black at once)
        ctx.fillStyle = ['#ff00c8', '#00e5ff', '#39ff14', '#e8e8e8'][pick];
        ctx.fillRect(x + edge(c, cols, w), y + top, edge(c + 1, cols, w) - edge(c, cols, w), tall);
      }
    },

    /* closer in three hard steps, cut, and back out in three */
    punch({ rect, picture, amount, peak, id, whole }) {
      const { x, y, w, h } = rect;
      const swap = this.hash(id) ^ (amount < 0.5 ? 0 : 0x5bd1);
      const step = Math.min(3, Math.floor(peak * 4));
      const zoom = [1, 1.4, 2.2, 4][step];
      // towards a spot of its own for each side
      const across = 0.25 + ((this.mixHash(swap, 1, 0) >>> 8) / 16777216) * 0.5;
      const down = 0.25 + ((this.mixHash(swap, 2, 0) >>> 8) / 16777216) * 0.5;
      whole(picture, x - w * (zoom - 1) * across, y - h * (zoom - 1) * down, w * zoom, h * zoom);
    },

    /* the picture tears into a few bands that slip sideways and come round again, a new tear every few frames */
    tear({ ctx, rect, picture, amount, peak, id, img }) {
      const { x, y, w, h } = rect;
      const step = Math.floor(amount * 12);
      const random = seededRandom(this.hash(id) ^ Math.imul(step + 1, 0x9e3779b1));
      const line = Math.max(1, h * 0.005);
      const seams = [];
      for (let top = 0; top < h - 0.5;) {
        const tall = Math.min(h - top, Math.ceil(h * (0.08 + random() * 0.24)));
        const off = (((random() - 0.5) * 1.2 * peak + 1) % 1) * w; // (to the right, round the edge)
        img(picture, 0, top, w - off, tall, x + off, y + top, w - off, tall);
        img(picture, w - off, top, off, tall, x, y + top, off, tall);
        if (random() < peak * 0.6) seams.push([x + off, y + top, w * (0.1 + random() * 0.5), line]);
        top += tall;
      }
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = '#fff';
      for (const seam of seams) ctx.fillRect(...seam);
    },

    /* the picture sticks at one line and pours on from there in streaks, till it's all streaks; the next one draws
       itself out of them. Down, or to the right */
    hold({ ctx, rect, picture, peak, id, img }) {
      const { x, y, w, h } = rect;
      const sideways = this.hash(id) & 1;
      const long = sideways ? w : h;
      const thin = Math.min(long, 1 / this.scale); // one line of the picture's own pixels
      const at = Math.min(long - thin, Math.round(long * (1 - this.smooth(0, 0.92, peak))));
      if (sideways) {
        img(picture, 0, 0, at, h, x, y, at, h);
        img(picture, at, 0, thin, h, x + at, y, w - at, h);
      } else {
        img(picture, 0, 0, w, at, x, y, w, at);
        img(picture, 0, at, w, thin, x, y + at, w, h - at);
      }
      const line = Math.max(1, h * 0.006);
      ctx.globalAlpha = 0.7 * Math.min(1, peak * 4);
      ctx.fillStyle = '#fff';
      if (sideways) ctx.fillRect(x + at, y, line, h);
      else ctx.fillRect(x, y + at, w, line);
    },

    /* ── light: both pictures ── */

    /* a bright beam runs down the screen and writes the new picture over the old one */
    sweep({ ctx, rect, from, to, amount, whole }) {
      const { x, y, w, h } = rect;
      const beam = h * 0.16;
      const at = Math.round(amount * (h + beam)); // where the beam is; its glow trails above it
      if (at < h) whole(from);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, Math.min(h, at));
      ctx.clip();
      whole(to);
      ctx.restore();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#bcd4ff';
      ctx.globalAlpha = 0.07;
      for (let i = 1; i <= 10; i++) ctx.fillRect(x, y + at - (beam * i) / 10, w, (beam * i) / 10);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff';
      ctx.fillRect(x, y + at, w, Math.max(1, h * 0.008));
    },

    /* the new picture comes in on every other line going down, then on the rest coming back up */
    interlace({ ctx, rect, from, to, amount, img, whole }) {
      const { x, y, w, h } = rect;
      whole(from);
      const count = 2 * Math.max(1, Math.min(18, Math.floor(h / 8)));
      const at = (i) => Math.round((h * i) / count);
      const done = amount * count; // lines there so far
      for (let n = 0; n < done; n++) {
        const i = n < count / 2 ? n * 2 : 2 * count - 1 - n * 2;
        const [top, tall] = [at(i), at(i + 1) - at(i)];
        const last = n + 1 > done;
        const wide = last ? w * (done - n) : w; // the last one is still being drawn
        img(to, 0, top, wide, tall, x, y + top, wide, tall);
        if (!last && done - n > 2) continue;
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = '#fff';
        ctx.fillRect(x, y + top, wide, tall);
        ctx.globalAlpha = 1;
      }
    },
  },

  /* Pixel sort's settings for `project` (or the defaults), filled in from PIXEL_SORT, kept per settings object */
  sortSettings(project) {
    const own = project && project.swaps && project.swaps.pixelsort;
    if (!own) return (this.sortDefaults ||= PIXEL_SORT.defaults());
    this.sortCache ||= new WeakMap();
    let settings = this.sortCache.get(own);
    if (!settings) this.sortCache.set(own, (settings = Object.assign(PIXEL_SORT.defaults(), own)));
    return settings;
  },

  /* hue or saturation (0–255) of each pixel of RGBA data, to sort by */
  sortKeys(d, count, by) {
    const out = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      const r = d[i * 4];
      const g = d[i * 4 + 1];
      const b = d[i * 4 + 2];
      const max = Math.max(r, g, b);
      const span = max - Math.min(r, g, b);
      if (by === 'saturation') out[i] = max ? Math.round((span * 255) / max) : 0;
      else if (span) {
        const hue = max === r ? (g - b) / span : max === g ? 2 + (b - r) / span : 4 + (r - g) / span;
        out[i] = Math.round((((hue + 6) % 6) * 255) / 6);
      }
    }
    return out;
  },

  /* a well-mixed 32-bit number from three */
  mixHash(a, b, c) {
    let h =
      Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 1, 0xc2b2ae35) ^ Math.imul(c + 7, 0x27d4eb2f);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
  },

  /* ── helpers for the Glitch group ── */

  /* the order dots come in over an 8 × 8 square: 0–1 for the dot at (q, r) */
  bayer(q, r) {
    this.bayerOrder ||= Float32Array.from({ length: 64 }, (_, i) => {
      let value = 0;
      for (let bit = 0; bit < 3; bit++) {
        const [a, b] = [(i >> bit) & 1, (i >> (bit + 3)) & 1];
        value |= ((((a ^ b) << 1) | b) << (4 - 2 * bit)) >>> 0;
      }
      return (value + 0.5) / 64;
    });
    return this.bayerOrder[(q & 7) | ((r & 7) << 3)];
  },
  /* a dot's side: whole output pixels, about 90 along the shorter side */
  dot: (rect) => Math.max(1, Math.round(Math.min(rect.w, rect.h) / 90)),
  /* a pattern with `level` of its 64 dots there */
  ditherTile(level) {
    this.ditherTiles ||= [];
    if (!this.ditherTiles[level]) {
      const tile = new OffscreenCanvas(8, 8);
      const c = tile.getContext('2d');
      for (let i = 0; i < 64; i++)
        if (this.bayer(i & 7, i >> 3) < level / 64) c.fillRect(i & 7, i >> 3, 1, 1);
      this.ditherTiles[level] = c.createPattern(tile, 'repeat');
    }
    return this.ditherTiles[level];
  },

  /* A canvas kept for `name`, exactly w × h: { canvas, ctx }. `read`: its pixels are read back (getImageData),
     so it is kept on the processor (willReadFrequently); the others stay on the graphics card. */
  buffer(name, w, h, read = false) {
    this.buffers ||= {};
    let buffer = this.buffers[name];
    if (!buffer) {
      const canvas =
        typeof OffscreenCanvas === 'function'
          ? new OffscreenCanvas(w, h)
          : el('canvas', { width: w, height: h });
      buffer = this.buffers[name] = { canvas, ctx: canvas.getContext('2d', { willReadFrequently: read }) };
    }
    sizeCanvas(buffer.canvas, w, h);
    Compositor.use(buffer.canvas);
    const c = buffer.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.imageSmoothingEnabled = true;
    c.filter = 'none';
    return buffer;
  },

  /* `picture` (a scratch canvas, rect.w × scale wide) shrunk into buffer `name`, cols × rows; with `other` and
     `mix` > 0, `other` faded in over it (at 1 it's all there is) */
  small(name, picture, rect, cols, rows, other = null, mix = 0) {
    const buffer = this.buffer(name, cols, rows);
    const sw = rect.w * this.scale;
    const sh = rect.h * this.scale;
    if (!other || mix < 1) buffer.ctx.drawImage(picture, 0, 0, sw, sh, 0, 0, cols, rows);
    if (other && mix > 0) {
      buffer.ctx.globalAlpha = Math.min(1, mix);
      buffer.ctx.drawImage(other, 0, 0, sw, sh, 0, 0, cols, rows);
      buffer.ctx.globalAlpha = 1;
    }
    return buffer;
  },

  /* the processing grid: about `across` blocks along the rect's shorter side, from the output size alone; at the
     preview's Quality Low half as many, and never more than the preview has pixels there */
  grid(rect, across) {
    const short = Math.min(rect.w, rect.h);
    if (Compositor.quality === 'low') across = Math.min(across / 2, short * this.scale);
    const block = Math.max(1, short / across);
    return { cols: Math.max(1, Math.round(rect.w / block)), rows: Math.max(1, Math.round(rect.h / block)) };
  },

  /* 0 → 1 between a and b, eased */
  smooth(a, b, v) {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  },

  /* the picture shifted up by `k` of its height and wrapped round, with a black bar at the seam */
  rolled(ctx, img, picture, rect, k, bar) {
    const { x, y, w, h } = rect;
    const offset = (k * (h + bar)) % (h + bar);
    ctx.fillStyle = '#000';
    ctx.fillRect(x, y, w, h);
    img(picture, 0, 0, w, h, x, y - offset, w, h);
    img(picture, 0, 0, w, h, x, y - offset + h + bar, w, h);
  },

  /* TV snow over the rect */
  snow(ctx, rect, amount, random) {
    if (amount <= 0) return;
    const pattern = Effects.pattern(ctx, 'grain');
    const scale = Math.max(1, rect.h / 360);
    pattern.setTransform(
      new DOMMatrix()
        .translate(rect.x + random() * 256 * scale, rect.y + random() * 256 * scale)
        .scale(scale, scale * 0.6)
    );
    ctx.globalAlpha = Math.min(1, amount);
    ctx.fillStyle = pattern;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h); // more contrast: real snow is mostly black and white
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  },

  /* the old green on-screen channel number */
  osd(ctx, rect, text) {
    const size = Math.max(8, Math.round(rect.h * 0.09));
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.font = `bold ${size}px ui-monospace, Consolas, 'DejaVu Sans Mono', Menlo, monospace`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowOffsetX = ctx.shadowOffsetY = Math.max(1, size * 0.06);
    ctx.fillStyle = '#5dff6e';
    ctx.fillText(text, rect.x + rect.w - rect.h * 0.08, rect.y + rect.h * 0.07);
    ctx.restore();
  },

  hash(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return hash >>> 0;
  },
};
