/* genslicepictures.js: the pictures the Picture slices style comes with: three gothic scenes drawn here, so it shows
 * something before it is given a folder.
 *
 * Defines: SLICE_PICTURES, SlicePictures
 *
 * Each is a function that draws into a canvas of SlicePictures.W × H, from fixed seeds. The order of their random() calls
 * decides what saved projects show.
 */
'use strict';

const SLICE_PICTURES = ['facade', 'nave', 'cloister'];

const SlicePictures = {
  W: 1024,
  H: 576,

  canvas(name) {
    const canvas = new OffscreenCanvas(this.W, this.H);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.lineCap = ctx.lineJoin = 'round';
    this[name](ctx, seededRandom(SLICE_PICTURES.indexOf(name) * 977 + 41));
    return canvas;
  },

  grey: (v, alpha = 1) => `rgba(${v}, ${v}, ${v}, ${alpha})`,

  /* a pointed arch from its foot at the left (x, y) → a path */
  arch(ctx, x, y, w, h, point = 0.75) {
    const spring = y - h + w * point;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, spring);
    ctx.quadraticCurveTo(x + w * 0.04, y - h + w * 0.22, x + w / 2, y - h);
    ctx.quadraticCurveTo(x + w * 0.96, y - h + w * 0.22, x + w, spring);
    ctx.lineTo(x + w, y);
    ctx.closePath();
  },
  /* arches one inside another, darker inwards, and what's in the innermost */
  portal(ctx, x, y, w, h, rings, from, to, inside) {
    for (let i = 0; i <= rings; i++) {
      const k = i / (rings + 1);
      this.arch(ctx, x + w * k * 0.32, y, w * (1 - k * 0.64), h * (1 - k * 0.22));
      ctx.fillStyle = this.grey(i === rings ? inside : from + (to - from) * k);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = this.grey(i % 2 ? 24 : 150, 0.8);
      ctx.stroke();
    }
  },
  /* a window of lights under a rose */
  lancets(ctx, x, y, w, h, count, glass, stone) {
    this.arch(ctx, x, y, w, h);
    ctx.fillStyle = this.grey(stone);
    ctx.fill();
    const bar = w * 0.07;
    const each = (w - bar * (count + 1)) / count;
    for (let i = 0; i < count; i++) {
      this.arch(ctx, x + bar + i * (each + bar), y - bar, each, h * 0.68);
      ctx.fillStyle = this.grey(glass);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x + w / 2, y - h * 0.81, w * 0.2, 0, 7);
    ctx.fill();
  },
  rose(ctx, x, y, r, petals, glass, stone) {
    const ring = (radius, v) => {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 7);
      ctx.fillStyle = this.grey(v);
      ctx.fill();
    };
    ring(r * 1.16, stone + 40);
    ring(r * 1.06, stone * 0.5);
    ring(r, stone);
    ctx.fillStyle = this.grey(glass);
    for (let i = 0; i < petals; i++) {
      const a = ((i + 0.5) * 2 * Math.PI) / petals;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      const wide = (Math.PI * r * 0.62) / petals;
      ctx.beginPath();
      ctx.moveTo(r * 0.28, 0);
      ctx.lineTo(r * 0.66, -wide * 0.72);
      ctx.quadraticCurveTo(r * 0.98, 0, r * 0.66, wide * 0.72);
      ctx.fill();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(
        x + Math.cos(a + Math.PI / petals) * r * 0.86,
        y + Math.sin(a + Math.PI / petals) * r * 0.86,
        r * 0.075,
        0,
        7
      );
      ctx.fill();
    }
    ring(r * 0.2, glass);
  },
  /* the light and grime of a photograph over all of it */
  weather(ctx, random, blots) {
    for (let i = 0; i < blots; i++) {
      const [x, y, r] = [random() * this.W, random() * this.H, 20 + random() * 130];
      const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
      const v = random() < 0.6 ? 0 : 200;
      glow.addColorStop(0, this.grey(v, 0.05 + random() * 0.1));
      glow.addColorStop(1, this.grey(v, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  },
  /* courses of stone */
  stones(ctx, random, x, y, w, h, course) {
    for (let row = 0; row * course < h; row++)
      for (let at = -random() * course * 2; at < w; ) {
        const long = course * (1.4 + random() * 1.6);
        const [x0, x1] = [Math.max(0, at), Math.min(w, at + long - 1)];
        ctx.fillStyle = this.grey(random() < 0.5 ? 0 : 255, random() * 0.13);
        if (x1 > x0) ctx.fillRect(x + x0, y + row * course, x1 - x0, course - 1);
        at += long;
      }
  },

  /* a cathedral front against the sky, its windows lit */
  facade(ctx, random) {
    const { W, H } = this;
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, this.grey(168));
    sky.addColorStop(1, this.grey(246));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    this.weather(ctx, random, 60);
    const wall = ctx.createLinearGradient(W * 0.2, 0, W * 0.8, 0);
    wall.addColorStop(0, this.grey(122));
    wall.addColorStop(0.5, this.grey(88));
    wall.addColorStop(1, this.grey(38));
    const spire = (x, w, top, foot) => {
      ctx.fillStyle = wall;
      ctx.beginPath();
      ctx.moveTo(x - w / 2, foot);
      ctx.lineTo(x, top);
      ctx.lineTo(x + w / 2, foot);
      ctx.fill();
      ctx.strokeStyle = this.grey(20, 0.7);
      ctx.lineWidth = 1.5;
      for (let i = 1; i < 12; i++) {
        const y = top + ((foot - top) * i) / 12;
        const half = (w / 2) * (i / 12);
        ctx.beginPath();
        ctx.moveTo(x - half - 3, y);
        ctx.lineTo(x + half + 3, y);
        ctx.stroke();
      }
    };
    for (const [x, w, top] of [
      [W * 0.31, 150, 128],
      [W * 0.69, 150, 160],
    ]) {
      spire(x, w * 0.86, top - 118, top + 4);
      for (const s of [-1, 1]) spire(x + s * w * 0.46, 18, top - 44, top + 6);
      ctx.fillStyle = wall;
      ctx.fillRect(x - w / 2, top, w, H);
      this.stones(ctx, random, x - w / 2, top, w, H - top, 9);
      for (const s of [-0.25, 0.25]) this.lancets(ctx, x + s * w - 24, top + 138, 48, 118, 2, 226, 26);
      this.lancets(ctx, x - 32, top + 296, 64, 126, 2, 196, 30);
      ctx.fillStyle = this.grey(30);
      ctx.fillRect(x - w / 2, top + 150, w, 6);
      ctx.fillRect(x - w / 2, top + 306, w, 6);
    }
    ctx.fillStyle = wall;
    ctx.beginPath();
    ctx.moveTo(W * 0.38, 250);
    ctx.lineTo(W * 0.5, 138);
    ctx.lineTo(W * 0.62, 250);
    ctx.fill();
    ctx.fillRect(W * 0.38, 236, W * 0.24, H);
    this.stones(ctx, random, W * 0.38, 236, W * 0.24, H - 236, 9);
    this.rose(ctx, W * 0.5, 296, 82, 12, 240, 34);
    for (let i = 0; i < 9; i++) this.portal(ctx, W * 0.383 + i * 26.6, 424, 24, 40, 1, 110, 60, 14);
    this.portal(ctx, W * 0.5 - 74, H, 148, 146, 5, 150, 40, 8);
    for (const x of [W * 0.31, W * 0.69]) this.portal(ctx, x - 52, H, 104, 104, 4, 130, 36, 10);
    this.weather(ctx, random, 40);
  },

  /* a nave, looking down to the bright end of it */
  nave(ctx, random) {
    const { W, H } = this;
    ctx.fillStyle = this.grey(14);
    ctx.fillRect(0, 0, W, H);
    const [cx, cy] = [W / 2, H * 0.56];
    const BAYS = 7;
    const near = (i) => 1 / (0.62 + i * 0.42); // how big things are, i bays in
    for (let i = BAYS; i >= 0; i--) {
      const [k, far] = [near(i), near(i + 1)];
      const lit = 40 + 118 * (i / BAYS) ** 1.3;
      const at = (x, y, s) => [cx + x * s, cy + y * s];
      const quad = (v, ...points) => {
        ctx.fillStyle = this.grey(Math.round(v));
        ctx.beginPath();
        points.forEach((p, n) => (n ? ctx.lineTo(...p) : ctx.moveTo(...p)));
        ctx.fill();
      };
      quad(lit * 0.62, at(-250, 210, k), at(250, 210, k), at(250, 210, far), at(-250, 210, far));
      for (const s of [-1, 1]) {
        quad(lit * (s < 0 ? 0.52 : 0.8), at(s * 250, 210, k), at(s * 250, -230, k), at(s * 250, -230, far), at(s * 250, 210, far)); // prettier-ignore
        // the arch into the aisle, and the window above it
        const slot = (from, to, foot, top, v) => {
          const x = (q) => s * 250 * (k + (far - k) * q);
          const y = (q, up) => up * (k + (far - k) * q);
          ctx.fillStyle = this.grey(v);
          ctx.beginPath();
          ctx.moveTo(cx + x(from), cy + y(from, foot));
          ctx.lineTo(cx + x(from), cy + y(from, top * 0.55 + foot * 0.45));
          ctx.quadraticCurveTo(cx + x(from + 0.04), cy + y(from, top * 0.9 + foot * 0.1), cx + x((from + to) / 2), cy + y((from + to) / 2, top)); // prettier-ignore
          ctx.quadraticCurveTo(cx + x(to - 0.04), cy + y(to, top * 0.9 + foot * 0.1), cx + x(to), cy + y(to, top * 0.55 + foot * 0.45)); // prettier-ignore
          ctx.lineTo(cx + x(to), cy + y(to, foot));
          ctx.fill();
        };
        slot(0.16, 0.86, 208, -40, 9 + i * 2);
        slot(0.28, 0.46, -110, -205, s < 0 ? 208 : 246);
        slot(0.54, 0.72, -110, -205, s < 0 ? 190 : 236);
      }
      // the rib over the bay: an arch from pier to pier, its vault a little lighter behind it
      ctx.beginPath();
      ctx.moveTo(...at(-250, -190, k));
      ctx.quadraticCurveTo(...at(-190, -352, k), ...at(0, -390, k));
      ctx.quadraticCurveTo(...at(190, -352, k), ...at(250, -190, k));
      ctx.lineTo(...at(250, -190, far));
      ctx.quadraticCurveTo(...at(190, -352, far), ...at(0, -390, far));
      ctx.quadraticCurveTo(...at(-190, -352, far), ...at(-250, -190, far));
      ctx.fillStyle = this.grey(Math.round(lit * 0.72));
      ctx.fill();
      ctx.lineWidth = 9 * k;
      ctx.strokeStyle = this.grey(Math.round(Math.min(235, lit * 1.25)));
      ctx.beginPath();
      ctx.moveTo(...at(-250, -190, k));
      ctx.quadraticCurveTo(...at(-190, -352, k), ...at(0, -390, k));
      ctx.quadraticCurveTo(...at(190, -352, k), ...at(250, -190, k));
      ctx.stroke();
      ctx.lineWidth = 3 * k;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(...at(s * 250, -190, k));
        ctx.quadraticCurveTo(...at(s * 60, -360, (k + far) / 2), ...at(-s * 250, -190, far));
        ctx.stroke();
      }
      // the piers: bundles of shafts
      for (const s of [-1, 1])
        for (let j = 0; j < 5; j++) {
          const x = s * (262 - j * 9);
          const v = lit * (0.5 + 0.28 * ((j * 2 + (s > 0 ? 1 : 0)) % 4));
          quad(v, at(x - 4, 212, k), at(x - 4, -200, k), at(x + 4, -200, k), at(x + 4, 212, k));
        }
      if (i === BAYS) {
        // the end wall, all windows
        quad(150, at(-250, 210, far), at(-250, -190, far), at(0, -385, far), at(250, -190, far), at(250, 210, far)); // prettier-ignore
        for (let j = 0; j < 5; j++)
          this.lancets(ctx, cx + (-215 + j * 88) * far, cy + 60 * far, 78 * far, (300 - Math.abs(j - 2) * 44) * far, 2, 252, 60); // prettier-ignore
      }
    }
    // the light from the windows on the right, across the floor
    for (let i = 0; i < 4; i++) {
      const beam = ctx.createLinearGradient(cx + 230 - i * 50, 120, cx - 160 - i * 26, H);
      beam.addColorStop(0, this.grey(255, 0.2));
      beam.addColorStop(1, this.grey(255, 0));
      ctx.fillStyle = beam;
      ctx.beginPath();
      const x = cx + 330 - i * 66;
      ctx.moveTo(x, 118 + i * 34);
      ctx.lineTo(x - 22, 124 + i * 34);
      ctx.lineTo(x - 420, H);
      ctx.lineTo(x - 300, H);
      ctx.fill();
    }
    this.weather(ctx, random, 50);
  },

  /* a cloister walk: columns against a bright court, their shadows over the flags */
  cloister(ctx, random) {
    const { W, H } = this;
    const court = ctx.createLinearGradient(0, 60, 0, 400);
    court.addColorStop(0, this.grey(236));
    court.addColorStop(1, this.grey(150));
    ctx.fillStyle = court;
    ctx.fillRect(0, 0, W, H);
    this.weather(ctx, random, 40);
    // the range across the court
    ctx.fillStyle = this.grey(112);
    ctx.fillRect(0, 196, W, 214);
    this.stones(ctx, random, 0, 196, W, 214, 11);
    for (let i = 0; i < 15; i++) this.lancets(ctx, 8 + i * 69, 268, 40, 58, 2, 22, 134);
    for (let i = 0; i < 15; i++) this.portal(ctx, 2 + i * 69, 408, 54, 104, 2, 140, 60, 16);
    // the floor, with the light that comes in between the columns
    const floor = ctx.createLinearGradient(0, 400, 0, H);
    floor.addColorStop(0, this.grey(96));
    floor.addColorStop(1, this.grey(26));
    ctx.fillStyle = floor;
    ctx.fillRect(0, 404, W, H);
    const SPAN = 204;
    for (let i = -2; i < 7; i++) {
      ctx.fillStyle = this.grey(224, 0.72);
      ctx.beginPath();
      ctx.moveTo(i * SPAN + 34, 416);
      ctx.lineTo(i * SPAN + 172, 416);
      ctx.lineTo(i * SPAN + 20, H);
      ctx.lineTo(i * SPAN - 160, H);
      ctx.fill();
    }
    ctx.strokeStyle = this.grey(20, 0.5);
    ctx.lineWidth = 1.5;
    for (let y = 416; y < H; y += 8 + (y - 410) * 0.24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    // the arcade in front: dark stone with the arches cut out of it
    const front = new OffscreenCanvas(W, H);
    const own = front.getContext('2d');
    own.fillStyle = this.grey(34);
    own.fillRect(0, 0, W, 250);
    this.stones(own, random, 0, 0, W, 250, 13);
    own.globalCompositeOperation = 'destination-out';
    own.fillStyle = '#000';
    for (let i = -1; i < 6; i++) {
      this.arch(own, i * SPAN + 24, 260, SPAN - 44, 176, 0.62);
      own.fill();
    }
    own.globalCompositeOperation = 'source-over';
    for (let i = -1; i < 6; i++) {
      const x = i * SPAN + 24;
      this.arch(own, x, 260, SPAN - 44, 176, 0.62);
      own.lineWidth = 7;
      own.strokeStyle = this.grey(92);
      own.stroke();
      // tracery in the head of the arch
      own.lineWidth = 6;
      own.strokeStyle = this.grey(46);
      own.beginPath();
      own.arc(x + (SPAN - 44) / 2, 148, 27, 0, 7);
      own.moveTo(x + (SPAN - 44) / 2, 176);
      own.lineTo(x + (SPAN - 44) / 2, 262);
      own.stroke();
      // twin columns, lit from the court
      for (const dx of [-15, 3]) {
        const shaft = own.createLinearGradient(x + dx, 0, x + dx + 13, 0);
        shaft.addColorStop(0, this.grey(196));
        shaft.addColorStop(0.35, this.grey(74));
        shaft.addColorStop(1, this.grey(14));
        own.fillStyle = shaft;
        own.fillRect(x - 10 + dx, 262, 13, 168);
      }
      own.fillStyle = this.grey(150);
      own.fillRect(x - 30, 248, 40, 10);
      own.fillStyle = this.grey(70);
      own.fillRect(x - 34, 430, 48, 14);
      own.fillStyle = this.grey(18);
      own.fillRect(x - 38, 444, 56, 20);
    }
    ctx.drawImage(front, 0, 0);
    this.weather(ctx, random, 50);
  },
};
