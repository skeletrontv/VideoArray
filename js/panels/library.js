/* panels/library.js: the Library section (left panel): adding clips and folders, the list of clips, proxies,
 * removing from the library, and the clip inspector (in/out points and favourites).
 *
 * Adds to UI: buildLibrary, addFolder, refreshReconnect, buildProxyBox, saveProxies, refreshProxies,
 *             refreshProxyProgress, proxyNotices, diskFolders, isAppFolder, refreshLibrary, binRows, treeRow, binRow, folderRow, liveRow,
 *             refreshLiveThumb, starButton, clipRow, dragSource, refreshMarks, removeButton, confirmRemoval, removeRows, removeLibraryFolder, removeFromLibrary,
 *             inspectClip, closeInspector, refreshInspector, buildInspector, marks, tidyMarks, toggleFavourite
 *
 * The clips are Library's (media.js: adding and reading them) and Media's (core.js: what's loaded); proxies are
 * made by ProxyMaker (proxymaker.js). A row dragged onto a cell carries { kind: 'folder' | 'clip', id }.
 */
'use strict';

UI.SECTION_INFO.library =
  'Add folders or single files, or drop them anywhere on the page.\n\nThe list is one tree of folders: the folders you add (their sub folders inside), the ones you make in the Library view (made), the ones the app makes (app: Generated, Loops, Live sources) and loose files. Click a folder to open it.\n\nFolders you add with Add folder or by dropping them are remembered in this browser: next time they come back by themselves, or with one click on Reconnect if Chrome asks first. Removing a folder forgets it.\n\nA folder in a cell plays its clips, then the clips in its sub folders.\n\nLive sources, sent from the Live view, are files here too: drag one, or their whole folder, onto a cell, and sort them into your folders in the Library view. Click one to change it in the Live view; ✕ deletes it.\n\nDrag a folder or clip onto a cell to assign it. Drop on a selected cell to assign it to every selected cell. Click a clip for in/out points; ☆ makes it a favourite; ✕ (shown under the pointer) removes a clip or a whole folder from the library: the files stay on your computer, and cells that used it show "not loaded" until you add it again.\n\nCtrl + click picks one more row, Shift + click a run: ✕ or ☆ on one of them then does all.\n\nChrome plays 8-bit H.264 (MP4 or MOV), VP9 and AV1, and HEVC where the computer has a decoder. It can\'t play ProRes, DNxHR, DVCPRO HD, HAP, AVC-Intra or 10-bit / 4:2:2 H.264, which cameras and editing software often put in MOVs: those show in red with their codec (hover for more).\n\nThese still play: with the ffmpeg helper running (start-ffmpeg-helper.bat, needs ffmpeg: winget install ffmpeg), the app makes a proxy of each one that plays everywhere (see Make proxies). For full-size copies, drag the folder onto make-playable-copies.bat: it writes H.264 copies into a "playable" folder beside the originals.';

