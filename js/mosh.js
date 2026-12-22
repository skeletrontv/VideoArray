/* mosh.js: datamosh-style effects on the finished cell pictures.
 *
 * Defines: MOSH_EVENTS, TRAIL_BLENDS, Mosh
 *
 * Runs in Compositor.finish, before anything is drawn over the cells, and works on what was drawn, not on the
 * clips, so it needs no decoder seeks and the preview and the render behave the same:
 *  - trails: each frame keeps some of the last (feedback);
 *  - events, now and then per cell (seeded per time slot or per beat):
 *      freeze (hold a frame), stutter (repeat the last few frames), rewind (play the last moments backwards),
 *      smear (one row or column stretched across the rest), bleed (blocks of the last frame drift over the
 *      new one, like a broken P-frame).
 * Freeze, stutter and rewind read a short history of each cell (at most HISTORY_SECONDS, at most
 * MAX_WIDTH pixels wide). The history is built as frames are drawn, so the export renders from its first
 * frame on (in loop mode it first draws the end once, so frame 0 has the same past as the frame after the end).
 */

const MOSH_EVENTS = {
  freeze: 'Freeze',
  stutter: 'Stutter',
  rewind: 'Rewind',
  smear: 'Smear',
  bleed: 'Block bleed',
};

const TRAIL_BLENDS = {
  normal: ['Normal', 'source-over'],
  lighten: ['Lighten', 'lighten'],
  screen: ['Screen', 'screen'],
  difference: ['Difference', 'difference'],
};

