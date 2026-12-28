/* panels/preview.js: the Preview section (left panel: how this computer plays the preview). The transport bar
 * under the preview is panels/transport.js.
 *
 * Adds to UI: buildPreviewSettings, refreshPreviewSettings, refreshPreviewNote,
 *             qualitySelect, capSelect, toggleMonitorView, toggleWallView, toggleQuality, compareEffects
 *
 * The settings are Preview.settings (preview.js), kept in this browser, never in the project. Preview.measure
 * reports how playback is going once a second (Bus 'stats' → Preview.stats), which the play bar's FPS box shows.
 */
'use strict';

UI.SECTION_INFO.preview =
  "How this computer plays the preview. These settings stay in this browser; they don't change the project or the render.\n\nQuality: how big the preview is drawn, of its size on screen. 100% and 75% draw everything as the render does, 75% a little softer. 50% (Q) and 25% are for live shows on slow computers: besides being smaller they scale the clips the quick way, work the glitch transitions and glitch reactions out on fewer pixels (their blocks and streaks are coarser and fall a little differently from the render), and keep the frame-rate cap with Mosh on (its trails then fade a little faster).\n\nAuto (the default) is 100% for as long as this computer keeps up. When it falls behind for a couple of seconds it gets lighter one step at a time: 75%, then 50%, then 20 frames a second, then without grain, dust, scanlines, VHS and Mosh. With time to spare for half a minute it takes a step back. Hover the Quality or FPS box on the play bar to see the step it's on. The render is always 100%.\n\nDecode: Processor (the default) decodes proxies and other small clips (480p or under) on the processor. Many small videos tie up the graphics card's video decoder, while the processor gets through a 240p frame in a fraction of a millisecond. Bigger clips always use the graphics card. Graphics card plays everything with Chrome's video player, which uses the graphics card's video decoder: try it if Task Manager shows the processor (CPU) near its limit, or the FPS box on the play bar shows dropped frames.\n\nFrame rate: the most frames a second the preview draws. With 30, a 60 fps composition previews at 30 (except with Mosh on, which needs every frame). The render always uses the composition's frame rate.\n\nEffects: Combined is on trial. It works out the colour filters, Mosh's trails, VHS, scanlines, grain and the vignette in one go on the graphics card, instead of painting the picture again for each. Which is faster depends on the computer: Compare speed plays the project from where it stands both ways, about 16 seconds in all, as fast as this computer can, and shows the frames a second of each. Pictures with beat reactions (other than VHS and grain), Mosh's events or logos under the Look are drawn the standard way. The render always is.\n\nView: 4:3 monitors (the ▭ Monitor button, or M) shows each cell the way a 4:3 monitor fed its 16:9 signal shows it: squeezed into 4:3, with black either side. Cells in 16:9→4:3 mode look right; any others look squashed, as they will on the monitors. Wall (the ▦ Wall button, or W) shows each cell on its screen in the photo of your wall (set up in the Wall section). Only the preview changes, never the render.\n\nQuality and Frame rate are on the play bar too: click the Quality or the FPS box.";

