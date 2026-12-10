/* panels/preview.js: the Preview section (left panel: how this computer plays the preview) and the transport
 * bar under the preview (play, back to the start, scrub, time, frame-rate readout).
 *
 * Adds to UI: buildPreviewSettings, refreshPreviewSettings, refreshPreviewNote, showPreviewSettings,
 *             buildTransport, refreshTransport, refreshFps, fpsTooltip
 *
 * The settings are Preview.settings (preview.js), kept in this browser, never in the project. Preview.measure
 * reports how playback is going once a second (Bus 'stats' → Preview.stats), which the readout shows.
 */
'use strict';

UI.SECTION_INFO.preview =
  "How this computer plays the preview. These settings stay in this browser; they don't change the project or the render.\n\nDecode: Processor (the default) decodes proxies and other small clips (480p or under) on the processor. Many small videos tie up the graphics card's video decoder, while the processor gets through a 240p frame in a fraction of a millisecond. Bigger clips always use the graphics card. Graphics card plays everything with Chrome's video player, which uses the graphics card's video decoder: try it if Task Manager shows the processor (CPU) near its limit, or the frame-rate readout drops frames.\n\nFrame rate: the most frames a second the preview draws. With 30, a 60 fps composition previews at 30 (except with Mosh on, which needs every frame). The render always uses the composition's frame rate.\n\nSize: Half draws the preview at half resolution: softer, but less work for the graphics card on a big or high-resolution screen.\n\nClick the frame-rate readout under the preview to come here.";

Object.assign(UI, {
  buildPreviewSettings() {
    const decode = this.select(
      [
        ['cpu', 'Processor'],
        ['gpu', 'Graphics card'],
      ],
      (value) => Preview.setSetting('decode', value)
    );
    const caps = [60, 50, 30, 25, 24, 20, 15, 12].map((fps) => [String(fps), `${fps} max`]);
    const rate = this.select([['0', "Composition's"], ...caps], (value) =>
      Preview.setSetting('fpsCap', Number(value))
    );
    const size = this.select(
      [
        ['1', 'Full'],
        ['0.5', 'Half'],
      ],
      (value) => Preview.setSetting('size', Number(value))
    );
    decode.id = 'preview-decode';
    rate.id = 'preview-rate';
    size.id = 'preview-size';
    this.previewControls = { decode, rate, size };
    this.previewNote = el('div.note'); // how many videos are open, and where they decode
    $('#preview-settings').append(
      this.row('Decode', decode),
      this.row('Frame rate', rate),
      this.row('Size', size),
      this.previewNote
    );
    Bus.on('stats', () => this.refreshPreviewNote());
    Bus.on('preview-settings', () => this.refreshPreviewSettings());
    this.refreshPreviewSettings();
  },

  refreshPreviewSettings() {
    const settings = Preview.settings;
    const { decode, rate, size } = this.previewControls;
    decode.value = settings.decode;
    rate.value = String(settings.fpsCap);
    size.value = String(settings.size);
    this.refreshPreviewNote();
  },

  /* "9 videos open: 7 on the processor, 2 on the graphics card" */
  refreshPreviewNote() {
    const stats = Preview.stats;
    const note = this.previewNote;
    if (!note) return;
    if (!stats || !stats.open) {
      note.textContent = '';
      return;
    }
    const onGpu = stats.open - stats.cpu;
    const where = [stats.cpu && `${stats.cpu} on the processor`, onGpu && `${onGpu} on the graphics card`];
    note.textContent = `${plural(stats.open, 'video')} open: ${where.filter(Boolean).join(', ')}`;
  },

  /* Open the Preview section and bring it into view (clicking the frame-rate readout does this). */
  showPreviewSettings() {
    const section = document.querySelector('section[data-key="preview"]');
    if (section.classList.contains('collapsed')) section.querySelector(':scope > h2').click();
    section.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },

  /* ── the transport bar (its buttons are in index.html) ── */

  buildTransport() {
    this.play = $('#play');
    this.play.onclick = () => Clock.toggle();
    $('#to-start').onclick = () => Clock.seek(0);
    this.scrub = $('#scrub'); // 0–1000 over the render length
    this.scrub.oninput = () => Clock.seek((Number(this.scrub.value) / 1000) * Project.data.exportDuration);
    this.timeLabel = $('#time');
    this.fpsLabel = $('#fps');
    this.fpsLabel.onclick = () => this.showPreviewSettings();
    Bus.on('stats', () => this.refreshFps());
  },

  /* Play / Pause, the scrub bar and the time (every tick while playing, and on seeks). */
  refreshTransport() {
    const length = Project.data.exportDuration;
    this.play.textContent = Clock.playing ? '❚❚ Pause' : '▶ Play';
    this.play.classList.toggle('on', Clock.playing);
    document.body.classList.toggle('playing', Clock.playing);
    if (document.activeElement !== this.scrub)
      this.scrub.value = String(Math.round((Clock.time / length) * 1000));
    this.timeLabel.textContent = `${fmtTime(Clock.time)} / ${fmtTime(length)}`;
  },

  /* "30 fps", or "24 fps · 4% dropped" in red when the preview can't keep up (Preview.measure, once a second). */
  refreshFps() {
    const stats = Preview.stats;
    const label = this.fpsLabel;
    if (!stats || !stats.live) {
      label.textContent = '– fps';
      label.classList.remove('warn');
      label.title = 'Frame rate: shown while playing';
      return;
    }
    const dropped = Math.round(stats.dropped * 100);
    label.textContent = `${Math.round(stats.fps)} fps${dropped ? ` · ${dropped}% dropped` : ''}`;
    label.classList.toggle('warn', stats.fps < stats.target * 0.9 || stats.dropped > 0.05);
    label.title = this.fpsTooltip(stats);
  },

  /* The readout's hover text: what it measured, and what to try when it falls short. */
  fpsTooltip(stats) {
    const limit = stats.capped ? 'the Preview frame-rate cap' : "the composition's frame rate";
    let decoding = '';
    if (stats.cpu && stats.cpu === stats.open) decoding = ', all decoded on the processor';
    else if (stats.cpu) decoding = `, ${stats.cpu} decoded on the processor`;
    return [
      `Preview: ${stats.fps.toFixed(1)} of ${stats.target} frames a second drawn (${limit} is the most it draws).`,
      `Clips: ${stats.clipFps.toFixed(1)} frames a second each, on average, from ${stats.playing} playing ` +
        `videos (${stats.open} open${decoding}).`,
      `Dropped: ${(stats.dropped * 100).toFixed(1)}% of their frames came too late to show.`,
      '',
      'If the preview falls short or frames drop: make proxies, try the other Decode in the Preview settings ' +
        '(click here), use fewer cells or fewer blends at once, or turn off textures in the Look.',
    ].join('\n');
  },
});
