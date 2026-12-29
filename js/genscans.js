/* genscans.js: three of the Screens: Scan field (a land of small scanned marks behind sights), Index (running numbers
 * wired to a barcode, beside plates of a specimen) and Carapace (a black, glossy creature over mirrored code).
 *
 * Defines: GenScans; adds `field`, `index` and `carapace` to GenScreens.DESKS
 *
 * Each is a desk like those of genscreens.js: a function of the state, drawn with a DeskPen, its letters in 2D. The pictures
 * under and in them come from the graphics card (shaders in genscanshaders.js), drawn into the live sources' own canvas
 * (`card`) and copied from there. Until a shader is made a desk is drawn without its picture and `d.late` says so.
 *
 * Scan field: the marks are points of a grid that is fixed to the land (`marks`), so they stay where they are as the camera
 * flies over (`camera`, from uTime alone). Every gen.every beats the display changes (`SHOWS`): nothing but the frame, the sight
 * with its mirrored text, or plates enlarging places on the land (the plate's own shader, at the place its box marks).
 * Index: the rows are one long sheet drawn once (`sheet`) and moved along; a row a beat, more on a bass hit.
 * Carapace: limbs are arcs worked out here (`limbs`: root, way, bend, thickness), the graphics card makes tubes of them; the
 * code behind is one picture (`script`) that moves up.
 *
 * With nothing to hear nothing strikes (`struck`). All they say is invented; Title is the user's.
 */
'use strict';

