/* effects.js: the Look (colour filters, grain, dust, scanlines, VHS) and the Frame (vignette, borders,
 * timecode, REC, date stamp, camera label) drawn over the cells.
 *
 * Defines: FILTERS, BORDERS, Effects
 *
 * Compositor.cells applies the colour filter while it paints each clip. Everything else is drawn by
 * Compositor.finish → Effects.cell / Effects.frame on top of the finished cell pictures, every frame, so the
 * preview never stacks one frame's grain on the last.
 *
 * Every random choice comes from seededRandom(project.look.seed, the cell and the frame number), never
 * Math.random(): a frame of grain or dust in the preview is the same frame in the render. Sizes are relative to
 * the cell (or the whole frame), so the look doesn't change with the output resolution.
 */
'use strict';

/* name → [label, canvas filter, tint multiplied over the result] */
const FILTERS = {
  none: ['None', 'none'],
  bw: ['Black & white', 'grayscale(1)'],
  hard: ['B&W hard', 'grayscale(1) contrast(1.9)'],
  sepia: ['Sepia', 'sepia(1) contrast(1.05)'],
  red: ['Red', 'grayscale(1) contrast(1.2)', '#ff2a1f'],
  green: ['Green', 'grayscale(1) contrast(1.2)', '#33ff55'],
  blue: ['Blue', 'grayscale(1) contrast(1.2)', '#2f6bff'],
  amber: ['Amber', 'grayscale(1) contrast(1.2)', '#ffb000'],
  cyan: ['Cyan', 'grayscale(1) contrast(1.2)', '#22e6ff'],
  magenta: ['Magenta', 'grayscale(1) contrast(1.2)', '#ff2fd2'],
  invert: ['Invert', 'invert(1)'],
};

const BORDERS = {
  none: 'None',
  line: 'Line',
  corners: 'Corners',
  crosshair: 'Corners + cross',
  thirds: 'Thirds grid',
};

