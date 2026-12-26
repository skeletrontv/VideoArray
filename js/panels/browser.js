/* panels/browser.js: the Library view's file browser, along the bottom of the window (where the Sequencer has its
 * lanes), with the composition playing on above it. Side by side: Details, the picked file playing with its details;
 * every file in the project; the files in the open folder; the folders, on the far right, so files are dragged from left to
 * right into one.
 *
 * Adds to UI: browserHead, browserEntry, buildBrowser, binList, refreshBrowser, countUseIn, fillRows, showRows, scrollToRow,
 *             browserClips, usedClips, proxyState, browserRow, browserPick, binsRow, appRow, openedFolder, binDrop, newBin, deleteBin, dropBins, pickedBins,
 *             editBins, addToBin, takeOutOfBin, moveInBin, refreshPlayer, tagClips, wallTag, removeBrowserClips,
 *             useBinInCells, playPicked, crossButton, columnGrip, sizeTable, browserStep, browserDelete, toggleRename,
 *             refreshRename, applyNames, liveDetails, playLive
 *
 * Your folders are Project.data.bins: { id, name, colour, parent, clipIds }. They only list files (a file stays
 * where it is on disk, and can be in several folders), nest (parent), and are a source like a folder from disk:
 * kind 'bin' in cells, matrix groups and random takeovers (Media.playlistFor plays them in their order, then the
 * folders inside them: Media.binClipIds). A folder the user adds from disk (or Drive) becomes bins too, marked with
 * its `path` (Library.fileIntoBins). File tags
 * are Project.data.tags (clip id → a BIN_COLOURS name); wall clips are Project.data.wallClips and bins with
 * `wall: true` (Media.wallIds, Matrix.wallMode). Removing a file here (Remove) takes it out of every folder
 * too; removing it from the side panel's list doesn't, so its name stays and shows "not loaded" (as cells do).
 *
 * Under your folders are the app's own (Generated, Loops, Live sources…: UI.isAppFolder). They open and play like
 * yours (browser.bin is then 'folder:<id>', which is no bin's id, so nothing edits them), but what's in them is the
 * app's doing: nothing is dropped in, moved or taken out, and ✕ on a file is All files' ✕.
 *
 * A long list has only the rows in view in the page, and some either side (fillRows): building every row of a big
 * library took a quarter of a second at each edit.
 *
 * Drag files from either list onto a folder to add them, onto a row of the open folder to move them there (the
 * order it plays in), a folder onto another to put it inside. Shift + click picks a run, Ctrl + click one more; your folders
 * too (UI.binPicks): colour, Wall, Use, ✕ and a drag then go for all of them.
 */
'use strict';

UI.WALL_TAG_INFO =
  'Wall: a wall clip (or, on a folder, every file in it and the folders inside it). Once anything is tagged, a video matrix group is one picture only while its first cell plays a wall clip, as a clip or as a transition clip; the rest of the time every cell in the group plays its own source. No other cell ever picks a wall clip itself, so wall clips only play across the wall.';

UI.BROWSER_INFO =
  "Your folders are groups you make here: New folder, New sub folder (a folder in the picked one), the red ✕ on a folder deletes it (its files stay in the library; folders inside it move up). Type a name below the list, and pick a colour.\n\nDrag files from All files (or the folder's list) onto a folder to put them in it; a file can be in several folders. Drag a folder onto another to put it inside. Ctrl + click picks one more folder, Shift + click a run: ✕, the colours, Wall, Use in selected cells and dragging then do all of them. In the folder's list, drag files up and down to set the order they play in.\n\nDrag a file or a folder onto a cell of the composition above to play it there (a selected cell: in every selected one). Delete takes out the picked files, or empties the selected cells if the composition was clicked last.\n\nThe app's own folders (Loops, Live sources, Generated…) are listed under yours, marked app. They fill themselves: open one, play it or drag files from it into your folders, but nothing can be dropped into one, and ✕ on a file there removes it from the project.\n\nA folder works anywhere a folder from disk does: a cell's source (the cell's Source menu, or Use in selected cells), a matrix group, a random takeover. It plays its own files, then the folders inside it.\n\nA folder you add from your computer (or Drive) shows up here too, its sub folders inside it. Adding it again puts new files into the same folders.\n\nClick a column's name to sort by it, again to reverse. Drag the line at the right of a column name to make that column wider or narrower (the columns after it move along); double click it to put them all back.\n\nLive sources are files here too (Live lists only them): drag them onto folders like clips. Details plays the picked one and has its name; Edit opens it in the Live view.\n\nSmart rename (pick files first) gives them shorter names in the app; the files keep theirs. Shift + click picks a run of files, Ctrl + click adds or drops one.";

