/* panels/composition.js: the Composition and Fill sections (Global group): output size, grid, cell
 * shape, gap, frame rate and 16:9 → 4:3 mode for the whole composition, and quick ways to fill every cell.
 *
 * Defines: Fill
 * Adds to UI: buildComposition, setGrid, refreshComposition, buildFill, refreshFillFolders
 *
 * The grid's geometry (cell sizes, bars, spans) is Layout's (composite.js); this only edits the settings.
 */
'use strict';

/* ── Fill: the whole grid from one folder ── */
const Fill = {
  EACH: '*each', // the folder picker's "each folder": cell 1 from the first folder, cell 2 the second…

  /* Every cell from `folder` (a folder id, or Fill.EACH: the folders that hold clips themselves, one per cell,
     repeating). `each`: 'folder' (the cell plays the folder, pass after pass) or 'clip' (one of its clips, on
     repeat). `start`: 'staggered' (each cell further through what it plays, cell 1 from the start) or 'synced'
     (all from their start). `order`: 'sequence' | 'shuffle' (a shuffled folder plays in its cell's seeded order;
     shuffled clips are dealt out in a new random order, kept in the cells). */
  apply({ folder, each = 'folder', start = 'staggered', order = 'sequence' }) {
    const folders =
      folder === this.EACH
        ? Media.folderList().filter((one) => one.clipIds.length)
        : [Media.folder(folder)].filter(Boolean);
    if (!folders.length) return false;
    const cells = Project.data.cells;
    if (each === 'clip') {
      let lists = folders.map((one) =>
        folder === this.EACH ? one.clipIds.slice() : Media.folderClipIds(one.id)
      );
      if (lists.some((ids) => !ids.length)) return false;
      if (order === 'shuffle') lists = lists.map((ids) => shuffled(ids, newSeed()));
      cells.forEach((cell, index) => {
        const ids = lists[index % lists.length];
        cell.source = { kind: 'clip', id: ids[Math.floor(index / lists.length) % ids.length] };
      });
    } else {
      cells.forEach((cell, index) => {
        cell.source = { kind: 'folder', id: folders[index % folders.length].id };
        cell.order = order;
      });
    }
    cells.forEach((cell) => (cell.offset = 0));
    if (start === 'staggered') {
      Schedule.mediaChanged();
      cells.forEach((cell, index) => {
        const cycle = Schedule.cycleLength(cell);
        cell.offset = Math.round(((cycle * index) / cells.length) * 100) / 100;
      });
    }
    Project.changed('cells', { apart: true });
    return true;
  },

  /* A folder of 9 clips on a 3×3 grid: each cell plays its own clip, all from their start. */
  onePerCell(folderId) {
    return this.apply({ folder: folderId, each: 'clip', start: 'synced' });
  },

  /* Cell 1 plays the first folder, cell 2 the second… (repeats if there are fewer folders than cells). Only
     folders that hold clips themselves: a folder of nine folders gives nine cells, not ten. */
  folderPerCell(order) {
    return this.apply({ folder: this.EACH, each: 'folder', start: 'synced', order });
  },

  clear() {
    for (const cell of Project.data.cells) cell.source = null;
    Project.changed('cells', { apart: true });
  },
};

UI.SECTION_INFO.composition =
  "Output size, grid and frame rate for the whole composition.\n\n16:9 cells keeps every cell 16:9 and adds bars if the grid doesn't fit the output; Fill the frame stretches the cells to fill it.";
UI.SECTION_INFO.fill =
  'Fills every cell as soon as you pick (pick again to fill again).\n\nFolder: every cell plays the whole folder. Clip: each cell plays one of its clips (a folder of 9 on a 3×3 grid: a different clip in each cell).\n\nStaggered: each cell starts further through. Synced: all start together.\n\nFolder "each folder": cell 1 plays the first folder, cell 2 the second, and so on.';

