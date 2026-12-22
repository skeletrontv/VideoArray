/* clipwriter.js: writing the clips made in the app (test cards, loops, formatted clips, face clips) as MP4 files.
 *
 * Defines: ClipWriter
 */
'use strict';

const ClipWriter = {
  /* The pictures `draw` puts on `canvas` as an MP4 File called `name`, made in memory. `draw(add)` draws one picture
     after another, awaiting add(time, duration) (seconds) after each; if it returns false or fails, nothing is made
     (→ null, or the error). `fps`: when every picture lasts as long. */
  async write(canvas, { name, bitrate = Mediabunny.QUALITY_HIGH, fps = 0 }, draw) {
    const { width, height } = canvas;
    const codec = await Mediabunny.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height });
    if (!codec) throw new Error("This browser can't encode video at this size");
    const target = new Mediabunny.BufferTarget();
    const format = new Mediabunny.Mp4OutputFormat({ fastStart: 'in-memory' });
    const output = new Mediabunny.Output({ format, target });
    const source = new Mediabunny.CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 1 });
    output.addVideoTrack(source, fps ? { frameRate: fps } : {});
    await output.start();
    let whole = false;
    try {
      whole = (await draw((time, duration) => source.add(time, duration))) !== false;
    } finally {
      if (!whole) await output.cancel().catch(() => {}); // lets go of the encoder
    }
    if (!whole) return null;
    source.close();
    await output.finalize();
    return new File([target.buffer], name, { type: 'video/mp4' });
  },
};