Object.assign(UI, {
  openFolders: new Set(), // the folders shown open in the list: a folder's id, or 'bin:' + your folder's id
  inspecting: null, //       the id of the clip in the inspector

  buildLibrary() {
    // the two buttons open hidden file inputs
    const picker = (attributes) =>
      el('input', {
        type: 'file',
        hidden: true,
        multiple: true,
        ...attributes,
        onchange: (event) => {
          Library.add(Library.fromInput(event.target.files), { asFolders: true });
          event.target.value = ''; // so picking the same folder again still counts as a change
        },
      });
    this.libraryPicks = new Picks($('#library-list'), { remove: (keys) => this.removeRows(keys) });
    const folderInput = picker({ webkitdirectory: true });
    const fileInput = picker({
      accept: [...VIDEO_EXTENSIONS, ...IMAGE_EXTENSIONS].map((extension) => '.' + extension).join(','),
    });
    $('#library-actions').append(
      folderInput,
      fileInput,
      this.button('Add folder', () => this.addFolder('clips', folderInput), '.primary'),
      this.button('Add files', () => fileInput.click())
    );
    // remembered folders Chrome wants a click for (Library.restoreFolders)
    const reconnect = (this.reconnectUi = {
      button: this.button('↻ Reconnect', () => Library.reconnect(), '.small'),
      forget: this.button('Forget', () => Library.forgetWaiting(), '.small.quiet'),
      text: el('span.note'),
    });
    reconnect.box = el('div.reconnect', { hidden: true }, reconnect.button, reconnect.text, reconnect.forget);
    $('#library-actions').after(reconnect.box);
    $('#library-status').after(...this.buildProxyBox());
    Bus.on('proxymaker', () => this.refreshProxies());
  },

  /* Add folder (Library or Logos & images): Chrome's folder picker, so the folder is remembered for next time;
     the classic picker (`input`) where that one isn't available or refuses. */
  async addFolder(kind, input) {
    if (!Library.canPickFolders()) return input.click();
    try {
      const handle = await Library.pickFolder();
      if (handle) await Library.addHandle(handle, kind, true);
    } catch (error) {
      console.warn('Folder picker refused, using the classic one', error);
      input.click(); // works if Chrome left the click usable; if not, the next click opens it
    }
  },

  /* The Reconnect line: how many remembered folders wait for a click, and which. */
  refreshReconnect() {
    const ui = this.reconnectUi;
    const waiting = Library.waitingFolders;
    ui.box.hidden = !waiting.length;
    if (!waiting.length) return;
    const names = waiting.map((record) => `${record.name}${record.problem ? ` (${record.problem})` : ''}`);
    ui.text.textContent = waiting.length === 1 ? waiting[0].name : `${waiting.length} folders`;
    ui.box.title = `Remembered from last time:\n${names.join('\n')}\n\nReconnect asks Chrome to allow reading them again (it may ask once per folder). Forget stops remembering them.`;
  },

  /* ── proxies: small copies the preview plays instead of the full-size clips ── */

  /* Under the library's status line: the progress box (while proxies are made, then "N made" for a moment), the
     notes on what holds them up, and the proxy settings, folded away under "Proxy settings" until opened
     (Chrome keeps it open next time). → those three nodes */
  buildProxyBox() {
    const set = (change) => {
      change(Project.data.proxies);
      Schedule.mediaChanged();
      Project.changed('proxies');
    };
    const controls = (this.proxyUi = {
      make: el('input', {
        type: 'checkbox',
        onchange: (event) => set((proxies) => (proxies.make = event.target.checked)),
      }),
      height: this.select(
        [240, 360, 480, 720].map((height) => [String(height), `${height}p`]),
        (value) => set((proxies) => (proxies.height = Number(value)))
      ),
      preview: this.select(
        [
          ['proxy', 'Proxies'],
          ['full', 'Full resolution'],
        ],
        (value) => set((proxies) => (proxies.preview = value === 'proxy'))
      ),
      // a project saved with 'all' (proxies even where a clip fills several cells) shows as Proxies
      render: this.select(
        [
          ['cells', 'Proxies'],
          ['never', 'Full resolution'],
        ],
        (value) => set((proxies) => (proxies.render = value))
      ),
      clear: this.button(
        'Clear unused',
        async () => {
          const removed = await ProxyMaker.clearUnused();
          controls.note = removed ? `cleared ${removed}` : 'none unused';
          this.refreshProxies();
        },
        '.reset'
      ),
      limit: this.select(
        ProxyMaker.LIMITS.map((size) => [String(size), size ? `${size} GB` : 'No limit']),
        async (value) => {
          const removed = await ProxyMaker.setLimit(Number(value));
          if (removed) controls.note = `cleared ${removed}`;
          this.refreshProxies();
        }
      ),
      save: this.button('Save to folders', () => this.saveProxies()),
      kept: el('span.proxy-kept'), // how many proxies are stored, and the space they take
      note: '', //                     shown once in its place (what Clear unused did)
      summary: el('span.fold-meta'), // on the folded head: "240p" or "off"
      // the progress box
      count: el('span'), //   "Proxies 3 / 10"
      stage: el('span.stage'), // making, ffmpeg, paused…
      name: this.marquee(), // the clip being made
      bar: el('div.progress'),
      left: el('span'), //    time left
      pause: this.button('Pause', () => ProxyMaker.pause(!ProxyMaker.paused), '.small'),
      notes: el('div.proxy-notes'), // what holds proxies up: the helper, failures, storage
    });
    controls.progress = el(
      'div',
      { id: 'proxy-progress', hidden: true },
      el('div.proxy-head', {}, controls.count, controls.stage),
      controls.name,
      controls.bar,
      (controls.foot = el('div.proxy-foot', {}, controls.left, controls.pause))
    );
    controls.box = el(
      'div.fold',
      { id: 'proxy-box', dataset: { key: 'proxies' } },
      el('div.fold-head', {}, el('span', {}, 'Proxy settings'), controls.summary),
      el(
        'div.fold-body',
        {},
        el(
          'div.row.proxy-make',
          {},
          el('label.check', {}, controls.make, el('span', {}, 'Make proxies')),
          el(
            'span.row-controls',
            {},
            controls.height,
            this.info(
              "Proxies are small copies of your clips that the preview plays instead, so many cells stay smooth: decoding a 240p copy is a tiny fraction of the work of a full-size clip. The size beside the box is how tall they are made.\n\nThey are made here, one clip at a time, as soon as you add a folder: no files are written beside your clips. They are kept in Chrome's own storage, so adding the same folder again later finds them straight away.\n\nClips Chrome can't play (ProRes, DVCPRO HD, DNxHR…) need the ffmpeg helper running (start-ffmpeg-helper.bat): they are sent to it and come back as proxies that play everywhere.\n\nClips above 30 frames a second get proxies at half the rate (60 → 30, 50 → 25; faster ones less), since the preview draws at most 30 a second by default.\n\nClips already no taller than 1.5 × the proxy size don't need one. A \"proxies\" folder of your own (make-proxies.bat) still works and wins over the ones made here."
            )
          )
        ),
        this.row(
          'Preview with',
          controls.preview,
          this.info(
            "What the preview plays: the proxies (smooth with many cells) or the full-size clips. Clips Chrome can't play always use their proxy."
          )
        ),
        this.row(
          'Render with',
          controls.render,
          this.info(
            "Proxies: the render reads the proxy in a single cell, and still reads the full-size clip where one clip fills several cells (a span or a video matrix) or where the proxy has a lower frame rate than the render. Fast, and sharp where it shows.\n\nFull resolution: the full-size clips everywhere. Slower, sharpest.\n\nClips Chrome can't play always use their proxy."
          )
        ),
        this.row(
          'Stored',
          controls.kept,
          this.info(
            'How many proxies are kept in Chrome\'s storage, and the space they take. Clear unused deletes the ones made from clips that aren\'t in the library now (they are made again if you add those clips back).\n\nSave to folders writes each proxy as an MP4 into a "proxies" folder beside its clip, so adding that folder again finds them straight away, in any browser or on another computer. Chrome asks once per folder to allow saving; for a folder added with the classic picker it asks you to pick that folder. Files already there are kept, and loose files are skipped.\n\nThey are small, silent H.264 copies made for smooth playback here (proxies of clips above 30 fps run at half the rate), not a general way to compress video.'
          )
        ),
        this.row(
          'Keep at most',
          controls.limit,
          this.info(
            "The most disk space the stored proxies take on this computer. Past it, the ones you haven't used for longest are deleted (never those of clips in the library now); they are made again if you add their clips back."
          )
        ),
        el('div.buttons', {}, controls.save, controls.clear)
      )
    );
    return [controls.progress, controls.notes, controls.box];
  },

  /* Save to folders (ProxyMaker.saveToFolders): the Stored line shows how far it has got, then what it did. */
  async saveProxies() {
    const controls = this.proxyUi;
    if (controls.saving) return;
    controls.saving = true;
    controls.save.disabled = true;
    const show = (text) => (controls.kept.textContent = text);
    const pick = async (name) => {
      if (typeof window.showDirectoryPicker !== 'function') return null;
      show(`pick the folder ${name}`);
      try {
        return await window.showDirectoryPicker({ id: 'videoarray-media', mode: 'readwrite' });
      } catch {
        return null;
      }
    };
    try {
      const { saved, kept, skipped } = await ProxyMaker.saveToFolders(pick, (done, total) =>
        show(`saving ${done} / ${total}`)
      );
      const parts = [`saved ${saved}`, kept && `${kept} there`, skipped && `${skipped} skipped`];
      controls.note = saved || kept || skipped ? parts.filter(Boolean).join(' · ') : 'none to save';
    } finally {
      controls.saving = false;
      controls.save.disabled = false;
      this.refreshProxies();
    }
  },

  refreshProxies() {
    const controls = this.proxyUi;
    const proxies = Project.data.proxies;
    controls.box.hidden = !Media.clips.size && !Media.proxies.size;
    controls.make.checked = proxies.make;
    controls.height.value = String(proxies.height);
    controls.height.disabled = !proxies.make;
    controls.preview.value = proxies.preview ? 'proxy' : 'full';
    controls.render.value = proxies.render === 'never' ? 'never' : 'cells';
    controls.limit.value = String(ProxyMaker.limit);
    controls.summary.textContent = proxies.make ? `${proxies.height}p` : 'off';
    const { count, bytes } = ProxyMaker.stored;
    const space = bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
    if (!controls.saving) {
      controls.kept.textContent = controls.note || `${count} ${count === 1 ? 'proxy' : 'proxies'} · ${space}`;
      controls.note = '';
    }

    this.refreshProxyProgress();
    const notes = this.proxyNotices();
    controls.notes.textContent = notes.join('\n');
    controls.notes.hidden = !notes.length;
  },

  /* The progress box (ProxyMaker.progress): which clip, how far the whole run has got, the time left, Pause /
     Resume; when the run ends, how many were made, for a few seconds. */
  refreshProxyProgress() {
    const controls = this.proxyUi;
    const run = ProxyMaker.progress();
    const finished = ProxyMaker.finished;
    controls.progress.hidden = !run && !finished;
    controls.foot.hidden = !run;
    if (run) {
      controls.count.textContent = `Proxies ${Math.min(run.done + 1, run.count)} / ${run.count}`;
      controls.stage.textContent = run.stage;
      controls.name.show(run.clip ? Media.label(run.clip) : '');
      controls.bar.textContent = this.asciiBar(run.fraction, 20);
      if (ProxyMaker.paused) controls.left.textContent = 'paused';
      else if (run.timeLeft === null) controls.left.textContent = 'estimating…';
      else controls.left.textContent = `${fmtTime(run.timeLeft, 0)} left`;
      controls.pause.textContent = ProxyMaker.paused ? 'Resume' : 'Pause';
      controls.pause.hidden = false;
    } else if (finished) {
      controls.count.textContent = 'Proxies done';
      controls.stage.textContent = '';
      const made = `${finished.count} ${finished.count === 1 ? 'proxy' : 'proxies'}`;
      controls.name.show(`${made} made in ${fmtTime(finished.seconds, 0)}`);
      controls.bar.textContent = this.asciiBar(1, 20);
    }
  },

  /* What holds proxies up: clips waiting for the ffmpeg helper, failures, storage (lines under the progress). */
  proxyNotices() {
    const forHelper = ProxyMaker.helperWaiting(); // clips only the ffmpeg helper can make proxies of
    const lines = [];
    if (forHelper && !ProxyMaker.helperReady()) {
      const helper = FfmpegHelper.status;
      if (helper && !helper.proxies)
        lines.push(
          `${forHelper} need the ffmpeg helper: close its window and start it again (it's an older version)`
        );
      else if (helper && !helper.ffmpeg)
        lines.push(`${forHelper} need ffmpeg: install it (winget install ffmpeg), then restart the helper`);
      else lines.push(`${forHelper} can't play here: start start-ffmpeg-helper.bat to convert them`);
    }
    if (ProxyMaker.failed.size) lines.push(`${ProxyMaker.failed.size} failed (hover a red clip for why)`);
    if (ProxyMaker.storeProblem) lines.push(ProxyMaker.storeProblem);
    return lines;
  },

  /* ── the list: one tree of folders ── */

  /* the folders from disk that none of yours stands for */
  diskFolders() {
    const covered = new Set(Project.data.bins.map((bin) => bin.path).filter(Boolean));
    return Media.folderList().filter((folder) => !covered.has(folder.id));
  },

  /* one the app makes: Generated, Loops, Formatted, Face clips (or a folder inside one), Live sources */
  isAppFolder(folder) {
    const made = [Generator.FOLDER, LoopFinder.FOLDER, Formatter.FOLDER, FaceClips.FOLDER];
    return !!folder.live || made.includes(folder.id.split('/')[0]);
  },

  /* Every folder once, as a tree you open and close: your folders first (the ones you added, with their sub
     folders inside, and the ones made in the Library view, tagged "made"), then the folders from disk that none of
     yours stands for (the app's own Generated, Loops, Formatted and Live sources, tagged "app"; Loose files; one whose folder you deleted).
     An open folder shows its clips, then the folders inside it. Just names: no counts or times. */
  refreshLibrary() {
    const folders = Media.folderList();
    const { ready, waiting, failed, proxies } = Library.counts();
    const counts = [
      `${ready} clips ready`,
      proxies && `${proxies} ${proxies === 1 ? 'proxy' : 'proxies'}`,
      waiting && `reading ${waiting}`,
      failed && `${failed} can't play`,
      Generators.sent().length && `${Generators.sent().length} live`,
    ];
    $('#library-status').textContent = folders.length
      ? counts.filter(Boolean).join(' · ')
      : 'No clips yet. Add or drop a folder.';
    this.refreshReconnect();
    this.refreshProxies();

    const list = $('#library-list');
    list.textContent = '';
    list.append(...this.binRows('', 0));
    // folders from disk: a sub folder sits inside its parent, as in your folders
    const shown = this.diskFolders();
    const ids = new Set(shown.map((folder) => folder.id));
    const parentOf = (folder) => {
      const slash = folder.id.lastIndexOf('/');
      return folder.id !== Media.LOOSE && slash > 0 && ids.has(folder.id.slice(0, slash))
        ? folder.id.slice(0, slash)
        : '';
    };
    const walk = (parent, depth) => {
      for (const folder of shown.filter((other) => parentOf(other) === parent)) {
        const open = this.openFolders.has(folder.id);
        list.append(this.folderRow(folder, depth, open));
        if (!open) continue;
        const row = folder.live
          ? (id) => this.liveRow(id, depth + 1, folder.id)
          : (id) => this.clipRow(Media.clip(id), depth + 1, folder.id);
        list.append(...folder.clipIds.map(row));
        if (depth < 20) walk(folder.id, depth + 1);
      }
    };
    walk('', 0);
    this.libraryPicks.show();
  },

  /* The rows of your folders under `parent`: each open folder shows its own files, then the folders inside it. */
  binRows(parent, depth) {
    const rows = [];
    for (const bin of Project.data.bins.filter((other) => other.parent === parent)) {
      const open = this.openFolders.has(`bin:${bin.id}`);
      rows.push(this.binRow(bin, depth, open));
      if (!open) continue;
      for (const id of bin.clipIds) {
        const clip = Media.clip(id);
        if (clip) rows.push(this.clipRow(clip, depth + 1, bin.id));
        else if (Media.standIn(id)) rows.push(this.liveRow(id, depth + 1, bin.id));
      }
      if (depth < 20) rows.push(...this.binRows(bin.id, depth + 1));
    }
    return rows;
  },

  /* a folder row: ▸ / ▾, a colour square, the name, a tag, ✕ under the pointer; a click opens or closes it.
     `data`: which folder it is, { bin } or { folder }, with `cross`, what its ✕ says ('': none) */
  treeRow({ key, depth, open, colour, name, tag, title, source, data, cross }) {
    const row = el(
      'div.folder',
      {
        draggable: true,
        dataset: data,
        title,
        style: `padding-left: ${4 + depth * 14}px`,
        ondragstart: this.dragSource(source),
        onclick: () => {
          if (this.openFolders.has(key)) this.openFolders.delete(key);
          else this.openFolders.add(key);
          this.refreshLibrary();
        },
      },
      el('span.twisty', {}, open ? '▾' : '▸'),
      el('span.br-dot', { style: `background: ${colour || 'transparent'}` }),
      el('span.name', {}, name),
      tag ? el('span.tag', {}, tag) : '',
      cross ? this.removeButton(cross, () => this.removeRows(this.libraryPicks.on(key))) : ''
    );
    return this.libraryPicks.row(row, key, { quiet: true });
  },

  /* One of your folders. Its ✕ takes a folder you added out of the library (with the folders made from it); one
     made here is deleted (its files stay). */
  binRow(bin, depth, open) {
    const disk = bin.path && Media.folder(bin.path);
    return this.treeRow({
      key: `bin:${bin.id}`,
      depth,
      open,
      colour: BIN_COLOURS[bin.colour],
      name: bin.name,
      tag: bin.path ? '' : 'made',
      title: `${bin.path || bin.name}\nDrag onto a cell, or onto selected cells: it plays the folders inside it too`,
      source: { kind: 'bin', id: bin.id },
      data: { bin: bin.id },
      cross: disk
        ? 'Remove this folder from the library (the files stay on your computer)'
        : 'Delete this folder (its files stay in the library)',
    });
  },

  /* A folder from disk that none of yours stands for; the app's own (Generated, Loops, Formatted, Face clips, Live sources) are tagged
     "app". The live sources' has no ✕: each of them has one. */
  folderRow(folder, depth, open) {
    return this.treeRow({
      key: folder.id,
      depth,
      open,
      name: folder.name,
      tag: this.isAppFolder(folder) ? 'app' : '',
      title: folder.live
        ? 'Every live source of this project\nDrag onto a cell, or onto selected cells: it plays them one after another'
        : `${folder.id}\nDrag onto a cell, or onto selected cells: it plays its sub folders too`,
      source: { kind: 'folder', id: folder.id },
      data: { folder: folder.id },
      cross: folder.live ? '' : 'Remove this folder from the library (the files stay on your computer)',
    });
  },

  /* A live source, or a camera in one of your folders: its picture (LiveThumbs), name, ☆ and ✕; drag it onto a cell
     to play it there. A click on a live source opens it in the Live view. */
  liveRow(id, depth, folder = '') {
    const key = `${folder} ${id}`; // (a file can be in several folders)
    const clip = Media.standIn(id);
    const [mark, name] = [clip.name.slice(0, 1), clip.name.slice(2)];
    const [what, where] = clip.camera ? ['camera', 'the Cameras view'] : ['live source', 'the Live view'];
    const row = el(
      'div.clip',
      {
        draggable: true,
        dataset: { live: id },
        title: `${name}: a ${what}\n${clip.camera ? `Drag onto a cell; change it in ${where}` : 'Click to change it in the Live view; drag onto a cell'}`,
        style: `padding-left: ${8 + depth * 14}px`,
        ondragstart: this.dragSource(Fill.sourceOf(id)),
        onclick: (event) => !clip.camera && !event.target.closest('button') && this.openLive(id),
      },
      this.liveThumb(id, mark),
      el('span.name', {}, name),
      clip.camera ? '' : this.starButton(id),
      clip.camera
        ? ''
        : this.removeButton('Delete this live source (Ctrl+Z brings it back)', () =>
            this.removeRows(this.libraryPicks.on(key))
          )
    );
    return this.libraryPicks.row(row, key, { quiet: !clip.camera });
  },

  /* a live source's picture, or its mark while there's none */
  liveThumb(id, mark = '≋') {
    const gen = Generators.find(Project.data, id);
    const url = gen ? LiveThumbs.url(gen) : '';
    return url ? el('img.clip-thumb', { alt: '', src: url }) : el('span.clip-thumb.live-thumb', {}, mark);
  },

  /* its picture was made: into its rows (it can be in several folders) */
  refreshLiveThumb(id) {
    for (const row of document.querySelectorAll(`#library-list [data-live="${CSS.escape(id)}"]`))
      row.querySelector('.clip-thumb').replaceWith(this.liveThumb(id));
  },

  starButton(id) {
    const fav = !!(Project.data.clipMarks[id] || {}).fav;
    return el(
      `button.star${fav ? '.on' : ''}`,
      {
        type: 'button',
        title: 'Favourite: favourites can fill cells (★ Favourites) and feed swaps',
        onclick: (event) => {
          // on a picked row: all of them, as this one goes
          const row = event.currentTarget.closest('#library-list [data-pick]');
          const picked = row ? this.libraryPicks.on(row.dataset.pick) : [];
          const rows = this.libraryPicks.nodes.filter((node) => picked.includes(node.dataset.pick));
          const ids = rows.map(({ dataset }) => dataset.clip || dataset.live).filter(Boolean);
          this.toggleFavourite(id, ids);
        },
      },
      fav ? '★' : '☆'
    );
  },

  /* A clip row: thumbnail, name, ☆ and ✕. A clip that can't play shows in red with its codec, and hovering says
     why. Clicking opens the inspector. */
  clipRow(clip, depth = 1, folder = '') {
    const key = `${folder} ${clip.id}`;
    const playable = clip.status === 'ready' || clip.status === 'probing';
    const title = playable
      ? `${Media.label(clip)}\n${clip.width}×${clip.height} ${clip.codec}\nClick for in/out points; drag onto a cell`
      : clip.problem;
    const thumb = el('img.clip-thumb', { alt: '', src: clip.thumb || undefined });
    if (!clip.thumb) Library.thumbnail(clip); // made in the background: Bus 'thumb' fills it in
    const row = el(
      `div.clip${playable ? '' : '.bad'}${this.inspecting === clip.id ? '.inspecting' : ''}`,
      {
        draggable: playable,
        dataset: { clip: clip.id },
        title: title + (clip.proxyProblem ? `\nNo proxy: ${clip.proxyProblem}` : ''),
        style: `padding-left: ${8 + depth * 14}px`,
        ondragstart: this.dragSource({ kind: 'clip', id: clip.id }),
        onclick: (event) => playable && !event.target.closest('button') && this.inspectClip(clip.id),
      },
      thumb,
      el('span.name', {}, Media.label(clip)),
      playable ? '' : el('span.meta', {}, `✕ ${(clip.codecLabel || "can't play").replace(/ \(.*\)$/, '')}`),
      playable && this.starButton(clip.id),
      this.removeButton('Remove this clip from the library (the file stays on your computer)', () =>
        this.removeRows(this.libraryPicks.on(key))
      )
    );
    return this.libraryPicks.row(row, key);
  },

  /* What a row carries when it's dragged onto a cell (the preview's overlay reads it on drop). */
  dragSource(source) {
    return (event) => {
      event.dataTransfer.setData('application/x-videoarray', JSON.stringify(source));
      event.dataTransfer.effectAllowed = 'copy';
    };
  },

  /* The stars and lengths in the clip rows, changed in place (a rebuild would swallow a click in progress). */
  refreshMarks() {
    for (const row of document.querySelectorAll('#library-list .clip:is([data-clip], [data-live])')) {
      const clip = Media.clip(row.dataset.clip) || Media.standIn(row.dataset.live);
      if (!clip || clip.status !== 'ready') continue;
      const fav = !!(Project.data.clipMarks[clip.id] || {}).fav;
      const star = row.querySelector('button.star');
      if (star) {
        star.textContent = fav ? '★' : '☆';
        star.classList.toggle('on', fav);
      }
    }
  },

  /* ── removing from the libraries (the files on the computer are never touched) ── */

  /* The ✕ on a row (shown under the pointer). */
  removeButton(title, onClick) {
    return el(
      'button.remove',
      {
        type: 'button',
        title,
        'aria-label': title,
        onclick: (event) => {
          event.stopPropagation(); // a folder row would open or close
          onClick();
        },
      },
      '✕'
    );
  },

  /* Ask first when cells or settings use what's going (Library.usage counts them); → whether to go ahead. */
  confirmRemoval(what, usage) {
    if (Exporter.running) return false;
    if (!usage.cells && !usage.settings) return true;
    const users = [
      usage.cells && plural(usage.cells, 'cell'),
      usage.settings && plural(usage.settings, 'setting'),
    ]
      .filter(Boolean)
      .join(' and ');
    return window.confirm(
      `Remove ${what} from the library?\n\n${users} use${usage.cells + usage.settings === 1 ? 's' : ''} it: ` +
        'they\'ll show "not loaded" until you add it again.\n\nThe files on your computer won\'t be touched.'
    );
  },

  /* The picked rows `keys` of the library's list, or the one whose ✕ was pressed. */
  removeRows(keys) {
    const rows = this.libraryPicks.nodes.filter((node) => keys.includes(node.dataset.pick));
    const named = (kind) => [...new Set(rows.map((node) => node.dataset[kind]).filter(Boolean))];
    this.removeFromLibrary({
      clips: named('clip'),
      live: named('live').filter((id) => Generators.find(Project.data, id)), // (cameras go in the Cameras view)
      bins: named('bin').map((id) => Media.bin(id)),
      folders: named('folder').map((id) => Media.folder(id)),
    });
  },

  /* a folder and its sub folders; `bin`: your folder made from it */
  removeLibraryFolder(folder, bin = null) {
    this.removeFromLibrary({ folders: [folder], bins: bin ? [bin] : [] });
  },

  /* Clips, live sources and folders (each with its sub folders) out of the library, asking once. Of your folders, one
     that stands for a folder on disk takes that with it, and the folders inside; one made here only goes itself. */
  removeFromLibrary({ clips = [], live = [], bins = [], folders = [] }) {
    const disk = (bin) => bin.path && Media.folder(bin.path);
    const made = bins.filter((bin) => !disk(bin));
    folders = [...new Set([...folders, ...bins.filter(disk).map(disk)])].filter((folder) => !folder.live);
    if (!clips.length && !folders.length && !made.length) return live.length && this.deleteLive(live);
    const inside = (id) => folders.some((folder) => id === folder.id || id.startsWith(`${folder.id}/`));
    const inFolders = new Set(folders.flatMap((folder) => Media.folderClipIds(folder.id)));
    const gone = new Set([...clips, ...inFolders]);
    // your folders that go with the ones on disk: those made from them and the ones inside that
    const binsGone = new Set(bins.filter(disk).map((bin) => bin.id));
    for (const [other] of this.binList()) if (binsGone.has(other.parent)) binsGone.add(other.id);
    if (gone.size || live.length) {
      const usage = Library.usage(
        (source) =>
          (source.kind === 'folder' && inside(source.id)) ||
          (source.kind === 'clip' && gone.has(source.id)) ||
          (source.kind === 'gen' && live.includes(source.id)) ||
          (source.kind === 'bin' && binsGone.has(source.id)),
        [...[...Media.folders.keys()].filter(inside), ...[...binsGone].map((id) => `bin:${id}`)]
      );
      const one = clips.length + live.length + folders.length + made.length === 1;
      const what = !one
        ? [
            folders.length + made.length && plural(folders.length + made.length, 'folder'),
            gone.size && plural(gone.size, 'clip'),
            live.length && plural(live.length, 'live source'),
          ]
            .filter(Boolean)
            .join(', ')
        : folders.length
          ? `the folder "${folders[0].name}" (${plural(gone.size, 'clip')})`
          : `"${Media.label(Media.clip(clips[0]))}"`;
      if (!this.confirmRemoval(what, usage)) return;
    }
    if (gone.has(this.inspecting)) this.closeInspector();
    for (const folder of folders) this.openFolders.delete(folder.id);
    if (gone.size) Library.remove([...gone]);
    if (live.length) this.takeOutLive(live);
    if (!binsGone.size && !made.length && !live.length) return;
    this.dropBins(made.map((bin) => bin.id));
    Project.data.bins = Project.data.bins.filter((bin) => !binsGone.has(bin.id));
    if (!Media.bin(this.browser.bin)) this.browser.bin = '';
    Project.changed('bins', { apart: true });
    this.refreshSourceLists();
  },

  /* ── the clip inspector: in/out points and favourite for the clip clicked in the list ── */

  /* Open the inspector on a clip (or close it, when it's the one already open). */
  inspectClip(id) {
    this.inspecting = this.inspecting === id ? null : id;
    for (const row of document.querySelectorAll('#library-list .clip[data-clip]'))
      row.classList.toggle('inspecting', row.dataset.clip === this.inspecting);
    this.refreshInspector();
  },

  closeInspector() {
    this.inspecting = null;
    if (this.inspector) {
      // let go of the file: a <video> holds it open until its source is gone
      const video = this.inspector.video;
      video.pause();
      video.removeAttribute('src');
      video.load();
      this.inspector = null;
    }
    this.refreshInspector();
  },

  refreshInspector() {
    const box = $('#clip-inspector');
    const clip = this.inspecting && Media.clip(this.inspecting);
    if (!clip || clip.status !== 'ready') {
      box.hidden = true;
      const video = box.querySelector('video');
      if (video) video.pause();
      return;
    }
    const shown = box.hidden;
    box.hidden = false;
    if (!this.inspector || this.inspector.id !== clip.id) this.buildInspector(box, clip);
    const controls = this.inspector;
    if (shown && controls.video.paused) controls.video.play().catch(() => {}); // shown again: plays on
    const mark = Project.data.clipMarks[clip.id] || { in: 0, out: 0, fav: false };
    if (document.activeElement !== controls.in) controls.in.value = mark.in || 0;
    if (document.activeElement !== controls.out) controls.out.value = mark.out > 0 ? mark.out : '';
    controls.out.placeholder = fmtTime(clip.duration, 2);
    controls.fav.textContent = mark.fav ? '★' : '☆';
    controls.fav.classList.toggle('on', !!mark.fav);
    const trimmed = Media.trimmed(clip);
    controls.length.textContent = `plays ${fmtTime(trimmed.duration, 2)} of ${fmtTime(clip.duration, 2)}`;
  },

  /* The inspector's controls for one clip: a player that loops between the in and out points, the two points
     (typed, or Set from where the player is), ☆, Find loops (the loop finder: panels/loops.js) and Clear in/out. */
  buildInspector(box, clip) {
    box.textContent = '';
    const set = (change) => {
      change(this.marks(clip.id));
      this.tidyMarks(clip.id);
      Project.changed('marks');
    };
    const video = el('video', {
      src: Library.clipUrl(clip),
      controls: true,
      muted: true,
      loop: true,
      autoplay: true,
      playsInline: true,
      preload: 'auto',
    });
    video.muted = true; // the property, so the browser lets it play by itself
    // plays and loops: from the in point, and back to it at the out point (or the end)
    video.addEventListener('loadedmetadata', () => {
      const mark = Project.data.clipMarks[clip.id];
      if (mark && mark.in > 0) video.currentTime = mark.in;
      video.play().catch(() => {});
    });
    video.addEventListener('ended', () => {
      const mark = Project.data.clipMarks[clip.id];
      video.currentTime = (mark && mark.in) || 0;
      video.play().catch(() => {});
    });
    const here = () => Math.round(video.currentTime * 100) / 100;
    const controls = (this.inspector = {
      id: clip.id,
      video,
      in: this.number({ min: 0, step: 0.01 }, (value) =>
        set((mark) => (mark.in = clamp(value || 0, 0, clip.duration)))
      ),
      out: this.number({ min: 0, step: 0.01 }, (value) =>
        set((mark) => (mark.out = value > 0 ? clamp(value, 0, clip.duration) : 0))
      ),
      fav: this.button('☆', () => this.toggleFavourite(clip.id), '.small'),
      length: el('span.unit'),
    });
    video.addEventListener('timeupdate', () => {
      const mark = Project.data.clipMarks[clip.id];
      if (mark && mark.out > 0 && video.currentTime >= mark.out) video.currentTime = mark.in || 0;
    });
    box.append(
      el(
        'div.inspector-head',
        {},
        el('span.name', {}, Media.label(clip)),
        controls.fav,
        this.button('×', () => this.inspectClip(clip.id), '.small.quiet')
      ),
      video,
      this.row(
        'In',
        controls.in,
        this.button('Set', () => set((mark) => (mark.in = here())), '.small')
      ),
      this.row(
        'Out',
        controls.out,
        this.button('Set', () => set((mark) => (mark.out = here())), '.small')
      ),
      el(
        'div.buttons',
        {},
        controls.length,
        this.button('⟲ Find loops', () => this.openLoops(clip.id), '.small'),
        this.button(
          'Clear in/out',
          () => set((mark) => Object.assign(mark, { in: 0, out: 0 })),
          '.small.quiet.reset'
        )
      )
    );
  },

  /* A clip's marks in the project ({ in, out, fav }), made when first needed. */
  marks(id) {
    const marks = Project.data.clipMarks;
    return marks[id] || (marks[id] = { in: 0, out: 0, fav: false });
  },

  /* Drop marks that say nothing, so the project stays small. */
  tidyMarks(id) {
    const marks = Project.data.clipMarks;
    const mark = marks[id];
    if (mark && !mark.fav && !(mark.in > 0) && !(mark.out > 0)) delete marks[id];
  },

  /* Star `id`, or take its star; `others` go the way it goes. */
  toggleFavourite(id, others = []) {
    const fav = !(Project.data.clipMarks[id] || {}).fav;
    for (const one of new Set([id, ...others])) {
      this.marks(one).fav = fav;
      this.tidyMarks(one);
    }
    Project.changed('marks');
  },
});
