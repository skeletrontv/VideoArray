/* genstatues.js: the live sources' Statues style: scanned sculptures turning in the light, parts of them in blocks,
 * wireframe, level lines or characters that jump to the sound.
 *
 * Defines: GEN_STATUES, GEN_STATUE_PARTS, GEN_STATUE_WAYS, GEN_STATUE_STONES, GEN_STATUE_DETAILS, GEN_STATUE_SOUND,
 *          GEN_STATUE_DEFAULTS, GenStatues (and adds its ready-made looks to GEN_LOOKS; the shaders are in
 *          genstatueshaders.js, the scans in statues.js)
 *
 * It is played by the sound's hits, each by a setting that says which (GEN_SOURCES):
 *   burstOn  the blocks are thrown out of the stone, wings beat, a halo swells
 *   flareOn  the wires, lines and characters flare up
 *   jumpOn   the parts jump somewhere else on the statue (else they wander by themselves)
 *   snapOn   the statue turns a notch
 * All of it is a function of the latest hits' ages and the time, so a render matches the preview. With nothing to listen
 * to it turns and the parts wander; nothing jumps.
 *
 * It is the one style that draws triangles. `scene` draws a picture of its own (a colour and a depth buffer), then
 * Generators.drawShape lays the `statue` shader over it like any other shape's. How much work that is, is Detail:
 * how many triangles, whether they cast shadows, how fine the marble, how smooth the edges (LEVELS). Auto goes by how
 * tall the statue is on the screen, and lower while Quality Auto has taken steps. What changes the look (how big the blocks
 * are, how close the wires) is never Detail's business.
 */
'use strict';

