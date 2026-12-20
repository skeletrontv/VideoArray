/* moments.js: where the lively parts of each clip are, so swaps can start new clips on them.
 *
 * Defines: MomentStore, Moments
 *
 * With Transitions → In point: Lively moment, every clip is read once in the background and scored every
 * quarter second (Moments.STEP) from three signals, all measured inside the clip itself:
 *   motion: how much the picture changes from one sample to the next (32 × 18 brightness)
 *   cuts:   a jump in the colour histogram (a new shot), spread over the second after it
 *   sound:  loudness, and how far it rises above the second before it (hits, drops, cheers)
 * Dark or flat frames (black, fades) count for less. Each signal is scaled by the clip's own 95th percentile
 * (with a floor, so a clip that is quiet throughout stays low everywhere), and the score is their weighted sum,
 * 0–255. Scores are kept in IndexedDB (MomentStore) by file (path, size, date), so a clip is read only once.
 *
 * Moments.inPoint(clip, u, maxIn, window) turns the swap's uniform random number `u` into an in point between 0
 * and `maxIn`: each start is weighted by the mean score of the `window` seconds after it (squared, plus a floor,
 * so quiet starts still come up now and then). The schedule draws `u` exactly where it always did, so the
 * random sequence is unchanged; only where in the clip a segment starts moves. Scores arrive in batches and bump
 * Moments.version, which is part of the swap cache key. A render waits for every clip's scores first
 * (Moments.settle) and nothing changes them while it runs, so the preview and the render match.
 */
'use strict';

