/* loops.js: the loop finder. Reads every frame of a clip, compares each frame with every other in a way grain
 * and noise don't fool, and lists the pairs that make the most seamless loops (in frame → out frame), with a
 * similarity score. A loop can be blended over a few frames where the two ends don't quite match, previewed
 * around its seam, used as the clip's in/out points, or written out as a looping MP4 (added to the library's
 * "Loops" folder and/or saved to disk).
 *
 * Defines: LOOP_BLENDS, LoopFinder
 *
 * How frames are compared (LoopFinder.features / distance): each frame is drawn small with Chrome's high-quality
 * downscale (128 × 72, which averages the grain away), then averaged again into a 16 × 9 grid of colours, plus a
 * 16-bin histogram of each of R, G and B. Two frames' distance is the grid's mean difference, half its biggest
 * difference in one patch (a small thing that jumps), and half the histograms' difference. A pair (a, b) means "play a … b−1, then a again": it's seamless when frame b looks like
 * frame a, and the frames around them match too (the motion carries on), so a pair's cost weighs the matches of
 * b±1, b±2 with a±1, a±2 (LoopFinder.cost), and how the picture changes through a against through b (motion: a loop
 * whose ends look alike but move the other way jolts). The score puts the cost between two yardsticks from the same clip:
 * 100% is as alike as two neighbouring frames (a jump you can't see), 0% as alike as two frames picked at random.
 *
 * Blends (LoopFinder.mix): over the last N frames of the loop, the frames that come before its in frame fade in
 * (the "tail"), so the loop ends on what leads into its first frame; when the clip has too few frames before the
 * in point, the first N frames fade from what follows the out point instead (the "head"). Dissolve and Luma
 * switch pixel by pixel (seeded grain, or bright parts first), so they don't soften the noise as a crossfade does.
 *
 * Nothing here touches the project but LoopFinder.useMarks (the clip's in/out points, through Project.changed).
 * The settings belong to the browser (localStorage 'videoarray.loops').
 */
'use strict';

/* name → label */
const LOOP_BLENDS = {
  cut: 'Cut (no blend)',
  crossfade: 'Crossfade',
  ease: 'Crossfade, eased',
  dissolve: 'Dissolve (grain)',
  luma: 'Luma (bright first)',
};

