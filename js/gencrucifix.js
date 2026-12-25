/* gencrucifix.js: the live sources' Crucifix style: a flat, spooky crucifix for a cross of screens, in four designs.
 *   engraved  an old woodcut: lines that swell with the light, red thorns and blood
 *   xray      his skeleton glowing through the body, nails in hands and feet
 *   moon      coarse dots before a huge moon, torn sideways by the hits
 *   eyes      a body of level lines with eyes opening all over it
 *
 * Defines: GEN_CRUCIFIXES, GEN_CRUCIFIX_SOUND, GEN_CRUCIFIX_DEFAULTS, GenCrucifix (and adds its ready-made looks to GEN_LOOKS; the
 *          shaders are in gencrucifixshaders.js, the figure in statues/crucifix.js)
 *
 * It fits the screens of the wall its picture is for (GenWeave.wall). On a cross, each screen shows its own part
 * whatever the gaps: the sign, the hands, the head, then down the body to the feet (`parts`), so nothing that matters is
 * ever behind a bezel. On any other wall, and in a cell by itself, it is one whole figure.
 *
 * What the sound does, each by a setting that says which (GEN_SOURCES):
 *   haloOn   light: the rays, the bones, the sky and the lines flare
 *   woundOn  blood runs; the X-ray's nails burn; the eyes tear open
 *   jerkOn   torn rows and trembling lines; the eyes look somewhere else
 * All of it is a function of the latest hits' ages and the time, so a render matches the preview.
 *
 * Two measures: the figure's (x -1..1, y up, 0 at the feet, the arms at ARMS) and the paper's, in which everything
 * else is drawn: a screen is 3 high, y down, the arms at 7.2. A screen has a piece of paper and shows a piece of the figure on it.
 */
'use strict';

/* the order is the pattern number: add new ones at the end */
const GEN_CRUCIFIXES = {
  engraved: 'Engraved',
  xray: 'X-ray',
  moon: 'Dithered moon',
  eyes: 'The eyes open',
};
const GEN_CRUCIFIX_SOUND = {
  haloOn: 'Flares on',
  woundOn: 'Bleeds on',
  jerkOn: 'Jerks on',
};
const GEN_CRUCIFIX_DEFAULTS = {
  crucifix: 'xray', // a GEN_CRUCIFIXES name, or 'auto'
  haloOn: 'bass',
  woundOn: 'mid',
  jerkOn: 'high',
};
Object.assign(GEN_LOOK_BASE, GEN_CRUCIFIX_DEFAULTS);

Object.assign(
  GEN_LOOKS,
  Object.fromEntries(
    [
      ['engraved', 'Crucifix, engraved', '#ede6d1', '#d9170d', '#000000'],
      ['xray', 'Crucifix, X-ray', '#5fe4ff', '#ffffff', '#010508'],
      ['moon', 'Crucifix, dithered moon', '#ffe6cc', '#e6120a', '#000000'],
      ['eyes', 'Crucifix, the eyes open', '#ff2412', '#ffd0b4', '#000000'],
    ].map(([crucifix, label, colour, colour2, back]) => [
      `crucifix${crucifix}`,
      [label, { style: 'crucifix', crucifix, palette: 'two', colour, colour2, back }],
    ])
  )
);

