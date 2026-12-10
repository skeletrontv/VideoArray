/* helper.js: the "ffmpeg helper" export, through the local ffmpeg helper.
 *
 * Defines: FfmpegHelper, HelperOutput
 *
 * The helper (start-ffmpeg-helper.bat on Windows, start-ffmpeg-helper.command on a Mac; tools/ffmpeg-helper.*)
 * listens on this computer at localhost:47800. Each rendered frame is read back from the canvas as RGBA and
 * posted to it; the helper pipes it into ffmpeg, which writes the chosen format into the helper's output
 * folder. The page only ever names a format from the helper's own list, never a command.
 */
'use strict';

const FfmpegHelper = {
  URL: 'http://localhost:47800',
  status: null, // the last /status answer, or null when the helper isn't reachable
  checked: false,

  /* Ask the helper how it is → its status ({ app, ffmpeg, targets, busy, … }), or null if it isn't running */
  async check() {
    try {
      const response = await fetch(`${this.URL}/status`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(2000),
      });
      const status = await response.json();
      this.status = status && status.app === 'videoarray-ffmpeg-helper' ? status : null;
    } catch {
      this.status = null;
    }
    this.checked = true;
    Bus.emit('helper');
    return this.status;
  },

  /* POST and return the JSON answer; a refusal becomes an Error with the helper's message. */
  async post(path, body, type = 'application/json') {
    let response;
    try {
      response = await fetch(`${this.URL}${path}`, {
        method: 'POST',
        body,
        headers: { 'Content-Type': type },
      });
    } catch {
      throw new Error('Lost contact with the ffmpeg helper (was its window closed?).');
    }
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(answer.error || `The ffmpeg helper answered ${response.status}`);
    return answer;
  },

  /* While the format is picked, check every few seconds so the panel shows when the helper starts or stops. */
  watch(on) {
    clearInterval(this.timer);
    this.timer = null;
    if (!on) return;
    this.check();
    this.timer = setInterval(() => {
      if (!Exporter.running) this.check();
    }, 3000);
  },
};

class HelperOutput {
  /* → HelperOutput (throws with what to do if the helper or ffmpeg is missing) */
  static async choose() {
    const status = await FfmpegHelper.check();
    if (!status) {
      throw new Error(
        "The ffmpeg helper isn't running. Double-click start-ffmpeg-helper.bat in the VideoArray folder " +
          '(Mac: start-ffmpeg-helper.command), keep its window open, and render again.'
      );
    }
    if (!status.ffmpeg) {
      throw new Error(
        "The ffmpeg helper can't find ffmpeg. Install it (Windows: winget install ffmpeg, or put ffmpeg.exe in " +
          'the VideoArray folder; Mac: brew install ffmpeg), then close the helper window and start it again.'
      );
    }
    if (status.busy) throw new Error('The ffmpeg helper is busy with another render.');
    return new HelperOutput();
  }

  /* Start a render in the helper: the format, the size, and the sound (sent first, as a WAV). */
  async start(project, canvas) {
    this.ctx = canvas.getContext('2d');
    this.width = canvas.width;
    this.height = canvas.height;
    const targets = (FfmpegHelper.status && FfmpegHelper.status.targets) || {};
    this.target = targets[project.ffmpegTarget]
      ? project.ffmpegTarget
      : Object.keys(targets)[0] || 'prores_hq';
    // the sound goes first, as a WAV file the helper keeps until the render ends (helpers from version 2)
    let audio;
    if (Sound.exporting(project) && FfmpegHelper.status.audio) {
      audio = (await FfmpegHelper.post('/audio', Sound.wav(project), 'audio/wav')).audio;
    }
    this.withoutSound = Sound.exporting(project) && !FfmpegHelper.status.audio;
    const answer = await FfmpegHelper.post(
      '/start',
      JSON.stringify({
        width: this.width,
        height: this.height,
        fps: project.fps,
        target: this.target,
        name: Exporter.baseName(project),
        audio,
      })
    );
    this.job = answer.job;
    this.file = answer.file;
    this.sending = null;
  }

  /* The pixels are copied straight away, so the next frame can be drawn while this one is sent; one frame is
     in flight at a time so they arrive in order. */
  async add() {
    // as a Blob: Chrome uploads those about twice as fast as a typed array
    const pixels = new Blob([this.ctx.getImageData(0, 0, this.width, this.height).data]);
    if (this.sending) await this.sending;
    this.sending = FfmpegHelper.post(`/frame?job=${this.job}`, pixels, 'application/octet-stream');
  }

  /* Wait for the last frame, then let ffmpeg finish the file → where it was saved. */
  async finish() {
    if (this.sending) await this.sending;
    const answer = await FfmpegHelper.post(`/finish?job=${this.job}`, '');
    return `saved ${answer.file}${
      this.withoutSound ? ' (without sound: restart the helper window to get the version that adds it)' : ''
    }`;
  }

  async abort() {
    if (this.sending) await this.sending.catch(() => {});
    if (this.job) await FfmpegHelper.post(`/cancel?job=${this.job}`, '').catch(() => {});
  }
}
