/* panels/composition.js: the Composition and Fill sections (Global group): output size (the width × height fields
 * only for Custom), grid, the bars' colour (only when the grid leaves bars), frame rate and 4:3 mode for the whole
 * composition, and quick ways to fill every cell. The gap and "gaps cut through spans" have no controls for now
 * (project.gap, project.spanBezel still work when set).
 *
 * Defines: Fill
 * Adds to UI: buildComposition, setGrid, setOwnGrid, refreshComposition, buildFill, refreshFillFolders, refreshFillClips
 *
 * The grid's geometry (cell sizes, bars, spans) is Layout's (composite.js); this only edits the settings.
 */
'use strict';

/* ── Fill: the whole grid from one folder ── */
const Fill = {
  EACH: '*each', // the folder picker's "each folder": cell 1 from the first folder, cell 2 the second…

  /* The folders Fill offers, each once, as the Library lists them: your folders (a tree, `depth` deep), then the
     folders from disk that none of yours stands for. `value` is the picker's: the path on disk, or
     "bin:id" for a folder made in the app (a path outlives the bin: delete yours and the disk folder has it);
     `own` the ids in the folder itself, `ids` those with the folders inside it (what a cell playing it plays). */
  folders() {
    const loaded = (ids) => ids.filter((id) => Media.clip(id) || Media.standIn(id));
    const covered = new Set(Project.data.bins.map((bin) => bin.path).filter(Boolean));
    return [
      ...UI.binList().map(([bin, depth]) => ({
        value: bin.path || `bin:${bin.id}`,
        source: { kind: 'bin', id: bin.id },
        label: `▦ ${bin.name}`,
        depth,
        own: loaded(bin.clipIds),
        ids: loaded(Media.binClipIds(bin.id)),
        away: Media.binClipIds(bin.id).length > 0, // files it names (none of `ids`: not loaded)
      })),
      ...Media.folderList()
        .filter((folder) => !covered.has(folder.id))
        .map((folder) => ({
          value: folder.id,
          source: { kind: 'folder', id: folder.id },
          label: folder.id,
          depth: 0,
          own: folder.clipIds,
          ids: Media.folderClipIds(folder.id),
        })),
    ];
  },

  /* one of them by its value (null if it isn't there) */
  folder(value) {
    return this.folders().find((one) => one.value === value) || null;
  },

  /* what a cell plays for one id of a folder: a clip, a live source or a camera */
  sourceOf(id) {
    const live = Media.standIn(id);
    return { kind: live ? (live.camera ? 'camera' : 'gen') : 'clip', id };
  },

  /* Every cell from `folder` (a value of Fill.folders, or Fill.EACH: the folders that hold clips themselves, one
     per cell, repeating). `each`: 'folder' (the cell plays the folder, pass after pass) or 'clip' (one of its clips, on
     repeat; `clip`, a clip id, puts that one clip in every cell). `start`: 'staggered' (each cell further through what it plays, cell 1 from the start) or 'synced'
     (all from their start; one live source is one picture in all of them: cell.synced, GenCopies). `order`: 'sequence' | 'shuffle' (a shuffled folder plays in its cell's seeded order;
     shuffled clips are dealt out in a new random order, kept in the cells). */
  apply({ folder, each = 'folder', clip = '', start = 'staggered', order = 'sequence' }) {
    const folders =
      folder === this.EACH
        ? this.folders().filter((one) => one.own.length)
        : [this.folder(folder)].filter((one) => one && one.ids.length);
    if (!folders.length) return false;
    const cells = Project.data.cells;
    if (each === 'clip' && clip && (Media.clip(clip) || Media.standIn(clip))) {
      for (const cell of cells) cell.source = this.sourceOf(clip);
    } else if (each === 'clip') {
      let lists = folders.map((one) => (folder === this.EACH ? one.own : one.ids));
      if (order === 'shuffle') lists = lists.map((ids) => shuffled(ids, newSeed()));
      cells.forEach((cell, index) => {
        const ids = lists[index % lists.length];
        cell.source = this.sourceOf(ids[Math.floor(index / lists.length) % ids.length]);
      });
    } else {
      cells.forEach((cell, index) => {
        cell.source = { ...folders[index % folders.length].source };
        cell.order = order;
      });
    }
    for (const cell of cells) Object.assign(cell, { offset: 0, synced: start === 'synced' });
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
  "Output size, grid and frame rate for the whole composition: every scene plays on this grid, also in the Sequencer. (Grid for this scene only gives the open scene one of its own.)\n\nCells are 16:9 (4:3 when the output is 4:3), or with Cells: Fill the output split evenly (1080 × 1920 for Reels, Shorts and TikTok picks Fill: a 1 × 1 grid is one picture filling the frame, 1 × 3 three stacked, 3 × 3 nine 9:16 cells, each clip cropped to fill its cell). With 16:9 cells, if the grid's shape doesn't match the output, the grid is centred and bars fill the rest: Bars sets their colour, and Fit height to grid sizes the output to fit.";
UI.SECTION_INFO.fill =
  'Fills every cell as soon as you pick (pick again to fill again).\n\nFolder: every cell plays the whole folder, with the folders inside it (▦ marks your own folders). Clip: each cell plays one of its clips (a folder of 9 on a 3×3 grid: a different clip in each cell), or pick one clip under it to play that clip in every cell.\n\nStaggered: each cell starts further through. Synced: all start together, and a live source shows the same picture in every cell, whatever its Cells says.\n\nFolder "each folder": cell 1 plays the first folder, cell 2 the second, and so on.';

Object.assign(UI, {
  OUTPUT_PRESETS: [
    ['1920x1080', '1920 × 1080 (HD)'],
    ['3840x2160', '3840 × 2160 (4K)'],
    ['2560x1440', '2560 × 1440'],
    ['1280x720', '1280 × 720'],
    ['1080x1920', '1080 × 1920 (Reels)'],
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
        if (value === 'custom') return (controls.sizeRow.hidden = false); // type a size
        const [width, height] = value.split('x').map(Number);
        // a vertical output fills with its cells (9:16 ones on a square grid); a landscape one goes back to 16:9
        set('size', (p) => Object.assign(p, { width, height, cellsFill: height > width }));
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
      background: el('input', {
        type: 'color',
        title: 'The colour of the bars',
        oninput: (event) => set('look', (p) => (p.background = event.target.value)),
      }),
      fps: this.toggles(
        [24, 25, 30, 50, 60].map((fps) => [String(fps), String(fps)]),
        (value) => set('look', (p) => (p.fps = Number(value)))
      ),
      cells: this.toggles(
        [
          ['16:9', '16:9'],
          ['fill', 'Fill'],
        ],
        (value) => set('size', (p) => (p.cellsFill = value === 'fill'))
      ),
      fourThree: el('input', {
        type: 'checkbox',
        onchange: (event) =>
          set('look', (p) => {
            p.fourThree = event.target.checked;
            if (p.ownGrid) return;
            p.program.fourThree = p.fourThree; // (everybody's)
            p.groupsFit = false;
          }),
      }),
      ownGrid: el('input', {
        type: 'checkbox',
        onchange: (event) => this.setOwnGrid(event.target.checked),
      }),
      info: el('div.note'), // the cell size, and the height that would fit the grid without bars
      fitHeight: this.button('Fit height to grid', () =>
        set('size', (p) => (p.height = Layout.heightForWidth(p)))
      ),
    });
    controls.sizeRow = this.row('', controls.width, el('span.times', {}, '×'), controls.height);
    $('#composition').append(
      this.row('Output', controls.preset),
      controls.sizeRow,
      el('div.grid-row', {}, this.row('Grid', controls.cols, el('span.times', {}, '×'), controls.rows)),
      this.toggleRow('Cells', controls.cells),
      (controls.barsRow = this.row('Bars', controls.background)),
      (controls.ownRow = this.check(
        controls.ownGrid,
        'Grid for this scene only',
        'The grid, Cells and 4:3 mode are the same in every scene, also in the Sequencer. With this on, the open scene has its own and leaves the others alone. Off again, it goes back to the one they share.'
      )),
      this.toggleRow('Frame rate', controls.fps),
      this.check(
        controls.fourThree,
        '4:3 mode',
        'Crops the centre 4:3 of each clip and stretches it across the 16:9 cell; a live source is drawn for 4:3 and stretched the same way, with nothing cut off. It looks stretched on a 16:9 screen and correct on a 4:3 monitor fed a 16:9 signal.\n\nA picture over several monitors (a video matrix) is made for 4:3 monitors with it on, and for 16:9 ones with it off.\n\nCells can override this in the Cell group. The 4:3 mode button on the play bar sets it for everything at once.'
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

  /* The open scene gets a grid of its own (the one there is, to begin with), or goes back to the one all scenes share. */
  setOwnGrid(own) {
    const project = Project.data;
    if (!own) Scenes.regrid(project, project, project.composition);
    project.ownGrid = own;
    Project.changed('size', { apart: true });
  },

  refreshComposition() {
    const project = Project.data;
    const controls = this.compositionUi;
    controls.ownRow.hidden = !project.openScene;
    controls.ownGrid.checked = project.ownGrid;
    const size = `${project.width}x${project.height}`;
    controls.preset.value = this.OUTPUT_PRESETS.some(([value]) => value === size) ? size : 'custom';
    controls.width.value = project.width;
    controls.height.value = project.height;
    controls.cols.value = project.cols;
    controls.rows.value = project.rows;
    controls.sizeRow.hidden = controls.preset.value !== 'custom';
    controls.background.value = project.background;
    controls.fps.show(String(project.fps));
    controls.fourThree.checked = project.fourThree;
    controls.cells.show(project.cellsFill ? 'fill' : '16:9');

    const layout = Layout.compute(project);
    const fitted = Layout.heightForWidth(project); // the output height that fits the grid exactly
    const bars = Math.abs(fitted - project.height) > 2;
    controls.info.textContent =
      `Cells ${Math.round(layout.cellW)} × ${Math.round(layout.cellH)}` +
      (bars ? ` · bars (${project.width} × ${fitted} fits)` : '');
    controls.fitHeight.hidden = !bars;
    controls.barsRow.hidden = !bars;
    // the Global group's head shows the essentials even while it's folded
    $('#global-meta').textContent =
      `${project.cols}×${project.rows} · ${project.width}×${project.height} · ${project.fps}`;
  },

  /* ── Fill ── */

  buildFill() {
    const state = (Chrome.state.fill ||= { each: 'folder', start: 'staggered', order: 'sequence' });
    const folder = this.pickAgain(el('select', { id: 'fill-folder' })); // filled by refreshFillFolders
    // every pick fills the grid at once
    const apply = () => {
      state.folder = folder.value;
      Chrome.save();
      if (folder.value) Fill.apply({ ...state, folder: folder.value });
    };
    // Each cell: Clip → which clip: '' gives each cell a different one, a clip id puts it in every cell
    const clip = this.pickAgain(
      el('select', {
        id: 'fill-clip',
        onchange: () => {
          state.clip = clip.value;
          apply();
        },
      })
    );
    folder.onchange = () => {
      state.clip = ''; // a clip of the last folder isn't in this one
      this.refreshFillClips();
      apply();
    };
    const pick = (key) => (value) => {
      state[key] = value;
      this.refreshFillClips();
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
        (this.fillClipRow = this.row('Clip', clip)),
        this.toggleRow('Start', start),
        this.toggleRow('Order', order),
        this.button('Clear', () => Fill.clear(), '.wide.quiet.reset')
      )
    );
    this.refreshFillClips();
  },

  /* Fill's clip picker: the chosen folder's clips, after "each a different clip". Faded and off unless Each
     cell is Clip; "each folder" has no one clip to pick. */
  refreshFillClips() {
    const state = Chrome.state.fill || {};
    const select = $('#fill-clip');
    if (!select) return;
    const folderId = $('#fill-folder').value;
    const chosen = folderId && folderId !== Fill.EACH ? Fill.folder(folderId) : null;
    const ids = chosen ? chosen.ids : [];
    const version = `${folderId}|${ids.join(',')}`;
    if (select.dataset.options !== version) {
      select.dataset.options = version;
      select.textContent = '';
      select.append(
        el('option', { value: '' }, 'Each a different clip'),
        ...ids.map((id) => el('option', { value: id }, Media.label(this.browserEntry(id))))
      );
    }
    select.value = state.clip && ids.includes(state.clip) ? state.clip : '';
    const off = state.each !== 'clip';
    select.disabled = off;
    this.fillClipRow.classList.toggle('dimmed', off);
  },

  /* Fill's folder picker: Fill.folders, nested ones indented, empty ones off (it keeps its choice while that
     folder is still there). */
  refreshFillFolders() {
    const select = $('#fill-folder');
    const keep = select.value;
    const folders = Fill.folders();
    select.textContent = '';
    select.append(...this.folderOptions(folders, (one) => one.value));
    if (folders.filter((one) => one.own.length).length > 1)
      select.append(el('option', { value: Fill.EACH }, 'each folder'));
    // the folder shown until now, else the one filled from last
    const usable = (value) => [...select.options].some((one) => one.value === value && !one.disabled);
    const wanted = [keep, Chrome.state.fill && Chrome.state.fill.folder].find((one) => one && usable(one));
    if (wanted) select.value = wanted;
    $('#fill-box').classList.toggle('disabled', !folders.some((one) => one.ids.length));
    this.refreshFillClips();
  },
});
