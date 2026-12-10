/* panels/cell.js: the Cell group (right): source and playback settings for the selected cells, spans.
 *
 * Adds to UI: buildCell, mergeSelection, splitSelection, refreshCell
 */
'use strict';

UI.SECTION_INFO.cell =
  'Settings for the selected cells. Click a cell in the preview to select it; Shift-click to add or remove cells; Ctrl+A selects all.\n\nChanges apply to every selected cell.';

Object.assign(UI, {
  buildCell() {
    const percent = (value) => `${Math.round(value * 100)}%`;
    const edit = (change) => {
      for (const index of Preview.selected) change(Project.data.cells[index]);
      Project.changed();
    };
    const source = el('select', {
      id: 'cell-source',
      onchange: (event) => {
        const value = event.target.value;
        const colon = value.indexOf(':');
        edit(
          (cell) => (cell.source = value ? { kind: value.slice(0, colon), id: value.slice(colon + 1) } : null)
        );
      },
    });
    this.cell = {
      source,
      order: this.select(
        [
          ['sequence', 'In order'],
          ['shuffle', 'Shuffled'],
        ],
        (value) => edit((cell) => (cell.order = value))
      ),
      reshuffle: this.button(
        'Reshuffle',
        () => edit((cell) => (cell.seed = Math.floor(Math.random() * 1e9))),
        '.small'
      ),
      offset: this.number({ step: 0.1 }, (value) => edit((cell) => (cell.offset = value || 0))),
      fit: this.select(
        [
          ['cover', 'Fill (crop)'],
          ['contain', 'Fit (bars)'],
          ['stretch', 'Stretch'],
        ],
        (value) => edit((cell) => (cell.fit = value))
      ),
      fourThree: this.select(
        [
          ['auto', 'As composition'],
          ['on', 'On'],
          ['off', 'Off'],
        ],
        (value) => edit((cell) => (cell.fourThree = value))
      ),
      swaps: this.select(
        [
          ['auto', 'As composition'],
          ['on', 'On'],
          ['off', 'Off'],
        ],
        (value) => edit((cell) => (cell.swaps = value))
      ),
      filter: this.select(
        [['auto', 'As composition'], ...Object.entries(FILTERS).map(([value, [label]]) => [value, label])],
        (value) => edit((cell) => (cell.filter = value))
      ),
      effects: this.select(
        [
          ['auto', 'As composition'],
          ['off', 'Off'],
        ],
        (value) => edit((cell) => (cell.effects = value))
      ),
      frame: this.select(
        [
          ['auto', 'As composition'],
          ['off', 'Off'],
        ],
        (value) => edit((cell) => (cell.frame = value))
      ),
      mosh: this.select(
        [
          ['auto', 'As composition'],
          ['off', 'Off'],
        ],
        (value) => edit((cell) => (cell.mosh = value))
      ),
      logo: this.select(
        [
          ['auto', 'As composition'],
          ['on', 'On'],
          ['off', 'Off'],
        ],
        (value) => edit((cell) => (cell.logo = value))
      ),
      imageBackground: el('input', {
        type: 'color',
        oninput: (event) => edit((cell) => (cell.imageBackground = event.target.value)),
      }),
      imageSize: this.amount((value) => edit((cell) => (cell.imageSize = Math.max(0.05, value)))),
      imageFit: this.select(
        [
          ['size', 'Sized'],
          ['cover', 'Fill the cell'],
        ],
        (value) => edit((cell) => (cell.imageFit = value))
      ),
      imageMotion: this.amount((value) => edit((cell) => (cell.imageMotion = value))),
      brightness: this.range(0, 2, 0.01, (value) => edit((cell) => (cell.brightness = value)), percent),
      contrast: this.range(0, 2, 0.01, (value) => edit((cell) => (cell.contrast = value)), percent),
      saturation: this.range(0, 3, 0.01, (value) => edit((cell) => (cell.saturation = value)), percent),
      hue: this.range(
        -180,
        180,
        1,
        (value) => edit((cell) => (cell.hue = value)),
        (value) => `${value}°`
      ),
      info: el('div.note'),
    };
    const c = this.cell;
    c.orderRow = this.row('Play', c.order, c.reshuffle);
    c.title = $('#cell-title');
    $('#cell-actions').append(this.button('Select all', () => Preview.selectAll(), '.small'));
    c.merge = this.button('Merge into a span', () => this.mergeSelection(), '.small');
    c.split = this.button('Split span', () => this.splitSelection(), '.small');
    c.spanRow = this.row(
      'Span',
      c.merge,
      c.split,
      this.info(
        'Merge the selected cells (shift-click to select several) into one span that plays one source across the block, like a video wall. The top-left cell keeps its settings.'
      )
    );
    $('#cell').append(
      c.spanRow,
      this.row('Source', c.source),
      c.orderRow,
      this.row('Start at', c.offset, el('span.unit', {}, 's')),
      this.row('Fit', c.fit),
      this.row('4:3 mode', c.fourThree),
      this.row('Swaps', c.swaps),
      this.row('Filter', c.filter),
      this.row('Textures', c.effects),
      this.row('Mosh', c.mosh),
      this.row('Frame', c.frame),
      this.row('Logo', c.logo),
      (c.imageRow = this.row('Image', c.imageFit, c.imageBackground)),
      (c.imageSizeRow = this.row('Size', c.imageSize, c.imageSize.readout)),
      (c.imageMotionRow = this.row('Pan & zoom', c.imageMotion, c.imageMotion.readout)),
      el(
        'div.blend-head',
        {},
        'Adjust',
        this.button(
          'Reset',
          () => edit((cell) => Object.assign(cell, { brightness: 1, contrast: 1, saturation: 1, hue: 0 })),
          '.small.quiet'
        )
      ),
      this.row('Brightness', c.brightness, c.brightness.readout),
      this.row('Contrast', c.contrast, c.contrast.readout),
      this.row('Saturation', c.saturation, c.saturation.readout),
      this.row('Hue', c.hue, c.hue.readout),
      c.info
    );
  },

  /* the selected cells' bounding block becomes one span, led by its top-left cell */
  mergeSelection() {
    const project = Project.data;
    const picked = [...Preview.selected];
    if (picked.length < 2) return;
    // a selected span counts with its whole block
    const slots = [];
    for (const index of picked) {
      const col = index % project.cols;
      const row = Math.floor(index / project.cols);
      const span = Layout.validSpans(project).find((s) => s.col === col && s.row === row);
      slots.push([col, row], span ? [col + span.cols - 1, row + span.rows - 1] : [col, row]);
    }
    const col = Math.min(...slots.map(([c]) => c));
    const row = Math.min(...slots.map(([, r]) => r));
    const cols = Math.max(...slots.map(([c]) => c)) - col + 1;
    const rows = Math.max(...slots.map(([, r]) => r)) - row + 1;
    project.spans = (project.spans || []).filter(
      (s) => s.col >= col + cols || s.col + s.cols <= col || s.row >= row + rows || s.row + s.rows <= row
    );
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

  splitSelection() {
    const project = Project.data;
    project.spans = (project.spans || []).filter((s) => !Preview.selected.has(s.row * project.cols + s.col));
    Project.changed('size');
  },

  refreshCell() {
    const indices = [...Preview.selected];
    const cells = indices.map((index) => Project.data.cells[index]).filter(Boolean);
    if (!cells.length) return;
    const first = cells[0];
    const same = (read) => cells.every((cell) => read(cell) === read(first));
    const c = this.cell;
    const project = Project.data;
    const spans = Layout.validSpans(project);
    const spanAt = (index) => spans.find((s) => s.row * project.cols + s.col === index);
    const leading = indices.filter((index) => spanAt(index));
    const one = cells.length === 1 && spanAt(indices[0]);
    c.title.textContent =
      cells.length > 1
        ? `${cells.length} cells selected`
        : one
          ? `Span ${indices[0] + 1} (${one.cols}×${one.rows})`
          : `Cell ${indices[0] + 1}`;
    c.merge.hidden = cells.length < 2;
    c.split.hidden = !leading.length;

    const sourceKey = (cell) => (cell.source ? `${cell.source.kind}:${cell.source.id}` : '');
    if (same(sourceKey)) {
      const key = sourceKey(first);
      if (key && ![...c.source.options].some((option) => option.value === key)) {
        c.source.append(el('option', { value: key }, `${Media.sourceName(first.source)} (not loaded)`));
      }
      c.source.value = key;
    } else {
      c.source.selectedIndex = -1;
    }
    c.order.value = same((cell) => cell.order) ? first.order : '';
    c.offset.value = same((cell) => cell.offset) ? first.offset : '';
    c.offset.placeholder = same((cell) => cell.offset) ? '' : 'mixed';
    c.fit.value = same((cell) => cell.fit) ? first.fit : '';
    c.fourThree.value = same((cell) => cell.fourThree) ? first.fourThree : '';
    c.swaps.value = same((cell) => cell.swaps) ? first.swaps : '';
    c.filter.value = same((cell) => cell.filter) ? first.filter : '';
    c.effects.value = same((cell) => cell.effects) ? first.effects : '';
    c.mosh.value = same((cell) => cell.mosh) ? first.mosh : '';
    c.frame.value = same((cell) => cell.frame) ? first.frame : '';
    c.logo.value = same((cell) => cell.logo) ? first.logo : '';
    c.imageRow.hidden = !cells.some((cell) => Logos.isImageSource(cell.source));
    c.imageSize.show(first.imageSize);
    c.imageBackground.value = first.imageBackground;
    c.imageFit.value = same((cell) => cell.imageFit) ? first.imageFit : '';
    c.imageMotion.show(first.imageMotion);
    c.imageSizeRow.hidden = c.imageRow.hidden || first.imageFit === 'cover';
    c.imageMotionRow.hidden = c.imageRow.hidden;
    for (const key of ['brightness', 'contrast', 'saturation', 'hue']) c[key].show(first[key]);
    c.orderRow.hidden = !cells.some((cell) => cell.source && cell.source.kind === 'folder');

    if (cells.length === 1 && Logos.isImageSource(first.source)) {
      const count = Images.listFor(first.source).length;
      c.info.classList.toggle('error', !count);
      c.info.textContent = count
        ? `Image cell · ${count} image${count === 1 ? '' : 's'}${count > 1 ? ` · next every ${Project.data.logos.every} s` : ''}`
        : 'Not loaded: add its folder under Logos & images.';
    } else if (cells.length === 1) {
      const playlist = Media.playlistFor(first.source);
      const cycle = Schedule.cycleLength(first);
      c.info.classList.toggle('error', !!first.source && !Media.sourceExists(first.source));
      c.info.textContent = !first.source
        ? 'Empty: pick a source or drag one onto the cell.'
        : !Media.sourceExists(first.source)
          ? 'Not loaded: add its folder again to reconnect.'
          : `${playlist.length} clip${playlist.length === 1 ? '' : 's'} · repeats after ${fmtTime(cycle)}`;
    } else {
      c.info.classList.remove('error');
      c.info.textContent = '';
    }
  },

  /* The cell's source picker: empty, ★ Favourites or a whole folder, any one clip (grouped by folder), or an
     image folder or image. Values are "kind:id", as the picker's handler and refreshCell read them. */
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
      folders.map((folder) =>
        el(
          'optgroup',
          { label: folder.id },
          folder.clipIds.map((id) => option(`clip:${id}`, Media.clip(id).name))
        )
      ),
      Images.folderList().map((folder) =>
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