const Mosh = {
  MAX_WIDTH: 512,
  HISTORY_SECONDS: 1,

  /* One per renderer (the preview has one, each export makes one). `key`: the settings it was built for (a
     change starts it afresh); `time`, `frameNo`: the last frame drawn; `seq` counts the frames drawn; `cur`, `prev`:
     the moshed picture being made and the last one, whole (see apply); `curSeq`: the frame `cur` holds;
     `cells`: each cell's memory (see cellMemory). */
  state() {
    return { key: '', time: null, frameNo: null, seq: -1, curSeq: -1, cur: null, prev: null, cells: [] };
  },

  on(project) {
    const mosh = project.mosh;
    return !!(mosh && mosh.on && (mosh.trails > 0 || (mosh.chance > 0 && mosh.events.length)));
  },

  cellOn(cell) {
    return cell.mosh !== 'off';
  },

  /* how many past frames freeze, stutter and rewind can reach */
  historyFrames(project) {
    const mosh = project.mosh;
    let frames = 1;
    if (mosh.events.includes('stutter')) frames = Math.max(frames, mosh.stutterFrames + 1);
    if (mosh.events.includes('rewind'))
      frames = Math.max(frames, Math.ceil(mosh.length * mosh.rewindSpeed * project.fps) + 1);
    return Math.min(frames, Math.max(2, Math.round(this.HISTORY_SECONDS * project.fps)));
  },

  /* Frames the export draws (and throws away) before the first frame it writes, so the history and the trails
     there are what they'd be in the whole render: in loop mode frame 0 carries on from the end (frames before 0
     are the last ones); a render of part (`first` > 0) starts with the frames before it. */
  preroll(project, first = 0) {
    if (!this.on(project)) return 0;
    const trails = project.mosh.trails > 0 ? Math.ceil(project.fps * 1.5) : 0;
    const need = Math.max(this.historyFrames(project), trails);
    if (project.loop && project.loop.on)
      return Math.min(Math.round(project.exportDuration * project.fps) - 1, need);
    return Math.min(first, need);
  },

  random(project, index, slot, salt) {
    const seed =
      (project.mosh.seed ^ Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(slot + 7, 0x85ebca77) ^ salt) >>> 0;
    return seededRandom(seed);
  },

  /* the time slot `time` falls in: fixed seconds, or every N beats of the track → { index, start, end } */
  slot(project, time) {
    const mosh = project.mosh;
    if (mosh.trigger === 'beats' && typeof Sound !== 'undefined' && Sound.tempoOn(project)) {
      const beats = Sound.beats(project);
      const every = Math.max(1, Math.round(mosh.everyBeats));
      if (beats.length > every) {
        let low = 0;
        let high = beats.length;
        while (low < high) {
          const mid = (low + high) >> 1;
          if (beats[mid] <= time) low = mid + 1;
          else high = mid;
        }
        const beat = low - 1;
        if (beat < 0) return null;
        const index = Math.floor(beat / every);
        const start = beats[index * every];
        const next = beats[(index + 1) * every];
        return { index, start, end: next === undefined ? start + every * 0.5 : next };
      }
    }
    const every = Math.max(0.1, mosh.every);
    const index = Math.floor(time / every + 1e-9);
    return { index, start: index * every, end: (index + 1) * every };
  },

  /* the event a cell is in at `time` → { slot, type, start, end, random } or null */
  eventAt(project, index, time) {
    const mosh = project.mosh;
    if (!(mosh.chance > 0) || !mosh.events.length) return null;
    const slot = this.slot(project, time);
    if (!slot) return null;
    const random = this.random(project, mosh.together ? 0 : index, slot.index, 0x51ed);
    if (random() >= mosh.chance) return null;
    const type = mosh.events[Math.floor(random() * mosh.events.length)];
    const length = Math.min(slot.end - slot.start, mosh.length * (0.6 + 0.8 * random()));
    const end = slot.start + length;
    if (time >= end) return null;
    // in loop mode nothing may run across the loop point
    if (project.loop && project.loop.on && end > project.exportDuration) return null;
    return { slot: slot.index, type, start: slot.start, end, random };
  },

  canvas(width, height) {
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    return { canvas, ctx };
  },

  /* → the picture to use from here on, `source` itself (Mosh is off), or a copy with the cells moshed.
     The whole picture is painted once into `cur` (with the colour filters cells() left: Compositor.paintCells), each
     cell's events are drawn into its part of it, and the trails of every cell are one draw of the last picture
     (`prev`), clipped to the cells: a few draws a frame, not a few per cell. */
  apply(state, source, sourceScale, project, layout, time) {
    if (!state || !this.on(project)) {
      if (state) state.time = null;
      return source;
    }
    const fps = project.fps;
    const frameNo = Math.floor(time * fps + 1e-6);
    const key = [
      source.width,
      source.height,
      sourceScale,
      layout.rects.map((rect) => (rect ? `${rect.x},${rect.y},${rect.w},${rect.h}` : '')).join(';'),
      project.sceneItem === undefined ? -1 : project.sceneItem,
      fps,
      JSON.stringify(project.mosh),
    ].join('|');
    const duration = project.exportDuration;
    const wrapped =
      project.loop && project.loop.on && state.time !== null && time < 0.5 && state.time > duration - 0.5;
    if (
      state.key !== key ||
      state.time === null ||
      (!wrapped && (time < state.time - 1e-6 || time - state.time > 0.5))
    ) {
      Object.assign(state, this.state(), { key });
    }
    state.time = time;
    state.usedAt = performance.now();
    if (frameNo !== state.frameNo || wrapped) {
      state.seq++;
      state.frameNo = frameNo;
    }
    const seq = state.seq;
    if (!state.cur) {
      state.cur = this.canvas(source.width, source.height);
      state.prev = this.canvas(source.width, source.height);
    }
    // a new frame: the last picture becomes `prev` (drawing the same frame again starts from the same `prev`)
    if (state.curSeq !== seq) {
      if (state.curSeq === seq - 1) [state.prev, state.cur] = [state.cur, state.prev];
      else state.prev.ctx.clearRect(0, 0, source.width, source.height);
      state.curSeq = seq;
    }
    const ctx = state.cur.ctx;
    ctx.imageSmoothingQuality = Compositor.smoothing();
    // the events read the filtered picture while they draw into `cur`, so they need it apart; trails don't
    if (project.mosh.chance > 0 && project.mosh.events.length) source = Compositor.filteredCopy(source);
    Compositor.paintCells(ctx, source);
    const history = this.historyFrames(project);
    const trailing = []; // the cells whose trails draw this frame
    layout.rects.forEach((rect, index) => {
      if (!rect || !this.cellOn(project.cells[index])) {
        state.cells[index] = null;
        return;
      }
      const area = this.cell(state, index, source, sourceScale, rect, project, time, frameNo, history);
      if (area) trailing.push(area);
    });
    if (project.mosh.trails > 0 && trailing.length) this.trails(state, trailing, project.mosh);
    return state.cur.canvas;
  },

  /* Let go of a renderer's pictures once Mosh has been off for `ms` (they are made again when it's back on). */
  release(state, ms) {
    if (!state.cur || state.time !== null || performance.now() - state.usedAt < ms) return;
    for (const kept of [state.cur, state.prev, ...state.cells.flatMap((c) => (c ? [...c.ring, c.hold] : []))])
      if (kept) kept.canvas.width = kept.canvas.height = 1; // free now, not when the garbage is collected
    Object.assign(state, this.state());
  },

  /* One cell's events for this frame, drawn into its part of `state.cur` (which holds the cell as drawn): a past
     frame (during a freeze, stutter or rewind), then the smear or the bleed. → the cell's area in the picture
     when the last frame is there for its trails, else null. */
  cell(state, index, source, sourceScale, rect, project, time, frameNo, history) {
    // where the cell is in `source` (the preview draws at screen size, so `source` can be smaller than the output)
    const area = {
      x: Math.round(rect.x * sourceScale),
      y: Math.round(rect.y * sourceScale),
      w: Math.max(1, Math.round(rect.w * sourceScale)),
      h: Math.max(1, Math.round(rect.h * sourceScale)),
    };
    const seq = state.seq;
    const memory = this.cellMemory(state, index, area, history, this.ringNeeded(project));
    if (memory.seq !== seq) {
      memory.prevValid = memory.seq === seq - 1; // the cell was moshed the frame before too
      memory.seq = seq;
    }
    if (memory.ring.length) this.remember(memory, source, area, seq);
    const event = this.follow(memory, project, index, time, seq);
    if (event) {
      const ctx = state.cur.ctx;
      const past = this.pastPicture(memory, event, project, source, area, seq);
      if (past) ctx.drawImage(past, area.x, area.y, area.w, area.h);
      if (event.type === 'smear') this.smear(ctx, source, area, event.random);
      if (event.type === 'bleed' && memory.prevValid)
        this.bleed(ctx, state.prev.canvas, area, event, project, index, time, frameNo);
    }
    return memory.prevValid ? area : null;
  },

  /* what a cell keeps between frames; made afresh when its size or the length of its history changes. The ring
     of small past frames is only kept when stutter or rewind can read it. */
  cellMemory(state, index, area, history, ring) {
    const kept = state.cells[index];
    if (kept && kept.w === area.w && kept.h === area.h && kept.history === history) return kept;
    const smallW = Math.min(area.w, this.MAX_WIDTH);
    const smallH = Math.max(1, Math.round((area.h * smallW) / area.w));
    const length = ring ? history : 0;
    return (state.cells[index] = {
      w: area.w,
      h: area.h,
      history,
      ring: Array.from({ length }, () => this.canvas(smallW, smallH)), // the last frames, small
      ringSeq: new Array(length).fill(-1), // the frame (state.seq) each of them holds
      seq: -1, //                            the frame it was last drawn in
      prevValid: false, //                   `state.prev` holds this cell's frame just before this one
      event: null, //                        the event playing: { slot, startSeq, held }
      hold: null, //                         freeze: the frame it holds, at full size
    });
  },

  /* stutter and rewind play kept past frames (a freeze keeps its own) */
  ringNeeded(project) {
    const mosh = project.mosh;
    return mosh.chance > 0 && (mosh.events.includes('stutter') || mosh.events.includes('rewind'));
  },

  /* keep a small copy of this frame, for stutter and rewind */
  remember(memory, source, area, seq) {
    const slot = seq % memory.history;
    const copy = memory.ring[slot];
    copy.ctx.imageSmoothingQuality = Compositor.smoothing();
    copy.ctx.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, copy.canvas.width, copy.canvas.height);
    memory.ringSeq[slot] = seq;
  },

  /* the event playing in the cell now (see eventAt), or null. One that started before this renderer was
     watching counts from the frame it started on. */
  follow(memory, project, index, time, seq) {
    const event = this.eventAt(project, index, time);
    if (!event) memory.event = null;
    else if (!memory.event || memory.event.slot !== event.slot) {
      memory.event = {
        held: false,
        slot: event.slot,
        startSeq: seq - Math.max(0, Math.round((time - event.start) * project.fps)),
      };
    }
    return event;
  },

  /* freeze, stutter and rewind show a frame from the past → that picture, or null to show this frame */
  pastPicture(memory, event, project, source, area, seq) {
    const startSeq = memory.event.startSeq;
    const since = seq - startSeq; // frames since the event started
    if (event.type === 'freeze') {
      if (!memory.event.held) {
        if (!memory.hold) memory.hold = this.canvas(area.w, area.h);
        memory.hold.ctx.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, area.w, area.h);
        memory.event.held = true;
      }
      return memory.hold.canvas;
    }
    if (event.type === 'stutter') {
      const frames = Math.max(2, Math.round(project.mosh.stutterFrames));
      return this.pastFrame(memory, seq, startSeq - frames + 1 + (since % frames));
    }
    if (event.type === 'rewind')
      return this.pastFrame(memory, seq, startSeq - Math.floor(since * project.mosh.rewindSpeed));
    return null;
  },

  /* the kept copy of frame `wanted`, or of the oldest frame after it that is still kept; null if none is */
  pastFrame(memory, seq, wanted) {
    const history = memory.history;
    for (let s = Math.min(seq, Math.max(wanted, seq - history + 1)); s < seq; s++) {
      if (memory.ringSeq[s % history] === s) return memory.ring[s % history].canvas;
    }
    return null;
  },

  /* smear: one row or column, picked when the event starts, stretched over the rest of the cell */
  smear(ctx, source, area, random) {
    const { x: sx, y: sy, w, h } = area;
    const vertical = random() < 0.5;
    const at = 0.2 + 0.6 * random();
    const forward = random() < 0.5;
    if (vertical) {
      const y = Math.floor(h * at);
      if (forward) ctx.drawImage(source, sx, sy + y, w, 1, sx, sy + y, w, h - y);
      else ctx.drawImage(source, sx, sy + y, w, 1, sx, sy, w, y + 1);
    } else {
      const x = Math.floor(w * at);
      if (forward) ctx.drawImage(source, sx + x, sy, 1, h, sx + x, sy, w - x, h);
      else ctx.drawImage(source, sx + x, sy, 1, h, sx, sy, x + 1, h);
    }
  },

  /* block bleed: blocks of the last frame drift over this one, like a broken P-frame. More blocks join as the
     event runs, and as each frame starts from the last, they build on each other. */
  bleed(ctx, prev, area, event, project, index, time, frameNo) {
    const { x: ax, y: ay, w, h } = area;
    const random = event.random; // the same for the whole event: the direction and the speed of the drift
    const angle = random() * Math.PI * 2;
    const drift = (0.004 + 0.012 * random()) * w;
    const size = Math.max(8, Math.round(project.mosh.blockSize * w));
    const progress = clamp((time - event.start) / Math.max(0.05, event.end - event.start), 0, 1);
    const share = 0.35 + 0.6 * progress; // of the blocks that move this frame
    const frame = this.random(project, index, frameNo, 0xb1ee); // new each frame: which blocks, and jitter
    for (let y = 0; y < h; y += size) {
      for (let x = 0; x < w; x += size) {
        if (frame() > share) continue;
        const jitter = (frame() - 0.5) * drift;
        const dx = Math.cos(angle) * drift + jitter;
        const dy = Math.sin(angle) * drift + jitter;
        const bw = Math.min(size, w - x);
        const bh = Math.min(size, h - y);
        const fromX = clamp(x - dx, 0, w - bw);
        const fromY = clamp(y - dy, 0, h - bh);
        ctx.drawImage(prev, ax + fromX, ay + fromY, bw, bh, ax + x, ay + y, bw, bh);
      }
    }
  },

  /* trails: some of the last picture stays on (feedback), over every cell in `areas` at once */
  trails(state, areas, mosh) {
    const ctx = state.cur.ctx;
    ctx.save();
    ctx.beginPath();
    for (const { x, y, w, h } of areas) ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.globalAlpha = clamp(mosh.trails, 0, 0.97);
    ctx.globalCompositeOperation = (TRAIL_BLENDS[mosh.trailBlend] || TRAIL_BLENDS.normal)[1];
    ctx.drawImage(state.prev.canvas, 0, 0);
    ctx.restore();
  },
};
