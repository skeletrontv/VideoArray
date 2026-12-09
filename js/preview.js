/* preview.js: live playback of the composition in the page.
 *
 * Defines: Clock, CellPlayer, Preview
 *
 * One master clock drives every cell. Each cell owns up to three <video> elements: the clip on screen, a clip
 * blending in over it, and the next clip loading in the background, so a cell switches clips without a gap. Cells follow the clock by nudging
 * their playback speed, and jump only when they drift far (after a seek, or when a slow disk falls behind).
 *
 * The preview canvas is drawn at screen resolution (not the full output size) to keep it light; the grid
 * overlay above it handles clicking, selecting and dropping clips onto cells.
 */
'use strict';

/* ── Clock: the composition's time, in seconds ── */
const Clock = {
  time: 0,
  playing: false,
  lastTick: 0,

  tick(now) {
    if (this.playing) {
      const step = Math.min(0.25, (now - this.lastTick) / 1000); // a stalled tab doesn't jump ahead
      this.time += step;
      const length = Project.data.exportDuration;
      if (length > 0 && this.time >= length) this.time %= length; // the preview loops the export range
    }
    this.lastTick = now;
  },

  play() {
    this.playing = true;
    this.lastTick = performance.now();
    Bus.emit('clock');
  },

  pause() {
    this.playing = false;
    Bus.emit('clock');
  },

  toggle() {
    this.playing ? this.pause() : this.play();
  },

  seek(time) {
    this.time = Math.max(0, time);
    Bus.emit('clock');
  },
};

/* ── CellPlayer: the <video> elements of one cell ──
   Each element holds one stretch of a clip (a schedule `key`). Up to three are in use: the clip on screen, the
   one blending in over it, and the next one loading in the background so a switch has no gap. */
class CellPlayer {
  static MAX_VIDEOS = 4;
  /* How early a coming clip is opened (seconds): a proxy seeks in a blink, a full-size clip may need longer. Until
     then it holds no decoder. */
  static LEAD_PROXY = 1;
  static LEAD_FULL = 2.5;
  /* A <video> nothing has used for this long lets go of its file (and its decoder) */
  static IDLE = 1;

  constructor(holder) {
    this.holder = holder;
    this.videos = [];
    this.layers = []; // [{ video, layer }] for the current frame
    this.held = null; // the bottom picture, kept on screen while its replacement loads
  }

  makeVideo() {
    const video = el('video', { muted: true, playsInline: true, preload: 'auto' });
    video.muted = true;
    video.key = null;
    video.clipId = null;
    this.holder.append(video);
    this.videos.push(video);
    return video;
  }

  /* An element that isn't needed this frame and isn't the held picture, made on demand; null if all are busy
     (then the clip waits a frame or two, and what's on screen stays). */
  freeVideo(busy) {
    const free = this.videos.find((video) => !busy.has(video) && video !== this.held);
    if (free) return free;
    return this.videos.length < CellPlayer.MAX_VIDEOS ? this.makeVideo() : null;
  }

  /* (Re)open `video` on a layer's clip. Called again when the file to play changes (a proxy arrives, or the
     proxy setting changes): the cell keeps its last picture until the new file has a frame. */
  load(video, key, clip, time) {
    video.key = key;
    video.idleSince = 0;
    const file = Media.forPreview(clip); // a proxy when there is one
    if (video.clipId !== file.id) {
      video.clipId = file.id;
      video.src = Library.clipUrl(file);
    }
    video.currentTime = time;
  }

  /* let go of the file, so the decoder behind it is freed */
  unload(video) {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.key = video.clipId = null;
  }

  isReady(video) {
    return video && video.clipId && video.readyState >= 2 && !video.seeking;
  }