const GenCrucifix = {
  FILE: 'crucifix', // (statues/crucifix.js)
  ARMS: 1.5185, //  how high the arms are, in the figure's measure…
  BEAM: 7.2, //     …and on the paper
  SCALE: 7.2, //    paper to a figure's unit, where nothing is stretched

  normalise(out, pick) {
    if (out.crucifix !== 'auto') out.crucifix = pick(out.crucifix, GEN_CRUCIFIXES, 'xray');
    for (const key of Object.keys(GEN_CRUCIFIX_SOUND)) out[key] = pick(out[key], GEN_SOURCES, 'off');
  },

  /* ── what the style adds to Generators.state ── */

  state(gen, project, now, beat, vary, u) {
    const hits = (source, count, within = 12) =>
      source === 'off' || u.silent
        ? []
        : Generators.recent(project, now, source, beat, count, within).map(({ index, since }) => ({
            index: (index + vary.beats) % 9973,
            since,
          }));
    const strong = u.silent ? 0 : gen.punch / 0.6;
    const [flare] = hits(gen.haloOn, 1);
    const [jerk] = hits(gen.jerkOn, 1);
    const wounds = hits(gen.woundOn, 8);
    // each hit tears them open in a moment, and they close slowly; many together never go past 1
    const torn = wounds.reduce(
      (sum, { since }) => sum + Math.min(1, since / 0.12) * Math.exp(-Math.max(0, since - 0.12) / 1.4),
      0
    );
    u.uHalo = flare ? Math.exp(-flare.since / 0.16) * Math.min(1.5, strong) : 0;
    u.uJerk = jerk ? Math.exp(-jerk.since / 0.13) * Math.min(1.5, strong) : 0;
    u.uJerks = jerk ? jerk.index : 0;
    u.uWound = (1 - Math.exp(-1.4 * torn)) * Math.min(1, strong);
    // (the angels' eyes: EYES)
    u.uJump = jerk ? jerk.index : 0;
    u.uJumped = jerk ? jerk.since : 9;
    u.uStare = wounds.length && strong > 0 ? wounds[0].since : 9;
    u.wall = GenWeave.wall ? GenWeave.wall.key : ''; // (decides the picture: Generators.drawn)
  },

  /* ── the paper ── */

  /* A cross? → which screen is what, or null. screens: { cx, cy, w, h } each. It has a row of three with one or more above or
     none, and two or more below the middle one, and no others. → [[screen, 'head' | 'left' | 'right' | 'above' | 'below', nth]] */
  cross(screens) {
    const rows = [];
    for (const s of [...screens].sort((a, b) => a.cy - b.cy)) {
      const row = rows.at(-1);
      if (row && s.cy - row[0].cy < 0.5 * row[0].h) row.push(s);
      else rows.push([s]);
    }
    const arms = rows.findIndex((row) => row.length === 3);
    if (arms < 0 || rows.length - arms < 3 || rows.some((row, i) => i !== arms && row.length > 1))
      return null;
    const [left, head, right] = rows[arms].sort((a, b) => a.cx - b.cx);
    if (rows.some((row) => row.length === 1 && Math.abs(row[0].cx - head.cx) > 0.5 * head.w)) return null;
    return [
      [left, 'left', 0],
      [head, 'head', 0],
      [right, 'right', 0],
      ...rows.slice(0, arms).map(([s], i) => [s, 'above', arms - i]),
      ...rows.slice(arms + 1).map(([s], i, all) => [s, 'below', i + 1, all.length]),
    ];
  },

  APART: 5.55, // from one screen's paper to the next one's below, on a cross

  /* The pieces a picture w × h is drawn in → { alone, pieces: [{ x, y, w, h: its place in pixels from the top left, unit: pixels a
     unit of paper, at: the paper's place of its corner, show: [x, y, x a unit, y a unit] the figure's there }] } */
  parts(w, h) {
    const { SCALE, ARMS, BEAM } = this;
    const screens = GenWeave.wall
      ? GenWeave.wall.screens.map(([x, y, sw, sh]) => ({
          x: x * w,
          y: y * h,
          w: sw * w,
          h: sh * h,
          cx: (x + sw / 2) * w,
          cy: (y + sh / 2) * h,
        }))
      : [];
    const cross = this.cross(screens);
    if (!cross) {
      // the whole of it: 16.6 high and 15 wide
      const unit = Math.min(h / 16.6, w / 15);
      const at = [-w / 2 / unit, 2.1 - (h / unit - 16.6) / 2];
      const show = [at[0] / SCALE, ARMS - (at[1] - BEAM) / SCALE, 1 / SCALE, 1 / SCALE];
      return { alone: true, pieces: [{ x: 0, y: 0, w, h, unit, at, show }] };
    }
    const pieces = cross.map(([s, part, nth, of]) => {
      const unit = Math.min(s.w / 4, s.h / 3);
      const [half, tall] = [s.w / unit / 2, s.h / unit / 2];
      const row = BEAM - 0.15 + { above: -nth, below: nth }[part] * this.APART || BEAM - 0.15;
      const side = { left: -1, right: 1 }[part] || 0;
      const middle = [side * (2 * half + 2), row];
      // the middle of what it shows, and how much of the figure a unit is
      let [x, y, across, down] = [0, 1.5395, 1 / SCALE, 1 / SCALE];
      if (side) [x, across] = [side * 0.82, 1 / 9];
      else if (part === 'head') x = -0.06;
      else if (part === 'above') y += (nth * this.APART) / SCALE;
      else {
        down = 0.1;
        const [chest, feet] = [1.085, 0.139];
        y = of === 3 ? [chest, 0.6, feet][nth - 1] : chest + ((feet - chest) * (nth - 1)) / (of - 1);
        if (nth === of) down = 0.087;
      }
      return {
        part,
        x: s.x,
        y: s.y,
        w: s.w,
        h: s.h,
        unit,
        at: [middle[0] - half, middle[1] - tall],
        show: [x - half * across, y + tall * down, across, down],
      };
    });
    return { alone: false, pieces };
  },

  /* a place of the figure → on the paper (of the piece that shows it, or the nearest) and the size of things there */
  place({ pieces }, [x, y]) {
    let [best, off] = [null, Infinity];
    for (const piece of pieces) {
      const p = [(x - piece.show[0]) / piece.show[2], (piece.show[1] - y) / piece.show[3]];
      const [w, h] = [piece.w / piece.unit, piece.h / piece.unit];
      const far = Math.max(0, -p[0], p[0] - w) + Math.max(0, -p[1], p[1] - h);
      if (far >= off) continue;
      [best, off] = [[p[0] + piece.at[0], p[1] + piece.at[1], piece.show[3] * this.SCALE], far];
    }
    return best;
  },

  /* where on the figure: the wounds [place, how wide, how far it runs] */
  WOUNDS: [
    [[-0.823, 1.545], 0.42, 2.6],
    [[0.823, 1.545], 0.42, 2.6],
    [[-0.143, 1.63], 0.62, 1.9],
    [[0.072, 1.145], 0.3, 2.4],
    [[0.02, 0.157], 0.45, 2],
  ],
  /* …and the eyes [place, half its width]; the first is above him, two are in the dark beside the arms */
  EYES: [
    [[0, 0], 1.45],
    [[-0.82, 1.558], 0.55],
    [[0.82, 1.558], 0.55],
    [[-0.025, 1.14], 0.95],
    [[-0.72, 1.41], 0.32],
    [[0.725, 1.68], 0.28],
    [[-0.1, 0.64], 0.5],
    [[0.075, 0.685], 0.4],
    [[0.005, 0.545], 0.36],
    [[0.02, 0.17], 0.42],
    [[0.128, 1.47], 0.3],
    [[-0.09, 1.01], 0.28],
    [[-0.16, 1.683], 0.4],
  ],

  /* ── the figure ── */

  figure: null, // { gl, …its textures }
  pictures: null, // { face, form }: Images
  loading: null,
  failed: false,

  ready() {
    if (this.pictures || this.failed) return Promise.resolve();
    const picture = async (kind, data) => {
      const image = new Image();
      image.src = `data:image/${kind};base64,${data}`;
      await image.decode();
      return image;
    };
    return (this.loading ||= Statues.file(this.FILE)
      .then(async ({ face, form }) => {
        this.pictures = { face: await picture('webp', face), form: await picture('png', form) };
      })
      .catch((error) => {
        this.failed = true;
        Diagnostics.note('statue missing');
        console.warn('No crucifix:', error);
      })
      .finally(() => (Preview.dirty = true)));
  },
  /* is it there? Asks for it if not. */
  has() {
    if (!this.pictures) this.ready();
    return !!this.pictures;
  },

  /* a canvas drawn in the figure's measure */
  sheet(size) {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.setTransform(size / 2, 0, 0, -size / 2.1, size / 2, (size * 2.05) / 2.1);
    ctx.lineCap = ctx.lineJoin = 'round';
    return ctx;
  },

  /* his bones, each a line with knobs at its ends; the second number of `ink` is how bright */
  bones() {
    const ctx = this.sheet(2048);
    const ink = (v) => (ctx.strokeStyle = ctx.fillStyle = `rgb(${v}, ${v}, ${v})`);
    const oval = (x, y, w, h, v, a = 0) => {
      ink(v);
      ctx.beginPath();
      ctx.ellipse(x, y, w, h, a, 0, 7);
      ctx.fill();
    };
    const box = (x, y, w, h, r, v) => {
      ink(v);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fill();
    };
    const bone = (from, to, wide, v, knob = 1.7) => {
      ink(v);
      ctx.lineWidth = wide;
      ctx.beginPath();
      ctx.moveTo(...from);
      ctx.lineTo(...to);
      ctx.stroke();
      const r = (wide * knob) / 2.6;
      for (const [x, y] of [from, to]) for (const s of [-1, 1]) oval(x + s * wide * 0.32, y, r, r, v);
    };
    const curve = (from, by, to, wide, v) => {
      ink(v);
      ctx.lineWidth = wide;
      ctx.beginPath();
      ctx.moveTo(...from);
      ctx.quadraticCurveTo(...by, ...to);
      ctx.stroke();
    };
    const spine = (s) => [0.02 * Math.sin(s * 3) - 0.035 * s - 0.42 * Math.max(0, 0.12 - s), 1.5 - s * 0.52];

    // the ribs, the spine, the breastbone
    for (let i = 0; i < 10; i++) {
      const [x, y] = spine(0.08 + i * 0.066);
      const w = 0.1 + 0.05 * Math.sin(((i + 1.4) / 10) * Math.PI) - 0.02 * Math.max(0, i - 7);
      for (const k of [-1, 1]) {
        const out = [x + k * w, y - 0.055];
        curve([x, y], [x + k * w * 1.25, y + 0.035], out, 0.011, 130);
        if (i < 8)
          curve(out, [x + k * w * 0.7, y - 0.12], [x + k * 0.02, y - 0.075 + 0.03 * Math.max(0, i - 5)], 0.015, 225); // prettier-ignore
      }
    }
    for (let i = 0; i < 20; i++) {
      const [x, y] = spine(i / 19);
      box(x - 0.021 - i * 0.0006, y - 0.009, 0.042 + i * 0.0012, 0.019, 0.005, 215);
      oval(x, y - 0.002, 0.036, 0.005, 150);
    }
    box(-0.014, 1.2, 0.024, 0.2, 0.01, 205);

    // collar bone and shoulder blade, the arm, the wrist, five fingers; the hip
    const FINGERS = [
      [1.62, 1.64, 1.645],
      [1.604, 1.612, 1.612],
      [1.588, 1.585, 1.582],
      [1.572, 1.556, 1.55],
      [1.558, 1.53, 1.52],
    ];
    for (const k of [-1, 1]) {
      curve([k * 0.01, 1.42], [k * 0.09, 1.47], [k * 0.19, 1.535], 0.017, 225);
      curve([k * 0.1, 1.5], [k * 0.2, 1.47], [k * 0.15, 1.34], 0.02, 100);
      bone([k * 0.21, 1.535], [k * 0.46, 1.555], 0.027, 225);
      bone([k * 0.475, 1.563], [k * 0.71, 1.59], 0.018, 220);
      bone([k * 0.475, 1.545], [k * 0.71, 1.566], 0.014, 190);
      for (let i = 0; i < 6; i++)
        oval(k * (0.733 + 0.013 * (i % 2)), 1.6 - 0.016 * Math.floor(i / 2), 0.009, 0.009, 200);
      FINGERS.forEach(([a, b, c], i) => {
        const little = i === 4;
        bone([k * 0.758, a], [k * 0.81, b], 0.0095, 225, 1.5);
        bone([k * 0.82, b], [k * (little ? 0.842 : 0.862), c], 0.008, 215, 1.5);
        if (i) bone([k * 0.872, c], [k * (little ? 0.92 : 0.95), c - 0.028], 0.007, 200, 1.4);
      });
      oval(-0.04 + k * 0.062, 0.94, 0.06, 0.075, 75, k * -0.5);
      ink(215);
      ctx.lineWidth = 0.014;
      ctx.stroke();
      oval(-0.04 + k * 0.036, 0.868, 0.02, 0.026, 20);
      ink(190);
      ctx.lineWidth = 0.009;
      ctx.stroke();
    }

    // the legs and the feet, one over the other
    bone([-0.135, 0.9], [-0.19, 0.585], 0.03, 225, 2);
    bone([0.055, 0.9], [-0.045, 0.565], 0.03, 225, 2);
    oval(-0.195, 0.57, 0.02, 0.02, 235);
    oval(-0.05, 0.55, 0.02, 0.02, 235);
    bone([-0.185, 0.54], [0, 0.17], 0.025, 225, 1.9);
    bone([-0.205, 0.53], [-0.022, 0.17], 0.011, 170);
    bone([-0.05, 0.52], [0.055, 0.17], 0.024, 200, 1.9);
    bone([-0.032, 0.52], [0.075, 0.18], 0.01, 150);
    for (let i = 0; i < 5; i++) {
      bone([-0.005 + i * 0.011, 0.135], [0.005 + i * 0.019, 0.065], 0.009, 225, 1.5);
      bone([0.007 + i * 0.019, 0.055], [0.01 + i * 0.02, 0.034 + i * 0.003], 0.008, 205, 1.4);
    }

    // the skull, leaning like his head
    ctx.translate(-0.135, 1.625);
    ctx.rotate(0.2);
    ctx.scale(1.14, 1.14);
    oval(0, 0.03, 0.083, 0.082, 205);
    box(-0.05, -0.1, 0.1, 0.09, 0.03, 195);
    oval(0, -0.115, 0.036, 0.03, 190);
    oval(-0.032, -0.012, 0.023, 0.021, 8, 0.2);
    oval(0.032, -0.012, 0.023, 0.021, 8, -0.2);
    ctx.beginPath();
    ctx.moveTo(0, -0.035);
    ctx.lineTo(-0.012, -0.062);
    ctx.lineTo(0.012, -0.062);
    ctx.fill();
    ctx.fillRect(-0.034, -0.092, 0.068, 0.004);
    for (let i = -4; i <= 4; i++) ctx.fillRect(i * 0.0078 - 0.0009, -0.107, 0.0018, 0.031);
    return ctx.canvas;
  },

  /* a picture again, small and out of focus */
  soft(canvas) {
    const small = new OffscreenCanvas(256, 256);
    const ctx = small.getContext('2d');
    ctx.filter = 'blur(2px)';
    ctx.drawImage(canvas, 0, 0, 256, 256);
    return small;
  },

  sign() {
    const canvas = new OffscreenCanvas(1024, 512);
    const ctx = canvas.getContext('2d');
    ctx.scale(1, 512 / 608);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 1024, 608);
    ctx.strokeStyle = ctx.fillStyle = '#fff';
    ctx.lineWidth = 18;
    ctx.strokeRect(30, 30, 964, 548);
    ctx.lineWidth = 6;
    ctx.strokeRect(58, 58, 908, 492);
    ctx.font = 'bold 380px "Times New Roman", "Liberation Serif", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('INRI', 512, 325, 820);
    return canvas;
  },

  /* everything on the graphics card, made once a context */
  textures(gl) {
    if (this.figure && this.figure.gl === gl) return this.figure;
    const made = (source, exact) => {
      const texture = Generators.texture(gl, exact ? gl.NEAREST : gl.LINEAR);
      const flipped = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipped);
      if (!exact) {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      }
      return texture;
    };
    const bones = this.bones();
    this.figure = {
      gl,
      uFace: made(this.pictures.face),
      uForm: made(this.pictures.form, true),
      uBones: made(bones),
      uSoft: made(this.soft(bones)),
      uSign: made(this.sign()),
    };
    return this.figure;
  },

  /* ── into the shader ── */

  /* how many of the whole picture's pixels are on a screen (Generators.paintPicture: the rest aren't drawn) */
  share() {
    if (!GenWeave.wall) return 1;
    return Math.max(
      0.05,
      Math.min(
        1,
        GenWeave.wall.screens.reduce((sum, s) => sum + s[2] * s[3], 0)
      )
    );
  },

  /* Draw it, cols × rows pixels of a picture w × h, a piece at a time (Generators.drawShape has set the rest); `characters`:
     one value each for the glyph pass */
  draw(gl, u, gen, cols, rows, w, h, characters) {
    const paper = this.parts(w, h);
    const { alone, pieces } = paper;
    const figure = this.textures(gl);
    ['uFace', 'uForm', 'uBones', 'uSoft', 'uSign'].forEach((name, i) => {
      if (u[name] == null) return;
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, figure[name]);
      gl.uniform1i(u[name], i);
    });
    gl.activeTexture(gl.TEXTURE0);

    const head = this.place(paper, [-0.143, 1.588]);
    const sign = pieces.find(({ part }) => part === 'above');
    const board = sign
      ? [sign.at[0] + sign.w / sign.unit / 2, sign.at[1] + sign.h / sign.unit / 2, 1]
      : [0, alone ? 3.4 : -99, 0.8];
    const wounds = this.WOUNDS.map(([at, wide, reach]) => [
      ...this.place(paper, at).slice(0, 2),
      wide,
      reach,
    ]);
    const eyes = this.EYES.map(([at, size], i) => {
      const [x, y, scale] = i ? this.place(paper, at) : [...board.slice(0, 2), alone ? 0.75 : 1];
      return [x, y, size * scale, i];
    });
    gl.uniform2f(u.uHead, head[0], head[1]);
    gl.uniform3f(u.uBoard, ...board);
    gl.uniform4fv(u.uWounds, wounds.flat());
    if (u.uEyes) gl.uniform4fv(u.uEyes, eyes.flat());
    // finer or coarser lines and dots; the whole figure in one picture has them twice as far apart
    const fine = (0.55 + 0.9 * gen.density) * (alone ? 0.5 : 1);
    Generators.set(gl, u, { uFine: fine, uTop: alone ? 2.7 : 0.9 });

    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, cols, rows);
    gl.clearColor(...(characters ? [0, 0, 0, 0] : [...GenShapes.rgb(gen.back), 1]));
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const { x, y, w: pw, h: ph, unit, at, show } of pieces) {
      const [left, right] = [x, x + pw].map((v) => Math.round((v / w) * cols));
      const [low, high] = [h - y - ph, h - y].map((v) => Math.round((v / h) * rows));
      if (right <= left || high <= low) continue;
      gl.scissor(left, low, right - left, high - low);
      gl.uniform2f(u.uFrom, (left / cols) * w, (high / rows) * h);
      gl.uniform2f(u.uAt, ...at);
      gl.uniform4f(u.uShow, ...show);
      // the dither's dots: whole pixels
      const pixel = h / rows;
      const dot = Math.max(1, Math.round((0.052 / fine) * (unit / pixel))) * pixel;
      Generators.set(gl, u, { uUnit: unit, uDot: dot / unit, uFinest: (show[3] * pixel) / unit });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
  },
};
