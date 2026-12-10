/* export.js: render a set duration of the composition to an MP4 file, a lossless PNG sequence, or
 * (through the ffmpeg helper) ProRes, FFV1, DNxHR or H.264.
 *
 * Defines: ClipReader, QUALITIES, Mp4Output, PngOutput, FFMPEG_TARGETS, AUDIO_CODECS, YUV_TAGS, Exporter
 *
 * Frame by frame, not in real time: for each output frame every cell asks the schedule which clips and times it
 * shows (two while one blends into another), decodes exactly those frames (WebCodecs, through Mediabunny), and the
 * compositor draws them into an off-screen canvas, which goes to an output. Nothing is dropped however heavy the
 * grid, and the result matches the preview frame for frame.
 *   Mp4Output: H.264 / HEVC / AV1 / VP9 through Chrome's encoder, written straight to disk as it renders
 *     (built in memory and downloaded where the save dialog isn't available).
 *   PngOutput: one lossless PNG per frame into a folder you pick, plus convert.bat / convert.sh, which turn
 *     the frames into ProRes, FFV1, DNxHR or a player-friendly H.264 with ffmpeg (browsers can't encode
 *     those themselves).
 *   HelperOutput (helper.js): the same formats in one step, through the local ffmpeg helper.
 */
'use strict';

/* ── ClipReader: decoded frames of whatever clip one cell is showing ──
   Reading forward is cheap (the decoder runs a few frames ahead); a jump backwards, a clip change or a skip
   of more than a few seconds reopens the decoder at the nearest keyframe. */
class ClipReader {
  constructor(inputs) {
    this.inputs = inputs; // shared: clip id → { input, sink }
    this.clipId = null;
    this.iterator = null;
    this.current = null;
    this.upcoming = null;
  }

  /* The file's frame reader, opened once and shared by every cell that reads the file. */
  sinkFor(clip) {
    let entry = this.inputs.get(clip.id);
    if (!entry) {
      const input = new Mediabunny.Input({
        source: new Mediabunny.BlobSource(clip.file),
        formats: Mediabunny.ALL_FORMATS,
      });
      entry = {
        input,
        sink: input.getPrimaryVideoTrack().then((track) => new Mediabunny.VideoSampleSink(track)),
      };
      this.inputs.set(clip.id, entry);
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

/* ── Mp4Output: encode in the browser ── */
class Mp4Output {
  static async pickCodec(project) {
    const size = { width: project.width, height: project.height };
    if (await Mediabunny.canEncodeVideo(project.codec, size)) return project.codec;
    const fallback = await Mediabunny.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], size);
    if (!fallback) throw new Error(`This browser can't encode ${project.width}×${project.height} video`);
    return fallback;
  }

  /* Ask where to save (must happen straight after the click). → Mp4Output, or null if the dialog was closed */
  static async choose(project) {
    const name = `${Exporter.baseName(project)}.mp4`;
    if (window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: name,
          types: [{ description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }],
        });
        const writable = await handle.createWritable();
        return new Mp4Output(name, new Mediabunny.StreamTarget(writable, { chunked: true }), writable);
      } catch (error) {
        if (error && error.name === 'AbortError') return null; // the dialog was closed
        console.warn('Save dialog unavailable, rendering in memory instead', error);
      }
    }
    return new Mp4Output(name, new Mediabunny.BufferTarget(), null);
  }

  constructor(name, target, writable) {
    this.name = name;
    this.target = target;
    this.writable = writable;
  }

  /* Set up the encoder for the frames, and for the sound if the render has any. */
  async start(project, canvas) {
    this.codec = await Mp4Output.pickCodec(project);
    this.output = new Mediabunny.Output({
      format: new Mediabunny.Mp4OutputFormat({
        fastStart: this.target instanceof Mediabunny.BufferTarget ? 'in-memory' : false,
      }),
      target: this.target,
    });
    this.source = new Mediabunny.CanvasSource(canvas, {
      codec: this.codec,
      bitrate: (QUALITIES[project.quality] || QUALITIES['very-high'])(),
      keyFrameInterval: 2,
    });
    this.output.addVideoTrack(this.source, { frameRate: project.fps });
    this.project = project;
    this.audioCodec = null;
    if (Sound.exporting(project)) {
      this.audioCodec = await Mediabunny.getFirstEncodableAudioCodec(
        this.output.format.getSupportedAudioCodecs().filter((codec) => codec === 'aac' || codec === 'opus'),
        { numberOfChannels: Math.min(2, Sound.buffer.numberOfChannels), sampleRate: Sound.buffer.sampleRate }
      );
      if (this.audioCodec) {
        this.audio = new Mediabunny.AudioBufferSource({
          codec: this.audioCodec,
          bitrate: Mediabunny.QUALITY_HIGH,
        });
        this.output.addAudioTrack(this.audio);
        this.audioDone = 0; // seconds of sound added so far
      }
    }
    await this.output.start();
  }

  async add(frame, time, duration) {
    await this.source.add(time, duration);
    await this.addSound(time + duration);
  }

  /* the sound, a second at a time, kept just ahead of the picture */
  async addSound(until) {
    if (!this.audio) return;
    const total = this.project.exportDuration;
    while (this.audioDone < Math.min(until, total) - 1e-6) {
      const seconds = Math.min(1, total - this.audioDone);
      await this.audio.add(Sound.slice(this.project, this.audioDone, seconds));
      this.audioDone += seconds;
    }
  }

  /* Add the rest of the sound and close the file (downloaded if built in memory) → what was written */
  async finish() {
    await this.addSound(Infinity);
    if (this.audio) this.audio.close();
    this.source.close();
    await this.output.finalize();
    if (this.target instanceof Mediabunny.BufferTarget) Exporter.download(this.target.buffer, this.name);
    const sound = this.audioCodec
      ? ` + ${this.audioCodec.toUpperCase()} sound`
      : Sound.exporting(this.project)
        ? ", no sound: this browser can't encode AAC or Opus"
        : '';
    return `${this.name} (${this.codec.toUpperCase()}${sound})`;
  }

  async abort() {
    if (this.output) await this.output.cancel().catch(() => {});
    if (this.writable) await this.writable.abort().catch(() => {});
  }
}