  update(state, playing) {
    const busy = new Set();
    this.layers = [];
    if (!state) {
      // an empty cell (or one whose clips were removed): its videos pause, then let go of their files
      this.held = null;
      this.release(busy);
      return;
    }

    for (const layer of state.layers) {
      let video = this.videos.find((candidate) => candidate.key === layer.key);
      if (!video) {
        video = this.freeVideo(busy);
        if (!video) continue;
        this.load(video, layer.key, layer.clip, layer.time);
      } else if (Media.forPreview(layer.clip).id !== video.clipId) {
        this.load(video, layer.key, layer.clip, layer.time);
      }
      busy.add(video);
      this.sync(video, layer, playing);
      this.layers.push({ video, layer });
    }
    const bottom = this.layers[0];
    if (bottom && this.isReady(bottom.video)) this.held = bottom.video;
    if (this.held) {
      // only a stand-in picture while the new clip loads: it stops on its frame rather than decode on
      if (!busy.has(this.held) && !this.held.paused) this.held.pause();
      busy.add(this.held);
    }

    // load what's coming next, paused on its first frame, shortly before it's needed
    for (const next of state.upcoming) {
      const lead = Media.forPreview(next.clip).isProxy ? CellPlayer.LEAD_PROXY : CellPlayer.LEAD_FULL;
      if (next.in !== undefined && next.in > lead) continue;
      let video = this.videos.find((candidate) => candidate.key === next.key);
      if (video) {
        if (Media.forPreview(next.clip).id !== video.clipId) {
          this.load(video, next.key, next.clip, next.time);
          video.pause();
        }
        busy.add(video);
        continue;
      }
      video = this.freeVideo(busy);
      if (!video) continue;
      this.load(video, next.key, next.clip, next.time);
      video.pause();
      busy.add(video);
    }
    this.release(busy);
  }

  /* videos not used this frame pause; ones unused for IDLE seconds let go of their file */
  release(busy) {
    const now = performance.now();
    for (const video of this.videos) {
      if (busy.has(video)) {
        video.idleSince = 0;
        continue;
      }
      if (!video.paused) video.pause();
      if (!video.clipId) continue;
      if (!video.idleSince) video.idleSince = now;
      else if (now - video.idleSince > CellPlayer.IDLE * 1000) this.unload(video);
    }
  }

  /* Keep one element in step with its layer: nudge the speed for small drift, jump for big drift. */
  sync(video, layer, playing) {
    // a clip with in/out points loops between them: the schedule's time jumps back, and the drift check follows
    const native = layer.loop && !layer.clip.trimmed;
    video.loop = native;
    const duration = layer.clip.duration;
    let drift = video.currentTime - layer.time;
    if (native && duration > 0) {
      // the clip wraps round, so 0.1 s past the end is the same as 0.1 s in
      if (drift > duration / 2) drift -= duration;
      if (drift < -duration / 2) drift += duration;
    }
    const tolerance = 0.5 * Math.max(1, layer.speed);
    if (playing && !layer.frozen) {
      if (Math.abs(drift) > tolerance && !video.seeking) {
        video.currentTime = layer.time + 0.05 * layer.speed;
      } else {
        const correction = Math.abs(drift) > 0.03 ? clamp(1 - drift, 0.9, 1.1) : 1;
        video.playbackRate = clamp(layer.speed * correction, 0.0625, 16);
      }
      if (video.paused) video.play().catch(() => {});
    } else {
      if (!video.paused) video.pause();
      if (Math.abs(drift) > 0.02 && !video.seeking) video.currentTime = layer.time;
    }
  }

  /* → layers for Compositor.cells, or 'keep' (see there) */
  pictures() {
    const paintFrom = (video) => (ctx, sx, sy, sw, sh, dx, dy, dw, dh) =>
      ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
    const out = [];
    const bottom = this.layers[0];
    const base = bottom && this.isReady(bottom.video) ? bottom : null;
    const baseVideo = base ? base.video : this.held;
    if (!baseVideo) return out;
    // mid-seek a video has no picture: leave the cell's last frame on the canvas
    if (baseVideo.readyState < 2 || baseVideo.seeking) return 'keep';
    out.push({
      width: baseVideo.videoWidth,
      height: baseVideo.videoHeight,
      paint: paintFrom(baseVideo),
      alpha: 1,
    });
    for (const { video, layer } of this.layers.slice(1)) {
      if (!this.isReady(video)) continue; // not loaded yet: the clip underneath carries on alone
      out.push({
        width: video.videoWidth,
        height: video.videoHeight,
        paint: paintFrom(video),
        alpha: layer.alpha,
        blend: layer.blend,
        overlay: layer.overlay,
        id: layer.key,
      });
    }
    return out;
  }

  dispose() {
    for (const video of this.videos) {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    }
    this.videos = [];
  }
}

