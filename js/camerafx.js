/* camerafx.js: filters and effects on a live camera's picture, one small WebGL shader each, and what the sound does to it.
 *
 * Defines: CAMERA_FILTERS, CAMERA_EFFECTS, CAMERA_SOUNDS, CameraFx
 *
 * A camera has one filter (`filter`: what its colours become) and one effect (`effect`: what it's drawn with), so they go
 * together: contour lines in heat colours, say. An effect either gives a coloured picture or, as most do, ink (how lit a
 * pixel is) and tone (what the filter colours it by); without a filter ink is white.
 *
 * Topo, Depth, Ridges and Sway go by a depth map that is made up (DEPTH): the picture blurred until only its broad
 * light and dark are left, with a bump for each face tracking knows and one for the shoulders under it.
 *
 * On the sound (`onPulse`, `onGlitch`, `onPixels`: CAMERA_SOUNDS names) a hit makes the effect swell, tears the picture or
 * turns it into blocks for a moment. Only what is heard counts (hit): a track that plays, a BPM while the show plays, or
 * a live input.
 *
 * All of it is drawn at the size it's shown (at most MOST across), from the input's own picture, which is handed to the
 * graphics card once a frame however many cells show it. Without filter, effect or hit nothing here runs. If WebGL is
 * missing or the card was lost, the camera shows plain.
 */
'use strict';

const CAMERA_FILTERS = {
  none: 'None',
  mono: 'Black and white',
  night: 'Night vision',
  heat: 'Heat',
  negative: 'Negative',
  cold: 'Cold blue',
  red: 'Red room',
  gold: 'Gold',
};

/* name: [label, how big its dots or lines are (px in a picture 540 high), and at least] */
const CAMERA_EFFECTS = {
  none: ['None', 0, 0],
  dither: ['Dither', 2.5, 1],
  halftone: ['Halftone', 8, 3],
  ascii: ['ASCII', 16, 9],
  pixels: ['Pixels', 14, 3],
  outline: ['Outline', 1.4, 1],
  glitch: ['Glitch', 1, 1],
  mirrors: ['Mirrors', 1, 1],
  topo: ['Topo', 1, 0.1],
  depth: ['Depth map', 1, 1],
  ridges: ['Ridges', 13, 4],
  sway: ['Sway in depth', 1, 0.1],
};

const CAMERA_SOUNDS = { off: 'Off', beat: 'Beats', bass: 'Bass hits', mid: 'Mid hits', high: 'High hits' };

