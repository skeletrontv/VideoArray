/* panels/loops.js: the loop finder's panel (the Library view's right panel) and its editor over the preview: the
 * seam preview, the similarity map, the two frames that meet, and nudging the in and out frames.
 *
 * Adds to UI: buildLoops, refreshLoops, openLoops, closeLoopEditor, loopEditorOpen, findLoops, pickLoop,
 *             nudgeLoop, refreshLoopList, loadLoopPreview, toggleLoopPlay, drawLoopFrame, drawLoopMap,
 *             drawLoopPair, loopColours, makeLoopFile, useLoopMarks
 *
 * The analysis and the drawing of blends are LoopFinder's (loops.js). The clip comes from the Library's
 * inspector (Find loops). Settings belong to the browser (LoopFinder.settings), not the project; only "Use as
 * in/out" edits the project (the clip's marks).
 */
'use strict';

UI.SECTION_INFO.loop =
  "Finds pairs of frames far enough apart that the clip can loop from one to the other without a visible jump: click a clip in the Library, then ⟲ Find loops.\n\nFrames are compared small and blurred (16 × 9 patches of colour) and by their colour histograms, so grain and noise don't hide a match; the frames around the pair must match too, so the motion carries on through the seam.\n\nScore: 100% means the jump is as small as the step between two neighbouring frames of the clip (seamless); 0% as big as between two frames picked at random.\n\nThe map: every frame (down) against every other (across), brighter where they're more alike. Loops are the bright spots away from the diagonal; click one to try it.\n\nBlend: where the ends don't quite match, the last frames of the loop fade into the frames that lead to its first (or the first frames out of what follows its last). Dissolve and Luma switch pixel by pixel, which keeps the grain crisp where a crossfade would soften it. Blend frames: empty = suggested for the score.\n\nUse as in/out: the clip plays the loop everywhere in the app (a straight cut, no blend). Add to library / Save MP4: writes the loop, blend and all, at the clip's size and frame rate (video only). Added loops are kept in this browser, in the Library's Loops folder.";

