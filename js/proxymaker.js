/* proxymaker.js: making proxies inside the app, so adding a folder is all it takes.
 *
 * Defines: ProxyStore, ProxyMaker
 *
 * After clips are added, each clip taller than 1.5 × the proxy size gets a small H.264 copy (240p unless the
 * Library says otherwise). Chrome makes it itself (Mediabunny: decode, scale down, encode), one clip at a time.
 * Clips Chrome can't decode (ProRes, DVCPRO HD…) are sent to the ffmpeg helper, which makes theirs; until the
 * helper runs they wait. Finished proxies are kept in the browser's own storage (IndexedDB), so adding the same
 * folder again later finds them at once. They become ordinary proxies (Media.proxies), as if they had been
 * found in a "proxies" folder; a real "proxies" folder always wins. Save to folders (saveToFolders) writes them
 * out as such a folder beside their clips.
 */
'use strict';

/* ── ProxyStore: proxies kept in IndexedDB. A record is { key, id, height, width, size, blob, made, name }: `id`
   says which file it was made from (path, size, date), `key` adds the height. ── */
const ProxyStore = {
  NAME: 'videoarray-proxies',
  STORE: 'proxies',
  opening: null,

  /* The IndexedDB database, opened once. */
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
      // ask Chrome not to clear them when the disk runs low (it may say no; they're still kept)
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    }
    return this.opening;
  },

  /* run one request in a transaction → its result */
  /* One request in its own transaction → the request's result. */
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
    return this.run('readonly', (store) => store.get(key));
  },

  put(record) {
    return this.run('readwrite', (store) => store.put(record));
  },

  all() {
    return this.run('readonly', (store) => store.getAll());
  },

  /* the proxies made from one file (ProxyMaker.identity): their keys start with it */
  from(id) {
    return this.run('readonly', (store) => store.getAll(IDBKeyRange.bound(`${id}|`, `${id}|\uffff`)));
  },

  remove(keys) {
    return this.run('readwrite', (store) => {
      for (const key of keys) store.delete(key);
    });
  },
};

