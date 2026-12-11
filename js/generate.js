/* generate.js: test cards made in the app: a film-leader countdown, colour bars, a solid colour, TV snow, a
 * text card and an alignment grid, each a short seamless loop written as an MP4 and added to the library's
 * "Generated" folder, so it plays and renders like any clip (placeholders while the real footage isn't there).
 *
 * Defines: CARDS, GeneratedStore, Generator
 *
 * Generator.make(recipe) draws the card frame by frame into an OffscreenCanvas and encodes it with Mediabunny
 * (H.264, in memory). The files are kept in IndexedDB (GeneratedStore, keyed by their path) and added back to
 * the library at start-up (Generator.restore: loop files from the loop finder, kept here too, with them); taking one out of the library forgets it there too. A card's
 * drawing is a function of its frame number alone, so its last frame leads into its first.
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
};

/* The generated files, kept in this browser (IndexedDB) so they're there next time: { key: path, blob, recipe } */
const GeneratedStore = {
  NAME: 'videoarray-generated',
  STORE: 'cards',
  opening: null,

  open() {
    if (!this.opening)
      this.opening = new Promise((resolve, reject) => {
        const request = indexedDB.open(this.NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(this.STORE, { keyPath: 'key' });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch((error) => {
        this.opening = null;
        throw error;
      });
    return this.opening;
  },

  async run(mode, use) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.STORE, mode);
      const request = use(transaction.objectStore(this.STORE));
      transaction.oncomplete = () => resolve(request ? request.result : undefined);
      transaction.onerror = () => reject(transaction.error);
    });
  },

  all() {
    return this.run('readonly', (store) => store.getAll());
  },
  put(record) {
    return this.run('readwrite', (store) => store.put(record));
  },
  remove(key) {
    return this.run('readwrite', (store) => store.delete(key));
  },
};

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
        : recipe.kind === 'text'
          ? `-${String(recipe.text || '')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '')
              .slice(0, 24)}`
          : '';
    return `${recipe.kind}${extra}-${recipe.seconds}s.mp4`;
  },

  /* Draw and encode a card → File. recipe: { kind, seconds, colour?, text? } */
  async make(recipe, progress = () => {}) {
    const [, draw] = CARDS[recipe.kind];
    const w = this.WIDTH;
    const h = this.HEIGHT;
    const fps = this.FPS;
    // the countdown counts whole cycles of 4, so it loops
    const seconds =
      recipe.kind === 'countdown' ? Math.max(4, Math.round(recipe.seconds / 4) * 4) : recipe.seconds;
    const frames = Math.round(seconds * fps);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    const codec = await Mediabunny.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], {
      width: w,
      height: h,
    });
    if (!codec) throw new Error("This browser can't encode video");
    const target = new Mediabunny.BufferTarget();
    const output = new Mediabunny.Output({
      format: new Mediabunny.Mp4OutputFormat({ fastStart: 'in-memory' }),
      target,
    });
    const source = new Mediabunny.CanvasSource(canvas, {
      codec,
      bitrate: Mediabunny.QUALITY_HIGH,
      keyFrameInterval: 1,
    });
    output.addVideoTrack(source, { frameRate: fps });
    await output.start();
    for (let frame = 0; frame < frames; frame++) {
      ctx.save();
      draw(ctx, w, h, frame, frames, fps, recipe);
      ctx.restore();
      await source.add(frame / fps, 1 / fps);
      if (frame % 10 === 0) progress(frame / frames);
    }
    source.close();
    await output.finalize();
    const name = this.fileName({ ...recipe, seconds });
    return new File([target.buffer], name, { type: 'video/mp4' });
  },

  /* Make a card, keep it, and add it to the library → its clip id */
  async add(recipe, progress) {
    const file = await this.make(recipe, progress);
    const path = `${this.FOLDER}/${file.name}`;
    GeneratedStore.put({ key: path, blob: file, recipe }).catch((error) =>
      console.warn('Could not keep the card', error)
    );
    Library.add([{ file, path }]);
    return path;
  },

  /* Start-up: the cards made before go back into the library. */
  async restore() {
    try {
      const records = await GeneratedStore.all();
      if (!records.length) return;
      Library.add(
        records.map((record) => ({
          file: new File([record.blob], record.key.split('/').pop(), { type: 'video/mp4' }),
          path: record.key,
        }))
      );
    } catch (error) {
      console.warn('Could not read the generated cards', error);
    }
  },

  /* A generated clip (or a loop made by the loop finder, kept in the same store) left the library: forget its
     file too. */
  forget(clipIds) {
    for (const id of clipIds)
      if (id.startsWith(`${this.FOLDER}/`) || id.startsWith(`${LoopFinder.FOLDER}/`))
        GeneratedStore.remove(id).catch(() => {});
  },
};
