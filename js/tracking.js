/* tracking.js: face, hand and body tracking on cameras: a box round each face, a label at each hand sign.
 *
 * Defines: TrackingFiles, Tracking
 *
 * Off by default, a camera at a time (`camera.track`, in the project). The finding is done by a background thread
 * (trackworker.js, gestures.js), one for all cameras; this file starts it, hands it pictures and draws what it saw.
 * Only cameras on screen are looked at, one after the other, each its own part of a 2×2 feed. Nothing is loaded
 * until one with tracking on shows, and the thread is let go REST_AFTER ms after the last did.
 *
 * What it costs: `took` ms of the thread for a look, then a pause so it's busy at most a share (DUTY) of the time.
 * Faces are looked for every time; hands and bodies, which cost far more, only every so often. When the preview
 * falls behind, tracking gives way first, before Quality Auto touches the picture (judge).
 *
 * MediaPipe's library and models (27 MB) are downloaded the first time, checked against the hashes here, and kept in
 * this browser (TrackingFiles), so later it works offline. Pictures never leave the computer.
 */
'use strict';

/* MediaPipe's files (ArrayBuffers), by their hash */
const TrackingFiles = new BrowserStore('videoarray-tracking', 'files', { options: {} });

const Tracking = {
  KEY: 'videoarray.tracking', // localStorage: 'cpu' | 'gpu'
  LIBRARY: [
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/',
    'https://unpkg.com/@mediapipe/tasks-vision@0.10.14/',
  ],
  MODELS: ['https://storage.googleapis.com/mediapipe-models/'],
  /* name: [where, path, SHA-256, MB] */
  FILES: {
    library: ['LIBRARY', 'vision_bundle.mjs', '538oH5YZFQ2TcCPDVbrhcOkSDjueQ/HiOip77gcZdmk=', 0.1],
    loader: ['LIBRARY', 'wasm/vision_wasm_internal.js', 'lEDPDMDOohgA4xWB7DKu7cxfv530UJeWu8fT+Z5Sq5w=', 0.2],
    engine: [
      'LIBRARY',
      'wasm/vision_wasm_internal.wasm',
      '+CqObAXgikTMn55+xfhFk1vLsbFQDr6ML0gS+04pF9w=',
      9.4,
    ],
    face: [
      'MODELS',
      'face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
      'tFePNZQL9aGmVSFKHM5cqxPrpzwSl8144aBMI4CwFS8=',
      0.2,
    ],
    mesh: [
      'MODELS',
      'face_landmarker/face_landmarker/float16/1/face_landmarker.task',
      'ZBhOIpsmMQe8K4BMZiXbE0H/K7cxh0sLzC/mVE4Lyf8=',
      3.8,
    ],
    hand: [
      'MODELS',
      'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
      '+8KjAIDDxVcJO13fwzRpgTLrNBBEzO4yLM+LzzYHzeE=',
      7.8,
    ],
    body: [
      'MODELS',
      'pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
      'WZKeHR7pUodzXd2DOxnPSsRtKbx6/du/Z1PEWWkNV0o=',
      5.8,
    ],
  },

  DUTY: [0.5, 0.25, 0.08], // the share of the time the thread may be busy, by `ease`
  MOST: 15, //              looks a second, at most
  HANDS_EVERY: 350, //      ms between looks for a camera's hands while a face or body shows (else × 4),
  BODY_EVERY: 1500, //      and for bodies; both × 2 and × 4 by `ease`
  REST_AFTER: 60000,
  STUCK: 20000, //          ms without an answer: the thread is started again
  EASE_IN: 80, //           ms a box takes to move most of the way to where a face was last seen
  QUICK: { most: 30, ease: 35 }, // …and looks a second, where something is worn on the face (camera.wear)
  AHEAD: 140, //            ms, at most, that what is worn is moved on the way the face was going
  PLACES: ['x', 'y', 'w', 'h', 'lx', 'ly', 'rx', 'ry'], // a face's box and eyes
  STALE: 4000, //           ms marks stay without a new look

  on: 'cpu',
  state: 'off', //          'off' | 'loading' | 'ready' | 'error'
  problem: '',
  worker: null,
  shown: [], //             the cameras with tracking on that are on screen, by id
  seen: new Map(), //       camera id → { at, asked, handsAt, bodyAt, faceAt, faces, signs, bodies, times, past }
  busy: null, //            { camera, since } while the thread works
  nextAt: 0,
  ease: 0, //               how far tracking has given way to the preview (an index of DUTY)

  init() {
    try {
      if (localStorage.getItem(this.KEY) === 'gpu') this.on = 'gpu';
    } catch {}
  },

  /* run the models on the 'cpu' or the 'gpu' (this computer's, not the project's) */
  setOn(value) {
    this.on = value;
    try {
      localStorage.setItem(this.KEY, value);
    } catch {}
    this.stop();
    Cameras.tend();
    Bus.emit('cameras');
  },

  /* The cameras on screen (from Cameras.tend): start for those with tracking on, rest once there are none. */
  tend(ids) {
    const shown = [];
    for (const id of ids) {
      const camera = Cameras.find(Project.data, id);
      if (camera && camera.track && Cameras.feedOf(camera)) shown.push(id);
    }
    this.shown = shown;
    for (const id of this.seen.keys()) {
      if (shown.includes(id)) continue;
      this.seen.delete(id);
      if (this.worker) this.worker.postMessage({ op: 'forget', camera: id });
    }
    if (shown.length) {
      clearTimeout(this.resting);
      this.resting = 0;
      if (this.state === 'off') this.start();
    } else if (this.state !== 'off' && !this.resting)
      this.resting = setTimeout(() => this.stop(), this.state === 'error' ? 0 : this.REST_AFTER);
  },
  resting: 0,

  /* ── the thread ── */

  async start() {
    this.state = 'loading';
    this.problem = '';
    this.progress = '';
    const run = (this.run = {}); // (stopped, or started again, meanwhile: not this one's any more)
    Bus.emit('cameras');
    try {
      const files = await this.files(() => this.run === run);
      if (this.run !== run) return;
      this.progress = '';
      const source = `(${trackerWorker})(${handSigns});`;
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      const worker = (this.worker = new Worker(url));
      worker.onmessage = ({ data }) => {
        if (this.worker === worker) this.heard(data);
      };
      worker.onerror = (event) => {
        if (this.worker === worker) this.fail(event.message || 'its background thread stopped');
      };
      worker.postMessage({ op: 'init', files, delegate: this.on.toUpperCase() }, Object.values(files));
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      if (this.run === run) this.fail(errorText(error));
    }
  },

  /* the library and models: kept ones, else downloaded and kept */
  async files(wanted) {
    const files = {};
    const names = Object.keys(this.FILES);
    const total = names.reduce((sum, name) => sum + this.FILES[name][3], 0);
    let done = 0;
    for (const name of names) {
      const [from, path, hash, size] = this.FILES[name];
      files[name] = await TrackingFiles.get(hash).catch(() => null);
      if (!files[name]) {
        this.progress = `Downloading, once: ${Math.round((done / total) * 100)}% of ${Math.round(total)} MB`;
        Bus.emit('cameras');
        files[name] = await this.download(this[from], path, hash);
        if (!wanted()) return null;
        await TrackingFiles.put(files[name], hash).catch(() => {});
      }
      done += size;
    }
    return files;
  },

  async download(places, path, hash) {
    for (const place of places) {
      try {
        const answer = await fetch(place + path, { integrity: `sha256-${hash}`, credentials: 'omit' });
        if (answer.ok) return await answer.arrayBuffer();
      } catch (error) {
        console.warn('Tracking file not downloaded:', place + path, error);
      }
    }
    throw new Error("Couldn't download the tracking files. The first time needs the internet.");
  },

  stop() {
    clearTimeout(this.resting);
    this.resting = 0;
    this.run = null;
    if (this.worker) this.worker.terminate();
    this.worker = this.busy = null;
    this.seen.clear();
    this.state = 'off';
    Bus.emit('cameras');
  },

  fail(problem) {
    this.stop();
    this.state = 'error';
    this.problem = problem;
    console.warn('Tracking:', problem);
    Bus.emit('cameras');
  },

  heard(data) {
    if (data.op === 'ready') {
      this.state = 'ready';
      this.fellBack = this.on === 'gpu' && data.delegate === 'CPU';
      Bus.emit('cameras');
    } else if (data.op === 'failed') this.fail(data.problem);
    else if (data.op === 'seen') {
      const now = performance.now();
      const { camera, since } = this.busy || {};
      this.busy = null;
      this.nextAt =
        now + Math.max(data.took * (1 / this.DUTY[this.level()] - 1), 1000 / this.most() - data.took);
      const kept = this.seen.get(camera);
      if (!kept) return;
      const { faces, signs, bodies, hands, took } = data;
      const passed = since - (kept.since || 0);
      Object.assign(kept, { faces: this.follow(kept.faces, faces, passed), signs, bodies, hands, took });
      Object.assign(kept, { at: now, since });
      kept.times = [...kept.times.filter((time) => now - time < 2000), now];
      if (faces.length) kept.faceAt = since;
      this.remember(Cameras.find(Project.data, camera), kept, since);
    }
  },

  /* What was seen of the picture at `at`, kept for as long as the camera's delay or its face clips go back. */
  remember(camera, seen, at) {
    if (!camera) return;
    const seconds = Math.max(camera.delay, camera.keep ? FaceClips.settings.length + 4 : 0);
    const { faces, signs } = seen;
    if (seconds) seen.past.push({ at, faces: faces.map(({ drawn, speed, ...face }) => face), signs });
    while (seen.past.length && seen.past[0].at < at - (seconds + 4) * 1000) seen.past.shift();
    FaceClips.saw(camera, faces, at);
    FaceTricks.saw(camera, signs, at);
  },

  /* the marks for the picture taken at `at`: between the looks before and after it */
  marksAt({ past }, at) {
    let i = past.length - 1;
    while (i >= 0 && past[i].at > at) i--;
    const [before, after] = [past[i], past[i + 1]];
    if (!before || at - before.at > this.STALE) return { faces: [], signs: [] };
    const faces = before.faces.map((face) => {
      const next = after && after.faces.find(({ id }) => id === face.id);
      const share = next ? (at - before.at) / (after.at - before.at) : 0;
      const drawn = {};
      for (const key of this.PLACES)
        drawn[key] = next ? face[key] + (next[key] - face[key]) * share : face[key];
      return { ...face, drawn };
    });
    return { faces, signs: before.signs };
  },

  /* The new boxes, setting out from where the same faces' are drawn now. `passed`: ms between the two looks; how fast
     each goes is kept with it (speed: shares a ms, steadied). */
  follow(before, faces, passed) {
    return faces.map((face) => {
      const old = before.find(({ id }) => id === face.id);
      const drawn = {};
      const speed = {};
      for (const key of this.PLACES) {
        drawn[key] = old && Number.isFinite(old.drawn[key]) ? old.drawn[key] : face[key];
        const now = old && passed > 0 && passed < 400 ? (face[key] - old[key]) / passed : 0;
        speed[key] = old ? ((old.speed || {})[key] || 0) * 0.4 + now * 0.6 || 0 : 0;
      }
      return { ...face, drawn, speed };
    });
  },

  /* looks a second, at most */
  most() {
    const quick = this.shown.some((id) => (Cameras.find(Project.data, id) || {}).wear !== 'none');
    return quick ? this.QUICK.most : this.MOST;
  },

  /* ── when to look ── */

  /* how far to give way now: not while paused, when there's little else to do */
  level() {
    if (!Clock.playing) return 0;
    return Math.max(this.ease, Preview.power >= 2 ? 1 : 0);
  },

  /* Input `id` has a new picture (Cameras.follow): move the boxes along, and if the thread is free, let it look at
     the camera that has waited longest, if it's one of this input's. */
  frame(id, feed) {
    if (!this.shown.length) return;
    const now = performance.now();
    const project = Project.data;
    for (const camera of this.shown) {
      const seen = this.seen.get(camera);
      if (!seen || (Cameras.find(project, camera) || {}).input !== id) continue;
      if (now - seen.at > this.STALE) seen.faces = seen.signs = [];
      const worn = Cameras.find(project, camera).wear !== 'none';
      const ease = worn ? this.QUICK.ease : this.EASE_IN;
      const step = 1 - Math.exp(-(now - (seen.movedAt || now)) / ease);
      seen.movedAt = now;
      // (what was seen is a little old by now: what's worn goes on the way the face was going)
      const ahead = worn ? Math.min(this.AHEAD, now - (seen.since || now)) : 0;
      for (const { drawn, speed, ...face } of seen.faces)
        for (const key of this.PLACES) drawn[key] += (face[key] + speed[key] * ahead - drawn[key]) * step;
    }
    if (this.state !== 'ready') return;
    if (this.busy) {
      if (now - this.busy.since > this.STUCK) {
        this.stop();
        Cameras.tend(); // starts it again
      }
      return;
    }
    if (now < this.nextAt) return;
    const asked = (camera) => (this.seen.get(camera) || { asked: 0 }).asked;
    const next = this.shown.reduce((a, b) => (asked(b) < asked(a) ? b : a));
    const camera = Cameras.find(project, next);
    if (camera && camera.input === id) this.look(camera, feed, now);
  },

  look(camera, feed, now) {
    let seen = this.seen.get(camera.id);
    if (!seen) {
      seen = {
        at: now,
        handsAt: 0,
        bodyAt: 0,
        faces: [],
        signs: [],
        bodies: 0,
        hands: 0,
        times: [],
        past: [],
      };
      this.seen.set(camera.id, seen);
    }
    const slower = 2 ** this.level() * (seen.faces.length || seen.bodies || seen.hands ? 1 : 4);
    // the two dear ones never in the same look
    const body = now - seen.bodyAt > this.BODY_EVERY * slower;
    const hands = !body && now - seen.handsAt > this.HANDS_EVERY * slower;
    let frame;
    try {
      frame = new VideoFrame(feed.video);
    } catch {
      return; // no picture just now
    }
    seen.asked = now;
    if (body) seen.bodyAt = now;
    if (hands) seen.handsAt = now;
    this.busy = { camera: camera.id, since: now };
    const message = { op: 'look', camera: camera.id, frame, box: Cameras.box(camera), hands, body, now };
    this.worker.postMessage(message, [frame]);
  },

  /* Once a second while playing (Preview.measure): the preview was `late`, or had time to `spare`. Late for LATE_FOR
     seconds, tracking gives way all it can; after `patience` seconds with time to spare it takes a step back up.
     → true while it's tracking's turn to give way (Quality Auto then waits). */
  LATE_FOR: 2,
  late: 0,
  easy: 0,
  patience: 20,
  judge(late, spare) {
    if (this.state !== 'ready' || !this.shown.length) {
      this.late = this.easy = this.ease = 0;
      return false;
    }
    const now = performance.now();
    this.late = late ? this.late + 1 : 0;
    this.easy = spare ? this.easy + 1 : 0;
    const most = this.DUTY.length - 1;
    if (this.late >= this.LATE_FOR && this.ease < most) {
      if (now - (this.triedAt || -Infinity) < 15000) this.patience = Math.min(240, this.patience * 2);
      this.ease = most;
      this.late = 0;
      Preview.bide(); // (what it did for the preview shows a little later)
      return true;
    }
    if (this.ease && this.easy >= this.patience) {
      this.ease--;
      this.easy = 0;
      this.triedAt = now;
    }
    return late && this.ease < most;
  },

  /* ── drawing ── */

  /* what is seen on `camera`'s picture now, or on the one taken at `at` (null: nothing yet) */
  now(camera, at) {
    const seen = this.seen.get(camera.id);
    return seen && at ? this.marksAt(seen, at) : seen || null;
  },

  /* The marks of `camera` over its picture (width × height), of which the rectangle sx, sy, sw, sh is drawn at dx, dy,
     dw, dh: as Cameras.view's draw is called. `at`: when the picture was taken, if it's shown late. White on black,
     so they show on any picture. */
  paint(ctx, camera, { width, height, at }, sx, sy, sw, sh, dx, dy, dw, dh) {
    const seen = camera.track && camera.marks ? this.now(camera, at) : null;
    if (!seen || (!seen.faces.length && !seen.signs.length)) return;
    const place = ({ x, y, w, h }) => ({
      x: dx + (((camera.mirror ? 1 - x - w : x) * width - sx) / sw) * dw,
      y: dy + ((y * height - sy) / sh) * dh,
      w: ((w * width) / sw) * dw,
      h: ((h * height) / sh) * dh,
    });
    const size = Math.round(clamp(dh * 0.055, 11, 40));
    const line = Math.max(1, size / 9);
    const alpha = ctx.globalAlpha;
    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, dy, dw, dh);
    ctx.clip();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'source-over';
    // the corners of each box, all in one path
    ctx.beginPath();
    for (const face of seen.faces) {
      const { x, y, w, h } = place(face.drawn);
      const arm = Math.min(w, h) * 0.25;
      for (const [cx, cy, ax, ay] of [
        [x, y, arm, arm],
        [x + w, y, -arm, arm],
        [x + w, y + h, -arm, -arm],
        [x, y + h, arm, -arm],
      ]) {
        ctx.moveTo(cx + ax, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + ay);
      }
    }
    for (const [colour, width] of [
      ['#000', line * 3],
      ['#fff', line],
    ]) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    ctx.font = `bold ${size}px ui-monospace, Consolas, monospace`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const label = (text, x, y) => {
      const w = ctx.measureText(text).width + size * 0.8;
      const h = size * 1.4;
      const left = clamp(x - w / 2, dx, Math.max(dx, dx + dw - w));
      const top = clamp(y, dy, Math.max(dy, dy + dh - h));
      ctx.fillStyle = '#000';
      ctx.fillRect(left, top, w, h);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, left + w / 2, top + h / 2);
    };
    for (const sign of seen.signs) {
      const { x, y, w } = place(sign);
      label(sign.sign, x + w / 2, y - size * 1.7);
    }
    for (const face of seen.faces) {
      // arms seen praying, the hands not
      if (!face.praying || seen.signs.some(({ sign, owner }) => sign === 'PRAYER' && owner === face.id))
        continue;
      const { x, y, w, h } = place(face.drawn);
      label('PRAYER', x + w / 2, y + h + size * 0.3);
    }
    ctx.restore();
  },

  /* one line about `camera` */
  status(camera) {
    if (this.state === 'error') return `${this.problem} Off and on tries again.`;
    if (this.state === 'loading') return this.progress || 'Starting…';
    const seen = this.seen.get(camera.id);
    if (this.state === 'off' || !this.shown.includes(camera.id) || !seen)
      return 'Rests while no cell shows it.';
    const since = performance.now() - 2000;
    const rate = Math.round(seen.times.filter((time) => time > since).length / 2);
    return `${plural(seen.faces.length, 'face')} · checked ${rate}×/s${this.level() ? ' · easing off' : ''}`;
  },
};
