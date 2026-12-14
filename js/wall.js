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
 * Detect (Wall.detect) does the setup in one go from a photo of the wall. Square up first (squareUpPhoto): edges
 * finds the straight edges in the photo (cabinet sides, the stack's outline, shelf lines; lit screens or not) and
 * upright turns and keystones the photo until they run level and plumb (squareUp, from the screens found, when
 * there are too few edges). findScreens cuts a picture at several brightness levels and keeps the screen-shaped
 * patches that stand out from their bezels (a line fitted along each side gives its corners); the straightened
 * picture, a closer look at the stack and the photo itself are searched, and the boxes numbered in reading order.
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
  photos: new Map(), // photo id → ImageBitmap, or 'loading' / 'missing' / 'unreadable'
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

  /* A photo file → kept in this browser and put on the wall (its id and name). An iPhone HEIC photo, which
     Chrome can't open, is kept as a JPEG. → ImageBitmap, or null if it isn't a picture that can be read */
  async addPhoto(wall, file) {
    const key = uid('w');
    let blob = file;
    if (this.isHeic(file)) blob = await this.heicToJpeg(file);
    await WallStore.put('photos', { key, name: file.name, blob });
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
      if (!record) {
        this.photos.set(key, 'missing');
        Bus.emit('wall');
        return null;
      }
      let probe;
      try {
        probe = await createImageBitmap(record.blob);
      } catch (error) {
        // a HEIC photo kept before the app could read them: turned into a JPEG and kept again
        if (!this.isHeic(record.blob, record.name)) throw error;
        record.blob = await this.heicToJpeg(record.blob);
        await WallStore.put('photos', record);
        probe = await createImageBitmap(record.blob);
      }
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
      this.photos.set(key, 'unreadable');
      Bus.emit('wall');
      return null;
    }
  },

  /* Is this file a HEIC/HEIF photo (an iPhone's usual format)? By its type or its name. */
  isHeic(blob, name = blob.name || '') {
    return /^image\/hei[cf]/i.test(blob.type || '') || /\.hei[cf]$/i.test(name);
  },

  heif: null, // the HEIC reader once asked for (a promise of the libheif module)

  /* A HEIC/HEIF photo → a JPEG blob of its main picture (turned upright as the phone recorded). Loads
     vendor/libheif.js the first time (2 MB; a plain script, so it works from file://). */
  async heicToJpeg(blob) {
    this.heif ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'vendor/libheif.js';
      script.onerror = () => reject(new Error('the HEIC reader (vendor/libheif.js) is missing'));
      // the script defines a factory; the module it makes is ready once its WebAssembly has started
      script.onload = () => {
        let module = null;
        let started = false;
        module = libheif({
          onRuntimeInitialized: () => {
            started = true; // (can come before libheif() returns)
            if (module) resolve(module);
          },
        });
        if (started) resolve(module);
      };
      document.head.append(script);
    }).catch((error) => {
      this.heif = null;
      throw error;
    });
    const heif = await this.heif;
    const decoder = new heif.HeifDecoder();
    const images = decoder.decode(new Uint8Array(await blob.arrayBuffer()));
    if (!images || !images.length) throw new Error('not a HEIC picture');
    const image = images[0];
    const width = image.get_width();
    const height = image.get_height();
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const pixels = ctx.createImageData(width, height);
    await new Promise((resolve, reject) =>
      image.display(pixels, (shown) =>
        shown ? resolve() : reject(new Error('the HEIC picture could not be read'))
      )
    );
    for (const each of images) each.free?.();
    ctx.putImageData(pixels, 0, 0);
    return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
  },

  /* The wall's photo if it's ready (starts reading it otherwise). → ImageBitmap or null */
  photo(wall) {
    if (!wall || !wall.photo) return null;
    const known = this.photos.get(wall.photo);
    if (known === undefined) this.loadPhoto(wall.photo);
    return known && typeof known !== 'string' ? known : null;
  },

  /* 'none' | 'loading' | 'missing' (not kept in this browser) | 'unreadable' (not a picture it can read) | 'ready' */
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

  /* ── finding screens and squaring up (Detect) ── */

  DETECT_WIDTH: 480, // the photo is searched at this width (pixels)

  /* The general perspective map taking four points onto four others ([x, y] × 4 each): solves the 8 unknowns.
     → (x, y) → [x, y] */
  homography(from, to) {
    const rows = [];
    const rhs = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = from[i];
      const [u, v] = to[i];
      rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      rhs.push(u);
      rows.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      rhs.push(v);
    }
    // Gaussian elimination with partial pivoting
    for (let c = 0; c < 8; c++) {
      let pivot = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[pivot][c])) pivot = r;
      [rows[c], rows[pivot]] = [rows[pivot], rows[c]];
      [rhs[c], rhs[pivot]] = [rhs[pivot], rhs[c]];
      const p = rows[c][c] || 1e-12;
      for (let r = 0; r < 8; r++) {
        if (r === c) continue;
        const f = rows[r][c] / p;
        if (!f) continue;
        for (let k = c; k < 8; k++) rows[r][k] -= f * rows[c][k];
        rhs[r] -= f * rhs[c];
      }
    }
    const [a, b, c, d, e, f, g, h] = rhs.map((value, i) => value / (rows[i][i] || 1e-12));
    return (x, y) => {
      const w = g * x + h * y + 1;
      return [(a * x + b * y + c) / w, (d * x + e * y + f) / w];
    };
  },

  /* The image's brightness at about DETECT_WIDTH wide. → { lum (Float32Array), width, height } */
  brightness(image, size = this.DETECT_WIDTH) {
    const width = Math.max(8, Math.round(Math.min(size, image.width)));
    const height = Math.max(8, Math.round((width * image.height) / image.width));
    const ctx = new OffscreenCanvas(width, height).getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height).data;
    const lum = new Float32Array(width * height);
    for (let i = 0; i < lum.length; i++)
      lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    return { lum, width, height };
  },

  /* Lit screens in an image: regions brighter than what's round them, roughly rectangular (a lit screen sits in
     a darker bezel). The image is cut at several brightness levels; at each, every patch that doesn't touch the
     edge of the photo, is screen-sized, screen-shaped and fills most of its box is a candidate, and the biggest
     candidates that don't overlap win (a lower level finds a screen whole, a higher one only its bright parts).
     → [{ quad: [[x, y] × 4] (top left, top right, bottom right, bottom left), box: { x, y, w, h } }] in fractions
     of the image */
  findScreens(image) {
    // lit screens are found surely in the bright half; unlit glass needs the dark levels too, where a cabinet can
    // pass for a screen, so those win only when they find clearly more
    const lit = this.screensAt(image, 0.5);
    const all = this.screensAt(image, 0.05);
    return lit.length >= all.length * 0.8 ? lit : all;
  },

  /* findScreens with the cuts from brightness percentile `from` up: 0.5 finds lit screens (the bright half of the
     photo); lower, it also tries the dark levels where unlit glass stands out from a black bezel (less sure:
     cabinets can pass for screens there). */
  screensAt(image, from) {
    const { lum, width, height } = this.brightness(image);
    const total = width * height;
    const sorted = Float32Array.from(lum).sort();
    const levels = [];
    const step = from >= 0.5 ? 0.04 : 0.03;
    for (let p = from; p <= 0.97; p += step) levels.push(sorted[Math.floor(p * (total - 1))]);
    const mask = new Uint8Array(total);
    const seen = new Uint8Array(total);
    const stack = new Int32Array(total);
    const candidates = [];
    for (const level of levels) {
      for (let i = 0; i < total; i++) mask[i] = lum[i] > level ? 1 : 0;
      // a pixel needs a bright neighbour on each side to count: thin bright lines (reflections, cables) go
      for (let y = 1; y < height - 1; y++)
        for (let x = 1; x < width - 1; x++) {
          const i = y * width + x;
          if (
            mask[i] &&
            (lum[i - 1] <= level || lum[i + 1] <= level) &&
            (lum[i - width] <= level || lum[i + width] <= level)
          )
            mask[i] = 0;
        }
      seen.fill(0);
      for (let start = 0; start < total; start++) {
        if (!mask[start] || seen[start]) continue;
        let count = 0;
        let top = 0;
        stack[top++] = start;
        seen[start] = 1;
        let edge = false;
        while (top) {
          const i = stack[--top];
          stack[total - 1 - count++] = i; // the patch's pixels, kept at the far end of the same buffer
          const x = i % width;
          const y = (i - x) / width;
          if (x === 0 || y === 0 || x === width - 1 || y === height - 1) edge = true;
          if (x > 0 && mask[i - 1] && !seen[i - 1]) (seen[i - 1] = 1), (stack[top++] = i - 1);
          if (x < width - 1 && mask[i + 1] && !seen[i + 1]) (seen[i + 1] = 1), (stack[top++] = i + 1);
          if (y > 0 && mask[i - width] && !seen[i - width]) (seen[i - width] = 1), (stack[top++] = i - width);
          if (y < height - 1 && mask[i + width] && !seen[i + width])
            (seen[i + width] = 1), (stack[top++] = i + width);
        }
        if (edge || count < total * 0.0025 || count > total * 0.25) continue;
        let x0 = width;
        let x1 = 0;
        let y0 = height;
        let y1 = 0;
        for (let k = 0; k < count; k++) {
          const i = stack[total - 1 - k];
          const x = i % width;
          const y = (i - x) / width;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
        const w = x1 - x0 + 1;
        const h = y1 - y0 + 1;
        const shape = w / h;
        if (shape < 0.6 || shape > 2.6 || w < 8 || h < 6) continue;
        // each row's leftmost and rightmost pixel, each column's top and bottom one
        const left = new Int32Array(h).fill(width);
        const right = new Int32Array(h).fill(-1);
        const topmost = new Int32Array(w).fill(height);
        const bottom = new Int32Array(w).fill(-1);
        for (let k = 0; k < count; k++) {
          const i = stack[total - 1 - k];
          const x = i % width;
          const y = (i - x) / width;
          if (x < left[y - y0]) left[y - y0] = x;
          if (x > right[y - y0]) right[y - y0] = x;
          if (y < topmost[x - x0]) topmost[x - x0] = y;
          if (y > bottom[x - x0]) bottom[x - x0] = y;
        }
        // how much of its outline the patch fills, holes (dark parts of the picture) filled in row by row
        let filled = 0;
        for (let r = 0; r < h; r++) if (right[r] >= 0) filled += right[r] - left[r] + 1;
        const quad = this.edgeQuad(left, right, topmost, bottom, x0, y0);
        if (!quad) continue;
        const [a, b, c, d] = quad;
        const quadArea =
          Math.abs(
            a[0] * b[1] -
              b[0] * a[1] +
              (b[0] * c[1] - c[0] * b[1]) +
              (c[0] * d[1] - d[0] * c[1]) +
              (d[0] * a[1] - a[0] * d[1])
          ) / 2;
        const fill = Math.max(filled / (w * h), Math.min(1, filled / (quadArea || 1)));
        // and solid: a ring (a pale cabinet round a darker screen) fills its outline but not itself
        if (fill < 0.82 || count < w * h * 0.5) continue;
        // a lit screen is brighter than what's round it (its bezel); a bright patch of wall isn't
        let inside = 0;
        for (let k = 0; k < count; k++) inside += lum[stack[total - 1 - k]];
        inside /= count;
        const pad = Math.max(2, Math.round(Math.min(w, h) * 0.08));
        let ring = 0;
        let ringCount = 0;
        for (let y = Math.max(0, y0 - pad); y <= Math.min(height - 1, y1 + pad); y++)
          for (let x = Math.max(0, x0 - pad); x <= Math.min(width - 1, x1 + pad); x++) {
            if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
            ring += lum[y * width + x];
            ringCount++;
          }
        const contrast = inside - ring / ringCount;
        if (!ringCount || contrast < 30) continue;
        candidates.push({ x0, y0, x1: x1 + 1, y1: y1 + 1, area: w * h, quad, contrast });
      }
    }
    // the best first: big and standing out from its surroundings (a screen whole beats its bright parts; a screen
    // run together with a pale cabinet stands out less); one mostly inside one already taken is the same screen
    const score = (c) => Math.sqrt(c.area) * c.contrast;
    candidates.sort((p, q) => score(q) - score(p));
    // a patch round two or more screens (cabinets run together at a dark level) is a group, not a screen
    const within = (o, c) => o.x0 >= c.x0 - 1 && o.x1 <= c.x1 + 1 && o.y0 >= c.y0 - 1 && o.y1 <= c.y1 + 1;
    const apart = (p, q) => p.x1 <= q.x0 || q.x1 <= p.x0 || p.y1 <= q.y0 || q.y1 <= p.y0;
    const groups = new Set();
    for (const c of candidates) {
      const inner = candidates.filter(
        (o) => o !== c && o.area >= c.area * 0.1 && o.area < c.area * 0.7 && within(o, c)
      );
      if (inner.some((p, i) => inner.slice(i + 1).some((q) => apart(p, q)))) groups.add(c);
    }
    const taken = [];
    for (const c of candidates) {
      if (groups.has(c)) continue;
      const inside = taken.some((t) => {
        const ix = Math.max(0, Math.min(c.x1, t.x1) - Math.max(c.x0, t.x0));
        const iy = Math.max(0, Math.min(c.y1, t.y1) - Math.max(c.y0, t.y0));
        return (ix * iy) / Math.min(c.area, t.area) > 0.3;
      });
      if (!inside) taken.push(c);
    }
    return taken.map((c) => ({
      quad: c.quad.map(([x, y]) => [x / width, y / height]),
      box: this.quadBox(c.quad, width, height),
    }));
  },

  /* A straight line through edge points [[t, v]…] (v = a t + b), fitted twice: the second time through the 70%
     closest to the first (a dark patch of picture at the edge pulls a few points in). → [a, b] or null */
  fitEdge(points) {
    const fit = (pts) => {
      const n = pts.length;
      if (n < 3) return null;
      let st = 0,
        sv = 0,
        stt = 0,
        stv = 0;
      for (const [t, v] of pts) {
        st += t;
        sv += v;
        stt += t * t;
        stv += t * v;
      }
      const den = n * stt - st * st;
      if (!den) return null;
      const a = (n * stv - st * sv) / den;
      return [a, (sv - a * st) / n];
    };
    const first = fit(points);
    if (!first) return null;
    const close = points
      .map((p) => [Math.abs(p[1] - (first[0] * p[0] + first[1])), p])
      .sort((p, q) => p[0] - q[0])
      .slice(0, Math.max(3, Math.ceil(points.length * 0.7)))
      .map(([, p]) => p);
    return fit(close) || first;
  },

  /* A patch's four corners from lines fitted along its sides (the middle 60% of each side: CRT glass has round
     corners). `left` / `right` per row from y0, `top` / `bottom` per column from x0 (missing: past the image).
     → [[x, y] × 4] (top left, top right, bottom right, bottom left), or null */
  edgeQuad(left, right, top, bottom, x0, y0) {
    const middle = (length, value, missing) => {
      const out = [];
      for (let k = Math.floor(length * 0.2); k < Math.ceil(length * 0.8); k++) {
        const v = value(k);
        if (v !== missing) out.push(k);
      }
      return out;
    };
    const rows = middle(left.length, (r) => right[r], -1);
    const cols = middle(top.length, (c) => bottom[c], -1);
    const w = top.length;
    const h = left.length;
    // only the points out at the patch's edge: where the picture is dark at a side, the patch's edge there is
    // inside the glass, not on it. Too few left (the side is mostly dark): that side is taken straight.
    const side = (points, outer, band, flat) => {
      const near = points.filter(([, v]) => Math.abs(v - outer) <= band);
      const line = near.length >= Math.max(3, points.length * 0.25) ? this.fitEdge(near) : null;
      return line && Math.abs(line[0]) <= 0.2 ? line : [0, flat];
    };
    const l = side(
      rows.map((r) => [y0 + r + 0.5, left[r]]),
      x0,
      w * 0.12,
      x0
    );
    const r = side(
      rows.map((r) => [y0 + r + 0.5, right[r] + 1]),
      x0 + w,
      w * 0.12,
      x0 + w
    );
    const t = side(
      cols.map((c) => [x0 + c + 0.5, top[c]]),
      y0,
      h * 0.12,
      y0
    );
    const b = side(
      cols.map((c) => [x0 + c + 0.5, bottom[c] + 1]),
      y0 + h,
      h * 0.12,
      y0 + h
    );
    // where a side x = a y + b meets a side y = c x + d
    const meet = ([a1, b1], [c1, d1]) => {
      const x = (a1 * d1 + b1) / (1 - a1 * c1 || 1e-9);
      return [x, c1 * x + d1];
    };
    return [meet(l, t), meet(r, t), meet(r, b), meet(l, b)];
  },

  /* The box a quad stands for: its sides averaged (in a straightened picture they're all but upright), in
     fractions of a width × height image. */
  quadBox([a, b, c, d], width, height) {
    const x0 = clamp((a[0] + d[0]) / 2, 0, width);
    const x1 = clamp((b[0] + c[0]) / 2, 0, width);
    const y0 = clamp((a[1] + b[1]) / 2, 0, height);
    const y1 = clamp((d[1] + c[1]) / 2, 0, height);
    return { x: x0 / width, y: y0 / height, w: (x1 - x0) / width, h: (y1 - y0) / height };
  },

  /* Square up: the photo's corners for the wall (Wall.corners) that make the screens found in it come out as
     upright rectangles: a turn and a keystone each way, fitted so each screen's top and bottom edges end up
     level and its sides plumb, around all the screens with a little room. `quads` in fractions of the photo,
     `photoW` × `photoH` its size. → corners, or null with fewer than two screens */
  squareUp(quads, photoW, photoH, room = 0.06) {
    if (quads.length < 2) return null;
    const px = quads.map((quad) => quad.map(([x, y]) => [x * photoW, y * photoH]));
    const all = px.flat();
    const x0 = Math.min(...all.map((p) => p[0]));
    const x1 = Math.max(...all.map((p) => p[0]));
    const y0 = Math.min(...all.map((p) => p[1]));
    const y1 = Math.max(...all.map((p) => p[1]));
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const hw = ((x1 - x0) / 2) * (1 + room * 2);
    const hh = ((y1 - y0) / 2) * (1 + room * 2);
    // turn (radians), top-vs-bottom width (kx) and left-vs-right height (ky) → the quad in the photo
    const quadFor = ([turn, kx, ky]) => {
      const raw = [
        [-hw * (1 + kx), -hh * (1 + ky)],
        [hw * (1 + kx), -hh * (1 - ky)],
        [hw * (1 - kx), hh * (1 - ky)],
        [-hw * (1 - kx), hh * (1 + ky)],
      ];
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      return raw.map(([x, y]) => [cx + x * cos - y * sin, cy + x * sin + y * cos]);
    };
    const square = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    const cost = (params) => {
      const map = this.homography(quadFor(params), square);
      let sum = 0;
      for (const quad of px) {
        const [a, b, c, d] = quad.map(([x, y]) => map(x, y));
        const w = Math.abs(b[0] - a[0]) + Math.abs(c[0] - d[0]) || 1e-6;
        const h = Math.abs(d[1] - a[1]) + Math.abs(c[1] - b[1]) || 1e-6;
        sum +=
          ((a[1] - b[1]) ** 2 + (d[1] - c[1]) ** 2) / h ** 2 +
          ((a[0] - d[0]) ** 2 + (b[0] - c[0]) ** 2) / w ** 2;
      }
      return sum;
    };
    let best = [0, 0, 0];
    let bestCost = cost(best);
    for (const step of [0.08, 0.04, 0.02, 0.01, 0.005, 0.0025, 0.001]) {
      let improved = true;
      while (improved) {
        improved = false;
        for (let k = 0; k < 3; k++)
          for (const sign of [-1, 1]) {
            const next = [...best];
            next[k] += sign * step;
            if (Math.abs(next[1]) > 0.5 || Math.abs(next[2]) > 0.5 || Math.abs(next[0]) > 0.5) continue;
            const value = cost(next);
            if (value < bestCost - 1e-12) {
              best = next;
              bestCost = value;
              improved = true;
            }
          }
      }
    }
    // the screens found may not be all of them: take in the whole photo, so the rest can be found or drawn
    return this.coverPhoto(quadFor(best), photoW, photoH);
  },

  /* Corners for the wall (fractions of the photo) from `quad`, a straightened rectangle in photo pixels, widened
     the same way to take in the whole photo (at most 30% more each way). */
  coverPhoto(quad, photoW, photoH) {
    const square = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    const toSquare = this.homography(quad, square);
    const toPhoto = this.homography(square, quad);
    const ends = [
      [0, 0],
      [photoW, 0],
      [photoW, photoH],
      [0, photoH],
    ].map(([x, y]) => toSquare(x, y));
    const u0 = clamp(Math.min(...ends.map((p) => p[0])), -0.3, 0);
    const u1 = clamp(Math.max(...ends.map((p) => p[0])), 1, 1.3);
    const v0 = clamp(Math.min(...ends.map((p) => p[1])), -0.3, 0);
    const v1 = clamp(Math.max(...ends.map((p) => p[1])), 1, 1.3);
    return [
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
    ].map(([u, v]) => {
      const [x, y] = toPhoto(u, v);
      return [x / photoW, y / photoH];
    });
  },

  /* Straight edges in an image: runs of strong brightness change that keep one direction (cabinet sides, bezels,
     shelf lines), grown pixel by pixel and kept where they're long and thin. Only edges within 30° of level or
     plumb are kept. → [{ a: [x, y], b: [x, y], length, plumb (true: up-and-down) }] in pixels of the image */
  edges(image, size = 800) {
    const { lum, width, height } = this.brightness(image, size);
    const total = width * height;
    const mag = new Float32Array(total);
    const dir = new Float32Array(total); // the edge's own direction (along it), 0…π
    for (let y = 1; y < height - 1; y++)
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        const gx =
          lum[i - width + 1] +
          2 * lum[i + 1] +
          lum[i + width + 1] -
          lum[i - width - 1] -
          2 * lum[i - 1] -
          lum[i + width - 1];
        const gy =
          lum[i + width - 1] +
          2 * lum[i + width] +
          lum[i + width + 1] -
          lum[i - width - 1] -
          2 * lum[i - width] -
          lum[i - width + 1];
        mag[i] = Math.hypot(gx, gy);
        let a = Math.atan2(gy, gx) + Math.PI / 2;
        if (a < 0) a += Math.PI;
        if (a >= Math.PI) a -= Math.PI;
        dir[i] = a;
      }
    const sorted = Float32Array.from(mag).sort();
    const threshold = Math.max(24, sorted[Math.floor(total * 0.85)]);
    const used = new Uint8Array(total);
    const order = [];
    for (let i = 0; i < total; i++) if (mag[i] >= threshold) order.push(i);
    order.sort((p, q) => mag[q] - mag[p]);
    const tolerance = Math.PI / 10; // 18°
    const minLength = Math.max(12, Math.min(width, height) * 0.04);
    const found = [];
    const region = [];
    const angleOff = (a, b) => {
      const d = Math.abs(a - b) % Math.PI;
      return Math.min(d, Math.PI - d);
    };
    for (const seed of order) {
      if (used[seed]) continue;
      region.length = 0;
      region.push(seed);
      used[seed] = 1;
      // the region's direction: the mean of doubled angles, so 1° and 179° agree
      let sx = Math.cos(2 * dir[seed]);
      let sy = Math.sin(2 * dir[seed]);
      let angle = dir[seed];
      for (let k = 0; k < region.length; k++) {
        const i = region[k];
        const x = i % width;
        const y = (i - x) / width;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 1 || ny < 1 || nx >= width - 1 || ny >= height - 1) continue;
            const n = ny * width + nx;
            if (used[n] || mag[n] < threshold || angleOff(dir[n], angle) > tolerance) continue;
            used[n] = 1;
            region.push(n);
            sx += Math.cos(2 * dir[n]);
            sy += Math.sin(2 * dir[n]);
            angle = Math.atan2(sy, sx) / 2;
            if (angle < 0) angle += Math.PI;
          }
      }
      if (region.length < minLength) continue;
      // fit a line through the region (principal axis) and measure it
      let mx = 0;
      let my = 0;
      for (const i of region) {
        mx += i % width;
        my += Math.floor(i / width);
      }
      mx /= region.length;
      my /= region.length;
      let xx = 0;
      let xy = 0;
      let yy = 0;
      for (const i of region) {
        const dx = (i % width) - mx;
        const dy = Math.floor(i / width) - my;
        xx += dx * dx;
        xy += dx * dy;
        yy += dy * dy;
      }
      const theta = Math.atan2(2 * xy, xx - yy) / 2;
      const ux = Math.cos(theta);
      const uy = Math.sin(theta);
      let lo = Infinity;
      let hi = -Infinity;
      let spread = 0;
      for (const i of region) {
        const dx = (i % width) - mx;
        const dy = Math.floor(i / width) - my;
        const t = dx * ux + dy * uy;
        lo = Math.min(lo, t);
        hi = Math.max(hi, t);
        spread += (dy * ux - dx * uy) ** 2;
      }
      const length = hi - lo;
      if (length < minLength || Math.sqrt(spread / region.length) > 1.6) continue;
      const tilt = Math.abs(Math.atan2(uy, ux)); // 0 … π from level
      const level = Math.min(tilt, Math.PI - tilt);
      const plumb = Math.abs(tilt - Math.PI / 2);
      if (Math.min(level, plumb) > Math.PI / 6) continue;
      const scale = image.width / width;
      found.push({
        a: [(mx + ux * lo) * scale, (my + uy * lo) * scale],
        b: [(mx + ux * hi) * scale, (my + uy * hi) * scale],
        length: length * scale,
        plumb: plumb < level,
      });
    }
    return found;
  },

  /* Where the stack is: round the screens found (findScreens), with room for the cabinets round them.
     → { x, y, w, h } in fractions of the image, or null with fewer than two */
  stackArea(found, room = 0.12) {
    if (found.length < 2) return null;
    const points = found.flatMap((s) => s.quad);
    const x0 = Math.min(...points.map((p) => p[0]));
    const x1 = Math.max(...points.map((p) => p[0]));
    const y0 = Math.min(...points.map((p) => p[1]));
    const y1 = Math.max(...points.map((p) => p[1]));
    const dx = (x1 - x0) * room;
    const dy = (y1 - y0) * room;
    return { x: x0 - dx, y: y0 - dy, w: x1 - x0 + dx * 2, h: y1 - y0 + dy * 2 };
  },

  /* Square up from straight edges (works whether the screens are lit or not): the photo's corners for the wall
     that make the edges found in it run level or plumb, as many as possible: a turn and a keystone each way,
     fitted so the long edges count most and the odd edge that isn't level or plumb in the room (a floor line
     seen at an angle) gives way. Upright lines anywhere in the room are upright in the world, so they all count;
     level ones only where they lie on the stack (`area`: { x, y, w, h } in fractions of the photo, round the
     screens found), as a level line on another wall or the floor runs off in another direction. The picture
     takes in the whole photo, at most 30% more each way. → corners, or null with too few edges */
  upright(image, area = null) {
    const photoW = image.width;
    const photoH = image.height;
    const inside = (line) => {
      if (line.plumb || !area) return true;
      const x = (line.a[0] + line.b[0]) / 2 / photoW;
      const y = (line.a[1] + line.b[1]) / 2 / photoH;
      return x >= area.x && y >= area.y && x <= area.x + area.w && y <= area.y + area.h;
    };
    const lines = this.edges(image).filter(inside);
    if (lines.filter((l) => l.plumb).length < 2 || lines.filter((l) => !l.plumb).length < 2) return null;
    const cx = photoW / 2;
    const cy = photoH / 2;
    const hw = photoW / 2;
    const hh = photoH / 2;
    const quadFor = ([turn, kx, ky]) => {
      const raw = [
        [-hw * (1 + kx), -hh * (1 + ky)],
        [hw * (1 + kx), -hh * (1 - ky)],
        [hw * (1 - kx), hh * (1 - ky)],
        [-hw * (1 - kx), hh * (1 + ky)],
      ];
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      return raw.map(([x, y]) => [cx + x * cos - y * sin, cy + x * sin + y * cos]);
    };
    const square = [
      [0, 0],
      [photoW, 0],
      [photoW, photoH],
      [0, photoH],
    ];
    const soft = (3 * Math.PI) / 180; // past about 3° off, an edge counts less and less
    const cost = (params) => {
      const map = this.homography(quadFor(params), square);
      let sum = 0;
      for (const line of lines) {
        const a = map(line.a[0], line.a[1]);
        const b = map(line.b[0], line.b[1]);
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const off = line.plumb
          ? Math.atan2(Math.abs(dx), Math.abs(dy))
          : Math.atan2(Math.abs(dy), Math.abs(dx));
        sum += (line.length * off * off) / (off * off + soft * soft);
      }
      return sum;
    };
    // a coarse look round first (a strong keystone is far from straight), then smaller steps
    let best = [0, 0, 0];
    let bestCost = cost(best);
    for (let kx = -0.4; kx <= 0.4001; kx += 0.1)
      for (let ky = -0.4; ky <= 0.4001; ky += 0.1)
        for (let turn = -0.2; turn <= 0.2001; turn += 0.05) {
          const value = cost([turn, kx, ky]);
          if (value < bestCost) {
            best = [turn, kx, ky];
            bestCost = value;
          }
        }
    for (const step of [0.04, 0.02, 0.01, 0.005, 0.0025, 0.001]) {
      let improved = true;
      while (improved) {
        improved = false;
        for (let k = 0; k < 3; k++)
          for (const sign of [-1, 1]) {
            const next = [...best];
            next[k] += sign * step;
            if (Math.abs(next[0]) > 0.5 || Math.abs(next[1]) > 0.6 || Math.abs(next[2]) > 0.6) continue;
            const value = cost(next);
            if (value < bestCost - 1e-9) {
              best = next;
              bestCost = value;
              improved = true;
            }
          }
      }
    }
    return this.coverPhoto(quadFor(best), photoW, photoH);
  },

  /* Square up a photo: from its straight edges (the stack's outline, cabinet sides and shelf lines, lit or not),
     or from the screens found in it when there are too few edges. → corners, or null */
  squareUpPhoto(photo) {
    const found = this.findScreens(photo);
    return (
      this.upright(photo, this.stackArea(found)) ||
      this.squareUp(
        found.map((s) => s.quad),
        photo.width,
        photo.height
      )
    );
  },

  /* One click: square the photo up (squareUpPhoto; straight already: left as it is), then find the
     screens again in the straightened picture and put a box on each, numbered in reading order. Replaces the
     wall's corners, shape and screens. → how many screens were found */
  detect(wall, cellCount, { straighten = true } = {}) {
    const photo = this.photo(wall);
    if (!photo) return 0;
    if (straighten) {
      const corners = this.squareUpPhoto(photo);
      if (corners) {
        wall.corners = corners;
        wall.aspect = this.quadAspect(corners, photo.width, photo.height);
      }
    }
    const picture = this.picture(wall);
    // screens can be missed at one size and framing and found at another: look in the straightened picture,
    // then closer in on the stack, then take any the photo itself showed (carried into wall space)
    const boxes = this.findScreens(picture).map((s) => s.box);
    const add = (more) => {
      for (const box of more) {
        const overlaps = boxes.some((b) => {
          const ix = Math.max(0, Math.min(box.x + box.w, b.x + b.w) - Math.max(box.x, b.x));
          const iy = Math.max(0, Math.min(box.y + box.h, b.y + b.h) - Math.max(box.y, b.y));
          return (ix * iy) / Math.min(box.w * box.h, b.w * b.h) > 0.3;
        });
        if (!overlaps && box.w > 0.005 && box.h > 0.005) boxes.push(box);
      }
    };
    const toWall = this.homography(
      wall.corners || [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]
    );
    const fromPhoto = this.findScreens(photo).map((s) =>
      this.quadBox(
        s.quad.map(([x, y]) => toWall(x, y)),
        1,
        1
      )
    );
    const area = this.stackArea(
      [...boxes, ...fromPhoto].map((b) => ({
        quad: [
          [b.x, b.y],
          [b.x + b.w, b.y + b.h],
        ],
      })),
      0.15
    );
    if (area) {
      const x0 = clamp(area.x, 0, 1);
      const y0 = clamp(area.y, 0, 1);
      const w = clamp(area.x + area.w, 0, 1) - x0;
      const h = clamp(area.y + area.h, 0, 1) - y0;
      if (w > 0.05 && h > 0.05 && w * h < 0.8) {
        const crop = new OffscreenCanvas(
          Math.max(8, Math.round(w * picture.width)),
          Math.max(8, Math.round(h * picture.height))
        );
        crop.getContext('2d').drawImage(picture, -x0 * picture.width, -y0 * picture.height);
        add(
          this.findScreens(crop).map(({ box: b }) => ({
            x: x0 + b.x * w,
            y: y0 + b.y * h,
            w: b.w * w,
            h: b.h * h,
          }))
        );
      }
    }
    add(fromPhoto);
    if (!boxes.length) return 0;
    wall.screens = boxes.map((box) => ({ id: uid('s'), label: '', cell: -1, ...box, rotate: 0 }));
    this.number(wall, cellCount);
    return boxes.length;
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
