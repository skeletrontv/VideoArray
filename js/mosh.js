/*
 * Mosh: datamosh-style effects on the finished cell pictures.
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
 *
 * Defines: MOSH_EVENTS, TRAIL_BLENDS, Mosh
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

  /* one per renderer (the preview has one, each export makes one) */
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

  /* frames the export draws (and throws away) before frame 0 in loop mode, so the history and the trails at
     the start carry on from the end */
  preroll(project) {
    if (!this.on(project) || !project.loop || !project.loop.on) return 0;
    const trails = project.mosh.trails > 0 ? Math.ceil(project.fps * 1.5) : 0;
    return Math.min(
      Math.round(project.exportDuration * project.fps) - 1,
      Math.max(this.historyFrames(project), trails)
    );
  },

  random(project, index, slot, salt) {
    const seed =
      (project.mosh.seed ^ Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(slot + 7, 0x85ebca77) ^ salt) >>> 0;
    return seededRandom(seed);
  },

  /* the time slot `time` falls in: fixed seconds, or every N beats of the track → { index, start, end } */
  slot(project, time) {
    const mosh = project.mosh;
    if (mosh.trigger === 'beats' && typeof Sound !== 'undefined' && Sound.active(project)) {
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

  cell(state, index, source, sourceScale, rect, project, time, frameNo, history) {
    const mosh = project.mosh;
    const sx = Math.round(rect.x * sourceScale);
    const sy = Math.round(rect.y * sourceScale);
    const w = Math.max(1, Math.round(rect.w * sourceScale));
    const h = Math.max(1, Math.round(rect.h * sourceScale));
    let cs = state.cells[index];
    if (!cs || cs.w !== w || cs.h !== h || cs.history !== history) {
      const hw = Math.min(w, this.MAX_WIDTH);
      const hh = Math.max(1, Math.round((h * hw) / w));
      cs = state.cells[index] = {
        w,
        h,
        history,
        ring: Array.from({ length: history }, () => this.canvas(hw, hh)),
        ringSeq: new Array(history).fill(-1),
        prev: this.canvas(w, h),
        cur: this.canvas(w, h),
        curSeq: -1,
        event: null,
        hold: null, // freeze: the frame it holds, at full size
      };
    }
    const seq = state.seq;
    // a new frame: the last output becomes `prev` (the same frame again is drawn afresh from the same `prev`)
    if (cs.curSeq !== seq) {
      if (cs.curSeq === seq - 1) [cs.prev, cs.cur] = [cs.cur, cs.prev];
      else cs.prev.ctx.clearRect(0, 0, w, h);
      cs.prevValid = cs.curSeq === seq - 1;
      cs.curSeq = seq;
    }
    // remember this frame
    const slotIndex = seq % history;
    const slot = cs.ring[slotIndex];
    slot.ctx.drawImage(source, sx, sy, w, h, 0, 0, slot.canvas.width, slot.canvas.height);
    cs.ringSeq[slotIndex] = seq;

    const event = this.eventAt(project, index, time);
    if (event && (!cs.event || cs.event.slot !== event.slot)) {
      // started now, or before this renderer was watching (then from the frame it started on)
      cs.event = {
        held: false,
        slot: event.slot,
        startSeq: seq - Math.max(0, Math.round((time - event.start) * project.fps)),
      };
    }
    if (!event) cs.event = null;
    const startSeq = cs.event ? cs.event.startSeq : seq;
    const past = (wanted) => {
      let s = Math.min(seq, Math.max(wanted, seq - history + 1));
      for (; s < seq; s++) if (cs.ringSeq[s % history] === s) return cs.ring[s % history].canvas;
      return null;
    };

    const ctx = cs.cur.ctx;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    let picture = null;
    if (event) {
      const since = seq - startSeq;
      if (event.type === 'freeze') {
        if (!cs.event.held) {
          if (!cs.hold) cs.hold = this.canvas(w, h);
          cs.hold.ctx.drawImage(source, sx, sy, w, h, 0, 0, w, h);
          cs.event.held = true;
        }
        picture = cs.hold.canvas;
      } else if (event.type === 'stutter') {
        const k = Math.max(2, Math.round(mosh.stutterFrames));
        picture = past(startSeq - k + 1 + (since % k));
      } else if (event.type === 'rewind') picture = past(startSeq - Math.floor(since * mosh.rewindSpeed));
    }
    if (picture) ctx.drawImage(picture, 0, 0, w, h);
    else ctx.drawImage(source, sx, sy, w, h, 0, 0, w, h);

    if (event && event.type === 'smear') {
      // one row or column, picked when the event starts, stretched over the rest of the cell
      const random = event.random;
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
    }

    if (event && event.type === 'bleed' && cs.prevValid) {
      // blocks of the last frame drift over this one; they build on each other as the event runs
      const random = event.random;
      const angle = random() * Math.PI * 2;
      const drift = (0.004 + 0.012 * random()) * w;
      const size = Math.max(8, Math.round(mosh.blockSize * w));
      const progress = clamp((time - event.start) / Math.max(0.05, event.end - event.start), 0, 1);
      const share = 0.35 + 0.6 * progress;
      const frame = this.random(project, index, frameNo, 0xb1ee);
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
          ctx.drawImage(cs.prev.canvas, fromX, fromY, bw, bh, x, y, bw, bh);
        }
      }
    }

    if (mosh.trails > 0 && cs.prevValid) {
      ctx.globalAlpha = clamp(mosh.trails, 0, 0.97);
      ctx.globalCompositeOperation = (TRAIL_BLENDS[mosh.trailBlend] || TRAIL_BLENDS.normal)[1];
      ctx.drawImage(cs.prev.canvas, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    state.outCtx.drawImage(cs.cur.canvas, sx, sy);
  },
};
