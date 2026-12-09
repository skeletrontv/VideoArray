/* ui.js: the side panels, the transport bar and keyboard shortcuts.
 *
 * Defines: UI, Fill
 *
 * Panels are built once; refresh functions copy the project's values back into them after each change, so a
 * field you're typing in is never rebuilt under you.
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

const UI = {
  init() {
    this.buildLibrary();
    this.buildComposition();
    this.buildFill();
    this.buildSwaps();
    this.buildCell();
    this.buildExport();
    this.buildProject();
    this.buildTransport();
    this.bindDropZone();
    this.bindKeys();

    Bus.on('media', () => {
      this.refreshExport();
      this.refreshLibrary();
      this.refreshSourceLists();
      this.refreshCell();
    });
    Bus.on('project', (what) => {
      this.refreshComposition();
      this.refreshSwaps();
      this.refreshCell();
      this.refreshExport();
    });
    Bus.on('selection', () => this.refreshCell());
    Bus.on('assign', ({ cells, source }) => {
      for (const index of cells) Project.data.cells[index].source = source;
      Project.changed();
    });
    Bus.on('tick', () => this.refreshTransport());
    Bus.on('clock', () => this.refreshTransport());
    Bus.on('export', (detail) => this.showExport(detail));
    Bus.on('helper', () => this.refreshExport());

    this.refreshLibrary();
    this.refreshSourceLists();
    this.refreshComposition();
    this.refreshSwaps();
    this.refreshCell();
    this.refreshExport();
  },

  /* small form helpers */
  row(label, ...controls) {
    return el('label.row', {}, el('span.row-label', {}, label), el('span.row-controls', {}, ...controls));
  },
  number(attributes, onChange) {
    return el('input', {
      type: 'number',
      ...attributes,
      onchange: (event) => onChange(Number(event.target.value)),
    });
  },
  select(options, onChange) {
    return el(
      'select',
      { onchange: (event) => onChange(event.target.value) },
      options.map(([value, label]) => el('option', { value }, label))
    );
  },
  button(label, onClick, classes = '') {
    return el(`button${classes}`, { type: 'button', onclick: onClick }, label);
  },

  /* ── Library ── */
  buildLibrary() {
    const folderInput = el('input', {
      type: 'file',
      hidden: true,
      webkitdirectory: true,
      multiple: true,
      onchange: (event) => {
        Library.add(Library.fromInput(event.target.files));
        event.target.value = '';
      },
    });
    const fileInput = el('input', {
      type: 'file',
      hidden: true,
      multiple: true,
      accept: VIDEO_EXTENSIONS.map((extension) => '.' + extension).join(','),
      onchange: (event) => {
        Library.add(Library.fromInput(event.target.files));
        event.target.value = '';
      },
    });
    $('#library-actions').append(
      folderInput,
      fileInput,
      this.button('Add folder', () => folderInput.click(), '.primary'),
      this.button('Add files', () => fileInput.click())
    );
  },

  openFolders: new Set(),

  refreshLibrary() {
    const list = $('#library-list');
    list.textContent = '';
    const folders = Media.folderList();
    const { ready, waiting, failed } = Library.counts();
    $('#library-status').textContent = folders.length
      ? `${ready} clips ready${waiting ? ` · reading ${waiting}` : ''}${failed ? ` · ${failed} can't play` : ''}`
      : 'Add a folder of videos, or drop folders anywhere on the page.';

    const dragSource = (source) => (event) => {
      event.dataTransfer.setData('application/x-videoarray', JSON.stringify(source));
      event.dataTransfer.effectAllowed = 'copy';
    };

    for (const folder of folders) {
      const open = this.openFolders.has(folder.id);
      const clips = folder.clipIds.map((id) => Media.clip(id));
      const length = clips.reduce((sum, clip) => sum + (clip.status === 'ready' ? clip.duration : 0), 0);
      const head = el(
        'div.folder',
        {
          draggable: true,
          title: `${folder.id}\nDrag onto a cell, or onto selected cells`,
          ondragstart: dragSource({ kind: 'folder', id: folder.id }),
          onclick: () => {
            open ? this.openFolders.delete(folder.id) : this.openFolders.add(folder.id);
            this.refreshLibrary();
          },
        },
        el('span.twisty', {}, open ? '▾' : '▸'),
        el('span.name', {}, folder.name),
        el('span.meta', {}, `${clips.length} · ${fmtTime(length, 0)}`)
      );
      list.append(head);
      if (!open) continue;
      for (const clip of clips) {
        const problem = clip.status !== 'ready' && clip.status !== 'probing';
        list.append(
          el(
            `div.clip${problem ? '.bad' : ''}`,
            {
              draggable: !problem,
              title: problem ? clip.problem : `${clip.name}\n${clip.width}×${clip.height} ${clip.codec}`,
              ondragstart: dragSource({ kind: 'clip', id: clip.id }),
            },
            el('span.name', {}, clip.name),
            el(
              'span.meta',
              {},
              clip.status === 'probing' ? '…' : problem ? "can't play" : fmtTime(clip.duration, 1)
            )
          )
        );
      }
    }
  },

  /* folder and clip choices used by the cell panel and the fill panel */
  refreshSourceLists() {
    const folders = Media.folderList();
    const fillSelect = $('#fill-folder');
    const keep = fillSelect.value;
    fillSelect.textContent = '';
    for (const folder of folders)
      fillSelect.append(el('option', { value: folder.id }, `${folder.id} (${folder.clipIds.length})`));
    if (keep && Media.folder(keep)) fillSelect.value = keep;
    $('#fill-box').classList.toggle('disabled', !folders.length);

    const sourceSelect = $('#cell-source');
    sourceSelect.textContent = '';
    sourceSelect.append(el('option', { value: '' }, '— empty —'));
    const folderGroup = el('optgroup', { label: 'Folders (play every clip)' });
    for (const folder of folders)
      folderGroup.append(el('option', { value: `folder:${folder.id}` }, folder.id));
    sourceSelect.append(folderGroup);
    for (const folder of folders) {
      const group = el('optgroup', { label: folder.id });
      for (const id of folder.clipIds)
        group.append(el('option', { value: `clip:${id}` }, Media.clip(id).name));
      sourceSelect.append(group);
    }
  },

  /* ── Composition ── */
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
          ['16:9', '16:9 cells (bars if needed)'],
          ['fill', 'Fill the frame'],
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
      el(
        'label.row.check',
        { title: 'Crop the centre 4:3 of each clip and stretch it across the 16:9 cell' },
        c.fourThree,
        el('span', {}, '16:9 → 4:3 mode (all cells)')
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

    const layout = Layout.compute(project);
    const cell = layout.rects[0];
    const fitted = Layout.heightForWidth(project);
    const bars = project.cellShape === '16:9' && Math.abs(fitted - project.height) > 2;
    c.info.textContent = `Cells ${cell.w} × ${cell.h}${bars ? ` · bars around the grid (a ${project.width} × ${fitted} output fits it exactly)` : ''}`;
    c.fitHeight.hidden = !bars;
  },

  /* ── Fill ── */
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
        this.row('Folders play', order),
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

  /* ── Swaps & blends ── */
  buildSwaps() {
    const settings = () => Project.data.swaps;
    const set = (change) => {
      change(settings());
      Project.changed('swaps');
    };
    const s = (this.swap = {
      on: el('input', { type: 'checkbox', onchange: (event) => set((x) => (x.on = event.target.checked)) }),
      when: this.select(
        [
          ['both', 'Clip end or random time'],
          ['end', 'When a clip ends'],
          ['random', 'At random times'],
        ],
        (value) => set((x) => (x.when = value))
      ),
      every: this.number({ min: 0.25, max: 600, step: 0.25 }, (value) =>
        set((x) => (x.every = clamp(value || 4, 0.25, 600)))
      ),
      jitter: el('input', {
        type: 'range',
        min: 0,
        max: 100,
        title: 'How much the time between swaps varies',
        oninput: (event) => set((x) => (x.jitter = Number(event.target.value) / 100)),
      }),
      pool: this.select(
        [
          ['cell', "The cell's own folder"],
          ['library', 'Any clip in the library'],
        ],
        (value) => set((x) => (x.pool = value))
      ),
      inPoint: this.select(
        [
          ['random', 'At a random point'],
          ['start', 'From the start'],
        ],
        (value) => set((x) => (x.inPoint = value))
      ),
      speedMin: this.number({ min: 0.1, max: 8, step: 0.05 }, (value) =>
        set((x) => (x.speedMin = clamp(value || 1, 0.1, 8)))
      ),
      speedMax: this.number({ min: 0.1, max: 8, step: 0.05 }, (value) =>
        set((x) => (x.speedMax = clamp(value || 1, 0.1, 8)))
      ),
      transition: this.number({ min: 0, max: 30, step: 0.1 }, (value) =>
        set((x) => (x.transition = clamp(value || 0, 0, 30)))
      ),
      freeze: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.freeze = event.target.checked)),
      }),
      together: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.together = event.target.checked)),
      }),
      blends: {},
      note: el('div.note'),
    });
    const blendBox = el('div.blend-grid');
    for (const [mode, [label]] of Object.entries(BLEND_MODES)) {
      const box = el('input', {
        type: 'checkbox',
        onchange: () =>
          set((x) => {
            const chosen = Object.keys(BLEND_MODES).filter((name) => s.blends[name].checked);
            x.blends = chosen.length ? chosen : ['crossfade'];
          }),
      });
      s.blends[mode] = box;
      blendBox.append(el('label.check', {}, box, el('span', {}, label)));
    }
    s.everyRow = this.row('Every', s.every, el('span.unit', {}, 's ±'), s.jitter);
    s.togetherRow = el(
      'label.row.check',
      {},
      s.together,
      el('span', {}, 'All cells swap at the same moments')
    );
    s.body = el(
      'div',
      {},
      this.row('Swap', s.when),
      s.everyRow,
      this.row('New clip from', s.pool),
      this.row('Starting', s.inPoint),
      this.row('Speed', s.speedMin, el('span.times', {}, 'to'), s.speedMax, el('span.unit', {}, '×')),
      this.row('Blend over', s.transition, el('span.unit', {}, 's')),
      el('div.row-label.blend-head', {}, 'Blends (one picked at random for each swap)'),
      blendBox,
      el('label.row.check', {}, s.freeze, el('span', {}, 'Freeze the outgoing clip while it blends')),
      s.togetherRow,
      el(
        'div.buttons',
        {},
        this.button('Reroll', () => set((x) => (x.seed = Math.floor(Math.random() * 1e9))), '.small')
      ),
      s.note
    );
    $('#swaps').append(el('label.row.check', {}, s.on, el('span', {}, 'Random swaps in every cell')), s.body);
  },

  refreshSwaps() {
    const x = Project.data.swaps;
    const s = this.swap;
    s.on.checked = x.on;
    s.when.value = x.when;
    s.every.value = x.every;
    s.jitter.value = Math.round(x.jitter * 100);
    s.pool.value = x.pool;
    s.inPoint.value = x.inPoint;
    s.speedMin.value = x.speedMin;
    s.speedMax.value = x.speedMax;
    s.transition.value = x.transition;
    s.freeze.checked = x.freeze;
    s.together.checked = x.together;
    for (const [mode, box] of Object.entries(s.blends)) box.checked = x.blends.includes(mode);
    s.everyRow.hidden = x.when === 'end';
    s.togetherRow.hidden = x.when !== 'random';
    const forced = Project.data.cells.filter((cell) => cell.swaps === 'on').length;
    s.body.classList.toggle('dimmed', !x.on && !forced);
    s.note.textContent = x.on
      ? 'Reroll for a different random sequence. Cells can opt out in the Cell panel.'
      : forced
        ? `Off for the grid, on for ${forced} cell${forced === 1 ? '' : 's'} (set in the Cell panel).`
        : 'Off. Turn on for the whole grid here, or for single cells in the Cell panel.';
  },

  /* ── Cell (the selected cells) ── */
  buildCell() {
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
      title: el('h3'),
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
      info: el('div.note'),
    };
    const c = this.cell;
    c.orderRow = this.row('Play', c.order, c.reshuffle);
    $('#cell').append(
      el(
        'div.section-head',
        {},
        c.title,
        this.button('Select all', () => Preview.selectAll(), '.small')
      ),
      this.row('Source', c.source),
      c.orderRow,
      this.row('Start at', c.offset, el('span.unit', {}, 's')),
      this.row('Fit', c.fit),
      this.row('4:3 mode', c.fourThree),
      this.row('Swaps', c.swaps),
      c.info
    );
  },

  refreshCell() {
    const indices = [...Preview.selected];
    const cells = indices.map((index) => Project.data.cells[index]).filter(Boolean);
    if (!cells.length) return;
    const first = cells[0];
    const same = (read) => cells.every((cell) => read(cell) === read(first));
    const c = this.cell;
    c.title.textContent = cells.length > 1 ? `${cells.length} cells selected` : `Cell ${indices[0] + 1}`;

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
    c.orderRow.hidden = !cells.some((cell) => cell.source && cell.source.kind === 'folder');

    if (cells.length === 1) {
      const playlist = Media.playlistFor(first.source);
      const cycle = Schedule.cycleLength(first);
      c.info.textContent = !first.source
        ? 'Empty. Pick a source, or drag a folder or clip from the library onto the cell.'
        : !Media.sourceExists(first.source)
          ? 'Not loaded: add the folder it came from again and it will reconnect.'
          : `${playlist.length} clip${playlist.length === 1 ? '' : 's'} · ${fmtTime(cycle)} before it repeats`;
    } else {
      c.info.textContent = 'Changes apply to every selected cell. Shift-click cells to add or remove them.';
    }
  },

  /* ── Export ── */
  buildExport() {
    const p = () => Project.data;
    this.exp = {
      duration: this.number({ min: 1, max: 36000, step: 1 }, (value) => {
        p().exportDuration = clamp(value || 30, 0.5, 36000);
        Project.changed('export');
      }),
      codec: this.select(
        [
          ['avc', 'H.264 (plays everywhere)'],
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
      loopNote: el('div.note'),
      format: this.select(
        [
          ['mp4', 'MP4 (made in the browser)'],
          ['png', 'PNG frames (lossless)'],
          ['ffmpeg', 'Straight to ffmpeg'],
        ],
        (value) => {
          p().format = value;
          Project.changed('export');
        }
      ),
      helperStatus: el('div.note.helper-status'),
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
      bar: el('div.progress', {}, el('div.progress-fill')),
      message: el('div.note'),
    };
    const e = this.exp;
    e.cancel.hidden = true;
    e.bar.hidden = true;
    $('#export').append(
      this.row('Duration', e.duration, el('span.unit', {}, 's')),
      el(
        'label.row.check',
        { title: 'The end of the render flows into its start, so it can play on repeat with no jump' },
        e.loop,
        el('span', {}, 'Seamless loop')
      ),
      (e.loopRow = this.row('Loop blend', e.loopBlend, el('span.unit', {}, 's'))),
      e.loopNote,
      this.row('Format', e.format),
      (e.codecRow = this.row('Codec', e.codec)),
      (e.qualityRow = this.row('Quality', e.quality)),
      (e.pngBox = el(
        'div',
        {},
        (e.targetRow = this.row('Then make', e.target)),
        (e.helperBox = el('div', {}, e.helperStatus, e.helperCheck)),
        (e.commandBox = el(
          'div.note',
          {},
          'Each render writes its frames into a new folder inside the one you pick, with convert.bat (Windows) and convert.sh (Mac, Linux) that run:',
          e.command,
          e.copy
        ))
      )),
      e.render,
      e.cancel,
      e.bar,
      e.message
    );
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
        ? 'Looking for the ffmpeg helper…'
        : !status
          ? "The ffmpeg helper isn't running. Double-click start-ffmpeg-helper.bat in the VideoArray folder (Mac: start-ffmpeg-helper.command) and keep its window open. This panel notices when it starts."
          : !status.ffmpeg
            ? "The helper is running but can't find ffmpeg. Install it (Windows: winget install ffmpeg, or put ffmpeg.exe in the VideoArray folder; Mac: brew install ffmpeg), then close the helper window and start it again."
            : `Helper ready (${status.ffmpeg.replace(/ Copyright.*/, '')}). Renders are saved in ${status.output}`;
    }
    if (helper !== this.watchingHelper) {
      this.watchingHelper = helper;
      FfmpegHelper.watch(helper);
    }
    e.render.textContent = png ? 'Render PNG frames…' : helper ? 'Render with ffmpeg' : 'Render MP4…';
    e.loop.checked = project.loop.on;
    e.loopBlend.value = project.loop.blend;
    e.loopRow.hidden = !project.loop.on;
    e.loopNote.hidden = !project.loop.on;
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
    e.loopNote.textContent = parts.length
      ? `The first frames blend from what follows the end into the start. Cells: ${parts.join('; ')}.`
      : 'The first frames blend from what follows the end into the start.';
  },

  showExport({ state, progress, message }) {
    const e = this.exp;
    const running = state === 'running';
    e.render.hidden = running;
    e.cancel.hidden = !running;
    e.bar.hidden = !running;
    if (running) e.bar.firstChild.style.width = `${(progress * 100).toFixed(1)}%`;
    e.message.textContent =
      state === 'cancelled' ? 'Cancelled.' : state === 'error' ? `Failed: ${message}` : message;
    e.message.classList.toggle('error', state === 'error');
    document.body.classList.toggle('exporting', running);
  },

  /* ── Project file ── */
  buildProject() {
    const fileInput = el('input', {
      type: 'file',
      hidden: true,
      accept: '.json,application/json',
      onchange: async (event) => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        try {
          Project.replace(JSON.parse(await file.text()));
        } catch (error) {
          alert(`That file isn't a VideoArray project.\n${error.message}`);
        }
      },
    });
    $('#project-actions').append(
      fileInput,
      this.button('Save project', () => {
        const blob = new Blob([JSON.stringify(Project.data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = el('a', { href: url, download: 'videoarray-project.json' });
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }),
      this.button('Open project', () => fileInput.click()),
      this.button('New', () => {
        if (
          confirm(
            'Start a new composition? The current grid settings will be cleared (your clips stay loaded).'
          )
        ) {
          Project.replace(Project.defaults());
        }
      })
    );
  },

  /* ── Transport ── */
  buildTransport() {
    this.play = $('#play');
    this.play.onclick = () => Clock.toggle();
    $('#to-start').onclick = () => Clock.seek(0);
    this.scrub = $('#scrub');
    this.scrub.oninput = () => Clock.seek((Number(this.scrub.value) / 1000) * Project.data.exportDuration);
    this.timeLabel = $('#time');
  },

  refreshTransport() {
    const length = Project.data.exportDuration;
    this.play.textContent = Clock.playing ? 'Pause' : 'Play';
    this.play.classList.toggle('on', Clock.playing);
    document.body.classList.toggle('playing', Clock.playing);
    if (document.activeElement !== this.scrub)
      this.scrub.value = String(Math.round((Clock.time / length) * 1000));
    this.timeLabel.textContent = `${fmtTime(Clock.time)} / ${fmtTime(length)}`;
  },

  /* ── dropping folders and files from the computer anywhere on the page ── */
  bindDropZone() {
    let depth = 0;
    const external = (event) => event.dataTransfer && event.dataTransfer.types.includes('Files');
    window.addEventListener('dragenter', (event) => {
      if (!external(event)) return;
      depth++;
      document.body.classList.add('dropping');
    });
    window.addEventListener('dragleave', () => {
      if (--depth <= 0) {
        depth = 0;
        document.body.classList.remove('dropping');
      }
    });
    window.addEventListener('dragover', (event) => {
      if (external(event)) event.preventDefault();
    });
    window.addEventListener('drop', async (event) => {
      depth = 0;
      document.body.classList.remove('dropping');
      if (!external(event)) return;
      event.preventDefault();
      Library.add(await Library.fromDataTransfer(event.dataTransfer));
    });
  },

  bindKeys() {
    window.addEventListener('keydown', (event) => {
      if (event.target.closest('input, select, textarea')) return;
      if (event.code === 'Space') {
        event.preventDefault();
        Clock.toggle();
      } else if (event.code === 'Home') {
        Clock.seek(0);
      } else if (event.key === 'a' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        Preview.selectAll();
      }
    });
  },
};