const Effects = {
  /* ── which settings apply to a cell ── */
  filterFor(cell, project) {
    const name = cell.filter && cell.filter !== 'auto' ? cell.filter : project.look.filter;
    return FILTERS[name] ? name : 'none';
  },
  /* what a cell's colour filter colours → { clips, transitions, wall, all }; with `all` it goes over the finished
     cell (Compositor.colourOver) and over none of its parts on the way */
  colours(cell, project) {
    const own = cell.filterOn && cell.filterOn !== 'auto' ? cell.filterOn : project.look.filterOn;
    let on = this.parsedColours.get(own);
    if (!on) {
      const parts = String(own).split('+');
      const all = parts.includes('all');
      const has = (part) => !all && parts.includes(part);
      on = { clips: has('clips'), transitions: has('transitions'), wall: has('wall'), all };
      this.parsedColours.set(own, on);
    }
    return on;
  },
  parsedColours: new Map(),

  /* the CSS filter one part of a cell ('clips' | 'transitions' | 'wall'; null: none of it coloured) is painted with:
     the colour filter, if it colours that part, after the cell's brightness, contrast, saturation, hue */
  cssFilter(cell, project, part = 'clips') {
    const parts = [];
    const b = cell.brightness ?? 1;
    const c = cell.contrast ?? 1;
    const s = cell.saturation ?? 1;
    const h = cell.hue || 0;
    if (b !== 1) parts.push(`brightness(${b})`);
    if (c !== 1) parts.push(`contrast(${c})`);
    if (s !== 1) parts.push(`saturate(${s})`);
    if (h) parts.push(`hue-rotate(${h}deg)`);
    const filter = FILTERS[this.filterFor(cell, project)][1];
    if (filter !== 'none' && part && this.colours(cell, project)[part]) parts.push(filter);
    return parts.length ? parts.join(' ') : 'none';
  },
  /* the tint multiplied over that part, or undefined */
  tint(cell, project, part = 'clips') {
    return this.colours(cell, project)[part] ? FILTERS[this.filterFor(cell, project)][2] : undefined;
  },
  lookOn(cell, project) {
    const look = project.look;
    return cell.effects !== 'off' && (look.grain > 0 || look.dust > 0 || look.scanlines > 0 || look.vhs > 0);
  },
  frameItemsOn(project) {
    const f = project.frame;
    return f.vignette > 0 || f.border !== 'none' || f.timecode || f.rec || f.date || f.label;
  },
  /* Anything to draw over the cells at all? (If not, Compositor.finish only copies the picture.) */
  any(project) {
    return project.cells.some((cell) => this.lookOn(cell, project)) || this.frameItemsOn(project);
  },

  random(project, index, frameNo, salt = 0) {
    const seed =
      (project.look.seed ^ Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(frameNo + 1, 0x85ebca77) ^ salt) >>>
      0;
    return seededRandom(seed);
  },

  /* ── textures: made once, from a fixed seed ── */
  textures: null,
  /* The grain and scanline textures, made once from a fixed seed, so every render has the same grain. */
  texture() {
    if (this.textures) return this.textures;
    const random = seededRandom(1234567);
    const size = 256;
    const grain = new OffscreenCanvas(size, size);
    const g = grain.getContext('2d');
    const image = g.createImageData(size, size);
    for (let i = 0; i < image.data.length; i += 4) {
      // roughly gaussian grey around the middle: overlay with 50% grey changes nothing
      const v = 128 + ((random() + random() + random() - 1.5) / 1.5) * 127;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = v;
      image.data[i + 3] = 255;
    }
    g.putImageData(image, 0, 0);

    const lines = new OffscreenCanvas(1, 8);
    const l = lines.getContext('2d');
    l.fillStyle = '#000';
    l.fillRect(0, 5, 1, 3);
    this.textures = { grain, lines, patterns: new WeakMap() };
    return this.textures;
  },
  pattern(ctx, which) {
    const textures = this.texture();
    let byContext = textures.patterns.get(ctx);
    if (!byContext) textures.patterns.set(ctx, (byContext = {}));
    if (!byContext[which]) byContext[which] = ctx.createPattern(textures[which], 'repeat');
    return byContext[which];
  },

  /* ── per cell: VHS, scanlines, grain, dust (the Look) and the Frame when it's per cell ── */
  cell(ctx, source, sourceScale, rect, cell, index, project, time) {
    const frameNo = Math.floor(time * project.fps + 1e-6);
    const look = project.look;
    const doLook = this.lookOn(cell, project);
    const doFrame = project.frame.scope === 'cell' && cell.frame !== 'off' && this.frameItemsOn(project);
    if (!doLook && !doFrame) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    if (doLook) {
      if (look.vhs > 0)
        this.vhs(
          ctx,
          source,
          sourceScale,
          rect,
          look.vhs,
          this.random(project, index, frameNo, 1),
          time,
          index
        );
      if (look.scanlines > 0) this.scanlines(ctx, rect, look.scanlines);
      if (look.grain > 0) this.grain(ctx, rect, look.grain, this.random(project, index, frameNo, 2));
      if (look.dust > 0) this.dust(ctx, rect, look.dust, this.random(project, index, frameNo, 3));
    }
    if (doFrame)
      this.frameItems(ctx, rect, project, time, frameNo, `CAM ${String(index + 1).padStart(2, '0')}`);
    ctx.restore();
  },

  /* the Frame over the whole composition */
  frame(ctx, project, time) {
    if (project.frame.scope !== 'frame' || !this.frameItemsOn(project)) return;
    const frameNo = Math.floor(time * project.fps + 1e-6);
    ctx.save();
    this.frameItems(
      ctx,
      { x: 0, y: 0, w: project.width, h: project.height },
      project,
      time,
      frameNo,
      'CAM 01'
    );
    ctx.restore();
  },

  /* Film grain over the rect: the grain texture at a new random offset each frame, overlaid. */
  grain(ctx, rect, amount, random) {
    const pattern = this.pattern(ctx, 'grain');
    const scale = Math.max(1, rect.h / 540); // grain the same size relative to the cell
    pattern.setTransform(
      new DOMMatrix().translate(rect.x + random() * 256 * scale, rect.y + random() * 256 * scale).scale(scale)
    );
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = Math.min(1, amount * 0.9);
    ctx.fillStyle = pattern;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  },

  scanlines(ctx, rect, amount) {
    const pattern = this.pattern(ctx, 'lines');
    const period = Math.max(2, rect.h / 240); // ~240 lines per cell
    pattern.setTransform(new DOMMatrix().translate(rect.x, rect.y).scale(1, period / 8));
    ctx.globalAlpha = Math.min(1, amount * 0.65);
    ctx.fillStyle = pattern;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.globalAlpha = 1;
  },

  /* film dust: specks, the odd scratch and hair, and a little flicker */
  dust(ctx, rect, amount, random) {
    const unit = rect.h / 540;
    ctx.globalAlpha = 1;
    if (random() < amount) {
      ctx.fillStyle = `rgba(0,0,0,${(random() * 0.12 * amount).toFixed(3)})`;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
    const specks = Math.round(amount * (2 + random() * 14));
    for (let i = 0; i < specks; i++) {
      const light = random() < 0.35;
      ctx.fillStyle = light ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.8)';
      const r = (0.6 + random() * random() * 3.5) * unit;
      ctx.beginPath();
      ctx.ellipse(
        rect.x + random() * rect.w,
        rect.y + random() * rect.h,
        r,
        r * (0.5 + random()),
        random() * Math.PI,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    if (random() < amount * 0.35) {
      // a vertical scratch
      const x = rect.x + random() * rect.w;
      ctx.strokeStyle = random() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.45)';
      ctx.lineWidth = Math.max(0.5, unit * (0.5 + random()));
      ctx.beginPath();
      ctx.moveTo(x, rect.y);
      ctx.lineTo(x + (random() - 0.5) * 6 * unit, rect.y + rect.h);
      ctx.stroke();
    }
    if (random() < amount * 0.2) {
      // a hair
      const x = rect.x + random() * rect.w;
      const y = rect.y + random() * rect.h;
      const s = (20 + random() * 50) * unit;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = Math.max(0.6, unit * 0.9);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + s * random(), y - s, x - s, y + s * random(), x + s * (random() - 0.5), y + s);
      ctx.stroke();
    }
  },

  /* VHS: a colour ghost, tearing slices, a rolling tracking band and head-switching noise at the bottom. What it
     draws in a cell this frame, worked out here for both ways of drawing it (vhs below, Combined): `ghost`, the
     picture again a little to the right; `strips`, parts of the picture (full width, `h` tall at `y`) pushed `dx`
     sideways, drawn in order, some with a band of noise over them. */
  vhsPlan(rect, amount, random, time, index) {
    const { x, y, w, h } = rect;
    const strips = [];
    const slices = Math.floor(random() * (1 + amount * 4));
    for (let i = 0; i < slices; i++) {
      if (random() > amount) continue;
      const sh = Math.max(2, h * (0.01 + random() * 0.07));
      const sy = y + random() * (h - sh);
      strips.push({ y: sy, h: sh, dx: (random() - 0.5) * w * 0.08 * amount });
    }

    // tracking band rolling down the picture
    const speed = 0.11 + (index % 5) * 0.013;
    const band = h * (0.05 + 0.04 * amount);
    const by = y + (((time * speed + index * 0.37) % 1.4) - 0.2) * h;
    const drift = (random() - 0.5) * w * 0.03 * amount;
    strips.push({ y: by, h: band, dx: drift, noise: this.noisePlan(x, by, w, band, amount, random) });

    // head-switching noise along the bottom edge
    const hs = Math.max(2, h * 0.025);
    const shift = w * (0.01 + random() * 0.03) * amount;
    const at = y + h - hs;
    strips.push({ y: at, h: hs, dx: shift, noise: this.noisePlan(x, at, w, hs, amount * 0.8, random) });
    return { ghost: { dx: Math.max(1, w * 0.006 * amount), alpha: 0.35 * amount }, strips };
  },

  vhs(ctx, source, ss, rect, amount, random, time, index) {
    const from = (x, y, w, h, dx, dy) => ctx.drawImage(source, x * ss, y * ss, w * ss, h * ss, dx, dy, w, h);
    const { x, y, w, h } = rect;
    const { ghost, strips } = this.vhsPlan(rect, amount, random, time, index);
    ctx.globalCompositeOperation = 'lighten';
    ctx.globalAlpha = ghost.alpha;
    from(x, y, w, h, x + ghost.dx, y);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    for (const strip of strips) {
      from(x, strip.y, w, strip.h, x + strip.dx, strip.y);
      if (strip.noise) this.drawNoise(ctx, strip.noise);
    }
  },

  /* A band of VHS noise with a few white streaks (the VHS look, and the VHS and roll transitions). */
  noiseBand(ctx, x, y, w, h, amount, random) {
    this.drawNoise(ctx, this.noisePlan(x, y, w, h, amount, random));
  },
  /* → { x, y, w, h, amount, ox, oy (where the grain texture starts), streaks: [[x, y, w, h]] } */
  noisePlan(x, y, w, h, amount, random) {
    const ox = x + random() * 256;
    const oy = y + random() * 256;
    const count = 2 + Math.floor(random() * 4);
    const streaks = [];
    for (let i = 0; i < count; i++) {
      const sx = x + random() * w;
      const sy = y + random() * h;
      streaks.push([sx, sy, w * (0.02 + random() * 0.2), Math.max(1, h * 0.04)]);
    }
    return { x, y, w, h, amount, ox, oy, streaks };
  },
  drawNoise(ctx, { x, y, w, h, amount, ox, oy, streaks }) {
    const pattern = this.pattern(ctx, 'grain');
    pattern.setTransform(new DOMMatrix().translate(ox, oy).scale(1, 0.25));
    ctx.globalAlpha = 0.45 * amount;
    ctx.fillStyle = pattern;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 0.6 * amount;
    ctx.fillStyle = '#fff';
    for (const streak of streaks) ctx.fillRect(...streak);
    ctx.globalAlpha = 1;
  },

  /* ── the Frame: vignette, border, labels ── */
  frameItems(ctx, rect, project, time, frameNo, label) {
    const frame = project.frame;
    if (frame.vignette > 0) this.vignette(ctx, rect, frame.vignette);
    this.border(ctx, rect, frame);
    if (frame.timecode || frame.rec || frame.date || frame.label)
      this.labels(ctx, rect, project, time, frameNo, label);
  },

  /* How far the border and the text sit from the edges of `rect`: 5% of its height, plus the Edge setting as a
     share of the width across and of the height down. That's how a CRT's overscan cuts the picture (the same
     share of each side), so an Edge of 5% keeps them in sight on a set that hides 5% of each edge. Never past
     the edge: at −5% they sit right on it. */
  frameMargins(rect, frame) {
    const base = rect.h * 0.05;
    const edge = frame.edge || 0;
    return {
      x: Math.round(Math.max(0, base + edge * rect.w)),
      y: Math.round(Math.max(0, base + edge * rect.h)),
    };
  },

  /* a soft black vignette; `amount` 0–1 (it isn't moved by Edge: it shades the whole picture) */
  vignette(ctx, rect, amount) {
    const { x, y, w, h } = rect;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(w / 2, h / 2);
    const gradient = ctx.createRadialGradient(0, 0, 0.35, 0, 0, 1.45);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(0.45, `rgba(0,0,0,${(0.35 * amount).toFixed(3)})`);
    gradient.addColorStop(1, `rgba(0,0,0,${Math.min(1, amount * 1.1).toFixed(3)})`);
    ctx.fillStyle = gradient;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  },

  /* the border (see BORDERS), inset from the edges (frameMargins), in the frame's colour; the thirds grid and
     the cross stay where they are */
  border(ctx, rect, frame) {
    const { x, y, w, h } = rect;
    const unit = h / 540; // a pixel of a 540-line picture: sizes follow the cell, not the output resolution
    const margin = this.frameMargins(rect, frame);
    ctx.strokeStyle = frame.colour;
    ctx.fillStyle = frame.colour;
    ctx.lineWidth = Math.max(1, Math.round(2 * unit));
    ctx.lineCap = 'square';
    const left = x + margin.x;
    const top = y + margin.y;
    const right = x + w - margin.x;
    const bottom = y + h - margin.y;
    const line = (points) => {
      ctx.beginPath();
      ctx.moveTo(points[0], points[1]);
      for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
      ctx.stroke();
    };
    if (frame.border === 'line') {
      ctx.strokeRect(left, top, right - left, bottom - top);
    } else if (frame.border === 'corners' || frame.border === 'crosshair') {
      const arm = Math.round(Math.min(w, h) * 0.08);
      line([left, top + arm, left, top, left + arm, top]);
      line([right - arm, top, right, top, right, top + arm]);
      line([left, bottom - arm, left, bottom, left + arm, bottom]);
      line([right - arm, bottom, right, bottom, right, bottom - arm]);
      if (frame.border === 'crosshair') {
        const cx = x + w / 2;
        const cy = y + h / 2;
        const c = arm * 0.45;
        line([cx - c, cy, cx + c, cy]);
        line([cx, cy - c, cx, cy + c]);
      }
    } else if (frame.border === 'thirds') {
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = Math.max(1, Math.round(unit));
      for (let i = 1; i < 3; i++) {
        line([x + (w * i) / 3, y, x + (w * i) / 3, y + h]);
        line([x, y + (h * i) / 3, x + w, y + (h * i) / 3]);
      }
      ctx.globalAlpha = 1;
    }
  },

  /* the camera label and ● REC at the top, the timecode and the date stamp at the bottom */
  labels(ctx, rect, project, time, frameNo, label) {
    const frame = project.frame;
    const { x, y, w, h } = rect;
    const unit = h / 540;
    const margin = this.frameMargins(rect, frame);
    const size = Math.max(8, Math.round(h * 0.045));
    ctx.fillStyle = frame.colour;
    ctx.font = `bold ${size}px ui-monospace, Consolas, 'DejaVu Sans Mono', Menlo, monospace`;
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowOffsetX = Math.max(1, unit * 1.5);
    ctx.shadowOffsetY = Math.max(1, unit * 1.5);
    const insetX = margin.x + size * 0.55;
    const insetY = margin.y + size * 0.55;
    const textTop = y + insetY + size * 0.8;
    const textBottom = y + h - insetY;

    if (frame.label) {
      ctx.textAlign = 'left';
      ctx.fillText(label, x + insetX, textTop);
    }
    if (frame.rec) {
      // the dot blinks once a second; the word stays
      ctx.textAlign = 'right';
      const word = 'REC';
      ctx.fillText(word, x + w - insetX, textTop);
      if (Math.floor(time * 2) % 2 === 0) {
        const wordW = ctx.measureText(word).width;
        ctx.fillStyle = '#ff2a1a';
        ctx.beginPath();
        ctx.arc(x + w - insetX - wordW - size * 0.55, textTop - size * 0.35, size * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = frame.colour;
      }
    }
    if (frame.timecode) {
      ctx.textAlign = 'left';
      ctx.fillText(this.timecode(frameNo, project.fps), x + insetX, textBottom);
    }
    if (frame.date) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffb43b';
      ctx.fillText(frame.dateText || '', x + w - insetX, textBottom);
      ctx.fillStyle = frame.colour;
    }
    ctx.shadowColor = 'transparent';
    ctx.textAlign = 'left';
  },

  /* frame number → "00:01:23:12" */
  timecode(frameNo, fps) {
    const pad = (n) => String(n).padStart(2, '0');
    const frames = frameNo % fps;
    const seconds = Math.floor(frameNo / fps);
    return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}:${pad(frames)}`;
  },
};