Object.assign(UI, {
  OUTPUT_PRESETS: [
    ['1920x1080', '1920 × 1080 (HD)'],
    ['3840x2160', '3840 × 2160 (4K)'],
    ['2560x1440', '2560 × 1440'],
    ['1280x720', '1280 × 720'],
    ['custom', 'Custom'],
  ],

  buildComposition() {
    const project = () => Project.data;
    // `what` tells the rest of the app what changed: 'size' re-lays out the grid
    const set = (what, change) => {
      change(project());
      Project.changed(what);
    };
    const checkbox = (what, key) =>
      el('input', {
        type: 'checkbox',
        onchange: (event) => set(what, (p) => (p[key] = event.target.checked)),
      });
    const controls = (this.compositionUi = {
      preset: this.select(this.OUTPUT_PRESETS, (value) => {
        if (value === 'custom') return;
        const [width, height] = value.split('x').map(Number);
        set('size', (p) => Object.assign(p, { width, height }));
      }),
      // even sizes only: video encoders need them
      width: this.number({ min: 64, max: 7680, step: 2 }, (value) =>
        set('size', (p) => (p.width = clamp(Math.round(value / 2) * 2 || 1920, 64, 7680)))
      ),
      height: this.number({ min: 64, max: 4320, step: 2 }, (value) =>
        set('size', (p) => (p.height = clamp(Math.round(value / 2) * 2 || 1080, 64, 4320)))
      ),
      cols: this.number({ min: 1, max: 16 }, (value) => this.setGrid(value, project().rows)),
      rows: this.number({ min: 1, max: 16 }, (value) => this.setGrid(project().cols, value)),
      shape: this.select(
        [
          ['16:9', '16:9 + bars'],
          ['fill', 'Fill frame'],
        ],
        (value) => set('size', (p) => (p.cellShape = value))
      ),
      gap: this.number({ min: 0, max: 200 }, (value) =>
        set('size', (p) => (p.gap = clamp(Math.round(value) || 0, 0, 200)))
      ),
      background: el('input', {
        type: 'color',
        oninput: (event) => set('look', (p) => (p.background = event.target.value)),
      }),
      fps: this.select(
        [24, 25, 30, 50, 60].map((fps) => [fps, `${fps} fps`]),
        (value) => set('look', (p) => (p.fps = Number(value)))
      ),
      fourThree: checkbox('look', 'fourThree'),
      spanBezel: checkbox('size', 'spanBezel'),
      info: el('div.note'), // the cell size, and the height that would fit the grid without bars
      fitHeight: this.button('Fit height to grid', () =>
        set('size', (p) => (p.height = Layout.heightForWidth(p)))
      ),
    });
    const quickGrids = el(
      'span.quick',
      {},
      ['2x2', '3x2', '3x3', '3x4', '4x4'].map((grid) => {
        const [cols, rows] = grid.split('x').map(Number);
        return this.button(`${cols}×${rows}`, () => this.setGrid(cols, rows), '.small');
      })
    );
    $('#composition').append(
      this.row('Output', controls.preset),
      this.row('', controls.width, el('span.times', {}, '×'), controls.height),
      this.row('Grid', controls.cols, el('span.times', {}, '×'), controls.rows),
      this.row('', quickGrids),
      this.row('Cells', controls.shape),
      this.row('Gap', controls.gap, el('span.unit', {}, 'px'), controls.background),
      this.row('Frame rate', controls.fps),
      this.check(
        controls.fourThree,
        '16:9 → 4:3 mode (all cells)',
        'Crops the centre 4:3 of each clip and stretches it across the 16:9 cell. It looks stretched on a 16:9 screen and correct on a 4:3 monitor fed a 16:9 signal.\n\nCells can override this in the Cell group.'
      ),
      this.check(
        controls.spanBezel,
        'Gaps cut through spans',
        'For a video wall with a gap set to the monitor bezels: a clip spanning several cells is laid out behind the gaps, so it lines up across the monitors.'
      ),
      controls.info,
      controls.fitHeight
    );
  },

  /* A new grid size; cells are kept where they still fit (Project.resizeCells). */
  setGrid(cols, rows) {
    const project = Project.data;
    project.cols = clamp(Math.round(cols) || 1, 1, 16);
    project.rows = clamp(Math.round(rows) || 1, 1, 16);
    Project.resizeCells();
    Project.changed('size');
  },

  refreshComposition() {
    const project = Project.data;
    const controls = this.compositionUi;
    const size = `${project.width}x${project.height}`;
    controls.preset.value = this.OUTPUT_PRESETS.some(([value]) => value === size) ? size : 'custom';
    controls.width.value = project.width;
    controls.height.value = project.height;
    controls.cols.value = project.cols;
    controls.rows.value = project.rows;
    controls.shape.value = project.cellShape;
    controls.gap.value = project.gap;
    controls.background.value = project.background;
    controls.fps.value = String(project.fps);
    controls.fourThree.checked = project.fourThree;
    controls.spanBezel.checked = project.spanBezel;

    const layout = Layout.compute(project);
    const fitted = Layout.heightForWidth(project); // the output height that fits the grid exactly
    const bars = project.cellShape === '16:9' && Math.abs(fitted - project.height) > 2;
    controls.info.textContent =
      `Cells ${Math.round(layout.cellW)} × ${Math.round(layout.cellH)}` +
      (bars ? ` · bars (${project.width} × ${fitted} fits)` : '');
    controls.fitHeight.hidden = !bars;
    // the Global group's head shows the essentials even while it's folded
    $('#global-meta').textContent =
      `${project.cols}×${project.rows} · ${project.width}×${project.height} · ${project.fps}`;
  },

  /* ── Fill ── */

  buildFill() {
    const state = (Chrome.state.fill ||= { each: 'folder', start: 'staggered', order: 'sequence' });
    const folder = el('select', { id: 'fill-folder' }); // filled by refreshFillFolders
    // every pick fills the grid at once
    const apply = () => {
      state.folder = folder.value;
      Chrome.save();
      if (folder.value) Fill.apply({ ...state, folder: folder.value });
    };
    folder.onchange = apply;
    const pick = (key) => (value) => {
      state[key] = value;
      apply();
    };
    const each = this.toggles(
      [
        ['folder', 'Folder'],
        ['clip', 'Clip'],
      ],
      pick('each')
    );
    const start = this.toggles(
      [
        ['staggered', 'Staggered'],
        ['synced', 'Synced'],
      ],
      pick('start')
    );
    const order = this.toggles(
      [
        ['sequence', 'In order'],
        ['shuffle', 'Shuffled'],
      ],
      pick('order')
    );
    each.id = 'fill-each';
    start.id = 'fill-start';
    order.id = 'fill-order';
    each.show(state.each);
    start.show(state.start);
    order.show(state.order);
    $('#fill').append(
      el(
        'div',
        { id: 'fill-box' },
        this.row('Folder', folder),
        this.toggleRow('Each cell', each),
        this.toggleRow('Start', start),
        this.toggleRow('Order', order),
        this.button('Clear', () => Fill.clear(), '.wide.quiet.reset')
      )
    );
  },

  /* Fill's folder picker: the loaded folders (it keeps its choice while that folder is still there). */
  refreshFillFolders() {
    const select = $('#fill-folder');
    const keep = select.value;
    const folders = Media.folderList();
    select.textContent = '';
    select.append(...folders.map((folder) => this.folderOption(folder)));
    if (folders.filter((folder) => folder.clipIds.length).length > 1)
      select.append(el('option', { value: Fill.EACH }, 'each folder'));
    const wanted = keep || (Chrome.state.fill && Chrome.state.fill.folder);
    if (
      wanted &&
      (wanted === Fill.EACH ? select.querySelector(`option[value="${Fill.EACH}"]`) : Media.folder(wanted))
    )
      select.value = wanted;
    $('#fill-box').classList.toggle('disabled', !folders.length);
  },
});
