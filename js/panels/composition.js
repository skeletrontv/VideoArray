/* panels/composition.js: the Composition and Fill the grid sections (Global): output size, grid, frame rate, and quick ways to fill every cell.
 *
 * Adds to UI: PRESETS, buildComposition, setGrid, refreshComposition, buildFill
 */
'use strict';

/* ── Fill: quick ways to assign a folder across the whole grid ── */
const Fill = {
  /* A folder of 9 clips on a 3×3 grid: each cell plays its own clip. */
  onePerCell(folderId) {
    const folder = Media.folder(folderId);
    if (!folder || !folder.clipIds.length) return;
    Project.data.cells.forEach((cell, index) => {
      cell.source = { kind: 'clip', id: folder.clipIds[index % folder.clipIds.length] };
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

  /* Cell 1 plays the first folder, cell 2 the second… (repeats if there are fewer folders than cells). */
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
  PRESETS: [
    ['1920x1080', '1920 × 1080 (HD)'],
    ['3840x2160', '3840 × 2160 (4K)'],
    ['2560x1440', '2560 × 1440'],
    ['1280x720', '1280 × 720'],
    ['custom', 'Custom'],
  ],

  buildComposition() {
    const p = () => Project.data;
    const box = $('#composition');
    this.comp = {
      preset: this.select(this.PRESETS, (value) => {
        if (value === 'custom') return;
        const [width, height] = value.split('x').map(Number);
        Object.assign(p(), { width, height });
        Project.changed('size');
      }),
      width: this.number({ min: 64, max: 7680, step: 2 }, (value) => {
        p().width = clamp(Math.round(value / 2) * 2 || 1920, 64, 7680);
        Project.changed('size');
      }),
      height: this.number({ min: 64, max: 4320, step: 2 }, (value) => {
        p().height = clamp(Math.round(value / 2) * 2 || 1080, 64, 4320);
        Project.changed('size');
      }),
      cols: this.number({ min: 1, max: 16 }, (value) => this.setGrid(value, p().rows)),
      rows: this.number({ min: 1, max: 16 }, (value) => this.setGrid(p().cols, value)),
      shape: this.select(
        [
          ['16:9', '16:9 + bars'],
          ['fill', 'Fill frame'],
        ],
        (value) => {
          p().cellShape = value;
          Project.changed('size');
        }
      ),
      gap: this.number({ min: 0, max: 200 }, (value) => {
        p().gap = clamp(Math.round(value) || 0, 0, 200);
        Project.changed('size');
      }),
      background: el('input', {
        type: 'color',
        oninput: (event) => {
          p().background = event.target.value;
          Project.changed('look');
        },
      }),
      fps: this.select(
        [24, 25, 30, 50, 60].map((fps) => [fps, `${fps} fps`]),
        (value) => {
          p().fps = Number(value);
          Project.changed('look');
        }
      ),
      fourThree: el('input', {
        type: 'checkbox',
        onchange: (event) => {
          p().fourThree = event.target.checked;
          Project.changed('look');
        },
      }),
      spanBezel: el('input', {
        type: 'checkbox',
        onchange: (event) => {
          p().spanBezel = event.target.checked;
          Project.changed('size');
        },
      }),
      info: el('div.note'),
      fitHeight: this.button('Fit height to grid', () => {
        p().height = Layout.heightForWidth(p());
        Project.changed('size');
      }),
    };
    const c = this.comp;
    const quick = el(
      'span.quick',
      {},
      ['2x2', '3x2', '3x3', '3x4', '4x4'].map((grid) => {
        const [cols, rows] = grid.split('x').map(Number);
        return this.button(`${cols}×${rows}`, () => this.setGrid(cols, rows), '.small');
      })
    );
    box.append(
      this.row('Output', c.preset),
      this.row('', c.width, el('span.times', {}, '×'), c.height),
      this.row('Grid', c.cols, el('span.times', {}, '×'), c.rows),
      this.row('', quick),
      this.row('Cells', c.shape),
      this.row('Gap', c.gap, el('span.unit', {}, 'px'), c.background),
      this.row('Frame rate', c.fps),
      this.check(
        c.fourThree,
        '16:9 → 4:3 mode (all cells)',
        'Crops the centre 4:3 of each clip and stretches it across the 16:9 cell. It looks stretched on a 16:9 screen and correct on a 4:3 monitor fed a 16:9 signal.\n\nCells can override this in the Cell group.'
      ),
      this.check(
        c.spanBezel,
        'Gaps cut through spans',
        'For a video wall with a gap set to the monitor bezels: a clip spanning several cells is laid out behind the gaps, so it lines up across the monitors.'
      ),
      c.info,
      c.fitHeight
    );
  },

  setGrid(cols, rows) {
    const project = Project.data;
    project.cols = clamp(Math.round(cols) || 1, 1, 16);
    project.rows = clamp(Math.round(rows) || 1, 1, 16);
    Project.resizeCells();
    Project.changed('size');
  },

  refreshComposition() {
    const project = Project.data;
    const c = this.comp;
    const key = `${project.width}x${project.height}`;
    c.preset.value = this.PRESETS.some(([value]) => value === key) ? key : 'custom';
    c.width.value = project.width;
    c.height.value = project.height;
    c.cols.value = project.cols;
    c.rows.value = project.rows;
    c.shape.value = project.cellShape;
    c.gap.value = project.gap;
    c.background.value = project.background;
    c.fps.value = String(project.fps);
    c.fourThree.checked = project.fourThree;
    c.spanBezel.checked = project.spanBezel;

    const layout = Layout.compute(project);
    const cell = { w: Math.round(layout.cellW), h: Math.round(layout.cellH) };
    const fitted = Layout.heightForWidth(project);
    const bars = project.cellShape === '16:9' && Math.abs(fitted - project.height) > 2;
    c.info.textContent = `Cells ${cell.w} × ${cell.h}${bars ? ` · bars (${project.width} × ${fitted} fits)` : ''}`;
    c.fitHeight.hidden = !bars;
    $('#global-meta').textContent =
      `${project.cols}×${project.rows} · ${project.width}×${project.height} · ${project.fps}`;
  },

  buildFill() {
    const order = this.select(
      [
        ['sequence', 'in order'],
        ['shuffle', 'shuffled'],
      ],
      () => {}
    );
    order.id = 'fill-order';
    const folder = el('select', { id: 'fill-folder' });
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

  /* Fill the grid's folder picker: the loaded folders (it keeps its choice while that folder is still there). */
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
