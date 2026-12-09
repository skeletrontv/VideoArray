/* export.js: render a set duration of the composition to an MP4 file.
 *
 * Defines: ClipReader, Exporter
 *
 * Frame by frame, not in real time: for each output frame every cell asks the schedule which clips and times
 * it shows (two while one blends into another), decodes exactly those frames (WebCodecs, through Mediabunny), and the compositor draws them into an
 * off-screen canvas that is encoded. Nothing is dropped however heavy the grid, and the result matches the
 * preview frame for frame. In Chrome the file is written straight to disk as it renders (no size limit);
 * where that isn't available it is built in memory and downloaded at the end.
 */
'use strict';

/* ── ClipReader: decoded frames of whatever clip one cell is showing ──
   Reading forward is cheap (the decoder runs a few frames ahead); a jump backwards, a clip change or a skip
   of more than a few seconds reopens the decoder at the nearest keyframe. */
class ClipReader {
  constructor(sinks) {
    this.sinks = sinks; // shared: clip id → { input, sink }
    this.clipId = null;
    this.iterator = null;
    this.current = null;
    this.upcoming = null;
  }

  sinkFor(clip) {
    let entry = this.sinks.get(clip.id);
    if (!entry) {
      const input = new Mediabunny.Input({
        source: new Mediabunny.BlobSource(clip.file),
        formats: Mediabunny.ALL_FORMATS,
      });
      entry = {
        input,
        sink: input.getPrimaryVideoTrack().then((track) => new Mediabunny.VideoSampleSink(track)),
      };
      this.sinks.set(clip.id, entry);
    }
    return entry.sink;
  }

  async open(clip, fileTime) {
    await this.close();
    const sink = await this.sinkFor(clip);
    this.clipId = clip.id;
    this.iterator = sink.samples(fileTime);
    this.current = (await this.iterator.next()).value || null;
    this.upcoming = this.current ? (await this.iterator.next()).value || null : null;
  }

  /* The frame on screen at `fileTime` (seconds, in the file's own timestamps). */
  async frameAt(clip, fileTime) {
    const current = this.current;
    const reopen =
      this.clipId !== clip.id ||
      !current ||
      fileTime < current.timestamp - 0.001 ||
      fileTime - current.timestamp > 3;
    if (reopen) await this.open(clip, fileTime);

    while (this.upcoming && this.upcoming.timestamp <= fileTime + 0.0001) {
      this.current.close();
      this.current = this.upcoming;
      this.upcoming = (await this.iterator.next()).value || null;
    }
    return this.current; // past the last frame this stays on it
  }

  async close() {
    if (this.iterator) await this.iterator.return();
    if (this.current) this.current.close();
    if (this.upcoming) this.upcoming.close();
    this.iterator = this.current = this.upcoming = null;
    this.clipId = null;
  }
}

const QUALITIES = {
  medium: () => Mediabunny.QUALITY_MEDIUM,
  high: () => Mediabunny.QUALITY_HIGH,
  'very-high': () => Mediabunny.QUALITY_VERY_HIGH,
};

