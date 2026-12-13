/* panels/library.js: the Library section (left panel): adding clips and folders, the list of clips, proxies,
 * removing from the library, and the clip inspector (in/out points and favourites).
 *
 * Adds to UI: buildLibrary, addFolder, refreshReconnect, buildProxyBox, refreshProxies, refreshProxyProgress,
 *             proxyNotices, buildFind,
 *             findWords, clipMatches, sortClips, refreshLibrary, binRows, binRow, folderRow, clipRow, clipLength, dragSource,
 *             refreshMarks, removeButton, confirmRemoval, removeClips, removeLibraryFolder, inspectClip,
 *             closeInspector, refreshInspector, buildInspector, marks, tidyMarks, toggleFavourite
 *
 * The clips are Library's (media.js: adding and reading them) and Media's (core.js: what's loaded); proxies are
 * made by ProxyMaker (proxymaker.js). A row dragged onto a cell carries { kind: 'folder' | 'clip', id }.
 */
'use strict';

UI.SECTION_INFO.library =
  'Add folders or single files, or drop them anywhere on the page.\n\nThe list shows your folders first (folders you add, with their sub folders inside, and those you make in the Library view), then the folders the app makes (Generated, Loops) and loose files.\n\nFolders you add with Add folder or by dropping them are remembered in this browser: next time they come back by themselves, or with one click on Reconnect if Chrome asks first. Removing a folder forgets it.\n\nFind (or press /) shows only the clips whose name or folder has every word you type; the menu beside it sorts the list. Sorting only changes the list: a folder in a cell still plays in name order, then the clips in its sub folders.\n\nDrag a folder or clip onto a cell to assign it. Drop on a selected cell to assign it to every selected cell. Click a clip for in/out points; ☆ makes it a favourite; ✕ (shown under the pointer) removes a clip or a whole folder from the library: the files stay on your computer, and cells that used it show "not loaded" until you add it again.\n\nChrome plays 8-bit H.264 (MP4 or MOV), VP9 and AV1, and HEVC where the computer has a decoder. It can\'t play ProRes, DNxHR, DVCPRO HD, HAP, AVC-Intra or 10-bit / 4:2:2 H.264, which cameras and editing software often put in MOVs: those show in red with their codec (hover for more).\n\nThese still play: with the ffmpeg helper running (start-ffmpeg-helper.bat, needs ffmpeg: winget install ffmpeg), the app makes a proxy of each one that plays everywhere (see Make proxies). For full-size copies, drag the folder onto make-playable-copies.bat: it writes H.264 copies into a "playable" folder beside the originals.';

