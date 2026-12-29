/* panels/transport.js: the transport under the preview: back to the start, play, near the end, full screen, the monitor view, the
 * time, the beat readout (BPM over the count, in the sound's block), the Quality and FPS boxes, the REC box, and the
 * ruler: a measuring-tape timeline over the render length. Click or drag the ruler to move the playhead; a
 * marked range (I and O) is shaded between brackets. It looks the same in every view that has it.
 *
 * The Clip / Show switch (`Project.data.playback`): a Clip is as long as the render and starts again; a Show has no
 * length, so the ruler shows the minute it's in, or one pass of the sequence (`rulerPass`).
 *
 * The 4:3 mode button is for everything at once: every scene, its cells and what goes out by itself (Scenes.setFourThree).
 *
 * Adds to UI: buildTransport, setPlayback, refreshPlayback, toggleFourThree, fourThreeSays, refreshFourThree, rulerPass, rulerLength, onRuler, fromRuler, moveTransport, refreshTransport, placePlayhead, rulerWindow, followTransport,
 *             bindRuler, timeAtRuler, frameTime, drawRuler, drawRange, rulerScale, rulerColours,
 *             markRange, clearRange, seekNearEnd, buildGauges, refreshGauges, autoStep, refreshFps, showRendering, toggleFullscreen, bindFullscreen,
 *             refreshBeat
 *
 * While a render runs (body.exporting) the transport follows the render instead of the preview: the playhead and
 * the ruler's fill show the frame being rendered (Exporter.view), the time and the frame rate are the render's,
 * the REC box pulses and Stop cancels. The side panels dim, and the preview shows the frames as they're rendered
 * (Preview.showRender).
 */
'use strict';

/* The ruler's scales: a labelled major tick every `major` seconds, split into minor ticks (the first split that
   leaves them far enough apart; 'frames' means one per frame), with a mid tick halfway when the split is even.
   The first scale whose labels have room wins (UI.rulerScale). */
const RULER_SCALES = [
  [0.5, [5, 2]],
  [1, ['frames', 10, 5, 2]],
  [2, [10, 4, 2]],
  [5, [10, 5]],
  [10, [10, 5, 2]],
  [15, [15, 3]],
  [30, [30, 6, 3]],
  [60, [12, 6, 4, 2]],
  [120, [12, 4, 2]],
  [300, [10, 5]],
  [600, [10, 5, 2]],
  [900, [15, 3]],
  [1800, [6, 3]],
  [3600, [12, 6, 4]],
];

