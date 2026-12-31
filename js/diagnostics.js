/* diagnostics.js: how this computer copes: what the Diagnostics panel (panels/diagnostics.js) shows and exports.
 *
 * Defines: Diagnostics
 *
 * The pieces report here as they run; nothing is measured by itself while nothing moves:
 *   frame(where, gen, now, ms)  a preview frame: 'grid' (Preview.step) or 'live' (the Live view), ms of script
 *   timed(where, gen, draw)     draw() with the graphics card's own time taken for its WebGL work, while something
 *                               shows it (watch: the open panel, the FPS box pointed at) and where Chrome offers
 *                               timer queries. Never waited for.
 *   note(kind, more)            something that happened: a lost graphics context, a shader left out, an error, a step
 *                               of Quality Auto. The last KEPT are kept in this browser, so they outlast a restart.
 * How long each shader took is on its program (GenShapes.programs, `ms`).
 *
 * report() is what Export writes. It names nothing of the user's: no files, folders, projects, sources, titles or places.
 */
'use strict';

const Diagnostics = {
  KEY: 'videoarray.diagnostics', // localStorage: [{ at, kind, … }], the newest last
  OPEN: 'videoarray.open', //       sessionStorage: what was on screen; still there after a crash of the tab
  KEPT: 60,
  WINDOW: 300, // frames the figures are over
  watchers: new Set(), // who shows the graphics card's time now: 'panel', 'fps' (see watch)
  events: null,
  since: Date.now(),
  frames: { grid: [], live: [] }, // the last WINDOW: { gap: ms since the one before, ms: of script }
  last: { grid: 0, live: 0 },
  looks: new Map(), // what a live source was (look) → { frames, script, card, timed, slow }
  queries: [], // timer queries under way: { gl, timer, query, where, look }
  known: null, // { gl, says }: graphics()'s answer for this context
  card: { grid: [], live: [] }, // the graphics card's ms, the last WINDOW

  version() {
    return $('.brand-version').textContent.trim();
  },

  /* ── what happened ── */

  init() {
    this.events = Saved.read(this.KEY, []);
    if (!Array.isArray(this.events)) this.events = [];
    // a page that closes says so; one whose tab crashed can't
    try {
      const open = sessionStorage.getItem(this.OPEN);
      if (open !== null) this.note('page crashed or was killed', { look: open });
      sessionStorage.setItem(this.OPEN, '');
      window.addEventListener('pagehide', () => sessionStorage.removeItem(this.OPEN));
      window.addEventListener('pageshow', () => sessionStorage.setItem(this.OPEN, this.shown || ''));
    } catch {
      // storage is blocked: no telling then
    }
    window.addEventListener('error', ({ error, message }) => this.failed(error || message));
    window.addEventListener('unhandledrejection', ({ reason }) => this.failed(reason));
  },

  note(kind, more = {}) {
    if (!this.events) return;
    this.events.push({ at: new Date().toISOString(), version: this.version(), kind, ...more });
    this.events.splice(0, this.events.length - this.KEPT);
    Saved.write(this.KEY, this.events);
    Bus.emit('diagnostics');
  },

  /* what a lost graphics card was busy with: how long the app has been open and the show has played, what the grid drew last */
  running() {
    const memory = performance.memory;
    const { lastWork, work } = Generators; // (the loss may be noticed before this frame has drawn anything)
    return {
      minutes: Math.round((Date.now() - this.since) / 60000),
      showTime: Math.round(Clock.time),
      quality: Preview.settings.quality,
      pixels: [Preview.canvas.width, Preview.canvas.height],
      memoryMb: memory ? Math.round(memory.usedJSHeapSize / 1e6) : null,
      drew: [...new Set([...lastWork.drew, ...work.drew].map((gen) => this.look(gen)))],
    };
  },

  /* an error nothing caught, once: the kind and where in the app, not its words, which may name a file */
  failed(error) {
    const name = (error && error.name) || 'Error';
    const lines = String((error && error.stack) || '').match(/[\w-]+\.js:\d+/g) || [];
    const where = lines.slice(0, 4).join(' < ');
    if (this.events && this.events.some((one) => one.where === where && one.error === name)) return;
    this.note('error', { error: name, where });
  },

  clear() {
    this.events = [];
    Saved.write(this.KEY, []);
    for (const where of ['grid', 'live']) {
      this.frames[where] = [];
      this.card[where] = [];
    }
    this.looks.clear();
    Bus.emit('diagnostics');
  },

  /* ── frames ── */

  /* a live source by what it draws: "3D voxels", "ascii auto + shards" */
  look(gen) {
    if (!gen) return '';
    if (gen.style === 'ascii') return `ascii ${gen.pattern}${gen.mix > 0 ? ` + ${gen.pattern2}` : ''}`;
    const more = [
      gen.style === 'bio' && gen.scope,
      gen.style === 'angels' && gen.ink,
      gen.style === 'statues' && gen.detail,
      gen.style === 'maps' && gen.play,
      gen.finish,
    ];
    const extra = more.filter((one) => one && !['plain', 'drift'].includes(one));
    return [gen.style, GenShapes.picked(gen), ...extra].join(' ');
  },

  figures(look) {
    if (!this.looks.has(look)) this.looks.set(look, { frames: 0, script: 0, card: 0, timed: 0, slow: 0 });
    return this.looks.get(look);
  },

  keep(list, value) {
    list.push(value);
    if (list.length > this.WINDOW) list.shift();
  },

  frame(where, gen, now, ms) {
    Flame.drew = true;
    const gap = now - this.last[where];
    this.last[where] = now;
    if (gap < 1000) this.keep(this.frames[where], { gap, ms }); // (else it was asleep)
    if (where !== 'live' || !gen) return;
    const look = this.look(gen);
    const figures = this.figures(look);
    figures.frames++;
    figures.script += ms;
    if (gap > 50 && gap < 1000) figures.slow++;
    if (look === this.shown) return;
    this.shown = look;
    try {
      sessionStorage.setItem(this.OPEN, look);
    } catch {
      // (as in init)
    }
  },

  /* `who` shows the graphics card's time, or no longer does. The times start afresh: the last may be of another picture. */
  watch(who, on) {
    if (on === this.watchers.has(who)) return;
    if (on && !this.watchers.size) this.card = { grid: [], live: [] };
    this.watchers[on ? 'add' : 'delete'](who);
  },

  timed(where, gen, draw) {
    const { gl } = Generators;
    this.collect();
    const timer =
      !Flame.probing && // (it times each drawing itself, and there can be only one timer at once)
      this.watchers.size &&
      gl &&
      !gl.isContextLost() &&
      gl.getExtension('EXT_disjoint_timer_query');
    if (!timer || this.queries.length > 8) return draw();
    const query = timer.createQueryEXT();
    timer.beginQueryEXT(timer.TIME_ELAPSED_EXT, query);
    try {
      return draw();
    } finally {
      if (Generators.gl === gl) {
        timer.endQueryEXT(timer.TIME_ELAPSED_EXT);
        gl.flush(); // (or the end of it may only reach the card with the next frame's work)
        this.queries.push({ gl, timer, query, where, look: where === 'live' && gen ? this.look(gen) : '' });
      }
    }
  },

  /* the answers that are there by now */
  collect() {
    if (this.queries.length && this.queries[0].gl !== Generators.gl) this.queries = []; // (gone with its context)
    while (this.queries.length) {
      const { gl, timer, query, where, look } = this.queries[0];
      if (!timer.getQueryObjectEXT(query, timer.QUERY_RESULT_AVAILABLE_EXT)) return;
      this.queries.shift();
      const ms = timer.getQueryObjectEXT(query, timer.QUERY_RESULT_EXT) / 1e6;
      timer.deleteQueryEXT(query);
      if (gl.getParameter(timer.GPU_DISJOINT_EXT)) continue; // the card changed speed meanwhile
      this.keep(this.card[where], ms);
      if (!look) continue;
      const figures = this.figures(look);
      figures.card += ms;
      figures.timed++;
    }
  },

  /* a list's average, the value 95% are under, and the highest */
  spread(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const round = (value) => Math.round(value * 100) / 100;
    return {
      average: round(values.reduce((sum, value) => sum + value, 0) / values.length),
      most: round(sorted[Math.floor((sorted.length - 1) * 0.95)]),
      worst: round(sorted.at(-1)),
    };
  },

  /* The card's time over the last `count` frames, as spread() has it, or null. `unsure`: it's as long as the frames are
     apart. On the user's RTX 2070 it read 33 ms at a steady 30 a second and 41 ms at 24: that is the time from one frame to
     the next, not work, and nothing is to be concluded from it. */
  cardTime(where, count = this.WINDOW) {
    const card = this.spread(this.card[where].slice(-count));
    const gap = this.spread(this.frames[where].slice(-count).map((one) => one.gap));
    if (card) card.unsure = !!gap && card.average > gap.average * 0.9 && card.average < gap.average * 1.1;
    return card;
  },

  /* 'live' | 'grid' → { fps, gap, script, card } over the last frames, or null */
  speed(where) {
    const frames = this.frames[where];
    if (frames.length < 5) return null;
    const gap = this.spread(frames.map((one) => one.gap));
    const script = this.spread(frames.map((one) => one.ms));
    return {
      fps: Math.round(10000 / gap.average) / 10,
      gap,
      script,
      card: this.cardTime(where),
      frames: frames.length,
    };
  },

  /* ── the computer ── */

  /* what WebGL says it draws with, or null while there is none */
  graphics() {
    const { gl } = Generators;
    if (!gl || gl.isContextLost()) return null;
    if (this.known && this.known.gl === gl) return this.known.says; // (asking holds the card up)
    const says = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(says ? says.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    const range = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    const about = {
      card: Generators.card(),
      renderer,
      vendor: String(gl.getParameter(says ? says.UNMASKED_VENDOR_WEBGL : gl.VENDOR) || ''),
      software: this.software(renderer),
      way: (/Direct3D ?\d+|D3D\d+|Vulkan|Metal|OpenGL/i.exec(renderer) || [''])[0],
      largestTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      largestPicture: [...range],
      textures: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
      uniforms: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      extensions: gl.getSupportedExtensions(),
    };
    this.known = { gl, says: about };
    return about;
  },
  /* no graphics card behind it: the processor works out every pixel */
  software(renderer) {
    return /SwiftShader|Basic Render|llvmpipe|Software/i.test(renderer);
  },

  /* every shader asked for: [{ name, ms, state }], the slowest first */
  shaders() {
    const made = [...GenShapes.programs.values()].map((one) => ({
      name: one.name,
      ms: one.ms === undefined ? null : Math.round(one.ms),
      state: one.failed ? 'failed' : one.gl !== Generators.gl ? 'lost' : one.done ? 'ready' : 'being made',
    }));
    return made.sort((a, b) => (b.ms || 0) - (a.ms || 0));
  },
  skipped() {
    return Object.keys(Saved.read(GenShapes.SKIPPED, {}));
  },

  async report() {
    const project = Project.data;
    const { settings, power } = Preview;
    const memory = performance.memory;
    const storage = await (navigator.storage ? navigator.storage.estimate().catch(() => null) : null);
    const mb = (bytes) => Math.round(bytes / 1e6);
    const known = navigator.userAgentData;
    const system = known
      ? await known
          .getHighEntropyValues(['platformVersion', 'architecture', 'fullVersionList'])
          .catch(() => null)
      : null;
    const canvas = UI.liveViewUi && UI.liveViewUi.canvas;
    return {
      app: 'VideoArray',
      version: this.version(),
      made: new Date().toISOString(),
      openFor: Math.round((Date.now() - this.since) / 1000),
      view: UI.view,
      computer: {
        browser: navigator.userAgent,
        system,
        processors: navigator.hardwareConcurrency,
        memoryGb: navigator.deviceMemory,
        screen: [screen.width, screen.height],
        window: [innerWidth, innerHeight],
        pixelRatio: devicePixelRatio,
        pageMemoryMb: memory ? { used: mb(memory.usedJSHeapSize), most: mb(memory.jsHeapSizeLimit) } : null,
        storageMb: storage ? { used: mb(storage.usage), most: mb(storage.quota) } : null,
      },
      graphics: this.graphics() || { none: Generators.failed ? 'refused' : 'not asked for, or lost' },
      preview: {
        settings: { ...settings },
        autoStep: power,
        autoMeans: Preview.POWER_STEPS[power],
        screenRate: Math.round(Preview.refresh),
        clips: Preview.stats,
        gridPixels: [Preview.canvas.width, Preview.canvas.height],
        livePixels: canvas ? [canvas.width, canvas.height] : null,
      },
      speed: { grid: this.speed('grid'), live: this.speed('live') },
      looks: Object.fromEntries(
        [...this.looks].map(([look, one]) => [
          look,
          {
            frames: one.frames,
            scriptMs: Math.round((one.script / Math.max(1, one.frames)) * 100) / 100,
            cardMs: one.timed ? Math.round((one.card / one.timed) * 100) / 100 : null,
            lateFrames: one.slow,
          },
        ])
      ),
      flame: Flame.result, // the last recording, if one was made
      shaders: this.shaders(),
      skippedShaders: this.skipped(),
      project: {
        size: [project.width, project.height],
        fps: project.fps,
        cells: project.cells.length,
        clips: Media.clips.size,
        liveSources: project.generators.map((gen) => this.look(gen)),
        cameras: project.cameras.length,
      },
      events: this.events,
    };
  },
};
