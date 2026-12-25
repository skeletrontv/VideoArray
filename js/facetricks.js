/* facetricks.js: what a camera does with the faces and hand signs tracking finds: zooming in on them, a face on each
 * screen, 2027 glasses, and hand signs that set something off.
 *
 * Defines: CAMERA_FOCUS, CAMERA_WEAR, SIGN_TRICKS, FaceFocus, FaceTricks
 *
 * All of it needs tracking on the camera (tracking.js), and stops with it. FaceFocus says which part of the camera's
 * picture a cell shows: `camera.focus` 'all' keeps every face in the frame, 'turns' goes from one to the next, 'each'
 * gives each cell playing the camera a face of its own (over again when there are more cells than faces; the whole picture
 * while there are none). Faces can be left out, and one can be put into a cell for as long as it's there. That is this
 * evening's business, not the project's: a face's number is only good until it leaves.
 *
 * It moves on with the feed's frames (frame), never by drawing, so however often a cell is drawn it shows the same.
 * FaceTricks draws over the picture (over): glasses by the eyes, and what a hand sign sets off (SIGN_TRICKS), which goes
 * by the time since the sign was first seen.
 */
'use strict';

const CAMERA_FOCUS = {
  off: 'Off',
  all: 'All faces',
  turns: 'One by one',
  each: 'One per screen',
};

const CAMERA_WEAR = {
  none: 'None',
  gold: '2027 gold',
  neon: '2027 neon',
  black: '2027 black',
  led: '2027 LED',
};

/* sign (gestures.js): what it does */
const SIGN_TRICKS = {
  HEART: 'hearts',
  'I LOVE YOU': 'hearts',
  'THUMBS UP': 'confetti',
  PRAYER: 'halo',
  'DEVIL HORNS': 'glitch',
  PEACE: 'glasses',
  FIST: 'punch',
  'MIDDLE FINGER': 'censor',
};