const ProxyMaker = {
  queue: [], //       clips waiting for a proxy, in library order
  current: null, //   { clip, way: 'browser' | 'helper', stage, progress (0–1), started, cancel() }
  batch: null, //     the run under way, for the progress box: { done, doneSeconds, busyMs, started } (progress())
  finished: null, //  the last run, shown for FINISHED_SHOWN ms: { count, seconds }
  FINISHED_SHOWN: 6000,
  ESTIMATE_AFTER: 3, // seconds of making before the time left is shown
  busy: false,
  paused: false,
  failed: new Map(), // key → why (not tried again until the page is reloaded)
  made: 0, //         proxies made since the page opened
  stored: { count: 0, bytes: 0 }, // what's kept in the browser (measured once, then counted along: keep)
  /* The most space kept proxies take, in GB (0: no limit): this browser's, in localStorage. Over it, the ones used
     longest ago go, never one of a clip in the library now (prune). */
  LIMITS: [1, 2, 5, 10, 20, 50, 0],
  LIMIT: 10,
  LIMIT_KEY: 'videoarray.proxy-limit',
  USED_KEY: 'videoarray.proxy-used', // { short(key): the day it was last used }
  timer: null,

  /* which file a proxy was made from, and the key it's stored under */
  identity(clip) {
    return `${clip.id}|${clip.file.size}|${clip.file.lastModified}`;
  },
  key(clip, height) {
    const { divisor } = this.rate(clip);
    return `${this.identity(clip)}|${height}${divisor > 1 ? `|fps/${divisor}` : ''}`;
  },

  get limit() {
    const saved = localStorage.getItem(this.LIMIT_KEY);
    return saved !== null && this.LIMITS.includes(Number(saved)) ? Number(saved) : this.LIMIT;
  },
  setLimit(gigabytes) {
    localStorage.setItem(this.LIMIT_KEY, String(gigabytes));
    return this.prune();
  },

  /* a key as a short word, for the list of when each was used */
  short(key) {
    let a = 0x811c9dc5;
    let b = 0x1505;
    for (let i = 0; i < key.length; i++) {
      const c = key.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = (Math.imul(b, 33) + c) | 0;
    }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  },
  today() {
    return Math.floor(Date.now() / 86400000);
  },
  usedDays() {
    try {
      return JSON.parse(localStorage.getItem(this.USED_KEY)) || {};
    } catch {
      return {};
    }
  },
  /* note that a stored proxy is used today (saved together, a little later) */
  touch(key) {
    this.touched ||= new Set();
    this.touched.add(this.short(key));
    clearTimeout(this.touching);
    this.touching = setTimeout(() => {
      const days = this.usedDays();
      for (const word of this.touched) days[word] = this.today();
      this.touched.clear();
      this.saveUsed(days);
    }, 1000);
  },
  saveUsed(days) {
    try {
      localStorage.setItem(this.USED_KEY, JSON.stringify(days));
    } catch {}
  },

  /* Over the limit: the stored proxies used longest ago go, until a tenth of it is free, except those of clips in
     the library now. Runs when a run of proxies ends or the limit changes, not at start-up, when the remembered
     folders aren't back yet. → how many went */
  async prune() {
    const most = this.limit * 1e9;
    if (!most || this.stored.bytes <= most) return 0;
    try {
      const loaded = new Set([...Media.clips.values()].map((clip) => this.identity(clip)));
      const days = this.usedDays();
      for (const word of this.touched || []) days[word] = this.today();
      const day = (record) => days[this.short(record.key)] ?? Math.floor((record.made || 0) / 86400000);
      const records = await ProxyStore.all();
      let bytes = records.reduce((sum, record) => sum + (record.size || 0), 0);
      const gone = [];
      const spare = records
        .filter((record) => !loaded.has(record.id))
        .sort((a, b) => day(a) - day(b) || a.made - b.made);
      for (const record of spare) {
        if (bytes <= most * 0.9) break;
        bytes -= record.size || 0;
        gone.push(record.key);
      }
      if (gone.length) await ProxyStore.remove(gone);
      const left = new Set(records.map((record) => this.short(record.key)));
      for (const key of gone) left.delete(this.short(key));
      this.saveUsed(Object.fromEntries(Object.entries(days).filter(([word]) => left.has(word))));
      await this.measure();
      return gone.length;
    } catch (error) {
      console.warn('Could not clear old proxies', error);
      return 0;
    }
  },

  /* Clips above 30 frames a second get proxies at half the rate (a third, a quarter… for faster ones), keeping
     every second (third…) frame: the preview draws at most 30 a second by default, and each frame a proxy has
     costs a decode. → { divisor, fps (the proxy's), text (the rate for ffmpeg, e.g. 30000/1001) } */
  rate(clip) {
    const fps = clip.fps || 0;
    const divisor = fps >= 40 ? Math.ceil(fps / 30.5) : 1;
    return { divisor, fps: fps / divisor, text: divisor > 1 ? this.rateText(fps / divisor) : '' };
  },

  rateText(rate) {
    for (const base of [24, 30, 48, 60]) {
      if (Math.abs(rate - (base * 1000) / 1001) < 0.005) return `${base * 1000}/1001`;
    }
    if (Math.abs(rate - Math.round(rate)) < 0.005) return String(Math.round(rate));
    return `${Math.round(rate * 1000)}/1000`;
  },

  /* 'browser', 'helper', or null when the clip needs no proxy (or has the right one already) */
  wanted(clip, project = Project.data) {
    const settings = project.proxies;
    if (clip.removed) return null;
    if (!settings.make || clip.status === 'probing' || clip.status === 'error') return null;
    const existing = Media.proxies.get(Media.proxyKey(clip.folderId, clip.name));
    if (existing && !existing.inApp) return null; // one from a "proxies" folder
    if (existing && existing.key === this.key(clip, settings.height)) return null;
    const undecodable = clip.status === 'unsupported' || clip.proxyOnly;
    if (!undecodable && clip.height && clip.height <= settings.height * 1.5) return null;
    return undecodable ? 'helper' : 'browser';
  },

  /* Look again (after clips are read, a setting changes, the helper starts…); a little later, once things settle */
  consider() {
    clearTimeout(this.considering);
    this.considering = setTimeout(() => this.scan(), 250);
  },

  /* Look for clips that need a proxy. A scan asked for while one is running runs again after it. */
  async scan() {
    if (this.scanning) {
      this.rescan = true;
      return;
    }
    this.scanning = true;
    try {
      await this.scanOnce();
    } finally {
      this.scanning = false;
    }
    if (this.rescan) {
      this.rescan = false;
      this.scan();
    }
  },

  /* Queue every clip that wants a proxy at the current size and has none. A proxy kept from before is used
     straight away instead; one that failed isn't tried again. */
  async scanOnce() {
    const height = Project.data.proxies.height;
    const waiting = new Set(this.queue.map((clip) => clip.id));
    if (this.current) waiting.add(this.current.clip.id);
    const queue = [];
    for (const clip of Media.clips.values()) {
      const way = this.wanted(clip);
      if (!way) continue;
      const key = this.key(clip, height);
      if (this.failed.has(key)) continue;
      if (waiting.has(clip.id) && clip.proxyWanted === key) {
        if (clip !== (this.current && this.current.clip)) queue.push(clip);
        continue;
      }
      let record = null;
      try {
        record = await ProxyStore.get(key);
      } catch {}
      if (record) {
        this.use(clip, record);
        continue;
      }
      clip.proxyWanted = key;
      clip.proxyWay = way;
      queue.push(clip);
    }
    this.queue = queue;
    // a proxy no longer wanted (or of the wrong size) being made now is dropped
    const current = this.current;
    if (current && (!this.wanted(current.clip) || current.key !== this.key(current.clip, height)))
      current.cancel();
    this.startBatch();
    this.endBatchIfDone();
    this.tick();
    this.run();
    this.changed();
  },

  /* clips taken out of the library: stop waiting for them (and stop the one being made) */
  forget() {
    this.queue = this.queue.filter((clip) => !clip.removed);
    if (this.current && this.current.clip.removed) this.current.cancel();
    this.endBatchIfDone();
    this.changed();
  },

  /* register a finished proxy as the clip's proxy (Library reads it like any clip) */
  use(clip, record) {
    if (clip.removed) return;
    const key = Media.proxyKey(clip.folderId, clip.name);
    const old = Media.proxies.get(key);
    if (old && !old.inApp) return;
    this.touch(record.key);
    if (old) Library.release(old); // the preview closes decks still on it (Preview.dropReleased)
    const file = new File([record.blob], record.name || `${clip.name}.mp4`, { type: 'video/mp4' });
    const proxy = {
      id: `made:${record.key}`,
      name: file.name,
      file,
      url: null,
      duration: 0,
      start: 0,
      width: 0,
      height: 0,
      codec: '',
      status: 'probing',
      isProxy: true,
      inApp: true,
      key: record.key,
    };
    Media.proxies.set(key, proxy);
    Library.queue.push(proxy);
    Library.pump();
  },

  /* the next clip that can be made now: Chrome's own first, the helper's while the helper is up */
  next() {
    const index = this.queue.findIndex((clip) => this.canMakeNow(clip));
    return index < 0 ? null : this.queue.splice(index, 1)[0];
  },

  /* Chrome makes its own clips' proxies; the rest wait for the helper */
  canMakeNow(clip) {
    return clip.proxyWay === 'browser' || this.helperReady();
  },

  helperReady() {
    const status = FfmpegHelper.status;
    return Boolean(status && status.proxies && status.ffmpeg);
  },

  async run() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (!this.paused && !Exporter.running) {
        const clip = this.next();
        if (!clip) break;
        await this.make(clip);
      }
    } finally {
      this.busy = false;
      this.endBatchIfDone();
      this.tick();
      this.changed();
    }
  },

  /* ── the run's progress: from the first clip that can be made until none is left ── */

  /* a run starts when there's something to make (it may start paused, or waiting for a render) */
  startBatch() {
    if (this.batch || !this.queue.some((clip) => this.canMakeNow(clip))) return;
    this.batch = { done: 0, doneSeconds: 0, busyMs: 0, started: performance.now() };
    this.finished = null;
  },

  /* A run ends when nothing that can be made now is left (paused or waiting for a render, it goes on); then
     "N proxies made" shows for a few seconds. */
  endBatchIfDone() {
    const batch = this.batch;
    if (!batch || this.current || this.queue.some((clip) => this.canMakeNow(clip))) return;
    this.batch = null;
    if (!batch.done) return;
    this.prune();
    this.finished = { count: batch.done, seconds: (performance.now() - batch.started) / 1000 };
    clearTimeout(this.finishedTimer);
    this.finishedTimer = setTimeout(() => {
      this.finished = null;
      this.changed();
    }, this.FINISHED_SHOWN);
  },

  /* a clip's share of the run's work: its length (a clip of unknown length counts as 10 s) */
  weight(clip) {
    return clip.duration > 0 ? clip.duration : 10;
  },

  /* How far the run has got, for the Library's progress box (null when there's no run):
     { clip (being made, or next), stage, done, count, fraction, timeLeft (seconds, null until known) }.
     It counts seconds of video, so a long clip weighs more than a short one, and the time left assumes the
     speed so far: seconds of video made per second spent making (not paused, not waiting for a render). */
  progress() {
    const batch = this.batch;
    if (!batch) return null;
    const job = this.current;
    const left = this.queue.filter((clip) => this.canMakeNow(clip));
    const jobWeight = job ? this.weight(job.clip) : 0;
    const total = batch.doneSeconds + jobWeight + left.reduce((sum, clip) => sum + this.weight(clip), 0);
    const made = batch.doneSeconds + (job ? job.progress * jobWeight : 0);
    const busy = (batch.busyMs + (job ? performance.now() - job.started : 0)) / 1000;
    const speed = busy >= this.ESTIMATE_AFTER && made > 0 ? made / busy : 0;
    let stage = 'waiting';
    if (job)
      stage = job.stage === 'sending' ? 'sending to ffmpeg' : job.way === 'helper' ? 'ffmpeg' : 'making';
    else if (this.paused) stage = 'paused';
    else if (Exporter.running) stage = 'after the render';
    return {
      clip: job ? job.clip : left[0] || null,
      stage,
      done: batch.done,
      count: batch.done + (job ? 1 : 0) + left.length,
      fraction: total > 0 ? Math.min(1, made / total) : 1,
      timeLeft: speed ? (total - made) / speed : null,
    };
  },

  /* Make one clip's proxy (in the browser, or through the helper), keep it for next time and play from it. A
     render starting meanwhile cancels it, and the clip goes back to the front of the queue. */
  async make(clip) {
    const height = Project.data.proxies.height;
    const key = this.key(clip, height);
    const rate = this.rate(clip);
    const way = clip.proxyWay;
    let cancelled = false;
    let finished = false; // made, or failed for good: it counts as done in the run (a cancel doesn't)
    this.startBatch();
    const job = (this.current = {
      clip,
      key,
      way,
      stage: way === 'helper' ? 'sending' : 'making',
      progress: 0,
      started: performance.now(),
      stops: [],
      cancel() {
        cancelled = true;
        for (const stop of this.stops) stop();
      },
    });
    // a render needs the decoders (and the helper): stop, and start this clip again after it
    const watch = setInterval(() => {
      if (Exporter.running && !cancelled) job.cancel();
    }, 300);
    // after a cancel: make it again later, unless it isn't wanted any more
    const again = () => {
      if (this.wanted(clip) && clip.proxyWanted === key) this.queue.unshift(clip);
    };
    this.changed();
    try {
      const made =
        way === 'helper' ? await this.withHelper(job, height, rate) : await this.inBrowser(job, height, rate);
      if (cancelled || !made) {
        again();
        return;
      }
      const record = {
        key,
        id: this.identity(clip),
        height,
        width: made.width || 0,
        fps: Math.round(rate.fps * 1000) / 1000,
        size: made.blob.size,
        blob: made.blob,
        made: Date.now(),
        name: `${clip.name.replace(/\.[^.]*$/, '')}.mp4`,
      };
      await this.keep(record);
      this.made++;
      this.use(clip, record);
      finished = true;
    } catch (error) {
      if (cancelled) again();
      else {
        this.failed.set(key, errorText(error));
        clip.proxyProblem = this.failed.get(key);
        finished = true;
      }
    } finally {
      clearInterval(watch);
      this.current = null;
      const batch = this.batch;
      if (batch) {
        batch.busyMs += performance.now() - job.started;
        if (finished) {
          batch.done++;
          batch.doneSeconds += this.weight(clip);
        }
      }
      this.changed();
    }
  },

  /* store a finished proxy for next time, and forget the same clip's proxies at other sizes */
  async keep(record) {
    try {
      await this.measuring; // (the count from start-up, which this one adds to)
      const before = await ProxyStore.from(record.id);
      await ProxyStore.put(record);
      const others = before.filter((r) => r.key !== record.key);
      if (others.length) await ProxyStore.remove(others.map((r) => r.key));
      const { count, bytes } = this.stored;
      this.stored = {
        count: count + 1 - before.length,
        bytes: bytes + record.size - before.reduce((sum, r) => sum + (r.size || 0), 0),
      };
    } catch (error) {
      this.storeProblem = `Couldn't keep proxies for next time (${error && error.name ? error.name : error}).`;
    }
  },

  /* Chrome's own decoder and encoder: frames drawn smaller onto a canvas, then encoded as H.264 */
  async inBrowser(job, height, rate) {
    const clip = job.clip;
    const width = Math.max(2, Math.round((height * (clip.width || 16)) / (clip.height || 9) / 2) * 2);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const input = new Mediabunny.Input({
      source: new Mediabunny.BlobSource(clip.file),
      formats: Mediabunny.ALL_FORMATS,
    });
    try {
      const target = new Mediabunny.BufferTarget();
      const output = new Mediabunny.Output({ format: new Mediabunny.Mp4OutputFormat(), target });
      const conversion = await Mediabunny.Conversion.init({
        input,
        output,
        tracks: 'primary',
        audio: { discard: true },
        video: {
          codec: 'avc',
          quality: Mediabunny.QUALITY_HIGH,
          keyFrameInterval: 0.5, // quick to jump into, like make-proxies.bat's
          forceTranscode: true,
          process: (sample) => {
            sample.draw(ctx, 0, 0, width, height);
            return canvas;
          },
          processedWidth: width,
          processedHeight: height,
          ...(rate.divisor > 1 ? { frameRate: rate.fps } : {}),
        },
      });
      if (!conversion.isValid) throw new Error("Chrome can't make an H.264 copy of this clip.");
      job.stops.push(() => conversion.cancel().catch(() => {}));
      conversion.onProgress = (progress) => {
        job.progress = progress;
        this.changedSoon();
      };
      await conversion.execute();
      if (conversion.state !== 'done' || !target.buffer) return null;
      return { blob: new Blob([target.buffer], { type: 'video/mp4' }), width };
    } finally {
      input.dispose();
    }
  },

  /* the ffmpeg helper: the clip is sent to it, it runs ffmpeg, and the proxy is fetched back */
  async withHelper(job, height, rate) {
    const clip = job.clip;
    const abort = new AbortController();
    let id = null;
    job.stops.push(() => {
      abort.abort();
      if (id) FfmpegHelper.post(`/proxy-cancel?job=${id}`, '').catch(() => {});
    });
    const extension = (clip.name.split('.').pop() || '').replace(/[^a-z0-9]/gi, '').slice(0, 5);
    const ask = async (path, options = {}) => {
      const response = await fetch(`${FfmpegHelper.URL}${path}`, {
        cache: 'no-store',
        signal: abort.signal,
        ...options,
      });
      if (!response.ok) {
        const answer = await response.json().catch(() => ({}));
        throw new Error(answer.error || `The ffmpeg helper answered ${response.status}`);
      }
      return response;
    };
    try {
      const fps = rate.divisor > 1 ? `&fps=${encodeURIComponent(rate.text)}` : ''; // helpers before version 4 ignore it
      const started = await ask(`/proxy?height=${height}&ext=${extension}${fps}`, {
        method: 'POST',
        body: clip.file,
        headers: { 'Content-Type': 'application/octet-stream' },
      });
      id = (await started.json()).job;
      job.stage = 'converting';
      this.changed();
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        const state = await (await ask(`/proxy?job=${id}`)).json();
        if (state.state === 'failed') throw new Error(state.error || 'ffmpeg could not make this proxy.');
        job.progress = clip.duration ? Math.min(1, state.time / clip.duration) : 0;
        this.changedSoon();
        if (state.state === 'done') break;
      }
      const blob = await (await ask(`/proxy-file?job=${id}`)).blob();
      return { blob: new Blob([blob], { type: 'video/mp4' }) };
    } catch (error) {
      if (abort.signal.aborted) return null;
      if (error instanceof TypeError)
        throw new Error('Lost contact with the ffmpeg helper (was its window closed?).');
      throw error;
    }
  },

  /* While clips wait for something (the helper to start, a render to end, Resume), look every few seconds */
  tick() {
    const waiting = this.queue.length > 0;
    if (waiting && !this.timer) {
      this.timer = setInterval(async () => {
        if (!this.queue.length) {
          clearInterval(this.timer);
          this.timer = null;
          return;
        }
        if (this.queue.some((clip) => clip.proxyWay === 'helper') && !Exporter.running) {
          await FfmpegHelper.check();
        }
        this.run();
        this.changed();
      }, 3000);
    }
  },

  pause(on) {
    this.paused = on;
    if (on && this.current) this.current.cancel();
    if (!on) this.run();
    this.changed();
  },

  /* how many clips wait for the helper, and whether it's running but too old to make proxies */
  helperWaiting() {
    return this.queue.filter((clip) => clip.proxyWay === 'helper').length;
  },

  /* Count what's kept in the browser's storage: every record is read, so at start-up and after clearing only. */
  measure() {
    return (this.measuring = this.countStored());
  },
  async countStored() {
    try {
      const records = await ProxyStore.all();
      this.stored = { count: records.length, bytes: records.reduce((sum, r) => sum + (r.size || 0), 0) };
    } catch {
      this.stored = { count: 0, bytes: 0 };
    }
    this.changed();
  },

  /* forget stored proxies of clips that aren't in the library now */
  async clearUnused() {
    const loaded = new Set([...Media.clips.values()].map((clip) => this.identity(clip)));
    const records = await ProxyStore.all();
    const unused = records.filter((record) => !loaded.has(record.id)).map((record) => record.key);
    if (unused.length) await ProxyStore.remove(unused);
    await this.measure();
    return unused.length;
  },

  /* Save the proxies made here as files in a "proxies" folder beside their clips ("Holiday/sub/a.mov" →
     "Holiday/sub/proxies/a.mp4", as make-proxies.bat does), where adding the folder again finds them, in any
     browser or on another computer. Top folders added with Chrome's picker or by dropping are written through
     their remembered handles (write permission asked once each, all before writing, while the click still counts);
     `pick(name)` → a handle for one with none (the folder of that name or the one holding it), or null to skip it.
     Loose files are skipped; files already there are kept. `report(done, total)` while writing.
     → { saved, kept, skipped } */
  async saveToFolders(pick, report = () => {}) {
    const byRoot = new Map(); // top folder → [clip, proxy] pairs
    for (const clip of Media.clips.values()) {
      const proxy = Media.proxyFor(clip);
      if (clip.removed || clip.folderId === Media.LOOSE || !proxy || !proxy.inApp) continue;
      const root = clip.folderId.split('/')[0];
      if (!byRoot.has(root)) byRoot.set(root, []);
      byRoot.get(root).push([clip, proxy]);
    }
    const remembered = new Map();
    try {
      for (const record of await FolderStore.all())
        if (record.kind === 'clips') remembered.set(record.name, record.handle);
    } catch {}
    const result = { saved: 0, kept: 0, skipped: 0 };
    const roots = [];
    for (const [root, pairs] of byRoot) {
      let handle = remembered.get(root) || null;
      try {
        if (!handle) handle = await pick(root);
        // picked the folder that holds it: go in; any other folder isn't written into
        if (handle && handle.name !== root) handle = await handle.getDirectoryHandle(root).catch(() => null);
        const allowed =
          handle &&
          ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted' ||
            (await handle.requestPermission({ mode: 'readwrite' })) === 'granted');
        if (allowed) roots.push([handle, pairs]);
        else result.skipped += pairs.length;
      } catch (error) {
        console.warn(`Could not save proxies into ${root}`, error);
        result.skipped += pairs.length;
      }
    }
    const total = roots.reduce((sum, [, pairs]) => sum + pairs.length, 0);
    let done = 0;
    for (const [handle, pairs] of roots) {
      for (const [clip, proxy] of pairs) {
        report(done++, total);
        try {
          let folder = handle;
          for (const part of clip.folderId.split('/').slice(1))
            folder = await folder.getDirectoryHandle(part);
          const proxies = await folder.getDirectoryHandle('proxies', { create: true });
          const name = clip.name.replace(/\.[^.]*$/, '') + '.mp4';
          const there = await proxies.getFileHandle(name).catch(() => null);
          if (there) {
            result.kept++;
            continue;
          }
          const writable = await (await proxies.getFileHandle(name, { create: true })).createWritable();
          await writable.write(proxy.file);
          await writable.close();
          result.saved++;
        } catch (error) {
          console.warn(`Could not save the proxy of ${clip.id}`, error);
          result.skipped++;
        }
      }
    }
    report(total, total);
    return result;
  },

  changed() {
    Bus.emit('proxymaker');
  },
  changedSoon() {
    if (this.soon) return;
    this.soon = setTimeout(() => {
      this.soon = null;
      this.changed();
    }, 250);
  },

  init() {
    Bus.on('media', () => this.consider());
    Bus.on('project', (what) => {
      if (what === 'proxies' || what === 'all') this.consider();
    });
    Bus.on('helper', () => {
      if (this.helperReady() && this.helperWaiting()) this.run();
    });
    this.measure();
  },
};
