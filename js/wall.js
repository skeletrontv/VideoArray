/* wall.js: the video wall: where each monitor's screen is, from a photo of the monitor stack.
 *
 * Defines: WallPhotos, WallSetups, Wall (its Detect is in walldetect.js)
 *
 * project.wall = { photo, photoName, corners, aspect, screens }. The photo itself is kept in this browser
 * (WallPhotos, IndexedDB `videoarray-walls`), the project keeps its id; without it the screens still work.
 *
 * Wall space is the photo straightened: x and y run from 0 to 1 across and down it, and `aspect` is its width ÷
 * height. `corners` are the four points of the photo ([x, y] as fractions of the photo: top left, top right,
 * bottom right, bottom left) that become the corners of the wall space, so a photo taken at an angle comes out
 * square-on (a perspective warp, Wall.straighten); null takes the whole photo as it is.
 *
 * A screen is { id, label, cell, x, y, w, h, rotate }: its visible picture in wall space (the glass, bezels left
 * out), the label you gave it, the grid cell whose signal feeds that monitor (-1: none) and how far the monitor is
 * turned clockwise (0, 90, 180, 270). The project's grid stays the signal: one cell per monitor. Wall view
 * (Preview.settings.view 'wall', the preview only) draws each cell into its screen on the photo, the way the
 * wall will show it.
 *
 * Saved walls ("setups") are kept in this browser too, with a thumbnail: { key, name, wall, thumb, saved }.
 */
'use strict';

const [WallPhotos, WallSetups] = ['photos', 'setups'].map(
  (store) => new BrowserStore('videoarray-walls', store, { stores: ['photos', 'setups'] })
);

