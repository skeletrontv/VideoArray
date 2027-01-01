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
 * Then the graphics card, for CARD_SECONDS: Chrome hands it work and goes on, so what it takes isn't in any function's
 * time. Now and then a frame is drawn a step at a time (`STAGES`): after each step the page waits until the card has
 * finished what the step drew (`drain`: a pixel of it read back through a small WebGL picture of our own, never from
 * the canvas itself, which Chrome would move to the processor), and that wait is about the step's time on the card. It
 * misses what the card did while the step was still being handed over; for WebGL, Chrome's timer queries say that
 * exactly where it has them, and the larger of the two counts. Decoding clips and putting the page on the screen are
 * not in it: Chrome tells a page nothing of those.
 *
 * With a mic, line in or tab open, what it heard is noted at every frame too (`hear`): how loud it came in, the bars
 * made from it, and what counted as a hit.
 *
 * What comes out (`result`) has the names of functions and looks in it, never of the user's files or sources, so
 * Diagnostics.report() takes it along. panels/flame.js draws it.
 */
'use strict';

const Flame = {
  WARM: 1, //         s played first: finds what's called too often, and what only happens at the start is over
  SECONDS: 19, //     s recorded (`length` sets both parts)
  GIVE_UP: 10, //     s without two frames drawn after which it stops
  HOT: 300, //        calls a frame from which a method is left out, if a call is under …
  SHORT: 0.01, //     … so many ms
  FLOOD: 5000, //     calls in one frame from which it's left out in mid-recording
  SLOWEST: 8, //      of the longest frames are kept whole
  LEAST: 0.01, //     ms a frame under which a piece isn't kept in the result
  CARD_SECONDS: 10, // s of the preview played for the graphics card's times …
  EVERY: 130, //      … with a frame drawn step by step at most once in so many ms, so it still moves
  STAGES: new Set(
    (
      'Preview.drawFrame Preview.drawCells Preview.finish Compositor.drawCell Compositor.drawSelf ' +
      'Compositor.drawMatrix Compositor.paintCells Compositor.finish Compositor.colourOver Transitions.draw ' +
      'Mosh.apply Combined.draw Bulge.draw Effects.cell Effects.frame Effects.grain Effects.vhs Effects.scanlines ' +
      'Effects.vignette Gothic.draw WallEdge.draw Countdown.draw NewYear.draw MidnightGrid.draw Masks.draw EventName.draw ' +
      'Logos.draw Cameras.picture CameraFx.draw Wall.drawView SecondScreen.show Generators.paintNow UI.drawLive'
    ).split(' ')
  ),
  QUIET: -120, //     dB that stand for silence
  DRAWS: /^graphics card\.draw/, // the WebGL calls the timer queries go round
  recording: false,
  probing: false, //  this frame is drawn step by step for the graphics card's times
  noting: false, //   the stand-ins note (off: they only pass the call on)
  drew: false, //     the preview has drawn since the last frame was closed (Diagnostics.frame)
  result: null, //    the last recording: see `finish`

  /* the app's objects whose methods are recorded, and the classes (tools/flame-test.js finds what's missing) */
  pieces: () => ({
    ...{
      Ahead,
      Batch,
      Borders,
      EventName,
      Bulge,
      Bundle,
      CameraFx,
      CameraMemory,
      Cameras,
      Cities,
      CityMap,
      ClipWriter,
      Clock,
    },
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
    ...{
      GenTargets,
      GenScans,
      GenTiles,
      GenTour,
      GenTraffic,
      GenNukes,
      GenWar,
      GenWeave,
      GenWire,
      Generator,
      Generators,
      Gothic,
    },
    ...{
      Images,
      Layout,
      Library,
      LiveTempo,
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
    ...{
      MidnightGrid,
      Moments,
      Mosh,
      NewYear,
      OutlineCard,
      PixelReader,
      PlaceLists,
      Places,
      Presets,
      Preview,
      Program,
      Project,
    },
    ...{
      ProxyMaker,
      Recents,
      Scenes,
      Schedule,
      ScrollHints,
      SecondScreen,
      ShowKeeper,
      SlicePictures,
      Sound,
      Statues,
    },
    ...{ TestTracks, Tip, Tracking, Transitions, UI, ViewMotion, Wall, WallEdge, ZipReader },
    'Transitions.painters': Transitions.painters,
    REACT_PAINTERS,
  }),
  classes: () => ({
    ...{ BrowserStore, CellPlayer, ClipReader, DeskPen, FrameDeck, MapPen, Mix, Mp4Output, PngOutput },
    ...{ ShowPen, StillOutput, TileBits, VideoDeck, HelperOutput, Flashes, Picks, ZipWriter },
  }),
  /* never recorded: what measures, and what everything goes through (its time belongs to who it calls) */
  LEFT_OUT: ['Bus', 'Chrome', 'Diagnostics', 'Flame', 'Saved'],

  /* the browser's own calls worth seeing: [what they're called here, the object, its methods] */
  natives() {
    const pen =
      'drawImage getImageData putImageData fillText strokeText measureText fill stroke createPattern clip fillRect clearRect';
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

  /* `seconds` in all: a third of them for the graphics card */
  length(seconds) {
    this.CARD_SECONDS = Math.round(seconds / 3);
    this.SECONDS = seconds - this.WARM - this.CARD_SECONDS;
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
    this.card = null; // the second part: see `startCard`
    this.hot = [];
    this.began = 0;
    Diagnostics.watch('flame', true);
    this.install();
    this.watchPage();
    this.channel = new MessageChannel();
    this.channel.port1.onmessage = () => this.drawnPage();
    this.asked = requestAnimationFrame((now) => this.tick(now));
    return new Promise((resolve) => (this.resolve = resolve));
  },

  stop(result = null) {
    if (!this.recording) return;
    cancelAnimationFrame(this.asked);
    this.recording = this.noting = this.probing = false;
    this.restore();
    this.channel.port1.close();
    if (this.card) this.closeCard();
    for (const one of this.observers) one.disconnect();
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
    if (this.card) return this.tickCard(time);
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
      this.second(time);
      if (!this.warm && seconds >= this.SECONDS) {
        this.finish(time);
        return;
      }
    }
    if (this.warm && seconds > this.GIVE_UP) return this.stop(); // (nothing is being drawn)
    this.tell((this.warm ? this.WARM : 0) + this.SECONDS + this.CARD_SECONDS - seconds);
    this.left = performance.now();
    this.channel.port2.postMessage(0);
  },

  tell(seconds) {
    const left = Math.max(1, Math.ceil(seconds));
    if (left !== this.told) this.report((this.told = left));
  },

  reset(time) {
    this.root = this.now = this.node('');
    this.began = this.last = this.left = time;
    this.frames = 0;
    this.slow = []; //   the longest frames whole, the longest first
    this.each = []; //   every frame: [ms into the composition, gap, ms in the app, ms in Chrome]
    this.seconds = []; // once a second: see `second`
    this.heard = []; //  with a live input, every frame: see `hear`
    this.counts = null;
    this.long = { frames: 0, ms: 0, layout: 0, scripts: {} };
    this.pressure = {};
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
    const round = (value) => Math.round(value * 10) / 10;
    const at = Math.round((Preview.time || 0) * 1000);
    this.each.push([at, round(gap), round(total), round(this.pageFrame)]);
    this.hear(at);
    if (this.slow.length < this.SLOWEST || total > this.slow.at(-1).busy) {
      const { kids } = this.picture(this.root, (node) => [node.frame, node.times]);
      this.slow.push({
        at,
        gap: round(gap),
        page: this.pageFrame,
        busy: Math.round(total * 1000) / 1000,
        tree: kids,
      });
      this.slow.sort((a, b) => b.busy - a.busy).splice(this.SLOWEST);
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
      if (one.frame > this.FLOOD && !this.STAGES.has(one.name)) this.putBack(one);
      one.frame = 0;
    }
  },

  /* What the live input heard at a frame: [ms into the composition, loudest sample and loudness (dB below the most a
     sample can be), the bass, mid and high bars in %, hits since the frame before]. A hit's bits: 1 bass, 2 mid, 4 high,
     8 beat. Only numbers: nothing here could be played back. */
  hear(at) {
    const { live } = Sound;
    if (!live) return;
    const samples = (this.samples ||= new Float32Array(live.analyser.fftSize));
    live.analyser.getFloatTimeDomainData(samples);
    let peak = 0;
    let sum = 0;
    for (const value of samples) {
      peak = Math.max(peak, Math.abs(value));
      sum += value * value;
    }
    const { bass, mid, high } = live.hits;
    const counts = [bass.count, mid.count, high.count, live.heardThumps];
    const before = this.counts && this.counts.live === live ? this.counts.counts : counts;
    this.counts = { live, counts };
    const bars = [live.values.bass, live.values.mid, live.values.high].map((value) =>
      Math.round(value * 100)
    );
    const hits = counts.reduce((bits, count, i) => bits | (count > before[i] ? 1 << i : 0), 0);
    this.heard.push([at, this.decibels(peak), this.decibels(Math.sqrt(sum / samples.length)), ...bars, hits]);
  },
  /* an amplitude (1: the most a sample can be) in dB, silence as QUIET */
  decibels(value) {
    return Math.max(this.QUIET, Math.round(200 * Math.log10(value)) / 10);
  },

  /* all of it added up; null without a live input */
  sound() {
    const { live } = Sound;
    const { heard } = this;
    if (!live || !heard.length) return null;
    const { audio } = Project.data;
    const track = live.stream.getAudioTracks()[0];
    const { sampleRate, channelCount, echoCancellation, noiseSuppression, autoGainControl } = track
      ? track.getSettings()
      : {};
    const loud = heard.map((one) => one[2]).sort((a, b) => a - b);
    const count = (bit) => heard.filter((one) => one[6] & bit).length;
    const bands = (value) => Object.fromEntries(Object.keys(AUDIO_LINES).map((band) => [band, value(band)]));
    return {
      input: live.device === 'screen' ? 'tab or screen' : 'device', // (never its name)
      on: Sound.liveOn(),
      muted: !!track && track.muted, //   Windows or the mic itself gives nothing
      sampleRate,
      channelCount,
      chrome: { echoCancellation, noiseSuppression, autoGainControl }, // what changes the sound before the app has it
      loudest: Math.max(...heard.map((one) => one[1])), // dB
      usual: loud[loud.length >> 1], //                    dB, half the time it's under this
      quietest: loud[Math.floor(loud.length / 10)], //     dB, a tenth of the time it's under this
      clipped: heard.filter((one) => one[1] >= -0.1).length, // frames that reached the most there is
      gain: live.gain || 0, //            dB the app adds
      sensitivity: audio.sensitivity,
      lines: bands((band) => Sound.line(Project.data, band)),
      placed: bands((band) => Sound.placed(Project.data, band)), // …and does the line decide the hits?
      tops: bands((band) => this.decibels(live.tops[band])), //      dB: what a full bar is measured by, at the end
      hits: { bass: count(1), mid: count(2), high: count(4), beat: count(8) },
      each: heard, //                     every frame: see `hear`
    };
  },

  /* How things stood, once a second. In a long recording this tells what the slow stretches had in common. */
  second(time) {
    if (time - (this.sampled || 0) < 1000) return;
    this.sampled = time;
    const { stats, power } = Preview;
    const shown = Preview.shown || Project.data;
    const memory = performance.memory;
    this.seconds.push({
      at: Math.round((Preview.time || 0) * 10) / 10,
      ...(stats && {
        fps: Math.round(stats.fps * 10) / 10,
        clipFps: Math.round(stats.clipFps * 10) / 10,
        dropped: Math.round(stats.dropped * 1000) / 1000, // of the clips' frames
        clips: stats.playing,
        decoders: stats.open,
      }),
      power,
      pictures: Generators.lastWork.count, // of live sources, in a frame
      megapixels: Math.round(Generators.lastWork.pixels / 1e4) / 100,
      cells: shown.cells.length,
      memoryMb: memory ? Math.round(memory.usedJSHeapSize / 1e6) : null, // (a fall is Chrome tidying up)
    });
  },

  /* What Chrome itself tells while recording, where it does: frames it calls long, with the time they lost to laying
     out the page and what they ran (names of functions and files of the app, never a path: it has the user's name in
     it); and how loaded the whole processor is. */
  watchPage() {
    this.observers = [];
    const watch = (make) => {
      try {
        this.observers.push(make());
      } catch {
        // this Chrome doesn't tell
      }
    };
    watch(() => {
      const observer = new PerformanceObserver((list) => {
        for (const one of list.getEntries()) {
          if (!this.noting || one.startTime < this.began) continue;
          this.long.frames++;
          this.long.ms += Math.round(one.duration);
          for (const script of one.scripts || []) {
            this.long.layout += Math.round(script.forcedStyleAndLayoutDuration);
            const file = (/[\w-]+\.js/.exec(String(script.sourceURL).split('/').pop()) || [''])[0];
            const name = [file, script.sourceFunctionName].filter(Boolean).join(' ') || script.invokerType;
            this.long.scripts[name] = (this.long.scripts[name] || 0) + Math.round(script.duration);
          }
        }
      });
      observer.observe({ type: 'long-animation-frame' });
      return observer;
    });
    watch(() => {
      const observer = new PressureObserver((records) => {
        for (const { state } of records) this.pressure[state] = (this.pressure[state] || 0) + 1;
      });
      Promise.resolve(observer.observe('cpu', { sampleInterval: 1000 })).catch(() => {});
      return observer;
    });
  },

  /* what's switched on in the project playing: numbers and choices only, nothing that was typed or names a file */
  settings() {
    const project = Preview.shown || Project.data;
    const plain = (object) =>
      Object.fromEntries(
        Object.entries(object || {}).filter(([, value]) => ['number', 'boolean'].includes(typeof value))
      );
    const { look, mosh, swaps, countdown, gothic } = project;
    return {
      grid: [project.cols, project.rows],
      look: { ...plain(look), filter: Object.hasOwn(FILTERS, look.filter) ? look.filter : null },
      mosh: plain(mosh),
      swaps: { ...plain(swaps), blends: (swaps.blends || []).filter((name) => /^[\w-]{1,24}$/.test(name)) },
      countdown: plain(countdown),
      gothic: plain(gothic),
      timeline: !!project.sceneItem,
      view: Preview.settings.view,
      sound: Sound.liveOn() ? 'live' : Sound.input(Project.data),
    };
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
    const { frames, page, hot } = this;
    const seconds = (time - this.began) / 1000;
    if (!frames) return this.stop(); // (nothing was drawn)
    const tree = this.picture(this.root, (node) => [node.ms / frames, node.calls / frames]);
    const calls = this.stands.reduce((sum, one) => sum + one.calls, 0) / frames;
    const live = UI.liveShown();
    const card = Diagnostics.cardTime(live ? 'live' : 'grid');
    const busy = (kids) => Math.round(kids.reduce((sum, kid) => sum + kid.ms, 0) * 1000) / 1000;
    const rate = live ? Math.min(60, Preview.rate()) : Preview.rate();
    this.noting = false;
    this.startCard(time, {
      version: Diagnostics.version(),
      where: live ? 'live' : 'grid',
      seconds: Math.round(seconds * 10) / 10,
      frames,
      fps: Math.round((frames / seconds) * 10) / 10,
      rate, //                          frames a second asked for
      budget: 1000 / rate, //           ms there are for one
      busy: busy(tree.kids), //         ms of a frame in the app's own code
      page: Math.round((page / frames) * 100) / 100, // … in Chrome's layout and painting, about
      card: card ? card.average : null, // … the graphics card worked on live sources, where Chrome says…
      cardUnsure: !!card && card.unsure, // …but that is no more than the time between two frames
      power: Preview.power, //          Quality Auto's steps
      cost: Math.round(calls * this.price() * 100) / 100, // ms a frame that recording itself added, about
      leftOut: [...hot], //             called too often to be recorded
      tree: tree.kids, //               an average frame: [{ name, ms, calls, kids }]
      worst: this.slow[0], //           the longest one: { at, gap, page, busy, tree }
      slow: this.slow.slice(1), //      the next longest
      each: this.each, //               every frame: [ms into the composition, gap, ms in the app, ms in Chrome]
      everySecond: this.seconds,
      sound: this.sound(), //           what the live input heard
      longFrames: this.long, //         frames Chrome calls long (over 50 ms), what ran in them, and layout forced in them
      processor: this.pressure, //      times Chrome said how loaded all of the processor is
      settings: this.settings(),
    });
  },

  /* ── the graphics card ── */

  /* `made`: the result so far; its `gpu` comes from here */
  startCard(time, made) {
    const card = {
      made,
      began: time,
      last: 0,
      frames: 0,
      touched: new Set(),
      queries: [],
      base: [],
      timer: false,
    };
    this.card = card;
    card.root = card.now = this.step('');
    // (what was called too often to time is needed to know which canvases were drawn into)
    for (const one of this.stands)
      if (one.back && one.pen && one.object[one.key] === one.fn) {
        one.back = false;
        Object.defineProperty(one.object, one.key, { ...one.was, value: one.wrapped });
      }
    try {
      card.pen = new OffscreenCanvas(256, 256).getContext('2d'); // (smaller ones Chrome keeps on the processor)
      const gl = (card.gl = new OffscreenCanvas(4, 4).getContext('webgl'));
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
      card.pixel = new Uint8Array(4);
      this.drain();
      const { TEXTURE_2D, FRAMEBUFFER, COLOR_ATTACHMENT0 } = gl;
      gl.framebufferTexture2D(
        FRAMEBUFFER,
        COLOR_ATTACHMENT0,
        TEXTURE_2D,
        gl.getParameter(gl.TEXTURE_BINDING_2D),
        0
      );
      if (gl.checkFramebufferStatus(FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('no framebuffer');
    } catch {
      card.none = true; // no WebGL: the first part has to do
    }
  },

  step(name) {
    return { name, kids: new Map(), wait: 0, drains: 0, gl: 0, wall: 0 };
  },

  tickCard(time) {
    const { card } = this;
    this.collectCard();
    if (this.probing && this.drew) {
      this.probing = false;
      this.drain(); // (what came after the last step belongs to none)
      card.frames++;
      card.last = performance.now();
    }
    const seconds = (time - card.began) / 1000;
    const over = seconds >= this.CARD_SECONDS || card.none;
    if (over && (!card.queries.length || seconds > this.CARD_SECONDS + 1)) {
      this.finishCard();
      return;
    }
    this.tell(this.CARD_SECONDS - seconds);
    if (over) {
      this.probing = false; // (only the last timers are waited for)
      return;
    }
    if (this.probing || time - card.last < this.EVERY) return;
    Preview.bide(); // the waiting makes frames late: no reason for Quality Auto to ease off
    // what's still under way is finished first; then the same again, with nothing to wait for, is what asking costs
    const shown = UI.liveShown() ? UI.liveViewUi.canvas : Preview.canvas;
    card.touched.add(shown);
    this.drain();
    card.touched.add(shown);
    card.base.push(this.drain());
    card.now = card.root;
    card.mark = performance.now();
    this.drew = false;
    this.probing = true;
  },

  /* Wait until the card has done all that was drawn into the canvases touched since the last time → ms it took. */
  drain() {
    const { card } = this;
    const { gl, pen, touched, pixel } = card;
    const probing = this.probing;
    this.probing = false; // (its own calls aren't the app's)
    const from = performance.now();
    try {
      for (const canvas of touched)
        if (canvas.width > 1 && canvas.height > 1) pen.drawImage(canvas, 0, 0, 1, 1, 0, 0, 1, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pen.canvas);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    } finally {
      touched.clear();
      this.probing = probing;
    }
    return performance.now() - from;
  },

  /* the wait for what has been drawn so far goes to the step under way */
  settleStep() {
    const { card } = this;
    if (card.touched.size) {
      card.now.wait += this.drain();
      card.now.drains++;
    }
    const now = performance.now();
    card.now.wall += now - card.mark;
    card.mark = now;
  },

  /* a call while a frame is drawn step by step */
  stepped(one, self, args) {
    const { card } = this;
    if (one.pen) card.touched.add(self.canvas);
    if (this.DRAWS.test(one.name)) return this.timedDraw(self, () => one.fn.apply(self, args));
    if (!this.STAGES.has(one.name)) return one.fn.apply(self, args);
    this.settleStep();
    const from = card.now;
    const name = one.name === 'Generators.paintNow' ? this.look(one.name, args[2]) : one.name;
    if (!from.kids.has(name)) from.kids.set(name, this.step(name));
    card.now = from.kids.get(name);
    try {
      return one.fn.apply(self, args);
    } finally {
      if (this.card === card && this.probing) this.settleStep();
      card.now = from;
    }
  },

  /* a WebGL drawing, with Chrome's timer round it where it has one */
  timedDraw(gl, draw) {
    const { card } = this;
    const timer = !gl.isContextLost() && gl.getExtension('EXT_disjoint_timer_query');
    if (!timer || card.queries.length > 400) return draw();
    card.timer = true;
    const query = timer.createQueryEXT();
    timer.beginQueryEXT(timer.TIME_ELAPSED_EXT, query);
    try {
      return draw();
    } finally {
      timer.endQueryEXT(timer.TIME_ELAPSED_EXT);
      gl.flush(); // (as in Diagnostics.timed)
      card.queries.push({ gl, timer, query, step: card.now });
    }
  },
  collectCard() {
    this.card.queries = this.card.queries.filter(({ gl, timer, query, step }) => {
      if (gl.isContextLost()) return false;
      if (!timer.getQueryObjectEXT(query, timer.QUERY_RESULT_AVAILABLE_EXT)) return true;
      const ms = timer.getQueryObjectEXT(query, timer.QUERY_RESULT_EXT) / 1e6;
      timer.deleteQueryEXT(query);
      if (ms < 1000) step.gl += ms; // (more is a card that changed speed meanwhile)
      return false;
    });
  },

  finishCard() {
    const { made, frames, base, root, timer, none } = this.card;
    made.gpu = null;
    if (!none && frames) {
      const asking = [...base].sort((a, b) => a - b)[base.length >> 2];
      const picture = ({ name, kids, wait, drains, gl, wall }) => {
        const under = [...kids.values()].map(picture);
        // (a timer can't have more than went by from the step's start to the end of its wait: Diagnostics.cardTime)
        const own = Math.max(0, wait - drains * asking, Math.min(gl, wall)) / frames;
        const ms = under.reduce((sum, kid) => sum + kid.ms, own);
        const raw = [wait, drains, gl].map((value) => Math.round((value / frames) * 1000) / 1000);
        return {
          name,
          ms: Math.round(ms * 1000) / 1000,
          calls: 0,
          raw,
          kids: under.sort((a, b) => b.ms - a.ms),
        };
      };
      const tree = picture(root).kids;
      const about = Diagnostics.graphics();
      made.gpu = {
        frames, //                           drawn step by step
        busy: Math.round(tree.reduce((sum, kid) => sum + kid.ms, 0) * 1000) / 1000, // ms a frame, about
        asking: Math.round(asking * 100) / 100, // ms one wait costs by itself: taken off already
        timer, //                            Chrome's own timer was there for the WebGL drawings
        software: !!about && about.software, // no graphics card: the processor did it
        tree, //                             as the app's; raw: [ms waited, waits, ms by the timer], a frame
      };
    }
    this.stop(made);
  },

  closeCard() {
    const { gl } = this.card;
    const lose = gl && gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    this.card = null;
  },

  /* ── what recording costs ── */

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
        one.pen = name === 'canvas' && /2D/.test(object[Symbol.toStringTag] || '');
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
    if (this.recording && !this.card) this.hot.push(one.name);
  },
  restore() {
    for (const one of this.stands) this.putBack(one);
    this.stands = [];
  },

  /* after the warm-up */
  leaveOut() {
    for (const one of this.stands)
      if (!this.STAGES.has(one.name) && one.calls > this.HOT * this.frames && one.ms / one.calls < this.SHORT)
        this.putBack(one);
  },

  standIn(one) {
    const { fn } = one;
    const looks = one.name === 'Generators.paintNow';
    const wrapped = function (...args) {
      if (Flame.probing) return Flame.stepped(one, this, args);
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
    const { noting, probing } = this;
    this.noting = this.probing = false; // (asking isn't part of the show)
    try {
      return `${name} · ${Diagnostics.look(gen)}`;
    } finally {
      Object.assign(this, { noting, probing });
    }
  },
};
