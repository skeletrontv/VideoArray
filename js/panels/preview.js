/* panels/preview.js: the Preview section (left, this computer's playback settings) and the transport bar under the preview (play, scrub, time, frame-rate readout).
 *
 * Adds to UI: buildPreviewSettings, refreshPreviewSettings, refreshPreviewNote, showPreviewSettings, buildTransport, refreshFps, refreshTransport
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
    const rate = this.select(
      [
        ['0', "Composition's"],
        ['60', '60 max'],
        ['50', '50 max'],
        ['30', '30 max'],
        ['25', '25 max'],
        ['24', '24 max'],
        ['20', '20 max'],
        ['15', '15 max'],
        ['12', '12 max'],
      ],
      (value) => Preview.setSetting('fpsCap', Number(value))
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
    this.previewNote = el('div.note');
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

  refreshPreviewNote() {
    const stats = Preview.stats;
    const note = this.previewNote;
    if (!note) return;
    if (!stats || !stats.open) {
      note.textContent = '';
      return;
    }
    const gpu = stats.open - stats.cpu;
    note.textContent =
      `${stats.open} video${stats.open === 1 ? '' : 's'} open: ` +
      [stats.cpu ? `${stats.cpu} on the processor` : '', gpu ? `${gpu} on the graphics card` : '']
        .filter(Boolean)
        .join(', ');
  },

  /* open the Preview section (from the frame-rate readout) */
  showPreviewSettings() {
    const section = document.querySelector('section[data-key="preview"]');
    if (section.classList.contains('collapsed')) section.querySelector(':scope > h2').click();
    section.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },

  buildTransport() {
    this.play = $('#play');
    this.play.onclick = () => Clock.toggle();
    $('#to-start').onclick = () => Clock.seek(0);
    this.scrub = $('#scrub');
    this.scrub.oninput = () => Clock.seek((Number(this.scrub.value) / 1000) * Project.data.exportDuration);
    this.timeLabel = $('#time');
    this.fpsLabel = $('#fps');
    this.fpsLabel.onclick = () => this.showPreviewSettings();
    Bus.on('stats', () => this.refreshFps());
  },

  /* the preview's frame rate, and how the clips' decoders keep up (Preview.measure) */
  refreshFps() {
    const stats = Preview.stats;
    const label = this.fpsLabel;
    if (!stats || !stats.live) {
      label.textContent = '– fps';
      label.classList.remove('warn');
      label.title = 'Frame rate: shown while playing';
      return;
    }
    const fps = Math.round(stats.fps);
    const dropped = Math.round(stats.dropped * 100);
    label.textContent = `${fps} fps${dropped ? ` · ${dropped}% dropped` : ''}`;
    label.classList.toggle('warn', stats.fps < stats.target * 0.9 || stats.dropped > 0.05);
    const decoding = stats.cpu
      ? stats.cpu === stats.open
        ? ', all decoded on the processor'
        : `, ${stats.cpu} decoded on the processor`
      : '';
    label.title =
      `Preview: ${stats.fps.toFixed(1)} of ${stats.target} frames a second drawn (${
        stats.capped ? 'the Preview frame-rate cap' : "the composition's frame rate"
      } is the most it draws).\nClips: ${stats.clipFps.toFixed(1)} frames a second each, on average, from ` +
      `${stats.playing} playing videos (${stats.open} open${decoding}).\nDropped: ${(
        stats.dropped * 100
      ).toFixed(
        1
      )}% of their frames came too late to show.\n\nIf the preview falls short or frames drop: make proxies, ` +
      `try the other Decode in the Preview settings (click here), use fewer cells or fewer blends at once, or ` +
      `turn off textures in the Look.`;
  },

  refreshTransport() {
    const length = Project.data.exportDuration;
    this.play.textContent = Clock.playing ? '❚❚ Pause' : '▶ Play';
    this.play.classList.toggle('on', Clock.playing);
    document.body.classList.toggle('playing', Clock.playing);
    if (document.activeElement !== this.scrub)
      this.scrub.value = String(Math.round((Clock.time / length) * 1000));
    this.timeLabel.textContent = `${fmtTime(Clock.time)} / ${fmtTime(length)}`;
  },
});