const FaceFocus = {
  OUT_AFTER: 900, //  ms without faces before it goes back to the whole picture
  PIN_AFTER: 8000, // ms a face put into a cell may be away before the cell lets it go
  LEAST: 0.12, //     the smallest part of the picture's height it goes in to
  IDLE: 3000, //      ms a cell that isn't drawn keeps its place
  WHOLE: { x: 0, y: 0, w: 1, h: 1 },

  cameras: new Map(), // camera id → { cells: Map(cell index → { at, view, face }), order, out: Set, turn, turnedAt, hits }
  pins: new Map(), //    cell index → { camera, face, seenAt }

  of(id) {
    let kept = this.cameras.get(id);
    if (!kept) {
      kept = { cells: new Map(), order: [], out: new Set(), turn: 0, turnedAt: 0, hits: 0, seenAt: 0 };
      this.cameras.set(id, kept);
    }
    return kept;
  },

  /* The part of `camera`'s picture that cell `index` shows, as shares of it (not mirrored), or null: the whole. */
  view(camera, index) {
    if (!camera.track || index === null || (camera.focus === 'off' && !this.pinned(camera, index)))
      return null;
    const { cells } = this.of(camera.id);
    let cell = cells.get(index);
    if (!cell) cells.set(index, (cell = { view: { ...this.WHOLE }, face: null }));
    cell.at = performance.now();
    return cell.view;
  },

  pinned(camera, index) {
    const pin = this.pins.get(index);
    return !!pin && pin.camera === camera.id;
  },
  /* cell `index` shows this face while it's there */
  pin(index, camera, face) {
    this.pins.set(index, { camera, face, seenAt: performance.now() });
    Preview.dirty = true;
  },

  /* a face is shown, or left out */
  toggle(camera, face) {
    const { out } = this.of(camera.id);
    if (!out.delete(face)) out.add(face);
    Preview.dirty = true;
  },

  /* the next face, now */
  next(camera) {
    const kept = this.of(camera.id);
    kept.turn++;
    kept.turnedAt = performance.now();
  },

  /* Input `id` has a new frame: every cell showing one of its cameras close up moves on. */
  frame(id) {
    const now = performance.now();
    for (const [index, pin] of this.pins) {
      const seen = Tracking.seen.get(pin.camera);
      if (seen && seen.faces.some((face) => face.id === pin.face)) pin.seenAt = now;
      else if (now - pin.seenAt > this.PIN_AFTER) this.pins.delete(index);
    }
    for (const [camera, kept] of this.cameras) {
      const of = Cameras.find(Project.data, camera);
      if (!of) this.cameras.delete(camera);
      else if (of.input === id) this.follow(of, kept, now);
    }
  },

  follow(camera, kept, now) {
    for (const [index, { at }] of kept.cells) if (now - at > this.IDLE) kept.cells.delete(index);
    const step = now - (kept.movedAt || now);
    kept.movedAt = now;
    if (!kept.cells.size) return;
    const seen = Tracking.seen.get(camera.id);
    const late = camera.delay > 0 && CameraMemory.source(camera);
    const all = !seen ? [] : late ? Tracking.marksAt(seen, late.at).faces : seen.faces;
    const faces = all.filter(({ id }) => !kept.out.has(id));

    // who there is, each keeping its place: a new one goes last, the last takes the place of one that left
    const there = new Set(faces.map(({ id }) => id));
    for (let i = kept.order.length - 1; i >= 0; i--) {
      if (there.has(kept.order[i])) continue;
      const last = kept.order.pop();
      if (i < kept.order.length) kept.order[i] = last;
    }
    for (const id of there) if (!kept.order.includes(id)) kept.order.push(id);

    this.takeTurns(camera, kept, now);
    if (faces.length) kept.seenAt = now;
    const n = kept.order.length;
    const face = (i) => faces.find(({ id }) => id === kept.order[(i + kept.turn) % n]);
    const pinned = [...kept.cells.keys()].filter((index) => this.pinned(camera, index));
    const free = [...kept.cells.keys()].filter((index) => !pinned.includes(index)).sort((a, b) => a - b);
    for (const [index, cell] of kept.cells) {
      let shows = [];
      const pin = pinned.includes(index) && all.find(({ id }) => id === this.pins.get(index).face);
      if (pin) shows = [pin];
      else if (camera.focus === 'all') shows = faces;
      else if (camera.focus !== 'off' && n) shows = [face(camera.focus === 'each' ? free.indexOf(index) : 0)];
      const waiting = now - kept.seenAt < this.OUT_AFTER;
      const goal = shows.length ? this.frameOf(shows, camera.faceSize) : waiting ? null : this.WHOLE;
      if (!goal) continue;
      const who = shows.length === 1 ? shows[0].id : null;
      // from one face to another it cuts; in from the whole picture, and out again, it glides
      const cut = who !== null && cell.face !== null && cell.face !== who;
      cell.face = who;
      this.move(cell.view, goal, cut ? Infinity : step);
    }
  },

  /* from one face to the next: with the sound where that's asked for and heard, else by the clock */
  takeTurns(camera, kept, now) {
    const hit = CameraFx.hit(camera.onFace);
    if (hit) {
      if (hit.count !== kept.hits && kept.order.length > 1) this.next(camera);
      kept.hits = hit.count;
    } else if (camera.focus === 'turns' && now - kept.turnedAt > camera.faceEvery * 1000) this.next(camera);
  },

  /* the frame round these faces, each of them (or all together) `size` of its height */
  frameOf(faces, size) {
    const boxes = faces.map(({ drawn }) => drawn);
    const left = Math.min(...boxes.map(({ x }) => x));
    const top = Math.min(...boxes.map(({ y }) => y));
    const right = Math.max(...boxes.map(({ x, w }) => x + w));
    const bottom = Math.max(...boxes.map(({ y, h }) => y + h));
    const h = clamp(Math.max((bottom - top) / size, ((right - left) / size) * 0.8), this.LEAST, 1);
    return {
      x: clamp((left + right) / 2 - h / 2, 0, 1 - h),
      y: clamp((top + bottom) / 2 - h * 0.48, 0, 1 - h),
      w: h,
      h,
    };
  },

  /* Glide: small moves slowly, so a face's little ones don't shake the picture, big ones quickly. */
  move(view, goal, step) {
    const far =
      Math.hypot(goal.x + goal.w / 2 - view.x - view.w / 2, goal.y + goal.h / 2 - view.y - view.h / 2) /
      view.h;
    const size = Math.abs(Math.log(goal.h / view.h));
    const slow = 900 - 650 * clamp((far + size - 0.04) / 0.25, 0, 1);
    const share = 1 - Math.exp(-step / slow);
    for (const key of ['x', 'y', 'w', 'h']) view[key] += (goal[key] - view[key]) * share;
  },
};

