/* pixelreader.js: reads small pictures back from the graphics card without waiting for it, for the preview.
 *
 * Defines: PixelReader
 *
 * getImageData on a picture the card has drawn holds the page up until the card has done all it was given: some 50 ms
 * a time on the user's laptop. PixelReader.read(key, canvas) asks for the picture and hands over the latest one that has
 * arrived for `key`, usually the frame before's. Only for a preview that plays on: a render, and a paused preview, need
 * this very frame, and wait for it. (WebGL 2: a pixel buffer and a fence, in a small context of its own.)
 */
'use strict';

const PixelReader = {
  OLD: 250, //    ms: a picture older than this belongs to another moment
  UNUSED: 1000, // ms: a buffer nobody asked for this long goes
  gl: null,
  failed: false, // no WebGL 2 here, or it was lost: the caller reads the slow way
  slots: new Map(), // key → { buffer, size, fence, asked, data, made, used }

  setup() {
    if (this.gl || this.failed) return this.gl;
    const canvas = new OffscreenCanvas(1, 1);
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false });
    this.failed = !gl;
    if (!gl) return null;
    canvas.addEventListener('webglcontextlost', () => {
      this.gl = null;
      this.failed = true;
      this.slots.clear();
    });
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    return (this.gl = gl);
  },

  /* → the latest picture of `canvas` asked for under `key` (RGBA, its size), null while there is none, undefined where
     this can't be done */
  read(key, canvas) {
    const gl = this.setup();
    if (!gl) return undefined;
    const now = performance.now();
    const { width, height } = canvas;
    for (const [other, slot] of this.slots)
      if (now - slot.used > this.UNUSED) {
        gl.deleteBuffer(slot.buffer);
        if (slot.fence) gl.deleteSync(slot.fence);
        this.slots.delete(other);
      }
    key = `${key}|${width}x${height}`;
    let slot = this.slots.get(key);
    if (!slot) {
      slot = { buffer: gl.createBuffer(), size: width * height * 4, fence: null, data: null, made: 0 };
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, slot.size, gl.STREAM_READ);
      this.slots.set(key, slot);
    }
    slot.used = now;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buffer);
    if (slot.fence) {
      const state = gl.clientWaitSync(slot.fence, 0, 0);
      if (state === gl.ALREADY_SIGNALED || state === gl.CONDITION_SATISFIED) {
        slot.data ||= new Uint8ClampedArray(slot.size);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, slot.data);
        slot.made = slot.asked;
      }
      if (state !== gl.TIMEOUT_EXPIRED) {
        gl.deleteSync(slot.fence);
        slot.fence = null;
      }
    }
    if (!slot.fence) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      slot.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      slot.asked = now;
      gl.flush();
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return slot.data && now - slot.made < this.OLD ? slot.data : null;
  },
};