/* ── PngOutput: lossless frames, converted afterwards with ffmpeg ──
   Each target: [label, file extension, ffmpeg options]. The PNGs are full-range RGB, so every YUV target
   converts with the BT.709 matrix to video (limited) range and says so in the file. */
const FFMPEG_TARGETS = {
  none: ['PNG frames only', '', ''],
  prores_hq: ['ProRes 422 HQ (.mov)', 'mov', '-c:v prores_ks -profile:v 3 -vendor apl0 -pix_fmt yuv422p10le'],
  prores_4444: ['ProRes 4444 (.mov)', 'mov', '-c:v prores_ks -profile:v 4 -vendor apl0 -pix_fmt yuv444p10le'],
  ffv1: [
    'FFV1, truly lossless (.mkv)',
    'mkv',
    '-c:v ffv1 -level 3 -g 1 -slices 16 -slicecrc 1 -pix_fmt gbrp',
  ],
  dnxhr_hq: ['DNxHR HQ (.mov)', 'mov', '-c:v dnxhd -profile:v dnxhr_hq -pix_fmt yuv422p'],
  h264: [
    'H.264 for players and devices (.mp4)',
    'mp4',
    '-c:v libx264 -preset slow -crf 14 -pix_fmt yuv420p -movflags +faststart',
  ],
};
/* how the sound is stored, by file type */
const AUDIO_CODECS = { mov: '-c:a pcm_s16le', mkv: '-c:a flac', mp4: '-c:a aac -b:a 320k' };
const YUV_TAGS =
  '-vf scale=out_color_matrix=bt709:out_range=tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv';

class PngOutput {
  static WRITES_AT_ONCE = 4;