const GenScans = {
  /* the shaders each needs (Generators.ready) */
  NEEDS: { field: ['scanMarks', 'scanPlate'], index: ['scanPlate'], carapace: ['scanLimbs', 'scanBody'] },

  /* 1 at a hit of `band`, gone after a few tenths; `delay` s later for what follows on */
  struck(state, band, lasts = 0.16, delay = 0) {
    const since = state.silent ? 9 : state.hits[band][1] - delay;
    return since < 0 ? 0 : Math.exp(-since / lasts);
  },

  /* ── the graphics card ── */

  /* Draw into `box` with program `name`: draw(gl, made, w, h) sets it up and draws. → false: it isn't there (yet) */
  card(d, name, box, draw) {
    const gl = Generators.setup();
    const made = gl && GenShapes.program(gl, name, !Cameras.live);
    if (!made || !Generators.warmUp(gl)) {
      if (GenShapes.failed(name)) return false;
      d.late = true;
      Generators.missing++;
      if (Cameras.live) setTimeout(() => (Preview.dirty = true), 80);
      return false;
    }
    const m = d.ctx.getTransform();
    // (on whole pixels, one for one: scaled, what the canvas held beside it would come into its edge)
    const [x, y] = [Math.round(box.x * m.a + m.e), Math.round(box.y * m.d + m.f)];
    const w = clamp(Math.round((box.x + box.w) * m.a + m.e) - x, 1, 4096);
    const h = clamp(Math.round((box.y + box.h) * m.d + m.f) - y, 1, 4096);
    const { canvas } = gl;
    Generators.fit(canvas, w, h);
    Generators.drawn = ''; // (its canvas is about to hold this)
    Generators.work.count++;
    Generators.work.pixels += w * h;
    draw(gl, made, w, h);
    d.ctx.setTransform(1, 0, 0, 1, 0, 0);
    d.ctx.drawImage(canvas, 0, canvas.height - h, w, h, x, y, w, h);
    d.ctx.setTransform(m);
    return true;
  },
  /* onto its canvas from here on */
  onto(gl, made, w, h) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(made.p);
  },
  /* the ground, the first colour and the accent */
  colours(d) {
    const shade = (i) => {
      const k = d.weights ? d.weights[i] : 1;
      return d.stops.slice(i * 3, i * 3 + 3).map((v, n) => v * k + d.ground[n] * (1 - k));
    };
    return { uBack: d.ground, uInk: shade(0), uHot: shade(3) };
  },

  /* a specimen under the microscope at `at` on the land, `span` of it high. stage: 0 as it is, 1 only its edges, 2 in the accent */
  plate(d, state, box, { at, span, kind, stage = 0 }) {
    return this.card(d, 'scanPlate', box, (gl, made, w, h) => {
      this.onto(gl, made, w, h);
      Generators.wholePicture(gl);
      GenStatues.set(gl, made, {
        ...this.colours(d),
        uDim: [w, h],
        uAt: at,
        uSpan: span,
        uKind: kind,
        uStage: stage,
        uTime: state.uTime % 600,
        uHigh: state.silent ? 0 : state.uHigh,
        uFlash: this.struck(state, 'mid') * d.gen.amount,
      });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
  },

  /* ── small parts ── */

  /* a strip of bars, from numbers of its own */
  bars(d, x, y, w, h, salt, c = 0, a = 1) {
    const { ctx } = d;
    ctx.fillStyle = d.c(c, a);
    ctx.beginPath();
    let at = 0;
    for (let i = 0; at < 1; i++) {
      const wide = 0.004 + 0.05 * d.hash(i, salt) ** 4;
      if (d.hash(i, salt + 1) < 0.62) ctx.rect(x + at * w, y, Math.min(wide, 1 - at) * w, h);
      at += wide + 0.004 + 0.02 * d.hash(i, salt + 2) ** 2;
    }
    ctx.fill();
  },
  /* an invented number: `n` signs, now and then with letters in it */
  number(d, n, salt, signs) {
    const digits = signs || 4 + Math.floor(d.hash(n, salt) * 5);
    let out = '';
    for (let i = 0; i < digits; i++) out += Math.floor(d.hash(n * 11 + i, salt + 1) * 10);
    if (!signs && d.hash(n, salt + 2) > 0.88) {
      const at = Math.floor(d.hash(n, salt + 3) * out.length);
      const letters = 'ABCEFHKLNPRSTVXYZ';
      const some = [4, 5].map((s) => letters[Math.floor(d.hash(n, salt + s) * letters.length)]).join('');
      out = out.slice(0, at) + some + out.slice(at);
    }
    return out;
  },
  /* pictures drawn once and kept (the mirrored text, the sheet of numbers): key → { canvas, used } */
  kept: new Map(),
  keep(key, w, h, draw) {
    let one = this.kept.get(key);
    if (!one) {
      if (this.kept.size >= 24) {
        const oldest = [...this.kept].sort((a, b) => a[1].used - b[1].used)[0][0];
        this.kept.delete(oldest);
      }
      const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
      draw(canvas.getContext('2d'), canvas.width, canvas.height);
      this.kept.set(key, (one = { canvas }));
    }
    one.used = performance.now();
    return one.canvas;
  },

  /* ── Scan field ── */

  /* what is up, a turn each */
  SHOWS: ['sight', 'plates', 'frame', 'plates'],
  GRID: 0.0125, // the marks' distance on the land, at the size of a full HD picture
  MOST: [320000, 170000, 90000], // marks at most, by Preview.power

  /* where the camera is: over the land, looking ahead and down. Slow swings, always onwards */
  camera(d, state) {
    const t = state.uTime * 0.16;
    const start = d.own * 3.7;
    return {
      x: start + 1.3 * Math.sin(t * 0.31),
      z: t * 1.0 + 0.35 * Math.sin(t * 0.7),
      high: 3.6 + 0.35 * Math.sin(t * 0.43) - 1.1 * (d.gen.zoom - 0.45),
      yaw: 0.16 * Math.sin(t * 0.37 + d.own),
      pitch: 1.06 + 0.07 * Math.sin(t * 0.29),
      f: 1.55,
    };
  },
  /* a place on the land → where it is in the picture (shares of the height from the middle), or null: behind */
  seen(camera, x, high, z) {
    const { yaw, pitch, f } = camera;
    const [dx, dy, dz] = [x - camera.x, high - camera.high, z - camera.z];
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    const side = dx * cy - dz * sy;
    const on = dx * sy + dz * cy;
    const deep = on * cp - dy * sp;
    if (deep < 0.05) return null;
    return [(side * f) / deep / 2, -((on * sp + dy * cp) * f) / deep / 2];
  },
  counted: null, // { gl, buffer }: 0, 1, 2…: a point only needs its number
  numbers(gl) {
    if (!this.counted || this.counted.gl !== gl) {
      const data = new Float32Array(this.MOST[0]);
      for (let i = 0; i < data.length; i++) data[i] = i;
      this.counted = { gl, buffer: GenStatues.buffer(gl, data) };
    }
    return this.counted.buffer;
  },
  marks(d, state, camera) {
    const box = { x: 0, y: 0, w: d.w, h: d.h };
    return this.card(d, 'scanMarks', box, (gl, made, w, h) => {
      const aspect = w / h;
      // how far the picture's top and bottom rays go along the ground, and how wide the land is there
      const half = Math.atan(1 / camera.f);
      const along = (down) => camera.high / Math.tan(Math.max(0.2, down));
      const near = camera.pitch + half > 1.45 ? -0.4 : along(camera.pitch + half);
      const middle = Math.min(9, along(camera.pitch - half));
      const wide = (z) => ((Math.hypot(z, camera.high) * aspect) / camera.f) * (1.04 + 1.2 * Math.abs(Math.sin(camera.yaw))) + 0.2; // prettier-ignore
      // (turned, a corner sees further than the middle)
      const far = middle + wide(middle) * Math.abs(Math.sin(camera.yaw));
      // (a small cell has fewer, bigger for its size; the preview and the render the same)
      const size = clamp((1080 / Math.max(120, d.h)) ** 0.75, 0.8, 4);
      let step = (this.GRID * size) / (0.6 + 0.8 * d.gen.density);
      const strips = 8;
      const strip = (i) => {
        const from = near + ((far - near) * i) / strips;
        const to = near + ((far - near) * (i + 1)) / strips;
        return { from, to, half: wide(to) };
      };
      const most = this.MOST[Cameras.live ? Math.min(Preview.power, this.MOST.length - 1) : 0];
      let land = 0;
      for (let i = 0; i < strips; i++) land += ((far - near) / strips) * strip(i).half * 2;
      step = Math.max(step, Math.sqrt(land / most) * 1.03);
      this.onto(gl, made, w, h);
      gl.clearColor(...d.ground, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      GenStatues.points(gl, this.numbers(gl), 4, [[1, gl.FLOAT, 0]]);
      const [ring] = state.silent ? [9] : [state.hits.bass[1]];
      GenStatues.set(gl, made, {
        ...this.colours(d),
        uEye: [camera.x, camera.high, camera.z],
        uLook: [Math.cos(camera.yaw), Math.sin(camera.yaw), Math.cos(camera.pitch), Math.sin(camera.pitch)],
        uLens: [camera.f / aspect, camera.f],
        uStep: step,
        uSize: (step * h * camera.f) / 2,
        uLift: 0.75 + 0.5 * (state.silent ? 0.3 : state.uBass) * d.gen.amount,
        uRing: [ring * 5.5, Math.exp(-ring * 2.2) * d.gen.amount],
        uSweep: ((state.flow / 8) % 1) * 1.3 - 0.15,
        uMid: state.silent ? 0.3 : state.uMid,
        uHigh: state.silent ? 0 : state.uHigh,
        uTick: Math.floor(state.uTime * 12) % 997,
      });
      for (let i = 0; i < strips; i++) {
        const { from, to, half: side } = strip(i);
        // whole steps of the land's own grid
        const [x0, x1] = [camera.x + this.lean(camera, from, to, -1) - side, camera.x + this.lean(camera, from, to, 1) + side].map((v) => Math.floor(v / step)); // prettier-ignore
        const [z0, z1] = [camera.z + from, camera.z + to].map((v) => Math.floor(v / step));
        const cols = x1 - x0;
        const count = Math.min(cols * (z1 - z0), this.MOST[0]);
        if (count < 1) continue;
        GenStatues.set(gl, made, { uFrom: [x0, z0], uCols: cols });
        gl.drawArrays(gl.POINTS, 0, count);
      }
      gl.disable(gl.BLEND);
      Generators.wholePicture(gl);
    });
  },
  /* how far the picture's middle is to the side between two distances, the camera turned: the least (-1) or the most (1) */
  lean({ yaw }, from, to, way) {
    const [a, b] = [from * Math.tan(yaw), to * Math.tan(yaw)];
    return way < 0 ? Math.min(a, b) : Math.max(a, b);
  },

  SAY: ['SURFACE RETURN', 'DEEP PASS', 'LAYER OPEN', 'NO MATCH FOUND', 'TRACE HELD', 'SOURCE UNLISTED'],
  field(d, state) {
    const camera = this.camera(d, state);
    this.marks(d, state, camera);
    const show = this.SHOWS[(d.turn + Math.floor(d.own)) % this.SHOWS.length];
    const left = d.gen.every * 0.5 - d.since; // (seconds till the next)
    const up = d.ease(clamp(d.since / 0.45, 0, 1)) * clamp(left / 0.2, 0, 1);
    if (show === 'sight') d.fill(0, 0, d.w, d.h, -1, 0.4 * up); // the land steps back
    this.frame(d, state, camera);
    if (show === 'sight') this.sight(d, state, up);
    if (show === 'plates') this.plates(d, state, camera, up);
  },
  /* the picture's edge: corners, the line with its numbers, crosses, what it says and the dashes under it */
  frame(d, state, camera) {
    const { w, h, t } = d;
    const m = t * (d.small ? 0.7 : 1.3);
    const line = 0.09;
    for (const share of [0.25, 0.5, 0.75]) {
      d.line(w * share, 0, w * share, h, 0, 0.13);
      d.line(0, h * share, w, h * share, 0, 0.13);
    }
    d.ticks(m, m, w - 2 * m, h - 2 * m, t * 2.6, 0, 1, line);
    const [x0, x1] = [m + t * 0.8, w - m - t * 0.8];
    // the ruler moves with the land
    const { ctx } = d;
    d.clip(x0, 0, x1 - x0, h, () => {
      const every = t * 7;
      const shift = camera.z * h * 0.35;
      const y = m + t * 0.8;
      d.line(x0, y, x1, y, 0, 0.9);
      ctx.fillStyle = d.c(-1);
      for (let n = Math.floor(shift / every); n * every - shift < x1; n++) {
        const x = n * every - shift;
        ctx.fillRect(x + every * d.hash(n, 11), y - t * 0.2, t * 0.3, t * 0.4);
        if (!d.small) d.text(String((((n * 37) % 1000) + 1000) % 1000).padStart(3, '0'), x, y + t * 0.3, { k: 0.5, font: 'wide', c: 0 }); // prettier-ignore
      }
    });
    // crosses stay on their places on the land
    const size = 1.9;
    const [cx, cz] = [Math.floor(camera.x / size), Math.floor(camera.z / size)];
    for (let i = -4; i <= 4; i++)
      for (let j = 0; j < 6; j++) {
        const n = (cx + i) * 57 + (cz + j) * 131;
        if (d.hash(n, 21) > 0.55) continue;
        const at = this.seen(camera, (cx + i + d.hash(n, 22)) * size, 0.12, (cz + j + d.hash(n, 23)) * size);
        if (!at) continue;
        const [x, y] = [w / 2 + at[0] * h, h / 2 + at[1] * h];
        if (x < m + t || x > w - m - t || y < m + t * 2 || y > h - m - t * 3) continue;
        const r = t * 0.42;
        d.line(x - r, y, x + r, y, 0, 0.95, 0.07);
        d.line(x, y - r, x, y + r, 0, 0.95, 0.07);
      }
    const y = h - m - t * 0.9;
    this.bars(d, x0, y, x1 - x0, Math.max(1, t * 0.09), 31 + (d.turn % 50) * 5);
    if (d.small) return;
    const name = d.gen.title.toUpperCase() || `UNDERFIELD PASS ${this.number(d, 1, 41, 3)}`;
    const say = this.SAY[(d.turn + Math.floor(d.own)) % this.SAY.length];
    d.fill(x0 - t * 0.3, y - t * 2.9, t * 10.5, t * 2.45, -1, 0.72);
    const rows = [
      name,
      `${say} / ${this.number(d, d.turn, 43, 5)}`,
      `DEPTH ${(camera.z * 41 + 210).toFixed(1)}`,
    ];
    rows.forEach((row, i) =>
      d.text(row, x0, y - t * (2.7 - i * 0.75), { k: 0.56, font: 'wide', c: 0, space: 0.06 })
    );
  },
  /* the sight: a box, its hairs, side marks, and text mirrored round it, opening like wings */
  sight(d, state, up) {
    const { ctx, w, h, t } = d;
    const [x, y] = [w / 2, h / 2];
    const hit = this.struck(state, 'bass', 0.14) * d.gen.amount;
    const u = Math.min(h / 24, w / 24);
    const r = u * (1.1 + 0.5 * (1 - up) + 0.35 * hit);
    const bold = u / t / 6;
    const ink = d.weights ? 3 : 0; // (one colour: its brightest)
    d.fade(up, () => {
      const wide = u * 7.4;
      const high = u * 8.2;
      const wings = this.wings(d, wide, high, d.turn);
      const open = up * (0.9 + 0.1 * state.uMid);
      const gap = r + u * 0.1;
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) {
          ctx.save();
          ctx.translate(x + sx * gap, y + sy * (r + u * 0.3));
          ctx.scale(sx, sy);
          ctx.beginPath();
          ctx.rect(0, 0, wide * open, high);
          ctx.clip();
          ctx.drawImage(wings, 0, 0, wide, high);
          ctx.restore();
        }
      d.box(x - r, y - r, 2 * r, 2 * r, ink, 1, bold);
      d.line(x, y - r * 0.45, x, y + r * 0.45, ink, 1, bold);
      for (const s of [-1, 1]) {
        d.line(x + s * (r + u * 0.8), y, x + s * (r + u * 6), y, ink, 1, bold);
        d.line(x, y + s * (r + u * 0.8), x, y + s * (r + u * 3), ink, 1, bold);
        for (const [far, half] of [[8.9, 1.1], [11, 0.55]]) d.line(x - half * u, y + s * far * u, x + half * u, y + s * far * u, ink, 1, bold); // prettier-ignore
        const side = Math.min(w / 2 - u * 1.4, u * 14);
        d.line(x + s * side, y - u * 1.1, x + s * side, y + u * 1.1, ink, 1, bold);
        for (const way of [-1, 1])
          d.line(x + s * (side - u * 0.5), y + way * u * 0.45, x + s * (side - u * 0.5), y + way * u * 2.6, ink, 1, bold); // prettier-ignore
        // two arrows, pushed in by the hits
        const [ax, ay] = [x + s * u * (7.2 - 0.8 * hit), y - u * 2.1];
        d.poly([[ax - u * 0.36, ay + u * 0.32], [ax + u * 0.36, ay + u * 0.32], [ax, ay - u * 0.32]], 3); // prettier-ignore
      }
    });
  },
  /* a quarter of the mirrored text: rows from the left edge, as long as its outline allows */
  wings(d, wide, high, turn) {
    const { a: scale } = d.ctx.getTransform();
    const row = high / (d.small ? 20 : 44);
    const key = ['wings', d.own, turn % 8, wide * scale, high * scale, d.c(0), GenScreens.font].join();
    return this.keep(key, wide * scale, high * scale, (ctx) => {
      ctx.scale(scale, scale);
      ctx.fillStyle = d.c(d.weights ? 3 : 0);
      ctx.font = `${row * 0.98}px "JetBrains Mono", Consolas, monospace`;
      this.lines(d, ctx, 0, 0, wide, high, row, turn % 8, d.c(-1, 0.8));
    });
  },
  /* rows of code in blocks, each block with an outline of its own (short, long, short), some rows far longer. under: a colour behind each */
  lines(d, ctx, x, y, wide, high, row, salt, under) {
    const count = Math.floor(high / row);
    let block = 0;
    let first = 0;
    let long = 5;
    const char = ctx.measureText('0').width || 1;
    for (let i = 0; i < count; i++) {
      if (i - first >= long) {
        block++;
        first = i + 1;
        long = 4 + Math.floor(d.hash(block, 60 + salt) * 12);
        continue; // (a row left out between two)
      }
      const u = (i - first + 0.5) / long;
      const share = 0.16 + (0.35 + 0.5 * d.hash(block, 61 + salt)) * Math.sin(Math.PI * u) ** 0.7;
      const far = d.hash(i, 62 + salt) > 0.86 ? 0.55 + 0.45 * d.hash(i, 63 + salt) : share * (0.7 + 0.5 * d.hash(i, 64 + salt)); // prettier-ignore
      let say = '';
      while (say.length * char < far * wide) {
        const n = i * 17 + say.length;
        say += `${this.WORDS[Math.floor(d.hash(n, 65 + salt) * this.WORDS.length)]}${'._ =(:'[Math.floor(d.hash(n, 66 + salt) * 6)]}`;
      }
      say = say.slice(0, Math.max(3, Math.floor((far * wide) / char)));
      if (under) {
        const ink = ctx.fillStyle;
        ctx.fillStyle = under;
        ctx.fillRect(x, y + i * row, say.length * char, row);
        ctx.fillStyle = ink;
      }
      ctx.fillText(say, x, y + (i + 0.85) * row);
    }
  },
  WORDS: 'depth,return,trace,self.node,carrier,field,spine,limb[0],mask,0x3f,span,open,layer,None,pulse,rate,origin,near,shell,index,grown,if held,scan,range,lattice,drift,sum,edge,moult,seam'.split(','), // prettier-ignore

  /* places on the land, enlarged */
  plates(d, state, camera, up) {
    const { w, h, t, ctx } = d;
    const few = d.small ? 1 : d.tall ? 2 : 3;
    const places = d.tall
      ? [[0.08, 0.1, 0.46, 0.26], [0.42, 0.6, 0.5, 0.26]] // prettier-ignore
      : [[0.06, 0.12, 0.2, 0.62], [0.7, 0.3, 0.23, 0.56], [0.36, 0.56, 0.22, 0.32]]; // prettier-ignore
    for (let i = 0; i < few; i++) {
      const n = d.turn * 3 + i;
      const one = clamp((up * 1.5 - i * 0.2) / 1.1, 0, 1);
      if (one <= 0) continue;
      let [px, py, pw, ph] =
        d.small && !d.tall ? [d.hash(n, 70) > 0.5 ? 0.07 : 0.55, 0.16, 0.38, 0.66] : places[i];
      if (d.turn % 2 && !d.small) px = 1 - px - pw;
      const [x, y, bw, bh] = [px * w, py * h, pw * w, ph * h * d.ease(one)];
      // the place: ahead of where the camera is at this turn's start, so it is in sight all along
      const back = d.since * d.gen.speed * 0.16;
      const [ax, az] = [camera.x + (d.hash(n, 71) - 0.5) * 2.4, camera.z - back + 1.6 + d.hash(n, 72) * 1.6].map((v, k) => v - (k ? 0 : camera.x - this.held(d, state))); // prettier-ignore
      const seen = this.seen(camera, ax, 0.2, az);
      if (seen) {
        const [sx, sy] = [w / 2 + seen[0] * h, h / 2 + seen[1] * h];
        const s = t * 0.5;
        if (sx < x || sx > x + bw || sy < y || sy > y + bh) {
          const [cx, cy] = [clamp(sx, x, x + bw), clamp(sy, y, y + bh)];
          d.line(sx, sy, cx, cy, 0, 0.55 * one, 0.05);
          d.box(sx - s, sy - s, 2 * s, 2 * s, 3, one);
        }
      }
      const kind = n % 3;
      d.fill(x, y, bw, bh, -1);
      this.plate(d, state, { x, y, w: bw, h: bh }, { at: [ax * 2 + state.uTime * 0.012, az * 2], span: kind === 2 ? 2.4 : 1.7, kind }); // prettier-ignore
      d.box(x, y, bw, bh, 0, 1, 0.06);
      this.bars(d, x, y - t * 0.7, bw, t * 0.26, 80 + (n % 40) * 3);
      // what it picks out
      for (let k = 0; k < 3; k++) {
        const s = t * 0.42;
        const slot = Math.floor(state.flow / 2 + k / 3);
        const [mx, my] = [x + bw * (0.14 + 0.72 * d.hash(slot * 7 + k + n, 91)), y + bh * (0.1 + 0.8 * d.hash(slot * 7 + k + n, 92))]; // prettier-ignore
        d.box(mx - s, my - s, 2 * s, 2 * s, k ? 0 : 3, 0.9);
        d.line(mx, my - s * 0.4, mx, my + s * 0.4, 0, 0.9);
      }
      if (d.small) continue;
      // its numbers, on the side with room
      const right = px + pw / 2 < 0.5;
      const rows = i === 2 ? 4 : 9;
      const size = 0.5;
      const long = Math.floor(rows * clamp(one * 1.3, 0, 1));
      if (long)
        d.fill(
          right ? x + bw + t * 0.25 : x - t * 6.6,
          y + t * 0.3,
          t * 6.35,
          t * (long * 0.62 + 0.2),
          -1,
          0.72
        );
      for (let k = 0; k < long; k++) {
        const fresh = Math.floor(state.flow * 4 + d.hash(k, 93) * 9);
        const say = `${this.number(d, n * 31 + k, 94, 3 + ((n + k) % 5))}_${this.number(d, k === fresh % rows ? fresh : k + n, 95)}`;
        d.text(say, right ? x + bw + t * 0.45 : x - t * 0.45, y + t * (0.5 + k * 0.62), { k: size, font: 'wide', c: 0, align: right ? 'left' : 'right' }); // prettier-ignore
      }
    }
    ctx.globalAlpha = 1;
  },
  /* the camera's x at the start of this turn */
  held(d, state) {
    const t = (state.uTime - d.since * d.gen.speed) * 0.16;
    return d.own * 3.7 + 1.3 * Math.sin(t * 0.31);
  },

  /* ── Index ── */

  ROWS: 160, // rows of the sheet before it starts over
  /* row n: is it left out (a gap)? */
  gap: (d, n) => d.hash(Math.floor(n / 5), 101) < 0.16 && d.hash(n, 102) < 0.75,

  /* the numbers, right-aligned, one long picture that repeats: ROWS rows of `row` */
  sheet(d, wide, row) {
    const { a: scale } = d.ctx.getTransform();
    // (a whole number of pixels a row, or the letters shimmer as they move)
    const key = ['sheet', d.own, wide * scale, row * scale, d.c(0), GenScreens.font].join();
    return this.keep(key, wide * scale, this.ROWS * row * scale, (ctx) => {
      ctx.scale(scale, scale);
      ctx.fillStyle = d.c(0);
      ctx.textAlign = 'right';
      ctx.font = `500 ${row * 1.08}px "Chakra Petch", Bahnschrift, sans-serif`;
      for (let n = 0; n < this.ROWS; n++) {
        if (this.gap(d, n)) continue;
        ctx.fillText(this.number(d, n, 103), wide - row * 0.9, (n + 0.86) * row);
        ctx.fillRect(wide - row * 0.6, (n + 0.44) * row, row * 0.6, Math.max(1 / scale, row * 0.1));
      }
    });
  },
  /* How many rows have gone by: two to ten a beat, quickly and then still */
  rolled(d, state) {
    const n = Math.floor(state.flow);
    const at = (k) => k * 6 + Math.floor(d.hash(k, 111) * 5);
    return at(n) + (at(n + 1) - at(n)) * (1 - (1 - clamp((state.flow - n) * 2.2, 0, 1)) ** 4);
  },
  index(d, state) {
    const { ctx, w, h, t } = d;
    const { a: scale } = ctx.getTransform();
    const tight = d.small || d.tall;
    const hit = this.struck(state, 'bass', 0.2) * d.gen.amount;
    const row =
      Math.max(2, Math.round((h / (tight ? 34 : 62 + 34 * d.gen.density)) * (0.55 + d.gen.zoom) * scale)) /
      scale;
    const wide = row * 11;
    const barX = w - row * 1.8;
    const listX = tight ? w * 0.74 : w * 0.8; // where the rows end
    const rolled = this.rolled(d, state);
    const long = this.ROWS * row;
    const mark = Math.round(h * 0.47); // the row that is picked comes to rest here
    const top = rolled * row - mark;
    const sheet = this.sheet(d, wide, row);
    const from = ((top % long) + long) % long;
    // (pixel for pixel, or the letters shimmer)
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let y = -from; y < h; y += long)
      ctx.drawImage(sheet, Math.round((listX - wide) * scale), Math.round(y * scale));
    ctx.restore();
    // each group of rows runs to a bar of its own at the edge, which lags behind the rows
    const first = Math.floor(top / row) - 14;
    const last = Math.ceil((top + h) / row) + 14;
    const rowY = (n) => (n + 0.5) * row - top;
    const barY = (n) => {
      const g = Math.floor(n / 9);
      const middle = (g * 9 + 4.5 + (d.hash(((g % 997) + 997) % 997, 121) - 0.5) * 9) * row - top;
      return middle + (n - g * 9 - 4) * row * 0.34 - (h * 0.5 - middle) * 0.12;
    };
    const turned = (n) => ((n % this.ROWS) + this.ROWS) % this.ROWS;
    const picked = Math.round(rolled);
    ctx.beginPath();
    for (let n = first; n < last; n++) {
      if (this.gap(d, turned(n)) || n === picked) continue;
      const [a, b] = [rowY(n), barY(n)];
      if (Math.max(a, b) < 0 || Math.min(a, b) > h) continue;
      ctx.moveTo(listX + row * 0.2, a);
      ctx.lineTo(barX - row * 0.3, b);
    }
    ctx.strokeStyle = d.c(0, 0.42 + 0.58 * Math.min(1, hit));
    ctx.lineWidth = Math.max(0.8 / scale, row * 0.07);
    ctx.stroke();
    ctx.fillStyle = d.c(0);
    ctx.beginPath();
    for (let g = Math.floor(first / 9); g <= last / 9; g++) {
      const y = barY(g * 9 + 4);
      const n = ((g % 997) + 997) % 997;
      ctx.rect(barX, y - row * (0.4 + 1.5 * d.hash(n, 122)), row * 0.95, row * (0.8 + 2.4 * d.hash(n, 123)));
      for (let k = 0; k < 4; k++)
        ctx.rect(barX + row * 0.7 * (d.hash(n * 4 + k, 124) > 0.5 ? 1 : 0), y + (k - 1.5) * row * 1.9 + row * d.hash(n * 4 + k, 125), row * 0.9, Math.max(1 / scale, row * (0.1 + 0.6 * d.hash(n * 4 + k, 126) ** 3))); // prettier-ignore
    }
    ctx.fill();
    // the picked row: lit, a line right across, and its way to the edge
    const y = rowY(picked);
    const by = barY(picked);
    d.line(0, y + row * 0.45, listX - wide * 0.7, y + row * 0.45, 3, 0.85, (row * 0.08) / t);
    const lit = wide * (0.72 + 0.5 * hit);
    d.poly([[listX - lit, y + row * 0.5], [listX - lit + row * 0.8, y - row * 0.55], [listX, y - row * 0.55], [listX, y + row * 0.5]], 3); // prettier-ignore
    if (!this.gap(d, turned(picked))) {
      ctx.fillStyle = d.c(0);
      ctx.textAlign = 'right';
      ctx.font = `500 ${row * 1.08}px "Chakra Petch", Bahnschrift, sans-serif`;
      ctx.fillText(d.garble(this.number(d, turned(picked), 103)), listX - row * 0.9, y + row * 0.36);
      ctx.textAlign = 'left';
    }
    d.line(listX, y, barX - row * 0.3, by, 3, 1, (row * (0.12 + 0.16 * hit)) / t);
    d.fill(barX - row * 0.2, by - row * 0.45, row * 1.2, row * 0.9, 3);

    // the plates: away for the first beat of every other turn, then there at once
    const away = d.turn % 2 === 0 && d.since < Math.min(1, d.gen.every * 0.12);
    if (away) return;
    const room = listX - wide * (tight ? 1 : 1.12);
    if (room < w * 0.2) return;
    const count = d.tall || room < h * 0.75 ? 1 : Math.min(3, Math.max(1, Math.round(room / (h * 0.62))));
    const down = d.tall ? 2 : 1;
    const pad = Math.max(t * 0.6, h * 0.02);
    const pw = (room - pad * (count + 0.4)) / count;
    const ph = (h - pad * (down + 1)) / down;
    for (let i = 0; i < count * down; i++) {
      const x = pad + (i % count) * (pw + pad);
      const top_ = pad + Math.floor(i / count) * (ph + pad);
      this.specimen(d, state, x, top_, pw, ph, i);
    }
  },
  /* one plate: its frame, the picture with a grid over it, rows of numbers and of blocks under it */
  specimen(d, state, x, y, w, h, i) {
    const { t, small } = d;
    const n = d.turn * 3 + i;
    const k = small ? 0.6 : 0.46;
    const line = t * k * 1.25;
    const under = small ? line * 2.2 : line * 9;
    const head = small ? 0 : line * 1.2;
    const foot = small ? 0 : line * 3.2;
    const box = {
      x: x + t * 0.25,
      y: y + t * 0.25 + head,
      w: w - t * 0.5,
      h: h - under - head - foot - t * 0.5,
    };
    if (box.h < t || box.w < t) return;
    // the picture goes through its stages: as it is, its edges, in the accent
    const beats = (state.flow % d.gen.every) + i * 0.7;
    const stage = clamp((beats / d.gen.every) * 3.2 - 0.35, 0, 2);
    this.plate(d, state, box, { at: [n * 5.3 + d.own + state.uTime * 0.02, n * 2.1], span: 1.9, kind: n % 3, stage }); // prettier-ignore
    const { ctx } = d;
    ctx.save();
    ctx.setLineDash([t * 0.14, t * 0.14]);
    const cols = Math.max(2, Math.round(box.w / (t * 3.4)));
    const rows = Math.max(2, Math.round(box.h / (t * 3.4)));
    for (let c = 0; c <= cols; c++) d.line(box.x + (box.w * c) / cols, box.y, box.x + (box.w * c) / cols, box.y + box.h, 0, 0.5, 0.04); // prettier-ignore
    for (let r = 0; r <= rows; r++) d.line(box.x, box.y + (box.h * r) / rows, box.x + box.w, box.y + (box.h * r) / rows, 0, 0.5, 0.04); // prettier-ignore
    ctx.restore();
    d.box(x, y, w, h - under, 0, 0.95, 0.07);
    // a line reading down it
    const scan = (state.flow / 4 + i * 0.3) % 1;
    d.fill(box.x, box.y + box.h * scan, box.w, Math.max(1, t * 0.07), 3, 0.9);
    const bottom = y + h - under;
    if (!small) {
      const say = d.gen.title.toUpperCase() || 'READING HELD LAYERS';
      d.text(`${d.blink(1) ? '/\\' : '--'} ${say}`, box.x, y + t * 0.18, { k, font: 'wide', c: 0 });
      ['LAYER HELD OPEN', 'LISTENING FOR BREAKS', `KEPT ${this.number(d, n, 131, 4)} OF ${this.number(d, n, 133, 5)}`].forEach((row, j) => d.text(row, box.x, bottom - foot + j * line - t * 0.05, { k: k * 0.9, font: 'wide', c: 0 })); // prettier-ignore
    }
    d.clip(x, bottom, w, under, () => {
      const lines = small ? 0 : 4;
      const slot = Math.floor(state.flow * 2);
      const signs = Math.ceil(w / (t * k * 0.58));
      for (let r = 0; r < lines; r++) {
        // (one row is new at a time)
        const fresh = Math.floor((slot + 3 - r) / 4) * 4 + r;
        let say = '';
        for (let s = 0; s < signs; s += 6) say += this.number(d, fresh * 40 + s + i * 17, 135, 6);
        d.text(say, x, bottom + line * (0.5 + r), { k, font: 'wide', c: 0 });
      }
      for (let r = 0; r < (small ? 2 : 4); r++) {
        const move = Math.floor((slot + r) / 4);
        this.bars(
          d,
          x,
          bottom + line * (0.4 + lines + r * 1.05),
          w,
          line * 0.82,
          140 + ((move * 4 + r + i * 9) % 60) * 3
        );
      }
    });
  },

  /* ── Carapace ── */

  LIMBS: 32,
  RINGS: 44, //  round a limb this many times from its root to its tip
  ROUND: 12, //  points to a ring

  /* how it holds itself, a turn each: how far the upper and the lower limbs are lifted and curled, turned round it, and how close it is */
  POSES: [
    { lift: 0.75, curl: 2.0, low: -0.5, hook: 1.75, turn: 0.35, near: 1, y: 0 },
    { lift: 1.25, curl: 2.7, low: 0.1, hook: 2.3, turn: -0.5, near: 1.25, y: -0.1 },
    { lift: 0.35, curl: 1.1, low: -0.9, hook: 1.1, turn: 0.1, near: 0.9, y: 0.1 },
    { lift: 0.95, curl: 1.6, low: -0.2, hook: 2.0, turn: 0.75, near: 1.75, y: -0.45 },
  ],

  /* every limb now → four numbers each: a (root, length), b (way it sets out, how far it curls), c (way it curls to,
     thickness), e (joints, its place in noise, how lit, 0) */
  limbs(d, state) {
    const t = state.uTime;
    const pose = (turn) => this.POSES[(turn + Math.floor(d.own)) % this.POSES.length];
    const [old, now] = [pose(d.turn + 3), pose(d.turn)];
    const e = clamp(d.since / 1.1, 0, 1);
    const k = e * e * (3 - 2 * e);
    const p = Object.fromEntries(Object.keys(now).map((key) => [key, old[key] + (now[key] - old[key]) * k]));
    const amount = d.gen.amount;
    const out = { uA: [], uB: [], uC: [], uE: [] };
    const yaw = p.turn + 0.28 * Math.sin(t * 0.21) + (this.struck(state, 'mid', 0.25) * 0.12 * amount * (state.hits.mid[0] % 2 ? 1 : -1)); // prettier-ignore
    const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
    const [cp, sp] = [Math.cos(0.12), Math.sin(0.12)];
    const round = ([x, y, z]) => {
      const [x1, z1] = [x * cy + z * sy, z * cy - x * sy];
      return [x1, y * cp - z1 * sp, y * sp + z1 * cp];
    };
    const add = (root, way, bend, length, curl, thick, joints, light) => {
      const n = out.uA.length / 4;
      out.uA.push(...round(root), length);
      out.uB.push(...round(way), curl);
      out.uC.push(...round(bend), thick);
      out.uE.push(joints, d.hash(n, 151) * 40, light, 0);
    };
    /* a limb in an upright plane turned `about` round the body, setting out at angle `up`, curling down (-1) or up (1) */
    const limb = (y, about, up, curl, length, thick, joints, way, light) => {
      const [ca, sa] = [Math.cos(about), Math.sin(about)];
      const [cu, su] = [Math.cos(up), Math.sin(up)];
      add([ca * 0.09, y, sa * 0.09], [ca * cu, su, sa * cu], [-ca * su * way, cu * way, -sa * su * way], length, curl, thick, joints, light); // prettier-ignore
    };
    const breath = Math.sin(t * 0.8);
    add([0, 1.75, 0], [0, -1, 0], [0, 0, 1], 3.5, 0.14 + 0.05 * breath, 0.17, 11, 1);
    add([0.05, 1.2, -0.12], [0, -1, 0], [1, 0, 0], 2.5, -0.5, 0.11, 7, 0.5);
    const strike = (n, of) => this.struck(state, 'bass', 0.17, (n / of) * 0.12) * amount;
    for (let i = 0; i < 16; i++) {
      const side = i % 2 ? 1 : -1;
      const n = i >> 1;
      const about = (side > 0 ? 0 : Math.PI) + (d.hash(i, 152) - 0.5) * 2.1;
      const drift = 0.09 * Math.sin(t * (0.5 + 0.4 * d.hash(i, 153)) + i * 2);
      const hit = strike(n, 8);
      const up = p.lift + 0.35 - n * 0.17 + drift + hit * 0.35;
      limb(1.35 - n * 0.17, about, up, p.curl * (0.8 + 0.4 * d.hash(i, 154)) - hit * 0.9 + drift, 2.75 - n * 0.13, 0.105 + 0.03 * d.hash(i, 155), 5 + (i % 3), -1, 1); // prettier-ignore
    }
    for (let i = 0; i < 10; i++) {
      const side = i % 2 ? 1 : -1;
      const n = i >> 1;
      const about = (side > 0 ? 0 : Math.PI) + (d.hash(i, 156) - 0.5) * 1.9;
      const drift = 0.08 * Math.sin(t * (0.45 + 0.4 * d.hash(i, 157)) + i * 3);
      const hit = strike(4 - n, 5);
      limb(-1.35 + n * 0.16, about, p.low + n * 0.12 + drift - hit * 0.25, p.hook * (0.8 + 0.4 * d.hash(i, 158)) - hit * 0.7, 2.2 - n * 0.12, 0.085, 4 + (i % 3), 1, 1); // prettier-ignore
    }
    // pods on threads
    for (let i = 0; i < 4; i++) {
      const about = i * 1.7 + 0.6;
      const y = 0.75 - i * 0.42 + 0.03 * Math.sin(t * 1.3 + i);
      add([Math.cos(about) * 0.34, y, Math.sin(about) * 0.34], [0, -1, 0], [1, 0, 0], 0.42 + 0.2 * d.hash(i, 159), 0.1, 0.13, 1, 1.3); // prettier-ignore
    }
    return { limbs: out, pose: p };
  },
  tubes: null, // { gl, buffer, index, count }: every limb's points: [limb, along, round]
  mesh(gl) {
    if (this.tubes && this.tubes.gl === gl) return this.tubes;
    const [points, index] = [[], []];
    const across = this.ROUND + 1;
    for (let limb = 0; limb < this.LIMBS; limb++) {
      const first = points.length / 3;
      for (let i = 0; i <= this.RINGS; i++)
        for (let k = 0; k < across; k++) points.push(limb, i / this.RINGS, k / this.ROUND);
      for (let i = 0; i < this.RINGS; i++)
        for (let k = 0; k < this.ROUND; k++) {
          const a = first + i * across + k;
          index.push(a, a + 1, a + across, a + 1, a + across + 1, a + across);
        }
    }
    const buffer = GenStatues.buffer(gl, new Float32Array(points));
    const its = GenStatues.buffer(gl, new Uint16Array(index), gl.ELEMENT_ARRAY_BUFFER);
    return (this.tubes = { gl, buffer, index: its, count: index.length });
  },
  /* the mirrored code, as high as the picture and starting over: light only, on the card */
  script(gl, d, w, h) {
    const key = ['script', w, h, d.own, d.gen.zoom, d.gen.density, GenScreens.font].join();
    return GenStatues.thing(gl, key, () => {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff';
      const row = h / Math.round(h / clamp((h / (d.small ? 46 : 120)) * (0.55 + d.gen.zoom), 3, 60));
      ctx.font = `${row * 0.95}px "JetBrains Mono", Consolas, monospace`;
      const wide = Math.min(w * 0.46, h * 0.95);
      const count = Math.round(h / row);
      for (const side of [1, -1]) {
        ctx.setTransform(side, 0, 0, 1, w / 2 + side * h * 0.06, 0);
        this.lines(d, ctx, 0, 0, wide, count * row, row, 9);
      }
      const texture = Generators.texture(gl, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, canvas);
      return { texture, row: row / h };
    });
  },
  carapace(d, state) {
    const { w, h } = d;
    const box = { x: 0, y: 0, w, h };
    const gl = Generators.setup();
    const body = gl && GenShapes.program(gl, 'scanBody', !Cameras.live);
    if (gl && !body && !GenShapes.failed('scanBody')) d.late = true;
    if (!body) return;
    this.card(d, 'scanLimbs', box, (_, made, pw, ph) => {
      const { limbs, pose } = this.limbs(d, state);
      const text = this.script(gl, d, pw, ph);
      // drawn larger and brought down: smooth edges (fewer when the preview is behind)
      const times = Math.min(Cameras.live && Preview.power > 1 ? 1 : 2, Math.sqrt(5e6 / (pw * ph)));
      const [sw, sh] = [Math.max(1, Math.round(pw * times)), Math.max(1, Math.round(ph * times))];
      const mesh = this.mesh(gl);
      const picture = GenStatues.picture(gl, 'carapace', sw, sh, { deep: true });
      gl.bindFramebuffer(gl.FRAMEBUFFER, picture.frame);
      gl.viewport(0, 0, sw, sh);
      gl.useProgram(made.p);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      GenStatues.points(gl, mesh.buffer, 12, [[1, gl.FLOAT, 0], [2, gl.FLOAT, 4]]); // prettier-ignore
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.index);
      for (const [name, list] of Object.entries(limbs))
        if (made.u[name] != null) gl.uniform4fv(made.u[name], list);
      const hit = this.struck(state, 'bass', 0.2) * d.gen.amount;
      // (a wide picture sees more to the sides, a tall one must hold it all)
      const lens = 1.8 * pose.near * Math.min(1, (w / h) * 1.15) * (1 + 0.05 * hit);
      GenStatues.set(gl, made, {
        uLens: [(lens * h) / w, lens],
        uMove: [0, pose.y, 4.6],
        uGlint: state.silent ? 0.9 : 0.6 + 0.9 * state.uHigh + 0.8 * hit,
        uRun: (state.flow / 4) % 1,
        uTime: state.uTime % 600,
      });
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.DEPTH_TEST);
      this.onto(gl, body, pw, ph);
      Generators.wholePicture(gl);
      GenStatues.look(gl, body, 'uText', 1, text.texture);
      GenStatues.look(gl, body, 'uPicture', 0, picture.texture);
      // the code climbs a few rows a beat
      const n = Math.floor(state.flow);
      const climbed = (n + this.ease(clamp((state.flow - n) * 1.6, 0, 1))) * 3 * text.row;
      GenStatues.set(gl, body, {
        ...this.colours(d),
        uDim: [pw, ph],
        uPixel: [1 / sw, 1 / sh],
        uClimbed: climbed % 1,
        uLit: 0.5 + 0.35 * (state.silent ? 0.4 : state.uMid),
        uBeat: this.struck(state, 'mid', 0.2) * d.gen.amount,
        uSeed: state.uSeed % 97,
      });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      GenStatues.tidy(gl);
    });
    if (!d.gen.title || d.small) return;
    d.text(d.gen.title.toUpperCase(), w / 2, h - d.t * 2, {
      font: 'wide',
      c: 0,
      align: 'center',
      space: 0.3,
    });
  },
  ease: (x) => 1 - (1 - x) ** 3,
};

for (const name of Object.keys(GenScans.NEEDS))
  GenScreens.DESKS[name] = (d, state) => {
    d.ctx.imageSmoothingQuality = 'medium'; // (the glow leaves it so: the first drawing like all others)
    // (nothing past the edge: the canvas may be bigger than this cell, and the glow would bring it back in)
    d.clip(0, 0, d.w, d.h, () => GenScans[name](d, state));
  };
