/* preview.js: live playback of the composition in the page.
 *
 * Defines: Clock, CellPlayer, Preview
 *
 * One master clock drives every cell. Each cell owns two <video> elements: the one on screen and one that loads
 * the next clip in the background, so a cell switches clips without a gap. Cells follow the clock by nudging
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

/* ── CellPlayer: the two <video> elements of one cell ── */
class CellPlayer {
  constructor(holder) {
    this.videos = [this.makeVideo(holder), this.makeVideo(holder)];
    this.shown = null; // the element being drawn (it keeps showing while the next one gets ready)
  }

  makeVideo(holder) {
    const video = el('video', { muted: true, playsInline: true, preload: 'auto' });
    video.muted = true;
    video.clipId = null;
    holder.append(video);
    return video;
  }

  load(video, clip, time) {
    video.clipId = clip.id;
    video.src = Library.clipUrl(clip);
    video.currentTime = time;
  }

  isReady(video) {
    return video.clipId && video.readyState >= 2 && !video.seeking;
  }

  update(want, playing) {
    if (!want) {
      for (const video of this.videos) if (!video.paused) video.pause();
      this.shown = null;
      return;
    }

    // the element holding the wanted clip, or the spare one loaded with it now
    let active = this.videos.find((video) => video.clipId === want.clip.id);
    if (!active) {
      active = this.videos.find((video) => video !== this.shown) || this.videos[0];
      this.load(active, want.clip, want.time);
    }
    active.loop = want.next === want.clip; // a single clip loops by itself, without a seek
    if (this.isReady(active)) this.shown = active;

    const drift = active.currentTime - want.time;
    if (playing) {
      if (Math.abs(drift) > 0.5 && !active.seeking) {
        active.currentTime = want.time + 0.05;
      } else {
        // small drift: catch up by playing up to 10% faster or slower
        active.playbackRate = Math.abs(drift) > 0.03 ? clamp(1 - drift, 0.9, 1.1) : 1;
      }
      if (active.paused) active.play().catch(() => {});
    } else {
      if (!active.paused) active.pause();
      if (Math.abs(drift) > 0.02 && !active.seeking) active.currentTime = want.time;
    }

    // whichever element isn't in use gets the next clip ready, paused on its first frame
    const spare = this.videos.find((video) => video !== active);
    if (spare !== this.shown) {
      if (!spare.paused) spare.pause();
      if (want.next && want.next !== want.clip && spare.clipId !== want.next.id && want.untilNext < 4) {
        this.load(spare, want.next, 0);
      }
    }
  }

  picture(ctx) {
    const video = this.shown;
    if (!video || video.readyState < 2) return null;
    return {
      width: video.videoWidth,
      height: video.videoHeight,
      paint: (sx, sy, sw, sh, dx, dy, dw, dh) => ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh),
    };
  }

  dispose() {
    for (const video of this.videos) {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    }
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
  frames: 0,

  init() {
    this.canvas = $('#preview-canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.overlay = $('#preview-overlay');
    // the video elements sit in a tiny on-screen box: Chrome may stop decoding videos it thinks are hidden
    this.holder = $('#video-holder');

    new ResizeObserver(() => this.resize()).observe($('#preview-area'));
    Bus.on('project', () => this.rebuild());
    Bus.on('media', () => this.drawOverlayLabels());
    this.rebuild();
    requestAnimationFrame((now) => this.loop(now));
  },

  rebuild() {
    const project = Project.data;
    this.layout = Layout.compute(project);
    const count = project.cells.length;
    while (this.players.length < count) this.players.push(new CellPlayer(this.holder));
    while (this.players.length > count) this.players.pop().dispose();
    for (const index of [...this.selected]) if (index >= count) this.selected.delete(index);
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
    this.canvas.width = Math.max(1, Math.round(project.width * this.scale));
    this.canvas.height = Math.max(1, Math.round(project.height * this.scale));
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
    this.draw();
    if (this.frames++ % 6 === 0) Bus.emit('tick');
  },

  draw() {
    const project = Project.data;
    const cells = project.cells;
    for (let i = 0; i < this.players.length; i++) {
      this.players[i].update(Schedule.at(cells[i], Clock.time), Clock.playing);
    }
    const ctx = this.ctx;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    Compositor.frame(ctx, project, this.layout, (i) => this.players[i].picture(ctx));
  },

  /* Stop playing and drawing (the export needs the decoders). */
  suspend() {
    Clock.pause();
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
    this.selected = new Set(Project.data.cells.map((_, index) => index));
    this.drawOverlayLabels();
    Bus.emit('selection');
  },
};
