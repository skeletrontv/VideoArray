/* panels/composition.js: the Composition and Distribution sections (Global group): output size, grid, cell
 * shape, gap, frame rate and 16:9 → 4:3 mode for the whole composition, and quick ways to fill every cell.
 *
 * Defines: Fill
 * Adds to UI: buildComposition, setGrid, refreshComposition, buildFill, refreshFillFolders
 *
 * The grid's geometry (cell sizes, bars, spans) is Layout's (composite.js); this only edits the settings.
 */
'use strict';

/* ── Fill: quick ways to assign a folder across the whole grid ── */
const Fill = {
  /* A folder of 9 clips on a 3×3 grid: each cell plays its own clip. */
  onePerCell(folderId) {
    const ids = Media.folderClipIds(folderId); // its sub folders' too
    if (!ids.length) return;
    Project.data.cells.forEach((cell, index) => {
      cell.source = { kind: 'clip', id: ids[index % ids.length] };
      cell.offset = 0;
    });
    Project.changed();
  },

  /* Every cell plays the whole folder, each starting a different way through it. */
  staggered(folderId, order) {
    const folder = Media.folder(folderId);
    if (!folder) return;
    const cells = Project.data.cells;
    cells.forEach((cell) => {
      cell.source = { kind: 'folder', id: folderId };
      cell.order = order;
    });
    Schedule.mediaChanged();
    const cycle = Schedule.cycleLength(cells[0]);
    cells.forEach((cell, index) => (cell.offset = Math.round(((cycle * index) / cells.length) * 100) / 100));
    Project.changed();
  },

  /* Cell 1 plays the first folder, cell 2 the second… (repeats if there are fewer folders than cells). Only
     folders that hold clips themselves: a folder of nine folders gives nine cells, not ten. */
  folderPerCell(order) {
    const folders = Media.folderList().filter((folder) => folder.clipIds.length);
    if (!folders.length) return;
    Project.data.cells.forEach((cell, index) => {
      cell.source = { kind: 'folder', id: folders[index % folders.length].id };
      cell.order = order;
      cell.offset = 0;
    });
    Project.changed();
  },

  clear() {
    for (const cell of Project.data.cells) cell.source = null;
    Project.changed();
  },
};

UI.SECTION_INFO.composition =
  "Output size, grid and frame rate for the whole composition.\n\n16:9 cells keeps every cell 16:9 and adds bars if the grid doesn't fit the output; Fill the frame stretches the cells to fill it.";
UI.SECTION_INFO.fill =
  'Quick ways to fill the whole grid:\n\nOne clip per cell: a folder of 9 on a 3×3 grid puts a different clip in each cell.\n\nWhole folder in every cell: every cell plays the folder, each starting at a different point.\n\nA different folder per cell: cell 1 plays the first folder, cell 2 the second, and so on.';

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

  /* ── Distribution (Fill) ── */

  buildFill() {
    const folder = el('select', { id: 'fill-folder' }); // filled by refreshFillFolders
    const order = this.select(
      [
        ['sequence', 'in order'],
        ['shuffle', 'shuffled'],
      ],
      () => {} // read when a button is pressed
    );
    order.id = 'fill-order';
    $('#fill').append(
      el(
        'div',
        { id: 'fill-box' },
        this.row('Folder', folder),
        this.row('Order', order),
        el(
          'div.buttons',
          {},
          this.button('One clip per cell', () => Fill.onePerCell(folder.value), '.wide'),
          this.button(
            'Whole folder in every cell, staggered',
            () => Fill.staggered(folder.value, order.value),
            '.wide'
          ),
          this.button('A different folder per cell', () => Fill.folderPerCell(order.value), '.wide'),
          this.button('Clear all cells', () => Fill.clear(), '.wide.quiet')
        )
      )
    );
  },

  /* Distribution's folder picker: the loaded folders (it keeps its choice while that folder is still there). */
  refreshFillFolders() {
    const select = $('#fill-folder');
    const keep = select.value;
    const folders = Media.folderList();
    select.textContent = '';
    select.append(...folders.map((folder) => this.folderOption(folder)));
    if (keep && Media.folder(keep)) select.value = keep;
    $('#fill-box').classList.toggle('disabled', !folders.length);
  },
});
