/* wall.js: the video wall: where each monitor's screen is, from a photo of the monitor stack.
 *
 * Defines: WallStore, Wall
 *
 * project.wall = { photo, photoName, corners, aspect, screens }. The photo itself is kept in this browser
 * (WallStore, IndexedDB `videoarray-walls`), the project keeps its id; without it the screens still work.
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

const WallStore = {
  NAME: 'videoarray-walls',
  opening: null,

  open() {
    if (!this.opening) {
      this.opening = new Promise((resolve, reject) => {
        const request = indexedDB.open(this.NAME, 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore('photos', { keyPath: 'key' }); // { key, name, blob }
          request.result.createObjectStore('setups', { keyPath: 'key' }); // { key, name, wall, thumb, saved }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch((error) => {
        this.opening = null;
        throw error;
      });
    }
    return this.opening;
  },

  /* One request in its own transaction → the request's result. */
  async run(store, mode, use) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = use(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request ? request.result : undefined);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  },

  get(store, key) {
    return this.run(store, 'readonly', (objects) => objects.get(key));
  },

  all(store) {
    return this.run(store, 'readonly', (objects) => objects.getAll());
  },

  put(store, record) {
    return this.run(store, 'readwrite', (objects) => objects.put(record));
  },

  remove(store, key) {
    return this.run(store, 'readwrite', (objects) => objects.delete(key));
  },
};

const Wall = {
  PHOTO_MAX: 3000, //   longest side a photo is read at (pixels)
  PICTURE_MAX: 2400, // longest side of the straightened photo
  ROTATIONS: [0, 90, 180, 270],
  photos: new Map(), // photo id → ImageBitmap, or 'loading' / 'missing'
  straightCache: { key: '', canvas: null },
  setups: [], //        saved walls (WallStore 'setups'), newest last

  defaults() {
    return { photo: null, photoName: '', corners: null, aspect: 16 / 9, screens: [] };
  },

  /* A saved (or older) wall → a complete one. */
  normalise(wall) {
    const out = Object.assign(this.defaults(), wall && typeof wall === 'object' ? wall : {});
    if (!(out.aspect > 0.05 && out.aspect < 20)) out.aspect = 16 / 9;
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
    await WallStore.put('photos', { key, name: file.name, blob: file });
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
      const record = await WallStore.get('photos', key);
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
     sampling the photo through the perspective map (bilinear). */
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

  /* Wall view (the preview only): the straightened photo, with each screen showing its cell of the picture on
     `ctx`'s canvas (the signal, scale × output pixels), stretched over the screen as the monitor shows its whole
     signal; a screen no cell feeds is black. `grid`: the layout's plain cell rects. No wall yet (no photo, no
     screens): the picture is left as it is. */
  drawView(ctx, wall, grid, scale) {
    const picture = this.picture(wall);
    if (!picture && !wall.screens.length) return false;
    const canvas = ctx.canvas;
    const copy = (this.viewCopy ||= document.createElement('canvas'));
    if (copy.width !== canvas.width || copy.height !== canvas.height) {
      copy.width = canvas.width;
      copy.height = canvas.height;
    }
    copy.getContext('2d', { alpha: false }).drawImage(canvas, 0, 0);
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
      this.setups = (await WallStore.all('setups')).sort((a, b) => a.saved - b.saved);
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
    await WallStore.put('setups', record);
    await this.loadSetups();
    return record;
  },

  async renameSetup(setup, name) {
    await WallStore.put('setups', { ...setup, name });
    await this.loadSetups();
  },

  /* Forget a setup, and its photo when neither another setup nor the project uses it. */
  async removeSetup(setup, project) {
    await WallStore.remove('setups', setup.key);
    await this.loadSetups();
    const photo = setup.wall && setup.wall.photo;
    if (photo && project.wall.photo !== photo && !this.setups.some((s) => s.wall.photo === photo)) {
      await WallStore.remove('photos', photo);
      this.photos.delete(photo);
    }
  },
};
