/* mappanels.js: the maps' readouts as panels over the map (Readouts: Panels, and every sequence), each at a place of its own
 * or moving with the cursor and the beat.
 *
 * Defines: MapPanels
 *
 * `arrange` says where the panels are for one stop of the cursor (state.stops, mapmotion.js): the ones at a side or a corner
 * first, one under another where they share it, then the moving ones where there's room left. Between two stops they slide
 * from one arrangement to the next. `draw` draws them over the map; the map's own lettering keeps clear of them
 * (plan.panels). The music (React): on a beat some turn over (ink for paper), all swell a little, and one that is
 * moving has its characters scrambled until it arrives. Hashed from the beat's number, so a render agrees.
 */
'use strict';

const MapPanels = {
  SLOTS: {
    tl: [0, 0],
    top: [0.5, 0],
    tr: [1, 0],
    left: [0, 0.5],
    right: [1, 0.5],
    bl: [0, 1],
    bottom: [0.5, 1],
    br: [1, 1],
  },

  on(gen) {
    return gen.layout === 'panels' && gen.lettering === 'full';
  },

  /* Where they are now: [{ key, x, y, w, h, moving (0–1: how far it still has to go), cursor }] */
  place(gen, state, view, plan, rect, title) {
    const { t, size } = plan;
    if (size === 'little' || size === 'off') return [];
    let keys = Object.keys(MAP_PANELS).filter((key) => gen[key] !== 'off');
    if (size === 'some') keys = keys.filter((key) => key !== 'placeSection').slice(0, 3);
    if (view.map === 'flight' && gen.pointer === 'off') keys = keys.filter((key) => key !== 'placeReading');
    const sizes = Object.fromEntries(keys.map((key) => [key, this.size(key, view, size, t, rect, title)]));
    const from = Math.floor(state.stops);
    const k = state.stops - from;
    const last = this.arrange(gen, state, view, plan.map, rect, t, keys, sizes, from);
    // (k is 0 once the cursor is there, until it goes on)
    const next = k > 0 ? this.arrange(gen, state, view, plan.map, rect, t, keys, sizes, from + 1) : last;
    return keys.map((key) => {
      const a = last[key];
      const b = next[key];
      const moving = Math.hypot(b.x - a.x, b.y - a.y) > 1 ? 1 - k : 0;
      const at = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
      return { key, ...sizes[key], ...at, moving, cursor: gen[key] === 'cursor' };
    });
  },

  arrange(gen, state, view, map, rect, t, keys, sizes, stop) {
    const pad = t * 0.8;
    const gap = t * 0.5;
    const room = { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 };
    const out = {};
    const placed = [];
    const hits = (a) =>
      placed.find(
        (b) =>
          a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
      );
    const [cx, cy] = MapMotion.stop(view, map, gen, state, stop);
    // at a slot, moved along its side past the ones there (null: no room left)
    const at = (slot, { w, h }) => {
      const [sx, sy] = this.SLOTS[slot];
      const box = { x: room.x + (room.w - w) * sx, y: room.y + (room.h - h) * sy, w, h };
      for (let tries = 0; tries < 8; tries++) {
        const other = hits(box);
        if (!other) return box;
        box.y = sy === 1 ? other.y - h - gap * 1.01 : other.y + other.h + gap * 1.01;
        if (box.y < room.y - 1 || box.y + h > room.y + room.h + 1) return null;
      }
      return null;
    };
    const put = (key, box) => {
      out[key] = box;
      placed.push(box);
    };
    const slots = Object.keys(this.SLOTS);
    const any = (order, size) => {
      for (const slot of order) {
        const box = at(slot, size);
        if (box) return box;
      }
      const [sx, sy] = this.SLOTS[order[0]]; // no room anywhere: over the others
      return { x: room.x + (room.w - size.w) * sx, y: room.y + (room.h - size.h) * sy, ...size };
    };
    for (const key of keys) if (this.SLOTS[gen[key]]) put(key, any([gen[key], ...slots], sizes[key]));
    for (const key of keys.filter((one) => gen[one] === 'cursor')) {
      const { w, h } = sizes[key];
      const x = map.x + cx * map.w;
      const y = map.y + cy * map.h;
      const box = { w, h, x: x + t * 2.6, y: y + t * 1.6 };
      if (box.x + w > room.x + room.w) box.x = x - t * 2.6 - w;
      if (box.y + h > room.y + room.h) box.y = y - t * 1.6 - h;
      for (let tries = 0, other; tries < 4 && (other = hits(box)); tries++)
        box.y = cy > 0.5 ? other.y - h - gap * 1.01 : other.y + other.h + gap * 1.01;
      box.x = clamp(box.x, room.x, Math.max(room.x, room.x + room.w - w));
      box.y = clamp(box.y, room.y, Math.max(room.y, room.y + room.h - h));
      put(key, box);
    }
    keys.forEach((key, i) => {
      if (gen[key] === 'roam') {
        const first = mod(state.uOwn + i * 5 + stop * 3, 8); // never the same slot twice running
        put(key, any([...slots.slice(first), ...slots.slice(0, first)], sizes[key]));
      } else if (gen[key] === 'clear') {
        const far = (slot) => Math.hypot(this.SLOTS[slot][0] - cx, this.SLOTS[slot][1] - cy);
        put(
          key,
          any(
            [...slots].sort((a, b) => far(b) - far(a)),
            sizes[key]
          )
        );
      }
    });
    return out;
  },

  /* how big a panel is */
  size(key, view, size, t, rect, title) {
    const full = size === 'full';
    const chars = (n, k = 1) => n * 0.4 * t * k;
    const most = rect.w * 0.46;
    if (key === 'placeTitle') {
      const k = Math.min(full ? 2.4 : 1.3, (most - t) / chars(title.length));
      return {
        w: Math.max(chars(title.length, k), full ? chars(16) : 0) + t,
        h: t * (k + (full ? 1.7 : 0.35)),
        k,
      };
    }
    const [w, h] = {
      placeReading: full ? [chars(17) + t, t * 4.9] : [chars(6, 1.6) + t * 0.6, t * 1.9],
      placeSection: [t * 15, t * 5.6],
      placeSummits: full ? [chars(20) + t, t * 6.3] : [chars(12) + t * 0.6, t * 2.4],
      placeSound: full ? [t * 9.5, t * 5.5] : [t * 5, t * 2.2],
      placeScale: full ? [t * 11, t * 2.9] : [chars(10) + t * 0.6, t * 1.4],
    }[key];
    return { w: Math.min(w, most), h };
  },

  /* ── drawing ── */

  draw(pen, view, plan, sheet, gen, state) {
    const { t, map, size } = plan;
    const { ink, paper } = pen;
    const pulse = state.uPulse * gen.react;
    plan.panels.forEach((box, i) => {
      if (box.cursor && gen.pointer !== 'off') {
        // a line from the cursor to the panel's nearest edge
        const x = map.x + sheet.cursor[0] * map.w;
        const y = map.y + sheet.cursor[1] * map.h;
        pen.line(x, y, clamp(x, box.x, box.x + box.w), clamp(y, box.y, box.y + box.h), 0.09);
      }
      const roll = seededRandom(state.count * 131 + i * 17 + state.uOwn)();
      const over = state.uPulse > 0.3 && roll < gen.react * 0.5;
      if (over) Object.assign(pen, { ink: paper, paper: ink });
      pen.mess = Math.max(box.moving * gen.react, state.fresh) * 0.9;
      const swell = pulse * t * 0.28;
      pen.back(box.x - swell, box.y - swell, box.w + swell * 2, box.h + swell * 2);
      pen.box(box.x - swell, box.y - swell, box.w + swell * 2, box.h + swell * 2, 0.07);
      pen.ctx.save();
      pen.ctx.beginPath();
      pen.ctx.rect(box.x, box.y, box.w, box.h);
      pen.ctx.clip();
      this[box.key](pen, view, plan, sheet, box, size === 'full', state);
      pen.ctx.restore();
      Object.assign(pen, { ink, paper, mess: 0 });
    });
  },

  /* a panel's name along its top → where what's in it starts */
  head(pen, box, name, more = '') {
    const { t } = pen;
    pen.fill(box.x, box.y, box.w, t * 1.15);
    pen.text(name, box.x + t * 0.4, box.y + t * 0.1, 1, pen.paper);
    if (more) pen.text(more, box.x + box.w - t * 0.4 - pen.width(more), box.y + t * 0.1, 1, pen.paper);
    return box.y + t * 1.4;
  },

  placeTitle(pen, view, plan, sheet, box, full) {
    const { t } = pen;
    pen.text(sheet.title, box.x + t * 0.5, box.y + t * 0.1, box.k);
    if (!full) return;
    const y = box.y + t * (box.k + 0.35);
    pen.tag(sheet.tag, box.x + t * 0.5, y, t * 0.25);
    if (sheet.blink) pen.fill(box.x + box.w - t * 0.95, y + t * 0.1, t * 0.45, t * 0.85);
  },

  /* the height at the cursor */
  placeReading(pen, view, plan, sheet, box, full) {
    const { t } = pen;
    const { land } = view;
    const { map } = plan;
    const [cx, cy] = sheet.cursor;
    const spot = GenMaps.under(view, map, map.x + cx * map.w, map.y + cy * map.h);
    const reading = GenMaps.reading(land, spot.x, spot.y);
    const dry = /\d/.test(reading);
    if (!full) return pen.text(`${reading}${dry ? 'M' : ''}`, box.x + t * 0.3, box.y + t * 0.1, 1.6);
    const km = (value) => (mod(value, 1) * GenMaps.km(land)).toFixed(2).padStart(5, '0');
    const y = this.head(pen, box, `E${km(spot.x)} N${km(spot.y)}`);
    pen.text(reading, box.x + t * 0.5, y - t * 0.1, 3.5);
    if (dry) pen.text('M', box.x + t * 0.8 + pen.width(reading, 3.5), y + t * 1.55, 1.5);
  },

  /* the land across the middle of the view */
  placeSection(pen, view, plan, sheet, box) {
    const { t } = pen;
    const { map } = plan;
    const y = this.head(pen, box, "SECTION A-A'");
    const bars = 56;
    const tall = box.y + box.h - y - t * 0.3;
    const wide = box.w - t;
    pen.bars(
      Array.from({ length: bars }, (_, i) => {
        const at = GenMaps.across(view, map, (i + 0.5) / bars);
        const high = Math.max(1, GenMaps.above(view.land, GenMaps.height(view.land, at.x, at.y)) * tall);
        return [box.x + t * 0.5 + (i / bars) * wide, y + tall - high, (wide / bars) * 0.55, high];
      })
    );
  },

  placeSummits(pen, view, plan, sheet, box, full) {
    const { t } = pen;
    const seen = view.land.peaks.filter((peak) => GenMaps.place(view, plan.map, peak).inside);
    let y = full
      ? this.head(pen, box, view.land.real ? 'PLACES' : 'SUMMITS', String(seen.length))
      : box.y + t * 0.15;
    for (const peak of seen.slice(0, full ? 4 : 2)) {
      pen.text(peak.name, box.x + t * 0.4, y);
      if (peak.metres !== undefined) pen.textRight(String(peak.metres), box.x + box.w - t * 0.4, y);
      y += t * 1.12;
    }
  },

  /* the music: three bands, and the beat of the bar */
  placeSound(pen, view, plan, sheet, box, full, state) {
    const { t } = pen;
    let y = full ? this.head(pen, box, 'SIGNAL') : box.y + t * 0.2;
    const row = full ? t * 0.95 : t * 0.45;
    const left = full ? t * 1.3 : t * 0.3;
    const room = box.w - left - t * 0.4;
    for (const [name, value] of [
      ['L', state.uBass],
      ['M', state.uMid],
      ['H', state.uHigh],
    ]) {
      if (full) pen.text(name, box.x + t * 0.4, y);
      const cells = 16;
      const lit = Math.round(clamp(value, 0, 1) * cells);
      for (let i = 0; i < cells; i++) {
        const x = box.x + left + (i / cells) * room;
        const w = (room / cells) * 0.6;
        if (i < lit) pen.fill(x, y + row * 0.15, w, row * 0.7);
        else pen.fill(x, y + row * 0.45, w, Math.max(1, row * 0.08));
      }
      y += row;
    }
    for (let i = 0; i < 4; i++) {
      const w = (box.w - t * 0.8) / 4;
      const x = box.x + t * 0.4 + i * w;
      const h = full ? t * 0.7 : t * 0.35;
      if (i === state.beat) pen.fill(x, y + t * 0.1, w * 0.85, h);
      else pen.box(x, y + t * 0.1, w * 0.85, h, 0.05);
    }
  },

  /* how wide the view is, or which way it looks */
  placeScale(pen, view, plan, sheet, box, full) {
    const { t } = pen;
    const side = Math.min(plan.map.w, plan.map.h);
    const km = view.span * GenMaps.km(view.land);
    const flat = view.map !== 'slices' && view.map !== 'flight';
    const text = flat
      ? `${((plan.map.w / side) * km).toFixed(1)} x ${((plan.map.h / side) * km).toFixed(1)} KM`
      : `VIEW ${GenMaps.degrees(view)} DEG`;
    pen.text(
      text,
      box.x + t * 0.4,
      box.y + t * 0.2,
      full ? 1 : Math.min(1, (box.w - t * 0.6) / pen.width(text))
    );
    if (full && flat)
      GenMaps.scale(pen, view, plan.map, box.x + box.w - t * 0.4, box.y + t * 1.55, t, box.w - t * 4);
    else if (full) pen.text(`${view.levels} LEVELS`, box.x + t * 0.4, box.y + t * 1.5);
  },
};
