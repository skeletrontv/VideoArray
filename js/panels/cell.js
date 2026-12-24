/* panels/cell.js: the Cell group (right panel): settings for the selected cells (click a cell in the preview;
 * shift-click for more). Its source (a clip, a folder, favourites, images), how a folder plays, where it starts, its
 * video matrix group, how the picture fits, per-cell overrides of the Global settings, image cells, brightness /
 * contrast / saturation / hue, merging cells into a span, and copying, pasting and swapping cells.
 *
 * Adds to UI: buildCell, mergeSelection, splitSelection, copyCell, pasteCell, swapCells, refreshCell, cellTitle,
 *             matrixInfo, cellInfo, refreshCellSources
 *
 * A cell is an entry of Project.data.cells (newCell in core.js); spans are Project.data.spans, laid out by Layout
 * (composite.js). Which cells are selected is Preview.selected. Every change applies to all of them.
 */
'use strict';

UI.SECTION_INFO.cell =
  "Settings for the selected cells. Click a cell in the preview to select it; Shift-click to add or remove cells; Ctrl+A selects all.\n\nChanges apply to every selected cell.\n\nCopy (Ctrl+C) takes the cell's source and every setting; Paste (Ctrl+V) puts them on the selected cells. Drag a cell onto another in the preview to swap them. Spans stay where they are: only what plays in them moves.";

