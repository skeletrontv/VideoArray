/* generate.js: test cards made in the app: a film-leader countdown, colour bars, a solid colour, TV snow, a text
 * card, an alignment grid and a Wall outline (border effects round the shape of the wall's screens), each a short
 * seamless loop written as an MP4 and added to the library's "Generated" folder, so it plays and renders like any
 * clip (placeholders while the real footage isn't there).
 *
 * Defines: CARDS, OUTLINE_STYLES, OutlineCard, GeneratedStore, Generator
 *
 * Generator.make(recipe) draws the card frame by frame into an OffscreenCanvas and encodes it with Mediabunny
 * (H.264, in memory). The files are kept in IndexedDB (GeneratedStore, keyed by their path) and added back to
 * the library at start-up (Generator.restore: loop files from the loop finder, kept here too, with them); taking one out of the library forgets it there too. A card's
 * drawing is a function of its frame number alone, so its last frame leads into its first. A Wall outline card is
 * made in the shape of the screens it's for (Wall.outline when it's made, kept in its recipe), so as the first cell
 * of a video matrix group over those screens it fills the group exactly and its line runs round the real glass.
 */
'use strict';

/* name → [label, draw(ctx, w, h, frame, frames, fps, recipe)] */
const CARDS = {
  countdown: [
    'Countdown leader (4 3 2 1)',
    (ctx, w, h, frame, frames, fps) => {
      const second = Math.floor(frame / fps);
      const into = (frame % fps) / fps; // 0 → 1 through the second
      const number = 4 - (second % 4);
      const cx = w / 2;
      const cy = h / 2;
      const r = h * 0.42;
      ctx.fillStyle = '#7c7c7c';
      ctx.fillRect(0, 0, w, h);
      // the sweep: a darker wedge growing clockwise from 12 o'clock through the second
      ctx.fillStyle = '#4a4a4a';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, Math.hypot(w, h), -Math.PI / 2, -Math.PI / 2 + into * Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      // cross hairs and the two rings
      ctx.strokeStyle = '#e8e8e8';
      ctx.lineWidth = h * 0.006;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.stroke();
      ctx.lineWidth = h * 0.012;
      for (const ring of [r, r * 0.82]) {
        ctx.beginPath();
        ctx.arc(cx, cy, ring, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#f4f4f4';
      ctx.font = `bold ${Math.round(h * 0.55)}px Helvetica, Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(number), cx, cy + h * 0.03);
      // a flash on the frame each number starts, like a leader's sync frames
      if (frame % fps === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(0, 0, w, h);
      }
    },
  ],
  bars: [
    'Colour bars',
    (ctx, w, h, frame, frames, fps) => {
      const top = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
      const mid = ['#0000c0', '#131313', '#c000c0', '#131313', '#00c0c0', '#131313', '#c0c0c0'];
      const bw = w / 7;
      top.forEach((colour, i) => {
        ctx.fillStyle = colour;
        ctx.fillRect(Math.floor(i * bw), 0, Math.ceil(bw), h * 0.67);
      });
      mid.forEach((colour, i) => {
        ctx.fillStyle = colour;
        ctx.fillRect(Math.floor(i * bw), h * 0.67, Math.ceil(bw), h * 0.08);
      });
      ctx.fillStyle = '#101010';
      ctx.fillRect(0, h * 0.75, w, h * 0.25);
      for (const [x, colour] of [
        [0, '#00214c'],
        [1, '#ffffff'],
        [2, '#32006a'],
      ]) {
        ctx.fillStyle = colour;
        ctx.fillRect(x * bw * 1.25, h * 0.75, bw * 1.25, h * 0.25);
      }
      // a white line sweeping across, and the time, so it's plainly moving
      const x = (frame / frames) * w;
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(x, 0, Math.max(2, w * 0.004), h * 0.67);
      ctx.fillStyle = '#eaeaea';
      ctx.font = `${Math.round(h * 0.07)}px ui-monospace, Consolas, monospace`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const s = frame / fps;
      ctx.fillText(`00:00:0${Math.floor(s)}:${String(frame % fps).padStart(2, '0')}`, w * 0.97, h * 0.875);
    },
  ],
  colour: [
    'Solid colour',
    (ctx, w, h, frame, frames, fps, recipe) => {
      ctx.fillStyle = recipe.colour || '#3dff74';
      ctx.fillRect(0, 0, w, h);
    },
  ],
  noise: [
    'TV snow',
    (ctx, w, h, frame) => {
      // small noise, scaled up: grainy like a tuner with no signal
      const sw = Math.ceil(w / 3);
      const sh = Math.ceil(h / 3);
      const image = new ImageData(sw, sh);
      const random = seededRandom(frame * 7919 + 13);
      for (let i = 0; i < image.data.length; i += 4) {
        const v = random() * 255;
        image.data[i] = image.data[i + 1] = image.data[i + 2] = v;
        image.data[i + 3] = 255;
      }
      const small = new OffscreenCanvas(sw, sh);
      small.getContext('2d').putImageData(image, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, w, h);
    },
  ],
  text: [
    'Text card',
    (ctx, w, h, frame, frames, fps, recipe) => {
      ctx.fillStyle = '#060706';
      ctx.fillRect(0, 0, w, h);
      const colour = recipe.colour || '#3dff74';
      // scan lines rolling down, one lap per loop
      ctx.fillStyle = colour;
      ctx.globalAlpha = 0.08;
      const roll = (frame / frames) * 8;
      for (let y = -8 + roll; y < h; y += 8) ctx.fillRect(0, y, w, 3);
      ctx.globalAlpha = 0.75 + 0.25 * Math.cos((frame / frames) * Math.PI * 2);
      ctx.font = `bold ${Math.round(h * 0.16)}px ui-monospace, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(recipe.text || 'PLACEHOLDER', w / 2, h / 2, w * 0.9);
      ctx.globalAlpha = 1;
    },
  ],
  grid: [
    'Alignment grid',
    (ctx, w, h, frame, frames) => {
      ctx.fillStyle = '#111';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#d8d8d8';
      ctx.lineWidth = Math.max(1, h * 0.003);
      const step = h / 8;
      ctx.beginPath();
      for (let x = (w / 2) % step; x < w; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = 0; y <= h; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();
      ctx.lineWidth = Math.max(2, h * 0.008);
      ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, h * 0.4, 0, Math.PI * 2);
      ctx.stroke();
      // a dot going round the circle, one lap per loop
      const a = (frame / frames) * Math.PI * 2 - Math.PI / 2;
      ctx.fillStyle = '#ff4b3e';
      ctx.beginPath();
      ctx.arc(w / 2 + Math.cos(a) * h * 0.4, h / 2 + Math.sin(a) * h * 0.4, h * 0.03, 0, Math.PI * 2);
      ctx.fill();
    },
  ],
  outline: [
    'Wall outline (border effects)',
    (ctx, w, h, frame, frames, fps, recipe) => OutlineCard.draw(ctx, w, h, frame / frames, recipe),
  ],
};

/* name → [label, what it does]; a Wall outline card's border effect. Each is a loop: t runs 0 → 1 over the card. */
const OUTLINE_STYLES = {
  chase: [
    'Chase',
    'lights running round the outline (Chasers: how many on each line; Stagger: how far each one is moved from even spacing, at random, so every line and every copy is different)',
  ],
  pulse: ['Pulse', 'the whole outline breathing, twice a loop'],
  trace: ['Trace', 'the outline drawing itself round, then wiping away'],
  dash: ['Dashes', 'marching dashes, like a marquee'],
  scan: ['Scan', 'a band of light sweeping down the shape'],
  flicker: ['Neon flicker', 'a neon tube that flickers now and then'],
};

/* Drawing a Wall outline card: the outline of the wall's screens (recipe.outline from Wall.outline, in the
   card's own 0–1 units) drawn just inside the glass, glowing, in recipe.colour, with recipe.style's motion. */
const OutlineCard = {
  scratch: null,
  alpha: 1, // the depth's fade, multiplied into everything drawn (Infinity)
  z: 0, // the depth being drawn (Infinity), for Chase's stagger
  recipe: {}, // the recipe being drawn, for the styles' own settings

  /* a repeatable random number in [0, 1) from the recipe's seed and whole numbers */
  hash(seed, ...ints) {
    let h = (seed | 0) ^ 0x9e3779b9;
    for (const n of ints) {
      h = Math.imul(h ^ (n | 0), 0x85ebca6b);
      h ^= h >>> 13;
      h = Math.imul(h, 0xc2b2ae35);
      h ^= h >>> 16;
    }
    return (h >>> 0) / 4294967296;
  },

  /* Chase's stagger for chaser j on path p at depth z: random at each whole depth, eased in between, so copies
     flowing back move smoothly from one draw to the next and the loop stays seamless */
  stagger(p, j) {
    const seed = this.recipe.seed || 0;
    const z = Math.max(0, this.z);
    const k = Math.floor(z);
    const f = z - k;
    const e = f * f * (3 - 2 * f);
    return this.hash(seed, k, p, j) * (1 - e) + this.hash(seed, k + 1, p, j) * e - 0.5;
  },

  /* The loops in canvas pixels, set in from the glass edges so the line sits on the screens → [{ points, lengths
     (running length at each corner), length }] */
  paths(outline, w, h, inset) {
    return outline.loops.map((loop) => {
      const raw = loop.map(([u, v]) => [u * w, v * h]);
      const n = raw.length;
      const normal = (i) => {
        const [ax, ay] = raw[i];
        const [bx, by] = raw[(i + 1) % n];
        const d = Math.hypot(bx - ax, by - ay) || 1;
        return [-(by - ay) / d, (bx - ax) / d]; // to the right of a clockwise run: inwards
      };
      // the sides meet square, so a corner moves in along both its sides' normals
      const points = raw.map(([x, y], i) => {
        const [px, py] = normal((i + n - 1) % n);
        const [qx, qy] = normal(i);
        return [x + (px + qx) * inset, y + (py + qy) * inset];
      });
      const lengths = [0];
      for (let i = 0; i < n; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % n];
        lengths.push(lengths[i] + Math.hypot(bx - ax, by - ay));
      }
      return { points, lengths, length: lengths[n] };
    });
  },

  /* the point at distance s along a path (wrapping) */
  pointAt(path, s) {
    const { points, lengths, length } = path;
    s = ((s % length) + length) % length;
    let i = 0;
    while (i < points.length - 1 && lengths[i + 1] < s) i++;
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % points.length];
    const f = (s - lengths[i]) / (lengths[i + 1] - lengths[i] || 1);
    return [ax + (bx - ax) * f, ay + (by - ay) * f];
  },

  /* trace the part of a path from s0 to s1 (s1 ≥ s0, wrapping) into the context's current path */
  slice(ctx, path, s0, s1) {
    const { points, lengths, length } = path;
    ctx.moveTo(...this.pointAt(path, s0));
    for (let lap = Math.floor(s0 / length) * length; lap < s1; lap += length)
      for (let i = 0; i < points.length; i++) {
        const s = lap + lengths[i];
        if (s > s0 && s < s1) ctx.lineTo(...points[i]);
      }
    ctx.lineTo(...this.pointAt(path, s1));
  },

  /* Stroke the current path as a glowing line: soft wide passes, the colour, and a pale hot core. */
  glow(ctx, colour, width, alpha) {
    alpha *= this.alpha;
    if (alpha <= 0.002) return;
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'butt';
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = colour;
    for (const [grow, a] of [
      [3.2, 0.07],
      [2.2, 0.12],
      [1.5, 0.2],
      [1, 0.85],
    ]) {
      ctx.globalAlpha = alpha * a;
      ctx.lineWidth = width * grow;
      ctx.stroke();
    }
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = alpha * 0.55;
    ctx.lineWidth = width * 0.35;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  },

  /* a bright white dot: the head of a moving light */
  dot(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.95 * this.alpha;
    ctx.fill();
    ctx.globalAlpha = 1;
  },

  /* every loop, closed, as the context's current path */
  whole(ctx, paths) {
    ctx.beginPath();
    for (const { points } of paths) {
      ctx.moveTo(...points[0]);
      for (const point of points.slice(1)) ctx.lineTo(...point);
      ctx.closePath();
    }
  },

  /* Infinity: recipe.copies more outlines behind the first, each the next step into the distance and recipe.fade %
     dimmer than the one in front. recipe.steps 'inset' (what the panel makes): each copy is set in from the one in
     front by the same distance all round (recipe.gap % of a screen's height from the sides, recipe.gapY % from the
     top and bottom), so the lines keep an even spacing, and the copy at depth z is moved by z / copies of
     recipe.offsetX / offsetY (% of the card); copies stop where the shape runs out (they fade out before it).
     Unset (older recipes) or 'shrink': each copy is recipe.gap % / gapY % smaller, towards its loop's centre moved
     by the offset. recipe.flow: they stream away from the border over the loop, fading in from it and out at the
     back, so the loop is seamless. */
  draw(ctx, w, h, t, recipe) {
    const outline = recipe.outline;
    const colour = recipe.colour || '#3dff74';
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    this.recipe = recipe;
    this.z = 0;
    if (!outline || !outline.loops.length) return;
    const screen = outline.screenHeight * h; // a screen's height in pixels
    const width = Math.max(1, screen * 0.045 * (recipe.width || 1)); // recipe.width: a scale, 1 usual
    // recipe.scaleX / scaleY (%): the outline stretched or squashed from its centre (the hub screen)
    const paths = this.toward(this.paths(outline, w, h, width * 0.5 + screen * 0.02), outline, w, h, [
      (recipe.scaleX ?? 100) / 100,
      (recipe.scaleY ?? 100) / 100,
    ]);
    const style = recipe.style in OUTLINE_STYLES || recipe.style === 'steady' ? recipe.style : 'chase';
    // (recipe.colours: one for each depth in turn, for the Wall edge: edge.js)
    const tone = (z) => (recipe.colours ? recipe.colours[Math.floor(z) % recipe.colours.length] : colour);
    const copies = clamp(Math.round(recipe.copies || 0), 0, 50);
    const gapX = clamp(recipe.gap ?? 15, 1, 200) / 100;
    const gapY = clamp(recipe.gapY ?? recipe.gap ?? 15, 1, 200) / 100;
    const offset = [(recipe.offsetX || 0) / 100, (recipe.offsetY || 0) / 100];
    const keep = 1 - clamp(recipe.fade ?? 30, 0, 100) / 100;
    // depths to draw, furthest first: [z, alpha]
    const depths = [];
    for (let k = copies; k >= 1; k--) {
      if (!recipe.flow) depths.push([k, Math.pow(keep, k)]);
      else {
        const z = k - 1 + t;
        depths.push([z, Math.pow(keep, z) * clamp(z, 0, 1) * clamp(copies - z, 0, 1)]);
      }
    }
    depths.push([0, 1]);
    if (recipe.runs)
      return this.runs(ctx, paths, depths, [gapX * screen, gapY * screen], tone, width, screen);
    if (recipe.steps === 'inset') {
      const step = [gapX * screen, gapY * screen];
      const at = (z) => this.inset(paths, step[0] * z, step[1] * z);
      // the depth where the shape runs out (an arm used up); copies fade out over the last step before it
      let end = copies + 1;
      if (copies && !at(copies + 1)) {
        let [lo, hi] = [0, copies + 1];
        for (let i = 0; i < 20; i++) {
          const mid = (lo + hi) / 2;
          if (at(mid)) lo = mid;
          else hi = mid;
        }
        end = lo;
      }
      for (const [z, alpha] of depths) {
        const a = alpha * clamp(end - z, 0, 1);
        const inner = a >= 0.004 && at(z);
        if (!inner) continue;
        const f = copies ? z / copies : 0;
        this.alpha = a;
        this.z = z;
        this.style(
          ctx,
          w,
          h,
          t,
          style,
          tone(z),
          this.shift(inner, offset[0] * w * f, offset[1] * h * f),
          width,
          screen
        );
      }
      this.alpha = 1;
      return;
    }
    for (const [z, alpha] of depths) {
      if (alpha < 0.004) continue;
      const scale = [1 / (1 + z * gapX), 1 / (1 + z * gapY)];
      const mean = Math.sqrt(scale[0] * scale[1]);
      this.alpha = alpha;
      this.z = z;
      this.style(
        ctx,
        w,
        h,
        t,
        style,
        tone(z),
        this.toward(paths, outline, w, h, scale, offset),
        width * mean,
        screen * mean
      );
    }
    this.alpha = 1;
  },

  /* The Outline's chases (edge.js): lights that run along the lines. recipe.runs(z, path) → { from (0–1 round the loop), way
     (1 | -1), light, tail (a share of the loop) } for each light on the line at depth z; recipe.base: how lit the lines
     themselves are. Drawn in few strokes: they're made for every frame of a show. */
  runs(ctx, paths, depths, step, tone, width, screen) {
    const PIECES = 8;
    const { runs, base = 0.4 } = this.recipe;
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'butt';
    ctx.globalCompositeOperation = 'lighter';
    const stroke = (colour, wide, alpha) => {
      if (alpha <= 0.004) return;
      ctx.strokeStyle = colour;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.lineWidth = wide;
      ctx.stroke();
    };
    for (const [z, alpha] of depths) {
      // (the last step before the shape runs out fades out)
      const inner = alpha >= 0.004 && this.inset(paths, step[0] * z, step[1] * z);
      if (!inner) continue;
      const colour = tone(z);
      this.whole(ctx, inner);
      stroke(colour, width * 2.4, alpha * base * 0.3);
      stroke(colour, width * 0.8, alpha * base);
      for (const path of inner)
        for (const { from, way, light, tail } of runs(z, path)) {
          const head = from * path.length;
          const long = Math.min(tail * path.length, screen * 4);
          for (let i = 0; i < PIECES; i++) {
            const near = (i + 1) / PIECES; // (1 at the head)
            const [a, b] = [head - way * long * (1 - i / PIECES), head - way * long * (1 - near)];
            ctx.beginPath();
            this.slice(ctx, path, Math.min(a, b), Math.max(a, b) + 0.5);
            const lit = alpha * light * near * near;
            stroke(colour, width * 2.6, lit * 0.22);
            stroke(colour, width * (0.7 + 0.5 * near), lit);
            if (near > 0.6) stroke('#ffffff', width * 0.45 * near, lit * 0.8);
          }
        }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  },

  /* paths set in by dx from their upright sides and dy from their level ones (each side moved inwards along its
     normal, corners where the moved sides meet), so the gap to the line in front is even all round; null once a
     side would turn over (the shape used up) */
  inset(paths, dx, dy) {
    if (!dx && !dy) return paths;
    const out = [];
    for (const path of paths) {
      const p = path.points;
      const n = p.length;
      const lines = p.map(([ax, ay], i) => {
        const [bx, by] = p[(i + 1) % n];
        const d = Math.hypot(bx - ax, by - ay) || 1;
        const [ex, ey] = [(bx - ax) / d, (by - ay) / d];
        const [nx, ny] = [-ey, ex]; // inwards on a clockwise loop
        return { x: ax + nx * dx, y: ay + ny * dy, ex, ey, nx, ny };
      });
      const points = lines.map((b, i) => {
        const a = lines[(i + n - 1) % n];
        const cross = a.ex * b.ey - a.ey * b.ex;
        if (Math.abs(cross) < 1e-9) return [b.x, b.y];
        const s = ((b.x - a.x) * b.ey - (b.y - a.y) * b.ex) / cross;
        return [a.x + a.ex * s, a.y + a.ey * s];
      });
      const lengths = [0];
      for (let i = 0; i < n; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % n];
        // a side shorter than a pixel, or running backwards: the shape is used up
        if ((bx - ax) * lines[i].ex + (by - ay) * lines[i].ey < 1) return null;
        lengths.push(lengths[i] + Math.hypot(bx - ax, by - ay));
      }
      out.push({ points, lengths, length: lengths[n] });
    }
    return out;
  },

  /* paths moved by dx, dy pixels */
  shift(paths, dx, dy) {
    if (!dx && !dy) return paths;
    return paths.map((path) => ({ ...path, points: path.points.map(([x, y]) => [x + dx, y + dy]) }));
  },

  /* paths shrunk by `scale` ([x, y]) towards their loop's centre (outline.centres; the loop's own middle before
     them), moved by `offset` ([x, y], shares of the card) */
  toward(paths, outline, w, h, scale, offset = [0, 0]) {
    if (scale[0] === 1 && scale[1] === 1) return paths;
    return paths.map((path, i) => {
      let [cx, cy] = (outline.centres && outline.centres[i]) || [];
      if (cx === undefined) {
        const xs = path.points.map((p) => p[0]);
        const ys = path.points.map((p) => p[1]);
        [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2 / w, (Math.min(...ys) + Math.max(...ys)) / 2 / h];
      }
      const [px, py] = [(cx + offset[0]) * w, (cy + offset[1]) * h];
      const points = path.points.map(([x, y]) => [px + (x - px) * scale[0], py + (y - py) * scale[1]]);
      const lengths = [0];
      for (let k = 0; k < points.length; k++) {
        const [ax, ay] = points[k];
        const [bx, by] = points[(k + 1) % points.length];
        lengths.push(lengths[k] + Math.hypot(bx - ax, by - ay));
      }
      return { points, lengths, length: lengths[points.length] };
    });
  },

  /* one outline (paths, line width, a screen's height at that depth) with the style's motion at t */
  style(ctx, w, h, t, style, colour, paths, width, screen) {
    const wave = (x) => 0.5 - 0.5 * Math.cos(x * Math.PI * 2); // 0 → 1 → 0 over x 0 → 1
    if (style === 'chase') {
      this.whole(ctx, paths);
      this.glow(ctx, colour, width, 0.2);
      const PIECES = 30;
      // recipe.chasers lights a line (2 before it was a setting), evenly spaced, each moved from its place by up
      // to recipe.stagger % of the space between them, at random (seeded: the same card every time)
      const chasers = clamp(Math.round(this.recipe.chasers ?? 2), 1, 24);
      const stagger = clamp(this.recipe.stagger ?? 0, 0, 100) / 100;
      paths.forEach((path, p) => {
        for (let j = 0; j < chasers; j++) {
          const k = (j + (stagger ? stagger * this.stagger(p, j) : 0)) / chasers;
          const head = (t + k) * path.length;
          const tail = Math.min(path.length * 0.2, screen * 2.5, (path.length / chasers) * 0.8);
          for (let i = 0; i < PIECES; i++) {
            const f = (i + 1) / PIECES;
            ctx.beginPath();
            this.slice(ctx, path, head - tail * (1 - i / PIECES), head - tail * (1 - f) + 1);
            this.glow(ctx, colour, width * (0.8 + 0.6 * f), Math.pow(f, 1.3));
          }
          const [x, y] = this.pointAt(path, head);
          this.dot(ctx, x, y, width * 1.3);
        }
      });
    } else if (style === 'pulse') {
      this.whole(ctx, paths);
      this.glow(ctx, colour, width * (0.8 + 0.5 * wave(t * 2)), 0.15 + 0.85 * wave(t * 2));
    } else if (style === 'trace') {
      const ease = (x) => x * x * (3 - 2 * x);
      for (const path of paths) {
        const L = path.length;
        const [s0, s1] = t < 0.5 ? [0, ease(t * 2) * L] : [ease(t * 2 - 1) * L, L];
        if (s1 - s0 < 0.5) continue;
        ctx.beginPath();
        this.slice(ctx, path, s0, s1);
        this.glow(ctx, colour, width, 1);
        const [x, y] = this.pointAt(path, t < 0.5 ? s1 : s0);
        this.dot(ctx, x, y, width * 1.3);
      }
    } else if (style === 'dash') {
      for (const path of paths) {
        const period = path.length / Math.max(4, Math.round(path.length / (screen * 0.5)));
        ctx.setLineDash([period * 0.55, period * 0.45]);
        ctx.lineDashOffset = -t * period * 4; // four dashes along a loop: seamless
        this.whole(ctx, [path]);
        this.glow(ctx, colour, width, 1);
      }
      ctx.setLineDash([]);
    } else if (style === 'scan') {
      this.whole(ctx, paths);
      this.glow(ctx, colour, width, 0.15);
      const band = h * 0.25;
      const y = -band + t * (h + band * 2); // off the top at t = 0, off the bottom at t = 1
      const scratch = (this.scratch ||= new OffscreenCanvas(w, h));
      sizeCanvas(scratch, w, h);
      const sctx = scratch.getContext('2d');
      sctx.clearRect(0, 0, w, h);
      this.whole(sctx, paths);
      const depthAlpha = this.alpha;
      this.alpha = 1; // the depth's fade goes on when the band is copied over
      this.glow(sctx, colour, width * 1.3, 1);
      this.alpha = depthAlpha;
      const fade = sctx.createLinearGradient(0, y - band, 0, y + band);
      fade.addColorStop(0, 'rgba(0,0,0,0)');
      fade.addColorStop(0.5, 'rgba(0,0,0,1)');
      fade.addColorStop(1, 'rgba(0,0,0,0)');
      sctx.globalCompositeOperation = 'destination-in';
      sctx.fillStyle = fade;
      sctx.fillRect(0, 0, w, h);
      sctx.globalCompositeOperation = 'source-over';
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.alpha;
      ctx.drawImage(scratch, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    } else if (style === 'steady') {
      this.whole(ctx, paths);
      this.glow(ctx, colour, width, 1);
    } else if (style === 'flicker') {
      // per frame, from the frame's place in the loop: steady most of the time, a stutter now and then
      const step = Math.floor(t * 600);
      const random = seededRandom(step * 7919 + 13);
      const stutter = Math.floor(t * 6) % 3 === 1 && random() < 0.55;
      this.whole(ctx, paths);
      this.glow(ctx, colour, width, stutter ? 0.08 + random() * 0.5 : 0.9 + random() * 0.1);
    }
  },
};

/* The generated files, kept in this browser (IndexedDB) so they're there next time: { key: path, blob, recipe } */
const GeneratedStore = new BrowserStore('videoarray-generated', 'cards');

const Generator = {
  FOLDER: 'Generated',
  WIDTH: 1280,
  HEIGHT: 720,
  FPS: 30,

  /* the file name for a recipe: the card, and its colour or text */
  fileName(recipe) {
    const extra =
      recipe.kind === 'colour'
        ? `-${(recipe.colour || '').replace('#', '')}`
        : recipe.kind === 'outline'
          ? `-${recipe.style}${
              recipe.style === 'chase' && (recipe.chasers ?? 2) !== 2 ? recipe.chasers : ''
            }${recipe.style === 'chase' && recipe.stagger ? `s${recipe.stagger}` : ''}${recipe.line === 'each' ? '-each' : ''}${
              (recipe.width || 1) !== 1 ? `-w${recipe.width}` : ''
            }${recipe.copies ? `-inf${recipe.copies}${recipe.steps === 'inset' ? 'i' : ''}${recipe.flow ? 'f' : ''}` : ''}-${(recipe.colour || '').replace('#', '')}`
          : recipe.kind === 'text'
            ? `-${String(recipe.text || '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '')
                .slice(0, 24)}`
            : '';
    return `${recipe.kind}${extra}-${recipe.seconds}s.mp4`;
  },

  /* A card's size in pixels: 1280 × 720, or a Wall outline card in its outline's shape, OUTLINE_SIDE on its longer
     side (even numbers, for the encoder). → { w, h } */
  OUTLINE_SIDE: 1920,
  size(recipe) {
    if (recipe.kind !== 'outline' || !recipe.outline) return { w: this.WIDTH, h: this.HEIGHT };
    const aspect = recipe.outline.aspect;
    const side = this.OUTLINE_SIDE;
    const even = (x) => Math.max(16, Math.round(x / 2) * 2);
    return aspect >= 1 ? { w: side, h: even(side / aspect) } : { w: even(side * aspect), h: side };
  },

  /* Draw and encode a card → File. recipe: { kind, seconds, colour?, text?, style?, outline? } */
  async make(recipe, progress = () => {}) {
    const [, draw] = CARDS[recipe.kind];
    const { w, h } = this.size(recipe);
    const fps = this.FPS;
    // the countdown counts whole cycles of 4, so it loops
    const seconds =
      recipe.kind === 'countdown' ? Math.max(4, Math.round(recipe.seconds / 4) * 4) : recipe.seconds;
    const frames = Math.round(seconds * fps);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    const name = this.fileName({ ...recipe, seconds });
    return ClipWriter.write(canvas, { name, fps }, async (add) => {
      for (let frame = 0; frame < frames; frame++) {
        ctx.save();
        draw(ctx, w, h, frame, frames, fps, recipe);
        ctx.restore();
        await add(frame / fps, 1 / fps);
        if (frame % 10 === 0) progress(frame / frames);
      }
    });
  },

  /* Make a card, keep it, and add it to the library → its clip id */
  async add(recipe, progress) {
    return this.keep(await this.make(recipe, progress), recipe);
  },

  /* Keep a clip made in the app (a card, a formatted clip) in this browser and add it to an app folder → its id */
  async keep(made, recipe, folder = this.FOLDER) {
    const path = await this.freePath(made.name, folder);
    const file = new File([made], path.split('/').pop(), { type: 'video/mp4' });
    GeneratedStore.put({ key: path, blob: file, recipe }).catch((error) =>
      console.warn('Could not keep the clip', error)
    );
    Library.add([{ file, path }]);
    return path;
  },

  /* A card's path in the Generated folder (or `folder`), numbered so it never takes the place of one made before: name-001.mp4,
     name-002.mp4… (the first number no clip in the library or kept card has). */
  async freePath(name, folder = this.FOLDER) {
    const stem = name.replace(/\.mp4$/i, '');
    const kept = new Set((await GeneratedStore.all().catch(() => [])).map((record) => record.key));
    for (let n = 1; ; n++) {
      const path = `${folder}/${stem}-${String(n).padStart(3, '0')}.mp4`;
      if (!kept.has(path) && !Media.clip(path)) return path;
    }
  },

  /* Start-up: the cards made before go back into the library. */
  async restore() {
    try {
      // not over a clip of the same name playing from a saved zip: the project was made with that one
      const records = (await GeneratedStore.all()).filter((record) => !Bundle.holds(record.key));
      if (!records.length) return;
      Library.add(
        records.map((record) => ({
          // with the date it was made: its kept proxy and its scores (Moments) are found by it
          file: new File([record.blob], record.key.split('/').pop(), {
            type: 'video/mp4',
            lastModified: record.blob.lastModified || 0,
          }),
          path: record.key,
        }))
      );
    } catch (error) {
      console.warn('Could not read the generated cards', error);
    }
  },

  /* A generated clip (or a loop, a formatted clip or a face clip, kept in the same store) left the library: forget its
     file too. */
  forget(clipIds) {
    for (const id of clipIds)
      if ([this.FOLDER, LoopFinder.FOLDER, Formatter.FOLDER, FaceClips.FOLDER].includes(id.split('/')[0]))
        GeneratedStore.remove(id).catch(() => {});
  },
};