Object.assign(UI, {
  openFolders: new Set(), // the folders shown open in the list (by id)
  inspecting: null, //       the id of the clip in the inspector
  findText: '', //           what's typed in the Find box (not saved)
  foldedFound: new Set(), // folders closed by hand while finding (they open again when the words change)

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
    const folderInput = picker({ webkitdirectory: true });
    const fileInput = picker({ accept: VIDEO_EXTENSIONS.map((extension) => '.' + extension).join(',') });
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
    $('#library-list').before(this.buildFind());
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
      preview: el('input', {
        type: 'checkbox',
        onchange: (event) => set((proxies) => (proxies.preview = event.target.checked)),
      }),
      render: this.select(
        [
          ['cells', 'Proxy, not spans'],
          ['all', 'Proxy everywhere'],
          ['never', 'Full-size clips'],
        ],
        (value) => set((proxies) => (proxies.render = value))
      ),
      clear: this.button('Clear unused', async () => {
        const removed = await ProxyMaker.clearUnused();
        controls.note = removed ? `cleared ${removed}` : 'nothing unused';
        this.refreshProxies();
      }),
      kept: el('span.unit'), // how many proxies are stored, and the space they take
      note: '', //             shown once before that (what Clear unused did)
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
        this.check(
          controls.make,
          'Make proxies',
          "Proxies are small copies of your clips that the preview plays instead, so many cells stay smooth: decoding a 240p copy is a tiny fraction of the work of a full-size clip.\n\nThey are made here, one clip at a time, as soon as you add a folder: no files are written beside your clips. They are kept in Chrome's own storage, so adding the same folder again later finds them straight away. Clear unused forgets the ones made from clips that aren't in the library now.\n\nClips Chrome can't play (ProRes, DVCPRO HD, DNxHR…) need the ffmpeg helper running (start-ffmpeg-helper.bat): they are sent to it and come back as proxies that play everywhere.\n\nClips above 30 frames a second get proxies at half the rate (60 → 30, 50 → 25; faster ones less), since the preview draws at most 30 a second by default. A render at a higher frame rate reads the full-size clip instead.\n\nClips already no taller than 1.5 × the proxy size don't need one. A \"proxies\" folder of your own (make-proxies.bat) still works and wins over the ones made here.\n\nRender with: proxies in single cells and the full-size clip where one clip spans several cells (the default), proxies everywhere (fastest), or always the full-size clips."
        ),
        this.row('Proxy size', controls.height),
        this.check(controls.preview, 'Preview with proxies'),
        this.row('Render with', controls.render),
        el('div.row-controls.proxy-actions', {}, controls.clear, controls.kept)
      )
    );
    return [controls.progress, controls.notes, controls.box];
  },

  refreshProxies() {
    const controls = this.proxyUi;
    const proxies = Project.data.proxies;
    controls.box.hidden = !Media.clips.size && !Media.proxies.size;
    controls.make.checked = proxies.make;
    controls.height.value = String(proxies.height);
    controls.height.disabled = !proxies.make;
    controls.preview.checked = proxies.preview;
    controls.render.value = proxies.render;
    controls.summary.textContent = proxies.make ? `${proxies.height}p` : 'off';
    const { count, bytes } = ProxyMaker.stored;
    const space = bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
    controls.kept.textContent = `${controls.note ? `${controls.note} · ` : ''}kept ${count} · ${space}`;
    controls.note = '';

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
      controls.name.show(run.clip ? run.clip.name : '');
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

  /* ── finding and sorting ── */

  /* The Find box and the sort menu above the list (shown once there are clips). The order is this computer's
     choice (Chrome keeps it); the words are forgotten on reload. */
  buildFind() {
    const controls = (this.findUi = {
      input: el('input', {
        type: 'search',
        placeholder: 'find…',
        spellcheck: false,
        'aria-label': 'Find clips by name',
        oninput: (event) => {
          this.findText = event.target.value;
          this.foldedFound.clear();
          controls.clear.hidden = !this.findText;
          this.refreshLibrary();
        },
        onkeydown: (event) => {
          if (event.key !== 'Escape') return;
          // Escape empties the box first; the next one leaves it
          if (this.findText) clearFind();
          else event.target.blur();
        },
      }),
      clear: el('button.small.quiet', { type: 'button', hidden: true, title: 'Show every clip again' }, '✕'),
      sort: this.select(
        [
          ['name', 'A–Z'],
          ['longest', 'Longest'],
          ['shortest', 'Shortest'],
          ['newest', 'Newest'],
        ],
        (value) => {
          Chrome.state.librarySort = value;
          Chrome.save();
          this.refreshLibrary();
        }
      ),
    });
    const clearFind = () => {
      controls.input.value = '';
      controls.input.dispatchEvent(new Event('input'));
    };
    controls.clear.onclick = () => {
      clearFind();
      controls.input.focus();
    };
    controls.sort.value = Chrome.state.librarySort || 'name';
    controls.sort.title =
      'Sort the list (a folder in a cell still plays in name order). Newest: by file date';
    return (controls.box = el(
      'div.library-find',
      { hidden: true },
      el('span.prompt', {}, '>'),
      controls.input,
      controls.clear,
      controls.sort
    ));
  },

  /* the Find box's words, lower case → [] when it's empty */
  findWords() {
    return this.findText.toLowerCase().split(/\s+/).filter(Boolean);
  },

  /* A clip matches when every word is in its name or its folder's ("radar rising" finds the Rising clips in
     the Radar folder; a folder's name alone finds all its clips). */
  clipMatches(words, folder, clip) {
    const text = `${folder.name} ${clip.name}`.toLowerCase();
    return words.every((word) => text.includes(word));
  },

  /* A folder's clips in the list's order. Name is the folder's own order (numbers in names count as numbers);
     clips still being read, or that can't play, go last when sorting by length. */
  sortClips(clips) {
    const order = Chrome.state.librarySort || 'name';
    if (order === 'name') return clips;
    const length = (clip) => (clip.status === 'ready' ? clip.duration : null);
    const sorted = [...clips];
    if (order === 'newest')
      sorted.sort((a, b) => ((b.file && b.file.lastModified) || 0) - ((a.file && a.file.lastModified) || 0));
    else
      sorted.sort((a, b) => {
        const lengthA = length(a);
        const lengthB = length(b);
        if (lengthA === null || lengthB === null) return (lengthA === null) - (lengthB === null);
        return order === 'longest' ? lengthB - lengthA : lengthA - lengthB;
      });
    return sorted; // Array.prototype.sort is stable: ties keep the name order
  },

  /* ── the list of clips ── */

  /* One row per folder (click to open it), and one per clip in the open folders. While finding, only folders
     with matching clips show, open, with just those clips. */
  refreshLibrary() {
    const folders = Media.folderList();
    const { ready, waiting, failed, proxies } = Library.counts();
    const counts = [
      `${ready} clips ready`,
      proxies && `${proxies} ${proxies === 1 ? 'proxy' : 'proxies'}`,
      waiting && `reading ${waiting}`,
      failed && `${failed} can't play`,
    ];
    $('#library-status').textContent = folders.length
      ? counts.filter(Boolean).join(' · ')
      : 'No clips yet. Add or drop a folder.';
    this.refreshReconnect();
    this.refreshProxies();

    const list = $('#library-list');
    list.textContent = '';
    this.findUi.box.hidden = !folders.length;
    const words = this.findWords();
    let shown = 0;
    // your own folders first (uploaded ones and those made in the Library view), as a tree; then the folders
    // from disk no folder of yours stands for (Generated, Loops, Loose files, one whose folder you deleted)
    const mine = Project.data.bins.length > 0;
    const binRows = mine ? this.binRows('', 0, words) : [];
    const covered = new Set(Project.data.bins.map((bin) => bin.path).filter(Boolean));
    const otherRows = [];
    for (const folder of folders) {
      if (covered.has(folder.id)) continue;
      let clips = folder.clipIds.map((id) => Media.clip(id));
      if (words.length) {
        clips = clips.filter((clip) => this.clipMatches(words, folder, clip));
        if (!clips.length) continue;
      }
      const open = words.length ? !this.foldedFound.has(folder.id) : this.openFolders.has(folder.id);
      otherRows.push(this.folderRow(folder, open, words.length ? clips.length : null));
      if (open) otherRows.push(...this.sortClips(clips).map((clip) => this.clipRow(clip)));
    }
    shown = binRows.length + otherRows.length;
    const head = (text) => el('div.library-head', {}, text);
    if (binRows.length) list.append(head('Your folders'), ...binRows);
    if (otherRows.length) list.append(binRows.length ? head('Made by the app · other') : '', ...otherRows);
    if (words.length && !shown) list.append(el('div.note.no-match', {}, 'No clips match.'));
  },

  /* The rows of your folders under `parent` (a tree: each open folder shows its own files, then the folders
     inside it). While finding, only folders with matching files in or under them show, open. */
  binRows(parent, depth, words) {
    const rows = [];
    for (const bin of Project.data.bins.filter((other) => other.parent === parent)) {
      const key = `bin:${bin.id}`;
      const inside = depth < 20 ? this.binRows(bin.id, depth + 1, words) : [];
      let clips = bin.clipIds.map((id) => Media.clip(id)).filter(Boolean);
      if (words.length) {
        clips = clips.filter((clip) => this.clipMatches(words, bin, clip));
        if (!clips.length && !inside.length) continue;
      }
      const open = words.length ? !this.foldedFound.has(key) : this.openFolders.has(key);
      rows.push(this.binRow(bin, depth, open, words.length ? clips.length : null));
      if (!open) continue;
      rows.push(
        ...this.sortClips(clips).map((clip) => {
          const row = this.clipRow(clip);
          row.style.paddingLeft = `${22 + (depth + 1) * 14}px`;
          return row;
        }),
        ...inside
      );
    }
    return rows;
  },

  /* One of your folders: open or closed, its colour, how many files it plays (with the folders inside it). Its ✕
     takes a folder you added out of the library (with the folders made from it); one made here is deleted (its
     files stay). */
  binRow(bin, depth, open, found = null) {
    const key = `bin:${bin.id}`;
    const clips = Media.binClipIds(bin.id)
      .map((id) => Media.clip(id))
      .filter(Boolean);
    const length = clips.reduce((sum, clip) => sum + (clip.status === 'ready' ? clip.duration : 0), 0);
    const finding = found !== null;
    const disk = bin.path && Media.folder(bin.path);
    return el(
      'div.folder.bin-row',
      {
        draggable: true,
        title: `${bin.path || bin.name}\nDrag onto a cell, or onto selected cells: it plays the folders inside it too`,
        style: `padding-left: ${4 + depth * 14}px`,
        ondragstart: this.dragSource({ kind: 'bin', id: bin.id }),
        onclick: () => {
          const set = finding ? this.foldedFound : this.openFolders;
          if (set.has(key)) set.delete(key);
          else set.add(key);
          this.refreshLibrary();
        },
      },
      el('span.twisty', {}, open ? '▾' : '▸'),
      el('span.br-dot', { style: `background: ${BIN_COLOURS[bin.colour] || 'transparent'}` }),
      el('span.name', {}, bin.name),
      el(
        'span.meta',
        {},
        finding ? `${found} of ${clips.length}` : `${clips.length} · ${fmtTime(length, 0)}`
      ),
      disk
        ? this.removeButton('Remove this folder from the library (the files stay on your computer)', () =>
            this.removeLibraryFolder(disk, bin)
          )
        : this.removeButton('Delete this folder (its files stay in the library)', () =>
            this.deleteBin(bin.id)
          )
    );
  },

  /* A folder row: open or closed, how many clips and how long they play together. `found`: while finding, how
     many of its clips match (the row shows "3 of 12"; dragging it still brings the whole folder). */
  folderRow(folder, open, found = null) {
    const clips = Media.folderClipIds(folder.id).map((id) => Media.clip(id)); // its sub folders' too
    const depth = folder.id === Media.LOOSE ? 0 : folder.id.split('/').length - 1;
    const length = clips.reduce((sum, clip) => sum + (clip.status === 'ready' ? clip.duration : 0), 0);
    const finding = found !== null;
    return el(
      'div.folder',
      {
        draggable: true,
        title: `${folder.id}\nDrag onto a cell, or onto selected cells${finding ? ' (the whole folder)' : ''}: it plays its sub folders too`,
        style: depth ? `padding-left: ${8 + depth * 14}px` : null,
        ondragstart: this.dragSource({ kind: 'folder', id: folder.id }),
        onclick: () => {
          const set = finding ? this.foldedFound : this.openFolders;
          // while finding, the set holds the folders closed by hand; otherwise the ones opened
          if (set.has(folder.id)) set.delete(folder.id);
          else set.add(folder.id);
          this.refreshLibrary();
        },
      },
      el('span.twisty', {}, open ? '▾' : '▸'),
      el('span.name', {}, folder.name),
      el(
        'span.meta',
        {},
        finding ? `${found} of ${clips.length}` : `${clips.length} · ${fmtTime(length, 0)}`
      ),
      this.removeButton('Remove this folder from the library (the files stay on your computer)', () =>
        this.removeLibraryFolder(folder)
      )
    );
  },

  /* A clip row: thumbnail, name, its length (… while it's being read), ☆ and ✕. A clip that can't play shows in
     red with its codec, and hovering says why. Clicking opens the inspector. */
  clipRow(clip) {
    const playable = clip.status === 'ready' || clip.status === 'probing';
    const fav = !!(Project.data.clipMarks[clip.id] || {}).fav;
    let meta = '…';
    if (!playable) meta = `✕ ${(clip.codecLabel || "can't play").replace(/ \(.*\)$/, '')}`;
    else if (clip.status === 'ready') meta = this.clipLength(clip);
    const title = playable
      ? `${clip.name}\n${clip.width}×${clip.height} ${clip.codec}\nClick for in/out points; drag onto a cell`
      : clip.problem;
    const thumb = el('img.clip-thumb', { alt: '', src: clip.thumb || undefined });
    if (!clip.thumb) Library.thumbnail(clip); // made in the background: Bus 'thumb' fills it in
    return el(
      `div.clip${playable ? '' : '.bad'}${this.inspecting === clip.id ? '.inspecting' : ''}`,
      {
        draggable: playable,
        dataset: { clip: clip.id },
        title: title + (clip.proxyProblem ? `\nNo proxy: ${clip.proxyProblem}` : ''),
        ondragstart: this.dragSource({ kind: 'clip', id: clip.id }),
        onclick: (event) => playable && !event.target.closest('button') && this.inspectClip(clip.id),
      },
      thumb,
      el('span.name', {}, clip.name),
      el('span.meta', {}, meta),
      playable &&
        el(
          `button.star${fav ? '.on' : ''}`,
          {
            type: 'button',
            title: 'Favourite: favourites can fill cells (★ Favourites) and feed swaps',
            onclick: () => this.toggleFavourite(clip.id),
          },
          fav ? '★' : '☆'
        ),
      this.removeButton('Remove this clip from the library (the file stays on your computer)', () =>
        this.removeClips([clip.id], `"${clip.name}"`)
      )
    );
  },

  /* "240p [ ] 0:12.0": the proxy's height if it has one, [ ] when in/out points trim it, and the length it plays. */
  clipLength(clip) {
    const proxy = Media.proxyFor(clip);
    const trimmed = Media.trimmed(clip);
    return `${proxy ? `${proxy.height}p ` : ''}${trimmed.trimmed ? '[ ] ' : ''}${fmtTime(trimmed.duration, 1)}`;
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
    for (const row of document.querySelectorAll('#library-list .clip[data-clip]')) {
      const clip = Media.clip(row.dataset.clip);
      if (!clip || clip.status !== 'ready') continue;
      const fav = !!(Project.data.clipMarks[clip.id] || {}).fav;
      const star = row.querySelector('button.star');
      if (star) {
        star.textContent = fav ? '★' : '☆';
        star.classList.toggle('on', fav);
      }
      row.querySelector('.meta').textContent = this.clipLength(clip);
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

  removeClips(ids, what) {
    const gone = new Set(ids);
    const usage = Library.usage((source) => source.kind === 'clip' && gone.has(source.id));
    if (!this.confirmRemoval(what, usage)) return;
    if (gone.has(this.inspecting)) this.closeInspector();
    Library.remove(ids);
  },

  /* a folder and its sub folders; `bin`: your folder made from it, which goes too, with the folders inside it */
  removeLibraryFolder(folder, bin = null) {
    const gone = new Set(Media.folderClipIds(folder.id));
    const inside = (id) => id === folder.id || id.startsWith(`${folder.id}/`);
    // your folders that go with it: the one made from it and the ones inside that
    const bins = new Set(bin ? [bin.id] : []);
    for (const [other] of this.binList()) if (bins.has(other.parent)) bins.add(other.id);
    const usage = Library.usage(
      (source) =>
        (source.kind === 'folder' && inside(source.id)) ||
        (source.kind === 'clip' && gone.has(source.id)) ||
        (source.kind === 'bin' && bins.has(source.id)),
      [...Media.folders.keys()].filter(inside)
    );
    const what = `the folder "${folder.name}" (${plural(gone.size, 'clip')})`;
    if (!this.confirmRemoval(what, usage)) return;
    if (gone.has(this.inspecting)) this.closeInspector();
    this.openFolders.delete(folder.id);
    Library.removeFolder(folder.id);
    if (bins.size) {
      Project.data.bins = Project.data.bins.filter((other) => !bins.has(other.id));
      if (bins.has(this.browser.bin)) this.browser.bin = '';
      Project.changed('bins', { apart: true });
    }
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
    box.hidden = false;
    if (!this.inspector || this.inspector.id !== clip.id) this.buildInspector(box, clip);
    const controls = this.inspector;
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
      preload: 'auto',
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
        el('span.name', {}, clip.name),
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
          '.small.quiet'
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

  toggleFavourite(id) {
    const mark = this.marks(id);
    mark.fav = !mark.fav;
    this.tidyMarks(id);
    Project.changed('marks');
  },
});
