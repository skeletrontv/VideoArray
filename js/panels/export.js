/* panels/export.js: the Export section (Output): render settings, the render button and progress, batch renders.
 *
 * Adds to UI: buildExport, buildBatch, refreshBatch, refreshExport, showExport
 */
'use strict';

UI.SECTION_INFO.export =
  'MP4 is made in the browser.\n\nPNG frames are lossless; each render goes into a new folder with convert.bat / convert.sh that turn them into ProRes, FFV1, DNxHR or H.264 with ffmpeg.\n\nffmpeg helper sends frames to the local helper (start-ffmpeg-helper.bat) and saves the finished file, with no PNG folder.';

Object.assign(UI, {
  buildExport() {
    const p = () => Project.data;
    this.exp = {
      duration: this.number({ min: 1, max: 36000, step: 1 }, (value) => {
        p().exportDuration = clamp(value || 30, 0.5, 36000);
        Project.changed('export');
      }),
      codec: this.select(
        [
          ['avc', 'H.264'],
          ['hevc', 'HEVC / H.265'],
          ['av1', 'AV1'],
          ['vp9', 'VP9'],
        ],
        (value) => {
          p().codec = value;
          Project.changed('export');
        }
      ),
      quality: this.select(
        [
          ['very-high', 'Very high'],
          ['high', 'High'],
          ['medium', 'Medium'],
        ],
        (value) => {
          p().quality = value;
          Project.changed('export');
        }
      ),
      loop: el('input', {
        type: 'checkbox',
        onchange: (event) => {
          p().loop.on = event.target.checked;
          Project.changed('export');
        },
      }),
      loopBlend: this.number({ min: 0, max: 30, step: 0.1 }, (value) => {
        p().loop.blend = clamp(value || 0, 0, 30);
        Project.changed('export');
      }),
      loopInfo: this.info(),
      format: this.select(
        [
          ['mp4', 'MP4 (browser)'],
          ['png', 'PNG frames'],
          ['ffmpeg', 'ffmpeg helper'],
        ],
        (value) => {
          p().format = value;
          Project.changed('export');
        }
      ),
      helperStatus: el('span.helper-status'),
      helperInfo: this.info(),
      helperCheck: this.button('Check again', () => FfmpegHelper.check(), '.small'),
      target: this.select(
        Object.entries(FFMPEG_TARGETS).map(([value, [label]]) => [value, label]),
        (value) => {
          p().ffmpegTarget = value;
          Project.changed('export');
        }
      ),
      command: el('code.command'),
      copy: this.button(
        'Copy command',
        () => navigator.clipboard.writeText(PngOutput.command(Project.data)).catch(() => {}),
        '.small'
      ),
      render: this.button('Render MP4…', () => Exporter.start(), '.primary.wide'),
      cancel: this.button('Cancel', () => Exporter.cancel(), '.wide.quiet'),
      bar: el('div.progress'),
      message: el('div.note', { id: 'export-message' }),
    };
    const e = this.exp;
    e.cancel.hidden = true;
    e.bar.hidden = true;
    $('#export').append(
      this.row('Duration', e.duration, el('span.unit', {}, 's')),
      this.check(
        e.loop,
        'Seamless loop',
        'The end of the render flows into its start, so it can play on repeat with no jump.'
      ),
      (e.loopRow = this.row('Loop blend', e.loopBlend, el('span.unit', {}, 's'), e.loopInfo)),
      this.row('Format', e.format),
      (e.codecRow = this.row('Codec', e.codec)),
      (e.qualityRow = this.row('Quality', e.quality)),
      (e.pngBox = el(
        'div',
        {},
        (e.targetRow = this.row('Then make', e.target)),
        (e.helperBox = el('div.note.row', {}, e.helperStatus, e.helperInfo, e.helperCheck)),
        (e.commandBox = el(
          'div.note',
          {},
          e.command,
          el(
            'div.row',
            {},
            e.copy,
            this.info(
              'Each render writes its frames into a new folder inside the one you pick, with convert.bat (Windows) and convert.sh (Mac, Linux) that run this command. Needs ffmpeg installed.'
            )
          )
        ))
      )),
      e.render,
      e.cancel,
      e.bar,
      e.message
    );
    this.buildBatch();
  },

  buildBatch() {
    const batch = () => Project.data.batch;
    const b = (this.batchUi = {
      list: el('div.blend-grid.batch-list'),
      copies: this.number({ min: 1, max: 50, step: 1 }, (value) => {
        batch().copies = clamp(Math.round(value) || 1, 1, 50);
        Project.changed('export');
      }),
      fourThree: this.select(
        [
          ['as', 'As set'],
          ['both', 'Both: off and on'],
        ],
        (value) => {
          batch().fourThree = value;
          Project.changed('export');
        }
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
      b.list,
      this.row('Copies', b.copies, el('span.unit', {}, 'new seeds each')),
      this.row('4:3 mode', b.fourThree),
      b.summary,
      b.render
    );
  },

  refreshBatch() {
    const b = this.batchUi;
    const project = Project.data;
    const batch = project.batch;
    b.list.textContent = '';
    for (const [value, label] of Batch.choices(project)) {
      const box = el('input', {
        type: 'checkbox',
        checked: batch.sources.includes(value),
        onchange: (event) => {
          batch.sources = batch.sources.filter((source) => source !== value);
          if (event.target.checked) batch.sources.push(value);
          Project.changed('export');
        },
      });
      b.list.append(el('label.check', {}, box, el('span', {}, label)));
    }
    if (document.activeElement !== b.copies) b.copies.value = batch.copies;
    b.fourThree.value = batch.fourThree;
    const count = Batch.variations(project).length;
    b.summary.textContent = count
      ? `${count} render${count === 1 ? '' : 's'} · ${fmtTime(count * project.exportDuration, 0)} of video`
      : 'Tick something to render.';
    b.render.disabled = !count;
    b.render.textContent =
      project.format === 'ffmpeg' ? 'Render batch with ffmpeg' : `Render batch${count ? ` (${count})` : ''}…`;
  },

  refreshExport() {
    const project = Project.data;
    const e = this.exp;
    e.duration.value = project.exportDuration;
    e.codec.value = project.codec;
    e.quality.value = project.quality;
    const png = project.format === 'png';
    const helper = project.format === 'ffmpeg';
    e.format.value = project.format;
    // the helper offers its own list of formats (no "PNG frames only")
    const targets = helper
      ? Object.entries((FfmpegHelper.status && FfmpegHelper.status.targets) || {})
      : Object.entries(FFMPEG_TARGETS).map(([value, [label]]) => [value, label]);
    const options = targets.length
      ? targets
      : Object.entries(FFMPEG_TARGETS)
          .filter(([value]) => value !== 'none')
          .map(([value, [label]]) => [value, label]);
    const optionKey = options.map(([value]) => value).join();
    if (e.target.dataset.options !== optionKey) {
      e.target.textContent = '';
      for (const [value, label] of options) e.target.append(el('option', { value }, label));
      e.target.dataset.options = optionKey;
    }
    e.target.value = project.ffmpegTarget;
    if (e.target.selectedIndex < 0) e.target.selectedIndex = 0;
    e.targetRow.querySelector('.row-label').textContent = helper ? 'Make' : 'Then make';
    e.codecRow.hidden = png || helper;
    e.qualityRow.hidden = png || helper;
    e.pngBox.hidden = !png && !helper;
    e.commandBox.hidden = !png || project.ffmpegTarget === 'none';
    e.command.textContent = png ? PngOutput.command(project) : '';
    e.helperBox.hidden = !helper;
    if (helper) {
      const status = FfmpegHelper.status;
      e.helperStatus.classList.toggle('error', FfmpegHelper.checked && (!status || !status.ffmpeg));
      e.helperStatus.textContent = !FfmpegHelper.checked
        ? 'Looking for the helper…'
        : !status
          ? "[!] Helper isn't running"
          : !status.ffmpeg
            ? "[!] Helper can't find ffmpeg"
            : '[ok] Helper ready';
      e.helperInfo.tip = !FfmpegHelper.checked
        ? 'Checking http://localhost:47800 for the ffmpeg helper.'
        : !status
          ? 'Double-click start-ffmpeg-helper.bat in the VideoArray folder (Mac: start-ffmpeg-helper.command) and keep its window open. This panel notices when it starts.'
          : !status.ffmpeg
            ? 'Install ffmpeg (Windows: winget install ffmpeg, or put ffmpeg.exe in the VideoArray folder; Mac: brew install ffmpeg), then close the helper window and start it again.'
            : `${status.ffmpeg.replace(/ Copyright.*/, '')}\n\nRenders are saved in ${status.output}`;
    }
    if (helper !== this.watchingHelper) {
      this.watchingHelper = helper;
      FfmpegHelper.watch(helper);
    }
    e.render.textContent = png ? 'Render PNG frames…' : helper ? 'Render with ffmpeg' : 'Render MP4…';
    e.loop.checked = project.loop.on;
    e.loopBlend.value = project.loop.blend;
    e.loopRow.hidden = !project.loop.on;
    if (!project.loop.on) return;

    // how each filled cell meets the loop point
    let own = 0;
    let swapping = 0;
    let blended = 0;
    for (const cell of project.cells) {
      if (!cell.source || !Media.playlistFor(cell.source).length) continue;
      if (Schedule.swapsOn(cell, project)) swapping++;
      else if (Schedule.repeatsWithin(cell, project.exportDuration, project.fps)) own++;
      else blended++;
    }
    const parts = [];
    if (own)
      parts.push(`${own} repeat${own === 1 ? 's' : ''} exactly and need${own === 1 ? 's' : ''} no blend`);
    if (blended) parts.push(`${blended} crossfade${blended === 1 ? 's' : ''} over the loop blend`);
    if (swapping) {
      parts.push(
        `${swapping} swapping: the loop point is one more swap (${
          project.swaps.transition > 0 ? `a ${project.swaps.transition} s blend` : 'a cut'
        })`
      );
    }
    e.loopInfo.tip = parts.length
      ? `The first frames blend from what follows the end into the start.\n\nCells: ${parts.join('; ')}.`
      : 'The first frames blend from what follows the end into the start.';
  },

  showExport({ state, progress, message }) {
    const e = this.exp;
    const running = state === 'running';
    e.render.hidden = running;
    this.batchUi.render.hidden = running;
    e.cancel.hidden = !running;
    e.bar.hidden = !running;
    if (running) {
      const width = 24;
      const filled = Math.round(clamp(progress, 0, 1) * width);
      e.bar.textContent = `[${'#'.repeat(filled)}${'.'.repeat(width - filled)}] ${Math.floor(progress * 100)}%`;
    }
    e.message.textContent =
      state === 'cancelled' ? message || 'Cancelled.' : state === 'error' ? `Failed: ${message}` : message;
    e.message.classList.toggle('error', state === 'error');
    document.body.classList.toggle('exporting', running);
  },
});