const Wall = {
  PHOTO_MAX: 3000, //   longest side a photo is read at (pixels)
  PICTURE_MAX: 2400, // longest side of the straightened photo
  ROTATIONS: [0, 90, 180, 270],
  photos: new Map(), // photo id → ImageBitmap, or 'loading' / 'missing'
  straightCache: { key: '', canvas: null },
  setups: [], //        saved walls (WallSetups), newest last

  defaults() {
    return { photo: null, photoName: '', corners: null, aspect: 16 / 9, screens: [] };
  },

  /* A saved (or older) wall → a complete one. */
  normalise(wall) {
    const out = Object.assign(this.defaults(), wall && typeof wall === 'object' ? wall : {});
    if (!(out.aspect > 0.05 && out.aspect <= 20)) out.aspect = 16 / 9;
    if (!Array.isArray(out.corners) || out.corners.length !== 4) out.corners = null;
    out.screens = (Array.isArray(out.screens) ? out.screens : [])
      .filter((s) => s && [s.x, s.y, s.w, s.h].every(Number.isFinite))
      .map((s) => ({
        id: s.id || uid('s'),
        label: String(s.label ?? ''),
        cell: Number.isInteger(s.cell) ? s.cell : -1,
        x: s.x,
        y: s.y,
        w: s.w,
        h: s.h,
        rotate: this.ROTATIONS.includes(s.rotate) ? s.rotate : 0,
      }));
    return out;
  },

  /* ── the photo ── */

  /* A photo file → kept in this browser and put on the wall (its id and name). */
  async addPhoto(wall, file) {
    const key = uid('w');
    await WallPhotos.put({ key, name: file.name, blob: file });
    this.photos.delete(key);
    wall.photo = key;
    wall.photoName = file.name;
    wall.corners = null;
    const bitmap = await this.loadPhoto(key);
    if (bitmap) wall.aspect = bitmap.width / bitmap.height;
    return bitmap;
  },

  /* The photo with this id, read once (at most PHOTO_MAX on its longest side). → ImageBitmap or null */
  async loadPhoto(key) {
    const known = this.photos.get(key);
    if (known && typeof known !== 'string') return known;
    this.photos.set(key, 'loading');
    try {
      const record = await WallPhotos.get(key);
      if (!record) throw new Error('not kept here');
      const probe = await createImageBitmap(record.blob);
      const shrink = Math.min(1, this.PHOTO_MAX / Math.max(probe.width, probe.height));
      let bitmap = probe;
      if (shrink < 1) {
        bitmap = await createImageBitmap(record.blob, {
          resizeWidth: Math.round(probe.width * shrink),
          resizeHeight: Math.round(probe.height * shrink),
          resizeQuality: 'high',
        });
        probe.close();
      }
      this.photos.set(key, bitmap);
      Bus.emit('wall');
      return bitmap;
    } catch {
      this.photos.set(key, 'missing');
      Bus.emit('wall');
      return null;
    }
  },

  /* The wall's photo if it's ready (starts reading it otherwise). → ImageBitmap or null */
  photo(wall) {
    if (!wall || !wall.photo) return null;
    const known = this.photos.get(wall.photo);
    if (known === undefined) this.loadPhoto(wall.photo);
    return known && typeof known !== 'string' ? known : null;
  },

  /* 'none' | 'loading' | 'missing' (not kept in this browser) | 'ready' */
  photoState(wall) {
    if (!wall || !wall.photo) return 'none';
    const known = this.photos.get(wall.photo);
    if (known === undefined) {
      this.loadPhoto(wall.photo);
      return 'loading';
    }
    return typeof known === 'string' ? known : 'ready';
  },

  /* ── straightening ── */

  /* The perspective map from the unit square onto a quad [[x, y] × 4: top left, top right, bottom right,
     bottom left]: (u, v) → [x, y]. (Heckbert's square-to-quad.) */
  squareToQuad(quad) {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = quad;
    const dx3 = x0 - x1 + x2 - x3;
    const dy3 = y0 - y1 + y2 - y3;
    let a, b, c, d, e, f, g, h;
    if (Math.abs(dx3) < 1e-12 && Math.abs(dy3) < 1e-12) {
      [a, b, c, d, e, f, g, h] = [x1 - x0, x3 - x0, x0, y1 - y0, y3 - y0, y0, 0, 0];
    } else {
      const dx1 = x1 - x2;
      const dx2 = x3 - x2;
      const dy1 = y1 - y2;
      const dy2 = y3 - y2;
      const det = dx1 * dy2 - dx2 * dy1 || 1e-12;
      g = (dx3 * dy2 - dx2 * dy3) / det;
      h = (dx1 * dy3 - dx3 * dy1) / det;
      a = x1 - x0 + g * x1;
      b = x3 - x0 + h * x3;
      c = x0;
      d = y1 - y0 + g * y1;
      e = y3 - y0 + h * y3;
      f = y0;
    }
    return (u, v) => {
      const w = g * u + h * v + 1;
      return [(a * u + b * v + c) / w, (d * u + e * v + f) / w];
    };
  },

  /* How wide the quad looks for its height (its sides' average lengths), in photo pixels: a first guess at the
     wall's shape that you can correct. */
  quadAspect(quad, photoW, photoH) {
    const p = quad.map(([x, y]) => [x * photoW, y * photoH]);
    const length = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const across = (length(p[0], p[1]) + length(p[3], p[2])) / 2;
    const down = (length(p[0], p[3]) + length(p[1], p[2])) / 2;
    return down > 0 ? across / down : 16 / 9;
  },

  /* The photo straightened: the quad `corners` (fractions of the photo) stretched out to a width × height canvas,
     sampling the photo through the perspective map (bilinear). Past the photo's edges it's black. */
  straighten(image, corners, width, height) {
    const iw = image.width;
    const ih = image.height;
    const read = new OffscreenCanvas(iw, ih).getContext('2d');
    read.drawImage(image, 0, 0);
    const src = read.getImageData(0, 0, iw, ih).data;
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    const result = ctx.createImageData(width, height);
    const dst = result.data;
    const map = this.squareToQuad(corners.map(([x, y]) => [x * iw - 0.5, y * ih - 0.5]));
    let o = 0;
    for (let j = 0; j < height; j++) {
      const v = (j + 0.5) / height;
      for (let i = 0; i < width; i++, o += 4) {
        const [x, y] = map((i + 0.5) / width, v);
        if (!(x > -1 && y > -1 && x < iw && y < ih)) {
          dst[o + 3] = 255; // outside the photo
          continue;
        }
        const x0 = Math.floor(x);
        const y0 = Math.floor(y);
        const fx = x - x0;
        const fy = y - y0;
        const xa = clamp(x0, 0, iw - 1);
        const xb = clamp(x0 + 1, 0, iw - 1);
        const ya = clamp(y0, 0, ih - 1) * iw;
        const yb = clamp(y0 + 1, 0, ih - 1) * iw;
        const p00 = (ya + xa) * 4;
        const p10 = (ya + xb) * 4;
        const p01 = (yb + xa) * 4;
        const p11 = (yb + xb) * 4;
        for (let k = 0; k < 3; k++) {
          const top = src[p00 + k] + (src[p10 + k] - src[p00 + k]) * fx;
          const bottom = src[p01 + k] + (src[p11 + k] - src[p01 + k]) * fx;
          dst[o + k] = top + (bottom - top) * fy;
        }
        dst[o + 3] = 255;
      }
    }
    ctx.putImageData(result, 0, 0);
    return out;
  },

  /* The wall's picture: its photo straightened to wall space (cached until the photo, corners or shape change).
     → canvas or null (no photo, or not read yet) */
  picture(wall) {
    const image = this.photo(wall);
    if (!image) return null;
    const key = JSON.stringify([wall.photo, wall.corners, wall.aspect]);
    if (this.straightCache.key === key) return this.straightCache.canvas;
    let canvas;
    if (!wall.corners) {
      canvas = image; // the photo as it is (its shape may differ from aspect: it's stretched to wall space)
    } else {
      const max = Math.min(this.PICTURE_MAX, Math.max(image.width, image.height));
      const width = Math.round(wall.aspect >= 1 ? max : max * wall.aspect);
      const height = Math.round(wall.aspect >= 1 ? max / wall.aspect : max);
      canvas = this.straighten(image, wall.corners, Math.max(1, width), Math.max(1, height));
    }
    this.straightCache = { key, canvas };
    return canvas;
  },

  /* ── screens ── */

  /* The biggest rect with the wall's shape inside { x, y, w, h } (with `margin` round it), centred. */
  fit(aspect, box, margin = 0) {
    const w0 = Math.max(1, box.w - margin * 2);
    const h0 = Math.max(1, box.h - margin * 2);
    const w = Math.min(w0, h0 * aspect);
    const h = w / aspect;
    return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
  },

  /* Number the screens in reading order (rows top to bottom, each left to right) and give screen N cell N. A
     screen joins a row when its middle is within half a typical screen height of the row's. */
  number(wall, cellCount) {
    const screens = [...wall.screens].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
    const heights = screens.map((s) => s.h).sort((a, b) => a - b);
    const typical = heights[Math.floor(heights.length / 2)] || 0;
    const rows = [];
    for (const screen of screens) {
      const middle = screen.y + screen.h / 2;
      const row = rows[rows.length - 1];
      if (row && Math.abs(middle - row.middle) < typical / 2) row.screens.push(screen);
      else rows.push({ middle, screens: [screen] });
    }
    let n = 0;
    for (const row of rows) {
      row.screens.sort((a, b) => a.x + a.w / 2 - (b.x + b.w / 2));
      for (const screen of row.screens) {
        screen.label = String(n + 1);
        screen.cell = n < cellCount ? n : -1;
        n++;
      }
    }
  },

  /* The next label (one more than the highest number used) and the first cell no screen has. */
  nextScreen(wall, cellCount) {
    const numbers = wall.screens.map((s) => parseInt(s.label, 10)).filter(Number.isFinite);
    const used = new Set(wall.screens.map((s) => s.cell));
    let cell = 0;
    while (used.has(cell)) cell++;
    return {
      label: String(numbers.length ? Math.max(...numbers) + 1 : 1),
      cell: cell < cellCount ? cell : -1,
    };
  },

  /* Screens that show something: a cell in the grid. */
  fed(wall, cellCount) {
    return wall.screens.filter((s) => s.cell >= 0 && s.cell < cellCount);
  },

  /* ── plans: a wall laid out by hand, without a photo ── */

  /* name → [label, rows of the plan ('#' a monitor, '.' none), what else it sets: { fourThree, gapX, gapY }]; 'grid' is the project's
     own cols × rows. */
  PLANS: {
    cross: ['Cross of 7', ['.#.', '###', '.#.', '.#.', '.#.']],
    // seven old TVs in a rack (measured on a photo of it)
    tvs: ['Cross of 7 TVs', ['.#.', '###', '.#.', '.#.', '.#.'], { fourThree: true, gapX: 45, gapY: 98 }],
    plus: ['Plus of 5', ['.#.', '###', '.#.']],
    tee: ['T of 5', ['###', '.#.', '.#.']],
    column: ['Column of 3', ['#', '#', '#']],
    row: ['Row of 3', ['###']],
    row4: ['Row of 4 TVs', ['####'], { fourThree: true, gapX: 8, gapY: 8 }],
    grid: ['The grid', null],
  },
  PLAN_GAP: 0.04, // the gaps between two planned screens unless told otherwise, as a share of a monitor's long side
  MOST_GAP: 300, // % of a screen

  /* A plan → the wall's screens (16:9 monitors, turned 90° when `portrait`; 4:3 ones with `fourThree`) with even
     gaps (`gapX` % of a screen's width, `gapY` % of its height), numbered in reading order; no photo, wall aspect from the
     plan. → { aspect, screens } */
  plan(name, cellCount, { cols = 3, rows = 3, portrait = false, fourThree = false, gapX, gapY } = {}) {
    const map =
      (this.PLANS[name] && this.PLANS[name][1]) || Array.from({ length: rows }, () => '#'.repeat(cols));
    const across = Math.max(...map.map((line) => line.length));
    const down = map.length;
    const narrow = fourThree ? 12 : 9;
    const sw = portrait ? narrow : 16; // a screen in units, gap in the same units
    const sh = portrait ? 16 : narrow;
    const gap = (percent, side) =>
      percent === undefined ? this.PLAN_GAP * 16 : (clamp(percent, 0, this.MOST_GAP) / 100) * side;
    const [aside, below] = [gap(gapX, sw), gap(gapY, sh)];
    const width = across * sw + (across - 1) * aside;
    const height = down * sh + (down - 1) * below;
    const screens = [];
    map.forEach((line, r) =>
      [...line].forEach((mark, c) => {
        if (mark !== '#') return;
        screens.push({
          id: uid('s'),
          label: '',
          cell: -1,
          x: (c * (sw + aside)) / width,
          y: (r * (sh + below)) / height,
          w: sw / width,
          h: sh / height,
          rotate: portrait ? 90 : 0,
        });
      })
    );
    const wall = { aspect: width / height, screens };
    this.number(wall, cellCount);
    return wall;
  },

  /* ── outline: the wall's shape as one line round its screens ── */

  /* The screens a wall outline card is drawn for: those of the first matrix group (by cell number) that any fed
     screen is in, or else every fed screen. */
  outlineScreens(wall, cells) {
    const fed = this.fed(wall, cells.length).filter((s) => s.w > 0 && s.h > 0);
    const grouped = fed.filter((s) => cells[s.cell].matrix).sort((a, b) => a.cell - b.cell);
    if (!grouped.length) return fed;
    const name = cells[grouped[0].cell].matrix;
    return fed.filter((s) => cells[s.cell].matrix === name);
  },

  /* The outline of `screens` in their own box (u, v from 0 to 1 across and down it; `aspect` its width ÷ height
     as it looks). When the screens sit in rows and columns, it is one line round the shape they make together
     (holes get their own loop), on the glass edges, turning in the bezels; otherwise each screen gets its own loop.
     The line runs clockwise from its top left corner; `each`: every screen its own loop anyway. → { aspect, loops:
     [[[u, v], …]], centres (per loop, [u, v]), screenHeight (a typical screen's height, in v) } or null */
  outline(wall, screens, each = false) {
    if (!screens.length) return null;
    // isotropic units: x in wall heights, so lengths are the same both ways
    const boxes = screens.map((s) => ({ x: s.x * wall.aspect, y: s.y, w: s.w * wall.aspect, h: s.h }));
    const x0 = Math.min(...boxes.map((b) => b.x));
    const y0 = Math.min(...boxes.map((b) => b.y));
    const W = Math.max(...boxes.map((b) => b.x + b.w)) - x0;
    const H = Math.max(...boxes.map((b) => b.y + b.h)) - y0;
    const traced = !each && this.traceGrid(boxes);
    const loops = (traced || boxes.map((b) => this.boxLoop(b))).map((loop) => {
      const first = loop.reduce(
        (best, p, i) => (p[1] + p[0] * 1e-3 < loop[best][1] + loop[best][0] * 1e-3 ? i : best),
        0
      );
      return [...loop.slice(first), ...loop.slice(0, first)];
    });
    const heights = boxes.map((b) => Math.min(b.w, b.h)).sort((a, b) => a - b);
    const middle = (b) => [b.x + b.w / 2, b.y + b.h / 2];
    const hub = middle(this.hub(boxes));
    return {
      aspect: W / H,
      loops: loops.map((loop) => loop.map(([x, y]) => [(x - x0) / W, (y - y0) / H])),
      // where each loop's copies recede to (Infinity): the hub screen for the shape, a screen's own middle
      centres: (traced ? loops.map(() => hub) : boxes.map(middle)).map(([x, y]) => [
        (x - x0) / W,
        (y - y0) / H,
      ]),
      screenHeight: heights[Math.floor(heights.length / 2)] / H,
    };
  },

  /* The box with the most neighbours (side by side or one above the other, across a bezel of under a quarter of
     the smaller one), the one nearest the middle of them all on a tie: the cross's centre screen. */
  hub(boxes) {
    const touching = (a, b) => {
      const gapX = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
      const gapY = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
      const near = Math.min(a.w, a.h, b.w, b.h) / 4;
      return (
        (gapX < near && gapY < -Math.min(a.h, b.h) / 2) || (gapY < near && gapX < -Math.min(a.w, b.w) / 2)
      );
    };
    const cx = boxes.reduce((sum, b) => sum + b.x + b.w / 2, 0) / boxes.length;
    const cy = boxes.reduce((sum, b) => sum + b.y + b.h / 2, 0) / boxes.length;
    const score = (b) =>
      boxes.filter((o) => o !== b && touching(o, b)).length * 1e6 -
      Math.hypot(b.x + b.w / 2 - cx, b.y + b.h / 2 - cy);
    return boxes.reduce((best, b) => (score(b) > score(best) ? b : best));
  },

  /* a box's corners, clockwise from the top left */
  boxLoop(b) {
    return [
      [b.x, b.y],
      [b.x + b.w, b.y],
      [b.x + b.w, b.y + b.h],
      [b.x, b.y + b.h],
    ];
  },

  /* Boxes in rows and columns → the outline loops of the shape they make (corners in the boxes' units), or null
     when they don't sit in a grid (two in one place). A box is in a column with the boxes it overlaps by half
     the narrower one's width (rows the same way). */
  traceGrid(boxes) {
    const bands = (lo, size) => {
      const order = boxes.map((b, i) => i).sort((a, b) => lo(boxes[a]) - lo(boxes[b]));
      const out = [];
      let band = -1;
      let start = 0;
      let end = -Infinity;
      let narrow = Infinity;
      for (const i of order) {
        const b = boxes[i];
        const overlap = Math.min(end, lo(b) + size(b)) - Math.max(start, lo(b));
        if (overlap < Math.min(size(b), narrow) / 2) {
          band++;
          [start, end, narrow] = [lo(b), lo(b) + size(b), size(b)];
        } else {
          end = Math.max(end, lo(b) + size(b));
          narrow = Math.min(narrow, size(b));
        }
        out[i] = band;
      }
      return out;
    };
    const col = bands(
      (b) => b.x,
      (b) => b.w
    );
    const row = bands(
      (b) => b.y,
      (b) => b.h
    );
    const at = new Map();
    for (let i = 0; i < boxes.length; i++) {
      const key = `${col[i]},${row[i]}`;
      if (at.has(key)) return null;
      at.set(key, boxes[i]);
    }
    const has = (c, r) => at.has(`${c},${r}`);
    // the boundary: each box side with no box beyond it, as an edge between lattice points running clockwise,
    // carrying where that glass edge really is
    const edges = [];
    for (const [key, b] of at) {
      const [c, r] = key.split(',').map(Number);
      if (!has(c, r - 1)) edges.push({ from: [c, r], to: [c + 1, r], flat: true, at: b.y });
      if (!has(c + 1, r)) edges.push({ from: [c + 1, r], to: [c + 1, r + 1], flat: false, at: b.x + b.w });
      if (!has(c, r + 1)) edges.push({ from: [c + 1, r + 1], to: [c, r + 1], flat: true, at: b.y + b.h });
      if (!has(c - 1, r)) edges.push({ from: [c, r + 1], to: [c, r], flat: false, at: b.x });
    }
    const starting = new Map();
    for (const edge of edges) {
      const key = String(edge.from);
      if (!starting.has(key)) starting.set(key, []);
      starting.get(key).push(edge);
    }
    const loops = [];
    for (const first of edges) {
      if (first.used) continue;
      const chain = [];
      let edge = first;
      while (edge && !edge.used) {
        edge.used = true;
        chain.push(edge);
        edge = (starting.get(String(edge.to)) || []).find((e) => !e.used);
      }
      // runs of edges along one line become one side (where the glass edges differ a little, their mean)
      const sides = [];
      for (const e of chain) {
        const side = sides[sides.length - 1];
        const dir = [e.to[0] - e.from[0], e.to[1] - e.from[1]];
        if (side && side.dir[0] === dir[0] && side.dir[1] === dir[1]) side.at.push(e.at);
        else sides.push({ flat: e.flat, dir, at: [e.at] });
      }
      if (sides.length > 1 && sides[0].dir.join() === sides[sides.length - 1].dir.join())
        sides[0].at.push(...sides.pop().at);
      if (sides.length < 4) continue;
      const value = (side) => side.at.reduce((a, b) => a + b, 0) / side.at.length;
      // a corner where one side meets the next: x from the upright one, y from the flat one
      loops.push(
        sides.map((side, i) => {
          const next = sides[(i + 1) % sides.length];
          return side.flat ? [value(next), value(side)] : [value(side), value(next)];
        })
      );
    }
    return loops.length ? loops : null;
  },

  /* ── drawing ── */

  /* Draw `image` (its part sx, sy, sw, sh) into a screen's box (dx, dy, dw, dh), turned the way the monitor is:
     a monitor turned 90° clockwise shows the top of its signal on its right. */
  drawTurned(ctx, image, sx, sy, sw, sh, box, rotate) {
    ctx.save();
    ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
    ctx.rotate((rotate * Math.PI) / 180);
    const sideways = rotate === 90 || rotate === 270;
    const w = sideways ? box.h : box.w;
    const h = sideways ? box.w : box.h;
    ctx.drawImage(image, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
    ctx.restore();
  },

  /* The cells whose picture a screen shows in Wall view (a screen inside a span shows part of its lead cell), so
     the preview needn't play the rest. Null when the view shows the plain picture (see drawView). */
  fedCells(project, layout) {
    const wall = project.wall;
    if (!wall.screens.length) return null;
    const fed = new Set();
    for (const { cell } of wall.screens) {
      const at = layout.grid[cell];
      if (!at) continue;
      fed.add(
        layout.rects[cell]
          ? cell
          : layout.rects.findIndex(
              (r) => r && at.x >= r.x && at.y >= r.y && at.x + at.w <= r.x + r.w && at.y + at.h <= r.y + r.h
            )
      );
    }
    return fed;
  },

  /* Wall view (the preview only): the straightened photo, with each screen showing its cell of the picture on
     `ctx`'s canvas (the signal, scale × output pixels), stretched over the screen as the monitor shows its whole
     signal; a screen no cell feeds is black. `grid`: the layout's plain cell rects. No wall yet (no photo, no
     screens): the picture is left as it is. */
  drawView(ctx, wall, grid, scale) {
    const picture = this.picture(wall);
    if (!picture && !wall.screens.length) return false;
    const canvas = ctx.canvas;
    const copy = Compositor.wholeCopy(canvas);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const area = this.fit(wall.aspect, { x: 0, y: 0, w: canvas.width, h: canvas.height });
    if (picture) ctx.drawImage(picture, area.x, area.y, area.w, area.h);
    for (const screen of wall.screens) {
      const cell = grid[screen.cell];
      const box = {
        x: area.x + screen.x * area.w,
        y: area.y + screen.y * area.h,
        w: screen.w * area.w,
        h: screen.h * area.h,
      };
      ctx.fillRect(box.x, box.y, box.w, box.h);
      if (cell)
        this.drawTurned(
          ctx,
          copy,
          cell.x * scale,
          cell.y * scale,
          cell.w * scale,
          cell.h * scale,
          box,
          screen.rotate
        );
    }
    ctx.restore();
    return true;
  },

  /* A small picture of the wall for its saved setup: the photo (dimmed) with each screen outlined and labelled.
     → a data URL */
  thumbnail(wall, width = 160) {
    const height = Math.max(1, Math.round(width / wall.aspect));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    const picture = this.picture(wall);
    if (picture) {
      ctx.globalAlpha = 0.55;
      ctx.drawImage(picture, 0, 0, width, height);
      ctx.globalAlpha = 1;
    }
    const fg = getComputedStyle(document.documentElement).getPropertyValue('--fg').trim() || '#e6ece8';
    ctx.strokeStyle = fg;
    ctx.fillStyle = fg;
    ctx.lineWidth = 1;
    ctx.font = `${Math.max(8, Math.round(height / 9))}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const s of wall.screens) {
      const box = [s.x * width, s.y * height, s.w * width, s.h * height];
      ctx.strokeRect(
        Math.round(box[0]) + 0.5,
        Math.round(box[1]) + 0.5,
        Math.round(box[2]) - 1,
        Math.round(box[3]) - 1
      );
      ctx.fillText(s.label, box[0] + box[2] / 2, box[1] + box[3] / 2);
    }
    return canvas.toDataURL('image/png');
  },

  /* ── saved walls ── */

  async loadSetups() {
    try {
      this.setups = (await WallSetups.all()).sort((a, b) => a.saved - b.saved);
    } catch {
      this.setups = [];
    }
    Bus.emit('wall-setups');
  },

  /* Keep the project's wall as a setup (a new one, or over `setup`). */
  async saveSetup(wall, name, setup = null) {
    const record = {
      key: setup ? setup.key : uid('ws'),
      name,
      wall: structuredClone(wall),
      thumb: this.thumbnail(wall),
      saved: setup ? setup.saved : Date.now(),
    };
    await WallSetups.put(record);
    await this.loadSetups();
    return record;
  },

  async renameSetup(setup, name) {
    await WallSetups.put({ ...setup, name });
    await this.loadSetups();
  },

  /* Forget a setup, and its photo when neither another setup nor the project uses it. */
  async removeSetup(setup, project) {
    await WallSetups.remove(setup.key);
    await this.loadSetups();
    const photo = setup.wall && setup.wall.photo;
    if (photo && project.wall.photo !== photo && !this.setups.some((s) => s.wall.photo === photo)) {
      await WallPhotos.remove(photo);
      this.photos.delete(photo);
    }
  },
};