const Exporter = {
  running: false,
  cancelled: false,

  /* Called from the Render button. The save dialog must open first, while the click still counts. */
  async start() {
    if (this.running) return;
    const project = Project.data;
    const name = `videoarray-${project.cols}x${project.rows}-${project.width}x${project.height}.mp4`;

    let target = null;
    let writable = null;
    if (window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: name,
          types: [{ description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }],
        });
        writable = await handle.createWritable();
        target = new Mediabunny.StreamTarget(writable, { chunked: true });
      } catch (error) {
        if (error && error.name === 'AbortError') return; // the dialog was closed
        console.warn('Save dialog unavailable, rendering in memory instead', error);
      }
    }
    if (!target) target = new Mediabunny.BufferTarget();

    this.running = true;
    this.cancelled = false;
    Preview.suspend();
    const report = (detail) => Bus.emit('export', detail);
    const startedAt = performance.now();
    try {
      const result = await this.render(project, target, report);
      if (!result) {
        if (writable) await writable.abort().catch(() => {});
        report({ state: 'cancelled' });
        return;
      }
      if (target instanceof Mediabunny.BufferTarget) this.download(target.buffer, name);
      const seconds = (performance.now() - startedAt) / 1000;
      report({
        state: 'done',
        message: `Rendered ${result.frames} frames (${result.codec}) in ${fmtTime(seconds, 0)}`,
      });
    } catch (error) {
      console.error(error);
      if (writable) await writable.abort().catch(() => {});
      report({ state: 'error', message: String(error && error.message ? error.message : error) });
    } finally {
      this.running = false;
      Preview.resume();
    }
  },

  cancel() {
    this.cancelled = true;
  },

  async pickCodec(project) {
    const size = { width: project.width, height: project.height };
    if (await Mediabunny.canEncodeVideo(project.codec, size)) return project.codec;
    const fallback = await Mediabunny.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], size);
    if (!fallback) throw new Error(`This browser can't encode ${project.width}×${project.height} video`);
    return fallback;
  },

  /* → { frames, codec }, or null when cancelled */
  async render(project, target, report) {
    const codec = await this.pickCodec(project);
    const fps = project.fps;
    const frames = Math.max(1, Math.round(project.exportDuration * fps));
    const layout = Layout.compute(project);
    const cells = project.cells;

    const canvas = new OffscreenCanvas(project.width, project.height);
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingQuality = 'high';

    const output = new Mediabunny.Output({
      format: new Mediabunny.Mp4OutputFormat({
        fastStart: target instanceof Mediabunny.BufferTarget ? 'in-memory' : false,
      }),
      target,
    });
    const source = new Mediabunny.CanvasSource(canvas, {
      codec,
      bitrate: (QUALITIES[project.quality] || QUALITIES['very-high'])(),
      keyFrameInterval: 2,
    });
    output.addVideoTrack(source, { frameRate: fps });
    await output.start();

    const sinks = new Map();
    // per cell: schedule key → ClipReader. A cell mid-blend reads two clips at once.
    const readers = cells.map(() => new Map());
    const layersByCell = new Array(cells.length);
    const startedAt = performance.now();

    try {
      for (let frame = 0; frame < frames; frame++) {
        if (this.cancelled) {
          await output.cancel();
          return null;
        }
        const time = frame / fps;
        await Promise.all(
          cells.map(async (cell, index) => {
            const state = Schedule.at(cell, time, project);
            const cellReaders = readers[index];
            const layers = state ? state.layers : [];
            layersByCell[index] = await Promise.all(
              layers.map(async (layer) => {
                let reader = cellReaders.get(layer.key);
                if (!reader) cellReaders.set(layer.key, (reader = new ClipReader(sinks)));
                // stay inside the clip: its last frame starts a little before its end
                const clip = layer.clip;
                const fileTime = clip.start + Math.min(layer.time, Math.max(0, clip.duration - 0.001));
                return { layer, sample: await reader.frameAt(clip, fileTime) };
              })
            );
            // let go of decoders for clips that have left the cell
            for (const [key, reader] of cellReaders) {
              if (!layers.some((layer) => layer.key === key)) {
                cellReaders.delete(key);
                await reader.close();
              }
            }
          })
        );

        Compositor.frame(ctx, project, layout, (index) =>
          layersByCell[index].map(({ layer, sample }) =>
            sample
              ? {
                  width: sample.displayWidth,
                  height: sample.displayHeight,
                  paint: (sx, sy, sw, sh, dx, dy, dw, dh) => sample.draw(ctx, sx, sy, sw, sh, dx, dy, dw, dh),
                  alpha: layer.alpha,
                  blend: layer.blend,
                }
              : null
          )
        );
        await source.add(time, 1 / fps);

        if (frame % 5 === 0 || frame === frames - 1) {
          const elapsed = (performance.now() - startedAt) / 1000;
          const done = (frame + 1) / frames;
          report({
            state: 'running',
            progress: done,
            message: `Frame ${frame + 1} / ${frames} · ${((frame + 1) / elapsed).toFixed(1)} fps · ${fmtTime(
              (elapsed / done) * (1 - done),
              0
            )} left`,
          });
        }
      }
      source.close();
      await output.finalize();
      return { frames, codec };
    } finally {
      for (const cellReaders of readers) {
        for (const reader of cellReaders.values()) await reader.close().catch(() => {});
      }
      for (const { input } of sinks.values()) input.dispose();
    }
  },

  download(buffer, name) {
    const url = URL.createObjectURL(new Blob([buffer], { type: 'video/mp4' }));
    const link = el('a', { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  },
};
