/* transitions.js: TV-style transitions between two clips in a cell, drawn instead of a blend mode.
 *
 * Defines: TRANSITIONS, Transitions
 *
 * A swap's blend can be a canvas blend mode (BLEND_MODES in schedule.js), one of these, or 'clip': a clip from
 * the transition folder played over a cut (Schedule.addSegment). Compositor.cells paints what's under the
 * incoming clip into one scratch canvas and the incoming clip into another, then hands both to
 * Transitions.draw with the transition's progress (0 → 1). Everything random comes from the `random` it's given,
 * seeded from the look seed, the cell and the frame number, so the render matches the preview.
 */
'use strict';

/* name → [label] */
const TRANSITIONS = {
  static: ['Static burst'],
  channel: ['Channel change'],
  power: ['CRT off / on'],
  vhs: ['VHS glitch'],
  roll: ['Vertical roll'],
};

const Transitions = {
  /* 'clip' is a hard cut at the midpoint; the transition clip itself is drawn as its own layer on top */
  isTransition(blend) {
    return !!TRANSITIONS[blend] || blend === 'clip';
  },

  /* from, to: canvases holding the two pictures at `scale` pixels per output pixel, the size of `rect`.
     amount: 0 (all `from`) → 1 (all `to`). id: names this transition (the incoming layer's key). */
  draw(ctx, name, from, to, scale, rect, amount, random, id) {
    const { x, y, w, h } = rect;
    // draw part of a picture: local output coordinates in, output coordinates out
    const img = (picture, sx, sy, sw, sh, dx, dy, dw, dh) => {
      if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;
      ctx.drawImage(picture, sx * scale, sy * scale, sw * scale, sh * scale, dx, dy, dw, dh);
    };
    // draw a whole picture, by default over the whole rect
    const whole = (picture, dx = x, dy = y, dw = w, dh = h) => img(picture, 0, 0, w, h, dx, dy, dw, dh);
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
      paint.call(this, { ctx, rect, from, to, picture, amount, peak, random, id, img, whole });
    } else whole(picture); // 'clip': a cut (the transition clip is its own layer on top)
    ctx.restore();
  },

  /* One function per transition. Each gets { ctx, rect, from, to, picture, amount, peak, random, id, img,
     whole } (see draw) and draws inside `rect`, on black. */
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
