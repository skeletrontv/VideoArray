/* combined.js: on trial, the preview's effects in one pass on the graphics card.
 *
 * Defines: COMBINED_VS, COMBINED_FS, Combined
 *
 * The standard way (composite.js, mosh.js, effects.js) paints the whole picture again for every effect: a colour
 * filter, Mosh's trails, the VHS ghost, the scanlines, the grain, the vignette. Here one WebGL shader works all of
 * them out for a pixel and paints it once (twice with trails: the picture they leave must be kept as it was
 * before the Look goes on). With Preview → Effects: Combined, Compositor.finish asks draw() first; it answers
 * with the project without the effects it drew, for finish to go on with (dust, borders, text, logos, bezels,
 * the countdown…), or null when the picture has something it can't do (see reason): then the standard way draws.
 *
 * The preview only: the render never uses it. Its randomness, sizes and amounts are the standard way's
 * (Effects.vhsPlan, Effects.random, Effects.texture), so both show the same picture up to how textures are scaled.
 */
'use strict';

const COMBINED_VS = `
attribute vec2 a;
uniform vec4 uRect; // canvas pixels
uniform vec2 uSize;
uniform float uFlip;
varying vec2 p;
void main() {
  p = uRect.xy + a * uRect.zw;
  vec2 c = p / uSize * 2.0 - 1.0;
  gl_Position = vec4(c.x, c.y * uFlip, 0.0, 1.0);
}`;

const COMBINED_FS = `
precision highp float;
varying vec2 p; // canvas pixels, from the top left
uniform sampler2D uSource, uPrev, uGrainTex, uLinesTex;
uniform vec2 uSize;
uniform float uScale;    // canvas pixels per output pixel
uniform vec4 uCell;      // canvas pixels
uniform int uSteps;      // the colour filter: up to 6 matrices with an offset, kept within 0-1 after each
uniform mat3 uMatrix[6];
uniform vec3 uOffset[6];
uniform vec3 uTint;
uniform float uShift;    // the picture pushed sideways (a VHS strip)
uniform vec2 uGhost;     // the ghost's shift and strength
uniform float uTrail;
uniform int uTrailBlend; // TRAIL_BLENDS' order
uniform vec3 uNoise;     // a strip's noise: where the texture starts (output pixels), strength
uniform int uStreaks;
uniform vec4 uStreak[5];
uniform float uStreakAlpha;
uniform vec3 uLines;     // the cell's top and the lines' period (output pixels), strength
uniform vec4 uGrain;     // where the texture starts and its scale (output pixels), strength
uniform vec4 uOval;      // the vignette's box: centre and half size (canvas pixels)
uniform float uVignette;

vec3 colour(vec2 at) {
  vec3 c = texture2D(uSource, at / uSize).rgb;
  for (int i = 0; i < 6; i++) {
    if (i >= uSteps) break;
    c = clamp(uMatrix[i] * c + uOffset[i], 0.0, 1.0);
  }
  return c * uTint;
}
bool inside(float x) {
  return x >= uCell.x && x <= uCell.x + uCell.z;
}

void main() {
  vec2 at = p;
  if (inside(p.x - uShift)) at.x -= uShift;
  vec3 c = colour(at);
  if (uGhost.y > 0.0 && inside(p.x - uGhost.x))
    c = mix(c, max(c, colour(vec2(p.x - uGhost.x, p.y))), uGhost.y);
  if (uTrail > 0.0) {
    vec3 b = texture2D(uPrev, p / uSize).rgb;
    if (uTrailBlend == 1) b = max(c, b);
    if (uTrailBlend == 2) b = c + b - c * b;
    if (uTrailBlend == 3) b = abs(c - b);
    c = mix(c, b, uTrail);
  }
  vec2 o = p / uScale; // output pixels
  if (uNoise.z > 0.0) {
    c = mix(c, texture2D(uGrainTex, (o - uNoise.xy) / vec2(256.0, 64.0)).rgb, uNoise.z);
    for (int i = 0; i < 5; i++) {
      if (i >= uStreaks) break;
      vec4 s = uStreak[i];
      vec2 edge = min(o + 0.5 / uScale, s.xy + s.zw) - max(o - 0.5 / uScale, s.xy); // how much of the pixel
      vec2 share = clamp(edge * uScale, 0.0, 1.0);
      c = mix(c, vec3(1.0), uStreakAlpha * share.x * share.y);
    }
  }
  if (uLines.z > 0.0) c *= 1.0 - uLines.z * texture2D(uLinesTex, vec2(0.5, (o.y - uLines.x) / uLines.y)).a;
  if (uGrain.w > 0.0) {
    vec3 g = texture2D(uGrainTex, (o - uGrain.xy) / uGrain.z / 256.0).rgb;
    vec3 over = mix(2.0 * c * g, 1.0 - 2.0 * (1.0 - c) * (1.0 - g), step(0.5, c));
    c = mix(c, over, uGrain.w);
  }
  if (uVignette > 0.0) {
    float t = clamp((length((p - uOval.xy) / uOval.zw) - 0.35) / 1.1, 0.0, 1.0);
    float low = 0.35 * uVignette;
    float dark = t < 0.45 ? low * t / 0.45 : mix(low, min(1.0, 1.1 * uVignette), (t - 0.45) / 0.55);
    c *= 1.0 - dark;
  }
  gl_FragColor = vec4(c, 1.0);
}`;

