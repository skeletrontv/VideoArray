/* faceclips.js: short clips of the faces tracking finds, saved in the library's Face clips folder to play again.
 *
 * Defines: FaceClips
 *
 * Off by default, a camera at a time (`camera.keep`; it needs tracking on). A face that stays MIN ms gets one clip a
 * visit: from when it came, `length` seconds at most, framed on the face (the frame follows it, smoothly) or the
 * whole camera picture. The pictures come from the camera's memory (cameradelay.js), without tracking's marks.
 *
 * The clips are ordinary MP4s of the library, kept in this browser like the test cards (GeneratedStore), so they
 * play, swap and render like any clip. At most `most` are kept: the oldest go. New ones join the library together,
 * COMMIT_EVERY ms apart while playing: a folder's shuffled order is dealt anew when its clips change.
 * The settings belong to the browser (localStorage).
 */
'use strict';

const FaceClips = {
  KEY: 'videoarray.faceclips',
  FOLDER: 'Face clips',
  OURS: /^Face clips\/\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d /, // (a folder of that name added from disk isn't touched)
  W: 640,
  H: 360,
  FPS: 30,
  MIN: 1500, //          ms a face has to stay
  BEFORE: 300, //        ms of the clip before the face was found, and after it was last seen
  ROOM: 2.6, //          the frame's height, in faces
  SMOOTH: 400, //        ms the frame's path is smoothed over
  COMMIT_EVERY: 20000,
  LENGTHS: [2, 4, 6, 10],

  settings: { length: 4, most: 40, frame: 'face' },
  visits: new Map(), // 'camera|face' → { camera, id, from, last, done }
  queue: [], //         jobs waiting to be made: see take
  making: false,
  made: [], //          finished files waiting to join the library
  committedAt: -Infinity,

  init() {
    try {
      Object.assign(this.settings, JSON.parse(localStorage.getItem(this.KEY)));
    } catch {}
    const { settings } = this;
    if (!this.LENGTHS.includes(settings.length)) settings.length = 4;
    settings.most = clamp(Math.round(settings.most) || 40, 1, 500);
    if (settings.frame !== 'whole') settings.frame = 'face';
  },
  set(change) {
    Object.assign(this.settings, change);
    try {
      localStorage.setItem(this.KEY, JSON.stringify(this.settings));
    } catch {}
    Bus.emit('cameras');
  },

  /* the seconds of memory a camera needs for this: none while no face is there */
  needs(camera, now) {
    if (!camera.keep || !camera.track) return 0;
    const seen = Tracking.seen.get(camera.id);
    if (!seen || now - (seen.faceAt || -Infinity) > 5000) return 0;
    return this.settings.length + 4;
  },

  /* Tracking looked at a camera at `at` and saw `faces`. */
  saw(camera, faces, at) {
    if (!camera.keep) return;
    for (const { id } of faces) {
      const key = `${camera.id}|${id}`;
      const visit = this.visits.get(key) || { camera: camera.id, id, from: at, done: false };
      visit.last = at;
      this.visits.set(key, visit);
    }
    for (const [key, visit] of this.visits) {
      if (visit.camera !== camera.id) continue;
      const gone = visit.last < at;
      const long = visit.last - visit.from >= this.settings.length * 1000;
      if (!visit.done && (long || (gone && visit.last - visit.from >= this.MIN))) {
        visit.done = true;
        this.take(camera, visit);
      }
      if (gone) this.visits.delete(key);
    }
  },

  /* put a visit's pictures and the path of its face aside, and make a clip of them when it's its turn */
  take(camera, { id, from, last }) {
    const recorder = CameraMemory.recorders.get(CameraMemory.keyOf(camera));
    const seen = Tracking.seen.get(camera.id);
    if (!recorder || !recorder.config || !seen) return;
    const start = from - this.BEFORE;
    const end = Math.min(last + this.BEFORE, start + this.settings.length * 1000);
    const { chunks } = recorder;
    let first = 0;
    for (let i = 1; i < chunks.length && chunks[i].at <= start; i++) if (chunks[i].key) first = i;
    const path = seen.past.flatMap(({ at, faces }) => {
      const face = faces.find((one) => one.id === id);
      return face && at >= start - 1000 && at <= end + 1000 ? [{ at, ...face }] : [];
    });
    const pictures = chunks.slice(first).filter(({ at }) => at <= end);
    if (!path.length || !pictures.length) return;
    this.queue.push({
      name: camera.name,
      mirror: camera.mirror,
      box: Cameras.box(camera),
      area: recorder.area,
      config: recorder.config,
      frame: this.settings.frame,
      pictures,
      path,
      start,
      date: new Date(),
    });
    this.pump();
  },

  async pump() {
    if (this.making) return;
    this.making = true;
    try {
      while (this.queue.length) {
        const job = this.queue.shift();
        try {
          const file = await this.make(job);
          if (file) this.made.push(file);
        } catch (error) {
          console.warn('Could not save a face clip:', error);
        }
        this.commit();
      }
    } finally {
      this.making = false;
    }
  },

  /* ── making one ── */

  /* The frame at `at`, as shares of the camera's picture: { x, y, w, h }, 16:9. `aspect`: the camera's own. */
  frameAt({ path, frame }, at, aspect) {
    const wide = 16 / 9 / aspect; // a 16:9 frame's width for a height of 1, as a share
    let x = 0.5;
    let y = 0.5;
    let h = 1;
    if (frame === 'face') {
      let sum = 0;
      let [sx, sy] = [0, 0];
      for (const face of path) {
        const weight = Math.exp(-(((face.at - at) / this.SMOOTH) ** 2) / 2) + 1e-9;
        sum += weight;
        sx += (face.x + face.w / 2) * weight;
        sy += (face.y + face.h / 2) * weight;
      }
      [x, y] = [sx / sum, sy / sum];
      const heights = path.map((face) => face.h).sort((a, b) => a - b);
      h = heights[heights.length >> 1] * this.ROOM;
    }
    h = Math.min(h, 1, 1 / wide);
    const w = h * wide;
    return { x: clamp(x - w / 2, 0, 1 - w), y: clamp(y - h / 2, 0, 1 - h), w, h };
  },

  /* a job → its MP4 File, or null if none of its pictures could be read */
  async make(job) {
    const { pictures, box, area, start } = job;
    const canvas = new OffscreenCanvas(this.W, this.H);
    const ctx = canvas.getContext('2d', { alpha: false });
    const size = { width: this.W, height: this.H };
    const codec = await Mediabunny.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], size);
    if (!codec) throw new Error("This browser can't encode video");
    const target = new Mediabunny.BufferTarget();
    const format = new Mediabunny.Mp4OutputFormat({ fastStart: 'in-memory' });
    const output = new Mediabunny.Output({ format, target });
    const bitrate = Mediabunny.QUALITY_HIGH;
    const source = new Mediabunny.CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 1 });
    output.addVideoTrack(source, { frameRate: this.FPS });
    await output.start();

    const ready = [];
    let problem = null;
    let told = () => {};
    const decoder = new VideoDecoder({
      output: (frame) => {
        ready.push(frame);
        told();
      },
      error: (error) => {
        problem = error;
        told();
      },
    });
    let last = -1;
    const add = async (frame) => {
      const at = frame.timestamp / 1000;
      const number = Math.round(((at - start) / 1000) * this.FPS);
      if (at < start || number <= last) return;
      // the camera's part of the recording, and the frame in it
      const { displayWidth: W, displayHeight: H } = frame;
      const w = (box.w / area.w) * W;
      const h = (box.h / area.h) * H;
      const cut = this.frameAt(job, at, w / h);
      const x = ((box.x - area.x) / area.w) * W + cut.x * w;
      const y = ((box.y - area.y) / area.h) * H + cut.y * h;
      ctx.setTransform(job.mirror ? -1 : 1, 0, 0, 1, job.mirror ? this.W : 0, 0);
      ctx.drawImage(frame, x, y, cut.w * w, cut.h * h, 0, 0, this.W, this.H);
      if (last < 0) job.first = number;
      last = number;
      await source.add((number - job.first) / this.FPS, 1 / this.FPS);
    };
    try {
      decoder.configure(job.config);
      let done = false;
      let next = 0;
      while (!done || ready.length) {
        if (problem) throw problem;
        while (next < pictures.length && ready.length + decoder.decodeQueueSize < 6)
          decoder.decode(pictures[next++].chunk);
        if (next === pictures.length && !job.flushing) {
          job.flushing = true;
          decoder.flush().then(
            () => {
              done = true;
              told();
            },
            (error) => {
              problem = problem || error;
              told();
            }
          );
        }
        if (!ready.length) {
          if (!done && !problem) await new Promise((resolve) => (told = resolve));
          continue;
        }
        const frame = ready.shift();
        try {
          await add(frame);
        } finally {
          frame.close();
        }
        // no hurry: the preview comes first
        if (Clock.playing) await new Promise((resolve) => setTimeout(resolve, 8));
      }
      source.close();
      if (last < 0) {
        await output.cancel();
        return null;
      }
      await output.finalize();
    } catch (error) {
      if (!['finalized', 'canceled'].includes(output.state)) await output.cancel().catch(() => {});
      throw error;
    } finally {
      for (const frame of ready) frame.close();
      if (decoder.state !== 'closed') decoder.close();
    }
    const two = (value) => String(value).padStart(2, '0');
    const { date } = job;
    const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
    const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join('.');
    const camera = job.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'CAM';
    return new File([target.buffer], `${day} ${time} ${camera}`, { type: 'video/mp4' });
  },

  /* ── keeping them ── */

  ids() {
    const folder = Media.folder(this.FOLDER);
    return folder ? folder.clipIds.filter((id) => this.OURS.test(id)) : [];
  },

  /* finished clips join the library, and the oldest over `most` leave it */
  commit() {
    if (!this.made.length) return;
    clearTimeout(this.waiting);
    const rest = this.COMMIT_EVERY - (performance.now() - this.committedAt);
    if (Exporter.running || (Clock.playing && rest > 0 && this.ids().length)) {
      this.waiting = setTimeout(() => this.commit(), Exporter.running ? 5000 : rest + 50);
      return;
    }
    this.committedAt = performance.now();
    const entries = this.made.splice(0).map((made) => {
      let path = `${this.FOLDER}/${made.name}.mp4`;
      for (let n = 2; Media.clip(path); n++) path = `${this.FOLDER}/${made.name} (${n}).mp4`;
      const file = new File([made], path.split('/').pop(), { type: 'video/mp4' });
      GeneratedStore.put({ key: path, blob: file, recipe: { kind: 'face' } }).catch((error) =>
        console.warn('Could not keep the clip', error)
      );
      Library.add([{ file, path }]);
      return path;
    });
    const over = this.ids().sort(); // (named by their date)
    over.splice(Math.max(0, over.length - Math.max(this.settings.most, entries.length)));
    if (over.length) Library.remove(over);
    Bus.emit('cameras');
  },
  waiting: 0,

  clear() {
    this.queue = [];
    this.made = [];
    Library.remove(this.ids());
    Bus.emit('cameras');
  },

  status() {
    const ids = this.ids();
    if (!ids.length) return 'None saved yet.';
    const size = ids.reduce((sum, id) => sum + ((Media.clip(id) || {}).file || { size: 0 }).size, 0);
    return `${plural(ids.length, 'clip')} saved · ${(size / 1e6).toFixed(1)} MB`;
  },
};
