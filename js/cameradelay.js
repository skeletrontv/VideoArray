/* cameradelay.js: a short memory of the cameras that need one: for showing them late, and for face clips.
 *
 * Defines: CameraMemory
 *
 * A recorder keeps the last seconds of one part of an input's picture as compressed video (WebCodecs; 10 s of
 * 1080p take about 10 MB, raw they'd take 900). Cameras showing the same part share one. A camera with a delay
 * (`camera.delay`, seconds) has a reader, which decodes that recording again, `delay` behind (source).
 *
 * All of it is driven by the input's frames (frame, from Cameras.follow): no timers. Until the memory reaches back
 * far enough, a reader holds its first picture. A camera off the screen is remembered for LINGER ms more, so swaps
 * to and from it don't start its delay afresh. A camera that only saves faces is recorded while a face is there.
 */
'use strict';

const CameraMemory = {
  MOST: 60, //          the longest delay, seconds
  LINGER: 60000,
  AHEAD: 250, //        ms of pictures decoded before they're due (a decoder may hold a few back)
  DECODED: 10, //       pictures decoded and waiting, at most
  KEY_EVERY: 1000, //   ms between key frames: where reading can start
  BITS: 0.13, //        bits a pixel
  CODECS: ['avc1.4d0028', 'avc1.42e028', 'vp8'],

  recorders: new Map(), // 'input|x,y,w,h' → see recorder
  readers: new Map(), //   camera id → see reader
  shown: new Set(), //     the cameras on screen,
  shownAt: new Map(), //   and when the others left it: camera id → ms
  problem: '',

  /* the cameras on screen now (Cameras.tend) → the inputs whose frames are wanted though nothing shows them */
  tend(shown) {
    const now = performance.now();
    for (const id of this.shown) if (!shown.has(id)) this.shownAt.set(id, now);
    this.shown = shown;
    const wanted = new Set(); // inputs
    const playing = new Set();
    for (const camera of Project.data.cameras) {
      if (shown.has(camera.id)) playing.add(camera.input);
      if (this.late(camera, now)) wanted.add(camera.input);
      else this.closeReader(camera.id);
    }
    // nothing plays these any more, so no frame of theirs will tidy them away
    for (const [key, { input }] of this.recorders)
      if (!wanted.has(input) && !playing.has(input)) this.closeRecorder(key);
    return wanted;
  },

  /* is this camera's delay being kept up? */
  late(camera, now = performance.now()) {
    if (!(camera.delay > 0)) return false;
    return this.shown.has(camera.id) || now - (this.shownAt.get(camera.id) ?? -Infinity) < this.LINGER;
  },

  /* The part of the input to record for a camera, as shares of it: its half or quarter, more only where an edge is
     moved out. Trimming inward so never starts the recording afresh. */
  area(camera) {
    const none = { left: 0, right: 0, top: 0, bottom: 0 };
    const part = Cameras.box({ part: camera.part, trim: none });
    const box = Cameras.box(camera);
    const out = (value) => Math.ceil(value * 20 - 0.001) / 20;
    const x = clamp(part.x - out(Math.max(0, part.x - box.x)), 0, 1);
    const y = clamp(part.y - out(Math.max(0, part.y - box.y)), 0, 1);
    const right = part.x + part.w + out(Math.max(0, box.x + box.w - part.x - part.w));
    const bottom = part.y + part.h + out(Math.max(0, box.y + box.h - part.y - part.h));
    return { x, y, w: clamp(right, 0, 1) - x, h: clamp(bottom, 0, 1) - y };
  },
  keyOf(camera) {
    const { x, y, w, h } = this.area(camera);
    return [camera.input, x.toFixed(2), y.toFixed(2), w.toFixed(2), h.toFixed(2)].join('|');
  },

  /* ── each frame ── */

  /* Input `id` has a new picture: record it for the cameras that need it, and move the late ones on. */
  frame(id, feed) {
    const now = performance.now();
    const wanted = new Map(); // recorder key → { camera, seconds to keep }
    for (const camera of Project.data.cameras) {
      if (camera.input !== id) continue;
      const late = this.late(camera, now);
      if (!late && this.readers.has(camera.id)) this.closeReader(camera.id);
      const seconds = Math.max(late ? camera.delay + 1 : 0, FaceClips.needs(camera, now));
      if (!seconds) continue;
      const key = this.keyOf(camera);
      const other = wanted.get(key);
      wanted.set(key, { camera, seconds: Math.max(seconds, other ? other.seconds : 0) });
    }
    let dropped = false;
    for (const [key, recorder] of this.recorders)
      if (recorder.input === id && !wanted.has(key)) {
        this.closeRecorder(key);
        dropped = true;
      }
    for (const [key, { camera, seconds }] of wanted) {
      const recorder = this.recorders.get(key) || this.open(key, camera);
      this.record(recorder, feed.video, now, seconds);
    }
    for (const camera of Project.data.cameras)
      if (camera.input === id && this.late(camera, now)) this.read(camera, now);
    if (dropped) Cameras.tend(); // its video may rest now
  },

  /* ── recording ── */

  /* a new recorder: { input, area, chunks: [{ chunk, at, key }], base: the number of chunks[0], config, encoder } */
  open(key, camera) {
    const recorder = { key, input: camera.input, area: this.area(camera), chunks: [], base: 0, frames: 0 };
    this.recorders.set(key, recorder);
    return recorder;
  },

  /* the encoder for pictures of w × h (found once: asking takes a moment, frames until then are let go) */
  async prepare(recorder, w, h) {
    recorder.preparing = true;
    recorder.size = [w, h];
    for (const codec of this.CODECS) {
      const config = {
        codec,
        width: w,
        height: h,
        framerate: 30,
        bitrate: Math.round(w * h * 30 * this.BITS),
        latencyMode: 'realtime',
      };
      const can = await VideoEncoder.isConfigSupported(config).catch(() => null);
      if (!can || !can.supported) continue;
      if (this.recorders.get(recorder.key) !== recorder) return;
      const encoder = new VideoEncoder({
        output: (chunk, meta) => {
          if (recorder.encoder !== encoder) return;
          if (meta && meta.decoderConfig)
            recorder.config = { ...meta.decoderConfig, optimizeForLatency: true };
          recorder.chunks.push({ chunk, at: chunk.timestamp / 1000, key: chunk.type === 'key' });
        },
        error: (error) => {
          if (recorder.encoder === encoder) this.fail(recorder, error);
        },
      });
      encoder.configure(config);
      recorder.encoder = encoder;
      recorder.preparing = false;
      this.problem = '';
      return;
    }
    this.fail(recorder, new Error("This browser can't record video at this size."));
  },

  /* no memory for it: its cameras show live, and the panel says why; tried again when it's next needed */
  fail(recorder, error) {
    console.warn('Camera memory:', error);
    recorder.failed = true;
    recorder.encoder = null;
    this.problem = errorText(error);
    Bus.emit('cameras');
  },

  record(recorder, video, now, seconds) {
    if (recorder.failed) return;
    const { area, chunks } = recorder;
    // whole pixel pairs: what video formats can be cut at
    const even = (value) => Math.round(value / 2) * 2;
    const x = even(area.x * video.videoWidth);
    const y = even(area.y * video.videoHeight);
    const width = Math.min(even(area.w * video.videoWidth), Math.floor((video.videoWidth - x) / 2) * 2);
    const height = Math.min(even(area.h * video.videoHeight), Math.floor((video.videoHeight - y) / 2) * 2);
    const size = recorder.size;
    if (size && (size[0] !== width || size[1] !== height)) {
      // the device changed its size: afresh
      this.closeRecorder(recorder.key);
      return;
    }
    recorder.frames++;
    if (!recorder.encoder) {
      if (!recorder.preparing) this.prepare(recorder, width, height);
      return;
    }
    // too slow for every frame: some are left out rather than piling up
    if (recorder.encoder.encodeQueueSize > 2 || (Preview.power >= 3 && recorder.frames % 2)) return;
    let whole;
    let part;
    try {
      const timestamp = Math.round(now * 1000);
      whole = new VideoFrame(video, { timestamp });
      part = this.cut(whole, { x, y, width, height }, timestamp);
      const keyFrame = !(now - recorder.keyAt < this.KEY_EVERY);
      if (keyFrame) recorder.keyAt = now;
      recorder.encoder.encode(part, { keyFrame });
    } catch (error) {
      this.fail(recorder, error);
    } finally {
      if (part) part.close();
      if (whole) whole.close();
    }
    // forget what nobody will ask for, up to a key frame
    const oldest = now - seconds * 1000;
    let cut = 0;
    for (let i = 1; i < chunks.length && chunks[i].at <= oldest; i++) if (chunks[i].key) cut = i;
    if (cut) {
      chunks.splice(0, cut);
      recorder.base += cut;
    }
  },

  /* a part of a frame as a frame: a view of the same pixels, or a copy where the browser can't */
  cut(frame, { x, y, width, height }, timestamp) {
    if (!this.copies)
      try {
        const visibleRect = { x, y, width, height };
        return new VideoFrame(frame, { timestamp, visibleRect, displayWidth: width, displayHeight: height });
      } catch {
        this.copies = new OffscreenCanvas(width, height);
      }
    const canvas = this.copies;
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    canvas.getContext('2d', { alpha: false }).drawImage(frame, x, y, width, height, 0, 0, width, height);
    return new VideoFrame(canvas, { timestamp });
  },
  copies: null,

  closeRecorder(key) {
    const recorder = this.recorders.get(key);
    if (!recorder) return;
    this.recorders.delete(key);
    if (recorder.encoder && recorder.encoder.state !== 'closed') recorder.encoder.close();
    recorder.encoder = null;
  },

  /* ── reading, some seconds late ── */

  /* Move camera's reader on to `delay` ago: { recorder, decoder, next: the number of the chunk to decode next,
     waiting: [VideoFrame], shown: VideoFrame, area: the part of the input `shown` is of } */
  read(camera, now) {
    const recorder = this.recorders.get(this.keyOf(camera));
    if (!recorder || !recorder.chunks.length || !recorder.config) return;
    let reader = this.readers.get(camera.id);
    if (!reader) this.readers.set(camera.id, (reader = { waiting: [], shown: null }));
    const { chunks, base } = recorder;
    const due = now - camera.delay * 1000;
    const fresh = reader.recorder !== recorder || !reader.decoder;
    const next = fresh ? null : chunks[reader.next - base];
    // start, or jump: the delay was made shorter, or what comes next is already forgotten
    if (fresh || reader.next < base || (next && next.at < due - this.KEY_EVERY * 1.5)) {
      let from = 0;
      for (let i = 1; i < chunks.length && chunks[i].at <= due; i++) if (chunks[i].key) from = i;
      if (fresh || from + base > reader.next || reader.next < base) {
        this.restart(reader, recorder);
        reader.next = base + from;
      }
    }
    const { decoder, waiting } = reader;
    if (decoder.state !== 'configured') return;
    while (waiting.length + decoder.decodeQueueSize < this.DECODED) {
      const chunk = chunks[reader.next - base];
      if (!chunk || (chunk.at > due + this.AHEAD && (reader.shown || decoder.decodeQueueSize))) break;
      decoder.decode(chunk.chunk);
      reader.next++;
    }
    // (the first picture is shown at once, and held till its time comes)
    while (waiting.length && (!reader.shown || waiting[0].timestamp / 1000 <= due)) {
      if (reader.shown) reader.shown.close();
      reader.shown = waiting.shift();
      reader.area = recorder.area;
    }
  },

  restart(reader, recorder) {
    for (const frame of reader.waiting) frame.close();
    reader.waiting = [];
    if (reader.decoder && reader.decoder.state !== 'closed') reader.decoder.close();
    reader.recorder = recorder;
    const { waiting } = reader;
    const decoder = (reader.decoder = new VideoDecoder({
      output: (frame) => {
        if (reader.decoder === decoder) waiting.push(frame);
        else frame.close();
      },
      error: (error) => {
        console.warn('Camera delay:', error);
        if (reader.decoder === decoder) reader.decoder = null; // opened again at the next frame
      },
    }));
    decoder.configure(recorder.config);
  },

  closeReader(id) {
    const reader = this.readers.get(id);
    if (!reader) return;
    this.readers.delete(id);
    if (reader.decoder && reader.decoder.state !== 'closed') reader.decoder.close();
    reader.decoder = null;
    for (const frame of reader.waiting) frame.close();
    if (reader.shown) reader.shown.close();
  },

  /* What a camera with a delay shows now → { image, width, height, area, at (ms) }; null: nothing yet; undefined: it
     can't be delayed here, so it's live. */
  source(camera) {
    const recorder = this.recorders.get(this.keyOf(camera));
    if (recorder && recorder.failed) return undefined;
    const reader = this.readers.get(camera.id);
    const image = reader && reader.shown;
    if (!image) return null;
    const { displayWidth: width, displayHeight: height, timestamp } = image;
    return { image, width, height, area: reader.area, at: timestamp / 1000 };
  },

  /* input `id` is closed */
  drop(id) {
    for (const [key, recorder] of this.recorders) if (recorder.input === id) this.closeRecorder(key);
    for (const camera of [...this.readers.keys()]) {
      const of = Cameras.find(Project.data, camera);
      if (!of || of.input === id) this.closeReader(camera);
    }
  },

  /* one line about a camera's delay ('' when there's nothing to say) */
  status(camera) {
    if (!camera.delay) return '';
    const recorder = this.recorders.get(this.keyOf(camera));
    if (recorder && recorder.failed) return `Shown live: ${this.problem}`;
    const source = this.source(camera);
    if (!source || !Cameras.feedOf(camera)) return '';
    const left = camera.delay - (performance.now() - source.at) / 1000;
    return left > 0.3 ? `Holding for ${Math.ceil(left)} s, until the delay is reached` : '';
  },
};