/* ── Preview: canvas, grid overlay and the frame loop ── */
const Preview = {
  canvas: null,
  ctx: null,
  overlay: null,
  holder: null,
  players: [],
  layout: null,
  scale: 1,
  selected: new Set([0]),
  suspended: false,
  frames: 0, //       animation frames seen (UI refreshes every few)
  dirty: true, //     something changed while paused: draw on the next animation frame
  lastDraw: 0,
  lastFrameNo: -1,
  PAUSED_RATE: 15, // draws a second while paused (seeking cells settle, live input shows)
  stats: null, //     { fps, target, clipFps, dropped, playing, open } over the last second (see measure)

  init() {
    this.canvas = $('#preview-canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    // cells are drawn here first (a cell whose video is seeking keeps its last picture), then copied to the
    // visible canvas with the Look and the Frame on top
    this.mosh = Mosh.state();
    this.base = document.createElement('canvas');
    this.baseCtx = this.base.getContext('2d', { alpha: false });
    this.overlay = $('#preview-overlay');
    // the video elements sit in a tiny on-screen box: Chrome may stop decoding videos it thinks are hidden
    this.holder = $('#video-holder');

    new ResizeObserver(() => this.resize()).observe($('#preview-area'));
    Bus.on('project', () => this.rebuild());
    Bus.on('media', () => {
      this.drawOverlayLabels();
      this.dirty = true;
    });
    for (const name of ['clock', 'images', 'thumb']) Bus.on(name, () => (this.dirty = true));
    // a hidden or minimised window draws nothing, so its videos needn't decode either (they resume on return)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      for (const player of this.players) for (const video of player.videos) video.pause();
    });
    this.rebuild();
    requestAnimationFrame((now) => this.loop(now));
  },

  rebuild() {
    const project = Project.data;
    this.dirty = true;
    this.clearAll = true; // the layout or background may have changed: repaint around the cells too
    this.layout = Layout.compute(project);
    this.shown = null; // draw() picks the scene again
    const count = project.cells.length;
    while (this.players.length < count) this.players.push(new CellPlayer(this.holder));
    while (this.players.length > count) this.players.pop().dispose();
    for (const index of [...this.selected])
      if (index >= count || !this.layout.rects[index]) this.selected.delete(index);
    if (!this.selected.size) this.selected.add(0);
    this.resize();
  },

  resize() {
    const project = Project.data;
    const area = $('#preview-area');
    const ratio = window.devicePixelRatio || 1;
    const fit = Math.min((area.clientWidth - 32) / project.width, (area.clientHeight - 32) / project.height);
    const cssW = Math.max(1, Math.floor(project.width * fit));
    const cssH = Math.max(1, Math.floor(project.height * fit));
    this.scale = Math.min(1, fit * ratio);
    this.clearAll = true;
    this.canvas.width = this.base.width = Math.max(1, Math.round(project.width * this.scale));
    this.canvas.height = this.base.height = Math.max(1, Math.round(project.height * this.scale));
    for (const node of [this.canvas, this.overlay]) {
      node.style.width = `${cssW}px`;
      node.style.height = `${cssH}px`;
    }
    this.cssScale = fit;
    this.buildOverlay();
    this.draw();
  },

  /* ── the frame loop ── */
  loop(now) {
    requestAnimationFrame((next) => this.loop(next));
    if (this.suspended) return;
    Clock.tick(now);
    Sound.updateLive(Clock.time);
    Sound.sync(Clock.playing, Clock.time, Project.data);
    if (this.due(now)) {
      this.lastDraw = now;
      this.dirty = false;
      this.draw();
      this.drawn = (this.drawn || 0) + 1;
    }
    this.measure(now);
    if (this.frames++ % 6 === 0) Bus.emit('tick');
  },

  /* Draw only when there's something new: playing, once per frame of the composition's frame rate (the clips
     change no faster, and a 144 Hz screen would otherwise draw everything 144 times a second); paused, when
     something changed, and a few times a second so seeking cells settle. */
  due(now) {
    if (Clock.playing) {
      const frameNo = Math.floor(Clock.time * Project.data.fps + 1e-6);
      if (frameNo === this.lastFrameNo) return false;
      this.lastFrameNo = frameNo;
      return true;
    }
    this.lastFrameNo = -1;
    return this.dirty || now - this.lastDraw >= 1000 / this.PAUSED_RATE;
  },

  /* Once a second: how many frames the preview drew, how fast the playing clips delivered theirs, and how many
     of those the video decoders dropped (late). Shown in the transport bar. */
  measure(now) {
    if (!this.statsSince) {
      this.statsSince = now;
      this.drawn = 0;
      return;
    }
    const seconds = (now - this.statsSince) / 1000;
    if (seconds < 1) return;
    let frames = 0;
    let dropped = 0;
    let playing = 0;
    let open = 0;
    const last = this.videoCounts || new WeakMap();
    const next = new WeakMap();
    for (const player of this.players) {
      for (const video of player.videos) {
        if (!video.getAttribute('src')) continue;
        open++;
        const quality = video.getVideoPlaybackQuality();
        next.set(video, quality);
        const before = last.get(video);
        if (video.paused || !before) continue;
        playing++;
        frames += Math.max(0, quality.totalVideoFrames - before.totalVideoFrames);
        dropped += Math.max(0, quality.droppedVideoFrames - before.droppedVideoFrames);
      }
    }
    this.videoCounts = next;
    this.stats = {
      fps: this.drawn / seconds,
      target: Project.data.fps,
      clipFps: playing ? frames / playing / seconds : 0,
      dropped: frames ? dropped / frames : 0,
      playing,
      open,
      live: Clock.playing,
    };
    this.statsSince = now;
    this.drawn = 0;
    Bus.emit('stats');
  },

  draw() {
    // with the timeline on, the scene playing now (its own grid and cells); otherwise the project
    const project = Scenes.at(Project.data, Clock.time);
    if (project !== this.shown) {
      this.shown = project;
      this.drawLayout = project === Project.data ? this.layout : Layout.compute(project);
      while (this.players.length < project.cells.length) this.players.push(new CellPlayer(this.holder));
      this.clearAll = true;
      this.overlay.classList.toggle('timeline', project !== Project.data);
    }
    const layout = this.drawLayout;
    const cells = project.cells;
    for (let i = 0; i < this.players.length; i++) {
      const shown = i < cells.length && layout.rects[i];
      this.players[i].update(shown ? Schedule.at(cells[i], Clock.time, project) : null, Clock.playing);
    }
    const base = this.baseCtx;
    base.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    base.imageSmoothingQuality = 'high';
    Compositor.cells(base, project, layout, (i) => this.players[i].pictures(), this.clearAll, Clock.time);
    this.clearAll = false;
    const ctx = this.ctx;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    Compositor.finish(ctx, this.base, this.scale, project, layout, Clock.time, this.mosh);
  },

  /* Stop playing and drawing (the export needs the decoders). */
  suspend() {
    Clock.pause();
    Sound.stopPlayback();
    this.suspended = true;
    for (const player of this.players) player.update(null, false);
  },

  resume() {
    this.suspended = false;
  },

  /* ── the grid overlay: selection and drop targets ── */
  buildOverlay() {
    this.overlay.textContent = '';
    this.layout.rects.forEach((rect, index) => {
      if (!rect) return; // inside a span: the span's box covers it
      const s = this.cssScale;
      const node = el('div.cell-box', {
        dataset: { index },
        style: `left:${rect.x * s}px;top:${rect.y * s}px;width:${rect.w * s}px;height:${rect.h * s}px`,
        onclick: (event) => this.select(index, event.shiftKey || event.ctrlKey || event.metaKey),
        ondragover: (event) => {
          if (!event.dataTransfer.types.includes('application/x-videoarray')) return;
          event.preventDefault();
          node.classList.add('drop');
        },
        ondragleave: () => node.classList.remove('drop'),
        ondrop: (event) => {
          node.classList.remove('drop');
          const data = event.dataTransfer.getData('application/x-videoarray');
          if (!data) return;
          event.preventDefault();
          event.stopPropagation();
          Bus.emit('assign', {
            cells: this.selected.has(index) ? [...this.selected] : [index],
            source: JSON.parse(data),
          });
        },
      });
      node.append(el('span.cell-label'));
      this.overlay.append(node);
    });
    this.drawOverlayLabels();
  },

  drawOverlayLabels() {
    const cells = Project.data.cells;
    for (const node of this.overlay.children) {
      const index = Number(node.dataset.index);
      const cell = cells[index];
      node.classList.toggle('selected', this.selected.has(index));
      const missing = cell.source && !Media.sourceExists(cell.source);
      node.classList.toggle('missing', !!missing);
      node.classList.toggle('empty', !cell.source);
      const label = node.firstChild;
      label.textContent = `${index + 1}${cell.source ? ' · ' + Media.sourceName(cell.source) : ''}${
        missing ? ' (not loaded)' : ''
      }`;
    }
  },

  select(index, add) {
    if (add) {
      if (this.selected.has(index) && this.selected.size > 1) this.selected.delete(index);
      else this.selected.add(index);
    } else {
      this.selected = new Set([index]);
    }
    this.drawOverlayLabels();
    Bus.emit('selection');
  },

  selectAll() {
    this.selected = new Set(
      Project.data.cells.map((_, index) => index).filter((index) => this.layout.rects[index])
    );
    this.drawOverlayLabels();
    Bus.emit('selection');
  },
};