const CameraFx = {
  MOST: 1280, //     px across what is drawn (half of it at Quality 50% and under)
  FADE: { pulse: 0.16, glitch: 0.22, pixels: 0.2 }, // seconds a hit takes to die down
  DEPTH_SIZE: [160, 90],
  DEEP: ['topo', 'depth', 'ridges', 'sway'],
  UNUSED_AFTER: 10000,

  VS: `
attribute vec2 a;
varying vec2 v; // 0-1 from the top left
uniform float uFlip;
void main() {
  v = a;
  gl_Position = vec4(a.x * 2.0 - 1.0, (a.y * 2.0 - 1.0) * uFlip, 0.0, 1.0);
}`,

  HEAD: `
precision highp float;
varying vec2 v;
uniform sampler2D uPic, uDepth, uGlyphs;
uniform vec4 uFrom;    // the part of the picture that is shown (a width below 0: mirrored)
uniform vec2 uSize;    // px
uniform float uTime, uDot, uPulse, uGlitch, uBlock, uUnit;
uniform int uFilter;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}
/* past an edge: the picture turned over, never the camera beside it */
vec3 raw(vec2 at) {
  at = 1.0 - abs(1.0 - mod(at, 2.0));
  return texture2D(uPic, uFrom.xy + at * uFrom.zw).rgb;
}
`,

  /* the picture with what a hit does to it, the made-up depth, and the colours */
  PICTURE: `
vec2 torn(vec2 at) {
  if (uBlock > 1.0) at = (floor(at * uSize / uBlock) + 0.5) * uBlock / uSize;
  float slot = floor(uTime * 14.0);
  float band = floor(at.y * (6.0 + 12.0 * hash(vec2(slot, 3.0))));
  float by = step(0.6, hash(vec2(band, slot))) * (hash(vec2(slot, band + 7.0)) - 0.5);
  at.x += by * uGlitch * 0.5;
  return at;
}
vec3 pic(vec2 at) {
  at = torn(at);
  vec2 split = vec2(0.03 * uGlitch, 0.0);
  vec3 c = raw(at);
  if (uGlitch > 0.01) c = vec3(raw(at + split).r, c.g, raw(at - split).b);
  return c;
}
float deepAt(vec2 at) {
  vec4 t = texture2D(uDepth, at);
  return t.r + t.g / 255.0;
}
float deep(vec2 at) {
  vec2 e = vec2(0.5 / 160.0, 0.5 / 90.0);
  return 0.25 * (deepAt(at + e) + deepAt(at - e) + deepAt(at + vec2(e.x, -e.y)) + deepAt(at + vec2(-e.x, e.y)));
}
vec3 heat(float t) {
  vec3 c = mix(vec3(0.02, 0.0, 0.12), vec3(0.35, 0.0, 0.62), smoothstep(0.0, 0.28, t));
  c = mix(c, vec3(0.92, 0.16, 0.25), smoothstep(0.25, 0.5, t));
  c = mix(c, vec3(1.0, 0.62, 0.05), smoothstep(0.48, 0.72, t));
  return mix(c, vec3(1.0, 0.98, 0.75), smoothstep(0.7, 1.0, t));
}
vec3 between(vec3 dark, vec3 middle, vec3 light, float t) {
  return mix(mix(dark, middle, smoothstep(0.0, 0.55, t)), light, smoothstep(0.5, 1.0, t));
}
vec3 toned(float t) {
  float hard = smoothstep(0.04, 0.9, t);
  vec3 c = vec3(hard);
  if (uFilter == 2) c = between(vec3(0.0, 0.05, 0.01), vec3(0.1, 0.75, 0.2), vec3(0.8, 1.0, 0.8), pow(t, 0.6));
  if (uFilter == 3) c = heat(t);
  if (uFilter == 5) c = between(vec3(0.0, 0.01, 0.06), vec3(0.08, 0.35, 0.8), vec3(0.88, 0.97, 1.0), hard);
  if (uFilter == 6) c = between(vec3(0.03, 0.0, 0.0), vec3(0.75, 0.03, 0.04), vec3(1.0, 0.75, 0.62), hard);
  if (uFilter == 7) c = between(vec3(0.05, 0.02, 0.0), vec3(0.72, 0.46, 0.1), vec3(1.0, 0.94, 0.72), hard);
  return c;
}
`,

  /* a coloured picture (vec3 fx) or ink and tone (vec2 fx, INK defined) → the pixel */
  TAIL: `
#ifndef LEAST
#define LEAST 0.35 // (so ink over the darkest parts still shows)
#endif
void main() {
#ifdef INK
  vec2 made = fx(v);
  float ink = clamp(made.x, 0.0, 1.0);
  vec3 c = vec3(ink);
  if (uFilter == 4) c = vec3(1.0 - ink);
  if (uFilter == 2 || uFilter == 3 || uFilter > 4) c = toned(LEAST + (1.0 - LEAST) * clamp(made.y, 0.0, 1.0)) * ink;
#else
  vec3 c = fx(v);
  if (uFilter == 4) c = 1.0 - c;
  else if (uFilter > 0) c = toned(luma(c));
#endif
  if (uFilter == 2) {
    vec2 m = v - 0.5;
    c *= 0.86 + 0.28 * hash(floor(v * uSize / max(1.0, uUnit * 2.0)) + floor(uTime * 24.0));
    c *= 1.0 - smoothstep(0.35, 0.75, length(m)) * 0.8;
  }
  gl_FragColor = vec4(c, 1.0);
}`,

  CODE: {
    none: 'vec3 fx(vec2 p) { return pic(p); }',
    pixels: `
vec3 fx(vec2 p) {
  vec2 at = (floor(p * uSize / uDot) + 0.5) * uDot / uSize;
  vec2 e = 0.25 * uDot / uSize;
  return 0.25 * (pic(at + e) + pic(at - e) + pic(at + vec2(e.x, -e.y)) + pic(at + vec2(-e.x, e.y)));
}`,
    glitch: `
vec3 fx(vec2 p) {
  vec3 c = pic(p);
  return c * (0.86 + 0.14 * sin(p.y * uSize.y / max(1.0, uUnit) * 1.6));
}`,
    mirrors: `
vec3 fx(vec2 p) {
  vec2 q = (p - 0.5) * vec2(uSize.x / uSize.y, 1.0);
  float part = 6.2831853 / 6.0;
  float a = atan(q.y, q.x) + uTime * 0.05 + uPulse * 0.35;
  a = abs(mod(a, part) - part * 0.5) + 1.5707963 - part * 0.25;
  float r = length(q) * (1.1 - 0.25 * uPulse) / uDot;
  return pic(vec2(0.5, 0.42) + (r * vec2(cos(a), sin(a)) - vec2(0.0, 0.2)) * vec2(uSize.y / uSize.x, 1.0));
}`,
    sway: `
vec3 fx(vec2 p) {
  vec2 way = vec2(sin(uTime * 0.9), 0.35 * sin(uTime * 0.63)) * (0.045 + 0.08 * uPulse) * uDot;
  vec2 at = (p - 0.5) * 0.94 + 0.5;
  vec2 q = at - way * (deep(at) - 0.35);
  return pic(at - way * (deep(q) - 0.35));
}`,
    dither: `
#define INK
float two(vec2 c) {
  c = floor(mod(c, 2.0));
  return mod(2.0 * c.x + 3.0 * c.y, 4.0);
}
vec2 fx(vec2 p) {
  vec2 c = floor(p * uSize / uDot);
  float l = luma(pic((c + 0.5) * uDot / uSize));
  float level = (two(c) * 16.0 + two(floor(c / 2.0)) * 4.0 + two(floor(c / 4.0)) + 0.5) / 64.0;
  return vec2(step(level, smoothstep(0.06, 0.92, l)), l);
}`,
    halftone: `
#define INK
vec2 fx(vec2 p) {
  mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
  vec2 q = turn * (p * uSize) / uDot;
  vec2 c = floor(q) + 0.5;
  float l = luma(pic(vec2(dot(c, turn[0]), dot(c, turn[1])) * uDot / uSize));
  float r = sqrt(smoothstep(0.03, 0.95, l)) * 0.72;
  return vec2(smoothstep(0.7, -0.7, (length(q - c) - r) * uDot), l);
}`,
    ascii: `
#define INK
vec2 fx(vec2 p) {
  vec2 box = vec2(uDot * 0.55, uDot);
  vec2 q = p * uSize / box;
  vec2 c = floor(q);
  vec2 e = 0.25 * box / uSize;
  vec2 at = (c + 0.5) * box / uSize;
  float l = 0.5 * (luma(pic(at + e)) + luma(pic(at - e)));
  l = smoothstep(0.03, 0.85, pow(l, 0.75));
  float sign = floor(min(l, 0.999) * 12.0);
  float ink = texture2D(uGlyphs, vec2((sign + 0.06 + 0.88 * (q.x - c.x)) / 12.0, q.y - c.y)).r;
  return vec2(ink * (0.55 + 0.6 * l), l);
}`,
    outline: `
#define INK
vec2 fx(vec2 p) {
  vec2 e = uDot / uSize;
  float a = luma(pic(p + vec2(-e.x, -e.y)));
  float b = luma(pic(p + vec2(0.0, -e.y)));
  float c = luma(pic(p + vec2(e.x, -e.y)));
  float d = luma(pic(p + vec2(-e.x, 0.0)));
  float f = luma(pic(p + vec2(e.x, 0.0)));
  float g = luma(pic(p + vec2(-e.x, e.y)));
  float h = luma(pic(p + vec2(0.0, e.y)));
  float i = luma(pic(p + vec2(e.x, e.y)));
  float side = length(vec2(c + 2.0 * f + i - a - 2.0 * d - g, g + 2.0 * h + i - a - 2.0 * b - c));
  return vec2(smoothstep(0.16, 0.5, side), 0.25 * (b + d + f + h));
}`,
    topo: `
#define INK
vec2 fx(vec2 p) {
  p = torn(p);
  vec2 px = 1.0 / uSize;
  float lines = 24.0 / uDot;
  float d = deep(p);
  float level = d * lines + uTime * 0.12 + uPulse * 0.8;
  float slope = lines * length(vec2(deep(p + vec2(px.x, 0.0)) - d, deep(p + vec2(0.0, px.y)) - d));
  float away = abs(fract(level + 0.5) - 0.5) / max(slope, 0.0015);
  float main = step(mod(floor(level + 0.5), 5.0), 0.5);
  float wide = max(0.55, uUnit * (0.55 + 0.7 * main));
  float ink = (1.0 - smoothstep(wide, wide + 1.0, away)) * (0.6 + 0.4 * main);
  return vec2(ink + 0.10 * d + 0.12 * luma(raw(p)), d);
}`,
    depth: `
#define INK
#define LEAST 0.0
vec2 fx(vec2 p) {
  p = torn(p);
  vec2 e = vec2(1.0 / 160.0, 1.0 / 90.0);
  float d = deep(p);
  float lit = (deep(p + e) - deep(p - e)) * -2.2;
  float l = luma(raw(p));
  float t = clamp(d * (1.0 + 0.4 * uPulse) + lit * 0.5 + (l - 0.4) * 0.22, 0.0, 1.0);
  return uFilter > 1 && uFilter != 4 ? vec2(1.0, t * 1.25) : vec2(t, t);
}`,
    ridges: `
#define INK
vec2 fx(vec2 p) {
  p = torn(p);
  float y = p.y * uSize.y;
  float wide = max(0.6, uUnit * 0.9);
  float ink = 0.0;
  float tone = 0.0;
  float first = floor(y / uDot);
  for (int i = 0; i < 12; i++) {
    float base = (first + float(i)) * uDot;
    vec2 at = vec2(p.x, base / uSize.y);
    float d = deep(at) + 0.10 * (luma(raw(at)) - 0.5);
    float line = base - max(0.0, d - 0.12) * uDot * (9.0 + 3.0 * uPulse);
    ink *= step(y, line);
    // (as thick on a steep slope as on the flat)
    float rise = (deepAt(at + vec2(1.5 / uSize.x, 0.0)) - deepAt(at - vec2(1.5 / uSize.x, 0.0))) / 3.0;
    rise *= uDot * (9.0 + 3.0 * uPulse);
    float on = 1.0 - smoothstep(wide, wide + 1.0, abs(y - line) / min(6.0, sqrt(1.0 + rise * rise)));
    tone = mix(tone, d, on);
    ink = max(ink, on);
  }
  return vec2(ink, tone);
}`,
  },

  /* the depth: gathered small, then blurred across and down, the faces added last */
  DEPTH: {
    gather: `
void main() {
  float sum = 0.0;
  for (int i = 0; i < 16; i++) {
    vec2 at = (vec2(mod(float(i), 4.0), floor(float(i) / 4.0)) - 1.5) / 4.0;
    sum += luma(raw(v + at / vec2(160.0, 90.0)));
  }
  sum *= 255.0 / 16.0;
  gl_FragColor = vec4(floor(sum) / 255.0, fract(sum), 0.0, 1.0);
}`,
    blur: `
uniform vec2 uStep;
uniform vec4 uFaces[4]; // the middle, half the width and half the height
uniform float uLast;
void main() {
  float sum = 0.0;
  float all = 0.0;
  for (int i = -8; i <= 8; i++) {
    float w = exp(-float(i * i) / 12.0);
    vec4 t = texture2D(uDepth, v + uStep * float(i));
    sum += w * (t.r + t.g / 255.0);
    all += w;
  }
  float d = sum / all;
  float near = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 f = uFaces[i];
    vec2 r = max(f.zw, 0.001);
    vec2 head = (v - f.xy) / (r * 1.25);
    vec2 body = (v - f.xy - vec2(0.0, r.y * 3.4)) / (r * vec2(3.2, 2.6));
    near = max(near, step(0.002, f.w) * max(0.36 * exp(-dot(head, head)), 0.2 * exp(-dot(body, body))));
  }
  d = mix(d, clamp(d * 0.72 + near, 0.0, 1.0), uLast) * 254.0;
  gl_FragColor = vec4(floor(d) / 255.0, fract(d), 0.0, 1.0);
}`,
  },

  gl: null,
  failed: false,
  pictures: new Map(), // whose picture (an input, or a late camera) → { texture, key, at }
  usedAt: 0,

  /* ── the sound ── */

  heardAt: {}, // CAMERA_SOUNDS name → { index, at (ms), count }

  /* is there anything to hear now? A track or a BPM goes with the show's clock: paused they're no sound. */
  hears(project) {
    return (Clock.playing || Sound.liveOn()) && !Generators.silent(project);
  },

  /* The latest hit of `source` → { count: how many so far, since: seconds ago }, or null. By the computer's clock, since
     cameras go on while the show stands still. */
  hit(source) {
    const project = Preview.shown || Project.data;
    if (source === 'off' || !this.hears(project)) return null;
    const time = Sound.time();
    const now = performance.now();
    const last = Sound.lastHit(project, time, source);
    if (!last) return null;
    const kept = (this.heardAt[source] ||= { index: null, at: -Infinity, count: 0 });
    if (kept.index !== last.index) {
      const age = Sound.liveOn() ? 0 : Math.max(0, time - last.time) * 1000;
      Object.assign(kept, { index: last.index, at: now - age, count: kept.count + 1 });
    }
    return { count: kept.count, since: (now - kept.at) / 1000 };
  },

  /* how much of a hit is left, 1–0 */
  left(source, fade) {
    const hit = source !== 'off' && this.hit(source);
    const left = hit ? Math.exp(-hit.since / fade) : 0;
    return left > 0.03 ? left : 0;
  },

  /* What there is to draw for `camera` now, or null when it's plain. `more`: from hand signs ({ glitch, pixels }). */
  state(camera, more = {}) {
    const pulse = this.left(camera.onPulse, this.FADE.pulse);
    const glitch = this.left(camera.onGlitch, this.FADE.glitch);
    const blocks = this.left(camera.onPixels, this.FADE.pixels);
    const state = {
      effect: camera.effect,
      filter: Object.keys(CAMERA_FILTERS).indexOf(camera.filter),
      size: camera.effectSize,
      pulse,
      glitch: Math.max(glitch, more.glitch || 0),
      blocks,
    };
    if (camera.effect === 'glitch') state.glitch = Math.max(state.glitch, 0.16 * camera.effectSize + pulse);
    if (camera.effect === 'none' && !state.filter && !state.glitch && !blocks) return null;
    return state;
  },

  /* ── drawing ── */

  /* Part `from` ({ x, y, w, h }, shares of the picture; w below 0: mirrored) of `source` (Cameras.source, with a `key`
     naming whose picture and which) onto ctx at dx, dy, dw, dh, as `state` says. `faces`: those in it, as shares of what
     is drawn. → false: it couldn't */
  draw(ctx, source, from, state, faces, dx, dy, dw, dh) {
    if (!this.setup()) return false;
    const { gl } = this;
    this.usedAt = performance.now();
    const m = ctx.getTransform();
    const most = Compositor.quality === 'low' ? this.MOST / 2 : this.MOST;
    const scale = Math.min(Math.abs(m.a) || 1, most / dw);
    const w = Math.max(2, Math.round(dw * scale));
    const h = Math.max(2, Math.round(dh * scale));
    const slot = Math.floor(performance.now() / 33); // (moving by itself: 30 pictures a second)
    const key = JSON.stringify([source.key, from, state, faces, w, h, slot]);
    if (key !== this.last || gl.canvas.width < w || gl.canvas.height < h) {
      try {
        if (!this.make(source, from, state, faces, w, h, slot / 30)) return false;
      } catch (error) {
        if (!this.warned) console.warn('Camera effects:', error);
        this.warned = true;
        this.last = '';
        return false; // (no picture to be had just now)
      }
      this.last = key;
    }
    ctx.drawImage(gl.canvas, 0, 0, w, h, dx, dy, dw, dh);
    return true;
  },

  make(source, from, state, faces, w, h, time) {
    const { gl } = this;
    const program = this.program(state.effect);
    if (!program) return false;
    this.fit(w, h);
    this.upload(source);
    const [, base, least] = CAMERA_EFFECTS[state.effect];
    const unit = h / 540;
    const inPixels = !['mirrors', 'topo', 'depth', 'sway', 'glitch'].includes(state.effect);
    let dot = Math.max(least, base * state.size * (inPixels ? unit : 1));
    if (['dither', 'pixels', 'ascii'].includes(state.effect)) dot *= 1 + 1.5 * state.pulse;
    else if (inPixels) dot *= 1 + 0.6 * state.pulse;
    if (state.effect === 'dither') dot = Math.max(1, Math.round(dot));
    const values = {
      uFrom: [from.x, from.y, from.w, from.h],
      uSize: [w, h],
      uTime: time % 1000,
      uDot: dot,
      uPulse: state.pulse,
      uGlitch: state.glitch,
      uBlock: state.blocks ? Math.max(2, h * (0.02 + 0.1 * Math.ceil(state.blocks * 4) * 0.25)) : 0,
      uUnit: unit,
    };
    if (this.DEEP.includes(state.effect)) this.deepen(values, faces);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, gl.canvas.height - h, w, h);
    this.run(program, values, state.filter, -1);
    return true;
  },

  /* the depth of what is about to be drawn, into this.deep[0] */
  deepen(values, faces) {
    const { gl } = this;
    const [w, h] = this.DEPTH_SIZE;
    const bumps = new Float32Array(16);
    faces.slice(0, 4).forEach((face, i) => bumps.set(face, i * 4));
    gl.viewport(0, 0, w, h);
    const pass = (name, into, read, step, last) => {
      const program = this.program(name);
      gl.useProgram(program.program);
      gl.bindFramebuffer(gl.FRAMEBUFFER, into.buffer);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, read ? read.texture : null);
      if (step) {
        gl.uniform2fv(program.at('uStep'), step);
        gl.uniform4fv(program.at('uFaces'), bumps);
        gl.uniform1f(program.at('uLast'), last);
      }
      this.run(program, values, 0, 1, false);
    };
    const [a, b] = this.deep;
    pass('gather', a, null);
    pass('blur', b, a, [1 / w, 0], 0);
    pass('blur', a, b, [0, 1 / h], 1);
  },

  run({ program, at }, values, filter, flip, depth = true) {
    const { gl } = this;
    gl.useProgram(program);
    for (const [name, value] of Object.entries(values)) {
      const place = at(name);
      if (!place) continue;
      if (Array.isArray(value)) gl[`uniform${value.length}fv`](place, value);
      else gl.uniform1f(place, value);
    }
    gl.uniform1i(at('uFilter'), filter);
    gl.uniform1f(at('uFlip'), flip);
    gl.uniform1i(at('uPic'), 0);
    gl.uniform1i(at('uDepth'), 1);
    gl.uniform1i(at('uGlyphs'), 2);
    if (depth) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.deep[0].texture);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  },

  /* As big as what is drawn, and smaller again a second after something bigger was. (All of the canvas is copied for every
     picture taken from it.) */
  fit(w, h) {
    const { canvas } = this.gl;
    const now = performance.now();
    if (!this.fits || now - this.fittedAt > 1000) {
      this.fits = { before: (this.fits || {}).now || [w, h], now: [w, h] };
      this.fittedAt = now;
    }
    const { before, now: most } = this.fits;
    this.fits.now = [Math.max(most[0], w), Math.max(most[1], h)];
    const wide = Math.max(before[0], this.fits.now[0]);
    const high = Math.max(before[1], this.fits.now[1]);
    const slack = canvas.width * canvas.height > wide * high * 1.5;
    if (slack || canvas.width < w || canvas.height < h) sizeCanvas(canvas, wide, high);
  },

  upload({ image, key, whose }) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    let kept = this.pictures.get(whose);
    if (!kept) this.pictures.set(whose, (kept = { texture: this.texture(), key: '' }));
    gl.bindTexture(gl.TEXTURE_2D, kept.texture);
    kept.at = performance.now();
    if (kept.key === key) return;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    kept.key = key;
  },

  texture(w = 0, h = 0) {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    if (w) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return texture;
  },

  setup() {
    if (this.gl && !this.gl.isContextLost()) return true;
    if (this.failed) return false;
    if (this.gl) {
      if (performance.now() - (this.lostAt ||= performance.now()) < 3000) return false;
      Diagnostics.note('camera effects: graphics card lost');
    }
    this.lostAt = 0;
    const canvas = new OffscreenCanvas(2, 2);
    // (kept after drawing: cells showing the same picture copy it again)
    const options = { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true };
    const gl = canvas.getContext('webgl', options);
    if (!gl) {
      this.failed = true;
      console.warn('Camera effects need WebGL');
      return false;
    }
    Object.assign(this, { gl, programs: {}, pictures: new Map(), last: '', fits: null, fittedAt: 0 });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.deep = [0, 1].map(() => {
      const texture = this.texture(...this.DEPTH_SIZE);
      const buffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { texture, buffer };
    });
    gl.activeTexture(gl.TEXTURE2);
    this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.glyphs());
    return true;
  },

  /* twelve characters side by side, the fuller the brighter */
  glyphs() {
    const canvas = new OffscreenCanvas(12 * 32, 58);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 54px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    [...' .:-=+*o#%8@'].forEach((sign, i) => ctx.fillText(sign, i * 32 + 16, 30));
    return canvas;
  },

  /* an effect's program, or a depth pass's → { program, at(uniform) }, or null */
  program(name) {
    if (this.programs[name] !== undefined) return this.programs[name];
    const { gl } = this;
    const code = this.DEPTH[name]
      ? this.HEAD + this.DEPTH[name]
      : this.HEAD + this.PICTURE + this.CODE[name] + this.TAIL;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, this.VS],
      [gl.FRAGMENT_SHADER, code],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost())
        console.warn(`Camera effect ${name}:`, gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'a');
    gl.linkProgram(program);
    if (gl.isContextLost()) return null;
    const places = {};
    const at = (uniform) =>
      uniform in places ? places[uniform] : (places[uniform] = gl.getUniformLocation(program, uniform));
    const made = gl.getProgramParameter(program, gl.LINK_STATUS) ? { program, at } : null;
    if (!made) Diagnostics.note('camera effect left out', { effect: name });
    return (this.programs[name] = made);
  },

  /* once a second (Preview.tidy): let go of pictures, then of the card, that nothing used for a while */
  release() {
    if (!this.gl) return;
    const now = performance.now();
    if (now - this.usedAt > this.UNUSED_AFTER) {
      const lose = this.gl.getExtension('WEBGL_lose_context');
      this.gl.canvas.width = this.gl.canvas.height = 1;
      if (lose) lose.loseContext();
      this.gl = null;
      this.pictures.clear();
      return;
    }
    for (const [whose, { texture, at }] of this.pictures)
      if (now - at > this.UNUSED_AFTER) {
        this.gl.deleteTexture(texture);
        this.pictures.delete(whose);
      }
  },
};