Object.assign(UI, {
  browser: { bin: '', sel: [], anchor: '', keys: false, sort: 'name', dir: 1, find: '', filter: 'all' },

  buildBrowser() {
    const ui = (this.browserUi = {});
    // first: Details, the picked file
    ui.player = el('video', { muted: true, loop: true, playsInline: true, controls: true });
    ui.player.muted = true;
    ui.picture = el('img', { alt: '', hidden: true }); // a picked image (a GIF plays)
    // a picked live source, running (playLive); a click holds it
    ui.live = el('canvas', {
      hidden: true,
      title: 'Click to hold it still, or run it',
      onclick: () => {
        this.livePlayer.held = !this.livePlayer.held;
        this.playLive();
      },
    });
    document.addEventListener('visibilitychange', () => this.playLive());
    ui.details = el('div.br-details');
    const player = el(
      'div.br-pane',
      {},
      el('div.br-head', {}, el('span.lab', {}, 'Details')),
      el('div.br-player', {}, el('div.br-screen', {}, ui.player, ui.picture, ui.live), ui.details)
    );
    // second: every file
    ui.find = el('input', {
      type: 'search',
      placeholder: 'find…',
      spellcheck: false,
      oninput: (event) => {
        this.browser.find = event.target.value;
        this.refreshBrowser();
      },
    });
    ui.filters = el('span.br-filters');
    ui.count = el('span.unit');
    ui.rows = el('tbody');
    ui.add = this.button(
      'Add to folder →',
      () => this.addToBin(this.browser.bin, this.browser.sel),
      '.small.primary'
    );
    ui.selInfo = el('span.unit');
    ui.head = this.browserHead(true);
    // Smart rename: shorter names for the picked files, as the app shows them (the files keep theirs)
    ui.rename = this.button('Smart rename', () => this.toggleRename(), '.small');
    ui.rename.title = 'Shorter names for the picked files, as the app shows them';
    ui.renameBox = el('div.br-rename', { hidden: true });
    const all = el(
      'div.br-pane',
      {},
      el(
        'div.br-head',
        {},
        el('span.lab', {}, 'All files'),
        ui.count,
        el('span.gap'),
        ui.rename,
        ui.find,
        ui.filters
      ),
      ui.renameBox,
      el('div.br-scroll', {}, el('table.br-table.br-all', {}, ui.head, ui.rows)),
      el('div.br-foot', {}, ui.selInfo, el('span.gap'), ui.add)
    );
    // third: the open folder's files
    ui.binTitle = el('b');
    ui.binMeta = el('span.unit');
    ui.takeOut = this.button('Take out', () => this.takeOutOfBin(), '.small');
    ui.useIn = this.button('Use in selected cells', () => this.useBinInCells(), '.small');
    ui.binWall = this.button(
      '▦ Wall',
      () =>
        this.editBins((all, open) => {
          const wall = !open.wall;
          for (const bin of this.pickedBins()) bin.wall = wall;
        }),
      '.small'
    );
    ui.binWall.title = UI.WALL_TAG_INFO;
    ui.binRows = el('tbody');
    ui.binEmpty = el('div.br-empty', {}, 'Empty. Drag files here from All files.');
    ui.binList = el(
      'div.br-scroll',
      {},
      el('table.br-table.br-in-bin', {}, this.browserHead(false), ui.binRows),
      ui.binEmpty
    );
    ui.binList.addEventListener('dragover', (event) => this.binDrop(event, this.browser.bin, false));
    ui.binList.addEventListener('drop', (event) => this.binDrop(event, this.browser.bin, true));
    const contents = el(
      'div.br-pane',
      {},
      el(
        'div.br-head',
        {},
        el('span.br-dot.big'),
        ui.binTitle,
        ui.binMeta,
        el('span.gap'),
        ui.binWall,
        ui.takeOut,
        ui.useIn
      ),
      ui.binList
    );
    // last: the folders
    ui.tree = el('div.br-tree');
    this.binPicks = new Picks(ui.tree, {
      changed: () => this.refreshBrowser(),
      remove: (ids) => this.deleteBin(ids),
    });
    ui.name = el('input', {
      type: 'text',
      placeholder: 'folder name',
      spellcheck: false,
      onchange: (event) =>
        this.editBins((bins, bin) => bin && (bin.name = event.target.value.trim() || bin.name)),
    });
    ui.swatches = el('span.br-swatches');
    ui.inside = this.button('+ New sub folder', () => this.newBin(this.browser.bin), '.small');
    const folders = el(
      'div.br-pane',
      {},
      el(
        'div.br-head',
        {},
        el('span.lab', {}, 'Your folders'),
        el('span.gap'),
        this.button('+ New folder', () => this.newBin(''), '.small'),
        ui.inside,
        this.info(this.BROWSER_INFO)
      ),
      ui.tree,
      el('div.br-foot', {}, ui.name, ui.swatches)
    );
    const box = el('div', { id: 'browser' }, player, all, contents, folders);
    $('#sequencer').before(box);
    // Delete is for the files or for the composition's cells, whichever was clicked last
    box.addEventListener('pointerdown', () => (this.browser.keys = true));
    $('#preview-area').addEventListener('pointerdown', () => (this.browser.keys = false));
    // a narrower pane hides columns (CSS @container): the tables add up what's left
    new ResizeObserver(() => {
      box.querySelectorAll('.br-table').forEach((t) => this.sizeTable(t));
      for (const body of [ui.rows, ui.binRows]) this.showRows(body);
    }).observe(box);
    for (const body of [ui.rows, ui.binRows])
      body.closest('.br-scroll').addEventListener('scroll', () => this.showRows(body), { passive: true });
    Bus.on('selection', () => this.countUseIn());
    Bus.on('media', () => this.view === 'library' && this.nextFrame('browser', () => this.refreshBrowser()));
    Bus.on(
      'project',
      () => this.view === 'library' && this.nextFrame('browser', () => this.refreshBrowser())
    );
  },

  /* the column heads; in All files they sort. Drag a head's right edge to resize it (columnGrip). */
  browserHead(all) {
    const table = all ? 'all' : 'bin';
    // [id, sort key, label, width]; Name has no width: it takes what the others leave
    const columns = all
      ? [
          ['name', 'name', 'Name'],
          ['duration', 'duration', 'Duration', '9ch'],
          ['size', 'size', 'Size', '9ch'],
          ['height', 'height', 'Res', '10ch'],
          ['bins', 'bins', 'In folders', '24%'],
          ['x', '', '', '30px'],
        ]
      : [
          ['num', '', '#', '4ch'],
          ['name', '', 'Name'],
          ['duration', '', 'Duration', '9ch'],
          ['size', '', 'Size', '9ch'],
          ['x', '', '', '30px'],
        ];
    const saved = (Chrome.state.columns && Chrome.state.columns[table]) || {};
    const heads = columns.map(([id, key, label, width]) =>
      el(
        'th',
        {
          scope: 'col',
          dataset: { col: id },
          // fixed widths (the table lays out from them, so a long name is cut instead of widening the pane)
          style: saved[id] ? `width: ${saved[id]}px` : width ? `width: calc(${width} + 16px)` : '',
        },
        key
          ? el(
              'button',
              {
                type: 'button',
                dataset: { sort: key },
                onclick: () => {
                  const b = this.browser;
                  if (b.sort === key) b.dir = -b.dir;
                  else Object.assign(b, { sort: key, dir: 1 });
                  this.refreshBrowser();
                },
              },
              label
            )
          : label
      )
    );
    // a grip on the right edge of every head but the ✕ column's
    heads.slice(0, -1).forEach((th, i) => th.append(this.columnGrip(table, heads, i)));
    return el('thead', {}, el('tr', {}, heads));
  },

  /* Smart rename's options under All files' head: one row per style (Media.smartNames), showing what the first
     picked file would be called, and File name to go back. Names go into Project.data.labels. */
  toggleRename(open = this.browserUi.renameBox.hidden) {
    this.browserUi.renameBox.hidden = !open;
    this.refreshBrowser();
  },

  refreshRename() {
    const box = this.browserUi.renameBox;
    const clips = this.browser.sel.map((id) => Media.clip(id)).filter(Boolean);
    box.textContent = '';
    if (!clips.length) return;
    const first = clips[0];
    const more = clips.length > 1 ? ` (and ${clips.length - 1} more)` : '';
    const option = (label, names) => {
      const name = names.get(first.id);
      return el(
        'div.br-rename-row',
        {},
        this.button(label, () => this.applyNames(clips, names), '.small'),
        el('span.br-rename-to', { title: name }, name, el('span.unit', {}, more))
      );
    };
    const LABELS = { tidy: 'Tidy', spaced: 'Words', short: 'Shortest' };
    box.append(
      el(
        'div.br-rename-row',
        {},
        el('span.unit', {}, `${plural(clips.length, 'file')}, now`),
        el('span.br-rename-to.faint', { title: Media.label(first) }, Media.label(first))
      ),
      ...Media.SMART_STYLES.map((style) => option(LABELS[style], Media.smartNames(clips, style))),
      option('File name', new Map(clips.map((clip) => [clip.id, clip.name]))),
      el(
        'div.br-rename-row',
        {},
        el('span.gap'),
        this.button('Close', () => this.toggleRename(false), '.small.quiet'),
        this.info(
          'Smart rename gives the picked files shorter names in the app (lists, pickers, details). The files on disk keep theirs, and so does everything that uses them.\n\nTidy drops the extension, what all the files start with (a downloader\'s "Site_YouTube_Media_"), video ids and the like. Words is that with spaces. Shortest keeps only what tells them apart. File name puts the file\'s own name back.\n\nOne file picked is compared with the rest of its folder.'
        )
      )
    );
  },

  applyNames(clips, names) {
    const labels = Project.data.labels;
    for (const clip of clips) {
      const name = (names.get(clip.id) || '').trim();
      if (!name || name === clip.name) delete labels[clip.id];
      else labels[clip.id] = name;
    }
    this.browserUi.renameBox.hidden = true;
    Project.changed('labels', { apart: true });
  },

  /* Like Windows Explorer: dragging a column's right edge makes that column wider or narrower and moves the
     columns after it along; the table grows past the pane (it scrolls sideways) or ends short of it. Once dragged,
     every column has its width in pixels (Chrome.state.columns) and the table is their sum (sizeTable).
     Double click puts the table back to its default widths, filling the pane. */
  columnGrip(table, heads, i) {
    const MIN = 32;
    const shown = () => heads.filter((th) => getComputedStyle(th).display !== 'none');
    const store = () => {
      const columns = (Chrome.state.columns = Chrome.state.columns || {});
      columns[table] = { ...columns[table] };
      for (const th of shown())
        if (th.style.width.endsWith('px'))
          columns[table][th.dataset.col] = Math.round(parseFloat(th.style.width));
      Chrome.save();
    };
    const grip = el('span.col-grip', {
      title: 'Drag to make the column wider or narrower; double click: back',
    });
    grip.addEventListener('click', (event) => event.stopPropagation());
    grip.addEventListener('dblclick', (event) => {
      event.stopPropagation();
      if (Chrome.state.columns) delete Chrome.state.columns[table];
      Chrome.save();
      const fresh = this.browserHead(table === 'all');
      const head = heads[0].closest('thead');
      head.replaceWith(fresh);
      if (table === 'all') this.browserUi.head = fresh;
      this.refreshBrowser();
    });
    grip.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      grip.setPointerCapture(event.pointerId);
      // every shown column in pixels from here on, as they are now (a narrow pane hides some: CSS, @container)
      for (const th of shown()) th.style.width = `${th.getBoundingClientRect().width}px`;
      const left = heads[i];
      const start = parseFloat(left.style.width);
      this.sizeTable(left.closest('table'));
      const x0 = event.clientX;
      document.body.classList.add('col-resizing');
      const move = (e) => {
        left.style.width = `${Math.max(MIN, start + e.clientX - x0)}px`;
        this.sizeTable(left.closest('table'));
      };
      const end = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', end);
        grip.removeEventListener('pointercancel', end);
        document.body.classList.remove('col-resizing');
        store();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', end);
      grip.addEventListener('pointercancel', end);
    });
    return grip;
  },

  /* A table whose columns all have pixel widths is as wide as they add up to; otherwise it fills the pane. */
  sizeTable(table) {
    if (!table) return;
    const heads = [...table.querySelectorAll('thead th')].filter(
      (th) => getComputedStyle(th).display !== 'none'
    );
    const fixed = heads.length && heads.every((th) => th.style.width.endsWith('px'));
    table.style.width = fixed ? `${heads.reduce((sum, th) => sum + parseFloat(th.style.width), 0)}px` : '';
  },

  /* your folders as a tree: [bin, depth] in order, children under their parent */
  binList(project = Project.data) {
    const out = [];
    const walk = (parent, depth) => {
      for (const bin of project.bins.filter((b) => b.parent === parent)) {
        out.push([bin, depth]);
        if (depth < 20) walk(bin.id, depth + 1);
      }
    };
    walk('', 0);
    return out;
  },

  /* every clip in the library (videos), and the ones the project plays somewhere */
  /* every file, every live source and camera (they can go in folders too: Media.standIn), and every image (to
     be formatted into a clip: images don't go in folders) */
  browserClips() {
    return [...Media.clips.values()]
      .filter((clip) => !clip.removed)
      .concat(Generators.allClips(), Cameras.allClips(), [...Images.images.values()]);
  },

  /* a file, a live source, a camera or an image by id */
  browserEntry(id) {
    return Media.clip(id) || Media.standIn(id) || Images.image(id);
  },

  usedClips(project = Project.data) {
    const used = new Set();
    const add = (source) => {
      if (!source) return;
      if (['clip', 'gen', 'camera'].includes(source.kind)) used.add(source.id);
      else if (source.kind === 'folder') Media.folderClipIds(source.id).forEach((id) => used.add(id));
      else if (source.kind === 'bin') Media.binClipIds(source.id, project).forEach((id) => used.add(id));
      else if (source.kind === 'favourites')
        Object.entries(project.clipMarks).forEach(([id, mark]) => mark && mark.fav && used.add(id));
    };
    for (const data of [project, ...project.scenes.map((scene) => scene.data || {})])
      for (const cell of data.cells || []) add(cell && cell.source);
    for (const bar of project.timeline.bars) if (bar.rule) add(bar.rule.source);
    return used;
  },

  /* a clip's proxy, as a word and a colour class */
  proxyState(clip) {
    if (clip.status === 'probing') return ['reading…', 'faint'];
    if (clip.status === 'error') return ['error', 'bad'];
    const proxy = Media.proxyFor(clip);
    if (proxy) return [`${proxy.height || ''}p ✓`, 'good'];
    const wanted = ProxyMaker.wanted(clip);
    if (wanted === 'helper') return ['via helper', 'warn'];
    if (wanted === 'browser') return ['waiting', 'muted'];
    if (clip.status === 'unsupported' || clip.proxyOnly) return ["can't play", 'bad'];
    return ['not needed', 'faint'];
  },

  /* ── the lists: only the rows in view ── */

  ROWS_ALL: 150, //  a list this long or shorter is in the page whole
  ROWS_SPARE: 40, // rows kept ready above and below the ones in view

  /* Put a list into a table's body: `make(id, index)` → its row. */
  fillRows(body, ids, make) {
    body.list = { ids, make, first: 0, last: 0 };
    this.showRows(body, true);
  },

  /* The rows around the ones in view, with a blank row above and below as tall as the rest. After a scroll, only
     when the ones in view aren't all there (`fresh`: the list changed, so in any case). */
  showRows(body, fresh = false) {
    const list = body.list;
    if (!list) return;
    const count = list.ids.length;
    let first = 0;
    let last = count;
    if (count > this.ROWS_ALL) {
      const pane = body.closest('.br-scroll');
      const height = (this.rowHeight ||= 24);
      const from = clamp(Math.floor(pane.scrollTop / height), 0, count);
      const to = Math.min(count, from + Math.ceil((pane.clientHeight || 600) / height) + 1);
      if (!fresh && from >= list.first && to <= list.last) return;
      first = Math.max(0, Math.min(from, count - 1) - this.ROWS_SPARE);
      last = Math.min(count, to + this.ROWS_SPARE);
    } else if (!fresh) return;
    Object.assign(list, { first, last });
    const blank = (rows) =>
      rows
        ? [el('tr.br-blank', {}, el('td', { colSpan: 6, style: `height: ${rows * this.rowHeight}px` }))]
        : [];
    const rows = list.ids.slice(first, last).map((id, i) => list.make(id, first + i));
    body.replaceChildren(...blank(first), ...rows, ...blank(count - last));
    if (count <= this.ROWS_ALL || !rows.length) return;
    // the real height of a row (the browser's zoom and fonts change it), measured the first time
    const real = rows[0].getBoundingClientRect().height;
    if (real > 4 && Math.abs(real - this.rowHeight) > 0.05) {
      this.rowHeight = real;
      this.showRows(body, true);
    }
  },

  /* scroll a list so row `index` is in view */
  scrollToRow(body, index) {
    const list = body.list;
    if (!list || index < 0) return;
    if (index < list.first || index >= list.last) {
      const pane = body.closest('.br-scroll');
      pane.scrollTop = index * this.rowHeight - pane.clientHeight / 2;
      this.showRows(body);
    }
    const row = body.children[index - list.first + (list.first ? 1 : 0)];
    if (row) row.scrollIntoView({ block: 'nearest' });
  },

  /* ── refreshing ── */

  refreshBrowser() {
    const ui = this.browserUi;
    if (!ui || this.view !== 'library') return;
    const b = this.browser;
    const project = Project.data;
    const bins = this.binList();
    const apps = this.diskFolders().filter((folder) => this.isAppFolder(folder));
    if (!this.openedFolder()) b.bin = bins.length ? bins[0][0].id : '';
    const bin = Media.bin(b.bin); // (null while one of the app's is open)
    const opened = this.openedFolder();
    b.sel = b.sel.filter((id) => this.browserEntry(id));
    const binsOf = new Map();
    for (const [each] of bins)
      for (const id of each.clipIds) {
        if (binsOf.has(id)) binsOf.get(id).push(each.name);
        else binsOf.set(id, [each.name]);
      }

    // the folders
    ui.tree.textContent = '';
    ui.tree.append(
      ...bins.map(([each, depth]) => this.binsRow(each, depth)),
      ...apps.map((folder) => this.appRow(folder))
    );
    if (!bins.length && !apps.length)
      ui.tree.append(el('div.br-empty', {}, 'No folders yet: + New folder makes one.'));
    this.binPicks.follow(b.bin);
    if (document.activeElement !== ui.name) ui.name.value = opened ? opened.name : '';
    ui.name.disabled = ui.inside.disabled = !bin;
    ui.swatches.textContent = '';
    ui.swatches.append(
      ...Object.entries(BIN_COLOURS).map(([name, colour]) =>
        el(`button.br-swatch${bin && bin.colour === name ? '.on' : ''}`, {
          type: 'button',
          title: name,
          disabled: !bin,
          style: `background: ${colour || 'var(--line)'}`,
          onclick: () => this.editBins(() => this.pickedBins().forEach((one) => (one.colour = name))),
        })
      )
    );

    ui.binWall.disabled = !bin;
    ui.binWall.textContent = bin && bin.wall ? '▦ Wall ✓' : '▦ Wall';

    // the open folder's files
    const inBin = opened ? opened.clipIds : [];
    ui.binTitle.textContent = opened ? opened.name : 'No folder';
    ui.binTitle.previousSibling.style.background = bin
      ? BIN_COLOURS[bin.colour] || 'var(--line)'
      : 'transparent';
    const length = inBin.reduce((sum, id) => sum + ((this.browserEntry(id) || {}).duration || 0), 0);
    // with the folders inside it
    const plays = bin ? Media.binClipIds(bin.id).length : opened ? Media.folderClipIds(opened.id).length : 0;
    ui.binMeta.textContent = opened
      ? `${plural(inBin.length, 'file')}${opened.live ? '' : ` · ${fmtTime(length)}`}${plays > inBin.length ? ` · plays ${plays} with the folders inside` : ''}`
      : '';
    ui.takeOut.disabled = !bin || !b.sel.some((id) => inBin.includes(id));
    ui.useIn.disabled = !opened;
    this.countUseIn();
    this.fillRows(ui.binRows, inBin, (id, index) => this.browserRow(id, inBin, binsOf, index + 1));
    this.browserLists = { bin: inBin }; // the rows as shown, for the arrow keys (browserStep)
    ui.binEmpty.hidden = !bin || inBin.length > 0;

    // every file
    const used = b.filter === 'unused' ? this.usedClips(project) : null;
    const words = b.find.toLowerCase().split(/\s+/).filter(Boolean);
    const everything = this.browserClips();
    const clips = everything.filter((clip) => {
      if (
        words.length &&
        !words.every((word) =>
          `${Media.label(clip)} ${clip.name} ${clip.folderId}`.toLowerCase().includes(word)
        )
      )
        return false;
      if (b.filter !== 'all' && Images.image(clip.id)) return false; // (they're about clips)
      if (b.filter === 'live') return !!clip.live && !clip.camera;
      if (b.filter === 'unfiled') return !binsOf.has(clip.id);
      if (b.filter === 'unused') return !used.has(clip.id);
      return true;
    });
    const keys = {
      name: (clip) => Media.label(clip).toLowerCase(),
      duration: (clip) => clip.duration || 0,
      size: (clip) => (clip.file && clip.file.size) || 0,
      height: (clip) => clip.height || 0,
      bins: (clip) => (binsOf.get(clip.id) || []).join(', '),
    };
    const key = keys[b.sort] || keys.name;
    const order = clips
      .map((clip) => [key(clip), clip.id]) // (each key worked out once, not at every comparison)
      .sort(([a, x], [c, y]) => (a < c ? -1 : a > c ? 1 : x.localeCompare(y)) * b.dir)
      .map(([, id]) => id);
    ui.count.textContent = `${clips.length} of ${everything.length}`;
    for (const button of ui.head.querySelectorAll('button[data-sort]')) {
      button.classList.toggle('on', button.dataset.sort === b.sort);
      button.dataset.dir = button.dataset.sort === b.sort ? (b.dir > 0 ? '▲' : '▼') : '';
    }
    this.fillRows(ui.rows, order, (id) => this.browserRow(id, order, binsOf));
    this.browserLists.all = order;
    ui.filters.textContent = '';
    ui.filters.append(
      ...[
        ['all', 'All'],
        ['unfiled', 'In no folder'],
        ['unused', 'Unused'],
        ['live', 'Live'],
      ].map(([key, label]) =>
        this.button(
          label,
          () => {
            b.filter = key;
            this.refreshBrowser();
          },
          `.small${b.filter === key ? '.on' : ''}`
        )
      )
    );
    ui.selInfo.textContent = b.sel.length
      ? `${plural(b.sel.length, 'file')} picked · drag onto a folder`
      : 'Shift / Ctrl + click picks several';
    ui.add.textContent = bin ? `Add to ${bin.name} →` : 'Add to folder →';
    ui.add.disabled = !bin || !b.sel.some((id) => !Images.image(id));
    ui.rename.disabled = !b.sel.some((id) => Media.clip(id));
    if (ui.rename.disabled) ui.renameBox.hidden = true;
    ui.rename.classList.toggle('on', !ui.renameBox.hidden);
    if (!ui.renameBox.hidden) this.refreshRename();
    this.refreshPlayer(binsOf);
    this.refreshFormatting();
    for (const table of document.querySelectorAll('#browser .br-table')) this.sizeTable(table);
  },

  /* Use in selected cells says how many (cells are picked in the composition above) */
  countUseIn() {
    const { size } = Preview.selected;
    const folders = this.pickedBins().length;
    this.browserUi.useIn.textContent = `Use ${folders > 1 ? `${folders} ` : ''}in ${size > 1 ? `${size} cells` : 'selected cell'}`;
  },

  /* one folder in the tree: pick it, drop files or a folder on it, drag it */
  binsRow(bin, depth) {
    const row = el(
      `button.br-bin${bin.id === this.browser.bin ? '.on' : ''}`,
      {
        type: 'button',
        draggable: true,
        style: `padding-left: ${6 + depth * 16}px`,
        onclick: () => {
          this.browser.bin = bin.id;
          this.refreshBrowser();
        },
        ondragstart: (event) => {
          event.dataTransfer.setData('text/x-videoarray-bin', this.binPicks.on(bin.id).join('\n'));
          this.dragSource({ kind: 'bin', id: bin.id })(event); // onto a cell of the composition
        },
      },
      el('span.br-dot', { style: `background: ${BIN_COLOURS[bin.colour] || 'var(--line)'}` }),
      el('span.name', {}, `${bin.wall ? '▦ ' : ''}${bin.name}`),
      el(
        'span.unit',
        { title: 'Files it plays, with the folders inside it' },
        String(Media.binClipIds(bin.id).length)
      ),
      this.crossButton(
        'Delete this folder (its files stay)',
        () => this.deleteBin(this.binPicks.on(bin.id)),
        'span'
      )
    );
    row.addEventListener('dragover', (event) => this.binDrop(event, bin.id, false));
    row.addEventListener('dragleave', () => row.classList.remove('drop'));
    row.addEventListener('drop', (event) => this.binDrop(event, bin.id, true));
    return this.binPicks.row(row, bin.id);
  },

  /* one of the app's folders under yours: pick it or drag it onto a cell; it takes no files */
  appRow(folder) {
    const key = `folder:${folder.id}`;
    const depth = folder.live ? 0 : folder.id.split('/').length - 1;
    return el(
      `button.br-bin${key === this.browser.bin ? '.on' : ''}`,
      {
        type: 'button',
        draggable: true,
        title: "The app's own folder: it fills itself, so nothing can be dropped in it",
        style: `padding-left: ${6 + depth * 16}px`,
        onclick: () => {
          this.browser.bin = key;
          this.refreshBrowser();
        },
        ondragstart: this.dragSource({ kind: 'folder', id: folder.id }),
      },
      el('span.br-dot'),
      el('span.name', {}, folder.name),
      el('span.tag', {}, 'app'),
      el('span.unit', {}, String(Media.folderClipIds(folder.id).length)),
      el('span.br-x', { style: 'visibility: hidden' }, '✕') // (none to press: it lines the counts up)
    );
  },

  /* the open folder: one of yours (a bin), one of the app's (Media.folder), or null */
  openedFolder() {
    const { bin } = this.browser;
    if (!bin.startsWith('folder:')) return Media.bin(bin);
    const id = bin.slice(7);
    return this.diskFolders().find((folder) => folder.id === id) || null;
  },

  /* files (or a folder) dragged over / dropped on folder `binId` */
  binDrop(event, binId, drop) {
    const types = event.dataTransfer.types;
    const files = types.includes('text/x-videoarray-clips');
    const folder = types.includes('text/x-videoarray-bin');
    if (!Media.bin(binId) || (!files && !folder)) return; // (the app's folders take nothing)
    event.preventDefault();
    event.stopPropagation();
    const row = event.currentTarget;
    if (!drop) {
      if (row.classList) row.classList.add('drop');
      return;
    }
    if (row.classList) row.classList.remove('drop');
    if (files) {
      const ids = JSON.parse(event.dataTransfer.getData('text/x-videoarray-clips') || '[]');
      this.addToBin(binId, ids);
    } else {
      const moved = event.dataTransfer.getData('text/x-videoarray-bin').split('\n').map(Media.bin, Media);
      const within = (bin, others) => {
        for (let at = bin; at; at = Media.bin(at.parent)) if (others.includes(at)) return true;
        return false;
      };
      // never into itself or one of its own folders; one inside another that moves stays in that
      const target = Media.bin(binId);
      const going = moved.filter(
        (bin) => bin && !within(target, [bin]) && !within(Media.bin(bin.parent), moved)
      );
      if (going.length) this.editBins(() => going.forEach((bin) => (bin.parent = binId)));
    }
  },

  /* one file in a list: `scope` is that list's order (for Shift + click); `number` in the folder's list */
  browserRow(id, scope, binsOf, number = 0) {
    const clip = this.browserEntry(id);
    const b = this.browser;
    const picked = b.sel.includes(id);
    const yours = number && !!Media.bin(b.bin); // in one of your folders, not one of the app's
    const tag = BIN_COLOURS[Project.data.tags[id]] || '';
    const dot = el('span.br-dot', { style: `background: ${tag || 'transparent'}` });
    let cells;
    if (!clip) {
      cells = [
        el('td', {}, dot, id.split('/').pop()),
        el('td.unit', { colSpan: number ? 2 : 4 }, 'not loaded'),
      ];
    } else {
      const size =
        clip.file && clip.file.size
          ? `${(clip.file.size / 1e6).toFixed(clip.file.size < 1e7 ? 1 : 0)} MB`
          : '';
      cells = [
        el('td', { title: clip.id }, dot, `${Media.isWall(clip) ? '▦ ' : ''}${Media.label(clip)}`),
        el(
          'td',
          {},
          clip.camera
            ? 'camera'
            : clip.live
              ? 'live'
              : Images.image(id)
                ? 'image'
                : clip.duration
                  ? fmtTime(clip.duration)
                  : '…'
        ),
        el('td', {}, size),
        number ? null : el('td', {}, clip.live ? '' : clip.height ? `${clip.width}×${clip.height}` : ''),
        number ? null : el('td.unit', {}, (binsOf.get(id) || []).join(', ')),
      ];
    }
    // ✕ at the end: in a folder's list it takes the file out of that folder, in All files it removes the file
    // or deletes the live source (a camera goes in the Cameras view, not here)
    cells.push(
      el(
        'td.br-x-cell',
        {},
        clip && clip.camera && !number
          ? null
          : this.crossButton(
              yours
                ? 'Take out of this folder'
                : clip && clip.live
                  ? 'Delete this live source'
                  : 'Remove from the project',
              () => {
                // on a picked row: every picked file goes (the ones in this list); else just this one
                const ids = picked ? b.sel.filter((x) => scope.includes(x)) : [id];
                if (yours) this.takeOutOfBin(ids);
                else this.removeBrowserClips(ids);
                if (picked) b.sel = b.sel.filter((x) => !ids.includes(x));
              }
            )
      )
    );
    const row = el(
      `tr${picked ? '.on' : ''}`,
      {
        draggable: true,
        onclick: (event) => this.browserPick(id, scope, event),
        ondragstart: (event) => {
          if (!b.sel.includes(id)) this.browserPick(id, scope, {});
          if (clip) this.dragSource(Images.image(id) ? { kind: 'image', id } : Fill.sourceOf(id))(event); // onto a cell of the composition
          event.dataTransfer.setData('text/x-videoarray-clips', JSON.stringify(b.sel));
          event.dataTransfer.effectAllowed = 'copyMove';
          if (yours) event.dataTransfer.setData('text/x-videoarray-order', id);
        },
      },
      number ? el('td.unit', {}, String(number)) : null,
      cells
    );
    if (yours) {
      // in the folder's list, dropping on a row moves the dragged files before it
      row.addEventListener('dragover', (event) => {
        if (event.dataTransfer.types.includes('text/x-videoarray-order')) {
          event.preventDefault();
          event.stopPropagation();
          row.classList.add('drop');
        }
      });
      row.addEventListener('dragleave', () => row.classList.remove('drop'));
      row.addEventListener('drop', (event) => {
        if (!event.dataTransfer.types.includes('text/x-videoarray-order')) return;
        event.preventDefault();
        event.stopPropagation();
        this.moveInBin(JSON.parse(event.dataTransfer.getData('text/x-videoarray-clips') || '[]'), id);
      });
    }
    return row;
  },

  /* a click on a file: just it, a run to it (Shift), or one more or less (Ctrl / ⌘) */
  browserPick(id, scope, event) {
    const b = this.browser;
    b.keys = true;
    b.list = scope === (this.browserLists || {}).bin ? 'bin' : 'all'; // where the keys work (browserStep, browserDelete)
    const { ids, anchor } = Picks.next({ ids: b.sel, anchor: b.anchor }, id, scope, event);
    Object.assign(b, { sel: ids, anchor });
    if (b.sel.length === 1 && Media.clip(b.sel[0])) this.loopClip = b.sel[0]; // the loop finder works on it
    if (this.refreshLoops) this.refreshLoops();
    this.refreshBrowser();
  },

  /* the picked file playing, with its details; or the picked files */
  refreshPlayer(binsOf) {
    const ui = this.browserUi;
    const b = this.browser;
    const clip = b.sel.length === 1 ? Media.clip(b.sel[0]) : null;
    const playable = clip && clip.status === 'ready' ? Media.forPreview(clip) : null;
    const url =
      playable && !(clip.proxyOnly && playable === clip)
        ? playable.url || (playable.file ? Library.clipUrl(playable) : '')
        : '';
    if ((ui.player.dataset.src || '') !== url) {
      ui.player.dataset.src = url;
      if (url) {
        ui.player.src = url;
        if (!this.pickedHeld) ui.player.play().catch(() => {});
      } else {
        ui.player.removeAttribute('src');
        ui.player.load();
      }
    }
    ui.player.hidden = !url;
    const image = b.sel.length === 1 ? Images.image(b.sel[0]) : null;
    ui.picture.hidden = !image || !image.url;
    if (!ui.picture.hidden && ui.picture.src !== image.url) ui.picture.src = image.url;
    const live = b.sel.length === 1 ? Media.standIn(b.sel[0]) : null;
    ui.live.hidden = !live || !!live.camera;
    this.playLive();
    ui.details.textContent = '';
    if (!b.sel.length) {
      ui.details.append(
        el('div.note', {}, 'Click a file to play it here. Shift + click picks a run, Ctrl + click one more.')
      );
      return;
    }
    const swatches = el(
      'div.br-swatches',
      {},
      el('span.unit', {}, 'Tag'),
      ...Object.entries(BIN_COLOURS).map(([name, colour]) =>
        el(
          `button.br-swatch${(clip || live) && (Project.data.tags[b.sel[0]] || 'none') === name ? '.on' : ''}`,
          {
            type: 'button',
            title: name,
            style: `background: ${colour || 'var(--line)'}`,
            onclick: () => this.tagClips(b.sel, name),
          }
        )
      )
    );
    const remove = this.button('Remove', () => this.removeBrowserClips(b.sel), '.small.quiet');
    const tagged = b.sel.every((id) => Project.data.wallClips[id]);
    const wall = this.button(tagged ? '▦ Wall ✓' : '▦ Wall', () => this.wallTag(b.sel, !tagged), '.small');
    wall.title = UI.WALL_TAG_INFO;
    if (live && !live.camera) {
      this.liveDetails(live.id, binsOf, [swatches, wall, remove]);
      return;
    }
    if (live) {
      ui.details.append(
        el('div.br-name', {}, live.name),
        el(
          'div.unit',
          {},
          'Camera: live, never a file. Drag it onto a folder to mix it with clips; change it in the Cameras view.'
        ),
        swatches
      );
      return;
    }
    if (image) {
      ui.details.append(
        el('div.br-name', { title: image.id }, image.name),
        el(
          'div.unit',
          {},
          image.height
            ? `Image, ${image.width}×${image.height}. Formatting (on the right) makes a clip of it.`
            : image.problem || 'reading…'
        ),
        swatches,
        el('div.buttons', {}, remove)
      );
      return;
    }
    if (!clip) {
      const total = b.sel.reduce((sum, id) => sum + ((Media.clip(id) || {}).duration || 0), 0);
      ui.details.append(
        el('div.lab', {}, `${b.sel.length} files`),
        el('div.unit', {}, `${fmtTime(total)} in all. Drag them onto a folder, or Add →.`),
        swatches,
        el('div.buttons', {}, wall, remove)
      );
      return;
    }
    const fav = !!(Project.data.clipMarks[clip.id] || {}).fav;
    const [proxy, ink] = this.proxyState(clip);
    const line = (label, value, cls = '') => [el('span.unit', {}, label), el(`span${cls}`, {}, value)];
    const usedIn = Library.usage((source) => source.kind === 'clip' && source.id === clip.id).cells;
    ui.details.append(
      el('div.br-name', { title: clip.id }, Media.label(clip)),
      ...(Media.label(clip) !== clip.name ? [el('div.unit.br-file', { title: clip.id }, clip.name)] : []),
      el(
        'div.br-grid',
        {},
        line(
          'Size',
          clip.height
            ? `${clip.width}×${clip.height}${clip.fps ? ` · ${Math.round(clip.fps * 100) / 100} fps` : ''}`
            : ''
        ),
        line(
          'File',
          `${clip.file && clip.file.size ? `${(clip.file.size / 1e6).toFixed(1)} MB` : ''}${clip.codec ? ` · ${clip.codec}` : ''}`
        ),
        line('Length', clip.duration ? fmtTime(clip.duration) : ''),
        line('Proxy', proxy, `.${ink}`),
        line('Folders', (binsOf.get(clip.id) || []).join(', ') || '–'),
        line('Source', clip.folderId),
        line('In cells', usedIn ? plural(usedIn, 'cell') : '–')
      ),
      swatches,
      el(
        'div.buttons',
        {},
        this.button(fav ? '★' : '☆', () => this.toggleFavourite(clip.id), '.small'),
        this.button('In / out…', () => this.inspectClip && this.inspectClip(clip.id), '.small'),
        this.openLoops ? this.button('Loops…', () => this.openLoops(clip.id), '.small') : null,
        wall,
        remove
      )
    );
  },

  /* Leaving the Library view holds the file playing in Details; coming back, it goes on (unless it was held). */
  playPicked(on) {
    const { player } = this.browserUi;
    if (on === !this.pickedHeld) return;
    this.pickedHeld = !on;
    if (!on) {
      player.dataset.on = player.paused ? '' : '1';
      player.pause();
    } else if (player.dataset.on && player.dataset.src) player.play().catch(() => {});
  },

  /* Details of a picked live source: its name (typed here, it's renamed everywhere), what it is, where it plays. */
  liveDetails(id, binsOf, [swatches, wall, remove]) {
    const gen = Generators.find(Project.data, id);
    const wire = gen.style === 'maps' && gen.play === 'city';
    const cells = Library.usage((source) => source.kind === 'gen' && source.id === id).cells;
    const line = (label, value) => [el('span.unit', {}, label), el('span', {}, value)];
    const name = el('input', {
      type: 'text',
      maxLength: 40,
      spellcheck: false,
      value: gen.name,
      title: 'Its name',
      onchange: (event) => {
        // (undo may have put another recipe in its place since)
        const now = Generators.find(Project.data, id);
        if (!now) return;
        now.name = event.target.value.trim() || now.name;
        const copy = Project.data.generators.find((other) => other.draft === id);
        if (copy) copy.name = now.name; // (else sending the changed copy would put the old name back)
        Project.changed('generators', { apart: true });
      },
    });
    remove.textContent = 'Delete';
    this.browserUi.details.append(
      name,
      el(
        'div.br-grid',
        {},
        line('Live', wire ? 'Wireframe city' : GEN_STYLES[gen.style]),
        line('Folders', (binsOf.get(id) || []).join(', ') || '–'),
        line('In cells', cells ? plural(cells, 'cell') : '–')
      ),
      swatches,
      el(
        'div.buttons',
        {},
        this.starButton(id),
        this.button('Edit', () => this.openLive(id), '.small'),
        wall,
        remove
      )
    );
  },

  livePlayer: { time: 0, last: 0, held: false, looping: false },

  /* The picked live source running in Details, on a clock of its own and the made-up beat, whatever the
     composition does. The loop ends when it's held, nothing live is picked, or the view is left or covered. */
  playLive() {
    const player = this.livePlayer;
    if (player.looping) return;
    player.looping = true;
    const tick = (now) => {
      player.looping = false;
      const canvas = this.browserUi.live;
      const gen = this.browser.sel.length === 1 && Generators.find(Project.data, this.browser.sel[0]);
      const off = this.view !== 'library' || document.hidden || Exporter.running;
      if (off || !gen || document.body.classList.contains('loop-editing')) return;
      let drawn = player.shown === LiveThumbs.mark(gen) && canvas.width > 1;
      if (now - player.last >= 1000 / Math.min(30, Preview.rate()) - 4) {
        if (!player.held) player.time += Math.min(0.1, (now - player.last) / 1000);
        player.last = now;
        const ratio = (window.devicePixelRatio || 1) * Preview.size();
        const w = Math.max(16, Math.round(canvas.clientWidth * ratio));
        const h = Math.round((w * 9) / 16);
        sizeCanvas(canvas, w, h);
        const live = Cameras.live;
        Cameras.live = true; // (shaders are made in the background)
        try {
          Generators.newFrame();
          drawn = this.drawLiveCard({ canvas, gen }, player.time);
          player.shown = drawn ? LiveThumbs.mark(gen) : '';
        } finally {
          Cameras.live = live;
        }
      }
      if (player.held && drawn) return;
      player.looping = true;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  },

  /* ── editing your folders (each one undo step) ── */

  /* edit(bins, picked bin) then record it */
  editBins(edit) {
    const bins = Project.data.bins;
    edit(
      bins,
      bins.find((bin) => bin.id === this.browser.bin)
    );
    Project.changed('bins', { apart: true });
    this.refreshSourceLists();
  },

  newBin(parent) {
    const id = uid('bin');
    const names = new Set(Project.data.bins.map((bin) => bin.name));
    let name = 'New folder';
    for (let n = 2; names.has(name); n++) name = `New folder ${n}`;
    this.editBins((bins) => bins.push({ id, name, colour: 'none', parent: parent || '', clipIds: [] }));
    this.browser.bin = id;
    this.refreshBrowser();
    this.browserUi.name.focus();
    this.browserUi.name.select();
  },

  /* the picked folder goes; its files stay in the library, the folders inside it move up a level */
  /* ↑ ↓ in the Library view: pick the file above / below the last one picked, in the list it was picked in
     (Shift: add to the run from the anchor). Nothing picked yet: the first file of All files. */
  browserStep(dir, extend) {
    const b = this.browser;
    const lists = this.browserLists || {};
    const list = (b.list === 'bin' ? lists.bin : lists.all) || [];
    if (!list.length) return;
    b.keys = true;
    const last = b.sel.length ? b.sel[b.sel.length - 1] : null;
    const at = list.indexOf(last);
    const id = list[at < 0 ? (dir > 0 ? 0 : list.length - 1) : clamp(at + dir, 0, list.length - 1)];
    if (extend && b.anchor && list.includes(b.anchor)) {
      const [from, to] = [list.indexOf(b.anchor), list.indexOf(id)].sort((x, y) => x - y);
      b.sel = list.slice(from, to + 1);
      if (list.indexOf(id) < list.indexOf(b.anchor)) b.sel.reverse(); // the moving end stays last
    } else {
      b.sel = [id];
      b.anchor = id;
    }
    if (b.sel.length === 1 && Media.clip(id)) this.loopClip = id;
    if (this.refreshLoops) this.refreshLoops();
    this.refreshBrowser();
    const body = b.list === 'bin' ? this.browserUi.binRows : this.browserUi.rows;
    this.scrollToRow(body, list.indexOf(id));
  },

  /* Delete in the Library view: the picked files leave the open folder (in the list of one of yours) or the project
     (in All files and the app's folders, asking first when cells use them, as the red ✕ does). */
  browserDelete() {
    const b = this.browser;
    if (!b.sel.length) return false;
    const list = (this.browserLists || {})[b.list === 'bin' ? 'bin' : 'all'] || [];
    const ids = b.sel.filter((id) => list.includes(id));
    if (!ids.length) return false;
    if (b.list === 'bin' && Media.bin(b.bin)) this.takeOutOfBin(ids);
    else this.removeBrowserClips(ids);
    b.sel = [];
    this.refreshBrowser();
  },

  deleteBin(ids = this.browser.bin) {
    ids = [ids].flat().filter((id) => Media.bin(id));
    if (ids.length) this.editBins(() => this.dropBins(ids));
  },

  /* those folders of yours, gone from the project; the caller records the edit */
  dropBins(ids) {
    const { bins } = Project.data;
    for (const bin of ids.map((id) => Media.bin(id))) {
      for (const child of bins) if (child.parent === bin.id) child.parent = bin.parent;
      bins.splice(bins.indexOf(bin), 1);
    }
  },

  /* your folders the buttons are for: the picked ones, with the open one among them, or just that */
  pickedBins() {
    const open = Media.bin(this.browser.bin);
    const picked = this.binPicks.ids.map((id) => Media.bin(id)).filter(Boolean);
    return !open || picked.includes(open) ? picked : [open];
  },

  addToBin(binId, ids) {
    const bin = Media.bin(binId);
    if (!bin || !ids.length) return;
    const fresh = ids.filter((id) => !bin.clipIds.includes(id) && !Images.image(id)); // folders play clips
    if (!fresh.length) return;
    this.editBins(() => bin.clipIds.push(...fresh));
  },

  takeOutOfBin(ids = this.browser.sel) {
    const bin = Media.bin(this.browser.bin);
    if (!bin) return;
    const gone = new Set(ids);
    this.editBins(() => (bin.clipIds = bin.clipIds.filter((id) => !gone.has(id))));
  },

  /* the red ✕ at the end of a row; a span inside a folder's row, which is itself a button */
  crossButton(title, action, tag = 'button') {
    return el(
      `${tag}.br-x`,
      {
        title,
        ...(tag === 'button' ? { type: 'button' } : { role: 'button', tabIndex: 0 }),
        draggable: false,
        onclick: (event) => {
          event.stopPropagation();
          action();
        },
      },
      '✕'
    );
  },

  /* in the open folder, move `ids` to just before `beforeId` */
  moveInBin(ids, beforeId) {
    const bin = Media.bin(this.browser.bin);
    if (!bin || ids.includes(beforeId)) return;
    const moving = bin.clipIds.filter((id) => ids.includes(id));
    if (!moving.length) return;
    this.editBins(() => {
      const rest = bin.clipIds.filter((id) => !ids.includes(id));
      rest.splice(rest.indexOf(beforeId), 0, ...moving);
      bin.clipIds = rest;
    });
  },

  /* Tag files as wall clips, or untag them (their folder's own tag stays). One undo step. */
  wallTag(ids, on) {
    const wallClips = Project.data.wallClips;
    for (const id of ids) {
      if (Images.image(id)) continue; // only clips play on the wall
      if (on) wallClips[id] = true;
      else delete wallClips[id];
    }
    Project.changed('bins', { apart: true });
  },

  tagClips(ids, colour) {
    const tags = Project.data.tags;
    for (const id of ids) {
      if (colour === 'none') delete tags[id];
      else tags[id] = colour;
    }
    Project.changed('bins', { apart: true });
  },

  /* Remove from the library (the files on disk stay) and from every one of your folders; live sources are deleted
     (cameras stay: they go in the Cameras view). Asks first where cells use them. */
  removeBrowserClips(ids) {
    const live = ids.filter((id) => Generators.find(Project.data, id));
    ids = ids.filter((id) => !Media.standIn(id));
    if (!ids.length) {
      if (live.length && this.deleteLive(live)) this.browser.sel = [];
      return this.refreshBrowser();
    }
    const gone = new Set(ids);
    const usage = Library.usage(
      (source) => (source.kind === 'clip' || source.kind === 'image') && gone.has(source.id)
    );
    if (!this.confirmRemoval(plural(ids.length, 'file'), usage)) return;
    if (live.length && this.confirmLive(live)) this.takeOutLive(live);
    for (const bin of Project.data.bins) bin.clipIds = bin.clipIds.filter((id) => !gone.has(id));
    Project.changed('bins', { apart: true });
    if (gone.has(this.inspecting)) this.closeInspector();
    this.browser.sel = [];
    Library.remove(ids);
    Images.remove(ids);
  },

  /* the open folder (or the picked ones, in turn) becomes the source of the cells picked in the composition */
  useBinInCells() {
    const opened = this.openedFolder();
    if (!opened) return;
    const kind = Media.bin(opened.id) ? 'bin' : 'folder';
    const ids = kind === 'bin' ? this.pickedBins().map((bin) => bin.id) : [opened.id];
    const cells = [...Preview.selected].sort((x, y) => x - y).map((index) => Project.data.cells[index]);
    cells.filter(Boolean).forEach((cell, n) => (cell.source = { kind, id: ids[n % ids.length] }));
    Project.changed('cells', { apart: true });
  },
});