Object.assign(UI, {
  buildPreviewSettings() {
    const quality = this.qualitySelect();
    const decode = this.select(
      [
        ['cpu', 'Processor'],
        ['gpu', 'Graphics card'],
      ],
      (value) => Preview.setSetting('decode', value)
    );
    const rate = this.capSelect();
    const effects = this.toggles(
      [
        ['standard', 'Standard'],
        ['combined', 'Combined'],
      ],
      (value) => Preview.setSetting('effects', value)
    );
    const compare = this.button('Compare speed', () => this.compareEffects());
    const compared = el('div.note'); // the speed test's result
    const view = this.select(
      [
        ['signal', 'Signal 16:9'],
        ['monitors', '4:3 monitors'],
        ['wall', 'Wall'],
      ],
      (value) => Preview.setSetting('view', value)
    );
    decode.id = 'preview-decode';
    rate.id = 'preview-rate';
    view.id = 'preview-view';
    quality.id = 'preview-quality';
    effects.id = 'preview-effects';
    compare.id = 'preview-compare';
    compared.id = 'preview-compared';
    this.previewControls = { quality, decode, rate, view, effects, compare, compared };
    $('#monitor-view').onclick = () => this.toggleMonitorView();
    $('#wall-view').onclick = () => this.toggleWallView();
    this.previewNote = el('div.note'); // how many videos are open, and where they decode
    $('#preview-settings').append(
      this.row('Quality', quality),
      this.row('Decode', decode),
      this.row('Frame rate', rate),
      this.toggleRow('Effects', effects),
      el('div.buttons', {}, compare),
      compared,
      this.row('View', view),
      this.previewNote
    );
    Bus.on('stats', () => this.refreshPreviewNote());
    Bus.on('preview-settings', () => this.refreshPreviewSettings());
    this.refreshPreviewSettings();
  },

  /* What Quality and Frame rate can be set to, for here and for the play bar's boxes (buildGauges, transport.js) */
  qualitySelect() {
    const says = {
      auto: 'Auto',
      100: '100%, as the render',
      75: '75%',
      50: '50%, lighter',
      25: '25%, lightest',
    };
    return this.select(
      Preview.QUALITIES.map((value) => [value, says[value]]),
      (value) => Preview.setSetting('quality', value)
    );
  },

  capSelect() {
    const caps = Preview.CAPS.map((fps) => [String(fps), `${fps} max`]);
    return this.select([['0', "Composition's"], ...caps], (value) =>
      Preview.setSetting('fpsCap', Number(value))
    );
  },

  refreshPreviewSettings() {
    const settings = Preview.settings;
    const { quality, decode, rate, view, effects } = this.previewControls;
    quality.value = settings.quality;
    this.refreshGauges();
    effects.show(settings.effects);
    decode.value = settings.decode;
    rate.value = String(settings.fpsCap);
    view.value = settings.view;
    const monitors = settings.view === 'monitors';
    const wall = settings.view === 'wall';
    $('#monitor-view').classList.toggle('on', monitors);
    $('#wall-view').classList.toggle('on', wall);
    $('#view-badge').hidden = !monitors && !wall;
    $('#view-badge').textContent = wall ? 'WALL VIEW' : 'MONITOR VIEW · 4:3';
    $('#preview-stack').classList.toggle('wall-view', wall); // the cell boxes don't line up with the screens
    this.refreshPreviewNote();
  },

  /* Compare speed: both ways of drawing the effects, played in turn on this computer (Preview.compareEffects) */
  async compareEffects() {
    const { compare, compared } = this.previewControls;
    if (Exporter.running || compare.disabled) return;
    compare.disabled = true;
    try {
      const result = await Preview.compareEffects((done) => {
        compared.textContent = `Comparing ${this.asciiBar(done, 12)}`;
      });
      const { width, height } = Preview.canvas;
      if (!result) compared.textContent = 'Stopped: keep the preview in view until it has finished.';
      else if (result.why) compared.textContent = `Combined can't draw this picture: ${result.why}.`;
      else {
        const [standard, combined] = [result.standard.fps, result.combined.fps];
        const gain = combined / standard - 1;
        const verdict =
          Math.abs(gain) < 0.05
            ? 'About the same here.'
            : `Combined is ${Math.round(Math.abs(gain) * 100)}% ${gain > 0 ? 'faster' : 'slower'} here.`;
        compared.replaceChildren(
          el('div', {}, `Standard ${standard.toFixed(1)} fps, Combined ${combined.toFixed(1)} fps`),
          el('div', {}, verdict),
          el('div', {}, `${width} × ${height}, Quality ${Preview.size() * 100}%`)
        );
      }
    } catch (error) {
      compared.textContent = errorText(error);
    } finally {
      compare.disabled = false;
    }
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

  /* The ▭ 4:3 button and M: the preview as the 4:3 monitors show it, or back to the signal. */
  toggleMonitorView() {
    Preview.setSetting('view', Preview.settings.view === 'monitors' ? 'signal' : 'monitors');
  },

  /* Q: the preview's Quality, 50% (for live shows on slow computers) or what it was before. */
  toggleQuality() {
    const { quality } = Preview.settings;
    const light = quality === '50' || quality === '25';
    if (!light) this.qualityBefore = quality;
    Preview.setSetting('quality', light ? this.qualityBefore || 'auto' : '50');
  },

  /* The ▦ Wall button and W: the preview as the wall shows it (the Wall section), or back to the signal. */
  toggleWallView() {
    Preview.setSetting('view', Preview.settings.view === 'wall' ? 'signal' : 'wall');
  },
});
