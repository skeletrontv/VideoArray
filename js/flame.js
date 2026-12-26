/* flame.js: where a frame's time goes: a few seconds of the preview recorded piece by piece, for a flame graph.
 *
 * Defines: Flame
 *
 * Only while recording, every method of the app's own objects (`pieces`) and the slow calls of the browser's canvases
 * (`natives`) is replaced by one that notes who called it and how long it took; afterwards the originals are put back,
 * so nothing here costs anything otherwise. (Chrome's own profiler for pages needs a server's say-so: it isn't there
 * on file://.) A method called so often that the noting would weigh more than its work is left out (`HOT`): its time
 * counts as its caller's. Work after an `await` shows on its own, not under what began it.
 *
 * What comes out (`result`) has the names of functions and looks in it, never of the user's files or sources, so
 * Diagnostics.report() takes it along. panels/flame.js draws it.
 */
'use strict';

const Flame = {
  WARM: 1, //         s played first: finds what's called too often, and what only happens at the start is over
  SECONDS: 6, //      s recorded
  GIVE_UP: 10, //     s without two frames drawn after which it stops
  HOT: 300, //        calls a frame from which a method is left out, if a call is under …
  SHORT: 0.01, //     … so many ms
  FLOOD: 5000, //     calls in one frame from which it's left out in mid-recording
  LEAST: 0.01, //     ms a frame under which a piece isn't kept in the result
  recording: false,
  noting: false, //   the stand-ins note (off: they only pass the call on)
  drew: false, //     the preview has drawn since the last frame was closed (Diagnostics.frame)
  result: null, //    the last recording: see `finish`

  /* the app's objects whose methods are recorded, and the classes (tools/flame-test.js finds what's missing) */
  pieces: () => ({
    ...{ Batch, Borders, Bulge, Bundle, CameraFx, CameraMemory, Cameras, Cities, CityMap, ClipWriter, Clock },
    ...{ Combined, Compositor, Countdown, Drive, Effects, Exporter, FaceClips, FaceFocus, FaceTricks, Fill },
    ...{
      FfmpegHelper,
      Formatter,
      GenAngels,
      GenArt,
      GenBio,
      GenCalls,
      GenChange,
      GenCity,
      GenCopies,
      GenCraft,
    },
    ...{
      GenCrucifix,
      GenField,
      GenGlobe,
      GenInvent,
      GenJourney,
      GenLens,
      GenLink,
      GenLoop,
      GenMaps,
      GenRadar,
    },
    ...{ GenScan, GenScenes, GenScreens, GenScroll, GenSeek, GenShapes, GenShow, GenSlices, GenStatues },
    ...{ GenTargets, GenTour, GenTraffic, GenWar, GenWeave, GenWire, Generator, Generators, Gothic, Images },
    ...{
      Layout,
      Library,
      LiveThumbs,
      Logos,
      LoopFinder,
      MapMotion,
      MapPanels,
      MapTiles,
      Masks,
      Matrix,
      Media,
    },
    ...{ MidnightGrid, Moments, Mosh, NewYear, OutlineCard, PlaceLists, Places, Presets, Preview, Project },
    ...{ ProxyMaker, Recents, Scenes, Schedule, ScrollHints, SecondScreen, SlicePictures, Sound, Statues },
    ...{ TestTracks, Tip, Tracking, Transitions, UI, ViewMotion, Wall, WallEdge, ZipReader },
    'Transitions.painters': Transitions.painters,
    REACT_PAINTERS,
  }),
  classes: () => ({
    ...{ BrowserStore, CellPlayer, ClipReader, DeskPen, FrameDeck, MapPen, Mix, Mp4Output, PngOutput },
    ...{ ShowPen, StillOutput, VideoDeck, HelperOutput, Flashes, Picks, ZipWriter },
  }),
  /* never recorded: what measures, and what everything goes through (its time belongs to who it calls) */
  LEFT_OUT: ['Bus', 'Chrome', 'Diagnostics', 'Flame', 'Saved'],

  /* the browser's own calls worth seeing: [what they're called here, the object, its methods] */
  natives() {
    const pen =
      'drawImage getImageData putImageData fillText strokeText measureText fill stroke createPattern clip';
    const gl =
      'texImage2D texSubImage2D readPixels drawArrays drawElements linkProgram compileShader getProgramParameter getShaderParameter getParameter getUniformLocation bufferData finish flush';
    const of = (name) => (window[name] ? window[name].prototype : null);
    return [
      ['canvas', of('CanvasRenderingContext2D'), pen],
      ['canvas', of('OffscreenCanvasRenderingContext2D'), pen],
      ['canvas', of('OffscreenCanvas'), 'transferToImageBitmap getContext'],
      ['canvas', of('HTMLCanvasElement'), 'toDataURL getContext'],
      ['graphics card', of('WebGLRenderingContext'), gl],
      ['graphics card', of('WebGL2RenderingContext'), gl],
    ].filter(([, object]) => object);
  },

  /* ── recording ── */

  /* Record what plays now → the result, or null when stopped. `report(seconds left)`, now and then. */
  start(report = () => {}) {
    if (this.recording) return Promise.resolve(null);
    this.recording = true;
    this.report = report;
    this.root = this.node('');
    this.now = this.root;
    this.left = 0; // when the last piece at the top ended
    this.warm = true;
    this.hot = [];
    this.began = 0;
    Diagnostics.watch('flame', true);
    this.install();
    this.channel = new MessageChannel();
    this.channel.port1.onmessage = () => this.drawnPage();
    this.asked = requestAnimationFrame((now) => this.tick(now));
    return new Promise((resolve) => (this.resolve = resolve));
  },

  stop(result = null) {
    if (!this.recording) return;
    cancelAnimationFrame(this.asked);
    this.recording = this.noting = false;
    this.restore();
    this.channel.port1.close();
    this.root = this.now = null;
    Diagnostics.watch('flame', false);
    if (result) this.result = result;
    this.resolve(result);
  },

  node(name) {
    return { name, kids: new Map(), ms: 0, calls: 0, frame: 0, times: 0 };
  },

  /* every animation frame, with nothing of the app's under way: closes the preview frame drawn since the last */
  tick(now) {
    this.asked = requestAnimationFrame((next) => this.tick(next));
    const time = performance.now();
    if (!this.began) {
      this.reset(time);
      this.noting = true;
      return;
    }
    const seconds = (time - this.began) / 1000;
    if (this.warm && seconds >= this.WARM && this.frames > 2) {
      this.leaveOut();
      this.warm = false;
      this.reset(time);
    } else {
      if (this.drew) this.close(time);
      if (!this.warm && seconds >= this.SECONDS) {
        this.finish(time);
        return;
      }
    }
    if (this.warm && seconds > this.GIVE_UP) return this.stop(); // (nothing is being drawn)
    const left = Math.ceil(this.warm ? this.SECONDS + this.WARM - seconds : this.SECONDS - seconds);
    if (left !== this.told) this.report((this.told = Math.max(1, left)));
    this.left = performance.now();
    this.channel.port2.postMessage(0);
  },

  reset(time) {
    this.root = this.now = this.node('');
    this.began = this.last = this.left = time;
    this.frames = 0;
    this.longest = 0;
    this.worst = null;
    this.drew = false;
    this.page = this.pageFrame = 0;
    for (const one of this.stands) one.calls = one.ms = one.frame = 0;
  },

  /* The message sent in an animation frame comes once Chrome has laid out the page and handed over its picture: what
     went by since the last piece of ours is about how long that took (with waiting for the graphics card in it). */
  drawnPage() {
    if (this.noting && this.now === this.root) this.pageFrame += Math.max(0, performance.now() - this.left);
  },

  /* a preview frame is over: its times go to the totals, and it's kept if it was the longest so far */
  close(time) {
    const gap = time - this.last;
    this.last = time;
    this.drew = false;
    this.frames++;
    this.page += this.pageFrame;
    const total = [...this.root.kids.values()].reduce((sum, kid) => sum + kid.frame, 0);
    if (total > this.longest) {
      this.longest = total;
      this.worst = {
        gap,
        page: this.pageFrame,
        tree: this.picture(this.root, (node) => [node.frame, node.times]),
      };
    }
    this.pageFrame = 0;
    const add = (node) => {
      if (!node.times) return;
      node.ms += node.frame;
      node.calls += node.times;
      node.frame = node.times = 0;
      for (const kid of node.kids.values()) add(kid);
    };
    this.root.times = 1;
    add(this.root);
    for (const one of this.stands) {
      if (one.frame > this.FLOOD) this.putBack(one);
      one.frame = 0;
    }
  },

  /* a node and what's under it as plain objects, the longest first: { name, ms, calls, kids } */
  picture(node, figures) {
    const kids = [...node.kids.values()]
      .map((kid) => this.picture(kid, figures))
      .filter((kid) => kid.ms >= this.LEAST)
      .sort((a, b) => b.ms - a.ms);
    const [ms, calls] = figures(node);
    return { name: node.name, ms: Math.round(ms * 1000) / 1000, calls: Math.round(calls * 10) / 10, kids };
  },

  finish(time) {
    const { frames, worst, page, hot } = this;
    const seconds = (time - this.began) / 1000;
    if (!frames) return this.stop(); // (nothing was drawn)
    const tree = this.picture(this.root, (node) => [node.ms / frames, node.calls / frames]);
    const calls = this.stands.reduce((sum, one) => sum + one.calls, 0) / frames;
    const live = UI.liveShown();
    const card = Diagnostics.spread(Diagnostics.card[live ? 'live' : 'grid']);
    const busy = (kids) => Math.round(kids.reduce((sum, kid) => sum + kid.ms, 0) * 1000) / 1000;
    const rate = live ? Math.min(60, Preview.rate()) : Preview.rate();
    this.noting = false;
    this.stop({
      version: Diagnostics.version(),
      where: live ? 'live' : 'grid',
      seconds: Math.round(seconds * 10) / 10,
      frames,
      fps: Math.round((frames / seconds) * 10) / 10,
      rate, //                          frames a second asked for
      budget: 1000 / rate, //           ms there are for one
      busy: busy(tree.kids), //         ms of a frame in the app's own code
      page: Math.round((page / frames) * 100) / 100, // … in Chrome's layout and painting, about
      card: card ? card.average : null, // … the graphics card worked on live sources, where Chrome says
      power: Preview.power, //          Quality Auto's steps
      cost: Math.round(calls * this.price() * 100) / 100, // ms a frame that recording itself added, about
      leftOut: hot, //                  called too often to be recorded
      tree: tree.kids, //               an average frame: [{ name, ms, calls, kids }]
      worst: {
        gap: Math.round(worst.gap * 10) / 10,
        page: worst.page,
        busy: busy(worst.tree.kids),
        tree: worst.tree.kids,
      },
    });
  },

  /* ms one noted call costs here */
  price() {
    const calls = 20000;
    const kept = [this.now, this.noting];
    this.now = this.node('');
    this.noting = true;
    const call = this.standIn({ name: 'nothing', fn() {}, calls: 0, ms: 0, frame: 0 });
    const from = performance.now();
    for (let i = 0; i < calls; i++) call();
    const took = performance.now() - from;
    [this.now, this.noting] = kept;
    return took / calls;
  },

  /* ── the stand-ins ── */

  install() {
    this.stands = []; // { name, object, key, was: its descriptor, fn, wrapped, calls, ms, frame }
    const methods = (object, name, keys) => {
      for (const key of keys) {
        const was = Object.getOwnPropertyDescriptor(object, key);
        if (!was || typeof was.value !== 'function' || !was.writable || !was.configurable) continue;
        if (key === 'constructor' || /^class\b/.test(Function.prototype.toString.call(was.value))) continue;
        const one = { name: `${name}.${key}`, object, key, was, fn: was.value, calls: 0, ms: 0, frame: 0 };
        one.wrapped = this.standIn(one);
        Object.defineProperty(object, key, { ...was, value: one.wrapped });
        this.stands.push(one);
      }
    };
    for (const [name, object] of Object.entries(this.pieces())) methods(object, name, Object.keys(object));
    for (const [name, { prototype }] of Object.entries(this.classes()))
      methods(prototype, name, Object.getOwnPropertyNames(prototype));
    for (const [name, object, keys] of this.natives()) methods(object, name, keys.split(' '));
  },

  putBack(one) {
    if (one.back) return;
    one.back = true;
    // (unless something else took its place meanwhile, as Preview.compareEffects does with draw)
    if (one.object[one.key] === one.wrapped) Object.defineProperty(one.object, one.key, one.was);
    if (this.recording) this.hot.push(one.name);
  },
  restore() {
    for (const one of this.stands) this.putBack(one);
    this.stands = [];
  },

  /* after the warm-up */
  leaveOut() {
    for (const one of this.stands)
      if (one.calls > this.HOT * this.frames && one.ms / one.calls < this.SHORT) this.putBack(one);
  },

  standIn(one) {
    const { fn } = one;
    const looks = one.name === 'Generators.paintNow';
    const wrapped = function (...args) {
      if (!Flame.noting) return fn.apply(this, args);
      const from = Flame.now;
      const name = looks ? Flame.look(one.name, args[2]) : one.name;
      let node = from.kids.get(name);
      if (!node) from.kids.set(name, (node = Flame.node(name)));
      Flame.now = node;
      const began = performance.now();
      try {
        return fn.apply(this, args);
      } finally {
        const ended = performance.now();
        node.frame += ended - began;
        node.times++;
        one.calls++;
        one.frame++;
        one.ms += ended - began;
        // (a recording that ended, or began again, meanwhile has other nodes)
        if (Flame.now === node) Flame.now = from;
        if (from === Flame.root) Flame.left = ended;
      }
    };
    // workers are made from functions' own text, and one or two functions carry properties
    Object.setPrototypeOf(wrapped, fn);
    Object.defineProperty(wrapped, 'toString', { value: () => Function.prototype.toString.call(fn) });
    return wrapped;
  },

  /* a live source goes by what it draws */
  look(name, gen) {
    this.noting = false; // (asking isn't part of the show)
    try {
      return `${name} · ${Diagnostics.look(gen)}`;
    } finally {
      this.noting = true;
    }
  },
};
