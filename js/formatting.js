/* formatting.js: Formatting: makes new clips of the files picked in the Library (any clip, picture or GIF), with
 * the background turned black, the picture widened to 16:9, or both. The files themselves stay as they are: each
 * new MP4 joins the library's Formatted folder and is kept in this browser like a test card (Generator.keep).
 *
 * Defines: Formatter
 *
 * settings: { black, tolerance, holes, wide, height }.
 * black: a frame's background is cleared in steps (clear). Its colour is read once, from the edge of the first
 * frame (background); what's within `tolerance` of it and connected to the frame's edge goes, so the same colour
 * inside the subject stays; `holes` also takes enclosed patches of exactly that colour (between an arm and a
 * body). The one or two pixels round the subject hold some of the old background: each is un-mixed against the
 * subject's own colour just inside it (unmix), so no light rim is left on black. A picture that is already cut
 * out (transparent round it) needs none of this and is laid over black; transparent bars beside a picture with a
 * background of its own don't count as that (picture). Only for an even background: this doesn't find a subject in a real scene.
 * wide: the picture keeps its height and black is added at the sides (place).
 *
 * Reading: ImageDecoder for pictures (each frame's own timing is kept), Mediabunny for videos (without the sound,
 * which the app never plays).
 */
'use strict';

const Formatter = {
  FOLDER: 'Formatted',
  PICTURES: {
    gif: 'image/gif',
    webp: 'image/webp',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    bmp: 'image/bmp',
    avif: 'image/avif',
  },
  STILL: 4, //     seconds a single picture lasts
  FRAME: 0.1, //   seconds a frame lasts when the file doesn't say, as browsers play it
  EXACT: 6, //     how close (of 255) an enclosed patch must be to the background's colour to be a hole
  HOLE: 0.0002, // the smallest hole, as a share of the picture
  BITRATE: 10e6, // the least a new clip gets, bits a second
  MAX_SIDE: 3840,

  extension(name) {
    return name.split('.').pop().toLowerCase();
  },

  /* a picked file by its id: a clip or an image that has been read, or null */
  item(id) {
    const item = Media.clip(id) || Images.image(id);
    return item && (item.status === 'ready' || item.proxyOnly) ? item : null;
  },

  /* Open a clip or an image → { width, height, duration, at(seconds), frames(), close() }. at() gives one frame,
     frames() each in turn, as { draw(ctx), time, duration, close() }; close each one. */
  open(item) {
    const extension = this.extension(item.name);
    if (extension === 'svg') return this.openBitmap(item.bitmap);
    if (extension in this.PICTURES) return this.openPicture(item.file, this.PICTURES[extension]);
    return this.openVideo(LoopFinder.fileFor(item).file);
  },

  /* an SVG, drawn once by the image library */
  openBitmap(bitmap) {
    const frame = {
      draw: (ctx) => ctx.drawImage(bitmap, 0, 0),
      time: 0,
      duration: this.STILL,
      close: () => {},
    };
    return {
      width: bitmap.width,
      height: bitmap.height,
      duration: this.STILL,
      at: async () => frame,
      frames: async function* () {
        yield frame;
      },
      close: () => {},
    };
  },

  async openPicture(file, type) {
    const decoder = new ImageDecoder({
      data: await file.arrayBuffer(),
      type,
    });
    try {
      await decoder.tracks.ready;
      await decoder.completed; // the whole file read, so the frame count is final
      const count = decoder.tracks.selectedTrack.frameCount;
      const read = async (index) => {
        const { image } = await decoder.decode({ frameIndex: index });
        const lasts = count === 1 ? this.STILL : image.duration ? image.duration / 1e6 : this.FRAME;
        return {
          draw: (ctx) => ctx.drawImage(image, 0, 0),
          width: image.displayWidth,
          height: image.displayHeight,
          duration: lasts,
          close: () => image.close(),
        };
      };
      // the frames' start times: only decoding tells how long each lasts
      const starts = [0];
      let size = null;
      for (let i = 0; i < count; i++) {
        const frame = await read(i);
        size ||= { width: frame.width, height: frame.height };
        starts.push(starts[i] + frame.duration);
        frame.close();
      }
      const one = async (index) => Object.assign(await read(index), { time: starts[index] });
      return {
        ...size,
        duration: starts[count],
        at: (seconds) => {
          let index = count - 1;
          while (index > 0 && starts[index] > seconds) index--;
          return one(index);
        },
        frames: async function* () {
          for (let i = 0; i < count; i++) yield await one(i);
        },
        close: () => decoder.close(),
      };
    } catch (error) {
      decoder.close();
      throw error;
    }
  },

  async openVideo(file) {
    const input = new Mediabunny.Input({
      source: new Mediabunny.BlobSource(file),
      formats: Mediabunny.ALL_FORMATS,
    });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error('No video in this file');
      if (!(await track.canDecode())) throw new Error("Chrome can't decode this file");
      const first = await track.getFirstTimestamp();
      const [width, height] = [track.displayWidth, track.displayHeight];
      const sink = new Mediabunny.VideoSampleSink(track);
      const wrap = (sample) => ({
        draw: (ctx) => sample.draw(ctx, 0, 0, width, height),
        time: Math.max(0, sample.timestamp - first),
        duration: sample.duration || 1 / 30,
        close: () => sample.close(),
      });
      return {
        width,
        height,
        duration: (await track.computeDuration()) - first,
        at: async (seconds) => {
          const sample = await sink.getSample(first + seconds);
          if (!sample) throw new Error('No frame there');
          return wrap(sample);
        },
        frames: async function* () {
          for await (const sample of sink.samples()) yield wrap(sample);
        },
        close: () => input.dispose(),
      };
    } catch (error) {
      input.dispose();
      throw error;
    }
  },

  /* The part of a frame that holds the picture: all of it, or without the transparent bars some GIFs have at the
     sides (or above and below, or all round) → { x0, y0, x1, y1 } (inclusive), or null for a picture that is
     itself cut out: what's opaque isn't a rectangle, or is a small one with nothing round it. */
  picture({ data, width, height }) {
    const opaque = (x, y) => data[(y * width + x) * 4 + 3] > 127;
    let [x0, y0, x1, y1] = [width, height, -1, -1];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (opaque(x, y)) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          y1 = y;
        }
    if (x1 < 0) return null;
    const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
    if (w < width && h < height && w * h < (width * height) / 2) return null;
    let solid = 0;
    for (let x = x0; x <= x1; x++) solid += opaque(x, y0) + opaque(x, y1);
    for (let y = y0; y <= y1; y++) solid += opaque(x0, y) + opaque(x1, y);
    return solid > (w + h) * 2 * 0.9 ? { x0, y0, x1, y1 } : null;
  },

  /* The background of a frame's pixels (RGBA), from the ones round the picture's edge → { colour: [r, g, b],
     share }: the commonest colour there and the share of the edge close to it (low: not a plain background).
     colour is null for a picture that is already cut out (transparent round it). */
  background(image) {
    const { data, width } = image;
    const box = this.picture(image);
    if (!box) return { colour: null, share: 1 };
    const edge = [];
    for (let x = box.x0; x <= box.x1; x++) edge.push(box.y0 * width + x, box.y1 * width + x);
    for (let y = box.y0 + 1; y < box.y1; y++) edge.push(y * width + box.x0, y * width + box.x1);
    const solid = edge.filter((i) => data[i * 4 + 3] > 127);
    const bins = new Map(); // colours to the nearest 16 → how many
    for (const i of solid) {
      const key = ((data[i * 4] >> 4) << 8) | ((data[i * 4 + 1] >> 4) << 4) | (data[i * 4 + 2] >> 4);
      bins.set(key, (bins.get(key) || 0) + 1);
    }
    const [top] = [...bins].sort((a, b) => b[1] - a[1])[0];
    let near = [(top >> 8) * 16 + 8, ((top >> 4) & 15) * 16 + 8, (top & 15) * 16 + 8];
    const close = (reach) =>
      solid.filter((i) => near.every((value, c) => Math.abs(data[i * 4 + c] - value) <= reach));
    const group = close(12);
    near = near.map((_, c) => {
      const values = group.map((i) => data[i * 4 + c]).sort((a, b) => a - b);
      return values[values.length >> 1];
    });
    return { colour: near, share: close(24).length / edge.length };
  },

  /* Clear the background of a frame's pixels, in place: black where it was. tolerance 0–100 (% of full scale). */
  clear({ data, width, height }, colour, { tolerance, holes }) {
    const size = width * height;
    if (!this.work || this.work.far.length !== size)
      this.work = { far: new Uint8Array(size), depth: new Uint8Array(size), stack: new Int32Array(size) };
    const { far, depth, stack } = this.work;
    const [r, g, b] = colour;
    // how far each pixel is from the background's colour, its furthest channel (a transparent one is background)
    for (let i = 0, p = 0; i < size; i++, p += 4)
      far[i] =
        data[p + 3] < 128
          ? 0
          : Math.max(Math.abs(data[p] - r), Math.abs(data[p + 1] - g), Math.abs(data[p + 2] - b));
    // depth: 0 not looked at yet, BACK background, 1 and 2 the subject's first and second pixel in, KEPT the rest
    const BACK = 255;
    const KEPT = 3;
    depth.fill(0);
    const reach = (tolerance / 100) * 255;
    /* mark all that's joined to the pixels stacked and no further than `limit` from the colour → how many */
    const flood = (count, limit, mark) => {
      let done = 0;
      const visit = (i) => {
        if (depth[i] || far[i] > limit) return;
        depth[i] = mark;
        stack[count++] = i;
      };
      while (done < count) {
        const i = stack[done++];
        const x = i % width;
        if (x > 0) visit(i - 1);
        if (x < width - 1) visit(i + 1);
        if (i >= width) visit(i - width);
        if (i < size - width) visit(i + width);
      }
      return count;
    };
    let count = 0;
    const seed = (i) => {
      if (depth[i] || far[i] > reach) return;
      depth[i] = BACK;
      stack[count++] = i;
    };
    for (let x = 0; x < width; x++) {
      seed(x);
      seed(size - width + x);
    }
    for (let y = 0; y < height; y++) {
      seed(y * width);
      seed(y * width + width - 1);
    }
    flood(count, reach, BACK);
    if (holes) {
      const exact = Math.min(this.EXACT, reach);
      const smallest = Math.max(12, size * this.HOLE);
      for (let i = 0; i < size; i++) {
        if (depth[i] || far[i] > exact) continue;
        depth[i] = BACK;
        stack[0] = i;
        const found = flood(1, exact, BACK);
        if (found < smallest) for (let k = 0; k < found; k++) depth[stack[k]] = KEPT; // a highlight, not a hole
      }
    }
    // the subject's rim: one pixel in from the background, then two
    const beside = (i, mark) => {
      const x = i % width;
      return (
        (x > 0 && depth[i - 1] === mark) ||
        (x < width - 1 && depth[i + 1] === mark) ||
        (i >= width && depth[i - width] === mark) ||
        (i < size - width && depth[i + width] === mark)
      );
    };
    for (let i = 0; i < size; i++) if (depth[i] !== BACK) depth[i] = beside(i, BACK) ? 1 : KEPT;
    for (let i = 0; i < size; i++) if (depth[i] === KEPT && beside(i, 1)) depth[i] = 2;
    this.unmix(data, width, height, colour);
    for (let i = 0, p = 0; i < size; i++, p += 4) {
      if (depth[i] === BACK) data[p] = data[p + 1] = data[p + 2] = 0;
      data[p + 3] = 255;
    }
  },

  /* A rim pixel is part subject, part background: seen = a × subject + (1 − a) × background. With the subject's
     colour taken from the pixels further in, a is how far the pixel has come from the background towards it, and
     taking the background's part away leaves a × subject, the pixel as it looks on black. */
  unmix(data, width, height, colour) {
    const { far, depth, stack } = this.work;
    let rim = 0;
    for (let i = 0; i < width * height; i++) if (depth[i] === 1 || depth[i] === 2) stack[rim++] = i;
    for (let k = 0; k < rim; k++) {
      const i = stack[k];
      const x = i % width;
      const y = (i - x) / width;
      const own = depth[i];
      const reach = 3 - own; // the first pixel looks two in, the second one
      let sum = 0;
      let weight = 0;
      for (let v = Math.max(0, y - reach); v <= Math.min(height - 1, y + reach); v++)
        for (let u = Math.max(0, x - reach); u <= Math.min(width - 1, x + reach); u++) {
          const j = v * width + u;
          if (depth[j] !== 3) continue;
          sum += far[j];
          weight++;
        }
      // a strand too thin to have an inside: its strongest pixel nearby stands for it
      let inside = weight ? sum / weight : 0;
      if (!weight)
        for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++)
          for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++)
            if (depth[v * width + u] !== 255) inside = Math.max(inside, far[v * width + u]);
      const a = inside ? Math.min(1, far[i] / inside) : 1;
      for (let c = 0; c < 3; c++) data[i * 4 + c] = data[i * 4 + c] - (1 - a) * colour[c]; // (clamps itself)
    }
  },

  /* Where a picture goes in its frame. wide: a 16:9 frame, the picture as tall as it with black at the sides (one
     wider than 16:9 as wide as the frame, black above and below); else a frame of the picture's own shape.
     wanted: the frame's height, 0 for the picture's own. Even sizes, for the encoder. */
  place(width, height, { wide = true, height: wanted = 0 } = {}) {
    const even = (value) => Math.max(16, Math.round(value / 2) * 2);
    const aspect = wide ? 16 / 9 : width / height;
    const tallest = Math.min(this.MAX_SIDE, this.MAX_SIDE / aspect);
    const h = even(Math.min(wanted || Math.max(height, width / aspect), tallest));
    const w = even(h * aspect);
    if (!wide) return { w, h, x: 0, y: 0, dw: w, dh: h };
    const fit = Math.min(w / width, h / height);
    const [dw, dh] = [Math.round(width * fit), Math.round(height * fit)];
    return { w, h, x: Math.round((w - dw) / 2), y: Math.round((h - dh) / 2), dw, dh };
  },

  /* A painter for an open file: paint(frame, ctx, place) draws one frame, cleared, at its place on black.
     `painter.share`: how much of the first frame's edge is the background's colour. */
  async painter(open, settings) {
    const canvas = new OffscreenCanvas(open.width, open.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: settings.black });
    const draw = (frame) => {
      ctx.clearRect(0, 0, open.width, open.height);
      frame.draw(ctx);
    };
    const pixels = () => ctx.getImageData(0, 0, open.width, open.height);
    let colour = null;
    let share = 1;
    if (settings.black) {
      const first = await open.at(0);
      draw(first);
      first.close();
      ({ colour, share } = this.background(pixels()));
    }
    return {
      share,
      paint: (frame, out, place) => {
        draw(frame);
        if (colour) {
          const image = pixels();
          this.clear(image, colour, settings);
          ctx.putImageData(image, 0, 0);
        }
        out.fillStyle = '#000';
        out.fillRect(0, 0, out.canvas.width, out.canvas.height);
        out.imageSmoothingQuality = 'high';
        out.drawImage(canvas, place.x, place.y, place.dw, place.dh);
      },
    };
  },

  /* A clip or an image → its new clip, an MP4 File; null when `run.cancel` was set meanwhile. */
  async make(item, settings, progress = () => {}, run = {}) {
    const open = await this.open(item);
    try {
      const painter = await this.painter(open, settings);
      const place = this.place(open.width, open.height, settings);
      const canvas = new OffscreenCanvas(place.w, place.h);
      const ctx = canvas.getContext('2d');
      const codec = await Mediabunny.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], {
        width: place.w,
        height: place.h,
      });
      if (!codec) throw new Error("This browser can't encode video at this size");
      const target = new Mediabunny.BufferTarget();
      const output = new Mediabunny.Output({
        format: new Mediabunny.Mp4OutputFormat({ fastStart: 'in-memory' }),
        target,
      });
      const source = new Mediabunny.CanvasSource(canvas, {
        codec,
        // plenty: a GIF's dithered shading (dots) falls apart into blocks at an ordinary rate
        bitrate: Math.max(this.BITRATE, place.w * place.h * 8),
        keyFrameInterval: 1,
      });
      output.addVideoTrack(source);
      await output.start();
      for await (const frame of open.frames()) {
        painter.paint(frame, ctx, place);
        frame.close();
        if (run.cancel) {
          await output.cancel();
          return null;
        }
        await source.add(frame.time, frame.duration);
        progress(Math.min(1, frame.time / open.duration));
      }
      source.close();
      await output.finalize();
      const stem = item.name.replace(/\.[^.]*$/, '');
      const what = `${settings.black ? '-black' : ''}${settings.wide ? '-16x9' : ''}`;
      return new File([target.buffer], `${stem}${what}.mp4`, { type: 'video/mp4' });
    } finally {
      open.close();
    }
  },

  /* Make an item's new clip, keep it and add it to the library → its clip id, or null when cancelled */
  async add(item, settings, progress, run) {
    const made = await this.make(item, settings, progress, run);
    return made && Generator.keep(made, { kind: 'formatted', ...settings }, this.FOLDER);
  },
};