/* ── MomentStore: scores kept in IndexedDB. A record is { key, step, values (Uint8Array), made } ── */
const MomentStore = {
  NAME: 'videoarray-moments',
  STORE: 'moments',
  opening: null,

  open() {
    if (!this.opening) {
      this.opening = new Promise((resolve, reject) => {
        const request = indexedDB.open(this.NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(this.STORE, { keyPath: 'key' });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch((error) => {
        this.opening = null;
        throw error;
      });
    }
    return this.opening;
  },

  async run(mode, use) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.STORE, mode);
      const request = use(transaction.objectStore(this.STORE));
      transaction.oncomplete = () => resolve(request ? request.result : undefined);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  },

  get(key) {
    return this.run('readonly', (store) => store.get(key)).catch(() => null);
  },

  put(record) {
    return this.run('readwrite', (store) => store.put(record)).catch(() => {});
  },
};

const Moments = {
  ALGORITHM: 1, //     part of the stored key: a new way of scoring reads every clip again
  STEP: 0.25, //       seconds between scores
  MAX_SAMPLES: 4000, // longer clips are scored less often (a 1-hour recording every 0.9 s)
  SMALL_W: 32,
  SMALL_H: 18,
  WEIGHTS: { motion: 0.45, cuts: 0.25, sound: 0.3 },
  FLOOR: 0.04, //      the weight of a start with no life at all, next to 1 for the liveliest
  POWER: 2, //         how strongly the score pulls starts toward it
  COMMIT_EVERY: 4000, // ms: scores found while reading are put to use at most this often (cells jump each time)

  scores: new Map(), //  clip id → { identity, step, values, prefix }
  found: [], //          [{ clip, record }] read but not in use yet (committed in a batch)
  version: 0, //         bumped when scores come into use: the swap timelines key on it
  queue: [], //          clips waiting to be read, in library order
  current: null, //      the clip being read
  busy: false,
  settling: false, //    a render is waiting for the queue (it may run while Exporter.running)
  failed: new Set(), //  identities that couldn't be read (not tried again until reload)
  done: 0, //            clips read or loaded since the queue was last empty, for the panel
  lastCommit: 0,

  /* which file a score is for */
  identity(clip) {
    const file = clip.file || {};
    return `${clip.id}|${file.size}|${file.lastModified}|a${this.ALGORITHM}`;
  },

  /* the project (or one of its scenes) starts swapped clips at lively moments */
  wanted(project = Project.data) {
    if (project.swaps && project.swaps.inPoint === 'lively') return true;
    return (project.scenes || []).some(
      (scene) => scene.data && scene.data.swaps && scene.data.swaps.inPoint === 'lively'
    );
  },

  has(clip) {
    const record = this.scores.get(clip.id);
    return !!record && record.identity === this.identity(clip);
  },

  /* → { done, total, current } while reading, for the Transitions section; null when there's nothing to read */
  progress() {
    const left = this.queue.length + (this.current ? 1 : 0);
    if (!left) return null;
    return { done: this.done, total: this.done + left, current: this.current };
  },

  /* ── picking an in point ── */

  /* An in point in [0, maxIn] (seconds into the clip's playable part) for the uniform random number `u`, weighted
     toward starts whose next `window` seconds score high. Without scores (yet): u × maxIn, as Random point. */
  inPoint(clip, u, maxIn, window) {
    if (!(maxIn > 0)) return 0;
    if (clip.live) return u * maxIn; // a live source: every moment is as lively
    const record = this.scores.get(clip.id);
    if (!record || record.identity !== this.identity(clip)) {
      this.want(clip);
      return u * maxIn;
    }
    const { step, values, prefix } = record;
    const offset = clip.inPoint || 0; // a trimmed clip: its time 0 is its in point in the file
    const span = Math.max(1, Math.round(Math.max(step, window) / step)); // scores in the window
    const count = Math.max(1, Math.ceil(maxIn / step)); // start bins: [k·step, (k+1)·step) ∩ [0, maxIn]
    const cumulative = new Float64Array(count + 1);
    for (let k = 0; k < count; k++) {
      const from = clamp(Math.round((offset + k * step) / step), 0, values.length);
      const to = clamp(from + span, 0, values.length);
      const mean = to > from ? (prefix[to] - prefix[from]) / (to - from) / 255 : 0;
      const width = Math.min(step, maxIn - k * step);
      cumulative[k + 1] = cumulative[k] + width * (this.FLOOR + mean ** this.POWER);
    }
    const target = u * cumulative[count];
    let low = 0;
    let high = count - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (cumulative[mid + 1] > target) high = mid;
      else low = mid + 1;
    }
    const part = cumulative[low + 1] - cumulative[low];
    const within = part > 0 ? (target - cumulative[low]) / part : 0;
    return clamp((low + within) * step, 0, maxIn);
  },

  /* ── reading clips ── */

  /* Queue every ready clip without scores, when the project wants them. */
  consider() {
    if (!this.wanted()) return;
    for (const clip of Media.clips.values()) this.want(clip, false);
    this.kick();
  },

  want(clip, kick = true) {
    if (clip.removed || clip.status !== 'ready' || !clip.file) return;
    const base = Media.clips.get(clip.id) || clip; // a trimmed view: queue the clip itself
    if (this.has(base) || this.failed.has(this.identity(base))) return;
    if (this.current === base || this.queue.includes(base) || this.found.some((item) => item.clip === base))
      return;
    this.queue.push(base);
    if (kick) this.kick();
  },

  kick() {
    if (this.soon || this.busy) return;
    this.soon = setTimeout(() => {
      this.soon = null;
      this.run();
    }, 300);
  },

  async run() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length && (!Exporter.running || this.settling)) {
        const clip = this.next();
        if (!clip) break;
        this.current = clip;
        Bus.emit('moments');
        const record = await this.read(clip);
        this.current = null;
        if (record) this.found.push({ clip, record });
        this.done++;
        if (!this.settling && performance.now() - this.lastCommit > this.COMMIT_EVERY) this.commit();
      }
    } finally {
      this.busy = false;
      this.current = null;
      if (!this.settling) this.commit();
      if (!this.queue.length) this.done = 0;
      Bus.emit('moments');
    }
  },

  /* the next clip to read: one whose proxy is still being made waits for it (it's quicker to read), unless
     that's all that's left or proxies are paused */
  next() {
    this.queue = this.queue.filter((clip) => !clip.removed && clip.status === 'ready');
    const making = (clip) =>
      !ProxyMaker.paused &&
      (ProxyMaker.queue.includes(clip) || (ProxyMaker.current && ProxyMaker.current.clip === clip));
    const index = this.queue.findIndex((clip) => !making(clip));
    if (index >= 0) return this.queue.splice(index, 1)[0];
    if (this.settling) return this.queue.shift();
    // all waiting for proxies: look again in a while
    setTimeout(() => this.kick(), 5000);
    return null;
  },

  /* Put the scores read so far to use (never during a render, which must draw what the preview showed). */
  commit() {
    if (Exporter.running && !this.settling) return;
    this.lastCommit = performance.now();
    if (!this.found.length) return;
    for (const { clip, record } of this.found) this.use(clip, record);
    this.found = [];
    this.version++;
    if (typeof Preview !== 'undefined') Preview.dirty = true;
  },

  use(clip, record) {
    const values = record.values;
    const prefix = new Float64Array(values.length + 1);
    for (let i = 0; i < values.length; i++) prefix[i + 1] = prefix[i] + values[i];
    this.scores.set(clip.id, { identity: record.key, step: record.step, values, prefix });
  },

  /* A render: read every clip the project needs first, so it starts swaps where the preview will. */
  async settle(project, report, cancelled = () => false) {
    if (!this.wanted(project)) return;
    for (const clip of Media.clips.values()) this.want(clip, false);
    if (!this.queue.length && !this.busy && !this.found.length) return;
    this.settling = true;
    try {
      while (this.busy) await new Promise((resolve) => setTimeout(resolve, 50));
      const total = this.queue.length;
      const tick = setInterval(() => {
        const left = this.queue.length + (this.current ? 1 : 0);
        report({
          state: 'running',
          progress: 0,
          message: `Finding lively moments: ${total - left} of ${plural(total, 'clip')}`,
        });
        if (cancelled()) this.queue.length = 0;
      }, 250);
      try {
        await this.run();
      } finally {
        clearInterval(tick);
      }
      this.commit();
    } finally {
      this.settling = false;
    }
  },

  /* Score one clip (or load its scores) → a record, or null when it can't be read. */
  async read(clip) {
    const key = this.identity(clip);
    const stored = await MomentStore.get(key);
    if (stored && stored.values) return stored;
    try {
      const values = await this.analyse(clip);
      if (!values) return null;
      const record = { key, step: values.step, values: values.scores, made: Date.now() };
      await MomentStore.put(record);
      return record;
    } catch (error) {
      console.warn(`Lively moments: couldn't read ${clip.name}`, error);
      this.failed.add(key);
      return null;
    }
  },

  /* Read a clip's pictures (from its proxy when there is one: smaller, quicker) and sound (from the clip itself;
     proxies have none) → { step, scores (Uint8Array) } */
  async analyse(clip) {
    const proxy = Media.proxyFor(clip);
    const pictureFile = proxy || clip;
    const input = new Mediabunny.Input({
      source: new Mediabunny.BlobSource(pictureFile.file),
      formats: Mediabunny.ALL_FORMATS,
    });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error('No video in this file');
      const first = await track.getFirstTimestamp();
      const end = await track.computeDuration();
      const length = Math.max(0, end - first);
      const step = Math.max(this.STEP, length / this.MAX_SAMPLES);
      const count = Math.max(1, Math.floor(length / step) + 1);
      const picture = await this.readPictures(track, first, step, count);
      // the sound: from the clip itself (its own first frame is its time 0)
      let sound = null;
      try {
        sound = await this.readSound(clip, pictureFile === clip ? input : null, step, count);
      } catch (error) {
        sound = null; // no sound, or one Chrome can't decode: score the pictures alone
      }
      return { step, scores: this.combine(picture, sound, step) };
    } finally {
      input.dispose && input.dispose();
    }
  },

  /* motion, cut and flatness per sample (a sample at first + k × step) */
  async readPictures(track, first, step, count) {
    const W = this.SMALL_W;
    const H = this.SMALL_H;
    const small = new OffscreenCanvas(W, H);
    const ctx = small.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const motion = new Float32Array(count);
    const cuts = new Float32Array(count);
    const flat = new Float32Array(count).fill(1);
    const seen = new Uint8Array(count);
    let lastLuma = null;
    let lastHist = null;
    const luma = new Float32Array(W * H);
    const targets = Array.from({ length: count }, (_, k) => first + k * step);
    const sink = new Mediabunny.VideoSampleSink(track);
    let k = -1;
    let yielded = performance.now();
    for await (const sample of sink.samplesAtTimestamps(targets)) {
      k++;
      if (!sample) continue;
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'copy';
      sample.draw(ctx, 0, 0, W, H);
      sample.close();
      const data = ctx.getImageData(0, 0, W, H).data;
      const hist = new Float32Array(64);
      let sum = 0;
      let sumSq = 0;
      for (let p = 0, i = 0; p < W * H; p++, i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        luma[p] = y;
        sum += y;
        sumSq += y * y;
        hist[((r >> 6) << 4) | ((g >> 6) << 2) | (b >> 6)] += 1 / (W * H);
      }
      const mean = sum / (W * H);
      const spread = Math.sqrt(Math.max(0, sumSq / (W * H) - mean * mean));
      // black, near-white or flat pictures count for less (a fade, a title on black still counts a little)
      flat[k] = clamp(spread / 0.12, 0.15, 1) * clamp(mean / 0.08, 0.15, 1);
      if (lastLuma) {
        let change = 0;
        for (let p = 0; p < W * H; p++) change += Math.abs(luma[p] - lastLuma[p]);
        motion[k] = change / (W * H);
        let jump = 0;
        for (let c = 0; c < 64; c++) jump += Math.abs(hist[c] - lastHist[c]);
        cuts[k] = jump / 2; // 0 (same colours) – 1 (none in common)
      }
      seen[k] = 1;
      lastLuma = Float32Array.from(luma);
      lastHist = hist;
      if (performance.now() - yielded > 30) {
        await new Promise((resolve) => setTimeout(resolve, 0)); // let the preview draw
        yielded = performance.now();
      }
    }
    // samples that weren't there (past the last frame): carry the one before
    for (let i = 1; i < count; i++)
      if (!seen[i]) {
        motion[i] = motion[i - 1];
        flat[i] = flat[i - 1];
      }
    return { motion, cuts, flat };
  },

  /* loudness per sample: RMS over [k × step, (k + 1) × step) from the clip's first video frame */
  async readSound(clip, open, step, count) {
    const input =
      open ||
      new Mediabunny.Input({ source: new Mediabunny.BlobSource(clip.file), formats: Mediabunny.ALL_FORMATS });
    try {
      const audio = await input.getPrimaryAudioTrack();
      if (!audio || !(await audio.canDecode())) return null;
      const video = await input.getPrimaryVideoTrack();
      const zero = video ? await video.getFirstTimestamp() : await audio.getFirstTimestamp();
      const energy = new Float64Array(count);
      const samples = new Float64Array(count);
      const sink = new Mediabunny.AudioBufferSink(audio);
      let yielded = performance.now();
      for await (const { buffer, timestamp } of sink.buffers()) {
        const rate = buffer.sampleRate;
        const channels = Math.min(2, buffer.numberOfChannels);
        const data = [];
        for (let c = 0; c < channels; c++) data.push(buffer.getChannelData(c));
        const startBin = (timestamp - zero) / step;
        const perBin = step * rate;
        // every other sample is plenty for loudness
        for (let i = 0; i < buffer.length; i += 2) {
          const bin = Math.floor(startBin + i / perBin);
          if (bin < 0) continue;
          if (bin >= count) break;
          let v = data[0][i];
          if (channels > 1) v = (v + data[1][i]) / 2;
          energy[bin] += v * v;
          samples[bin]++;
        }
        if (performance.now() - yielded > 30) {
          await new Promise((resolve) => setTimeout(resolve, 0));
          yielded = performance.now();
        }
      }
      const rms = new Float32Array(count);
      for (let k = 0; k < count; k++) rms[k] = samples[k] ? Math.sqrt(energy[k] / samples[k]) : 0;
      return rms;
    } finally {
      if (!open) input.dispose && input.dispose();
    }
  },

  /* the three signals → one score per sample, 0–255 */
  combine(picture, sound, step) {
    const { motion, cuts, flat } = picture;
    const count = motion.length;
    const p95 = (values, floor) => {
      const sorted = Float32Array.from(values).sort();
      return Math.max(floor, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 0);
    };
    // motion: scaled by the clip's own busy moments (but a clip that barely moves stays low)
    const motionTop = p95(motion, 0.015);
    // cuts: a big colour jump with movement, lasting a second (the new shot is the lively part)
    const cutLevel = new Float32Array(count);
    const cutHold = Math.max(1, Math.round(1 / step));
    for (let k = 1; k < count; k++) {
      const strength = clamp((cuts[k] - 0.25) / 0.35, 0, 1) * clamp(motion[k] / 0.06, 0, 1);
      if (strength > 0)
        for (let j = k; j < Math.min(count, k + cutHold); j++) cutLevel[j] = Math.max(cutLevel[j], strength);
    }
    // sound: loudness, plus how far it rises over the second before (hits and drops)
    let soundLevel = null;
    if (sound) {
      const loudTop = p95(sound, 0.01);
      const back = Math.max(1, Math.round(1 / step));
      soundLevel = new Float32Array(count);
      let running = 0;
      for (let k = 0; k < count; k++) {
        running += sound[k];
        if (k >= back) running -= sound[k - back];
        const before = k ? running / Math.min(k + 1, back) : sound[0];
        const loud = clamp(sound[k] / loudTop, 0, 1);
        const rise = clamp((sound[k] - before) / loudTop, 0, 1);
        soundLevel[k] = clamp(0.6 * loud + 0.8 * rise, 0, 1);
      }
      // a silent track says nothing
      if (loudTop <= 0.01 && sound.every((v) => v < 0.003)) soundLevel = null;
    }
    const w = this.WEIGHTS;
    const total = w.motion + w.cuts + (soundLevel ? w.sound : 0);
    const raw = new Float32Array(count);
    for (let k = 0; k < count; k++) {
      let score = w.motion * clamp(motion[k] / motionTop, 0, 1) + w.cuts * cutLevel[k];
      if (soundLevel) score += w.sound * soundLevel[k];
      raw[k] = (score / total) * flat[k];
    }
    // a little smoothing: one sample either side
    const scores = new Uint8Array(count);
    for (let k = 0; k < count; k++) {
      const a = raw[Math.max(0, k - 1)];
      const b = raw[Math.min(count - 1, k + 1)];
      scores[k] = Math.round(clamp((a + 2 * raw[k] + b) / 4, 0, 1) * 255);
    }
    return scores;
  },

  init() {
    Bus.on('media', () => UI.nextFrame('moments', () => this.consider()));
    Bus.on('project', (what) => {
      if (what === 'swaps' || what === 'all' || what === 'scenes' || what === 'proxies') this.consider();
    });
    // a render holds the reading up: carry on after it
    Bus.on('export', (detail) => {
      if (detail && detail.state !== 'running') this.consider();
    });
    this.consider();
  },
};