Object.assign(UI, {
  loopClip: null, //  the id of the clip the finder works on
  loopPick: null, //  the loop picked: a LoopFinder.candidate
  loopFile: null, //  the last loop written: { key, file }

  buildLoops() {
    LoopFinder.loadSettings();
    const s = LoopFinder.settings;
    const set = (key, value, again) => {
      s[key] = value;
      LoopFinder.saveSettings();
      if (again === 'list' && LoopFinder.analysis) {
        LoopFinder.findCandidates();
        this.pickLoop(LoopFinder.analysis.candidates[0] || null);
      }
      if (again === 'blend') this.loadLoopPreview();
      this.refreshLoops();
    };
    const ui = (this.loopUi = {
      clip: el('div.loop-clip.note'),
      from: this.number({ min: 0, step: 0.1 }, (value) => set('from', Math.max(0, value || 0))),
      to: this.number({ min: 0, step: 0.1, placeholder: 'end' }, (value) =>
        set('to', Math.max(0, value || 0))
      ),
      min: this.number({ min: 0.2, step: 0.1 }, (value) =>
        set('minLength', Math.max(0.2, value || 0.2), 'list')
      ),
      max: this.number({ min: 0.2, step: 0.1, placeholder: 'any' }, (value) =>
        set('maxLength', value || 0, 'list')
      ),
      find: this.button('⟲ Find loops', () => this.findLoops(), '.primary'),
      stop: this.button(
        'Stop',
        () => LoopFinder.running && (LoopFinder.running.cancel = true),
        '.small.quiet'
      ),
      progress: el('div.loop-progress.note'),
      list: el('div.loop-list'),
      blend: this.select(Object.entries(LOOP_BLENDS), (value) => set('blend', value, 'blend')),
      frames: this.number({ min: 0, max: 240, step: 1, placeholder: 'auto' }, (value) =>
        set(
          'blendFrames',
          Number.isFinite(value) && ui.frames.value !== '' ? Math.max(0, Math.round(value)) : -1,
          'blend'
        )
      ),
      blendNote: el('span.unit'),
      seam: this.range(
        0.5,
        4,
        0.5,
        (value) => set('seam', value, 'blend'),
        (value) => `±${value} s`
      ),
      use: this.button('Use as in/out', () => this.useLoopMarks(), '.small'),
      add: this.button('Add to library', () => this.makeLoopFile('library'), '.small'),
      save: this.button('Save MP4…', () => this.makeLoopFile('save'), '.small'),
      status: el('div.loop-status.note'),
    });
    $('#loop').append(
      ui.clip,
      this.row('Search', ui.from, el('span.unit', {}, 'to'), ui.to, el('span.unit', {}, 's')),
      this.row('Length', ui.min, el('span.unit', {}, 'to'), ui.max, el('span.unit', {}, 's')),
      el('div.buttons', {}, ui.find, ui.stop),
      ui.progress,
      ui.list,
      el('h3.loop-head', {}, 'Blend'),
      this.row('Blend', ui.blend),
      this.row('Frames', ui.frames, ui.blendNote),
      this.row('Preview', ui.seam, ui.seam.readout),
      el('div.buttons', {}, ui.use, ui.add, ui.save),
      ui.status
    );

    // the editor over the preview
    const box = $('#loop-editor');
    const edit = (this.loopEdit = {
      box,
      canvas: el('canvas.loop-view'),
      map: el('canvas.loop-map', {
        title: 'Every frame (down) against every other (across). Click a bright spot to try that loop',
      }),
      pair: el('canvas.loop-pair'),
      info: el('div.loop-info'),
      bar: el('div.loop-bar', {}, el('div.loop-seam'), el('div.loop-head-pos')),
      play: this.button('❚❚ Pause', () => this.toggleLoopPlay(), '.small'),
      playing: true,
      t: 0,
      last: 0,
      scratch: null,
    });
    const nudge = (end, step) =>
      this.button(`${step > 0 ? '+' : '−'}1`, () => this.nudgeLoop(end, step), '.small');
    box.append(
      el(
        'div.wall-tools',
        {},
        el('span.wall-title', {}, 'LOOP'),
        el('span.loop-name'),
        el('span.wall-gap'),
        edit.play,
        this.button('Done', () => this.closeLoopEditor(), '.small.primary')
      ),
      el(
        'div.loop-body',
        {},
        el('div.loop-stage', {}, edit.canvas, edit.bar),
        el(
          'div.loop-side',
          {},
          edit.map,
          edit.pair,
          el(
            'div.loop-nudge',
            {},
            el('span', {}, 'In'),
            nudge('a', -1),
            nudge('a', 1),
            el('span', {}, 'Out'),
            nudge('b', -1),
            nudge('b', 1)
          ),
          edit.info
        )
      ),
      el(
        'div.wall-hint',
        {},
        'The preview plays the seam: the end of the loop, then its start. The bar marks where it jumps.'
      )
    );
    edit.map.addEventListener('click', (event) => {
      const analysis = LoopFinder.analysis;
      if (!analysis) return;
      const rect = edit.map.getBoundingClientRect();
      const n = analysis.count;
      let b = Math.floor(((event.clientX - rect.left) / rect.width) * n);
      let a = Math.floor(((event.clientY - rect.top) / rect.height) * n);
      if (a > b) [a, b] = [b, a];
      const pick = LoopFinder.nearest(a, b, Math.max(3, Math.ceil(n / 60)));
      if (pick) this.pickLoop(pick);
    });
    const tick = (now) => {
      requestAnimationFrame(tick);
      this.drawLoopFrame(now);
    };
    requestAnimationFrame(tick);
    Bus.on('theme', () => this.drawLoopMap());
    this.refreshLoops();
  },

  loopEditorOpen() {
    return !!(this.loopEdit && !this.loopEdit.box.hidden);
  },

  /* Find loops in a clip (from the inspector): the Library view, the editor, and the analysis. */
  openLoops(id) {
    if (Exporter.running) return;
    if (this.view !== 'library') this.setView('library');
    const changed = this.loopClip !== id;
    this.loopClip = id;
    if (changed) {
      this.loopPick = null;
      this.loopFile = null;
    }
    const analysis = LoopFinder.analysis;
    if (analysis && analysis.clipId === id) {
      this.loopEdit.box.hidden = false;
      document.body.classList.add('loop-editing');
      this.refreshLoops();
      this.drawLoopMap();
      this.loadLoopPreview();
    } else this.findLoops();
  },

  closeLoopEditor() {
    if (!this.loopEdit) return;
    this.loopEdit.box.hidden = true;
    document.body.classList.remove('loop-editing');
  },

  async findLoops() {
    const clip = this.loopClip && Media.clip(this.loopClip);
    if (!clip || clip.status !== 'ready' || Exporter.running) return;
    const ui = this.loopUi;
    Clock.pause();
    this.loopEdit.box.hidden = false;
    document.body.classList.add('loop-editing');
    this.loopPick = null;
    this.loopFile = null;
    LoopFinder.dropPreview();
    LoopFinder.analysis = null;
    this.drawLoopMap();
    ui.status.textContent = '';
    ui.progress.textContent = UI.asciiBar(0, 20);
    this.refreshLoops();
    try {
      const analysis = await LoopFinder.analyse(clip, (fraction, text) => {
        ui.progress.textContent = `${UI.asciiBar(fraction, 20)}\n${text}`;
      });
      if (!analysis) {
        ui.progress.textContent = 'Stopped.';
        return;
      }
      const seconds = analysis.times[analysis.count - 1] - analysis.times[0];
      ui.progress.textContent =
        `${analysis.count} frames read (${fmtTime(seconds, 1)} at ${Math.round(analysis.fps * 100) / 100} fps).` +
        (analysis.truncated ? ` That's the most one search reads: set Search to look further on.` : '');
      this.drawLoopMap();
      this.pickLoop(analysis.candidates[0] || null);
    } catch (error) {
      ui.progress.textContent = `Couldn't read the clip: ${errorText(error)}`;
    } finally {
      this.refreshLoops();
    }
  },

  /* Pick a loop: the list, the map, the two frames and the preview follow. */
  pickLoop(candidate) {
    this.loopPick = candidate;
    this.loopFile = null;
    this.loopEdit.t = 0;
    this.refreshLoops();
    this.drawLoopMap();
    this.drawLoopPair();
    this.loadLoopPreview();
  },

  /* Move the in (a) or out (b) frame of the picked loop by a frame. */
  nudgeLoop(end, step) {
    const analysis = LoopFinder.analysis;
    const pick = this.loopPick;
    if (!analysis || !pick) return;
    let { a, b } = pick;
    if (end === 'a') a = clamp(a + step, 0, b - 4);
    else b = clamp(b + step, a + 4, analysis.count - 1);
    this.pickLoop(LoopFinder.candidate(analysis, a, b));
  },

  refreshLoops() {
    const ui = this.loopUi;
    if (!ui) return;
    const s = LoopFinder.settings;
    const clip = this.loopClip && Media.clip(this.loopClip);
    const analysis = LoopFinder.analysis;
    ui.clip.textContent = clip ? clip.name : 'Click a clip in the Library, then ⟲ Find loops.';
    const field = (input, value) => {
      if (document.activeElement !== input) input.value = value;
    };
    field(ui.from, s.from || 0);
    field(ui.to, s.to > 0 ? s.to : '');
    field(ui.min, s.minLength);
    field(ui.max, s.maxLength > 0 ? s.maxLength : '');
    ui.blend.value = s.blend;
    field(ui.frames, s.blendFrames >= 0 ? s.blendFrames : '');
    ui.seam.show(s.seam);
    const running = !!LoopFinder.running;
    ui.find.disabled = !clip || clip.status !== 'ready' || running;
    ui.find.textContent = analysis && clip && analysis.clipId === clip.id ? '⟲ Find again' : '⟲ Find loops';
    ui.stop.hidden = !running;
    const pick = this.loopPick;
    const ready = !!(pick && analysis && clip && analysis.clipId === clip.id);
    for (const button of [ui.use, ui.add, ui.save]) button.disabled = !ready || running || !!this.loopBusy;
    if (ready) {
      const blend = LoopFinder.blendFor(analysis, pick);
      const suggested = LoopFinder.suggestedBlend(analysis, pick);
      ui.blendNote.textContent =
        s.blend === 'cut'
          ? ''
          : `${blend.frames} used${s.blendFrames < 0 ? '' : `, ${suggested} suggested`}${blend.frames && blend.side === 'head' ? ' (from after the out)' : ''}`;
    } else ui.blendNote.textContent = '';
    this.refreshLoopList();
    if (this.loopEdit) {
      this.loopEdit.box.querySelector('.loop-name').textContent = clip ? clip.name : '';
      this.drawLoopPair();
    }
  },

  /* The candidates: "#1  62 → 788  24.2 s  97%" each, the picked one lit. */
  refreshLoopList() {
    const ui = this.loopUi;
    const analysis = LoopFinder.analysis;
    const clip = this.loopClip && Media.clip(this.loopClip);
    if (!analysis || !clip || analysis.clipId !== clip.id) {
      ui.list.textContent = '';
      return;
    }
    const pick = this.loopPick;
    const rows = (analysis.candidates || []).map((candidate, index) =>
      el(
        `button.loop-row${pick && pick.a === candidate.a && pick.b === candidate.b ? '.on' : ''}`,
        { type: 'button', onclick: () => this.pickLoop(candidate) },
        el('span.loop-rank', {}, `${index + 1}`.padStart(2, ' ')),
        el(
          'span.loop-frames',
          {},
          `${LoopFinder.frameNumber(analysis, candidate.a)} → ${LoopFinder.frameNumber(analysis, candidate.b)}`
        ),
        el('span.loop-len', {}, `${candidate.seconds.toFixed(1)} s`),
        el('span.loop-score', {}, `${Math.round(candidate.score * 100)}%`)
      )
    );
    if (!rows.length) rows.push(el('div.note', {}, 'No loops in that length range: try a shorter minimum.'));
    // a picked loop that isn't in the list (nudged, or from the map) shows on top
    if (pick && !(analysis.candidates || []).some((c) => c.a === pick.a && c.b === pick.b))
      rows.unshift(
        el(
          'button.loop-row.on',
          { type: 'button' },
          el('span.loop-rank', {}, ' *'),
          el(
            'span.loop-frames',
            {},
            `${LoopFinder.frameNumber(analysis, pick.a)} → ${LoopFinder.frameNumber(analysis, pick.b)}`
          ),
          el('span.loop-len', {}, `${pick.seconds.toFixed(1)} s`),
          el('span.loop-score', {}, `${Math.round(pick.score * 100)}%`)
        )
      );
    const scroll = ui.list.scrollTop;
    ui.list.textContent = '';
    ui.list.append(...rows);
    ui.list.scrollTop = scroll;
  },

  /* Decode the frames the seam preview needs. */
  async loadLoopPreview() {
    const clip = this.loopClip && Media.clip(this.loopClip);
    const analysis = LoopFinder.analysis;
    const pick = this.loopPick;
    if (!clip || !analysis || !pick) return;
    const blend = LoopFinder.blendFor(analysis, pick);
    const token = (this.loopLoad = {});
    try {
      await LoopFinder.loadPreview(clip, LoopFinder.seamSources(pick, blend, analysis.fps));
    } catch (error) {
      if (this.loopLoad === token) this.loopUi.status.textContent = `Preview: ${errorText(error)}`;
    }
  },

  toggleLoopPlay() {
    const edit = this.loopEdit;
    edit.playing = !edit.playing;
    edit.play.textContent = edit.playing ? '❚❚ Pause' : '▶ Play';
  },

  /* One frame of the seam preview, when it's due (the clip's frame rate). */
  drawLoopFrame(now) {
    const edit = this.loopEdit;
    if (!edit || edit.box.hidden) return;
    const analysis = LoopFinder.analysis;
    const pick = this.loopPick;
    const canvas = edit.canvas;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      edit.drawn = null;
    }
    const ctx = canvas.getContext('2d');
    const colours = this.loopColours();
    if (!analysis || !pick) {
      if (edit.drawn === 'empty') return;
      edit.drawn = 'empty';
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = colours.fg;
      ctx.font = `${Math.round(13 * ratio)}px ui-monospace, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(
        LoopFinder.running ? 'READING FRAMES…' : 'NO LOOP PICKED',
        canvas.width / 2,
        canvas.height / 2
      );
      return;
    }
    const frames = LoopFinder.seamFrames(pick, analysis.fps);
    if (edit.playing && now - edit.last >= 1000 / analysis.fps - 2) {
      edit.last = now;
      edit.t = (edit.t + 1) % frames.length;
    } else if (edit.drawn === `${edit.t}|${pick.a}|${pick.b}`) return;
    edit.t %= frames.length;
    const blend = LoopFinder.blendFor(analysis, pick);
    const [main, partner, weight] = LoopFinder.plan(pick, blend, frames[edit.t]);
    const mainBitmap = LoopFinder.previewFrames.get(main);
    const partnerBitmap = partner >= 0 ? LoopFinder.previewFrames.get(partner) : null;
    if (!mainBitmap || (partner >= 0 && !partnerBitmap)) return; // still decoding: keep the last picture
    edit.drawn = `${edit.t}|${pick.a}|${pick.b}`;
    // the frame, fitted into the canvas
    const fw = mainBitmap.width;
    const fh = mainBitmap.height;
    if (!edit.scratch || edit.scratch.width !== fw || edit.scratch.height !== fh) {
      edit.scratch = new OffscreenCanvas(fw, fh);
      edit.frame = new OffscreenCanvas(fw, fh);
    }
    LoopFinder.mix(
      edit.frame.getContext('2d'),
      mainBitmap,
      partnerBitmap,
      weight,
      blend.mode,
      fw,
      fh,
      edit.scratch,
      (pick.a * 7919 + pick.b) | 0
    );
    const scale = Math.min(canvas.width / fw, canvas.height / fh);
    const dw = fw * scale;
    const dh = fh * scale;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(edit.frame, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
    // the frame number in the corner, and the seam
    const half = frames.length / 2;
    ctx.font = `${Math.round(12 * ratio)}px ui-monospace, Consolas, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const label = `${edit.t < half ? 'END' : 'START'}  frame ${LoopFinder.frameNumber(analysis, main)}${
      partner >= 0 ? ` + ${LoopFinder.frameNumber(analysis, partner)} ${Math.round(weight * 100)}%` : ''
    }`;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(
      (canvas.width - dw) / 2,
      (canvas.height - dh) / 2,
      ctx.measureText(label).width + 12 * ratio,
      20 * ratio
    );
    ctx.fillStyle = colours.fg;
    ctx.fillText(label, (canvas.width - dw) / 2 + 6 * ratio, (canvas.height - dh) / 2 + 4 * ratio);
    edit.bar.querySelector('.loop-head-pos').style.left = `${(100 * (edit.t + 0.5)) / frames.length}%`;
    edit.bar.querySelector('.loop-seam').style.left = '50%';
  },

  /* Colours for canvases (they can't read CSS variables): the theme's phosphor. */
  loopColours() {
    const style = getComputedStyle(document.body);
    const fg = style.getPropertyValue('--fg').trim() || '#33ff66';
    const hex = fg.replace('#', '');
    const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex;
    const rgb = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) || 0);
    return { fg, rgb };
  },

  /* The similarity map: frame a (down) against frame b (across), brighter where they're more alike; the
     lengths outside the search's range dimmed, the candidates as dots, the picked one in a box. */
  drawLoopMap() {
    const edit = this.loopEdit;
    if (!edit) return;
    const canvas = edit.map;
    const size = 256;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const analysis = LoopFinder.analysis;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    if (!analysis) return;
    const { rgb, fg } = this.loopColours();
    const n = analysis.count;
    const m = analysis.matrix;
    const per = n / size;
    const image = ctx.createImageData(size, size);
    const low = analysis.seamless;
    const span = analysis.random - analysis.seamless;
    const step = Math.max(1, Math.floor(per / 4)); // sample inside each block (the min of a few)
    const shortest = Math.round(LoopFinder.settings.minLength * analysis.fps);
    const longest =
      LoopFinder.settings.maxLength > 0 ? Math.round(LoopFinder.settings.maxLength * analysis.fps) : n;
    for (let y = 0; y < size; y++) {
      const a0 = Math.floor(y * per);
      const a1 = Math.max(a0 + 1, Math.floor((y + 1) * per));
      for (let x = 0; x < size; x++) {
        const b0 = Math.floor(x * per);
        const b1 = Math.max(b0 + 1, Math.floor((x + 1) * per));
        let best = Infinity;
        for (let a = a0; a < a1; a += step)
          for (let b = b0; b < b1; b += step) best = Math.min(best, m[a * n + b]);
        const value = clamp(1 - (best - low) / span, 0, 1) ** 2;
        const length = Math.abs((b0 + b1) / 2 - (a0 + a1) / 2);
        const dim = length < shortest || length > longest ? 0.35 : 1;
        const p = (y * size + x) * 4;
        image.data[p] = rgb[0] * value * dim;
        image.data[p + 1] = rgb[1] * value * dim;
        image.data[p + 2] = rgb[2] * value * dim;
        image.data[p + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    ctx.fillStyle = '#fff';
    for (const c of analysis.candidates || []) {
      ctx.fillRect((c.b / n) * size - 1, (c.a / n) * size - 1, 3, 3);
    }
    const pick = this.loopPick;
    if (pick) {
      ctx.strokeStyle = fg;
      ctx.lineWidth = 1;
      const x = (pick.b / n) * size;
      const y = (pick.a / n) * size;
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(x - 5.5, y - 5.5, 11, 11);
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, size);
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(size, y + 0.5);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  },

  /* The two frames that meet at the seam (the out frame and the in frame), side by side, and the score. */
  async drawLoopPair() {
    const edit = this.loopEdit;
    const analysis = LoopFinder.analysis;
    const pick = this.loopPick;
    const clip = this.loopClip && Media.clip(this.loopClip);
    const canvas = edit.pair;
    const w = 256;
    const h = 72;
    if (canvas.width !== w) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    if (!analysis || !pick || !clip) {
      edit.info.textContent = '';
      return;
    }
    const blend = LoopFinder.blendFor(analysis, pick);
    edit.info.textContent =
      `in  frame ${LoopFinder.frameNumber(analysis, pick.a)}\n` +
      `out frame ${LoopFinder.frameNumber(analysis, pick.b)} (plays to ${LoopFinder.frameNumber(analysis, pick.b) - 1})\n` +
      `${pick.frames} frames, ${pick.seconds.toFixed(2)} s\n` +
      `score ${Math.round(pick.score * 100)}%` +
      (blend.frames
        ? `\nblend ${blend.frames} frames, ${LOOP_BLENDS[blend.mode].toLowerCase()}`
        : '\nno blend (a cut)');
    const key = `${pick.a}|${pick.b}`;
    const draw = () => {
      if (this.loopPick !== pick) return;
      const left = LoopFinder.previewFrames.get(pick.b);
      const right = LoopFinder.previewFrames.get(pick.a);
      const fw = 124;
      const fh = Math.round((fw * analysis.height) / analysis.width) || 70;
      const top = Math.max(0, (h - fh) / 2);
      if (left) ctx.drawImage(left, 0, top, fw, fh);
      if (right) ctx.drawImage(right, w - fw, top, fw, fh);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(0, top, 30, 13);
      ctx.fillRect(w - fw, top, 22, 13);
      ctx.fillStyle = '#fff';
      ctx.font = '10px ui-monospace, Consolas, monospace';
      ctx.textBaseline = 'top';
      ctx.fillText('OUT', 3, top + 2);
      ctx.fillText('IN', w - fw + 3, top + 2);
    };
    if (LoopFinder.previewFrames.has(pick.a) && LoopFinder.previewFrames.has(pick.b)) return draw();
    this.loopPairKey = key;
    try {
      await LoopFinder.loadPreview(clip, [pick.a, pick.b]);
    } catch (error) {
      return;
    }
    if (this.loopPairKey === key) draw();
  },

  useLoopMarks() {
    const clip = this.loopClip && Media.clip(this.loopClip);
    if (!clip || !this.loopPick) return;
    LoopFinder.useMarks(clip, this.loopPick);
    const mark = Project.data.clipMarks[clip.id];
    this.loopUi.status.textContent = `In/out set: ${fmtTime(mark.in, 2)} → ${fmtTime(mark.out, 2)}. The clip loops there everywhere it's used (a straight cut).`;
  },

  /* Write the picked loop (blended) and add it to the library or save it. The file is reused while the loop and
     the blend stay the same. */
  async makeLoopFile(where) {
    const clip = this.loopClip && Media.clip(this.loopClip);
    const pick = this.loopPick;
    if (!clip || !pick || this.loopBusy) return;
    const ui = this.loopUi;
    const s = LoopFinder.settings;
    const key = `${clip.id}|${pick.a}|${pick.b}|${s.blend}|${s.blendFrames}`;
    this.loopBusy = true;
    this.refreshLoops();
    try {
      let file = this.loopFile && this.loopFile.key === key ? this.loopFile.file : null;
      if (!file) {
        file = await LoopFinder.render(clip, pick, (fraction) => {
          ui.status.textContent = `Writing the loop ${UI.asciiBar(fraction, 16)}`;
        });
        this.loopFile = { key, file };
      }
      if (where === 'library') {
        LoopFinder.addToLibrary(file);
        ui.status.textContent = `Added to the Library: Loops/${file.name}`;
      } else {
        const saved = await LoopFinder.save(file);
        ui.status.textContent = saved ? `Saved ${file.name}` : '';
      }
    } catch (error) {
      ui.status.textContent = `Couldn't write the loop: ${errorText(error)}`;
    } finally {
      this.loopBusy = false;
      this.refreshLoops();
    }
  },
});