const Combined = {
  gl: null,
  failed: false,
  why: '', //    why the last frame was drawn the standard way ('' if it wasn't)
  drawn: 0, //   frames drawn here
  usedAt: 0,
  trails: null, // the trails' memory: { key, time, frameNo, seq, valid, textures: [cur, prev] }

  /* Something in this picture the pass can't do → what, or ''. */
  reason(project, time) {
    if (this.failed) return "this browser can't run it (no WebGL)";
    if (Sound.reacting(project)) {
      const values = Sound.values(project, time);
      for (const name of Object.keys(REACT_TARGETS))
        if (name !== 'glitch' && name !== 'grain' && Sound.amount(project, values, name) > 0.01)
          return 'beat reactions other than VHS and grain';
    }
    if (Mosh.on(project) && project.mosh.chance > 0 && project.mosh.events.length) return 'Mosh events';
    if (project.logos.on && project.logos.layer === 'under') return 'logos under the Look';
    return '';
  },

  /* Draw `source` (what cells() drew, its filters still to come) onto ctx with everything the pass can do →
     the project without those effects, or null: nothing drawn (see why). */
  draw(ctx, source, scale, project, layout, time) {
    const { look, frame } = project;
    const looks = project.cells.map((cell) => Effects.lookOn(cell, project));
    const looking = looks.includes(true) && (look.vhs > 0 || look.scanlines > 0 || look.grain > 0);
    const trailing = Mosh.on(project) && project.mosh.trails > 0;
    // dust is drawn over the grain and under the vignette, so with dust the vignette stays with the Frame
    const vignette = look.dust > 0 && looks.includes(true) ? 0 : frame.vignette;
    const waiting = Compositor.waiting(source);
    this.why = '';
    if (ctx.canvas.width !== source.width || ctx.canvas.height !== source.height) this.why = 'its size';
    else if (!waiting && !looking && !trailing && !(vignette > 0)) this.why = 'no effects it draws';
    else this.why = this.reason(project, time);
    if (this.why) return this.stop();
    const gl = this.setup();
    if (!gl) {
      this.why = this.reason(project, time);
      return this.stop();
    }

    const { width, height } = source;
    if (gl.canvas.width !== width || gl.canvas.height !== height) {
      gl.canvas.width = width;
      gl.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.uniform2f(this.u.uSize, width, height);
    gl.uniform1f(this.u.uScale, scale);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    const cells = [];
    layout.rects.forEach((rect, index) => {
      if (!rect) return;
      const x = Math.round(rect.x * scale); // whole pixels, as the preview draws the cells (Preview.onPixels)
      const y = Math.round(rect.y * scale);
      const right = Math.round((rect.x + rect.w) * scale);
      const box = [x, y, right - x, Math.round((rect.y + rect.h) * scale) - y];
      const filter = waiting && waiting.items.find((item) => item.index === index);
      cells.push({ rect, index, box, filter, cell: project.cells[index] });
    });
    const background = this.colour(project.background || '#000');

    if (trailing) this.drawTrails(gl, project, layout, time, cells, background, width, height);
    // onto the canvas: the source with its filters, or the trails' picture, which has them
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.uniform1f(this.u.uFlip, -1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, trailing ? this.trails.textures[0] : this.sourceTex);
    gl.uniform1f(this.u.uTrail, 0);
    gl.clearColor(...background, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const item of cells)
      this.drawCell(gl, item, project, looks[item.index], vignette, scale, time, trailing);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.drawImage(gl.canvas, 0, 0);
    ctx.restore();
    this.drawn++;
    this.usedAt = performance.now();
    return {
      ...project,
      look: { ...look, vhs: 0, scanlines: 0, grain: 0 },
      frame: { ...frame, vignette: frame.vignette - vignette },
    };
  },

  /* the standard way draws this frame: the trails start afresh next time */
  stop() {
    if (this.trails) this.trails.time = null;
    return null;
  },

  /* One cell onto the canvas: the cell with its Look and vignette, then the VHS's strips over it, each worked out
     whole like the rest of the cell. */
  drawCell(gl, { rect, index, box, filter, cell }, project, looked, vignette, scale, time, filtered) {
    const u = this.u;
    const { look, frame } = project;
    const frameNo = Math.floor(time * project.fps + 1e-6);
    this.setFilter(gl, filtered ? null : filter);
    gl.uniform4f(u.uCell, ...box);
    const lines = looked ? Math.min(1, look.scanlines * 0.65) : 0;
    gl.uniform3f(u.uLines, rect.y, Math.max(2, rect.h / 240), lines);
    if (looked && look.grain > 0) {
      const random = Effects.random(project, index, frameNo, 2);
      const size = Math.max(1, rect.h / 540);
      const x = rect.x + random() * 256 * size;
      const y = rect.y + random() * 256 * size;
      gl.uniform4f(u.uGrain, x, y, size, Math.min(1, look.grain * 0.9));
    } else gl.uniform4f(u.uGrain, 0, 0, 1, 0);
    const own = frame.scope === 'cell';
    const oval = own ? rect : { x: 0, y: 0, w: project.width, h: project.height };
    gl.uniform4f(
      u.uOval,
      ...[oval.x + oval.w / 2, oval.y + oval.h / 2, oval.w / 2, oval.h / 2].map((v) => v * scale)
    );
    gl.uniform1f(u.uVignette, own && cell.frame === 'off' ? 0 : vignette);
    gl.uniform1f(u.uShift, 0);
    gl.uniform3f(u.uNoise, 0, 0, 0);

    const random = Effects.random(project, index, frameNo, 1);
    const vhs = looked && look.vhs > 0 ? Effects.vhsPlan(rect, look.vhs, random, time, index) : null;
    if (vhs) gl.uniform2f(u.uGhost, vhs.ghost.dx * scale, vhs.ghost.alpha);
    else gl.uniform2f(u.uGhost, 0, 0);
    this.quad(gl, ...box);
    if (!vhs) return;

    gl.uniform2f(u.uGhost, 0, 0); // a strip covers the ghost
    const [x, y, w, h] = box;
    for (const { y: top, h: tall, dx, noise } of vhs.strips) {
      const from = Math.max(y, Math.round(top * scale));
      const to = Math.min(y + h, Math.round((top + tall) * scale));
      if (to <= from) continue;
      const shift = dx * scale;
      gl.uniform1f(u.uShift, shift);
      if (noise) {
        gl.uniform3f(u.uNoise, noise.ox, noise.oy, 0.45 * noise.amount);
        gl.uniform1i(u.uStreaks, noise.streaks.length);
        gl.uniform4fv(u['uStreak[0]'], noise.streaks.flat());
        gl.uniform1f(u.uStreakAlpha, 0.6 * noise.amount);
        this.quad(gl, x, from, w, to - from);
      } else {
        // where the strip was pushed away from the edge, the cell shows as it was
        const left = Math.max(x, Math.round(x + shift));
        this.quad(gl, left, from, Math.min(x + w, Math.round(x + w + shift)) - left, to - from);
      }
    }
  },

  /* Mosh's trails: the cells with their filters and some of the last picture → trails.textures[0]. The same
     bookkeeping as Mosh.apply: drawing one frame again starts from the same last picture, a jump starts afresh. */
  drawTrails(gl, project, layout, time, cells, background, width, height) {
    const frameNo = Math.floor(time * project.fps + 1e-6);
    const key = JSON.stringify([width, height, layout.rects, project.sceneItem, project.fps, project.mosh]);
    let trails = this.trails;
    if (!trails || trails.width !== width || trails.height !== height) {
      if (trails) for (const texture of trails.textures) gl.deleteTexture(texture);
      gl.activeTexture(gl.TEXTURE1); // (the source stays where it is, on 0)
      const textures = [0, 1].map(() => {
        const texture = this.texture(gl, gl.NEAREST, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        return texture;
      });
      trails = this.trails = { width, height, textures, time: null };
    }
    const length = project.exportDuration;
    const wrapped =
      project.loop && project.loop.on && trails.time !== null && time < 0.5 && trails.time > length - 0.5;
    const jumped = !wrapped && (time < trails.time - 1e-6 || time - trails.time > 0.5);
    if (trails.key !== key || trails.time === null || jumped)
      Object.assign(trails, { key, frameNo: null, pictures: 0 });
    trails.time = time;
    if (frameNo !== trails.frameNo || wrapped) {
      trails.frameNo = frameNo;
      trails.pictures++;
      trails.textures.reverse();
    }
    const u = this.u;
    const [cur, prev] = trails.textures;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cur, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, prev);
    gl.uniform1f(u.uFlip, 1); // textures top row first
    gl.uniform1i(u.uTrailBlend, Math.max(0, Object.keys(TRAIL_BLENDS).indexOf(project.mosh.trailBlend)));
    gl.uniform1f(u.uShift, 0);
    gl.uniform2f(u.uGhost, 0, 0);
    gl.uniform3f(u.uNoise, 0, 0, 0);
    gl.uniform3f(u.uLines, 0, 1, 0);
    gl.uniform4f(u.uGrain, 0, 0, 1, 0);
    gl.uniform1f(u.uVignette, 0);
    gl.clearColor(...background, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const { box, filter, cell } of cells) {
      this.setFilter(gl, filter);
      gl.uniform4f(u.uCell, ...box);
      const on = trails.pictures > 1 && Mosh.cellOn(cell);
      gl.uniform1f(u.uTrail, on ? clamp(project.mosh.trails, 0, 0.97) : 0);
      this.quad(gl, ...box);
    }
  },

  quad(gl, x, y, w, h) {
    if (w <= 0 || h <= 0) return;
    gl.uniform4f(this.u.uRect, x, y, w, h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  },

  /* ── colours ── */

  setFilter(gl, item) {
    const steps = item ? this.steps(item.filter) : [];
    const u = this.u;
    gl.uniform1i(u.uSteps, steps.length);
    if (steps.length) {
      gl.uniformMatrix3fv(
        u['uMatrix[0]'],
        false,
        steps.flatMap((step) => step.matrix)
      );
      gl.uniform3fv(
        u['uOffset[0]'],
        steps.flatMap((step) => step.offset)
      );
    }
    gl.uniform3f(u.uTint, ...(item && item.tint ? this.colour(item.tint) : [1, 1, 1]));
  },

  /* a CSS filter ("brightness(1.2) grayscale(1)") → its steps, each a matrix (by columns, as WebGL takes it) and an
     offset, from the Filter Effects specification */
  parsed: new Map(),
  steps(filter) {
    let steps = this.parsed.get(filter);
    if (steps) return steps;
    steps = [...filter.matchAll(/([\w-]+)\(([-\d.e]+)(?:deg)?\)/g)].map(([, name, text]) => {
      const v = Number(text);
      const mix = (a, b, k) => a.map((value, i) => value * (1 - k) + b[i] * k);
      const same = [1, 0, 0, 0, 1, 0, 0, 0, 1];
      const grey = [0.2126, 0.7152, 0.0722];
      const flat = [...grey, ...grey, ...grey]; // by rows
      let rows = same;
      let offset = 0;
      if (name === 'brightness') rows = same.map((x) => x * v);
      if (name === 'contrast') (rows = same.map((x) => x * v)), (offset = 0.5 - 0.5 * v);
      if (name === 'saturate') rows = mix(flat, same, v);
      if (name === 'grayscale') rows = mix(same, flat, Math.min(1, v));
      if (name === 'invert') (rows = same.map((x) => x * (1 - 2 * v))), (offset = v);
      if (name === 'sepia')
        rows = mix(same, [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131], Math.min(1, v));
      if (name === 'hue-rotate') {
        const c = Math.cos((v * Math.PI) / 180);
        const s = Math.sin((v * Math.PI) / 180);
        const cos = [0.787, -0.715, -0.072, -0.213, 0.285, -0.072, -0.213, -0.715, 0.928];
        const sin = [-0.213, -0.715, 0.928, 0.143, 0.14, -0.283, -0.787, 0.715, 0.072];
        const base = [0.213, 0.715, 0.072];
        rows = [...base, ...base, ...base].map((x, i) => x + c * cos[i] + s * sin[i]);
      }
      const [a, b, d, e, f, g, h, i, j] = rows;
      return { matrix: [a, e, h, b, f, i, d, g, j], offset: [offset, offset, offset] };
    });
    if (this.parsed.size > 200) this.parsed.clear(); // a slider being dragged makes a new one each step
    this.parsed.set(filter, steps);
    return steps;
  },

  colours: new Map(),
  /* any CSS colour → [r, g, b], 0–1 */
  colour(text) {
    let rgb = this.colours.get(text);
    if (!rgb) {
      const ctx = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = text;
      ctx.fillRect(0, 0, 1, 1);
      rgb = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v / 255);
      this.colours.set(text, rgb);
    }
    return rgb;
  },

  /* ── WebGL ── */

  setup() {
    if (this.gl || this.failed) return this.gl;
    try {
      const canvas = new OffscreenCanvas(16, 16);
      const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false });
      if (!gl) throw new Error('no WebGL');
      const program = gl.createProgram();
      for (const [type, source] of [
        [gl.VERTEX_SHADER, COMBINED_VS],
        [gl.FRAGMENT_SHADER, COMBINED_FS],
      ]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
      }
      gl.bindAttribLocation(program, 0, 'a');
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      this.u = {};
      for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
        const { name } = gl.getActiveUniform(program, i);
        this.u[name] = gl.getUniformLocation(program, name);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.fbo = gl.createFramebuffer();
      this.sourceTex = this.texture(gl, gl.LINEAR, gl.CLAMP_TO_EDGE);
      const { grain, lines } = Effects.texture();
      for (const [unit, picture] of [
        [2, grain],
        [3, lines],
      ]) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        this.texture(gl, gl.LINEAR, gl.REPEAT);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      }
      gl.uniform1i(this.u.uSource, 0);
      gl.uniform1i(this.u.uPrev, 1);
      gl.uniform1i(this.u.uGrainTex, 2);
      gl.uniform1i(this.u.uLinesTex, 3);
      canvas.addEventListener('webglcontextlost', () => {
        if (this.gl === gl) this.forget(); // (not one made since)
      });
      this.gl = gl;
    } catch (error) {
      console.warn('Combined effects need WebGL:', error);
      this.failed = true;
    }
    return this.gl;
  },

  texture(gl, filter, wrap) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return texture;
  },

  forget() {
    this.gl = this.trails = null; // made again on the next draw
  },

  /* Let go of the graphics memory once nothing has drawn here for `ms` while the preview went on drawing. */
  release(ms) {
    if (!this.gl || Preview.movedAt - this.usedAt < ms) return;
    const gl = this.gl;
    this.forget();
    const lose = gl.getExtension('WEBGL_lose_context');
    gl.canvas.width = gl.canvas.height = 1;
    if (lose) lose.loseContext();
  },
};
