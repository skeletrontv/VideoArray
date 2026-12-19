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
     change starts it afresh); `time`, `frameNo`: the last frame drawn; `seq` counts the frames drawn; `cells`:
     each cell's memory (see cellMemory); `out`: the moshed copy of the picture. */
  state() {
    return { key: '', time: null, frameNo: null, seq: -1, cells: [], out: null, outCtx: null };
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

  /* → the picture to use from here on: `source` itself, or a copy with the cells moshed */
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
      layout.rects.length,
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
    if (frameNo !== state.frameNo || wrapped) {
      state.seq++;
      state.frameNo = frameNo;
    }
    if (!state.out || state.out.width !== source.width || state.out.height !== source.height) {
      const made = this.canvas(source.width, source.height);
      state.out = made.canvas;
      state.outCtx = made.ctx;
    }
    const out = state.outCtx;
    out.imageSmoothingQuality = Compositor.smoothing();
    out.globalAlpha = 1;
    out.globalCompositeOperation = 'source-over';
    out.drawImage(source, 0, 0);
    const history = this.historyFrames(project);
    layout.rects.forEach((rect, index) => {
      const cell = project.cells[index];
      if (!rect || !this.cellOn(cell)) {
        state.cells[index] = null;
        return;
      }
      this.cell(state, index, source, sourceScale, rect, project, time, frameNo, history);
    });
    return state.out;
  },

  /* One cell's picture for this frame, drawn into `state.out`: the cell as drawn (or a past frame, during a
     freeze, stutter or rewind), then the smear or the bleed, then the trails. */
  cell(state, index, source, sourceScale, rect, project, time, frameNo, history) {
    // where the cell is in `source` (the preview draws at screen size, so `source` can be smaller than the output)
    const area = {
      x: Math.round(rect.x * sourceScale),
      y: Math.round(rect.y * sourceScale),
      w: Math.max(1, Math.round(rect.w * sourceScale)),
      h: Math.max(1, Math.round(rect.h * sourceScale)),
    };
    const seq = state.seq;
    const memory = this.cellMemory(state, index, area, history);
    this.nextFrame(memory, seq);
    this.remember(memory, source, area, seq);
    const event = this.follow(memory, project, index, time, seq);

    const ctx = memory.cur.ctx;
    ctx.imageSmoothingQuality = Compositor.smoothing();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    const past = event && this.pastPicture(memory, event, project, source, area, seq);
    if (past) ctx.drawImage(past, 0, 0, area.w, area.h);
    else ctx.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, area.w, area.h);
    if (event && event.type === 'smear') this.smear(ctx, source, area, event.random);
    if (event && event.type === 'bleed' && memory.prevValid)
      this.bleed(ctx, memory, area, event, project, index, time, frameNo);
    if (project.mosh.trails > 0 && memory.prevValid) this.trails(ctx, memory, project.mosh);

    state.outCtx.drawImage(memory.cur.canvas, area.x, area.y);
  },

  /* what a cell keeps between frames; made afresh when its size or the length of its history changes */
  cellMemory(state, index, area, history) {
    const kept = state.cells[index];
    if (kept && kept.w === area.w && kept.h === area.h && kept.history === history) return kept;
    const smallW = Math.min(area.w, this.MAX_WIDTH);
    const smallH = Math.max(1, Math.round((area.h * smallW) / area.w));
    return (state.cells[index] = {
      w: area.w,
      h: area.h,
      history,
      ring: Array.from({ length: history }, () => this.canvas(smallW, smallH)), // the last frames, small
      ringSeq: new Array(history).fill(-1), // the frame (state.seq) each of them holds
      prev: this.canvas(area.w, area.h), //    the picture this cell showed last frame
      cur: this.canvas(area.w, area.h), //     the picture being made now
      curSeq: -1,
      prevValid: false, //                     `prev` is the frame just before this one
      event: null, //                          the event playing: { slot, startSeq, held }
      hold: null, //                           freeze: the frame it holds, at full size
    });
  },

  /* a new frame: the last picture becomes `prev` (drawing the same frame again starts from the same `prev`) */
  nextFrame(memory, seq) {
    if (memory.curSeq === seq) return;
    if (memory.curSeq === seq - 1) [memory.prev, memory.cur] = [memory.cur, memory.prev];
    else memory.prev.ctx.clearRect(0, 0, memory.w, memory.h);
    memory.prevValid = memory.curSeq === seq - 1;
    memory.curSeq = seq;
  },

  /* keep a small copy of this frame, for freeze, stutter and rewind */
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
      if (forward) ctx.drawImage(source, sx, sy + y, w, 1, 0, y, w, h - y);
      else ctx.drawImage(source, sx, sy + y, w, 1, 0, 0, w, y + 1);
    } else {
      const x = Math.floor(w * at);
      if (forward) ctx.drawImage(source, sx + x, sy, 1, h, x, 0, w - x, h);
      else ctx.drawImage(source, sx + x, sy, 1, h, 0, 0, x + 1, h);
    }
  },

  /* block bleed: blocks of the last frame drift over this one, like a broken P-frame. More blocks join as the
     event runs, and as each frame starts from the last, they build on each other. */
  bleed(ctx, memory, area, event, project, index, time, frameNo) {
    const { w, h } = area;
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
        ctx.drawImage(memory.prev.canvas, fromX, fromY, bw, bh, x, y, bw, bh);
      }
    }
  },

  /* trails: some of the last picture stays on (feedback) */
  trails(ctx, memory, mosh) {
    ctx.globalAlpha = clamp(mosh.trails, 0, 0.97);
    ctx.globalCompositeOperation = (TRAIL_BLENDS[mosh.trailBlend] || TRAIL_BLENDS.normal)[1];
    ctx.drawImage(memory.prev.canvas, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  },
};