const LoopFinder = {
  FOLDER: 'Loops',
  SMALL_W: 128, // frames are drawn this small to be compared…
  SMALL_H: 72,
  GRID_W: 16, // …then averaged into this grid
  GRID_H: 9,
  BINS: 16, // histogram bins per channel
  MAX_FRAMES: 4000, // most frames one analysis reads (a search range picks a part of a longer clip)
  PREVIEW_W: 480, // the seam preview's frames
  CACHE: 260, //     preview frames kept

  settings: {
    from: 0, //       search range in the clip, seconds (to 0 = the end)
    to: 0,
    minLength: 2, //  shortest and longest loop, seconds
    maxLength: 60,
    blend: 'crossfade',
    blendFrames: -1, // -1: as suggested for the loop's score
    drift: 0.05, //   drift search: the share of the frame it may give up at each side (0: off)
    sort: 'score', // the list: 'score' (best first) or 'time'
    sample: 0, //     a long recording's quick pass: a fingerprint every so many seconds (0: auto, the keyframes)
    seam: 1.5, //     seconds either side of the seam the preview plays
  },
  analysis: null, // the last clip analysed (see analyse)
  running: null, //  { clipId, cancel, progress } while one runs

  loadSettings() {
    try {
      Object.assign(this.settings, JSON.parse(localStorage.getItem('videoarray.loops') || '{}'));
    } catch (error) {
      /* keep the defaults */
    }
  },
  saveSettings() {
    try {
      localStorage.setItem('videoarray.loops', JSON.stringify(this.settings));
    } catch (error) {
      /* private mode: not kept */
    }
  },

  /* The file the finder reads for a clip: the clip itself, or its proxy when Chrome can't decode the clip. */
  fileFor(clip) {
    return clip.proxyOnly ? Media.proxyFor(clip) || clip : clip;
  },

  async openTrack(clip) {
    const file = this.fileFor(clip);
    const input = new Mediabunny.Input({
      source: new Mediabunny.BlobSource(file.file),
      formats: Mediabunny.ALL_FORMATS,
    });
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('No video in this file');
    return { input, track, file };
  },

  /* ── analysis ── */

  /* Read the frames of `clip` between settings.from and .to and compare them all. progress(fraction, text).
     → the analysis (also kept in this.analysis), or null when cancelled. */
  async analyse(clip, progress = () => {}) {
    if (this.running) this.running.cancel = true;
    const run = (this.running = { clipId: clip.id, cancel: false });
    try {
      const { input, track } = await this.openTrack(clip);
      const first = await track.getFirstTimestamp();
      const fileEnd = await track.computeDuration();
      const from = first + clamp(this.settings.from || 0, 0, fileEnd);
      const to = this.settings.to > 0 ? Math.min(first + this.settings.to, fileEnd) : fileEnd;
      const stats = await track.computePacketStats(200).catch(() => null);
      let fps = clip.fps || (stats && stats.averagePacketRate) || 30;
      const total = Math.max(1, Math.round((to - from) * fps));
      // a long recording: a quick pass over all of it, then frame by frame around the best spots
      if (total > this.MAX_FRAMES) {
        const analysis = await this.analyseLong(clip, run, { input, track, first, from, to, fps }, progress);
        input.dispose && input.dispose();
        if (analysis) this.analysis = analysis;
        return analysis;
      }

      const small = new OffscreenCanvas(this.SMALL_W, this.SMALL_H);
      const ctx = small.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const dims = this.GRID_W * this.GRID_H * 3 + this.BINS * 3;
      const capped = Math.min(total + 2, this.MAX_FRAMES);
      let features = new Float32Array(capped * dims);
      const times = [];
      const sink = new Mediabunny.VideoSampleSink(track);
      let lastReport = 0;
      for await (const sample of sink.samples(from, to)) {
        if (run.cancel || times.length >= this.MAX_FRAMES) {
          sample.close();
          break;
        }
        if (times.length >= capped) {
          const grown = new Float32Array(Math.min(this.MAX_FRAMES, times.length * 2) * dims);
          grown.set(features);
          features = grown;
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'copy';
        sample.draw(ctx, 0, 0, this.SMALL_W, this.SMALL_H);
        sample.close();
        this.features(ctx.getImageData(0, 0, this.SMALL_W, this.SMALL_H).data, features, times.length * dims);
        times.push(sample.timestamp);
        const now = performance.now();
        if (now - lastReport > 100) {
          lastReport = now;
          progress((0.75 * times.length) / total, `Reading frame ${times.length} of ~${total}`);
        }
      }
      input.dispose && input.dispose();
      if (run.cancel) return null;
      const count = times.length;
      if (count < 8) throw new Error('Too few frames to look for loops');
      // the frame rate from the frames themselves (the median step)
      const steps = [];
      for (let i = 1; i < count; i++) steps.push(times[i] - times[i - 1]);
      steps.sort((x, y) => x - y);
      if (steps[steps.length >> 1] > 0) fps = 1 / steps[steps.length >> 1];

      // every frame against every other: the distance matrix, filled a block of rows at a time
      const matrix = await this.compareAll(features, count, dims, run, (i) =>
        progress(0.75 + 0.25 * (1 - ((count - i) / count) ** 2), `Comparing frames: ${i + 1} of ${count}`)
      );
      if (!matrix) return null;
      const analysis = {
        clipId: clip.id,
        name: clip.name,
        times,
        fps,
        count,
        matrix,
        features,
        dims,
        first, // the file's first timestamp
        width: track.displayWidth,
        height: track.displayHeight,
        mode: 'exact',
      };
      this.measure(analysis);
      this.analysis = analysis;
      this.findCandidates();
      await this.addDrift(clip, analysis, run, (done) =>
        progress(0.99, `Trying drift: ${Math.round(done * 100)}%`)
      );
      if (run.cancel) return null;
      return analysis;
    } finally {
      if (this.running === run) this.running = null;
    }
  },

  /* One frame (RGBA of SMALL_W × SMALL_H) → its grid of colours and its three histograms, into out at `at`. */
  features(data, out, at) {
    const gw = this.GRID_W;
    const gh = this.GRID_H;
    const bw = this.SMALL_W / gw;
    const bh = this.SMALL_H / gh;
    const grid = new Float32Array(gw * gh * 3);
    const bins = this.BINS;
    const hist = new Float32Array(bins * 3);
    for (let y = 0; y < this.SMALL_H; y++) {
      const gy = Math.floor(y / bh);
      for (let x = 0; x < this.SMALL_W; x++) {
        const p = (y * this.SMALL_W + x) * 4;
        const g = (gy * gw + Math.floor(x / bw)) * 3;
        grid[g] += data[p];
        grid[g + 1] += data[p + 1];
        grid[g + 2] += data[p + 2];
        hist[(data[p] * bins) >> 8]++;
        hist[bins + ((data[p + 1] * bins) >> 8)]++;
        hist[2 * bins + ((data[p + 2] * bins) >> 8)]++;
      }
    }
    const perCell = bw * bh;
    for (let k = 0; k < grid.length; k++) out[at + k] = grid[k] / perCell;
    const pixels = this.SMALL_W * this.SMALL_H;
    for (let k = 0; k < hist.length; k++) out[at + grid.length + k] = hist[k] / pixels;
  },

  /* Two frames' features (f at fi, g at gj, each gridDims of colour grid then the histograms, `dims` in all) →
     their distance: the grid's mean difference, half the patch that changes most (a small thing jumping shows
     even when the rest matches) and half the histograms' difference (each sums to 1: 0 … 2 a channel). */
  fineDistance(f, fi, g, gj, gridDims, dims) {
    let grid = 0;
    let peak = 0;
    for (let k = 0; k < gridDims; k += 3) {
      const patch =
        Math.abs(f[fi + k] - g[gj + k]) +
        Math.abs(f[fi + k + 1] - g[gj + k + 1]) +
        Math.abs(f[fi + k + 2] - g[gj + k + 2]);
      grid += patch;
      if (patch > peak) peak = patch;
    }
    let hist = 0;
    for (let k = gridDims; k < dims; k++) hist += Math.abs(f[fi + k] - g[gj + k]);
    return grid / gridDims / 255 + peak / 3 / 255 / 2 + hist / 6;
  },

  /* A frame's features: [array, offset] or null where the frame wasn't read (a long recording reads only the
     frames around its best spots, in analysis.fine by frame number). */
  featureAt(analysis, k) {
    if (analysis.fine) {
      const f = analysis.fine.get(k);
      return f ? [f, 0] : null;
    }
    return k >= 0 && k < analysis.count ? [analysis.features, k * analysis.dims] : null;
  },

  /* Two frames' distance, NaN where one wasn't read. */
  distance(analysis, i, j) {
    if (analysis.matrix) {
      const n = analysis.count;
      return i >= 0 && j >= 0 && i < n && j < n ? analysis.matrix[i * n + j] : NaN;
    }
    const a = this.featureAt(analysis, i);
    const b = this.featureAt(analysis, j);
    if (!a || !b) return NaN;
    return this.fineDistance(a[0], a[1], b[0], b[1], this.GRID_W * this.GRID_H * 3, analysis.dims);
  },

  /* The time of a frame in the file (an index into the frames read; in a long recording, its frame number). */
  time(analysis, k) {
    const times = analysis.times;
    if (!times) return analysis.first + (k + 0.25) / analysis.fps; // a quarter in, so it lands inside frame k
    if (k < 0) return times[0] + k / analysis.fps;
    if (k >= times.length) return times[times.length - 1] + (k - times.length + 1) / analysis.fps;
    return times[k];
  },

  /* What a jump from frame b−1 back to frame a costs: frame b against frame a, and the frames around them
     against each other (the motion carrying on through the seam). Lower is better. */
  cost(analysis, a, b) {
    let sum = 0;
    let weights = 0;
    for (const [k, w] of this.NEIGHBOURS) {
      const d = this.distance(analysis, a + k, b + k);
      if (d !== d) continue; // NaN: not read
      sum += d * w;
      weights += w;
    }
    return weights ? sum / weights : Infinity;
  },
  /* How differently the picture moves through a and through b: the change across a−2 … a+2 against the change
     across b−2 … b+2, in the colour grids (a loop whose ends look alike but move the opposite way jolts). */
  motion(analysis, a, b) {
    const k = 2;
    const read = (offset) => this.featureAt(analysis, a + offset) && this.featureAt(analysis, b + offset);
    // at the ends of what was read, over fewer frames (one side only), scaled up to match
    let before = k;
    while (before > 0 && !read(-before)) before--;
    let after = k;
    while (after > 0 && !read(after)) after--;
    if (before + after === 0 || !read(0)) return 0;
    const [fa0, a0] = this.featureAt(analysis, a - before);
    const [fa1, a1] = this.featureAt(analysis, a + after);
    const [fb0, b0] = this.featureAt(analysis, b - before);
    const [fb1, b1] = this.featureAt(analysis, b + after);
    const gridDims = this.GRID_W * this.GRID_H * 3;
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < gridDims; i += 3) {
      let patch = 0;
      for (let c = i; c < i + 3; c++)
        patch += Math.abs(fa1[a1 + c] - fa0[a0 + c] - (fb1[b1 + c] - fb0[b0 + c]));
      sum += patch;
      if (patch > peak) peak = patch;
    }
    return ((sum / gridDims / 255 + peak / 3 / 255 / 2) * 2 * k) / (before + after);
  },

  /* The full cost of a loop: the frames around the seam (cost) and how the motion carries on (motion). The
     candidate search sweeps every pair with cost alone, then ranks its best with this. */
  fullCost(analysis, a, b) {
    return this.cost(analysis, a, b) + this.motion(analysis, a, b);
  },

  NEIGHBOURS: [
    [0, 2],
    [-1, 1],
    [1, 1],
    [-2, 0.5],
    [2, 0.5],
  ],

  /* The two yardsticks of the score: the cost of a step between neighbouring frames (seamless) and of a jump
     between frames picked at random (as good as any cut), both the median over the clip. */
  measure(analysis) {
    // the frames read: all of them, or in a long recording the ones read around its best spots
    const frames = analysis.fine ? [...analysis.fine.keys()].sort((x, y) => x - y) : null;
    const n = frames ? frames.length : analysis.count;
    const at = (i) => (frames ? frames[i] : i);
    const near = [];
    for (let i = 0; i + 1 < n; i++)
      if (at(i + 1) === at(i) + 1) near.push(this.fullCost(analysis, at(i), at(i) + 1));
    const far = [];
    const random = seededRandom(n * 7919 + 17);
    const gap = frames ? Math.round(10 * analysis.fps) : Math.max(2, Math.floor(n / 10));
    for (let t = 0; t < 3000; t++) {
      const i = at(Math.floor(random() * n));
      const j = at(Math.floor(random() * n));
      if (Math.abs(i - j) >= gap) far.push(this.fullCost(analysis, Math.min(i, j), Math.max(i, j)));
    }
    const median = (list) => {
      list.sort((x, y) => x - y);
      return list.length ? list[list.length >> 1] : 0;
    };
    analysis.seamless = median(near);
    analysis.random = Math.max(median(far), analysis.seamless + 1e-6);
  },

  /* A cost → 0 … 1 (1: as alike as neighbouring frames). */
  score(analysis, cost) {
    return clamp(1 - (cost - analysis.seamless) / (analysis.random - analysis.seamless), 0, 1);
  },

  /* A pair as the panels show it. */
  candidate(analysis, a, b) {
    const cost = this.fullCost(analysis, a, b);
    return {
      a,
      b,
      frames: b - a,
      seconds: this.time(analysis, b) - this.time(analysis, a),
      cost,
      score: this.score(analysis, cost),
    };
  },

  /* The best pairs with a loop length in the settings' range, the best of each neighbourhood only (so the list
     isn't the same pair shifted by a frame), best first → analysis.candidates. */
  findCandidates(limit = 40) {
    const analysis = this.analysis;
    if (!analysis) return [];
    const n = analysis.count;
    const fps = analysis.fps;
    const shortest = Math.max(4, Math.round(this.settings.minLength * fps));
    const longest = Math.max(shortest, Math.round((this.settings.maxLength || 1e9) * fps));
    // the best pair in each block of the matrix…
    const block = Math.max(4, Math.round(fps / 3));
    const blocks = new Map();
    for (let a = 0; a < n; a++) {
      const lastB = Math.min(n - 1, a + longest); // b can be one past the analysed frames' end: not needed
      for (let b = a + shortest; b <= lastB; b++) {
        const cost = this.cost(analysis, a, b);
        const key = Math.floor(a / block) * 100000 + Math.floor(b / block);
        const best = blocks.get(key);
        if (!best || cost < best.cost) blocks.set(key, { a, b, cost });
      }
    }
    // …then the best few hundred of those ranked with the motion too, none within half a second of one picked
    const sorted = [...blocks.values()]
      .sort((x, y) => x.cost - y.cost)
      .slice(0, 600)
      .map((pair) => ({ ...pair, cost: this.fullCost(analysis, pair.a, pair.b) }))
      .sort((x, y) => x.cost - y.cost);
    const apart = Math.max(block, Math.round(fps / 2));
    const picked = [];
    for (const pair of sorted) {
      if (picked.length >= limit) break;
      if (picked.some((p) => Math.abs(p.a - pair.a) < apart && Math.abs(p.b - pair.b) < apart)) continue;
      picked.push(this.candidate(analysis, pair.a, pair.b));
    }
    analysis.candidates = picked;
    return picked;
  },

  /* Around a point picked on the map: the best pair within `radius` frames of (a, b) with an allowed length. */
  nearest(a, b, radius) {
    const analysis = this.analysis;
    const n = analysis.count;
    const fps = analysis.fps;
    const shortest = Math.max(4, Math.round(this.settings.minLength * fps));
    let best = null;
    for (let i = Math.max(0, a - radius); i <= Math.min(n - 1, a + radius); i++)
      for (let j = Math.max(0, b - radius); j <= Math.min(n - 1, b + radius); j++) {
        if (j - i < shortest) continue;
        const cost = this.fullCost(analysis, i, j);
        if (!best || cost < best.cost) best = { a: i, b: j, cost };
      }
    return best && this.candidate(analysis, best.a, best.b);
  },

  /* The file's frame number of an analysed frame (counting from the file's first frame). */
  frameNumber(analysis, index) {
    if (!analysis.times) return index;
    return Math.round((analysis.times[index] - analysis.first) * analysis.fps);
  },

  /* ── long recordings: a quick pass over all of it, then frame by frame around the best spots ── */

  COARSE_W: 8, // the quick pass's fingerprint: an 8 × 4 grid of colours and 8-bin histograms
  COARSE_H: 4,
  COARSE_BINS: 8,
  MAX_SAMPLES: 20000, // most fingerprints one quick pass takes (it samples further apart in longer files)
  REFINE: 30, //        spots the second pass reads frame by frame
  coarseCache: null, // the last quick pass: kept, so a new length range doesn't read the file again

  coarseDims() {
    return this.COARSE_W * this.COARSE_H * 3 + this.COARSE_BINS * 3;
  },

  /* One frame (RGBA of SMALL_W × SMALL_H) → its quick-pass fingerprint, into out at `at`. */
  coarseFeatures(data, out, at) {
    const gw = this.COARSE_W;
    const bw = this.SMALL_W / gw;
    const bh = this.SMALL_H / this.COARSE_H;
    const bins = this.COARSE_BINS;
    const gridDims = gw * this.COARSE_H * 3;
    for (let k = 0; k < this.coarseDims(); k++) out[at + k] = 0;
    for (let y = 0; y < this.SMALL_H; y++) {
      const gy = Math.floor(y / bh);
      for (let x = 0; x < this.SMALL_W; x++) {
        const p = (y * this.SMALL_W + x) * 4;
        const g = at + (gy * gw + Math.floor(x / bw)) * 3;
        out[g] += data[p];
        out[g + 1] += data[p + 1];
        out[g + 2] += data[p + 2];
        out[at + gridDims + ((data[p] * bins) >> 8)]++;
        out[at + gridDims + bins + ((data[p + 1] * bins) >> 8)]++;
        out[at + gridDims + 2 * bins + ((data[p + 2] * bins) >> 8)]++;
      }
    }
    for (let k = 0; k < gridDims; k++) out[at + k] /= bw * bh;
    const pixels = this.SMALL_W * this.SMALL_H;
    for (let k = gridDims; k < this.coarseDims(); k++) out[at + k] /= pixels;
  },

  /* The keyframes' times between from and to (read from the file's index, nothing decoded). */
  async keyTimes(track, from, to) {
    const sink = new Mediabunny.EncodedPacketSink(track);
    const options = { metadataOnly: true };
    const keys = [];
    let packet = (await sink.getKeyPacket(from, options)) || (await sink.getFirstPacket(options));
    while (packet && packet.timestamp < to) {
      if (packet.timestamp >= from - 1e-6) keys.push(packet.timestamp);
      packet = await sink.getNextKeyPacket(packet, options);
    }
    return keys;
  },

  /* Where the quick pass looks. Auto: the keyframes, where they're at most 2 s apart (a keyframe decodes on
     its own, so this skips nearly all the decoding), thinned to one every 0.4 s at most; otherwise (or with
     Sample set) one frame every so many seconds, which decodes the file through. → { targets, step, how } */
  sampleTimes(keys, from, to) {
    const every = this.settings.sample;
    const span = to - from;
    let step = Math.max(every > 0 ? every : 0.5, span / this.MAX_SAMPLES);
    if (!(every > 0) && keys.length > 2) {
      const gaps = [];
      for (let i = 1; i < keys.length; i++) gaps.push(keys[i] - keys[i - 1]);
      gaps.sort((x, y) => x - y);
      const gap = gaps[gaps.length >> 1];
      if (gap <= 2) {
        const targets = [];
        for (const key of keys)
          if (!targets.length || key - targets[targets.length - 1] >= step * 0.8) targets.push(key);
        return { targets, step: Math.max(step, gap), how: 'keyframes' };
      }
    }
    const targets = [];
    for (let t = from + step / 2; t < to; t += step) targets.push(t);
    return { targets, step, how: 'frames' };
  },

  /* The quick pass: a fingerprint of a frame every `step` seconds, streamed (the frames aren't kept). */
  async coarseScan(clip, run, file, progress) {
    const { track, from, to, first } = file;
    const key = `${clip.id}|${from}|${to}|${this.settings.sample}`;
    if (this.coarseCache && this.coarseCache.key === key) return this.coarseCache;
    this.coarseCache = null;
    progress(0, 'Listing keyframes…');
    const plan = this.sampleTimes(await this.keyTimes(track, from, to), from, to);
    const dims = this.coarseDims();
    const fp = new Float32Array(plan.targets.length * dims);
    const times = new Float64Array(plan.targets.length);
    const small = new OffscreenCanvas(this.SMALL_W, this.SMALL_H);
    const ctx = small.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const sink = new Mediabunny.VideoSampleSink(track);
    const started = performance.now();
    let n = 0;
    let last = -Infinity;
    let lastReport = 0;
    for await (const sample of sink.samplesAtTimestamps(plan.targets)) {
      if (run.cancel) {
        if (sample) sample.close();
        break;
      }
      if (!sample) continue;
      if (sample.timestamp <= last + 1e-6 || n >= times.length) {
        sample.close(); // the same frame for two targets
        continue;
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'copy';
      sample.draw(ctx, 0, 0, this.SMALL_W, this.SMALL_H);
      this.coarseFeatures(ctx.getImageData(0, 0, this.SMALL_W, this.SMALL_H).data, fp, n * dims);
      times[n++] = last = sample.timestamp;
      sample.close();
      const now = performance.now();
      if (now - lastReport > 150) {
        lastReport = now;
        const done = (last - from) / (to - from);
        const left = done > 0.01 ? ((now - started) / 1000) * (1 / done - 1) : NaN;
        progress(
          0.7 * done,
          `Quick pass: ${this.clock(last - first)} of ${this.clock(to - first)}` +
            (isFinite(left) ? `, ${this.clock(left, 0)} left` : '')
        );
      }
    }
    if (run.cancel) return null;
    const scan = {
      key,
      n,
      dims,
      fp,
      times: times.subarray(0, n),
      step: plan.step,
      how: plan.how,
      seconds: (performance.now() - started) / 1000,
    };
    this.coarseCache = scan;
    return scan;
  },

  /* Every pair of fingerprints with a length in range → the best few spots, apart from each other, and the
     similarity map. A fingerprint is also compared with the points halfway to its neighbours, so a match
     between two samples taken out of step (up to half a step) still shows. */
  async sweep(scan, run, progress) {
    const { n, fp, dims, times, step } = scan;
    const gridDims = this.COARSE_W * this.COARSE_H * 3;
    const shortest = this.settings.minLength;
    const longest = this.settings.maxLength > 0 ? this.settings.maxLength : Infinity;
    // the halfway points
    const mids = new Float32Array(Math.max(0, n - 1) * dims);
    for (let j = 0; j + 1 < n; j++)
      for (let c = 0; c < dims; c++) mids[j * dims + c] = (fp[j * dims + c] + fp[(j + 1) * dims + c]) / 2;
    const d = (i, j) => {
      let best = this.fineDistance(fp, i * dims, fp, j * dims, gridDims, dims);
      if (j > 0) best = Math.min(best, this.fineDistance(fp, i * dims, mids, (j - 1) * dims, gridDims, dims));
      if (j + 1 < n) best = Math.min(best, this.fineDistance(fp, i * dims, mids, j * dims, gridDims, dims));
      return best;
    };
    const size = 256;
    const map = new Float32Array(size * size).fill(Infinity);
    const t0 = times[0];
    const span = Math.max(times[n - 1] - t0, 1e-3);
    const block = Math.max(2, 2 * step);
    const blocks = new Map();
    const lagMin = Math.max(1, Math.floor(shortest / step) - 1);
    const lagMax = Math.min(n - 1, isFinite(longest) ? Math.ceil(longest / step) + 1 : n - 1);
    let lastYield = performance.now();
    const row = new Float32Array(n);
    for (let lag = lagMin; lag <= lagMax; lag++) {
      const m = n - lag;
      for (let i = 0; i < m; i++) {
        const length = times[i + lag] - times[i];
        row[i] = length >= shortest - step && length <= longest + step ? d(i, i + lag) : NaN;
      }
      for (let i = 0; i < m; i++) {
        if (row[i] !== row[i]) continue;
        // the samples either side along the diagonal (the picture carries on)
        let sum = 2 * row[i];
        let weights = 2;
        if (i > 0 && row[i - 1] === row[i - 1]) (sum += row[i - 1]), weights++;
        if (i + 1 < m && row[i + 1] === row[i + 1]) (sum += row[i + 1]), weights++;
        const cost = sum / weights;
        const ta = times[i];
        const tb = times[i + lag];
        const cell =
          Math.min(size - 1, Math.floor(((ta - t0) / span) * size)) * size +
          Math.min(size - 1, Math.floor(((tb - t0) / span) * size));
        if (cost < map[cell]) map[cell] = cost;
        const key = Math.floor((ta - t0) / block) * 1e6 + Math.floor((tb - t0) / block);
        const best = blocks.get(key);
        if (!best || cost < best.cost) blocks.set(key, { i, j: i + lag, cost });
      }
      if (performance.now() - lastYield > 40) {
        progress(0.7 + (0.1 * (lag - lagMin)) / Math.max(1, lagMax - lagMin), 'Comparing the fingerprints…');
        await new Promise((resolve) => setTimeout(resolve, 0));
        lastYield = performance.now();
        if (run.cancel) return null;
      }
    }
    const apart = Math.max(2, 2 * step);
    const spots = [];
    for (const pair of [...blocks.values()].sort((x, y) => x.cost - y.cost)) {
      if (spots.length >= this.REFINE) break;
      const ta = times[pair.i];
      const tb = times[pair.j];
      if (spots.some((s) => Math.abs(times[s.i] - ta) < apart && Math.abs(times[s.j] - tb) < apart)) continue;
      spots.push(pair);
    }
    return { spots, map: { data: map, size, t0, span } };
  },

  /* Read the frames around these times (seconds in the file, ± pad) into analysis.fine, frame by frame. */
  async readAround(clip, analysis, centres, pad, run, progress = () => {}) {
    const fps = analysis.fps;
    const windows = centres
      .map((t) => [t - pad, t + pad])
      .sort((x, y) => x[0] - y[0])
      .reduce((list, w) => {
        const last = list[list.length - 1];
        if (last && w[0] <= last[1] + 1 / fps) last[1] = Math.max(last[1], w[1]);
        else list.push([...w]);
        return list;
      }, []);
    const { input, track } = await this.openTrack(clip);
    const sink = new Mediabunny.VideoSampleSink(track);
    const small = new OffscreenCanvas(this.SMALL_W, this.SMALL_H);
    const ctx = small.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    try {
      for (let w = 0; w < windows.length; w++) {
        const [start, end] = windows[w];
        const first = Math.max(0, Math.round((start - analysis.first) * fps));
        const last = Math.round((end - analysis.first) * fps);
        let all = true;
        for (let k = first; k <= last && all; k++) all = analysis.fine.has(k);
        if (all) continue;
        for await (const sample of sink.samples(Math.max(analysis.first, start), end)) {
          if (run && run.cancel) {
            sample.close();
            break;
          }
          const k = Math.round((sample.timestamp - analysis.first) * fps);
          if (!analysis.fine.has(k)) {
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'copy';
            sample.draw(ctx, 0, 0, this.SMALL_W, this.SMALL_H);
            const features = new Float32Array(analysis.dims);
            this.features(ctx.getImageData(0, 0, this.SMALL_W, this.SMALL_H).data, features, 0);
            analysis.fine.set(k, features);
          }
          sample.close();
        }
        if (run && run.cancel) return;
        progress((w + 1) / windows.length);
      }
    } finally {
      input.dispose && input.dispose();
    }
  },

  /* Every frame against every other → the distance matrix (count × count), or null when cancelled */
  async compareAll(features, count, dims, run, progress = () => {}) {
    const matrix = new Float32Array(count * count);
    const gridDims = this.GRID_W * this.GRID_H * 3;
    for (let i = 0; i < count; i++) {
      const fi = i * dims;
      for (let j = i + 1; j < count; j++) {
        const distance = this.fineDistance(features, fi, features, j * dims, gridDims, dims);
        matrix[i * count + j] = distance;
        matrix[j * count + i] = distance;
      }
      if (i % 40 === 39) {
        progress(i);
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (run.cancel) return null;
      }
    }
    return matrix;
  },

  /* Out of the Library view: the matrix goes (up to 64 MB); the frames' features stay, so the loops found, their
     scores and the map do too (without it, distance() compares the features each time). */
  rest() {
    if (this.waking) this.waking.cancel = true;
    this.waking = null;
    if (this.analysis && this.analysis.matrix) this.analysis.matrix = null;
  },

  /* Back in the Library: the matrix again, in the background. */
  async wake() {
    const analysis = this.analysis;
    if (!analysis || analysis.fine || analysis.matrix || this.waking) return;
    const run = (this.waking = { cancel: false });
    const matrix = await this.compareAll(analysis.features, analysis.count, analysis.dims, run);
    if (matrix && !run.cancel) analysis.matrix = matrix;
    if (this.waking === run) this.waking = null;
  },

  /* The best frame pair within ± range seconds of (ta, tb), with a length in the settings' range. */
  bestAround(analysis, ta, tb, range) {
    const fps = analysis.fps;
    const frame = (t) => Math.round((t - analysis.first) * fps);
    const shortest = Math.max(4, Math.round(this.settings.minLength * fps));
    const longest = this.settings.maxLength > 0 ? Math.round(this.settings.maxLength * fps) : Infinity;
    const r = Math.ceil(range * fps);
    let best = null;
    for (let a = Math.max(0, frame(ta) - r); a <= frame(ta) + r; a++) {
      if (!analysis.fine.has(a)) continue;
      for (let b = frame(tb) - r; b <= frame(tb) + r; b++) {
        if (b - a < shortest || b - a > longest || !analysis.fine.has(b)) continue;
        const cost = this.fullCost(analysis, a, b);
        if (!best || cost < best.cost) best = { a, b, cost };
      }
    }
    return best;
  },

  /* A long recording: the quick pass (or the one kept from last time), the sweep, then the spots it found read
     frame by frame. file: { input, track, first, from, to, fps }. → the analysis, or null when cancelled. */
  async analyseLong(clip, run, file, progress) {
    const { track, first, from, to, fps } = file;
    const scan = await this.coarseScan(clip, run, file, progress);
    if (!scan) return null;
    if (scan.n < 8) throw new Error('Too few frames read to look for loops');
    const swept = await this.sweep(scan, run, progress);
    if (!swept) return null;
    const fileEnd = await track.computeDuration();
    const analysis = {
      clipId: clip.id,
      name: clip.name,
      mode: 'long',
      fps,
      first,
      count: Math.round((fileEnd - first) * fps),
      width: track.displayWidth,
      height: track.displayHeight,
      dims: this.GRID_W * this.GRID_H * 3 + this.BINS * 3,
      fine: new Map(),
      scan,
      map: swept.map,
      range: [from, to],
    };
    const pad = scan.step + 3 / fps;
    const centres = [];
    for (const spot of swept.spots) centres.push(scan.times[spot.i], scan.times[spot.j]);
    const started = performance.now();
    await this.readAround(clip, analysis, centres, pad, run, (done) =>
      progress(0.8 + 0.18 * done, `Checking ${swept.spots.length} spots frame by frame…`)
    );
    if (run.cancel) return null;
    analysis.refineSeconds = (performance.now() - started) / 1000;
    const found = [];
    for (const spot of swept.spots) {
      const best = this.bestAround(analysis, scan.times[spot.i], scan.times[spot.j], scan.step);
      if (best) found.push(best);
    }
    this.measure(analysis);
    found.sort((x, y) => x.cost - y.cost);
    const apart = Math.round(fps / 2);
    const picked = [];
    for (const pair of found)
      if (!picked.some((p) => Math.abs(p.a - pair.a) < apart && Math.abs(p.b - pair.b) < apart))
        picked.push(this.candidate(analysis, pair.a, pair.b));
    analysis.candidates = picked;
    await this.addDrift(clip, analysis, run, (done) =>
      progress(0.99, `Trying drift: ${Math.round(done * 100)}%`)
    );
    if (run.cancel) return null;
    return analysis;
  },

  /* Long recordings: try the spot at these times (from the map), reading its frames first. */
  async tryAround(clip, ta, tb) {
    const analysis = this.analysis;
    const range = Math.max(0.5, analysis.scan.step);
    await this.readAround(clip, analysis, [ta, tb], range + 3 / analysis.fps, null);
    const best = this.bestAround(analysis, ta, tb, range);
    return best && this.candidate(analysis, best.a, best.b);
  },

  /* Long recordings: make sure the frames around a and b (± 0.3 s) are read, for nudging. */
  async readFrames(clip, a, b) {
    const analysis = this.analysis;
    if (!analysis.fine) return;
    const need = [a, b].filter((k) => [-3, 3].some((d) => !analysis.fine.has(k + d)));
    if (need.length)
      await this.readAround(
        clip,
        analysis,
        need.map((k) => this.time(analysis, k)),
        0.3,
        null
      );
  },

  /* Seconds → "1:02:03.4" (or "2:03.4" under an hour). */
  clock(seconds, decimals = 1) {
    if (!isFinite(seconds)) return '–';
    const hours = Math.floor(seconds / 3600);
    const rest = fmtTime(seconds - hours * 3600, decimals);
    return hours ? `${hours}:${rest.padStart(decimals ? 6 + decimals : 5, '0')}` : rest;
  },

  /* ── drift: a loop whose end is its start moved a little (a slow pan or zoom) ── */

  /* The part of the frame shown at loop time t (0 … length; a little outside for blends): null without drift,
     else { cx, cy, w } in 0–1 of the frame (centre, and width and height as a share of the frame's). The
     window moves steadily from the start's crop to the end's, so the last frame, seen through the end's crop,
     lines up with the first, seen through the start's. */
  cropAt(candidate, t) {
    const drift = candidate.drift;
    if (!drift) return null;
    const u = t / candidate.frames;
    const w = Math.min(1, drift.w0 * drift.r ** (u - 0.5));
    const cx = clamp(0.5 + drift.dx * (u - 0.5), w / 2, 1 - w / 2);
    const cy = clamp(0.5 + drift.dy * (u - 0.5), w / 2, 1 - w / 2);
    return { cx, cy, w };
  },

  /* Draw `source` (a frame, bitmap or canvas) into ctx at w × h, through `crop` (or whole). */
  drawView(ctx, source, crop, w, h) {
    if (!crop) return ctx.drawImage(source, 0, 0, w, h);
    const sw = source.displayWidth || source.width;
    const sh = source.displayHeight || source.height;
    ctx.drawImage(
      source,
      (crop.cx - crop.w / 2) * sw,
      (crop.cy - crop.w / 2) * sh,
      crop.w * sw,
      crop.w * sh,
      0,
      0,
      w,
      h
    );
  },

  DRIFT_SEARCH: 12, // loops the drift search tries (the best plain ones short of seamless)
  DRIFT_SLIDE: 6, //  frames the out point may move with drift (the plain search's pick was made without it)
  DRIFT_SEAM: [0], //  frames either side of the seam the quick search compares
  DRIFT_GAIN: 0.85, // a drifted loop is listed when it costs at most this share of the same loop without

  /* Try drift on the best loops that aren't seamless: for each, the zoom and x/y travel (within
     settings.drift, the share of the frame given up at each side) that makes its end line up with its start
     best, checked on the frames around the seam like any loop; one that's clearly better joins the list beside
     the plain one. */
  async addDrift(clip, analysis, run, progress = () => {}) {
    const margin = this.settings.drift;
    if (!(margin > 0) || !analysis.candidates) return;
    const tries = analysis.candidates.filter((c) => !c.drift && c.score < 0.97).slice(0, this.DRIFT_SEARCH);
    if (!tries.length) return;
    const indexes = [];
    const slide = this.DRIFT_SLIDE;
    for (const c of tries) {
      for (let k = -2; k <= 2; k++) indexes.push(c.a + k);
      for (let k = -slide - 2; k <= slide + 2; k++) indexes.push(c.b + k);
    }
    const frames = await this.readBitmaps(clip, analysis, indexes, 320);
    try {
      let done = 0;
      for (const candidate of tries) {
        if (run && run.cancel) return;
        const drifted = this.driftFor(analysis, candidate, frames, margin);
        if (drifted) analysis.candidates.push(drifted);
        progress(++done / tries.length);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      for (const bitmap of frames.values()) bitmap.close();
    }
    analysis.candidates.sort((x, y) => x.cost - y.cost);
  },

  /* Decode these frames at `width` → Map index → ImageBitmap. */
  async readBitmaps(clip, analysis, indexes, width) {
    const wanted = [...new Set(indexes)].filter((i) => i >= 0 && i < analysis.count).sort((x, y) => x - y);
    const { input, track } = await this.openTrack(clip);
    const height = Math.round((width * track.displayHeight) / track.displayWidth / 2) * 2;
    const sink = new Mediabunny.CanvasSink(track, { width, height, fit: 'fill' });
    const frames = new Map();
    let n = 0;
    try {
      for await (const wrapped of sink.canvasesAtTimestamps(wanted.map((i) => this.time(analysis, i)))) {
        const index = wanted[n++];
        if (wrapped) frames.set(index, await createImageBitmap(wrapped.canvas));
      }
    } finally {
      input.dispose && input.dispose();
    }
    return frames;
  },

  /* The best drift for one loop → a drifted copy of the candidate, or null when drift doesn't help enough. */
  driftFor(analysis, candidate, frames, margin) {
    const small = (this.driftCanvas ||= new OffscreenCanvas(this.SMALL_W, this.SMALL_H));
    const ctx = small.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const dims = analysis.dims;
    const gridDims = this.GRID_W * this.GRID_H * 3;
    const view = (index, crop) => {
      const bitmap = frames.get(index);
      if (!bitmap) return null;
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'copy';
      this.drawView(ctx, bitmap, crop, this.SMALL_W, this.SMALL_H);
      const features = new Float32Array(dims);
      this.features(ctx.getImageData(0, 0, this.SMALL_W, this.SMALL_H).data, features, 0);
      return features;
    };
    const w0 = 1 - 2 * margin;
    const trial = (dx, dy, r, c = candidate) => ({ ...c, drift: { dx, dy, r, w0 } });
    // the seam alone, for the search: frame b through the end's crop against frame a through the start's, drawn
    // 32 × 18 (which averages the grain away) and compared pixel by pixel
    const tiny = (this.driftTiny ||= new OffscreenCanvas(32, 18));
    const tctx = tiny.getContext('2d', { willReadFrequently: true });
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = 'high';
    const quick = (index, crop) => {
      const bitmap = frames.get(index);
      if (!bitmap) return null;
      tctx.globalAlpha = 1;
      tctx.globalCompositeOperation = 'copy';
      this.drawView(tctx, bitmap, crop, 32, 18);
      return tctx.getImageData(0, 0, 32, 18).data;
    };
    // (DRIFT_SEAM: the frames compared, from the seam; more of them made the search worse in tests, not better)
    const seam = (c) => {
      let sum = 0;
      for (const k of this.DRIFT_SEAM) {
        const pa = quick(c.a + k, this.cropAt(c, k));
        const pb = quick(c.b + k, this.cropAt(c, c.frames + k));
        if (!pa || !pb) continue;
        for (let p = 0; p < pa.length; p += 4)
          sum += Math.abs(pa[p] - pb[p]) + Math.abs(pa[p + 1] - pb[p + 1]) + Math.abs(pa[p + 2] - pb[p + 2]);
      }
      return sum;
    };
    const fits = (dx, dy, r) => {
      const w = w0 * Math.max(r ** 0.5, r ** -0.5);
      return w <= 1 && Math.abs(dx) / 2 + w / 2 <= 0.5 + 1e-9 && Math.abs(dy) / 2 + w / 2 <= 0.5 + 1e-9;
    };
    // coarse to fine: each stage a grid of travels (and three zooms) around the best so far, finer each time
    const search = (c, start, stages) => {
      let best = { ...start, d: seam(trial(start.dx, start.dy, start.r, c)) };
      let reach = stages[0][1];
      let zoom = stages[0][2];
      for (const [steps] of stages) {
        const centre = best;
        for (let i = -steps; i <= steps; i++)
          for (let j = -steps; j <= steps; j++)
            for (const z of [1 / zoom, 1, zoom]) {
              const dx = centre.dx + (i / steps) * reach;
              const dy = centre.dy + (j / steps) * reach;
              const r = centre.r * z;
              if ((i || j || z !== 1) && fits(dx, dy, r)) {
                const d = seam(trial(dx, dy, r, c));
                if (d < best.d) best = { dx, dy, r, d };
              }
            }
        reach /= steps;
        zoom = Math.sqrt(zoom);
      }
      return best;
    };
    // the whole seam, through the crops of each frame's place in the loop
    const full = (c) => {
      const fine = new Map();
      for (let k = -2; k <= 2; k++) {
        const fa = view(c.a + k, this.cropAt(c, k));
        const fb = view(c.b + k, this.cropAt(c, c.frames + k));
        if (fa) fine.set(10 + k, fa);
        if (fb) fine.set(20 + k, fb);
      }
      return this.fullCost({ fine, dims, count: 40 }, 10, 20);
    };
    const shortest = Math.max(4, Math.round(this.settings.minLength * analysis.fps));
    // a search over the whole margin, half of it and a quarter (more room can find a worse fit that only
    // looks good small), each with the out point a few frames either way; the best by the whole seam wins
    let winner = null;
    for (const reach of [margin, margin / 2, margin / 4]) {
      const around = search(candidate, { dx: 0, dy: 0, r: 1 }, [[8, 2 * reach, 1 + reach], [2], [2], [2]]);
      let best = around;
      let pick = candidate;
      const fine = [[2, (2 * reach) / 8, Math.sqrt(Math.sqrt(1 + reach))]];
      for (let k = -this.DRIFT_SLIDE; k <= this.DRIFT_SLIDE; k++) {
        if (!k || candidate.frames + k < shortest || !frames.has(candidate.b + k)) continue;
        const moved = this.candidate(analysis, candidate.a, candidate.b + k);
        const found = search(moved, around, fine);
        if (found.d < best.d) {
          best = found;
          pick = moved;
        }
      }
      best = search(pick, best, [[2, (2 * reach) / 32, Math.sqrt(Math.sqrt(Math.sqrt(1 + reach)))], [2]]);
      if (!best.dx && !best.dy && best.r === 1) continue;
      const drifted = trial(best.dx, best.dy, best.r, pick);
      // against the same loop zoomed in but still (the zoom alone changes the numbers a little)
      const ratio = full(drifted) / full(trial(0, 0, 1, pick));
      if (!winner || ratio * pick.cost < winner.cost) winner = { ...drifted, cost: pick.cost * ratio, ratio };
    }
    if (!winner || !(winner.ratio < this.DRIFT_GAIN)) return null;
    delete winner.ratio;
    return { ...winner, score: this.score(analysis, winner.cost) };
  },

  /* How much a drift moves, for the panels: "drift 2.1% →, 0.8% ↓, zoom +1.2%" */
  driftText(drift) {
    if (!drift) return '';
    const pct = (v) => `${(Math.abs(v) * 100).toFixed(1)}%`;
    const parts = [];
    if (Math.abs(drift.dx) > 0.0005) parts.push(`${pct(drift.dx)} ${drift.dx > 0 ? '→' : '←'}`);
    if (Math.abs(drift.dy) > 0.0005) parts.push(`${pct(drift.dy)} ${drift.dy > 0 ? '↓' : '↑'}`);
    if (Math.abs(drift.r - 1) > 0.0005) parts.push(`zoom ${drift.r < 1 ? 'in' : 'out'} ${pct(drift.r - 1)}`);
    return `drift ${parts.join(', ') || 'none'} (zoomed in ${pct(1 / drift.w0 - 1)})`;
  },

  /* ── blending ── */

  /* Blend frames suggested for a score: none when it's seamless, more the less alike the ends are. */
  suggestedBlend(analysis, candidate) {
    if (candidate.score >= 0.95) return 0;
    return Math.round(analysis.fps * (0.15 + (1 - candidate.score) * 1.2));
  },

  /* The blend a loop gets: { mode, frames, side: 'tail' | 'head' }. The tail takes frames from before the in
     point, the head from after the out point; frames are cut to what the clip has and to half the loop. */
  blendFor(analysis, candidate) {
    const mode = this.settings.blend;
    let frames =
      this.settings.blendFrames >= 0 ? this.settings.blendFrames : this.suggestedBlend(analysis, candidate);
    if (mode === 'cut') frames = 0;
    frames = Math.min(frames, Math.floor(candidate.frames / 2));
    const before = candidate.a; //                         analysed frames before the in point
    const after = analysis.count - candidate.b; //         from the out point on
    let side = 'tail';
    if (before < frames) {
      if (after >= frames) side = 'head';
      else {
        side = after > before ? 'head' : 'tail';
        frames = Math.max(before, after);
      }
    }
    return { mode: frames ? mode : 'cut', frames, side };
  },

  /* Output frame t of the loop (0 … length−1) → [frame index, partner index or −1, partner's weight 0 … 1, the
     partner's place in the loop (for its drift: t − length or t + length)]. */
  plan(candidate, blend, t) {
    const length = candidate.frames;
    const main = candidate.a + t;
    const n = blend.frames;
    if (!n) return [main, -1, 0, 0];
    if (blend.side === 'tail' && t >= length - n) {
      // the frames before the in point fade in, so the end leads into the first frame (the next lap's: its drift
      // is the next lap's too)
      return [main, main - length, (t - (length - n) + 1) / (n + 1), t - length];
    }
    if (blend.side === 'head' && t < n) {
      // the frames after the out point fade out, so the start carries on from the last frame
      return [main, main + length, (n - t) / (n + 1), t + length];
    }
    return [main, -1, 0, 0];
  },

  /* Draw a blended frame: `main` with `partner` mixed in at `weight` (both canvases or frames of w × h) into ctx.
     `scratch` is a canvas of the same size for the pixel modes; `seed` fixes the dissolve's grain; `crops` the
     part of each frame shown (drift, see cropAt; none: all of it). */
  mix(ctx, main, partner, weight, mode, w, h, scratch, seed = 1, crops = []) {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'copy';
    this.drawView(ctx, main, crops[0], w, h);
    ctx.globalCompositeOperation = 'source-over';
    if (!partner || weight <= 0 || mode === 'cut') return;
    if (mode === 'crossfade' || mode === 'ease') {
      ctx.globalAlpha = mode === 'ease' ? weight * weight * (3 - 2 * weight) : weight;
      this.drawView(ctx, partner, crops[1], w, h);
      ctx.globalAlpha = 1;
      return;
    }
    // dissolve / luma: the partner's pixels show where a threshold says, the rest stays the main frame
    const sctx = scratch.getContext('2d', { willReadFrequently: true });
    sctx.globalAlpha = 1;
    sctx.globalCompositeOperation = 'copy';
    this.drawView(sctx, partner, crops[1], w, h);
    const image = sctx.getImageData(0, 0, w, h);
    const data = image.data;
    if (mode === 'dissolve') {
      const grain = this.grain(w, h, seed);
      for (let p = 0, q = 3; p < grain.length; p++, q += 4) data[q] = grain[p] < weight ? 255 : 0;
    } else {
      // bright parts of the incoming frame first, with a soft edge
      const soft = 0.12;
      const edge = weight * (1 + 2 * soft) - soft;
      for (let q = 0; q < data.length; q += 4) {
        const key = 1 - (data[q] * 0.2126 + data[q + 1] * 0.7152 + data[q + 2] * 0.0722) / 255;
        data[q + 3] = Math.round(255 * clamp((edge - key) / soft + 0.5, 0, 1));
      }
    }
    sctx.putImageData(image, 0, 0);
    ctx.drawImage(scratch, 0, 0, w, h);
  },

  /* The dissolve's grain: a seeded random value per pixel, the same for every frame of a loop. */
  grain(w, h, seed) {
    const key = `${w}x${h}:${seed}`;
    if (this.grainKey !== key) {
      const random = seededRandom(seed);
      this.grainCache = new Float32Array(w * h);
      for (let p = 0; p < this.grainCache.length; p++) this.grainCache[p] = random();
      this.grainKey = key;
    }
    return this.grainCache;
  },

  /* ── preview frames: decoded small, on demand, kept a while ── */

  previewFrames: new Map(), // index → ImageBitmap
  previewOrder: [],

  /* Make sure these frame indexes of the analysed clip are decoded (at PREVIEW_W wide). */
  async loadPreview(clip, indexes) {
    const analysis = this.analysis;
    if (!analysis || analysis.clipId !== clip.id) return;
    const wanted = [...new Set(indexes)]
      .filter((i) => i >= 0 && i < analysis.count && !this.previewFrames.has(i))
      .sort((x, y) => x - y);
    if (!wanted.length) return;
    const { input, track } = await this.openTrack(clip);
    const height = Math.round((this.PREVIEW_W * track.displayHeight) / track.displayWidth / 2) * 2;
    const sink = new Mediabunny.CanvasSink(track, { width: this.PREVIEW_W, height, fit: 'fill' });
    let n = 0;
    for await (const wrapped of sink.canvasesAtTimestamps(wanted.map((i) => this.time(analysis, i)))) {
      const index = wanted[n++];
      if (!wrapped || this.analysis !== analysis) continue;
      this.previewFrames.set(index, await createImageBitmap(wrapped.canvas));
      this.previewOrder.push(index);
    }
    input.dispose && input.dispose();
    // keep the newest CACHE frames
    while (this.previewOrder.length > this.CACHE) {
      const old = this.previewOrder.shift();
      if (indexes.includes(old)) continue;
      const bitmap = this.previewFrames.get(old);
      if (bitmap) bitmap.close();
      this.previewFrames.delete(old);
    }
  },

  dropPreview() {
    for (const bitmap of this.previewFrames.values()) bitmap.close();
    this.previewFrames.clear();
    this.previewOrder = [];
  },

  /* The output frames the seam preview plays: the last `seam` seconds of the loop, then its first. */
  seamFrames(candidate, fps) {
    const side = Math.min(Math.round(this.settings.seam * fps), Math.floor(candidate.frames / 2));
    const list = [];
    for (let t = candidate.frames - side; t < candidate.frames; t++) list.push(t);
    for (let t = 0; t < side; t++) list.push(t);
    return list;
  },

  /* Every source frame the seam preview needs. */
  seamSources(candidate, blend, fps) {
    const sources = [];
    for (const t of this.seamFrames(candidate, fps)) {
      const [main, partner] = this.plan(candidate, blend, t);
      sources.push(main);
      if (partner >= 0) sources.push(partner);
    }
    return sources;
  },

  /* ── using a loop ── */

  /* The clip's in/out points on the loop (a straight cut: blends need a loop clip). */
  useMarks(clip, candidate) {
    const analysis = this.analysis;
    const zero = clip.start || analysis.first;
    const mark = UI.marks(clip.id);
    // a millisecond in, so the frame at the in point is the one shown (not the one before it)
    mark.in = Math.max(0, this.time(analysis, candidate.a) - zero + 0.001);
    mark.out = this.time(analysis, candidate.b) - zero + 0.001;
    Project.changed('marks', { apart: true });
  },

  fileName(clip, candidate) {
    const analysis = this.analysis;
    const base = clip.name.replace(/\.[^.]*$/, '');
    const drift = candidate.drift ? '-drift' : '';
    return `${base}-loop-${this.frameNumber(analysis, candidate.a)}-${this.frameNumber(analysis, candidate.b)}${drift}.mp4`;
  },

  /* Write the loop (blended) as an MP4 at the clip's size and frame rate → File. progress(fraction). */
  async render(clip, candidate, progress = () => {}) {
    const analysis = this.analysis;
    const blend = this.blendFor(analysis, candidate);
    const { input, track } = await this.openTrack(clip);
    const w = Math.max(2, Math.round(track.displayWidth / 2) * 2);
    const h = Math.max(2, Math.round(track.displayHeight / 2) * 2);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    const scratch = new OffscreenCanvas(w, h);
    const codec = await Mediabunny.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], {
      width: w,
      height: h,
    });
    if (!codec) throw new Error("This browser can't encode video at this size");
    const target = new Mediabunny.BufferTarget();
    const output = new Mediabunny.Output({
      format: new Mediabunny.Mp4OutputFormat({ fastStart: 'in-memory' }),
      target,
    });
    const fps = analysis.fps;
    const source = new Mediabunny.CanvasSource(canvas, {
      codec,
      bitrate: Mediabunny.QUALITY_VERY_HIGH, // grain costs bits
      keyFrameInterval: 1,
    });
    output.addVideoTrack(source, { frameRate: Math.round(fps * 1000) / 1000 });
    await output.start();

    const time = (k) => this.time(analysis, k);
    const length = candidate.frames;
    // the loop's own frames in one pass, the blend's partners from a second reader
    const mainSink = new Mediabunny.VideoSampleSink(track);
    const main = mainSink.samples(time(candidate.a), time(candidate.b));
    let partners = null;
    if (blend.frames) {
      const firstPartner = blend.side === 'tail' ? candidate.a - blend.frames : candidate.b;
      const end = firstPartner + blend.frames;
      const partnerSink = new Mediabunny.VideoSampleSink(track);
      partners = partnerSink.samples(time(firstPartner), time(end));
    }
    const seed = (candidate.a * 7919 + candidate.b) | 0;
    try {
      for (let t = 0; t < length; t++) {
        const next = await main.next();
        if (next.done) throw new Error(`The clip ended early (frame ${t + 1} of ${length})`);
        const sample = next.value;
        const [, partnerIndex, weight, partnerT] = this.plan(candidate, blend, t);
        let partner = null;
        if (partnerIndex >= 0 && partners) {
          const got = await partners.next();
          partner = got.done ? null : got.value;
        }
        const mainFrame = sample.toVideoFrame();
        const partnerFrame = partner ? partner.toVideoFrame() : null;
        this.mix(ctx, mainFrame, partnerFrame, weight, blend.mode, w, h, scratch, seed, [
          this.cropAt(candidate, t),
          this.cropAt(candidate, partnerT),
        ]);
        mainFrame.close();
        if (partnerFrame) partnerFrame.close();
        sample.close();
        if (partner) partner.close();
        await source.add(t / fps, 1 / fps);
        if (t % 10 === 0) progress(t / length);
      }
    } finally {
      await main.return();
      if (partners) await partners.return();
      input.dispose && input.dispose();
    }
    source.close();
    await output.finalize();
    progress(1);
    return new File([target.buffer], this.fileName(clip, candidate), { type: 'video/mp4' });
  },

  /* Keep a loop file in this browser and add it to the library's Loops folder → its clip id. */
  addToLibrary(file) {
    const path = `${this.FOLDER}/${file.name}`;
    GeneratedStore.put({ key: path, blob: file, loop: true }).catch((error) =>
      console.warn('Could not keep the loop', error)
    );
    Library.add([{ file, path }]);
    return path;
  },

  /* Save a file to the computer: Chrome's save dialog, or a download where there's none. → false if cancelled */
  async save(file) {
    if (window.showSaveFilePicker) {
      let handle;
      try {
        handle = await window.showSaveFilePicker({
          suggestedName: file.name,
          types: [{ description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }],
        });
      } catch (error) {
        if (error && error.name === 'AbortError') return false;
        throw error;
      }
      const writable = await handle.createWritable();
      await writable.write(file);
      await writable.close();
      return true;
    }
    const url = URL.createObjectURL(file);
    const link = el('a', { href: url, download: file.name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  },
};