/* the order is the pattern number: add new ones at the end */
const GEN_STATUES = {
  mary: 'Mary',
  shepherd: 'Shepherd',
  altar: 'Altar: Anne, Mary, Jesus',
  eve: 'Eve',
  satan: 'Satan',
  gathering: 'All together',
};
/* what a part can be made of; the order is the shaders' uPart */
const GEN_STATUE_PARTS = {
  none: 'Stone',
  wire: 'Wireframe',
  blocks: 'Blocks',
  lines: 'Level lines',
  chars: 'Characters',
};
const GEN_STATUE_WAYS = { up: 'Up', down: 'Down', stay: 'Stay' };
/* name → [label, how much of the colour, how much of its veins, their colour, metal] */
const GEN_STATUE_STONES = {
  marble: ['White marble', 0.86, 0.7, [0.36, 0.38, 0.42], 0],
  dark: ['Black marble', 0.045, 0.85, [0.42, 0.4, 0.37], 0],
  bronze: ['Bronze', 0.3, 0, [0, 0, 0], 1],
  plaster: ['Plaster', 0.9, 0, [0, 0, 0], 0],
};
const GEN_STATUE_DETAILS = { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High', full: 'Full' };
/* what the sound does, each by a GEN_SOURCES name */
const GEN_STATUE_SOUND = {
  burstOn: 'Bursts on',
  flareOn: 'Flares on',
  jumpOn: 'Parts jump on',
  snapOn: 'Turns on',
};

const GEN_STATUE_DEFAULTS = {
  statue: 'mary', //    a GEN_STATUES name, or 'auto'
  partA: 'blocks', //   GEN_STATUE_PARTS names
  partB: 'wire',
  wander: 'up', //      where the parts go by themselves: a GEN_STATUE_WAYS name
  stone: 'marble', //   a GEN_STATUE_STONES name
  worn: true, //        a halo, wings, horns
  floor: true, //       the ground it stands on
  detail: 'auto', //    a GEN_STATUE_DETAILS name
  burstOn: 'bass',
  flareOn: 'high',
  jumpOn: 'off',
  snapOn: 'off',
};

Object.assign(
  GEN_LOOKS,
  Object.fromEntries(
    Object.entries({
      marymarble: ['Mary, gold', { glow: 0.45 }],
      shepherd: [
        'Shepherd, lines',
        { statue: 'shepherd', partA: 'lines', partB: 'chars', colour2: '#6dffa0', flareOn: 'mid' },
      ],
      altar: ['Altar, gold blocks', { statue: 'altar', partB: 'lines', amount: 0.3, density: 0.8 }],
      evemarble: [
        'Eve, wireframe',
        {
          statue: 'eve',
          partA: 'wire',
          partB: 'chars',
          colour2: '#8fdcff',
          burstOn: 'high',
          flareOn: 'bass',
        },
      ],
      satan: ['Satan, red', { statue: 'satan', colour2: '#ff3a22', glow: 0.4 }],
      gathering: [
        'All together',
        { statue: 'gathering', palette: 'phosphor', partA: 'auto', partB: 'auto', jumpOn: 'mid' },
      ],
      satandark: [
        'Satan, black marble',
        {
          statue: 'satan',
          stone: 'dark',
          colour2: '#ffb030',
          partA: 'wire',
          partB: 'none',
          colour: '#ffffff',
        },
      ],
      marybronze: [
        'Mary, bronze',
        { stone: 'bronze', colour: '#d89a5a', colour2: '#7dffd0', partA: 'lines', partB: 'blocks' },
      ],
      eveascii: [
        'Eve in characters',
        {
          statue: 'eve',
          finish: 'ascii',
          chars: 'classic',
          rows: 80,
          partA: 'wire',
          partB: 'none',
          colour2: '#ff3a22',
        },
      ],
    }).map(([key, [label, more]]) => [
      key,
      [
        label,
        {
          style: 'statues',
          palette: 'two',
          colour: '#f2eee6',
          colour2: '#ffc861',
          amount: 0.45,
          ...GEN_STATUE_DEFAULTS,
          ...more,
        },
      ],
    ])
  )
);

const GenStatues = {
  normalise(out, pick) {
    if (out.statue !== 'auto') out.statue = pick(out.statue, GEN_STATUES, 'mary');
    for (const [key, usual] of [
      ['partA', 'blocks'],
      ['partB', 'wire'],
    ])
      if (out[key] !== 'auto') out[key] = pick(out[key], GEN_STATUE_PARTS, usual);
    out.wander = pick(out.wander, GEN_STATUE_WAYS, 'up');
    out.stone = pick(out.stone, GEN_STATUE_STONES, 'marble');
    out.detail = pick(out.detail, GEN_STATUE_DETAILS, 'auto');
    for (const key of Object.keys(GEN_STATUE_SOUND)) out[key] = pick(out[key], GEN_SOURCES, 'off');
    out.worn = out.worn !== false;
    out.floor = out.floor !== false;
  },

  /* ── what is where: a function of the time and the hits ── */

  /* who stands where: [scan, x, z, size, angle it starts at, turns a second (radians), wears] */
  SCENES: {
    mary: [['mary', 0, 0, 1, -1, 0.24, 'halo']],
    shepherd: [['shepherd', 0, 0, 1, -1.6, 0.4, '']],
    altar: [['altar', 0, 0, 1, 0, 0, '']], // (carved on one side only: it sways)
    eve: [['eve', 0, 0, 1, -1.9, 0.36, '']],
    satan: [['satan', 0, 0, 1, -1.5, 0.26, 'wings+horns']],
    gathering: [
      ['satan', 0, -1, 1.22, 0, 0, 'wings+horns'],
      ['mary', -1.5, 0.55, 0.86, -0.3, 0.24, 'halo'],
      ['shepherd', 2.0, 0.25, 0.72, 0.3, -0.24, ''],
      ['eve', 0.95, 0.95, 0.66, -0.2, 0.3, ''],
    ],
  },
  /* what the camera has to have in the picture: [half its width, its height, where the face is] */
  FRAMES: {
    mary: [0.75, 2.4, 1.7],
    shepherd: [0.95, 2.05, 1.6],
    altar: [0.85, 2.05, 1.3],
    eve: [0.5, 2.05, 1.7],
    satan: [1.75, 2.55, 1.7],
    gathering: [2.5, 2.95, 1.7],
  },

  /* the scans a recipe may need */
  scans(gen) {
    const names = gen.statue === 'auto' ? Object.keys(this.SCENES) : [gen.statue];
    return [...new Set(names.flatMap((name) => this.SCENES[name].map(([scan]) => scan)))];
  },

  state(gen, project, now, time, beat, vary, u) {
    const hits = (source) =>
      source === 'off' || u.silent ? [] : Generators.recent(project, now, source, beat, 3, 12);
    const strong = u.silent ? 0 : gen.punch / 0.6;
    const falling = (source, rate) =>
      Math.max(0, ...hits(source).map(({ since }) => Math.exp(-since * rate))) * strong;
    const [burst, flare] = [falling(gen.burstOn, 6.5), falling(gen.flareOn, 6)];
    const latest = (source) => {
      // (held till the next, however long ago)
      const hit = source === 'off' || u.silent ? null : Sound.lastHit(project, now, source, beat);
      return hit && { index: hit.index + vary.beats, since: Math.max(0, now - hit.time) };
    };
    const [jump, snap] = [latest(gen.jumpOn), latest(gen.snapOn)];
    const chance = (n, salt) => seededRandom((vary.seed + n * 7919 + salt * 104729) >>> 0)();
    const t = time * gen.speed + vary.time;
    const turn = Math.floor((Math.max(0, beat.index) + vary.phase) / gen.every);
    const kinds = Object.keys(GEN_STATUE_PARTS);
    const name = Object.keys(GEN_STATUES)[u.uPattern];

    const figures = this.SCENES[name].map(([scan, x, z, size, from, rate, wears], who) => {
      const angle =
        from +
        (rate ? t * rate : 0.5 * Math.sin(t * 0.35)) +
        (snap ? GenAngels.notch(snap, who * 0.05) * (Math.PI / 4) * (rate < 0 ? -1 : 1) : 0);
      // the two parts
      const first = 1 + Math.floor(chance(turn, 11 + who) * 4);
      const second = 1 + ((first + Math.floor(chance(turn, 31 + who) * 3)) % 4); // (never the same as the first)
      const parts = [gen.partA, gen.partB].map((kind, i) => {
        const made = kind === 'auto' ? [first, second][i] : kinds.indexOf(kind);
        let half = 0.1 + 0.62 * gen.amount + (made === 2 ? 0.07 * burst : 0);
        const span = 2.6 + 2 * half;
        const gone = t * 0.2 + (i + 0.37 * who) * span * 0.5 + 0.4 * span;
        let lap = Math.floor(gone / span);
        let middle = gone - lap * span - half - 0.3;
        if (gen.wander === 'down') middle = 2 - middle;
        if (gen.wander === 'stay') [middle, lap] = [i ? 1.55 : 0.7, 0];
        if (jump) {
          lap = jump.index;
          const way = { up: 0.12, down: -0.12, stay: 0 }[gen.wander];
          middle = 0.2 + 1.6 * chance(jump.index, 51 + i + who * 2) + Math.min(6, jump.since) * way;
          half *= GenAngels.ease(jump.since / 0.12);
        }
        const lean = (chance(lap, 71 + i) - 0.5) * 1.1;
        const long = Math.hypot(lean, 1);
        return {
          made,
          middle,
          half,
          seed: Math.floor(chance(lap, 91 + i + who) * 50),
          way: [lean / long, 1 / long, 0],
        };
      });
      return { scan, at: [x, 0, z], size, angle: angle % (2 * Math.PI), wears: gen.worn ? wears : '', parts };
    });
    u.statue = {
      name,
      figures,
      burst,
      flare,
      t: t % 7200,
      stone: gen.stone,
      floor: gen.floor,
      detail: gen.detail,
      zoom: gen.zoom,
      level: 0, // (Generators.paintPicture: `level`)
    };
  },

  /* ── how much work ── */

  /* a level of detail each: [shadows' picture across (0: none), fine marble?, times the picture's size, so edges come out
     smooth]; its number is the scan's level: 1,500, 4,000, 10,000, 32,000 and 100,000 triangles at most */
  LEVELS: [
    [0, 0, 1],
    [0, 0, 1],
    [512, 1, 1],
    [1024, 1, 1.25],
    [2048, 1, 1.5],
  ],
  TALL: [100, 240, 520, 1100], // pixels a statue is high, up to which Auto takes level 0, 1, 2, 3

  /* the level for a picture `h` pixels high; `live`: the preview's, which goes lower with Quality Auto */
  level(gen, h, live) {
    const set = { low: 1, medium: 2, high: 3, full: 4 }[gen.detail];
    if (set) return set;
    const tall = h * 0.8 * (0.7 + 0.6 * gen.zoom);
    const suits = this.TALL.filter((most) => tall > most).length;
    return Math.max(0, suits - (live ? Preview.power : 0));
  },

  /* ── on the graphics card ── */

  PROGRAMS: [
    'statueStone',
    'statueGround',
    'statueBlocks',
    'statueWire',
    'statueShadow',
    'statueBlur',
    'statue',
  ],

  /* are the shaders made? (asks for those that aren't; `wait`: makes them now) */
  made(gl, wait) {
    return this.PROGRAMS.map((name) => GenShapes.program(gl, name, wait)).every(Boolean);
  },
  broken() {
    return this.PROGRAMS.some((name) => GenShapes.failed(name));
  },

  kept: null, // what's on the card: { gl, things: Map key → thing, pictures }
  FORGET: 60000, // ms something unused stays there

  /* something on the card, made when first asked for */
  thing(gl, key, make) {
    if (!this.kept || this.kept.gl !== gl) this.kept = { gl, things: new Map(), tidied: 0 };
    const { things } = this.kept;
    let thing = things.get(key);
    if (!thing) things.set(key, (thing = make()));
    thing.used = performance.now();
    return thing;
  },
  tidy(gl) {
    const now = performance.now();
    if (now - this.kept.tidied < 5000) return;
    this.kept.tidied = now;
    for (const [key, thing] of this.kept.things) {
      // (pictures are big, and the size changes with the window)
      if (now - thing.used < (thing.frame ? 4000 : this.FORGET)) continue;
      for (const buffer of [thing.buffer, thing.index]) if (buffer) gl.deleteBuffer(buffer);
      if (thing.frame) gl.deleteFramebuffer(thing.frame);
      if (thing.texture) gl.deleteTexture(thing.texture);
      if (thing.depth) gl.deleteRenderbuffer(thing.depth);
      this.kept.things.delete(key);
    }
  },

  buffer(gl, data, target = gl.ARRAY_BUFFER) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return buffer;
  },

  stoneOf(gl, scan, level) {
    level = Math.min(level, Statues.scans.get(scan).levels.length - 1);
    return this.thing(gl, `${scan} ${level}`, () => {
      const { points, index, scale, from } = Statues.mesh(scan, level);
      return {
        buffer: this.buffer(gl, points),
        index: this.buffer(gl, index, gl.ELEMENT_ARRAY_BUFFER),
        count: index.length,
        scale,
        from,
      };
    });
  },
  wiresOf(gl, scan, level) {
    return this.thing(gl, `${scan} wires ${level}`, () => {
      const data = level === 'worn' ? this.wear(scan) : Statues.wires(scan, level);
      return { buffer: this.buffer(gl, data), count: data.length / 7 };
    });
  },
  blocksOf(gl, scan, many) {
    return this.thing(gl, `${scan} blocks ${many}`, () => {
      const data = Statues.blocks(scan, many);
      return { buffer: this.buffer(gl, data), count: data.length / 7 };
    });
  },
  /* three faces of a cube: corner (3), which face (3); the shader turns them to the eye */
  cube(gl) {
    return this.thing(gl, 'cube', () => {
      const points = [];
      const index = [];
      for (let face = 0; face < 3; face++)
        for (const [i, [a, b]] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].entries()) {
          const corner = [0, 0, 0];
          corner[face] = 1;
          corner[(face + 1) % 3] = a;
          corner[(face + 2) % 3] = b;
          points.push(...corner, ...[0, 1, 2].map((k) => (k === face ? 1 : 0)));
          if (!i) index.push(...[0, 1, 2, 0, 2, 3].map((k) => face * 4 + k));
        }
      return {
        buffer: this.buffer(gl, new Float32Array(points)),
        index: this.buffer(gl, new Uint8Array(index), gl.ELEMENT_ARRAY_BUFFER),
      };
    });
  },
  /* the marble's noise: 256 × 256 numbers, and in the second channel those one step further on in depth */
  grain(gl) {
    return this.thing(gl, 'grain', () => {
      const random = seededRandom(20251231);
      const values = Uint8Array.from({ length: 65536 }, () => random() * 256);
      const data = new Uint8Array(65536 * 4);
      for (let y = 0; y < 256; y++)
        for (let x = 0; x < 256; x++) {
          data[(y * 256 + x) * 4] = values[y * 256 + x];
          data[(y * 256 + x) * 4 + 1] = values[((y + 239) & 255) * 256 + ((x + 219) & 255)];
        }
      const texture = Generators.texture(gl, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      return { texture };
    });
  },
  /* a picture to draw into */
  picture(gl, name, w, h, { deep = false, sharp = false } = {}) {
    return this.thing(gl, `${name} ${w} ${h}`, () => {
      const texture = Generators.texture(gl, sharp ? gl.NEAREST : gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      let depth = null;
      if (deep) {
        depth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      }
      return { texture, frame, depth, w, h };
    });
  },

  /* uniforms by name, whatever they are made of */
  set(gl, { u }, values) {
    for (const [name, value] of Object.entries(values)) {
      const at = u[name];
      if (at == null) continue;
      if (typeof value === 'number') gl.uniform1f(at, value);
      else if (value.length === 9) gl.uniformMatrix3fv(at, false, value);
      else if (value.length === 16) gl.uniformMatrix4fv(at, false, value);
      else gl[`uniform${value.length}fv`](at, value);
    }
  },
  look(gl, { u }, name, unit, texture) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (u[name] != null) gl.uniform1i(u[name], unit);
  },
  /* the points a program reads: [size, type, spread, bytes from the start] each, in the order of its `at` */
  points(gl, buffer, stride, list, first = 0, each = 0) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    list.forEach(([size, type, from], i) => {
      gl.enableVertexAttribArray(first + i);
      gl.vertexAttribPointer(first + i, size, type, type !== gl.FLOAT, stride, from);
      if (this.instanced(gl)) this.instanced(gl).vertexAttribDivisorANGLE(first + i, each);
    });
  },
  instanced: (gl) => gl.getExtension('ANGLE_instanced_arrays'),

  /* The scene of `state.statue` for a picture w × h → { texture, w, h }, light (genstatueshaders.js) */
  scene(gl, gen, state, w, h, characters) {
    const { statue } = state;
    const { figures, burst, flare, t } = statue;
    const [shadows, fine, finer] = this.LEVELS[statue.level];
    const times = characters ? 1 : Math.min(finer, 4096 / Math.max(w, h));
    const [sw, sh] = [Math.max(1, Math.round(w * times)), Math.max(1, Math.round(h * times))];
    const program = (name) => {
      const made = GenShapes.program(gl, name, true);
      gl.useProgram(made.p);
      return made;
    };
    const { eye, view, ahead, right, up } = this.camera(statue, w / h);
    const far = figures.length > 1 ? 2.7 : 1.35;
    const sun = this.times(this.flat(far, 0.1, 14), this.facing(this.KEY.map((v, i) => v * 7 + (i === 1 ? 1 : 0)), [0, 1, 0]).view); // prettier-ignore
    const [, share, veins, veinColour, metal] = GEN_STATUE_STONES[statue.stone];
    const { stone, accents, back } = this.colours(gen);
    const rim = accents[0].map((v, i) => 0.55 * v + 0.45 * [0.55, 0.7, 1][i]);
    const shared = {
      uView: view,
      uSun: sun,
      uEye: eye,
      uKey: this.KEY,
      uRim: this.RIM,
      uStone: stone.map((v) => v * share),
      uVein: [...veinColour, veins],
      uMetal: metal,
      uShade: shadows ? 1.4 / shadows : 0,
      uHit: [burst, flare, flare, 0],
      uGlow: gen.glow,
      uWidth: gen.width,
      uTime: t,
      uFine: fine,
      uBlock: 2 / this.many(gen),
    };
    const placed = (figure, i) => {
      const [a, b] = figure.parts;
      const part = ({ made, middle, half, seed }) => [made, middle, half, seed];
      const { angle, size, at } = figure;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const eyeIn = eye.map((v, k) => (v - at[k]) / size);
      const accent = accents[i % accents.length];
      return {
        uTurned: [c, 0, -s, 0, 1, 0, s, 0, c],
        uStands: at,
        uTall: size,
        uEyeIn: [eyeIn[0] * c - eyeIn[2] * s, eyeIn[1], eyeIn[0] * s + eyeIn[2] * c],
        uPartA: part(a),
        uPartB: part(b),
        uWayA: a.way,
        uWayB: b.way,
        uAccent: accent,
        uRimColour: accent.map((v, k) => 0.55 * v + 0.45 * [0.55, 0.7, 1][k]),
        uLevels:
          figure.scan === 'altar'
            ? [0, 0.1, 1, 24 * (0.5 + gen.density)]
            : [0, 1, 0, 26 * (0.5 + gen.density)],
      };
    };
    const { STRIDE } = Statues;
    const stones = figures.map(({ scan }) => this.stoneOf(gl, scan, Math.max(0, statue.level - (figures.length > 1 ? 1 : 0)))); // prettier-ignore
    const solid = (thing, all) => {
      const list = [
        [3, gl.UNSIGNED_SHORT, 0],
        [2, gl.UNSIGNED_BYTE, 6],
        [3, gl.SHORT, 8],
      ];
      this.points(gl, thing.buffer, STRIDE, all ? list : list.slice(0, 1));
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, thing.index);
      gl.drawElements(gl.TRIANGLES, thing.count, gl.UNSIGNED_SHORT, 0);
    };
    this.grain(gl); // (made now: making it binds it, where another belongs later)
    gl.enable(gl.DEPTH_TEST);

    // what the light sees
    let shadow = null;
    if (shadows) {
      shadow = this.picture(gl, 'shadow', shadows, shadows, { deep: true, sharp: true });
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadow.frame);
      gl.viewport(0, 0, shadows, shadows);
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const made = program('statueShadow');
      this.set(gl, made, shared);
      figures.forEach((figure, i) => {
        this.set(gl, made, { ...placed(figure, i), uScale: stones[i].scale, uFrom: stones[i].from });
        solid(stones[i], false);
      });
    }

    // the ground
    const picture = this.picture(gl, 'scene', sw, sh, { deep: true });
    gl.bindFramebuffer(gl.FRAMEBUFFER, picture.frame);
    gl.viewport(0, 0, sw, sh);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const shade = (made) => this.look(gl, made, 'uShadow', 0, (shadow || this.grain(gl)).texture); // (never the one drawn into)
    let made = program('statueGround');
    shade(made);
    this.set(gl, made, {
      ...shared,
      uSize: [sw, sh],
      uAhead: ahead,
      uRight: right,
      uUp: up,
      uBackLight: back,
      uFloor: statue.floor ? 1 : 0,
      uRimColour: rim,
    });
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    Generators.wholePicture(gl);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    // the stone
    made = program('statueStone');
    shade(made);
    this.look(gl, made, 'uGrain', 1, this.grain(gl).texture);
    this.set(gl, made, shared);
    figures.forEach((figure, i) => {
      this.set(gl, made, { ...placed(figure, i), uScale: stones[i].scale, uFrom: stones[i].from });
      solid(stones[i], true);
    });

    // the blocks
    const has = (figure, kind) => figure.parts.some((part) => part.made === kind);
    if (figures.some((figure) => has(figure, 2))) {
      made = program('statueBlocks');
      shade(made);
      this.set(gl, made, shared);
      const cube = this.cube(gl);
      const card = this.instanced(gl);
      figures.forEach((figure, i) => {
        if (!has(figure, 2)) return;
        this.set(gl, made, placed(figure, i));
        const blocks = this.blocksOf(gl, figure.scan, this.many(gen));
        const number = gl.FLOAT;
        this.points(gl, cube.buffer, 24, [[3, number, 0], [3, number, 12]]); // prettier-ignore
        this.points(gl, blocks.buffer, 28, [[3, number, 0], [3, number, 12], [1, number, 24]], 2, 1); // prettier-ignore
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cube.index);
        card.drawElementsInstancedANGLE(gl.TRIANGLES, 18, gl.UNSIGNED_BYTE, 0, blocks.count);
      });
      for (let i = 2; i < 5; i++) card.vertexAttribDivisorANGLE(i, 0);
    }

    // the wires
    made = program('statueWire');
    this.set(gl, made, shared);
    const wired = (thing) => {
      const number = gl.FLOAT;
      this.points(gl, thing.buffer, 28, [[3, number, 0], [3, number, 12], [1, number, 24]]); // prettier-ignore
      gl.drawArrays(gl.TRIANGLES, 0, thing.count);
    };
    figures.forEach((figure, i) => {
      const its = placed(figure, i);
      if (has(figure, 1)) {
        this.set(gl, made, { ...its, uAll: 0, uLift: 0.003 });
        wired(this.wiresOf(gl, figure.scan, gen.density < 0.4 ? 0 : gen.density < 0.8 ? 1 : 2));
      }
      for (const wear of figure.wears.split('+').filter(Boolean)) {
        this.set(gl, made, { ...its, uLift: 0, ...this.worn(wear, figure, burst, flare) });
        wired(this.wiresOf(gl, wear, 'worn'));
      }
    });
    gl.disable(gl.DEPTH_TEST);

    // its glow
    Generators.wholePicture(gl);
    let bloom = picture;
    if (gen.glow > 0) {
      const high = Math.min(270, Math.max(Math.min(48, sh), Math.round(sh / 2)));
      const wide = Math.max(1, Math.round((high * w) / h));
      made = program('statueBlur');
      const over = Math.max(...back);
      const pass = (to, from, x, y, least) => {
        const target = this.picture(gl, to, wide, high);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame);
        gl.viewport(0, 0, wide, high);
        this.look(gl, made, 'uPicture', 0, from.texture);
        this.set(gl, made, { uSize: [wide, high], uStep: [(x * h) / w, y], uOver: [least, least, least] });
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return target;
      };
      bloom = pass('blur', pass('blurring', picture, 0.004, 0, 0.9 + over), 0, 0.004, 0);
      bloom = pass('blur', pass('blurring', bloom, 0.011, 0, 0), 0, 0.011, 0);
    }
    this.tidy(gl);
    gl.activeTexture(gl.TEXTURE0);
    return { picture, bloom };
  },

  /* what the `statue` shader needs besides the others' uniforms (`scene`'s pictures) */
  bind(gl, shape, gen, state, w, h, { picture, bloom }) {
    const { statue } = state;
    const chars = statue.figures.some((figure) => figure.parts.some((part) => part.made === 4));
    const high = h / (30 + 56 * gen.density);
    const wide = high * 0.6;
    const atlas = Generators.atlas(
      gl,
      gen.chars,
      Math.max(3, Math.round(wide)),
      Math.max(4, Math.round(high))
    );
    this.look(gl, shape, 'uPicture', 0, picture.texture);
    this.look(gl, shape, 'uBloom', 1, bloom.texture);
    this.look(gl, shape, 'uLetters', 2, atlas.texture);
    gl.activeTexture(gl.TEXTURE0);
    this.set(gl, shape, {
      uScene: [picture.w, picture.h],
      uChar: [wide, high],
      uChars: chars ? 1 : 0,
      uKinds: atlas.n,
      uSlots: atlas.slots,
      uHit: [statue.burst, statue.flare, 0, 0],
      uTime: statue.t,
      uPlain: this.colours(gen).plain,
      uAccent: this.colours(gen).accents[0],
      uGlow: gen.glow,
    });
  },

  /* how many blocks high a statue is */
  many: (gen) => 24 + 8 * Math.round(gen.density * 11),

  /* → { stone, accents, back: light, plain: the stone's as a colour on the screen } */
  colours(gen) {
    const light = (rgb) => rgb.map((v) => v ** 2.2);
    const own = gen.palette === 'one' || gen.palette === 'two';
    const plain = GenShapes.rgb(own ? gen.colour : '#f2eee6');
    const accents = own
      ? [GenShapes.rgb(gen.palette === 'one' ? gen.colour : gen.colour2)]
      : GEN_PALETTES[gen.palette].slice(1).map((hex) => GenShapes.rgb(hex));
    // the light that comes out of the shader (`seen`) as the background's colour
    const back = GenShapes.rgb(gen.back).map((v) => {
      let [low, high] = [0, 8];
      for (let i = 0; i < 24; i++) {
        const c = (low + high) / 2;
        const x = c * 0.92;
        const out = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1) ** (1 / 2.2);
        if (out < v) low = c;
        else high = c;
      }
      return v ? high : 0;
    });
    return { plain, stone: light(plain), accents: accents.map(light), back };
  },

  /* ── the camera and the light ── */

  KEY: [-0.513, 0.66, 0.55], // where the light is
  RIM: [0.675, 0.295, -0.675], // and the one behind
  FIELD: 0.46, // radians the camera sees, up and down

  times(a, b) {
    return Array.from({ length: 16 }, (_, i) =>
      [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0)
    );
  },
  /* from `eye` to `to` → the view's matrix and its three directions */
  facing(eye, to) {
    const unit = (v) => v.map((x) => x / Math.hypot(...v));
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const z = unit(eye.map((v, i) => v - to[i]));
    const x = unit(cross([0, 1, 0], z));
    const y = cross(z, x);
    const view = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]; // prettier-ignore
    return { view, x, y, z };
  },
  flat: (s, near, far) => [1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1], // prettier-ignore

  camera({ name, zoom, t }, aspect) {
    const [wide, high, face] = this.FRAMES[name];
    const open = Math.tan(this.FIELD / 2);
    // all of it in the picture at the middle of the slider, twice as far at one end, close to the face at the other
    const near = 2 ** (1 - 2 * zoom - 0.1);
    const reach = Math.max(high / 2, wide / aspect) * 1.12 * near;
    const close = clamp(zoom * 2 - 1, 0, 1);
    const middle = (high / 2) * (1 - close) + face * close;
    const away = reach / open + (name === 'gathering' ? 1 : 0.4);
    const round = name === 'gathering' ? 0.25 * Math.sin(t * 0.15) : 0;
    const eye = [Math.sin(round) * away, middle + 0.05 * away, Math.cos(round) * away];
    const { view, x, y, z } = this.facing(eye, [0, middle, 0]);
    const [n, f] = [Math.max(0.3, away - 4), away + 5];
    const lens = [1 / (open * aspect), 0, 0, 0, 0, 1 / open, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]; // prettier-ignore
    return {
      eye,
      view: this.times(lens, view),
      ahead: z.map((v) => -v),
      right: x.map((v) => v * open * aspect),
      up: y.map((v) => v * open),
    };
  },

  /* ── what they wear: made of lines only ── */

  /* where it sits on a figure, and how it moves */
  worn(name, { at, size, angle }, burst, flare) {
    const turned = ([x, y, z]) => [
      at[0] + size * (x * Math.cos(angle) + z * Math.sin(angle)),
      at[1] + size * y,
      at[2] + size * (z * Math.cos(angle) - x * Math.sin(angle)),
    ];
    if (name === 'halo') {
      const [x, , z] = turned([-0.1, 0, 0.18]); // (it stays behind her head and faces us)
      return {
        uTurned: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        uStands: [x, at[1] + size * 1.8, z - 0.42 * size],
        uTall: size * (0.92 + 0.16 * Math.min(2, burst)),
        uAll: 0.75,
      };
    }
    if (name === 'horns') return { uStands: turned([0, 1.94, 0.1]), uAll: 0.9 };
    const beat = 0.93 + 0.13 * Math.min(2, burst) + 0.1 * Math.min(2, flare);
    return { uStands: turned([0, (1 - beat) * 1.42, 0]), uTall: size * beat, uAll: 0.4 };
  },

  /* → numbers for each corner: place, normal, which corner (as Statues.wires) */
  wear(name) {
    const faces = [];
    const mix = (a, b, s) => a.map((v, k) => v * (1 - s) + b[k] * s);
    const bend = ([a, b, c], count) =>
      Array.from({ length: count }, (_, i) => {
        const s = i / (count - 1);
        return mix(mix(a, b, s), mix(b, c, s), s);
      });
    /* a tube along a line, `thick(i)` thick */
    const tube = (line, thick, sides) => {
      const unit = (v) => v.map((x) => x / (Math.hypot(...v) || 1));
      const cross = (a, b) => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ];
      const rings = line.map((p, i) => {
        const [before, after] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
        const way = unit(after.map((v, k) => v - before[k]));
        const u = unit(cross(way, [0.2, 0.3, 1]));
        const v = cross(way, u);
        return Array.from({ length: sides }, (_, j) => {
          const a = (j / sides) * 2 * Math.PI;
          return p.map(
            (x, k) => x + thick(i / (line.length - 1)) * (u[k] * Math.cos(a) + v[k] * Math.sin(a))
          );
        });
      });
      for (let i = 1; i < rings.length; i++)
        for (let j = 0; j < sides; j++) {
          const [a, b, c, d] = [
            rings[i - 1][j],
            rings[i][j],
            rings[i][(j + 1) % sides],
            rings[i - 1][(j + 1) % sides],
          ];
          faces.push([a, b, c], [a, c, d]);
        }
    };
    if (name === 'halo') {
      const at = (r, i, off = 0) => {
        const a = (i / 48) * 2 * Math.PI;
        return [r * Math.cos(a) - off * Math.sin(a), r * Math.sin(a) + off * Math.cos(a), 0];
      };
      for (let i = 0; i < 48; i++) {
        for (const [r, s] of [
          [0.3, 0.335],
          [0.4, 0.41],
        ])
          faces.push([at(r, i), at(s, i), at(s, i + 1)], [at(r, i), at(s, i + 1), at(r, i + 1)]);
        faces.push([at(0.43, i, -0.012), at(0.43, i, 0.012), at(i % 4 ? (i % 2 ? 0.46 : 0.52) : 0.62, i)]);
      }
    }
    if (name === 'horns')
      for (const s of [1, -1])
        tube(bend([[0.05 * s, 0, 0], [0.17 * s, 0.1, 0.02], [0.13 * s, 0.3, -0.05]], 9), (x) => 0.03 - 0.028 * x, 6); // prettier-ignore
    if (name === 'wings') {
      // a bat's: shoulder, elbow, wrist, then fingers with skin hung between them
      const [shoulder, elbow, wrist] = [[0.1, 1.42, -0.14], [0.52, 1.78, -0.34], [0.92, 2.18, -0.3]]; // prettier-ignore
      const fingers = [
        [[1.45, 2.52, -0.2], [1.78, 2.3, -0.18]],
        [[1.6, 2.02, -0.28], [1.95, 1.52, -0.3]],
        [[1.32, 1.55, -0.4], [1.62, 0.92, -0.42]],
        [[0.98, 1.35, -0.44], [1.06, 0.62, -0.46]],
      ].map(([middle, tip]) => bend([wrist, middle, tip], 11)); // prettier-ignore
      const side = [
        ...bend([wrist, elbow, shoulder], 6),
        ...bend([shoulder, [0.12, 1.1, -0.2], [0.16, 0.8, -0.24]], 6).slice(1),
      ];
      const hub = mix(wrist, shoulder, 0.5);
      [...fingers, side].forEach((edge, n, all) => {
        if (!n) return;
        const skin = edge.map((p, i) =>
          Array.from({ length: 7 }, (_, j) => {
            const s = j / 6;
            const sag = 4 * s * (1 - s) * (i / 10);
            const q = mix(mix(all[n - 1][i], p, s), hub, 0.2 * sag);
            return [q[0], q[1], q[2] - 0.1 * sag];
          })
        );
        for (let i = 1; i < 11; i++)
          for (let j = 1; j < 7; j++)
            faces.push(
              [skin[i - 1][j - 1], skin[i][j - 1], skin[i][j]],
              [skin[i - 1][j - 1], skin[i][j], skin[i - 1][j]]
            );
      });
      fingers.forEach((line, i) =>
        tube(line, (x) => [0.018, 0.014, 0.012, 0.012][i] * (1 - x) + 0.004 * x, 4)
      );
      const arm = [
        ...bend([shoulder, [0.3, 1.66, -0.3], elbow], 5),
        ...bend([elbow, [0.75, 1.9, -0.34], wrist], 5).slice(1),
      ];
      tube(arm, () => 0.026, 5);
      for (const face of [...faces]) faces.push(face.map(([x, y, z]) => [-x, y, z]));
    }
    return Float32Array.from(faces.flatMap((face) => face.flatMap((p, corner) => [...p, 0, 0, 1, corner])));
  },
};