Object.assign(UI, {
  /* The Cell group's folds: their settings, each with its value when nothing is changed */
  CELL_FOLDS: {
    overrides: {
      fourThree: 'auto',
      swaps: 'auto',
      filter: 'auto',
      filterOn: 'auto',
      effects: 'auto',
      bulge: 'auto',
      mosh: 'auto',
      frame: 'auto',
      logo: 'auto',
    },
    correction: { brightness: 1, contrast: 1, saturation: 1, hue: 0 },
  },

  buildCell() {
    // every change applies to each selected cell
    const edit = (change) => {
      for (const index of Preview.selected) change(Project.data.cells[index]);
      Project.changed();
    };
    // a drop-down that sets one of the cell's settings
    const choice = (key, options) => this.select(options, (value) => edit((cell) => (cell[key] = value)));
    const AS_COMPOSITION = ['auto', 'As composition']; // follow the Global setting
    const ON = ['on', 'On'];
    const OFF = ['off', 'Off'];
    const percent = (value) => `${Math.round(value * 100)}%`;
    const adjust = (key, min, max, step, format = percent) =>
      this.range(min, max, step, (value) => edit((cell) => (cell[key] = value)), format);

    const controls = (this.cellUi = {
      // the cell's source: filled by refreshCellSources
      source: el('select', {
        id: 'cell-source',
        onchange: (event) => edit((cell) => (cell.source = this.sourceFromValue(event.target.value))),
      }),
      order: choice('order', [
        ['sequence', 'In order'],
        ['shuffle', 'Shuffled'],
      ]),
      reshuffle: this.reroll(() => edit((cell) => (cell.seed = newSeed())), 'Reshuffle: a new order'),
      offset: this.number({ step: 0.1 }, (value) => edit((cell) => (cell.offset = value || 0))),
      fit: choice('fit', [
        ['cover', 'Fill (crop)'],
        ['contain', 'Fit (bars)'],
        ['stretch', 'Stretch'],
      ]),
      // overrides of the Global settings
      fourThree: choice('fourThree', [AS_COMPOSITION, ON, OFF]),
      swaps: choice('swaps', [AS_COMPOSITION, ON, OFF]),
      filter: choice('filter', [
        AS_COMPOSITION,
        ...Object.entries(FILTERS).map(([value, [label]]) => [value, label]),
      ]),
      // what the filter colours (look.filterOn, for this cell)
      filterOn: choice('filterOn', [
        AS_COMPOSITION,
        ['clips', 'Clips only'],
        ['clips+transitions+wall', 'Clips, transitions'],
        ['all', 'Everything'],
      ]),
      bulge: choice('bulge', [AS_COMPOSITION, ON, OFF]),
      effects: choice('effects', [AS_COMPOSITION, OFF]),
      frame: choice('frame', [AS_COMPOSITION, OFF]),
      mosh: choice('mosh', [AS_COMPOSITION, OFF]),
      logo: choice('logo', [AS_COMPOSITION, ON, OFF]),
      // video matrix: one picture across this group's screens on the wall (matrix.js)
      matrix: choice('matrix', [['', 'Off'], ...MATRIX_GROUPS.map((name) => [name, `Group ${name}`])]),
      matrixNote: el('div.note'),
      // image cells (an image, or a folder of them, on a colour)
      imageBackground: el('input', {
        type: 'color',
        oninput: (event) => edit((cell) => (cell.imageBackground = event.target.value)),
      }),
      imageSize: this.amount((value) => edit((cell) => (cell.imageSize = Math.max(0.05, value)))),
      imageFit: choice('imageFit', [
        ['size', 'Sized'],
        ['cover', 'Fill the cell'],
      ]),
      imageMotion: this.amount((value) => edit((cell) => (cell.imageMotion = value))),
      // picture adjustments (1 = as it is)
      brightness: adjust('brightness', 0, 2, 0.01),
      contrast: adjust('contrast', 0, 2, 0.01),
      saturation: adjust('saturation', 0, 3, 0.01),
      hue: adjust('hue', -180, 180, 1, (value) => `${value}°`),
      info: el('div.note'), // what the cell plays, or what's missing
      title: $('#cell-title'), // the group's head: "Cell 4", "Span 1 (2×2)", "3 cells"
      merge: this.button('Merge', () => this.mergeSelection(), '.small'),
      split: this.button('Split', () => this.splitSelection(), '.small'),
    });
    controls.copy = this.button('Copy', () => this.copyCell(), '.small');
    controls.copy.title = "Copy the cell's source and every setting (Ctrl+C)";
    controls.paste = this.button('Paste', () => this.pasteCell(), '.small');
    $('#cell-actions').append(
      controls.copy,
      controls.paste,
      this.button('Select all', () => Preview.selectAll(), '.small')
    );
    const resetAdjustments = () => edit((cell) => Object.assign(cell, this.CELL_FOLDS.correction));
    // a group of settings that folds (Chrome remembers it); its head says how many are changed ("2*")
    controls.changed = {};
    const fold = (key, name, more, ...rows) =>
      el(
        'div.fold.starts-open',
        { dataset: { key: `cell-${key}` } },
        el(
          'div.fold-head',
          {},
          el('span', {}, name),
          (controls.changed[key] = el('span.fold-changed')),
          ...more
        ),
        el('div.fold-body', {}, rows)
      );
    $('#cell').append(
      this.row(
        'Span',
        controls.merge,
        controls.split,
        this.info(
          'Merge makes the selected cells (shift-click to select several) one span that plays one source across the block, like a video wall. The top-left cell keeps its settings. Split makes a selected span single cells again.'
        )
      ),
      this.row('Source', controls.source),
      this.row(
        'Video matrix',
        controls.matrix,
        this.info(
          "Cells in the same group show one picture together, spread over their monitors as they really sit on the wall (set up in the Wall section): each monitor shows only the part of the picture behind its screen, so the picture lines up across bezels and different sizes.\n\nThe group's lowest-numbered cell plays the picture with its own source and settings (transitions, filter, fit…); the other cells' own sources rest until the group is off. A cell counts only when a screen on the wall is fed by it.\n\nTo switch between the grid and the matrix over time, save one scene with the group on and one with it off, and play them on the timeline."
        )
      ),
      controls.matrixNote,
      (controls.orderRow = this.row('Play', controls.order, controls.reshuffle)),
      this.row('Start at', controls.offset, el('span.unit', {}, 's')),
      this.row('Fit', controls.fit),
      (controls.imageRow = this.row('Image', controls.imageFit, controls.imageBackground)),
      (controls.imageSizeRow = this.row('Size', controls.imageSize, controls.imageSize.readout)),
      (controls.imageMotionRow = this.row('Pan & zoom', controls.imageMotion, controls.imageMotion.readout)),
      controls.info,
      fold(
        'overrides',
        'Overrides',
        [],
        this.row('4:3 mode', controls.fourThree),
        this.row('Transitions', controls.swaps), // swaps on or off (the Transitions section)
        this.row('Filter', controls.filter),
        this.row('Colours', controls.filterOn),
        this.row('Textures', controls.effects),
        this.row('Bulge', controls.bulge),
        this.row('Mosh', controls.mosh),
        this.row('Frame', controls.frame),
        this.row('Logo', controls.logo)
      ),
      fold(
        'correction',
        'Color correction',
        [this.resetButton(resetAdjustments, 'Reset the color correction')],
        this.row('Brightness', controls.brightness, controls.brightness.readout),
        this.row('Contrast', controls.contrast, controls.contrast.readout),
        this.row('Saturation', controls.saturation, controls.saturation.readout),
        this.row('Hue', controls.hue, controls.hue.readout)
      )
    );
  },

  /* ── spans ── */

  /* The selected cells' bounding block becomes one span, led by its top-left cell (which keeps its settings, and
     takes a source from the others if it has none). Spans inside the block are replaced. */
  mergeSelection() {
    const project = Project.data;
    const picked = [...Preview.selected];
    if (picked.length < 2) return;
    // the corners of every selected cell (a selected span counts with its whole block)
    const corners = [];
    for (const index of picked) {
      const col = index % project.cols;
      const row = Math.floor(index / project.cols);
      const span = Layout.validSpans(project).find((s) => s.col === col && s.row === row);
      corners.push([col, row], span ? [col + span.cols - 1, row + span.rows - 1] : [col, row]);
    }
    const col = Math.min(...corners.map(([c]) => c));
    const row = Math.min(...corners.map(([, r]) => r));
    const cols = Math.max(...corners.map(([c]) => c)) - col + 1;
    const rows = Math.max(...corners.map(([, r]) => r)) - row + 1;
    const outside = (s) =>
      s.col >= col + cols || s.col + s.cols <= col || s.row >= row + rows || s.row + s.rows <= row;
    project.spans = (project.spans || []).filter(outside);
    project.spans.push({ col, row, cols, rows });
    const lead = row * project.cols + col;
    if (!project.cells[lead].source) {
      const donor = picked.map((index) => project.cells[index]).find((cell) => cell.source);
      if (donor) project.cells[lead].source = { ...donor.source };
    }
    Preview.selected = new Set([lead]);
    Project.changed('size');
    Bus.emit('selection');
  },

  /* Selected spans go back to single cells. */
  splitSelection() {
    const project = Project.data;
    project.spans = (project.spans || []).filter((s) => !Preview.selected.has(s.row * project.cols + s.col));
    Project.changed('size');
  },

  /* ── copy, paste and swap ── */

  cellClipboard: null, // { cell, from }: a copy of a cell (its source, settings and seed) and where it came from

  /* Copy the first selected cell. → whether there was one */
  copyCell() {
    const from = [...Preview.selected][0];
    const cell = Project.data.cells[from];
    if (!cell) return false;
    this.cellClipboard = { cell: structuredClone(cell), from };
    this.refreshCell();
    return true;
  },

  /* The copy onto every selected cell, seed included, so a pasted cell plays just like the one copied (Reshuffle
     gives it its own order). → whether anything was pasted */
  pasteCell() {
    const cells = Project.data.cells;
    if (!this.cellClipboard || Exporter.running) return false;
    const targets = [...Preview.selected].filter((index) => cells[index]);
    if (!targets.length) return false;
    for (const index of targets) cells[index] = structuredClone(this.cellClipboard.cell);
    Project.changed('cells', { apart: true });
    return true;
  },

  /* Swap two cells: everything they play and every setting. Spans stay put (they're positions in the grid);
     the dragged cell stays selected in its new place. */
  swapCells(from, to) {
    const cells = Project.data.cells;
    if (Exporter.running || from === to || !cells[from] || !cells[to]) return;
    [cells[from], cells[to]] = [cells[to], cells[from]];
    Project.changed('cells', { apart: true });
    Preview.select(to, false);
  },

  /* ── showing the selection ── */

  /* The selected cells' settings in the controls. A setting that differs between them shows blank. */
  refreshCell() {
    const indices = [...Preview.selected];
    const cells = indices.map((index) => Project.data.cells[index]).filter(Boolean);
    if (!cells.length) return;
    const first = cells[0];
    const same = (key) => cells.every((cell) => cell[key] === first[key]);
    const controls = this.cellUi;
    const project = Project.data;
    const spans = Layout.validSpans(project);
    const spanAt = (index) => spans.find((s) => s.row * project.cols + s.col === index);
    controls.title.textContent = this.cellTitle(indices, spanAt);
    // Merge is for two cells or more, Split for a span (several cells already); faded otherwise
    controls.merge.disabled = cells.length < 2;
    controls.merge.title = cells.length < 2 ? 'Shift-click more cells to merge them' : 'Make them one span';
    controls.split.disabled = !indices.some((index) => spanAt(index));
    controls.split.title = controls.split.disabled ? 'Select a span to split it' : 'Back to single cells';
    const copied = this.cellClipboard;
    controls.paste.disabled = !copied;
    controls.paste.title = copied
      ? `Paste cell ${copied.from + 1}'s source and settings onto the selected cells (Ctrl+V)`
      : 'Copy a cell first (Ctrl+C)';

    const sources = cells.map((cell) => this.sourceValue(cell.source));
    if (sources.every((value) => value === sources[0])) {
      const value = sources[0];
      // a source that isn't loaded still shows, by name
      if (value && ![...controls.source.options].some((option) => option.value === value))
        controls.source.append(el('option', { value }, `${Media.sourceName(first.source)} (not loaded)`));
      controls.source.value = value;
    } else {
      controls.source.selectedIndex = -1;
    }
    for (const key of [
      'order',
      'fit',
      'fourThree',
      'swaps',
      'filter',
      'filterOn',
      'effects',
      'bulge',
      'mosh',
      'frame',
      'logo',
      'imageFit',
    ])
      controls[key].value = same(key) ? first[key] : '';
    if (same('matrix')) controls.matrix.value = first.matrix || '';
    else controls.matrix.selectedIndex = -1;
    const matrix = indices.length === 1 ? this.matrixInfo(indices[0]) : { text: '', error: false };
    controls.matrixNote.textContent = matrix.text;
    controls.matrixNote.classList.toggle('error', matrix.error);
    controls.offset.value = same('offset') ? first.offset : '';
    controls.offset.placeholder = same('offset') ? '' : 'mixed';
    controls.imageRow.hidden = !cells.some((cell) => Logos.isImageSource(cell.source));
    controls.imageSize.show(first.imageSize);
    controls.imageBackground.value = first.imageBackground;
    controls.imageMotion.show(first.imageMotion);
    controls.imageSizeRow.hidden = controls.imageRow.hidden || first.imageFit === 'cover';
    controls.imageMotionRow.hidden = controls.imageRow.hidden;
    for (const key of Object.keys(this.CELL_FOLDS.correction)) controls[key].show(first[key]);
    for (const [name, defaults] of Object.entries(this.CELL_FOLDS)) {
      const changed = Object.entries(defaults).filter(([key, value]) =>
        cells.some((cell) => cell[key] !== value)
      );
      controls.changed[name].textContent = changed.length ? `${changed.length}*` : '';
      controls.changed[name].title = changed.length ? `${changed.length} changed` : '';
    }
    controls.orderRow.hidden = !cells.some(
      (cell) => cell.source && ['folder', 'bin'].includes(cell.source.kind)
    );

    const info = cells.length === 1 ? this.cellInfo(first) : { text: '', error: false };
    controls.info.textContent = info.text;
    controls.info.classList.toggle('error', info.error);
  },

  /* "Cell 4", "Span 1 (2×2)" or "3 cells" */
  cellTitle(indices, spanAt) {
    if (indices.length > 1) return `${indices.length} cells`;
    const span = spanAt(indices[0]);
    return span ? `Span ${indices[0] + 1} (${span.cols}×${span.rows})` : `Cell ${indices[0] + 1}`;
  },

  /* A cell's video matrix group, as it stands: → { text, error } */
  matrixInfo(index) {
    const project = Project.data;
    const name = project.cells[index].matrix;
    if (!name) return { text: '', error: false };
    const group = Matrix.groupOf(project, Preview.layout, index);
    if (!group)
      return { text: 'No screen on the wall is fed by this cell: it plays on its own.', error: true };
    const cells = group.members.map((m) => m.index + 1).join(', ');
    return {
      text:
        group.lead === index
          ? `Group ${name}: cells ${cells}. This cell's source plays across them.`
          : `Group ${name}: cells ${cells}. Shows cell ${group.lead + 1}'s picture on this screen.`,
      error: false,
    };
  },

  /* What one cell plays, or what's missing: → { text, error } */
  cellInfo(cell) {
    if (Logos.isImageSource(cell.source)) {
      const count = Images.listFor(cell.source).length;
      if (!count) return { text: 'Not loaded: add its folder under Logos & images.', error: true };
      const next = count > 1 ? ` · next every ${Project.data.logos.every} s` : '';
      return { text: `Image cell · ${plural(count, 'image')}${next}`, error: false };
    }
    if (!cell.source) return { text: 'Empty: pick a source or drag one onto the cell.', error: false };
    if (cell.source.kind === 'camera') {
      const camera = Cameras.find(Project.data, cell.source.id);
      if (!camera) return { text: 'This camera was deleted: pick another source.', error: true };
      const feed = Cameras.feeds.get(camera.input);
      if (feed && feed.state === 'live') return { text: 'Live camera', error: false };
      return { text: `Camera: ${Cameras.status(camera.input)}`, error: !!feed && feed.state !== 'starting' };
    }
    if (!Media.sourceExists(cell.source))
      return { text: 'Not loaded: add its folder again to reconnect.', error: true };
    const playlist = Media.playlistFor(cell.source);
    return {
      text: `${plural(playlist.length, 'clip')} · repeats after ${fmtTime(Schedule.cycleLength(cell))}`,
      error: false,
    };
  },

  /* The cell's source picker: empty, ★ Favourites or a whole folder, any one clip or live source
     (grouped by folder), or an image folder or image. Values are "kind:id", as the picker's handler and refreshCell read them. */
  refreshCellSources() {
    const option = (value, label) => el('option', { value }, label);
    const folders = Media.folderList();
    const select = $('#cell-source');
    select.textContent = '';
    select.append(
      option('', '— empty —'),
      el(
        'optgroup',
        { label: 'Folders (play every clip)' },
        option('favourites:★', '★ Favourites'),
        folders.map((folder) => option(`folder:${folder.id}`, folder.id))
      ),
      Project.data.bins.length
        ? el(
            'optgroup',
            { label: 'Your folders' },
            UI.binList().map(([bin, depth]) => option(`bin:${bin.id}`, `${'  '.repeat(depth)}▦ ${bin.name}`))
          )
        : '',
      // spread: el() flattens lists of children, but the DOM's own append() doesn't
      ...this.fileGroups(),
      Project.data.cameras.length
        ? el(
            'optgroup',
            { label: 'Cameras' },
            Project.data.cameras.map((camera) => option(`camera:${camera.id}`, `◉ ${camera.name}`))
          )
        : '',
      ...Images.folderList().map((folder) =>
        el(
          'optgroup',
          { label: `Images: ${folder.id}` },
          option(`images:${folder.id}`, `All of ${folder.name} (cycles)`),
          folder.imageIds.map((id) => option(`image:${id}`, Images.image(id).name))
        )
      )
    );
  },
});
