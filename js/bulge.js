/* bulge.js: cells seen on the glass of an old monitor: the picture swells towards you, its corners round off, its
 * edges darken and its colours part a little there.
 *
 * Defines: BULGE_VS, BULGE_FS, Bulge
 *
 * look.bulge turns it on for every cell, cell.bulge ('auto' | 'on' | 'off') for one, look.bulgeAmount is how much.
 * Compositor.finishOver calls draw() last of all, so whatever is on the cell bends with it (a clip, a camera, an image, a
 * live source, the Look, the Frame, logos, the countdown), in the preview and the render alike. One WebGL pass: the
 * finished picture goes to the graphics card once, each bulged cell is drawn from it, and they're copied back over
 * themselves. A span is one screen, or with bezels one for each monitor behind it.
 *
 * The Screens live sources have a monitor of their own (gen.crt), with the same curve: on a bulged cell it leaves
 * the bending to this (GenScreens.flat).
 */
'use strict';

const BULGE_VS = `
attribute vec2 a;
uniform vec4 uRect; // canvas pixels, from the top left
uniform vec2 uSize;
varying vec2 q;     // the cell, -1 to 1 each way
void main(){
  q = a * 2. - 1.;
  vec2 p = (uRect.xy + a * uRect.zw) / uSize;
  gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.);
}`;

const BULGE_FS = `
precision highp float;
varying vec2 q;
uniform sampler2D uPicture;
uniform vec4 uRect;
uniform vec2 uSize;
uniform float uAmount;
vec3 at(vec2 s){ // never past the cell's own edge pixels
  vec2 p = uRect.xy + clamp((s * .5 + .5) * uRect.zw, vec2(.5), uRect.zw - .5);
  return texture2D(uPicture, p / uSize).rgb;
}
void main(){
  vec2 s = q * (1. + uAmount * .13 * dot(q.yx, q.yx) * vec2(.8, 1.));
  s *= 1. - uAmount * .05;
  vec2 e = 1. - abs(s);
  float glass = smoothstep(0., .012, min(e.x, e.y));
  vec2 pull = s * dot(s, s) * uAmount * .0036;
  vec3 c = vec3(at(s + pull).r, at(s).g, at(s - pull).b);
  c *= 1. - uAmount * .38 * smoothstep(.5, 1.9, dot(s, s));
  gl_FragColor = vec4(c * glass, 1.);
}`;

const Bulge = {
  FULL: 1.6, // what uAmount is at 100 %
  gl: null,
  failed: false,
  warm: false, // its pictures arrive (a new WebGL canvas can hand over black ones at first)

  on(cell, project) {
    return cell.bulge === 'on' || (cell.bulge !== 'off' && !!project.look.bulge);
  },
  any(project) {
    return project.look.bulgeAmount > 0 && project.cells.some((cell) => this.on(cell, project));
  },

  /* → the screens to bend, in output pixels */
  screens(project, layout) {
    return layout.rects.flatMap((rect, index) => {
      if (!rect || !this.on(project.cells[index], project)) return [];
      const col = index % project.cols;
      const row = Math.floor(index / project.cols);
      const span = layout.bezels.length && project.spans.find((s) => s.col === col && s.row === row);
      if (!span) return [rect];
      return layout.grid.filter((_, i) => {
        const x = (i % project.cols) - col;
        const y = Math.floor(i / project.cols) - row;
        return x >= 0 && y >= 0 && x < span.cols && y < span.rows;
      });
    });
  },

  setup() {
    if (this.gl && !this.gl.isContextLost()) return true;
    if (this.failed) return false;
    const canvas = new OffscreenCanvas(1, 1);
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false });
    if (!gl) {
      this.failed = true;
      console.warn('Bulge needs WebGL');
      return false;
    }
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, BULGE_VS],
      [gl.FRAGMENT_SHADER, BULGE_FS],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      this.failed = !gl.isContextLost();
      if (this.failed) console.warn('Bulge:', gl.getProgramInfoLog(program));
      return false;
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    this.u = Object.fromEntries(
      ['uRect', 'uSize', 'uAmount'].map((name) => [name, gl.getUniformLocation(program, name)])
    );
    this.gl = gl;
    this.warm = false;
    return true;
  },

  ready() {
    if (!this.setup()) return false;
    if (this.warm) return true;
    const { gl } = this;
    const probe = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    probe.drawImage(gl.canvas, 0, 0, 1, 1, 0, 0, 1, 1);
    this.warm = probe.getImageData(0, 0, 1, 1).data[0] > 200;
    return this.warm;
  },

  /* before a render: its first frame bends too (scenes with a bulge of their own included) */
  async settle() {
    for (let tries = 0; tries < 40 && !this.failed && !this.ready(); tries++)
      await new Promise((resolve) => setTimeout(resolve, 50));
  },

  /* Bend the bulged cells of the finished picture on ctx (which draws in output pixels). A clip on ctx holds. */
  draw(ctx, project, layout) {
    if (!this.any(project)) return;
    if (!this.ready()) {
      if (Cameras.live && !this.failed) Preview.dirty = true; // (the preview: again next frame)
      return;
    }
    const { gl, u } = this;
    const { canvas } = ctx;
    const { width, height } = canvas;
    if (gl.canvas.width !== width || gl.canvas.height !== height) {
      gl.canvas.width = width;
      gl.canvas.height = height;
    }
    const t = ctx.getTransform();
    const rects = this.screens(project, layout).map((rect) => {
      const x = Math.round(rect.x * t.a + t.e);
      const y = Math.round(rect.y * t.d + t.f);
      const w = Math.round((rect.x + rect.w) * t.a + t.e) - x;
      return [x, y, w, Math.round((rect.y + rect.h) * t.d + t.f) - y];
    });
    gl.viewport(0, 0, width, height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, canvas);
    gl.uniform2f(u.uSize, width, height);
    gl.uniform1f(u.uAmount, project.look.bulgeAmount * this.FULL);
    for (const rect of rects) {
      gl.uniform4f(u.uRect, ...rect);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.imageSmoothingEnabled = false;
    for (const [x, y, w, h] of rects) if (w > 0 && h > 0) ctx.drawImage(gl.canvas, x, y, w, h, x, y, w, h);
    ctx.restore();
  },

  /* nothing bulges any more: its memory goes (Preview.tidy) */
  release(project) {
    if (!this.gl || this.any(project)) return;
    const lose = this.gl.getExtension('WEBGL_lose_context');
    this.gl.canvas.width = this.gl.canvas.height = 1;
    if (lose) lose.loseContext();
    this.gl = null;
  },
};