const FaceTricks = {
  LASTS: 1.4, //     seconds what a sign set off goes on after it
  GLASSES_FOR: 20, // …and glasses put on with PEACE
  signs: new Map(), // camera id → Map(sign and hand → { trick, x, y, w, h, owner, from, last })

  /* Tracking looked at `camera`: which signs are being made. */
  saw(camera, signs, at) {
    if (!camera.signs) return this.signs.delete(camera.id);
    let kept = this.signs.get(camera.id);
    if (!kept) this.signs.set(camera.id, (kept = new Map()));
    for (const { id, sign, owner, x, y, w, h } of signs) {
      const trick = SIGN_TRICKS[sign];
      if (!trick) continue;
      const key = `${trick} ${trick === 'glasses' || trick === 'halo' ? owner : id}`;
      const old = kept.get(key);
      kept.set(key, { trick, owner, x, y, w, h, id, from: old ? old.from : at, last: at });
    }
    for (const [key, { trick, last }] of kept)
      if (at - last > (camera.delay + (trick === 'glasses' ? this.GLASSES_FOR : this.LASTS)) * 1000)
        kept.delete(key);
  },

  /* the signs' tricks of `camera` for the picture taken at `at` (now, unless it's late) */
  tricks(camera, at) {
    const kept = camera.track && camera.signs && this.signs.get(camera.id);
    if (!kept) return [];
    return [...kept.values()].filter(({ from, last, trick }) => {
      const lasts = trick === 'glasses' ? this.GLASSES_FOR : this.LASTS;
      return at >= from && at - last < lasts * 1000;
    });
  },

  /* what signs do to the picture itself → { glitch, punch } */
  strength(camera, at) {
    const out = { glitch: 0, punch: 0 };
    for (const { trick, from, last } of this.tricks(camera, at)) {
      const left = clamp(1 - (at - last - 400) / 600, 0, 1);
      if (trick === 'glitch') out.glitch = Math.max(out.glitch, 0.55 * left);
      if (trick === 'punch') out.punch = Math.max(out.punch, Math.min(1, (at - from) / 120) * left);
    }
    return out;
  },

  /* Glasses and what the signs set off, over `camera`'s picture, of which a rectangle is drawn at dx, dy, dw, dh.
     `place(x, y)`: a point of the picture (shares, not mirrored) → where it is; `tall`: its height there. */
  over(ctx, camera, faces, at, place, tall, picture, dx, dy, dw, dh) {
    if (!camera.track) return;
    const tricks = this.tricks(camera, at);
    if (!tricks.length && camera.wear === 'none') return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, dy, dw, dh);
    ctx.clip();
    ctx.globalCompositeOperation = 'source-over';
    for (const face of faces) {
      const put = tricks.some(({ trick, owner }) => trick === 'glasses' && owner === face.id);
      const style = camera.wear !== 'none' ? camera.wear : put ? 'gold' : null;
      if (style) this.glasses(ctx, face, style, place, tall);
      if (tricks.some(({ trick, owner }) => trick === 'halo' && owner === face.id))
        this.halo(ctx, face, place, tall, at);
    }
    for (const one of tricks) {
      const middle = place(one.x + one.w / 2, one.y + one.h / 2);
      const size = Math.max(one.h * tall, dh * 0.08);
      if (one.trick === 'censor') this.censor(ctx, one, middle, tall, picture);
      if (one.trick === 'hearts' || one.trick === 'confetti') this.shower(ctx, one, middle, size, at);
    }
    ctx.restore();
  },

  /* ── glasses ── */

  SHEET: { w: 760, h: 300, left: [285, 150], right: [475, 150] }, // the drawing, and where the eyes are in it
  sheets: {},

  glasses(ctx, { drawn }, style, place, tall) {
    const { lx, ly, rx, ry, w } = drawn;
    if (![lx, ly, rx, ry].every(Number.isFinite)) return;
    let [a, b] = [place(lx, ly), place(rx, ry)];
    if (a.x > b.x) [a, b] = [b, a]; // (a mirrored picture: the year still reads forwards)
    const apart = Math.hypot(b.x - a.x, b.y - a.y);
    const face = Math.abs(place(drawn.x + w, 0).x - place(drawn.x, 0).x);
    const usual = face * 0.43; // eyes on a face seen from the front: nearer together, it's turned away
    if (apart < usual * 0.2) return;
    const { SHEET } = this;
    const scale = Math.max(apart, usual) / (SHEET.right[0] - SHEET.left[0]);
    const turned = clamp(apart / usual, 0.55, 1);
    ctx.save();
    ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
    ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
    ctx.scale(scale * turned, scale);
    const smoothing = ctx.imageSmoothingQuality;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(this.sheet(style), -(SHEET.left[0] + SHEET.right[0]) / 2, -SHEET.left[1]);
    ctx.imageSmoothingQuality = smoothing;
    ctx.restore();
  },

  /* The year as a pair of glasses: the 0 and the second 2 go round the eyes. Drawn once a style. */
  sheet(style) {
    if (this.sheets[style]) return this.sheets[style];
    const { w, h, left, right } = this.SHEET;
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    /* a 2 whose bowl is round (x, y), `r` across half, its foot at `foot` */
    const two = (path, x, y, r, foot) => {
      path.moveTo(x - r, y - r * 0.1);
      path.arc(x, y, r, Math.PI * 1.03, Math.PI * 2.2);
      path.quadraticCurveTo(x + r * 0.45, y + r * 1.05, x - r * 0.95, foot);
      path.lineTo(x + r * 1.02, foot);
    };
    const year = new Path2D();
    two(year, 148, 118, 46, 228);
    year.moveTo(left[0] + 76, left[1]);
    year.ellipse(left[0], left[1], 76, 90, 0, 0, Math.PI * 2);
    two(year, right[0] + 2, 140, 78, 240);
    year.moveTo(578, 74);
    year.lineTo(664, 74);
    year.quadraticCurveTo(618, 140, 608, 232);
    const bridge = new Path2D('M 361 140 Q 379 122 397 134');
    const lenses = new Path2D();
    lenses.ellipse(left[0], left[1], 76, 90, 0, 0, Math.PI * 2);
    lenses.ellipse(right[0] + 2, 144, 78, 82, 0, 0, Math.PI * 2);
    ctx.lineJoin = ctx.lineCap = 'round';
    const line = (path, colour, width) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.stroke(path);
    };
    this.STYLES[style](ctx, { year, bridge, lenses, line, w, h });
    return (this.sheets[style] = canvas);
  },

  STYLES: {
    gold(ctx, { year, bridge, line, w, h }) {
      line(bridge, '#3a2404', 18);
      line(year, '#3a2404', 42);
      const shine = ctx.createLinearGradient(0, 40, 0, 260);
      for (const [at, colour] of [
        [0, '#fff3b8'],
        [0.35, '#f2bd3a'],
        [0.55, '#b97a12'],
        [0.7, '#ffdf7a'],
        [1, '#a8690c'],
      ])
        shine.addColorStop(at, colour);
      line(bridge, shine, 9);
      line(year, shine, 31);
      // glitter, on the gold only
      const random = seededRandom(2027);
      ctx.globalCompositeOperation = 'source-atop';
      for (let i = 0; i < 2600; i++) {
        const size = 1 + random() * 3;
        ctx.fillStyle = `rgba(${random() < 0.6 ? '255,252,225' : '120,70,5'},${0.25 + random() * 0.6})`;
        ctx.fillRect(random() * w, random() * h, size, size);
      }
      line(year, 'rgba(255,255,255,.25)', 5);
    },
    neon(ctx, { year, bridge, lenses, line }) {
      ctx.fillStyle = 'rgba(20,0,40,.35)';
      ctx.fill(lenses);
      for (const [width, colour] of [
        [44, 'rgba(255,0,160,.14)'],
        [30, 'rgba(255,0,170,.3)'],
        [18, '#ff2fb3'],
        [7, '#fff0fb'],
      ]) {
        line(bridge, colour, width * 0.6);
        line(year, colour, width);
      }
    },
    black(ctx, { year, bridge, lenses, line }) {
      ctx.fillStyle = 'rgba(0,0,0,.82)';
      ctx.fill(lenses);
      ctx.save();
      ctx.clip(lenses);
      ctx.rotate(-0.35);
      ctx.fillStyle = 'rgba(255,255,255,.16)';
      for (const x of [170, 215, 355, 400]) ctx.fillRect(x, 0, x % 2 ? 14 : 26, 500);
      ctx.restore();
      line(bridge, '#fff', 20);
      line(year, '#fff', 42);
      line(bridge, '#0a0a0a', 12);
      line(year, '#0a0a0a', 31);
    },
    led(ctx, { year, bridge, line, w, h }) {
      line(bridge, '#0b0b0d', 16);
      line(year, '#0b0b0d', 44);
      line(year, '#8e1c04', 34); // (the glow between them)
      const lit = new OffscreenCanvas(w, h);
      const c = lit.getContext('2d');
      const step = 11;
      c.fillStyle = '#ff7a3c';
      for (let y = step / 2; y < h; y += step)
        for (let x = step / 2; x < w; x += step) {
          c.beginPath();
          c.arc(x, y, step * 0.42, 0, Math.PI * 2);
          c.fill();
        }
      c.globalCompositeOperation = 'destination-in';
      c.lineJoin = c.lineCap = 'round';
      c.lineWidth = 34;
      c.stroke(year);
      ctx.drawImage(lit, 0, 0);
    },
  },

  /* ── what signs set off ── */

  halo(ctx, { drawn }, place, tall, at) {
    const { x, y, w, h } = drawn;
    const middle = place(x + w / 2, y - h * 0.16);
    const wide = h * tall * 0.52;
    ctx.save();
    ctx.translate(middle.x, middle.y + Math.sin(at / 500) * wide * 0.04);
    ctx.scale(1, 0.27);
    for (const [width, colour] of [
      [0.34, 'rgba(255,215,110,.16)'],
      [0.2, 'rgba(255,220,130,.35)'],
      [0.09, '#fff6d8'],
    ]) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = wide * width;
      ctx.beginPath();
      ctx.arc(0, 0, wide, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  },

  /* the hand in a few big blocks */
  censor(ctx, { w, h }, { x, y }, tall, picture) {
    const small = (this.blocks ||= new OffscreenCanvas(7, 7));
    const side = Math.max(h, w) * tall * 1.5;
    const c = small.getContext('2d', { alpha: false });
    picture(c, x - side / 2, y - side / 2, side, side, 0, 0, 7, 7);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, x - side / 2, y - side / 2, side, side);
    ctx.imageSmoothingEnabled = true;
  },

  HEART: new Path2D('M0 .9C-1.5-.1-1-1-.5-1-.2-1 0-.8 0-.6 0-.8.2-1 .5-1 1-1 1.5-.1 0 .9Z'),
  /* hearts rising, or confetti thrown up: each piece a function of the time since the sign began */
  shower(ctx, { trick, from, last, id }, { x, y }, size, at) {
    const hearts = trick === 'hearts';
    const every = hearts ? 110 : 26; // ms between two
    const life = hearts ? 1700 : 1300;
    const first = Math.max(0, Math.ceil((at - life - from) / every));
    const end = Math.min(Math.floor((at - from) / every), Math.floor((last - from) / every));
    for (let i = first; i <= end; i++) {
      const random = seededRandom(id * 7919 + i);
      const [a, b, c, d] = [random(), random(), random(), random()];
      const t = (at - from - i * every) / 1000;
      const age = (t * 1000) / life;
      const alpha = Math.min(1, (1 - age) * 3);
      const [px, py] = hearts
        ? [(a - 0.5) * 1.3 + Math.sin(t * 3 + b * 6) * 0.2, -t * (1.3 + b)]
        : [(a - 0.5) * 4.6 * t, -(3 + 2.4 * b) * t + 3.4 * t * t];
      const big = size * (hearts ? 0.16 + 0.16 * c : 0.05 + 0.05 * c);
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.translate(x + px * size, y + py * size);
      ctx.rotate(hearts ? (d - 0.5) * 0.7 : d * 6 + t * 7 * (a - 0.5));
      if (hearts) {
        ctx.scale(big, big);
        ctx.fillStyle = ['#ff2f5f', '#ff6f91', '#ffffff'][i % 3];
        ctx.fill(this.HEART);
      } else {
        ctx.fillStyle = ['#f2bd3a', '#ffffff', '#ff2fb3', '#35d0ff'][i % 4];
        const flat = big * (0.35 + 0.65 * Math.abs(Math.cos(t * 9 + b * 6))); // turning over
        ctx.fillRect(-big, -flat, big * 2, flat * 2);
      }
      ctx.restore();
    }
  },
};