Object.assign(UI, {
  RULER_LABEL_ROOM: 70, // px between labelled ticks
  RULER_TICK_ROOM: 6, //   px between the smallest ticks
  RULER_PAGE: 60, //       seconds of a Show the ruler has at a time

  /* ── the transport bar (its buttons and readouts are in index.html) ── */

  buildTransport() {
    this.play = $('#play');
    this.play.onclick = () => Clock.toggle();
    this.toStart = $('#to-start');
    this.toStart.onclick = () => Clock.seek(0);
    this.toEnd = $('#to-end');
    this.toEnd.onclick = () => this.seekNearEnd();
    this.playback = $('#playback');
    this.playback.onclick = () => this.setPlayback(Project.data.playback === 'show' ? 'clip' : 'show');
    this.fourThree = $('#four-three');
    this.fourThree.onclick = () => this.toggleFourThree();
    this.stopRender = $('#stop-render');
    this.stopRender.onclick = () => Exporter.cancel();
    this.timeLabel = $('#time span');
    this.lengthLabel = $('#length');
    this.status = $('#transport-status');
    this.buildGauges();
    this.ruler = $('#ruler');
    this.rulerCanvas = $('#ruler-canvas');
    this.playhead = $('#playhead');
    this.rulerFill = $('#ruler-fill');
    this.bpmLabel = $('#bpm');
    this.countBoxes = $('#count');
    this.bindRuler();
    this.bindFullscreen();
    new ResizeObserver(() => this.drawRuler()).observe(this.ruler);
    Bus.on('project', () => {
      const { exportDuration, fps, range, timeline, scenes, playback } = Project.data;
      if (this.whenChanged('playback', [playback])) this.refreshPlayback();
      this.refreshFourThree();
      const names = scenes.map(({ id, name }) => [id, name]);
      if (this.whenChanged('ruler', [exportDuration, fps, range, timeline, names, playback]))
        this.drawRuler();
    });
    Bus.on('theme', () => this.drawRuler());
    Bus.on('stats', () => this.refreshGauges());
    Bus.on('export', (detail) => this.showRendering(detail));
    // the loop below sleeps while nothing moves; these can change what it shows
    for (const name of ['clock', 'project', 'sound', 'export']) Bus.on(name, () => this.moveTransport());
    this.refreshPlayback();
    this.refreshFourThree();
    this.moveTransport();
  },

  /* 'clip' or 'show'. A Show goes on from where the Clip was; back in a Clip, the time is one of its own again. */
  setPlayback(playback) {
    if (Exporter.running || playback === Project.data.playback) return;
    Project.data.playback = playback;
    Project.changed('playback', { apart: true });
  },
  refreshPlayback() {
    const { playback, exportDuration } = Project.data;
    const show = playback === 'show';
    for (const word of this.playback.children)
      word.classList.toggle('now', word.dataset.playback === playback);
    this.playback.title = show
      ? 'Show: no length. The time counts up and nothing starts again. Click for Clip'
      : 'Clip: as long as the render, and starts again at its end. Click for Show (no length, for live)';
    if (!show && Clock.time >= exportDuration) Clock.seek(Clock.time % exportDuration);
    this.toEnd.disabled = show; // (it has none)
    this.shownLength = null;
  },

  /* 4:3 mode for everything: on, unless all of it is on already */
  toggleFourThree() {
    if (Exporter.running) return;
    const project = Project.data;
    Scenes.setFourThree(project, Scenes.fourThree(project) !== 'on');
    Project.changed('look', { apart: true });
    this.projectStatus(this.fourThreeSays());
  },
  /* why a click changed nothing in the picture on screen, or only some of it; '' when all of it changed */
  fourThreeSays() {
    const shown = Scenes.at(Preview.subject(), Clock.time);
    const part = Matrix.drawnForWall(shown, Layout.compute(shown));
    if (part === 'none') return '';
    const mode = Scenes.fourThree(Project.data) === 'on' ? 'on' : 'off';
    return part === 'all'
      ? `4:3 mode is ${mode}. This scene looks the same: its picture goes over several screens, and always fits the wall`
      : `4:3 mode is ${mode}. Pictures over several screens look the same: they always fit the wall`;
  },
  refreshFourThree() {
    const state = Scenes.fourThree(Project.data);
    if (state === this.shownFourThree) return;
    this.shownFourThree = state;
    this.fourThree.classList.toggle('on', state === 'on');
    this.fourThree.classList.toggle('part', state === 'mixed');
    this.fourThree.setAttribute('aria-pressed', state === 'mixed' ? 'mixed' : String(state === 'on'));
    const says = {
      on: 'on everywhere. Click to switch it off everywhere',
      off: 'off. Click to switch it on everywhere',
      mixed: 'on in some scenes or cells. Click to switch it on everywhere',
    };
    this.fourThree.title = `4:3 mode, for 4:3 monitors that stretch a 16:9 signal: every scene, cell and the render. It's ${says[state]}. A picture over several screens (a matrix group) always fits the wall's screens, on or off`;
  },

  /* show the playhead, the time and the beat again (`dirty`: even at the same time) */
  moveTransport(dirty = false) {
    if (dirty) this.transportDirty = true;
    this.nextFrame('transport', () => this.followTransport());
  },

  /* Every frame while playing, rendering or listening to a live input: move the playhead, and the time when its frame changed (the preview's time, or while a render
     runs the frame it drew last). */
  followTransport() {
    if (Clock.playing || Exporter.running || Sound.live) this.moveTransport();
    const view = Exporter.running ? Exporter.view : null;
    const time = view ? view.time : Clock.time;
    const heard = view ? time : Sound.time(); // (Live's preview, paused, hears on)
    this.refreshBeat(heard);
    this.followSound(heard);
    if (time === this.shownTime && !this.transportDirty) return;
    this.shownTime = time;
    this.transportDirty = false;
    this.refreshTransport();
    if (this.refreshSequenceNow) this.refreshSequenceNow();
  },

  /* Play / Pause, the time and the playhead (from followTransport, and on Bus 'clock'). It runs every frame while
     playing, so it only touches what changed. */
  refreshTransport() {
    const view = Exporter.running ? Exporter.view : null;
    const project = Project.data;
    const length = view ? view.length : showing(project) ? Infinity : project.exportDuration;
    const time = view ? view.time : Clock.time;
    const fps = Math.round(project.fps) || 30;
    if (Clock.playing !== this.shownPlaying) {
      this.shownPlaying = Clock.playing;
      const [sign, word] = Clock.playing ? ['❚❚', ' Pause'] : ['▶', ' Play'];
      this.play.replaceChildren(sign, el('span.word', {}, word)); // (the word goes where it's narrow)
      this.play.classList.toggle('on', Clock.playing);
      document.body.classList.toggle('playing', Clock.playing);
    }
    const frame = Math.floor(time * fps + 1e-6);
    const now = Effects.timecode(frame, fps);
    if (now !== this.shownTimecode) {
      this.shownTimecode = now;
      this.timeLabel.firstChild.data = now; // (the same text node: a new one would be more to lay out)
    }
    const long = Number.isFinite(length) ? Effects.timecode(Math.round(length * fps), fps) : 'no end';
    if (long !== this.shownLength) {
      this.shownLength = long;
      this.lengthLabel.textContent = long;
      this.lengthLabel.classList.toggle('endless', !Number.isFinite(length)); // (else css puts "duration" before it)
    }
    this.placePlayhead(time, length, !!view, view ? view.from || 0 : 0);
  },

  /* the playhead at `time`, and while rendering the fill behind it, from where the render started (`from`) */
  placePlayhead(time, length, rendering, from = 0) {
    const width = this.rulerWidth || 0; // measured in drawRuler: reading it here every frame would force layouts
    const win = rendering ? { start: 0, length } : this.rulerWindow();
    if (!rendering) {
      time = this.onRuler(time);
      const drawn = this.rulerDrawn;
      // (a Show's next minute, or a render that's over)
      if (drawn && (drawn.start !== win.start || drawn.length !== win.length)) return this.drawRuler();
    }
    const at = (seconds) =>
      clamp(win.length > 0 ? ((seconds - win.start) / win.length) * width : 0, 0, width);
    const x = at(time);
    const outside = time < win.start - 1e-6 || time > win.start + win.length + 1e-6;
    if (outside !== this.shownOutside)
      this.playhead.style.visibility = (this.shownOutside = outside) ? 'hidden' : '';
    this.playhead.style.transform = `translateX(${x}px)`;
    const left = rendering ? at(from) : 0;
    const fill = rendering ? Math.max(0, x - left) : 0;
    if (fill !== this.shownFill || left !== this.shownFillLeft) {
      this.shownFill = fill;
      this.shownFillLeft = left;
      this.rulerFill.style.left = `${left}px`;
      this.rulerFill.style.width = `${fill}px`;
    }
  },

  /* The stretch of the render the ruler shows → { start, length } in seconds: all of it, or in the Sequencer the
     part it's zoomed in on (UI.seq.zoom). */
  rulerWindow() {
    if (showing(Project.data) && !this.rulerPass()) {
      const start = Math.floor(Clock.time / this.RULER_PAGE) * this.RULER_PAGE;
      return { start, length: this.RULER_PAGE };
    }
    const length = this.rulerLength();
    const zoom = this.view === 'sequencer' && this.seq ? this.seq.zoom : null;
    if (!zoom || !(zoom.length < length)) return { start: 0, length };
    return { start: clamp(zoom.start, 0, length - zoom.length), length: zoom.length };
  },

  /* A Show's ruler: with a sequence playing (or in the Sequencer) it's one pass, so many seconds long, that the playhead
     goes over again and again; else 0, and it shows the minute the time is in. In a Clip always 0. */
  rulerPass() {
    const project = Project.data;
    if (!showing(project)) return 0;
    if (this.view === 'sequencer') return Scenes.total(project) || project.exportDuration;
    return Scenes.on(project) ? Scenes.total(project) : 0;
  },
  /* the seconds the whole ruler stands for (zoomed out) */
  rulerLength() {
    const { exportDuration } = Project.data;
    const pass = this.rulerPass();
    if (!pass) return exportDuration;
    return this.view === 'sequencer' ? Math.max(pass, exportDuration) : pass; // (room for more bars)
  },
  /* where composition time `time` is on the ruler, and back */
  onRuler(time) {
    const pass = this.rulerPass();
    return pass ? time % pass : time;
  },
  fromRuler(at) {
    const pass = this.rulerPass();
    return pass ? Math.floor(Clock.time / pass) * pass + at : at;
  },

  /* ── the ruler ── */

  /* Click or drag to seek; hover shows the time under the pointer; ← → step a frame (Shift: a second) while it
     has focus, Home and End jump to the ends. */
  bindRuler() {
    const ruler = this.ruler;
    const hover = $('#ruler-hover');
    const hoverTime = hover.querySelector('span');
    let dragging = false;
    let from = 0; // the start of the pass the drag began in
    const seek = (event) => Clock.seek(from + this.timeAtRuler(event.clientX));
    ruler.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      dragging = true;
      from = this.fromRuler(0);
      ruler.setPointerCapture(event.pointerId);
      ruler.focus();
      seek(event);
    });
    ruler.addEventListener('pointermove', (event) => {
      if (dragging) seek(event);
      const box = ruler.getBoundingClientRect();
      hover.style.transform = `translateX(${clamp(event.clientX - box.left, 0, box.width)}px)`;
      hoverTime.textContent = fmtTime(this.timeAtRuler(event.clientX), 1);
      ruler.classList.add('hovering');
    });
    const stop = () => (dragging = false);
    ruler.addEventListener('pointerup', stop);
    ruler.addEventListener('pointercancel', stop);
    ruler.addEventListener('pointerleave', () => ruler.classList.remove('hovering'));
    ruler.addEventListener('keydown', (event) => {
      const fps = Project.data.fps;
      const step = event.shiftKey ? fps : 1; // frames: one, or a second's worth with Shift
      const frame = Math.round(Clock.time * fps);
      const moves = {
        ArrowLeft: () => frame - step,
        ArrowRight: () => frame + step,
        Home: () => 0,
        End: () => Infinity, // clamped to the last frame
      };
      if (!moves[event.key]) return;
      event.preventDefault();
      event.stopPropagation(); // Home is also the window's "back to the start"
      Clock.seek(this.frameTime(moves[event.key]()));
    });
  },

  /* the time on the ruler under a pointer at `clientX`, on a whole frame */
  timeAtRuler(clientX) {
    const box = this.ruler.getBoundingClientRect();
    const share = clamp((clientX - box.left) / Math.max(1, box.width), 0, 1);
    const win = this.rulerWindow();
    return this.rulerFrame(win.start + share * win.length);
  },
  /* a time on the ruler, on a whole frame */
  rulerFrame(at) {
    const { fps } = Project.data;
    if (!showing(Project.data)) return this.frameTime(Math.round(at * fps));
    const pass = this.rulerPass();
    return (
      Math.max(
        0,
        Math.min(Math.round(at * fps), pass ? Math.round(this.rulerLength() * fps) - 1 : Infinity)
      ) / fps
    );
  },

  /* the time of frame `frame`, kept between the first and the last frame of the render; a Show has no last one (End: stay) */
  frameTime(frame) {
    if (showing(Project.data)) return frame === Infinity ? Clock.time : Math.max(0, frame) / Project.data.fps;
    const { fps, exportDuration } = Project.data;
    const last = Math.max(0, Math.round(exportDuration * fps) - 1);
    return clamp(frame, 0, last) / fps;
  },

  /* Draw the ticks: long labelled ones, mid ones halfway, short ones between, hanging from the top edge like a
     measuring tape, whether or not the sequence plays (which scene plays when is the Sequencer's to show). Redrawn
     when the ruler's size, the render length, the frame rate, the range or the theme change. */
  drawRuler() {
    const canvas = this.rulerCanvas;
    const width = this.ruler.clientWidth;
    const height = this.ruler.clientHeight;
    this.rulerWidth = width;
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const project = Project.data;
    const show = showing(project);
    const length = show && !this.rulerPass() ? Infinity : this.rulerLength();
    const win = (this.rulerDrawn = this.rulerWindow());
    const colours = this.rulerColours();
    this.drawRange(ctx, project, width, height, colours, win); // under the ticks
    ctx.fillStyle = colours.edge;
    ctx.fillRect(0, 0, width, 1);

    const perSecond = width / Math.max(win.length, 0.001);
    const { major, minor, splits } = this.rulerScale(perSecond, project.fps);
    const first = Math.ceil(win.start / minor - 1e-6);
    const last = Math.floor((win.start + win.length) / minor + 1e-6);
    ctx.font = '10.5px ui-monospace, Consolas, monospace';
    ctx.textBaseline = 'alphabetic';
    this.rulerTicks = []; // { time, level: 2 labelled, 1 mid, 0 short }: the Sequencer's grid and snapping
    for (let k = first; k <= last; k++) {
      const x = Math.min(width - 1, Math.round((k * minor - win.start) * perSecond)) + 0.5;
      const isMajor = k % splits === 0;
      const isMid = !isMajor && splits % 2 === 0 && k % (splits / 2) === 0;
      this.rulerTicks.push({ time: k * minor, level: isMajor ? 2 : isMid ? 1 : 0 });
      const size = isMajor ? 0.62 : isMid ? 0.4 : 0.22;
      ctx.fillStyle = isMajor ? colours.major : isMid ? colours.mid : colours.minor;
      ctx.fillRect(x - 0.5, 0, 1, Math.round(height * size));
      if (isMajor) {
        ctx.fillStyle = colours.label;
        ctx.fillText(fmtTime(k * minor, major < 1 ? 1 : 0), x + 4, height - 6);
      }
    }
    // the end of the render: a double line
    if (win.start + win.length >= length - 1e-6) {
      ctx.fillStyle = colours.major;
      ctx.fillRect(width - 1, 0, 1, height);
      ctx.fillRect(width - 4, 0, 1, height);
    }
    this.moveTransport(true); // the playhead's place depends on the width
    if (this.drawSequenceGrid) this.drawSequenceGrid();
  },

  /* The marked range, when it's on: shaded, between brackets ([ at its first frame, ] after its last). */
  drawRange(ctx, project, width, height, colours, win) {
    if (!project.range.on || showing(project)) return;
    const span = Exporter.frameRange(project);
    if (span.first === 0 && span.last === span.total) return;
    const x = (frame) => Math.round(((frame / project.fps - win.start) / win.length) * width);
    const x0 = x(span.first);
    const x1 = x(span.last);
    ctx.fillStyle = colours.range;
    ctx.fillRect(x0, 0, x1 - x0, height);
    ctx.fillStyle = colours.bracket;
    for (const [x, inward] of [
      [x0, 1],
      [x1 - 1, -1],
    ]) {
      ctx.fillRect(x, 0, 1, height);
      ctx.fillRect(inward > 0 ? x : x - 5, 0, 6, 2);
      ctx.fillRect(inward > 0 ? x : x - 5, height - 2, 6, 2);
    }
  },

  /* the scale for `perSecond` pixels a second → { major, minor, splits } (minor ticks per major) */
  rulerScale(perSecond, fps) {
    for (const [major, options] of RULER_SCALES) {
      if (major * perSecond < this.RULER_LABEL_ROOM) continue;
      for (const option of options) {
        const splits = option === 'frames' ? Math.round(fps) : option;
        if ((major / splits) * perSecond >= this.RULER_TICK_ROOM)
          return { major, minor: major / splits, splits };
      }
      return { major, minor: major, splits: 1 };
    }
    return { major: 7200, minor: 600, splits: 12 };
  },

  /* The ruler's colours, mixed from the theme's phosphor colour like the CSS ones (a canvas can't read var()). */
  rulerColours() {
    const style = getComputedStyle(document.documentElement);
    const rgb = (name) => {
      const hex = style.getPropertyValue(name).trim().replace('#', '');
      const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
      return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) || 0);
    };
    const fg = rgb('--fg');
    const ink = rgb('--ink');
    const mix = (share) => `rgb(${fg.map((c, i) => Math.round(ink[i] + (c - ink[i]) * share)).join(',')})`;
    return {
      minor: mix(0.34),
      mid: mix(0.55),
      major: mix(0.88),
      label: mix(0.72),
      edge: mix(0.4),
      range: mix(0.2),
      bracket: mix(1),
    };
  },

  /* ── the render range (I and O) ── */

  /* I: the range starts at the frame under the playhead; O: it ends after it (that frame included). The other
     edge stays where it was, unless that leaves nothing: then it goes to the start or the end. Turns it on. */
  markRange(edge) {
    const project = Project.data;
    if (showing(project)) return; // (a range is part of a Clip)
    const { total } = Exporter.whole(project);
    const fps = project.fps;
    const frame = clamp(Math.floor(Clock.time * fps + 1e-6), 0, total - 1);
    const range = project.range;
    const length = total / fps;
    if (edge === 'in') {
      range.start = frame / fps;
      if (!(range.end > range.start) || range.end > length) range.end = length;
    } else {
      range.end = (frame + 1) / fps;
      if (!(range.start < range.end)) range.start = 0;
    }
    range.on = true;
    Project.changed('export', { apart: true });
  },

  /* Forget the range: renders cover the whole length again. */
  clearRange() {
    Object.assign(Project.data.range, { on: false, start: 0, end: 0 });
    Project.changed('export', { apart: true });
  },

  /* ── the beat readout: the tempo over the count (the beat playing now lit) (it only shows them), in the sound's block, panels/soundblock.js ── */

  /* Every frame: the BPM and the count at `time`, touching the DOM only when they change; the step boxes in the
     panels follow the same count. */
  refreshBeat(time) {
    const project = Project.data;
    const reacting = Sound.reacting(project);
    const count = Sound.reacting(this.liveHears(project)) ? Sound.countAt(project, time) : null;
    this.followSteps(count);
    const bpm = reacting ? Sound.bpmNow(project) : 0;
    const size = Sound.count(project);
    const key = `${bpm}|${size}|${count ? count.position : -1}`;
    if (key === this.beatShown) return;
    this.beatShown = key;
    this.bpmLabel.textContent = bpm > 0 ? String(Math.round(bpm)) : '–'; // (exact in the Input pop-up)
    // (css puts "BPM" after it where there's room)
    if (this.countBoxes.children.length !== size) {
      this.countBoxes.textContent = '';
      this.countBoxes.append(...[...Array(size)].map(() => el('i')));
      this.countBoxes.classList.toggle('small', size > 8);
    }
    [...this.countBoxes.children].forEach((box, i) =>
      box.classList.toggle('now', !!count && i === count.position)
    );
  },

  /* The ▶| button: NEAR_END seconds before the end, to see how it loops (a shorter composition: its start). Playing
     or paused, it stays so. */
  NEAR_END: 5,
  seekNearEnd() {
    const { fps, exportDuration } = Project.data;
    Clock.seek(this.frameTime(Math.round((exportDuration - this.NEAR_END) * fps)));
  },

  /* ── the Quality and FPS boxes ── */

  /* Two small boxes that say how the preview is set and how it's doing. A click opens the choices (a drop-down lies
     over each box, unseen); pointing at one shows the rest: the step Quality Auto is on, and for FPS its details. */
  buildGauges() {
    const gauge = (box, select, label) => {
      const tip = el('span.gauge-tip');
      select.setAttribute('aria-label', label);
      select.addEventListener('change', () => select.blur()); // (or the number keys would pick from it)
      box.append(select, tip);
      return { box, value: $('b', box), select, tip };
    };
    this.gauges = {
      quality: gauge($('#quality'), this.qualitySelect(), 'Preview quality'),
      fps: gauge($('#fps'), this.capSelect(), 'Most frames a second'),
    };
    this.bindFpsDetails();
  },

  /* What they're set to (Preview.settings) and what the last second was like. */
  refreshGauges() {
    if (!this.gauges) return;
    const { quality, fps } = this.gauges;
    const { settings } = Preview;
    const auto = settings.quality === 'auto';
    quality.select.value = settings.quality;
    fps.select.value = String(settings.fpsCap);
    quality.select.disabled = fps.select.disabled = Exporter.running; // (the preview shows the render then)
    quality.value.textContent = auto ? 'Auto' : `${settings.quality}%`;
    const means = {
      auto: 'Auto: 100% while this computer keeps up',
      100: '100%: as the render draws',
      75: '75%: smaller, everything drawn',
      50: '50%: smaller, drawn the lighter way',
      25: '25%: smallest, drawn the lighter way',
    };
    const says = (tip, lines) =>
      tip.replaceChildren(...lines.filter(Boolean).map((line) => el('span', {}, line)));
    says(quality.tip, [means[settings.quality], this.autoStep(), 'The preview only. Q: 50% and back']);
    this.refreshFps();
  },

  /* "Auto −3: 50%, 20 fps", or nothing when Quality Auto isn't easing the load */
  autoStep() {
    return Preview.power ? `Auto −${Preview.power}: ${Preview.POWER_STEPS[Preview.power]}` : '';
  },

  /* The FPS box: frames drawn a second, in red when the preview can't keep up (Preview.measure, once a second; in the
     Live view liveJudge). While rendering: how many frames a second the render gets through. Pointed at, the tip says
     more (panels/fpsdetails.js). */
  refreshFps() {
    const { box, value, tip } = this.gauges.fps;
    const pace = this.pace();
    const lines = [];
    let shown = '–';
    let warn = false;
    if (Exporter.running) {
      const speed = this.renderSpeed;
      if (speed) shown = speed.toFixed(speed < 99.95 ? 1 : 0);
      lines.push('Frames rendered a second');
    } else if (pace) {
      shown = String(Math.round(pace.fps));
      warn = pace.fps < pace.target * 0.9 || pace.dropped > 0.05;
      if (this.fpsPointed) lines.push(...this.fpsDetails(pace));
      if (warn && !Preview.power) lines.push('Too much here: try a lower Quality');
    } else lines.push('Frames a second, shown while playing');
    if (!Exporter.running) lines.push('Click: the most it draws');
    if (value.textContent !== shown) value.textContent = shown;
    box.classList.toggle('warn', warn);
    if (this.fpsPointed)
      tip.replaceChildren(
        ...lines.filter(Boolean).map((line) => (line instanceof Node ? line : el('span', {}, line)))
      );
  },

  /* ── while rendering ── */

  /* Exporter's progress (Bus 'export'): Stop instead of Play, which frame of how many and the time left, the
     render's speed; afterwards what happened, for a few seconds (the Export panel keeps the whole message). */
  showRendering({ state, frame, frames, left, speed, batch, message }) {
    const running = state === 'running';
    this.play.hidden = running;
    this.toStart.hidden = this.toEnd.hidden = running;
    this.stopRender.hidden = !running;
    clearTimeout(this.statusTimer);
    this.status.classList.toggle('error', state === 'error');
    if (running) {
      const which = batch ? `[${batch.index}/${batch.count}] ${batch.label} · ` : '';
      this.status.textContent = frame
        ? `${which}frame ${frame} / ${frames} · ${left} left`
        : `${which}starting…`;
      this.renderSpeed = speed || 0;
    } else {
      const text = { done: message, cancelled: message || 'Cancelled.', error: `Failed: ${message}` }[state];
      this.status.textContent = text || '';
      this.status.title = text || '';
      this.statusTimer = setTimeout(() => (this.status.textContent = this.status.title = ''), 10000);
      this.renderSpeed = 0;
    }
    this.refreshGauges();
    this.moveTransport(true);
  },

  /* ── full screen: the preview alone, the pointer hidden while it rests ── */

  toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else
      $(this.liveShown() ? '#live-stage' : '#preview-area')
        .requestFullscreen()
        .catch(() => {});
  },

  bindFullscreen() {
    const area = $('#preview-area');
    const button = $('#fullscreen');
    button.onclick = () => this.toggleFullscreen();
    let resting = null;
    const wake = () => {
      area.classList.remove('resting');
      clearTimeout(resting);
      resting = setTimeout(() => area.classList.add('resting'), 2000);
    };
    area.addEventListener('pointermove', wake);
    document.addEventListener('fullscreenchange', () => {
      const full = document.fullscreenElement === area;
      button.classList.toggle('on', full);
      if (full) wake();
      else {
        clearTimeout(resting);
        area.classList.remove('resting');
      }
    });
  },
});