  /* Ask for a folder (must happen straight after the click); the frames go into a new folder inside it.
     → PngOutput, or null if the dialog was closed */
  static async choose(project) {
    if (!window.showDirectoryPicker)
      throw new Error('This browser cannot write to a folder; use Chrome or Edge.');
    let parent;
    try {
      parent = await window.showDirectoryPicker({ id: 'videoarray-frames', mode: 'readwrite' });
    } catch (error) {
      if (error && error.name === 'AbortError') return null;
      throw error;
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const name = `${Exporter.baseName(project)}-${stamp}`;
    return new PngOutput(parent, name);
  }

  constructor(parent, name) {
    this.parent = parent;
    this.name = name;
    this.pending = new Set();
  }

  /* A new folder for this render's frames. */
  async start(project, canvas) {
    this.project = project;
    this.canvas = canvas;
    this.folder = await this.parent.getDirectoryHandle(this.name, { create: true });
  }

  static frameName(frame) {
    return `frame_${String(frame + 1).padStart(6, '0')}.png`;
  }

  /* convertToBlob copies the canvas straight away, so the next frame can be drawn while this one is
     compressed and written; a few frames are kept in flight. */
  async add(frame) {
    const blobPromise = this.canvas.convertToBlob({ type: 'image/png' });
    const write = (async () => {
      const blob = await blobPromise;
      const handle = await this.folder.getFileHandle(PngOutput.frameName(frame), { create: true });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
    })();
    this.pending.add(write);
    write.finally(() => this.pending.delete(write));
    if (this.pending.size >= PngOutput.WRITES_AT_ONCE) await Promise.race(this.pending);
  }

  /* Wait for the last frames, then write the sound and the convert scripts beside them → what was written. */
  async finish() {
    await Promise.all(this.pending);
    if (Sound.exporting(this.project)) {
      const writable = await (
        await this.folder.getFileHandle('audio.wav', { create: true })
      ).createWritable();
      await writable.write(Sound.wav(this.project));
      await writable.close();
    }
    const scripts = PngOutput.scripts(this.project);
    for (const [name, text] of Object.entries(scripts)) {
      const writable = await (await this.folder.getFileHandle(name, { create: true })).createWritable();
      await writable.write(text);
      await writable.close();
    }
    const target = FFMPEG_TARGETS[this.project.ffmpegTarget] || FFMPEG_TARGETS.none;
    return target[1]
      ? `${this.name}/ (PNG frames). To make the ${target[0].replace(/ \(.*/, '')} file, double-click convert.bat in that folder (Windows) or run "sh convert.sh" there (Mac, Linux). Needs ffmpeg installed.`
      : `${this.name}/ (PNG frames, ${this.project.fps} fps).`;
  }

  async abort() {
    await Promise.allSettled(this.pending);
  }

  /* The ffmpeg command that turns the frames into the chosen file, run from inside the frames folder. */
  static command(project, percent = '%') {
    const target = FFMPEG_TARGETS[project.ffmpegTarget];
    if (!target || !target[1]) return '';
    const output = `../${Exporter.baseName(project)}.${target[1]}`;
    const colour = project.ffmpegTarget === 'ffv1' ? '' : ` ${YUV_TAGS}`;
    const sound = Sound.exporting(project) ? ` -i audio.wav ${AUDIO_CODECS[target[1]]} -shortest` : '';
    return `ffmpeg -framerate ${project.fps} -i frame_${percent}06d.png${sound}${colour} ${target[2]} "${output}"`;
  }

  static scripts(project) {
    const command = PngOutput.command(project);
    if (!command) return {};
    return {
      // %% because a .bat file reads a single % as a variable
      'convert.bat': `@echo off\r\ncd /d "%~dp0"\r\n${PngOutput.command(project, '%%')}\r\npause\r\n`,
      'convert.sh': `#!/bin/sh\ncd "$(dirname "$0")"\n${command}\n`,
    };
  }
}

/* ── Exporter: the render loop ── */
const Exporter = {
  running: false,
  cancelled: false,
  // while rendering: the frame drawn last → { canvas, frame, frames, time, length, count, layout }, for the
  // preview and the transport to show (the canvas always holds a whole frame between the render's steps)
  view: null,

  baseName(project) {
    return (
      project.renderName || `videoarray-${project.cols}x${project.rows}-${project.width}x${project.height}`
    );
  },

  /* Called from the Render button. The save dialog must open first, while the click still counts. */
  async start() {
    if (this.running) return;
    const project = Project.data;
    const report = (detail) => Bus.emit('export', detail);
    let output;
    try {
      output = await this.chooseOutput(project);
    } catch (error) {
      report({ state: 'error', message: errorText(error) });
      return;
    }
    if (!output) return; // the dialog was closed

    await this.whileRendering(async () => {
      const startedAt = performance.now();
      try {
        const result = await this.render(project, output, report);
        if (!result) {
          await output.abort();
          report({ state: 'cancelled' });
          return;
        }
        const seconds = (performance.now() - startedAt) / 1000;
        report({
          state: 'done',
          message: `Rendered ${result.frames} frames in ${fmtTime(seconds, 0)}: ${result.wrote}`,
        });
      } catch (error) {
        console.error(error);
        await output.abort();
        report({ state: 'error', message: errorText(error) });
      }
    });
  },

  cancel() {
    this.cancelled = true;
  },

  /* ask where the render goes, by the project's format → the output, or null if the dialog was closed */
  chooseOutput(project) {
    if (project.format === 'png') return PngOutput.choose(project);
    if (project.format === 'ffmpeg') return HelperOutput.choose(project);
    return Mp4Output.choose(project);
  },

  /* run `task` with the preview paused and the sound reading the analysed track, never the live input */
  async whileRendering(task) {
    this.running = true;
    this.cancelled = false;
    this.view = null;
    Preview.suspend();
    Sound.rendering = true;
    Bus.emit('export', { state: 'running', progress: 0, message: 'Starting…' });
    try {
      await task();
    } finally {
      this.running = false;
      this.view = null;
      Sound.rendering = false;
      Preview.resume();
    }
  },

  /* Called from the Render batch button: one folder (or the helper) for every render, then each in turn. */
  async startBatch() {
    if (this.running) return;
    const project = Project.data;
    const report = (detail) => Bus.emit('export', detail);
    const list = Batch.variations(project);
    if (!list.length) return;
    let makeOutput;
    try {
      makeOutput = await this.chooseBatchOutput(project);
    } catch (error) {
      report({ state: 'error', message: errorText(error) });
      return;
    }
    if (!makeOutput) return; // the folder dialog was closed

    await this.whileRendering(async () => {
      const startedAt = performance.now();
      const done = [];
      let output = null;
      try {
        for (let index = 0; index < list.length; index++) {
          const { label, project: variant } = list[index];
          output = await makeOutput(variant);
          // the progress of this render, as part of the whole batch
          const prefix = `[${index + 1}/${list.length}] ${label}: `;
          const result = await this.render(variant, output, (detail) =>
            report(
              Object.assign({}, detail, {
                progress: (index + (detail.progress || 0)) / list.length,
                message: prefix + (detail.message || ''),
                batch: { index: index + 1, count: list.length, label },
              })
            )
          );
          if (!result) {
            await output.abort();
            report({
              state: 'cancelled',
              message: done.length ? `Cancelled after ${done.length} renders.` : '',
            });
            return;
          }
          done.push(result.wrote);
          output = null;
        }
        const seconds = (performance.now() - startedAt) / 1000;
        report({
          state: 'done',
          message: `Rendered ${done.length} in ${fmtTime(seconds, 0)}: ${done.join(' · ')}`,
        });
      } catch (error) {
        console.error(error);
        if (output) await output.abort();
        report({ state: 'error', message: errorText(error) });
      }
    });
  },

  /* Where a batch's files go, asked once, straight after the click → (variant project) → its output; or null
     if the folder dialog was closed. Without a folder picker, MP4s are built in memory and downloaded. */
  async chooseBatchOutput(project) {
    if (project.format === 'ffmpeg') {
      await HelperOutput.choose(project); // throws if the helper can't render
      return async () => new HelperOutput();
    }
    let folder = null;
    if (window.showDirectoryPicker) {
      try {
        folder = await window.showDirectoryPicker({ id: 'videoarray-batch', mode: 'readwrite' });
      } catch (error) {
        if (error && error.name === 'AbortError') return null;
        throw error;
      }
    } else if (project.format === 'png') {
      throw new Error('This browser cannot write to a folder; use Chrome or Edge.');
    }
    return async (variant) => {
      const name = Exporter.baseName(variant);
      if (project.format === 'png') return new PngOutput(folder, name);
      if (!folder) return new Mp4Output(`${name}.mp4`, new Mediabunny.BufferTarget(), null);
      const handle = await folder.getFileHandle(`${name}.mp4`, { create: true });
      const writable = await handle.createWritable();
      return new Mp4Output(`${name}.mp4`, new Mediabunny.StreamTarget(writable, { chunked: true }), writable);
    };
  },

  /* Draw every frame of `project` and hand it to `output` → { frames, wrote }, or null when cancelled.
     With the timeline on, each frame draws the scene playing then (Scenes.at), with its own grid. */
  async render(project, output, report) {
    const fps = project.fps;
    const frames = Math.max(1, Math.round(project.exportDuration * fps));
    // the cells are drawn into `base`, then copied onto `out` with the Look and the Frame (Compositor.finish)
    const out = this.drawingCanvas(project);
    const base = this.drawingCanvas(project);
    await output.start(project, out.canvas);

    // files open for decoding (shared), and per cell: layer key → ClipReader (two while a cell blends)
    const reading = { inputs: new Map(), readers: [] };
    const mosh = Mosh.state();
    // loop mode with mosh: draw the last frames first (and throw them away), so frame 0 has the same past
    const preroll = Mosh.preroll(project);
    const startedAt = performance.now();
    let shown = null; // the scene drawn last frame
    let layout = null;
    try {
      for (let step = -preroll; step < frames; step++) {
        if (this.cancelled) return null;
        const frame = step < 0 ? frames + step : step;
        const time = frame / fps;
        const scene = Scenes.at(project, time);
        if (scene !== shown) {
          shown = scene;
          layout = Layout.compute(scene);
          await this.fitReaders(reading, scene.cells.length);
        }
        const pictures = await this.readCells(reading, scene, layout, time);
        Compositor.cells(base.ctx, scene, layout, (index) => pictures[index], true, time);
        Compositor.finish(out.ctx, base.canvas, 1, scene, layout, time, mosh);
        if (step < 0) continue;
        const count = this.view ? this.view.count + 1 : 1;
        this.view = { canvas: out.canvas, frame, frames, time, length: frames / fps, count, layout };
        await output.add(frame, time, 1 / fps);
        if (frame % 5 === 0 || frame === frames - 1) this.progress(report, frame, frames, startedAt);
      }
      return { frames, wrote: await output.finish() };
    } finally {
      for (const readers of reading.readers) {
        for (const reader of readers.values()) await reader.close().catch(() => {});
      }
      for (const { input } of reading.inputs.values()) input.dispose();
    }
  },

  /* an off-screen canvas the size of the output → { canvas, ctx } */
  drawingCanvas(project) {
    const canvas = new OffscreenCanvas(project.width, project.height);
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingQuality = 'high';
    return { canvas, ctx };
  },

  /* one set of readers per cell; cells a new scene doesn't have let go of their decoders */
  async fitReaders(reading, count) {
    while (reading.readers.length < count) reading.readers.push(new Map());
    for (let index = count; index < reading.readers.length; index++) {
      for (const reader of reading.readers[index].values()) await reader.close();
      reading.readers[index].clear();
    }
  },

  /* decode what every cell shows at `time` → per cell, its layers as pictures for Compositor.cells */
  readCells(reading, scene, layout, time) {
    return Promise.all(
      scene.cells.map(async (cell, index) => {
        const rect = layout.rects[index];
        const state = rect ? Schedule.at(cell, time, scene) : null;
        const layers = state ? state.layers : [];
        const readers = reading.readers[index];
        // a clip across several cells reads the full-size file where the proxy isn't sharp enough
        const spanning = !!rect && (rect.w > layout.cellW + 1 || rect.h > layout.cellH + 1);
        const pictures = await Promise.all(
          layers.map(async (layer) => {
            let reader = readers.get(layer.key);
            if (!reader) readers.set(layer.key, (reader = new ClipReader(reading.inputs)));
            const sample = await this.readLayer(reader, layer, spanning, scene);
            return sample ? this.picture(layer, sample) : null;
          })
        );
        // let go of decoders for clips that have left the cell
        for (const [key, reader] of readers) {
          if (!layers.some((layer) => layer.key === key)) {
            readers.delete(key);
            await reader.close();
          }
        }
        return pictures;
      })
    );
  },

  /* the decoded frame a layer shows (a VideoSample, kept open by its reader), or null */
  readLayer(reader, layer, spanning, scene) {
    // the proxy where it's sharp enough (Media.forRender); both count time from their first frame
    const clip = Media.forRender(layer.clip, spanning, scene);
    // stay inside the clip: its last frame starts a little before its end
    const length = clip.isProxy ? clip.duration : layer.clip.fileDuration || layer.clip.duration;
    return reader.frameAt(clip, clip.start + Math.min(layer.time, Math.max(0, length - 0.001)));
  },

  /* a decoded frame as a picture for Compositor.cells */
  picture(layer, sample) {
    return {
      width: sample.displayWidth,
      height: sample.displayHeight,
      paint: (target, sx, sy, sw, sh, dx, dy, dw, dh) => sample.draw(target, sx, sy, sw, sh, dx, dy, dw, dh),
      alpha: layer.alpha,
      blend: layer.blend,
      overlay: layer.overlay,
      id: layer.key,
    };
  },

  /* the progress line: frames done, speed and time left */
  progress(report, frame, frames, startedAt) {
    const elapsed = (performance.now() - startedAt) / 1000;
    const done = (frame + 1) / frames;
    const speed = (frame + 1) / elapsed;
    const left = fmtTime((elapsed / done) * (1 - done), 0);
    report({
      state: 'running',
      progress: done,
      frame: frame + 1,
      frames,
      speed,
      left,
      message: `Frame ${frame + 1} / ${frames} · ${speed.toFixed(1)} fps · ${left} left`,
    });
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
