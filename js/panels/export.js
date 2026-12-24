/* panels/export.js: the Export section (Output group): how long, the range (I / O), which format (MP4 in the
 * browser, PNG frames with ffmpeg scripts, or straight through the ffmpeg helper), seamless loop, the Render
 * button and its progress, Save still, and batch renders.
 *
 * Adds to UI: buildExport, refreshExport, refreshFfmpegTargets, helperState, loopTip, showExport, buildBatch,
 *             refreshBatch
 *
 * The render is Exporter's (export.js), the outputs Mp4Output / PngOutput (export.js) and HelperOutput
 * (helper.js), batch variations Batch's (batch.js). Exporter reports progress with Bus 'export' → showExport.
 */
'use strict';

UI.SECTION_INFO.export =
  'MP4 is made in the browser.\n\nPNG frames are lossless; each render goes into a new folder with convert.bat / convert.sh that turn them into ProRes, FFV1, DNxHR or H.264 with ffmpeg.\n\nffmpeg helper sends frames to the local helper (start-ffmpeg-helper.bat) and saves the finished file, with no PNG folder.';

Object.assign(UI, {
  buildExport() {
    const set = (change) => {
      change(Project.data);
      Project.changed('export');
    };
    const controls = (this.exportUi = {
      // what to render: the sequence, or the working setup (what Scenes shows)
      what: this.select(
        [
          ['scene', 'This scene'],
          ['sequence', 'The sequence'],
        ],
        (value) =>
          set((project) => {
            project.timeline.on = value === 'sequence';
          })
      ),
      whatNote: el('div.note'),
      show: el('div.note', { hidden: true }), // what a render is while the preview plays a Show
      seed: this.seedField(
        (value) =>
          value === null ? this.refreshExport() : set((project) => (project.timeline.seed = value % 1e9)),
        () => Project.data.timeline.seed
      ),
      duration: this.number({ min: 1, max: 36000, step: 1 }, (value) =>
        set((project) => (project.exportDuration = clamp(value || 30, 0.5, 36000)))
      ),
      loop: el('input', {
        type: 'checkbox',
        onchange: (event) => set((project) => (project.loop.on = event.target.checked)),
      }),
      loopBlend: this.number({ min: 0, max: 30, step: 0.1 }, (value) =>
        set((project) => (project.loop.blend = clamp(value || 0, 0, 30)))
      ),
      loopInfo: this.info(), // how each cell meets the loop point (loopTip)
      rangeOn: el('input', {
        type: 'checkbox',
        onchange: (event) => set((project) => (project.range.on = event.target.checked)),
      }),
      rangeText: el('span.range-text'), // "0:04.0 → 0:08.0 (4.0 s)"
      rangeClear: this.button('✕', () => this.clearRange(), '.small.quiet'),
      format: this.select(
        [
          ['mp4', 'MP4 (browser)'],
          ['png', 'PNG frames'],
          ['ffmpeg', 'ffmpeg helper'],
        ],
        (value) => set((project) => (project.format = value))
      ),
      // MP4
      codec: this.select(
        [
          ['avc', 'H.264'],
          ['hevc', 'HEVC / H.265'],
          ['av1', 'AV1'],
          ['vp9', 'VP9'],
        ],
        (value) => set((project) => (project.codec = value))
      ),
      quality: this.select(
        [
          ['very-high', 'Very high'],
          ['high', 'High'],
          ['medium', 'Medium'],
        ],
        (value) => set((project) => (project.quality = value))
      ),
      // PNG frames and the ffmpeg helper: what ffmpeg makes (options filled by refreshFfmpegTargets)
      target: this.select([], (value) => set((project) => (project.ffmpegTarget = value))),
      command: el('code.command'), // the ffmpeg command the PNG folder's convert scripts run
      copy: this.button(
        'Copy command',
        () => navigator.clipboard.writeText(PngOutput.command(Project.data)).catch(() => {}),
        '.small'
      ),
      helperStatus: el('span.helper-status'),
      helperInfo: this.info(),
      helperCheck: this.button('Check again', () => FfmpegHelper.check(), '.small'),
      // rendering
      render: this.button('Render MP4…', () => Exporter.start(), '.primary.wide'),
      still: this.button('Save still', () => Exporter.saveStill(), '.wide'),
      cancel: this.button('Cancel', () => Exporter.cancel(), '.wide.quiet'),
      bar: el('div.progress'), // [######..........] 37%
      message: el('div.note', { id: 'export-message' }),
    });
    controls.cancel.hidden = true;
    controls.bar.hidden = true;
    controls.rangeClear.title = 'Forget the range';
    controls.still.title = 'Save the frame under the playhead as a full-size PNG (S)';
    controls.loopRow = this.row(
      'Loop blend',
      controls.loopBlend,
      el('span.unit', {}, 's'),
      controls.loopInfo
    );
    controls.codecRow = this.row('Codec', controls.codec);
    controls.qualityRow = this.row('Quality', controls.quality);
    controls.targetRow = this.row('Then make', controls.target);
    controls.helperBox = el(
      'div.note.row',
      {},
      controls.helperStatus,
      controls.helperInfo,
      controls.helperCheck
    );
    controls.commandBox = el(
      'div.note',
      {},
      controls.command,
      el(
        'div.row',
        {},
        controls.copy,
        this.info(
          'Each render writes its frames into a new folder inside the one you pick, with convert.bat (Windows) and convert.sh (Mac, Linux) that run this command. Needs ffmpeg installed.'
        )
      )
    );
    controls.ffmpegBox = el('div', {}, controls.targetRow, controls.helperBox, controls.commandBox);
    controls.seedRow = this.row(
      'Seed',
      controls.seed.box,
      this.reroll(() => set((project) => (project.timeline.seed = newSeed() % 100000)), 'A new seed'),
      this.info(
        'Everything random on the sequence (its random takeovers) comes from the seed: the same seed renders the same file, and the seed goes into the file name. The same seed is in the Sequencer.'
      )
    );
    controls.whatRow = el('div', {}, this.row('Render', controls.what), controls.whatNote);
    $('#export').append(
      controls.whatRow,
      controls.show,
      controls.seedRow,
      this.row('Duration', controls.duration, el('span.unit', {}, 's')),
      this.row(
        'Range',
        controls.rangeOn,
        controls.rangeText,
        controls.rangeClear,
        this.info(
          'Render only part: with the playhead where it should start press I, where it should end press O (that frame is included). The ruler shades it. Untick to render the whole length again; ✕ forgets it.\n\nFrames keep their times, so a range looks just as it does in the whole render. Batch renders always cover the whole length.'
        )
      ),
      this.check(
        controls.loop,
        'Seamless loop',
        'The end of the Clip flows into its start, so it can play on repeat with no jump.\n\nClips and folders blend over the Loop blend. A live source has its own choice, At the loop in Live: its movement fits, or an effect covers the jump.\n\nOff: it starts again with a cut.'
      ),
      controls.loopRow,
      this.row('Format', controls.format),
      controls.codecRow,
      controls.qualityRow,
      controls.ffmpegBox,
      controls.render,
      controls.still,
      controls.cancel,
      controls.bar,
      controls.message
    );
    this.buildBatch();
  },

  refreshExport() {
    const project = Project.data;
    const controls = this.exportUi;
    const png = project.format === 'png';
    const helper = project.format === 'ffmpeg';
    controls.duration.value = project.exportDuration;
    const hasSequence = Scenes.bars(project).length > 0;
    controls.what.value = Scenes.on(project) ? 'sequence' : 'scene';
    controls.what.disabled = !hasSequence;
    const open = Scenes.find(project, project.openScene);
    controls.whatNote.textContent = Scenes.on(project)
      ? `${fmtTime(Scenes.total(project))} a pass`
      : open
        ? open.name
        : 'working setup';
    controls.seedRow.hidden = !(
      Scenes.on(project) && project.timeline.bars.some((bar) => bar.kind === 'random')
    );
    if (document.activeElement !== controls.seed) controls.seed.value = String(project.timeline.seed);
    controls.format.value = project.format;
    controls.codec.value = project.codec;
    controls.quality.value = project.quality;
    controls.codecRow.hidden = png || helper;
    controls.qualityRow.hidden = png || helper;

    controls.ffmpegBox.hidden = !png && !helper;
    this.refreshFfmpegTargets(project, helper);
    controls.targetRow.querySelector('.row-label').textContent = helper ? 'Make' : 'Then make';
    controls.commandBox.hidden = !png || project.ffmpegTarget === 'none';
    controls.command.textContent = png ? PngOutput.command(project) : '';
    controls.helperBox.hidden = !helper;
    if (helper) {
      const state = this.helperState();
      controls.helperStatus.textContent = state.text;
      controls.helperStatus.classList.toggle('error', state.error);
      controls.helperInfo.tip = state.tip;
    }
    // look for the helper only while its format is chosen
    if (helper !== this.watchingHelper) {
      this.watchingHelper = helper;
      FfmpegHelper.watch(helper);
    }
    // the range: what's marked, and whether renders use it
    const range = project.range;
    const marked = range.end > range.start;
    const span = Exporter.frameRange(project);
    const part = range.on && !(span.first === 0 && span.last === span.total);
    controls.rangeOn.checked = range.on;
    controls.rangeOn.disabled = !marked;
    controls.rangeClear.hidden = !marked;
    controls.rangeText.textContent = marked
      ? `${fmtTime(range.start, 1)} → ${fmtTime(range.end, 1)} (${fmtTime(range.end - range.start, 1)})`
      : 'I / O to mark';
    controls.rangeText.classList.toggle('error', range.on && marked && !part);
    if (range.on && marked && !part) controls.rangeText.textContent += ': past the end';
    const what = png ? 'PNG frames…' : helper ? 'with ffmpeg' : 'MP4…';
    controls.render.textContent = `Render ${part ? (helper ? 'range ' : 'range as ') : ''}${what}`;

    controls.show.hidden = project.playback !== 'show';
    if (!controls.show.hidden)
      controls.show.textContent = `A Show has no end: this renders the Clip, ${fmtTime(project.exportDuration, 0)} from the start.`;
    controls.loop.checked = project.loop.on;
    controls.loopBlend.value = project.loop.blend;
    controls.loopRow.hidden = !project.loop.on;
    if (project.loop.on) controls.loopInfo.tip = this.loopTip(project);
  },

  /* What ffmpeg can make: FFMPEG_TARGETS for PNG frames (with "PNG frames only"), or the running helper's own list
     (falling back to FFMPEG_TARGETS while it isn't running). Rebuilt only when the list changes. */
  refreshFfmpegTargets(project, helper) {
    const select = this.exportUi.target;
    const ours = Object.entries(FFMPEG_TARGETS).map(([value, [label]]) => [value, label]);
    const helpers = Object.entries((FfmpegHelper.status && FfmpegHelper.status.targets) || {});
    let options = helper ? helpers : ours;
    if (!options.length) options = ours.filter(([value]) => value !== 'none');
    const version = options.map(([value]) => value).join();
    if (select.dataset.options !== version) {
      select.textContent = '';
      select.append(...options.map(([value, label]) => el('option', { value }, label)));
      select.dataset.options = version;
    }
    select.value = project.ffmpegTarget;
    if (select.selectedIndex < 0) select.selectedIndex = 0;
  },

  /* The ffmpeg helper's state for the status line: → { text, tip, error } */
  helperState() {
    const status = FfmpegHelper.status;
    if (!FfmpegHelper.checked)
      return {
        text: 'Looking for the helper…',
        tip: 'Checking http://localhost:47800 for the ffmpeg helper.',
        error: false,
      };
    if (!status)
      return {
        text: "[!] Helper isn't running",
        tip: 'Double-click start-ffmpeg-helper.bat in the VideoArray folder (Mac: start-ffmpeg-helper.command) and keep its window open. This panel notices when it starts.',
        error: true,
      };
    if (!status.ffmpeg)
      return {
        text: "[!] Helper can't find ffmpeg",
        tip: 'Install ffmpeg (Windows: winget install ffmpeg, or put ffmpeg.exe in the VideoArray folder; Mac: brew install ffmpeg), then close the helper window and start it again.',
        error: true,
      };
    return {
      text: '[ok] Helper ready',
      tip: `${status.ffmpeg.replace(/ Copyright.*/, '')}\n\nRenders are saved in ${status.output}`,
      error: false,
    };
  },

  /* How each filled cell meets the loop point: it repeats exactly within the render, it crossfades over the loop
     blend, or (swapping) the loop point is one more swap. */
  loopTip(project) {
    let exact = 0;
    let swapping = 0;
    let blended = 0;
    const live = { fit: 0, transition: 0, cut: 0 };
    for (const cell of project.cells) {
      const gen = Generators.isSource(cell.source) && Generators.find(project, cell.source.id);
      if (gen) live[GenLoop.way(gen, project)]++;
      if (gen || !cell.source || !Media.playlistFor(cell.source).length) continue;
      if (Schedule.swapsOn(cell, project)) swapping++;
      else if (Schedule.repeatsWithin(cell, project.exportDuration, project.fps)) exact++;
      else blended++;
    }
    const parts = [];
    if (exact)
      parts.push(
        `${exact} repeat${exact === 1 ? 's' : ''} exactly and need${exact === 1 ? 's' : ''} no blend`
      );
    if (blended) parts.push(`${plural(blended, 'crossfade')} over the loop blend`);
    if (swapping) {
      const blend = project.swaps.transition > 0 ? `a ${project.swaps.transition} s blend` : 'a cut';
      parts.push(`${swapping} swapping: the loop point is one more swap (${blend})`);
    }
    if (live.fit) parts.push(`${plural(live.fit, 'live source')} timed to fit`);
    if (live.transition) parts.push(`${plural(live.transition, 'live source')} with a transition`);
    if (live.cut) parts.push(`${plural(live.cut, 'live source')} cutting`);
    const tip = 'The first frames blend from what follows the end into the start.';
    return parts.length ? `${tip}\n\nCells: ${parts.join('; ')}.` : tip;
  },

  /* Exporter's progress (Bus 'export'): the progress bar and Cancel while it runs, then what happened. */
  showExport({ state, progress, message }) {
    const controls = this.exportUi;
    const running = state === 'running';
    controls.render.hidden = running;
    controls.still.hidden = running;
    this.batchUi.render.hidden = running;
    controls.cancel.hidden = !running;
    controls.bar.hidden = !running;
    if (running) controls.bar.textContent = this.asciiBar(progress);
    let text = message;
    if (state === 'cancelled') text = message || 'Cancelled.';
    else if (state === 'error') text = `Failed: ${message}`;
    controls.message.textContent = text;
    controls.message.classList.toggle('error', state === 'error');
    // dims the side panels, and the preview and the transport follow the render (panels/transport.js)
    document.body.classList.toggle('exporting', running);
  },

  /* ── batch renders ── */

  buildBatch() {
    const set = (change) => {
      change(Project.data.batch);
      Project.changed('export');
    };
    const controls = (this.batchUi = {
      list: el('div.blend-grid.batch-list'), // what to render: filled by refreshBatch
      copies: this.number({ min: 1, max: 50, step: 1 }, (value) =>
        set((batch) => (batch.copies = clamp(Math.round(value) || 1, 1, 50)))
      ),
      fourThree: this.select(
        [
          ['as', 'As set'],
          ['both', 'Both: off and on'],
        ],
        (value) => set((batch) => (batch.fourThree = value))
      ),
      summary: el('div.note'),
      render: this.button('Render batch…', () => Exporter.startBatch(), '.wide'),
    });
    $('#export').append(
      el(
        'div.blend-head',
        {},
        'Batch',
        this.info(
          'Several renders in one go, into one folder, with the format and length above.\n\nTick what to render: the working setup, the timeline, or saved scenes. Copies: copy 1 keeps the seeds you have; each further copy gets new random swaps, shuffles, noise and mosh (the same each time you render the batch). 4:3 mode: render each one with 16:9 → 4:3 mode off and on.\n\nFiles are named after what they are, for example videoarray-3x3-1920x1080-timeline-v2-43.mp4.'
        )
      ),
      controls.list,
      this.row('Copies', controls.copies, el('span.unit', {}, 'new seeds each')),
      this.row('4:3 mode', controls.fourThree),
      controls.summary,
      controls.render
    );
  },

  refreshBatch() {
    const controls = this.batchUi;
    const project = Project.data;
    const batch = project.batch;
    // a checkbox for the working setup, the timeline and each saved scene (Batch.choices)
    const choices = Batch.choices(project);
    if (this.whenChanged('batch', [choices, batch.sources], [batch])) {
      controls.list.textContent = '';
      for (const [value, label] of choices) {
        const box = el('input', {
          type: 'checkbox',
          checked: batch.sources.includes(value),
          onchange: (event) => {
            batch.sources = batch.sources.filter((source) => source !== value);
            if (event.target.checked) batch.sources.push(value);
            Project.changed('export');
          },
        });
        controls.list.append(el('label.check', {}, box, el('span', {}, label)));
      }
    }
    if (document.activeElement !== controls.copies) controls.copies.value = batch.copies;
    controls.fourThree.value = batch.fourThree;
    const count = Batch.count(project);
    controls.summary.textContent = count
      ? `${plural(count, 'render')} · ${fmtTime(count * project.exportDuration, 0)} of video`
      : 'Tick something to render.';
    controls.render.disabled = !count;
    controls.render.textContent =
      project.format === 'ffmpeg' ? 'Render batch with ffmpeg' : `Render batch${count ? ` (${count})` : ''}…`;
  },
});
