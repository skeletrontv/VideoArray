/* ui.js: the side panels, the transport bar and keyboard shortcuts.
 *
 * Defines: UI, Fill, Tip, Chrome
 *
 * Panels are built once; refresh functions copy the project's values back into them after each change, so a
 * field you're typing in is never rebuilt under you. Explanations live behind [i] buttons (UI.info → Tip), not
 * in the panels. Chrome holds the theme and the collapsed sections, which are kept in this browser, not in the
 * project.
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

/* ── Tip: the popover behind every [i] button. Hover shows it; a click pins it until you click elsewhere. ── */
const Tip = {
  init() {
    this.box = $('#tip');
    this.pinned = null;
    const infoOf = (event) => event.target.closest && event.target.closest('button.info');
    document.addEventListener('mouseover', (event) => {
      const button = infoOf(event);
      if (button && !this.pinned) this.show(button);
    });
    document.addEventListener('mouseout', (event) => {
      if (infoOf(event) && !this.pinned) this.hide();
    });
    document.addEventListener(
      'click',
      (event) => {
        const button = infoOf(event);
        if (button) {
          event.preventDefault();
          event.stopPropagation();
          const again = this.pinned === button;
          this.unpin();
          if (!again) {
            this.pinned = button;
            button.classList.add('pinned');
            this.show(button);
          }
        } else if (this.pinned && !this.box.contains(event.target)) {
          this.unpin();
        }
      },
      true
    );
    document.addEventListener('keydown', (event) => event.key === 'Escape' && this.unpin());
    document.addEventListener('scroll', () => this.pinned && this.unpin(), true);
  },
  show(button) {
    if (!button.tip) return;
    const box = this.box;
    box.textContent = button.tip;
    box.hidden = false;
    box.classList.toggle('pinned', this.pinned === button);
    const at = button.getBoundingClientRect();
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const left = clamp(at.right - width, 6, window.innerWidth - width - 6);
    const below = at.bottom + 6;
    box.style.left = `${left}px`;
    box.style.top = `${below + height > window.innerHeight - 6 ? at.top - height - 6 : below}px`;
  },
  hide() {
    this.box.hidden = true;
  },
  unpin() {
    if (this.pinned) this.pinned.classList.remove('pinned');
    this.pinned = null;
    this.hide();
  },
};

/* ── Chrome: theme and collapsible groups/sections, remembered in this browser ── */
const Chrome = {
  KEY: 'videoarray.ui',
  THEMES: ['white', 'green', 'red'],

  init() {
    try {
      this.state = JSON.parse(localStorage.getItem(this.KEY)) || {};
    } catch {
      this.state = {};
    }
    this.state.collapsed = this.state.collapsed || [];
    this.setTheme(this.state.theme || 'white');
    $('#themes').append(
      ...this.THEMES.map((theme) =>
        el('button', { type: 'button', dataset: { theme }, onclick: () => this.setTheme(theme) }, theme)
      )
    );
    this.refreshThemes();

    for (const node of document.querySelectorAll('section[data-key], .group[data-key]')) {
      const head = node.matches('section')
        ? node.querySelector(':scope > h2')
        : node.querySelector('.group-head');
      node.classList.toggle('collapsed', this.state.collapsed.includes(node.dataset.key));
      head.addEventListener('click', (event) => {
        if (event.target.closest('button, input, select')) return;
        node.classList.toggle('collapsed');
        const collapsed = new Set(this.state.collapsed);
        node.classList.contains('collapsed')
          ? collapsed.add(node.dataset.key)
          : collapsed.delete(node.dataset.key);
        this.state.collapsed = [...collapsed];
        this.save();
      });
    }
  },
  setTheme(theme) {
    if (!this.THEMES.includes(theme)) theme = 'white';
    document.documentElement.dataset.theme = theme;
    this.state.theme = theme;
    this.save();
    this.refreshThemes();
  },
  refreshThemes() {
    for (const button of document.querySelectorAll('#themes button'))
      button.classList.toggle('on', button.dataset.theme === this.state.theme);
  },
  save() {
    try {
      localStorage.setItem(this.KEY, JSON.stringify(this.state));
    } catch {}
  },
};

const UI = {
  init() {
    Tip.init();
    this.buildLibrary();
    this.buildImages();
    this.buildComposition();
    this.buildFill();
    this.buildSwaps();
    this.buildLogos();
    this.buildAudio();
    this.buildMosh();
    this.buildScenes();
    this.buildLook();
    this.buildFrame();
    this.buildCell();
    this.buildExport();
    this.buildProject();
    this.buildPreviewSettings();
    this.buildTransport();
    this.bindDropZone();
    this.bindKeys();
    this.sectionInfo();
    Chrome.init();

    Bus.on('media', () => {
      this.refreshExport();
      this.refreshLibrary();
      this.refreshSourceLists();
      this.refreshSwaps();
      this.refreshCell();
    });
    Bus.on('project', (what) => {
      this.refreshComposition();
      this.refreshSwaps();
      this.refreshLook();
      this.refreshMosh();
      this.refreshScenes();
      this.refreshBatch();
      this.refreshLogos();
      this.refreshAudio();
      this.refreshCell();
      this.refreshExport();
      if (what === 'all') this.refreshLibrary();
      if (what === 'marks' || what === 'all') {
        this.refreshMarks();
        this.refreshInspector();
      }
      this.refreshUndo();
    });
    Bus.on('thumb', (id) => {
      const img = document.querySelector(`#library-list [data-clip="${CSS.escape(id)}"] img`);
      const clip = Media.clip(id);
      if (img && clip) img.src = clip.thumb;
    });
    Bus.on('selection', () => this.refreshCell());
    Bus.on('images', () => {
      this.refreshImages();
      this.refreshSourceLists();
      this.refreshLogos();
      this.refreshCell();
    });
    Bus.on('assign', ({ cells, source }) => {
      for (const index of cells) Project.data.cells[index].source = source;
      Project.changed();
    });
    Bus.on('tick', () => this.refreshTransport());
    Bus.on('clock', () => this.refreshTransport());
    Bus.on('export', (detail) => this.showExport(detail));
    Bus.on('helper', () => this.refreshExport());

    this.refreshLibrary();
    this.refreshUndo();
    this.refreshSourceLists();
    this.refreshComposition();
    this.refreshSwaps();
    this.refreshLook();
    this.refreshMosh();
    this.refreshScenes();
    this.refreshBatch();
    this.refreshImages();
    this.refreshLogos();
    this.refreshAudio();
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
  /* an [i] button; its text can change later through .tip */
  info(text = '') {
    const button = el('button.info', { type: 'button', 'aria-label': 'More information' }, 'i');
    button.tip = text;
    return button;
  },
  /* a 0–1 slider with its value beside it */
  /* a slider over [min, max] with a formatted readout */
  range(min, max, step, onInput, format = (value) => String(value)) {
    const readout = el('span.unit.readout');
    const input = el('input', {
      type: 'range',
      min,
      max,
      step,
      oninput: (event) => {
        readout.textContent = format(Number(event.target.value));
        onInput(Number(event.target.value));
      },
    });
    input.show = (value) => {
      input.value = value;
      readout.textContent = format(value);
    };
    input.readout = readout;
    return input;
  },
  amount(onInput) {
    const readout = el('span.unit.readout');
    const input = el('input', {
      type: 'range',
      min: 0,
      max: 100,
      oninput: (event) => onInput(Number(event.target.value) / 100),
    });
    input.show = (value) => {
      input.value = Math.round(value * 100);
      readout.textContent = String(Math.round(value * 100)).padStart(3, ' ');
    };
    input.readout = readout;
    return input;
  },
  check(input, label, tip) {
    return el('label.row.check', {}, input, el('span', {}, label), tip ? this.info(tip) : '');
  },

  SECTION_INFO: {
    images:
      'Logos and other images (PNG, SVG, WebP, JPEG), kept apart from the clips. Images dropped on the page land here. ✕ on a row removes it from the library (the files stay on your computer).\n\nUse them in the Logos section, or drag an image or a folder of them onto a cell to make it an image cell: the image on a colour, like a channel ident (a folder cycles through its images).',
    audio:
      "A soundtrack for the render, and what the picture does with it.\n\nLoad an audio file, or record an input: a microphone, a sound device (on Windows, a loopback input such as Stereo Mix records what the computer plays), or the sound of a browser tab or the whole screen (tick Share audio in the dialog).\n\nThe track is analysed for bass, mid, high and beats. The preview and the render read the same analysis, so they match. The track isn't saved with the project: load it again after reopening.",
    logos:
      'A logo (or a folder of logos) over every cell, chosen cells or once over the whole frame.\n\nTiming: always on, at intervals, when a cell swaps, or on the beat (Audio). With a folder, every cell can show the same logo, take turns, or pick at random; it changes each appearance.\n\nUnder textures puts grain, scanlines, dust and the vignette over the logo, so it sits in the footage.',
    library:
      'Add folders or single files, or drop them anywhere on the page.\n\nDrag a folder or clip onto a cell to assign it. Drop on a selected cell to assign it to every selected cell. Click a clip for in/out points; ☆ makes it a favourite; ✕ (shown under the pointer) removes a clip or a whole folder from the library: the files stay on your computer, and cells that used it show "not loaded" until you add it again.\n\nChrome plays 8-bit H.264 (MP4 or MOV), VP9 and AV1, and HEVC where the computer has a decoder. It can\'t play ProRes, DNxHR, DVCPRO HD, HAP, AVC-Intra or 10-bit / 4:2:2 H.264, which cameras and editing software often put in MOVs: those show in red with their codec (hover for more).\n\nThese still play: with the ffmpeg helper running (start-ffmpeg-helper.bat, needs ffmpeg: winget install ffmpeg), the app makes a proxy of each one that plays everywhere (see Make proxies). For full-size copies, drag the folder onto make-playable-copies.bat: it writes H.264 copies into a "playable" folder beside the originals.',
    preview:
      "How this computer plays the preview. These settings stay in this browser; they don't change the project or the render.\n\nDecode: Processor (the default) decodes proxies and other small clips (480p or under) on the processor. Many small videos tie up the graphics card's video decoder, while the processor gets through a 240p frame in a fraction of a millisecond. Bigger clips always use the graphics card. Graphics card plays everything with Chrome's video player, which uses the graphics card's video decoder: try it if Task Manager shows the processor (CPU) near its limit, or the frame-rate readout drops frames.\n\nFrame rate: the most frames a second the preview draws. With 30, a 60 fps composition previews at 30 (except with Mosh on, which needs every frame). The render always uses the composition's frame rate.\n\nSize: Half draws the preview at half resolution: softer, but less work for the graphics card on a big or high-resolution screen.\n\nClick the frame-rate readout under the preview to come here.",
    project:
      "The composition is kept in this browser between visits. Clips aren't: add the same folders again and cells reconnect to them.\n\nSave project writes a .json file you can open later or on another machine.",
    composition:
      "Output size, grid and frame rate for the whole composition.\n\n16:9 cells keeps every cell 16:9 and adds bars if the grid doesn't fit the output; Fill the frame stretches the cells to fill it.",
    fill: 'Quick ways to fill the whole grid:\n\nOne clip per cell: a folder of 9 on a 3×3 grid puts a different clip in each cell.\n\nWhole folder in every cell: every cell plays the folder, each starting at a different point.\n\nA different folder per cell: cell 1 plays the first folder, cell 2 the second, and so on.',
    scenes:
      'Save the grid as it is (cells, sources, Swaps, Look, Frame, Logos, Mosh) as a scene, and play scenes one after another on the timeline.\n\nLoad puts a scene back to edit; Update saves what you have now into it.\n\nThe timeline repeats after its last scene. Each change is a cut, a dip to black or white, or a TV transition. Output size, frame rate, sound and loop stay the same for every scene. Fit render length sets the render to one pass of the timeline; with Seamless loop on, the change from the last scene back to the first is part of the loop.',
    mosh: 'Datamosh-style breakups on the cells.\n\nTrails: each frame keeps some of the last one (feedback); Lighten and Screen leave bright streaks.\n\nEvents: freezes, stutters, rewinds, smears and block bleed now and then, per cell or all together, on a timer or on the beat. They work on what the cells show, so the render matches the preview. A cell can turn mosh off in the Cell group.',
    look: 'A colour filter and texture over every cell: film grain, dust and scratches, scanlines, VHS tracking and tearing.\n\nThe noise follows a stored seed, so the render matches the preview. Cells can pick their own filter or turn the textures off in the Cell group.',
    frame:
      'Camera-monitor overlays: a soft vignette, a border, and text: camera label, blinking REC, timecode and a camcorder date stamp.\n\nOn each cell, or once over the whole frame. Cells can turn them off in the Cell group.',
    swaps:
      'Cells jump to a new clip from time to time and blend into it.\n\nThe random sequence is stored with the project, so the preview and every render match. Reroll for a different one.\n\nCells can opt in or out in the Cell group.',
    cell: 'Settings for the selected cells. Click a cell in the preview to select it; Shift-click to add or remove cells; Ctrl+A selects all.\n\nChanges apply to every selected cell.',
    export:
      'MP4 is made in the browser.\n\nPNG frames are lossless; each render goes into a new folder with convert.bat / convert.sh that turn them into ProRes, FFV1, DNxHR or H.264 with ffmpeg.\n\nffmpeg helper sends frames to the local helper (start-ffmpeg-helper.bat) and saves the finished file, with no PNG folder.',
  },
  sectionInfo() {
    for (const [key, text] of Object.entries(this.SECTION_INFO)) {
      const head = document.querySelector(`section[data-key="${key}"] > h2`);
      if (head) head.append(this.info(text));
    }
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
    // proxies: small copies for speed, made by the app (ProxyMaker) or found in a "proxies" folder
    const set = (change) => {
      change(Project.data.proxies);
      Schedule.mediaChanged();
      Project.changed('proxies');
    };
    const P = (this.proxyUi = {
      make: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.make = event.target.checked)),
      }),
      height: this.select(
        [240, 360, 480, 720].map((h) => [String(h), `${h}p`]),
        (value) => set((x) => (x.height = Number(value)))
      ),
      preview: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.preview = event.target.checked)),
      }),
      render: this.select(
        [
          ['cells', 'Proxy, not spans'],
          ['all', 'Proxy everywhere'],
          ['never', 'Full-size clips'],
        ],
        (value) => set((x) => (x.render = value))
      ),
      status: el('div.proxy-status'),
      pause: this.button('Pause', () => ProxyMaker.pause(!ProxyMaker.paused)),
      clear: this.button('Clear unused', async () => {
        const removed = await ProxyMaker.clearUnused();
        P.note = removed ? `cleared ${removed}` : 'nothing unused';
        this.refreshProxies();
      }),
      kept: el('span.unit'),
    });
    P.box = el(
      'div',
      { id: 'proxy-box' },
      this.check(
        P.make,
        'Make proxies',
        "Proxies are small copies of your clips that the preview plays instead, so many cells stay smooth: decoding a 240p copy is a tiny fraction of the work of a full-size clip.\n\nThey are made here, one clip at a time, as soon as you add a folder: no files are written beside your clips. They are kept in Chrome's own storage, so adding the same folder again later finds them straight away. Clear unused forgets the ones made from clips that aren't in the library now.\n\nClips Chrome can't play (ProRes, DVCPRO HD, DNxHR…) need the ffmpeg helper running (start-ffmpeg-helper.bat): they are sent to it and come back as proxies that play everywhere.\n\nClips above 30 frames a second get proxies at half the rate (60 → 30, 50 → 25; faster ones less), since the preview draws at most 30 a second by default. A render at a higher frame rate reads the full-size clip instead.\n\nClips already no taller than 1.5 × the proxy size don't need one. A \"proxies\" folder of your own (make-proxies.bat) still works and wins over the ones made here.\n\nRender with: proxies in single cells and the full-size clip where one clip spans several cells (the default), proxies everywhere (fastest), or always the full-size clips."
      ),
      this.row('Proxy size', P.height),
      this.check(P.preview, 'Preview with proxies'),
      this.row('Render with', P.render),
      P.status,
      el('div.row-controls.proxy-actions', {}, P.pause, P.clear, P.kept)
    );
    $('#library-status').after(P.box);
    Bus.on('proxymaker', () => this.refreshProxies());
  },

  refreshProxies() {
    const P = this.proxyUi;
    const proxies = Project.data.proxies;
    P.box.hidden = !Media.clips.size && !Media.proxies.size;
    P.make.checked = proxies.make;
    P.height.value = String(proxies.height);
    P.height.disabled = !proxies.make;
    P.preview.checked = proxies.preview;
    P.render.value = proxies.render;

    const job = ProxyMaker.current;
    const waiting = ProxyMaker.queue.length;
    const forHelper = ProxyMaker.helperWaiting();
    const lines = [];
    if (job) {
      const what = job.stage === 'sending' ? 'sending to ffmpeg' : job.way === 'helper' ? 'ffmpeg' : 'making';
      lines.push(
        `${what} ${job.clip.name} ${Math.round(job.progress * 100)}%${waiting ? ` · ${waiting} to go` : ''}`
      );
    } else if (ProxyMaker.paused && waiting) {
      lines.push(`paused · ${waiting} to go`);
    } else if (waiting > forHelper && Exporter.running) {
      lines.push(`waiting for the render · ${waiting} to go`);
    }
    if (forHelper && !ProxyMaker.helperReady()) {
      const status = FfmpegHelper.status;
      lines.push(
        status && !status.proxies
          ? `${forHelper} need the ffmpeg helper: close its window and start it again (it's an older version)`
          : status && !status.ffmpeg
            ? `${forHelper} need ffmpeg: install it (winget install ffmpeg), then restart the helper`
            : `${forHelper} can't play here: start start-ffmpeg-helper.bat to convert them`
      );
    }
    const failed = ProxyMaker.failed.size;
    if (failed) lines.push(`${failed} failed (hover a red clip for why)`);
    if (ProxyMaker.storeProblem) lines.push(ProxyMaker.storeProblem);
    P.status.textContent = lines.join('\n');
    P.status.hidden = !lines.length;
    P.pause.textContent = ProxyMaker.paused ? 'Resume' : 'Pause';
    P.pause.hidden = !(ProxyMaker.paused || job || waiting);
    const { count, bytes } = ProxyMaker.stored;
    P.kept.textContent = `${P.note ? `${P.note} · ` : ''}kept ${count} · ${
      bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`
    }`;
    P.note = '';
  },

  openFolders: new Set(),

  refreshLibrary() {
    const list = $('#library-list');
    list.textContent = '';
    const folders = Media.folderList();
    const { ready, waiting, failed } = Library.counts();
    const { proxies } = Library.counts();
    $('#library-status').textContent = folders.length
      ? `${ready} clips ready${proxies ? ` · ${proxies} proxies` : ''}${waiting ? ` · reading ${waiting}` : ''}${
          failed ? ` · ${failed} can't play` : ''
        }`
      : 'No clips yet. Add or drop a folder.';
    this.refreshProxies();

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
        el('span.meta', {}, `${clips.length} · ${fmtTime(length, 0)}`),
        this.removeButton('Remove this folder from the library (the files stay on your computer)', () =>
          this.removeLibraryFolder(folder)
        )
      );
      list.append(head);
      if (!open) continue;
      const marks = Project.data.clipMarks;
      for (const clip of clips) {
        const problem = clip.status !== 'ready' && clip.status !== 'probing';
        const mark = marks[clip.id];
        const trimmed = clip.status === 'ready' ? Media.trimmed(clip) : clip;
        const thumb = el('img.clip-thumb', { alt: '', src: clip.thumb || undefined });
        if (!clip.thumb) Library.thumbnail(clip);
        list.append(
          el(
            `div.clip${problem ? '.bad' : ''}${this.inspecting === clip.id ? '.inspecting' : ''}`,
            {
              draggable: !problem,
              dataset: { clip: clip.id },
              title:
                (problem
                  ? clip.problem
                  : `${clip.name}\n${clip.width}×${clip.height} ${clip.codec}\nClick for in/out points; drag onto a cell`) +
                (clip.proxyProblem ? `\nNo proxy: ${clip.proxyProblem}` : ''),
              ondragstart: dragSource({ kind: 'clip', id: clip.id }),
              onclick: (event) => !problem && !event.target.closest('button') && this.inspectClip(clip.id),
            },
            thumb,
            el('span.name', {}, clip.name),
            el(
              'span.meta',
              {},
              clip.status === 'probing'
                ? '…'
                : problem
                  ? `✕ ${(clip.codecLabel || "can't play").replace(/ \(.*\)$/, '')}`
                  : `${Media.proxyFor(clip) ? `${Media.proxyFor(clip).height}p ` : ''}${
                      trimmed.trimmed ? '[ ] ' : ''
                    }${fmtTime(trimmed.duration, 1)}`
            ),
            problem
              ? null
              : el(
                  `button.star${mark && mark.fav ? '.on' : ''}`,
                  {
                    type: 'button',
                    title: 'Favourite: favourites can fill cells (★ Favourites) and feed swaps',
                    onclick: () => this.toggleFavourite(clip.id),
                  },
                  mark && mark.fav ? '★' : '☆'
                ),
            this.removeButton('Remove this clip from the library (the file stays on your computer)', () =>
              this.removeClips([clip.id], `"${clip.name}"`)
            )
          )
        );
      }
    }
  },

  /* stars and lengths in the library rows, changed in place (a rebuild would swallow a click in progress) */
  refreshMarks() {
    const marks = Project.data.clipMarks;
    for (const row of document.querySelectorAll('#library-list .clip[data-clip]')) {
      const clip = Media.clip(row.dataset.clip);
      if (!clip || clip.status !== 'ready') continue;
      const mark = marks[clip.id];
      const star = row.querySelector('button.star');
      if (star) {
        star.textContent = mark && mark.fav ? '★' : '☆';
        star.classList.toggle('on', !!(mark && mark.fav));
      }
      const trimmed = Media.trimmed(clip);
      const proxy = Media.proxyFor(clip);
      row.querySelector('.meta').textContent = `${proxy ? `${proxy.height}p ` : ''}${
        trimmed.trimmed ? '[ ] ' : ''
      }${fmtTime(trimmed.duration, 1)}`;
    }
  },

  refreshUndo() {
    this.undoButton.disabled = !Project.history.past.length;
    this.redoButton.disabled = !Project.history.future.length;
  },

  /* ── removing from the libraries (the files on the computer are never touched) ── */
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

  /* ask first when cells or settings use it; → whether to go ahead */
  confirmRemoval(what, usage) {
    if (Exporter.running) return false;
    if (!usage.cells && !usage.settings) return true;
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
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

  removeLibraryFolder(folder) {
    const gone = new Set(folder.clipIds);
    const usage = Library.usage(
      (source) =>
        (source.kind === 'folder' && source.id === folder.id) ||
        (source.kind === 'clip' && gone.has(source.id)),
      [folder.id]
    );
    const what = `the folder "${folder.name}" (${folder.clipIds.length} clip${folder.clipIds.length === 1 ? '' : 's'})`;
    if (!this.confirmRemoval(what, usage)) return;
    if (gone.has(this.inspecting)) this.closeInspector();
    this.openFolders.delete(folder.id);
    Library.removeFolder(folder.id);
  },

  removeImages(ids, what, folderId = null) {
    const gone = new Set(ids);
    const usage = Library.usage(
      (source) =>
        (source.kind === 'image' && gone.has(source.id)) ||
        (source.kind === 'images' && source.id === folderId)
    );
    if (!this.confirmRemoval(what, usage)) return;
    if (folderId) this.openImageFolders.delete(folderId);
    Images.remove(ids);
  },

  closeInspector() {
    this.inspecting = null;
    if (this.inspector) {
      const video = this.inspector.video;
      video.pause();
      video.removeAttribute('src');
      video.load();
      this.inspector = null;
    }
    this.refreshInspector();
  },

  /* ── the clip inspector: in/out points and favourite for the clip clicked in the library ── */
  inspecting: null,
  inspectClip(id) {
    this.inspecting = this.inspecting === id ? null : id;
    for (const row of document.querySelectorAll('#library-list .clip[data-clip]'))
      row.classList.toggle('inspecting', row.dataset.clip === this.inspecting);
    this.refreshInspector();
  },

  marks(id) {
    const marks = Project.data.clipMarks;
    return marks[id] || (marks[id] = { in: 0, out: 0, fav: false });
  },

  /* drop marks that say nothing, so the project stays small */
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
    let ui = this.inspector;
    if (!ui || ui.id !== clip.id) {
      box.textContent = '';
      const set = (change) => {
        change(this.marks(clip.id));
        this.tidyMarks(clip.id);
        Project.changed('marks');
      };
      const video = el('video', { src: Library.clipUrl(clip), controls: true, muted: true, preload: 'auto' });
      video.muted = true;
      ui = this.inspector = {
        id: clip.id,
        video,
        in: this.number({ min: 0, step: 0.01 }, (value) =>
          set((m) => (m.in = clamp(value || 0, 0, clip.duration)))
        ),
        out: this.number({ min: 0, step: 0.01 }, (value) =>
          set((m) => (m.out = value > 0 ? clamp(value, 0, clip.duration) : 0))
        ),
        fav: this.button('☆', () => this.toggleFavourite(clip.id), '.small'),
        length: el('span.unit'),
      };
      // play between the in and out points
      video.addEventListener('timeupdate', () => {
        const mark = Project.data.clipMarks[clip.id];
        if (mark && mark.out > 0 && video.currentTime >= mark.out) video.currentTime = mark.in || 0;
      });
      box.append(
        el(
          'div.inspector-head',
          {},
          el('span.name', {}, clip.name),
          ui.fav,
          this.button('×', () => this.inspectClip(clip.id), '.small.quiet')
        ),
        video,
        this.row(
          'In',
          ui.in,
          this.button('Set', () => set((m) => (m.in = Math.round(video.currentTime * 100) / 100)), '.small')
        ),
        this.row(
          'Out',
          ui.out,
          this.button('Set', () => set((m) => (m.out = Math.round(video.currentTime * 100) / 100)), '.small')
        ),
        el(
          'div.buttons',
          {},
          ui.length,
          this.button('Clear in/out', () => set((m) => Object.assign(m, { in: 0, out: 0 })), '.small.quiet')
        )
      );
    }
    const mark = Project.data.clipMarks[clip.id] || { in: 0, out: 0, fav: false };
    if (document.activeElement !== ui.in) ui.in.value = mark.in || 0;
    if (document.activeElement !== ui.out) ui.out.value = mark.out > 0 ? mark.out : '';
    ui.out.placeholder = fmtTime(clip.duration, 2);
    ui.fav.textContent = mark.fav ? '★' : '☆';
    ui.fav.classList.toggle('on', !!mark.fav);
    const trimmed = Media.trimmed(clip);
    ui.length.textContent = `plays ${fmtTime(trimmed.duration, 2)} of ${fmtTime(clip.duration, 2)}`;
  },

  /* ── Logos & images library ── */
  buildImages() {
    const input = (directory) =>
      el('input', {
        type: 'file',
        hidden: true,
        multiple: true,
        webkitdirectory: directory,
        accept: directory ? undefined : IMAGE_EXTENSIONS.map((extension) => '.' + extension).join(','),
        onchange: (event) => {
          Images.add(Library.fromInput(event.target.files));
          event.target.value = '';
        },
      });
    const folderInput = input(true);
    const fileInput = input(false);
    $('#image-actions').append(
      folderInput,
      fileInput,
      this.button('Add folder', () => folderInput.click()),
      this.button('Add files', () => fileInput.click())
    );
  },

  openImageFolders: new Set(),

  refreshImages() {
    const list = $('#image-list');
    list.textContent = '';
    const { ready, failed, total } = Images.counts();
    $('#image-status').textContent = total
      ? `${ready} image${ready === 1 ? '' : 's'}${failed ? ` · ${failed} can't load` : ''}`
      : 'No logos yet. Add a folder of PNG / SVG.';
    const drag = (source) => (event) => {
      event.dataTransfer.setData('application/x-videoarray', JSON.stringify(source));
      event.dataTransfer.effectAllowed = 'copy';
    };
    for (const folder of Images.folderList()) {
      const open = this.openImageFolders.has(folder.id);
      list.append(
        el(
          'div.folder',
          {
            draggable: true,
            title: `${folder.id}\nDrag onto a cell to make it an image cell`,
            ondragstart: drag({ kind: 'images', id: folder.id }),
            onclick: () => {
              open ? this.openImageFolders.delete(folder.id) : this.openImageFolders.add(folder.id);
              this.refreshImages();
            },
          },
          el('span.twisty', {}, open ? '▾' : '▸'),
          el('span.name', {}, folder.name),
          el('span.meta', {}, String(folder.imageIds.length)),
          this.removeButton('Remove this folder from the library (the files stay on your computer)', () =>
            this.removeImages(
              folder.imageIds,
              `the folder "${folder.name}" (${folder.imageIds.length} images)`,
              folder.id
            )
          )
        )
      );
      if (!open) continue;
      for (const id of folder.imageIds) {
        const image = Images.image(id);
        const bad = image.status === 'error';
        list.append(
          el(
            `div.clip.image-row${bad ? '.bad' : ''}`,
            {
              draggable: !bad,
              title: bad ? image.problem : `${image.name}\n${image.width}×${image.height}`,
              ondragstart: drag({ kind: 'image', id }),
            },
            image.url && !bad ? el('img.thumb', { src: image.url, alt: '' }) : el('span.thumb'),
            el('span.name', {}, image.name),
            el('span.meta', {}, image.status === 'loading' ? '…' : bad ? "can't load" : ''),
            this.removeButton('Remove this image from the library (the file stays on your computer)', () =>
              this.removeImages([id], `"${image.name}"`)
            )
          )
        );
      }
    }
  },

  /* ── Audio ── */
  buildAudio() {
    const set = (change, what = 'audio') => {
      change(Project.data.audio);
      if (what === 'beats') Schedule.mediaChanged();
      Project.changed('audio');
    };
    const fileInput = el('input', {
      type: 'file',
      hidden: true,
      accept: 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus,.webm',
      onchange: async (event) => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        this.audioMessage('Reading the track…');
        try {
          await Sound.loadFile(file);
          this.audioMessage('');
        } catch (error) {
          this.audioMessage(`Couldn't read that file: ${error.message}`, true);
        }
      },
    });
    const A = (this.audioUi = {
      on: el('input', { type: 'checkbox', onchange: (event) => set((x) => (x.on = event.target.checked)) }),
      track: el('div.note.track'),
      load: this.button('Load track', () => fileInput.click()),
      clear: this.button('Remove', () => Sound.clear(), '.small.quiet'),
      device: el('select', { id: 'audio-device' }),
      open: this.button('Listen', () => this.openInput()),
      close: this.button('Stop', () => Sound.closeInput(), '.small'),
      record: this.button('● Record', () => Sound.startRecording()),
      stop: this.button('■ Stop recording', async () => {
        this.audioMessage('Analysing the recording…');
        try {
          await Sound.stopRecording();
          this.audioMessage('');
        } catch (error) {
          this.audioMessage(`Recording failed: ${error.message}`, true);
        }
      }),
      live: el('input', {
        type: 'checkbox',
        onchange: (event) => {
          if (Sound.live) Sound.live.react = event.target.checked;
          Bus.emit('sound');
        },
      }),
      offset: this.number({ step: 0.01 }, (value) => set((x) => (x.offset = value || 0), 'beats')),
      volume: this.amount((value) => set((x) => (x.volume = value))),
      monitor: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.monitor = event.target.checked)),
      }),
      export: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.export = event.target.checked)),
      }),
      beatSource: this.select(
        [
          ['grid', 'Steady (BPM)'],
          ['hits', 'Detected hits'],
        ],
        (value) => set((x) => (x.beatSource = value), 'beats')
      ),
      bpm: this.number({ min: 0, max: 400, step: 0.1 }, (value) =>
        set((x) => (x.bpm = clamp(value || 0, 0, 400)), 'beats')
      ),
      sensitivity: this.amount((value) => set((x) => (x.sensitivity = value), 'beats')),
      spread: this.select(
        [
          ['all', 'All cells'],
          ['one', 'One cell per beat'],
        ],
        (value) => set((x) => (x.spread = value))
      ),
      flashColour: el('input', {
        type: 'color',
        oninput: (event) => set((x) => (x.flashColour = event.target.value)),
      }),
      meter: el('pre.meter'),
      message: el('div.note'),
      react: {},
    });
    const reactRows = Object.entries(REACT_TARGETS).map(([name, label]) => {
      const input = this.select(Object.entries(AUDIO_INPUTS), (value) =>
        set((x) => (x.react[name].input = value))
      );
      const amount = this.amount((value) => set((x) => (x.react[name].amount = value)));
      A.react[name] = { input, amount };
      input.classList.add('react-input');
      return this.row(label, input, amount, amount.readout);
    });
    A.body = el(
      'div',
      {},
      el('div.buttons', {}, fileInput, A.load, A.clear),
      A.track,
      this.row('Input', A.device),
      el('div.buttons', {}, A.open, A.record, A.stop, A.close),
      this.check(
        A.live,
        'React to live input',
        'The preview reacts to what the input hears right now. Renders use the loaded or recorded track: record first to render it.'
      ),
      A.meter,
      this.row('Offset', A.offset, el('span.unit', {}, 's into the track')),
      this.row('Volume', A.volume, A.volume.readout),
      el(
        'div.blend-grid',
        {},
        el('label.check', {}, A.monitor, el('span', {}, 'Play in preview')),
        el('label.check', {}, A.export, el('span', {}, 'Put in render'))
      ),
      this.row('Beats', A.beatSource),
      (A.bpmRow = this.row('BPM', A.bpm, (A.bpmNote = el('span.unit')))),
      (A.sensitivityRow = this.row('Sensitivity', A.sensitivity, A.sensitivity.readout)),
      el(
        'div.blend-head',
        {},
        'Reactions',
        this.info(
          'What the picture does with the sound. Each reaction follows one input: Beat (a pulse on every beat), Bass, Mid, High or Level, scaled by its amount.\n\nSwaps can also land on the beat (Swaps → Swap: On the beat), and logos can flash on it (Logos → Timing).'
        )
      ),
      ...reactRows,
      this.row('Cells', A.spread, A.flashColour),
      A.message
    );
    $('#audio').append(this.check(A.on, 'Use sound'), A.body);
    Bus.on('sound', () => this.refreshAudio());
    Bus.on('tick', () => this.refreshMeter());
    navigator.mediaDevices &&
      navigator.mediaDevices.addEventListener &&
      navigator.mediaDevices.addEventListener('devicechange', () => this.refreshDevices());
    this.refreshDevices();
  },

  async refreshDevices() {
    const select = this.audioUi.device;
    const keep = select.value;
    const inputs = await Sound.inputs();
    select.textContent = '';
    select.append(el('option', { value: '' }, 'Default microphone'));
    for (const device of inputs) {
      if (!device.deviceId || device.deviceId === 'default') continue;
      select.append(el('option', { value: device.deviceId }, device.label || 'Input'));
    }
    select.append(el('option', { value: 'screen' }, 'Tab or screen sound…'));
    if ([...select.options].some((option) => option.value === keep)) select.value = keep;
  },

  async openInput() {
    this.audioMessage('');
    try {
      await Sound.openInput(this.audioUi.device.value);
      this.refreshDevices(); // labels appear once the browser has permission
    } catch (error) {
      this.audioMessage(
        error && error.name === 'NotAllowedError'
          ? 'The browser was refused access to the input.'
          : `Couldn't open the input: ${error.message}`,
        true
      );
    }
  },

  audioMessage(text, error = false) {
    const message = this.audioUi.message;
    message.textContent = text;
    message.classList.toggle('error', error);
  },

  refreshAudio() {
    const audio = Project.data.audio;
    const A = this.audioUi;
    A.on.checked = audio.on;
    A.track.classList.toggle('error', !Sound.buffer && !!audio.name);
    A.track.textContent =
      Sound.buffer && Sound.analysis
        ? `${Sound.name} · ${fmtTime(Sound.buffer.duration, 0)} · ${Sound.analysis.bpm} BPM`
        : audio.name
          ? `${audio.name} isn't loaded: load it again`
          : 'No track. Load one, or record an input.';
    A.clear.hidden = !Sound.buffer;
    const live = Sound.live;
    A.open.hidden = !!live;
    A.close.hidden = !live || live.recording;
    A.record.hidden = !live || live.recording;
    A.stop.hidden = !live || !live.recording;
    A.device.disabled = !!live;
    A.live.checked = !!(live && live.react);
    A.live.disabled = !live;
    if (document.activeElement !== A.offset) A.offset.value = audio.offset;
    A.volume.show(audio.volume);
    A.monitor.checked = audio.monitor;
    A.export.checked = audio.export;
    A.beatSource.value = audio.beatSource;
    if (document.activeElement !== A.bpm) A.bpm.value = audio.bpm;
    A.bpmNote.textContent =
      audio.bpm > 0 ? '' : Sound.analysis ? `0 = detected (${Sound.analysis.bpm})` : '0 = detected';
    A.bpmRow.hidden = audio.beatSource !== 'grid';
    A.sensitivity.show(audio.sensitivity);
    for (const [name, { input, amount }] of Object.entries(A.react)) {
      input.value = audio.react[name].input;
      amount.show(audio.react[name].amount);
    }
    A.spread.value = audio.spread;
    A.flashColour.value = audio.flashColour;
    A.body.classList.toggle('dimmed', !audio.on);
    this.refreshMeter();
  },

  /* a small text level meter: what the reactions see right now */
  refreshMeter() {
    const A = this.audioUi;
    if (!A) return;
    const values = Project.data.audio.on || Sound.live ? Sound.values(Project.data, Clock.time) : null;
    A.meter.hidden = !values;
    if (!values) return;
    const bar = (value) => '█'.repeat(Math.round(value * 8)).padEnd(8, '·');
    A.meter.textContent = `B ${bar(values.bass)} M ${bar(values.mid)} H ${bar(values.high)} ${
      values.beat > 0.5 ? '●' : '○'
    }`;
  },

  /* ── Logos ── */
  buildLogos() {
    const set = (change) => {
      change(Project.data.logos);
      Project.changed('logos');
    };
    const L = (this.logoUi = {
      on: el('input', { type: 'checkbox', onchange: (event) => set((x) => (x.on = event.target.checked)) }),
      source: el('select', {
        id: 'logo-source',
        onchange: (event) => {
          const value = event.target.value;
          const colon = value.indexOf(':');
          set((x) => (x.source = value ? { kind: value.slice(0, colon), id: value.slice(colon + 1) } : null));
        },
      }),
      scope: this.select(
        [
          ['all', 'Every cell'],
          ['chosen', 'Chosen cells'],
          ['frame', 'Whole frame'],
        ],
        (value) => set((x) => (x.scope = value))
      ),
      position: el('span.positions'),
      size: this.amount((value) => set((x) => (x.size = Math.max(0.02, value)))),
      margin: this.amount((value) => set((x) => (x.margin = value * 0.3))),
      opacity: this.amount((value) => set((x) => (x.opacity = value))),
      colour: this.select(
        [
          ['original', 'Original'],
          ['white', 'White'],
          ['black', 'Black'],
          ['tint', 'Tint'],
        ],
        (value) => set((x) => (x.colour = value))
      ),
      tint: el('input', { type: 'color', oninput: (event) => set((x) => (x.tint = event.target.value)) }),
      blend: this.select(
        [
          ['crossfade', 'Normal'],
          ['screen', 'Screen'],
          ['add', 'Add'],
          ['multiply', 'Multiply'],
          ['overlay', 'Overlay'],
          ['difference', 'Difference'],
        ],
        (value) => set((x) => (x.blend = value))
      ),
      layer: this.select(
        [
          ['over', 'Over textures'],
          ['under', 'Under textures'],
        ],
        (value) => set((x) => (x.layer = value))
      ),
      timing: this.select(
        [
          ['always', 'Always'],
          ['interval', 'At intervals'],
          ['swaps', 'When cells swap'],
          ['beats', 'On the beat'],
        ],
        (value) => set((x) => (x.timing = value))
      ),
      every: this.number({ min: 0.25, max: 600, step: 0.25 }, (value) =>
        set((x) => (x.every = clamp(value || 6, 0.25, 600)))
      ),
      hold: this.number({ min: 0.05, max: 600, step: 0.05 }, (value) =>
        set((x) => (x.hold = clamp(value || 2.5, 0.05, 600)))
      ),
      fade: this.number({ min: 0, max: 10, step: 0.05 }, (value) =>
        set((x) => (x.fade = clamp(value || 0, 0, 10)))
      ),
      entrance: this.select(
        [
          ['fade', 'Fade'],
          ['glitch', 'Glitch'],
          ['crt', 'CRT on'],
          ['cut', 'Cut'],
        ],
        (value) => set((x) => (x.entrance = value))
      ),
      cycle: this.select(
        [
          ['same', 'Same everywhere'],
          ['sequence', 'Cell by cell'],
          ['random', 'Random'],
        ],
        (value) => set((x) => (x.cycle = value))
      ),
    });
    L.positionButtons = {};
    for (const key of Object.keys(LOGO_POSITIONS)) {
      const button = el('button.pos', {
        type: 'button',
        title: key,
        onclick: () => set((x) => (x.position = key)),
      });
      L.positionButtons[key] = button;
      L.position.append(button);
    }
    L.body = el(
      'div',
      {},
      this.row('Logo', L.source),
      this.row('On', L.scope),
      this.row('Position', L.position, el('span.unit', {}, 'margin'), L.margin),
      this.row('Size', L.size, L.size.readout),
      this.row('Opacity', L.opacity, L.opacity.readout),
      this.row('Colour', L.colour, L.tint),
      this.row('Blend', L.blend),
      this.row('Layer', L.layer),
      this.row('Timing', L.timing),
      (L.everyRow = this.row('Every', L.every, el('span.unit', {}, 's'))),
      (L.holdRow = this.row('Show for', L.hold, el('span.unit', {}, 's'))),
      this.row('Fade', L.fade, el('span.unit', {}, 's'), L.entrance),
      (L.cycleRow = this.row('Folder', L.cycle)),
      el(
        'div.buttons',
        {},
        this.button('Reroll', () => set((x) => (x.seed = Math.floor(Math.random() * 1e9))), '.small')
      ),
      (L.note = el('div.note'))
    );
    $('#logos').append(this.check(L.on, 'Show logos'), L.body);
  },

  refreshLogos() {
    const logos = Project.data.logos;
    const L = this.logoUi;
    L.on.checked = logos.on;
    const key = logos.source ? `${logos.source.kind}:${logos.source.id}` : '';
    const optionKey = `${Images.version}|${Images.images.size}|${key}`;
    if (L.source.dataset.options !== optionKey) {
      L.source.dataset.options = optionKey;
      L.source.textContent = '';
      L.source.append(el('option', { value: '' }, '— pick a logo —'));
      for (const folder of Images.folderList()) {
        const group = el('optgroup', { label: folder.id });
        group.append(
          el('option', { value: `images:${folder.id}` }, `All of ${folder.name} (${folder.imageIds.length})`)
        );
        for (const id of folder.imageIds)
          group.append(el('option', { value: `image:${id}` }, Images.image(id).name));
        L.source.append(group);
      }
      if (key && ![...L.source.options].some((option) => option.value === key))
        L.source.append(el('option', { value: key }, `${Media.sourceName(logos.source)} (not loaded)`));
    }
    L.source.value = key;
    L.scope.value = logos.scope;
    for (const [position, button] of Object.entries(L.positionButtons))
      button.classList.toggle('on', position === logos.position);
    L.size.show(logos.size);
    L.margin.show(logos.margin / 0.3);
    L.opacity.show(logos.opacity);
    L.colour.value = logos.colour;
    L.tint.value = logos.tint;
    L.tint.hidden = logos.colour !== 'tint';
    L.blend.value = logos.blend;
    L.layer.value = logos.layer;
    L.timing.value = logos.timing;
    L.every.value = logos.every;
    L.hold.value = logos.hold;
    L.fade.value = logos.fade;
    L.entrance.value = logos.entrance;
    L.cycle.value = logos.cycle;
    const folder = logos.source && logos.source.kind === 'images';
    L.everyRow.hidden = !(logos.timing === 'interval' || (logos.timing === 'always' && folder));
    L.holdRow.hidden = logos.timing === 'always';
    L.cycleRow.hidden = !folder;
    L.body.classList.toggle('dimmed', !logos.on);
    const chosen = Project.data.cells.filter((cell) => cell.logo === 'on').length;
    const missing = logos.on && !Images.listFor(logos.source).length;
    L.note.classList.toggle('error', missing);
    L.note.textContent = missing
      ? 'Pick a logo (add some under Logos & images)'
      : logos.on && logos.scope === 'chosen'
        ? `${chosen} cell${chosen === 1 ? '' : 's'} chosen (Cell group → Logo: On)`
        : logos.on && logos.timing === 'swaps' && !Project.data.cells.some((cell) => Schedule.swapsOn(cell))
          ? 'No cells swap: turn on swaps'
          : '';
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

    const transitionSelect = $('#transition-folder');
    transitionSelect.textContent = '';
    transitionSelect.append(el('option', { value: '' }, '— pick a folder —'));
    for (const folder of folders)
      transitionSelect.append(el('option', { value: folder.id }, `${folder.id} (${folder.clipIds.length})`));
    const chosen = Project.data.swaps.transitionFolder;
    if (chosen && !Media.folder(chosen))
      transitionSelect.append(el('option', { value: chosen }, `${chosen} (not loaded)`));
    transitionSelect.value = chosen;

    const sourceSelect = $('#cell-source');
    sourceSelect.textContent = '';
    sourceSelect.append(el('option', { value: '' }, '— empty —'));
    const folderGroup = el('optgroup', { label: 'Folders (play every clip)' });
    folderGroup.append(el('option', { value: 'favourites:★' }, '★ Favourites'));
    for (const folder of folders)
      folderGroup.append(el('option', { value: `folder:${folder.id}` }, folder.id));
    sourceSelect.append(folderGroup);
    for (const folder of folders) {
      const group = el('optgroup', { label: folder.id });
      for (const id of folder.clipIds)
        group.append(el('option', { value: `clip:${id}` }, Media.clip(id).name));
      sourceSelect.append(group);
    }
    for (const folder of Images.folderList()) {
      const group = el('optgroup', { label: `Images: ${folder.id}` });
      group.append(el('option', { value: `images:${folder.id}` }, `All of ${folder.name} (cycles)`));
      for (const id of folder.imageIds)
        group.append(el('option', { value: `image:${id}` }, Images.image(id).name));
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
          ['both', 'End or random'],
          ['end', 'Clip end'],
          ['random', 'Random times'],
          ['beats', 'On the beat'],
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
          ['cell', "Cell's folder"],
          ['library', 'Whole library'],
          ['favourites', 'Favourites ★'],
        ],
        (value) => set((x) => (x.pool = value))
      ),
      inPoint: this.select(
        [
          ['random', 'Random point'],
          ['start', 'Clip start'],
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
      clipFolder: el('select', {
        id: 'transition-folder',
        onchange: (event) => set((x) => (x.transitionFolder = event.target.value)),
      }),
      clipBlend: this.select(
        [
          ['screen', 'Screen'],
          ['add', 'Add'],
          ['overlay', 'Overlay'],
          ['crossfade', 'Normal'],
        ],
        (value) => set((x) => (x.transitionBlend = value))
      ),
      note: el('div.note'),
    });
    const blendBox = el('div.blend-grid');
    const tvBox = el('div.blend-grid');
    const choices = [
      ...Object.entries(BLEND_MODES).map(([mode, [label]]) => [mode, label, blendBox]),
      ...Object.entries(TRANSITIONS).map(([mode, [label]]) => [mode, label, tvBox]),
      ['clip', 'Transition clips', tvBox],
    ];
    for (const [mode, label, grid] of choices) {
      const box = el('input', {
        type: 'checkbox',
        onchange: () =>
          set((x) => {
            const chosen = choices.map(([name]) => name).filter((name) => s.blends[name].checked);
            x.blends = chosen.length ? chosen : ['crossfade'];
          }),
      });
      s.blends[mode] = box;
      grid.append(el('label.check', {}, box, el('span', {}, label)));
    }
    s.clipBox = el('div', {}, this.row('Clip folder', s.clipFolder), this.row('Clips drawn', s.clipBlend));
    s.everyRow = this.row('Every', s.every, el('span.unit', {}, 's ±'), s.jitter);
    s.everyBeats = this.number({ min: 1, max: 64, step: 1 }, (value) =>
      set((x) => (x.everyBeats = clamp(Math.round(value) || 4, 1, 64)))
    );
    s.beatsRow = this.row(
      'Every',
      s.everyBeats,
      el('span.unit', {}, 'beats'),
      this.info(
        'Needs a track (Audio section). Raise the jitter on Random times to vary it: each gap may halve or double.'
      )
    );
    s.togetherRow = this.check(s.together, 'All cells swap together');
    s.body = el(
      'div',
      {},
      this.row('Swap', s.when),
      s.everyRow,
      s.beatsRow,
      this.row('From', s.pool),
      this.row('In point', s.inPoint),
      this.row('Speed', s.speedMin, el('span.times', {}, 'to'), s.speedMax, el('span.unit', {}, '×')),
      this.row('Blend', s.transition, el('span.unit', {}, 's')),
      el(
        'div.blend-head',
        {},
        'Blends',
        this.info(
          'One of the ticked blends is picked at random for each swap.\n\nEvery mode except crossfade mixes the two clips over the first half of the blend, then fades to the clean new clip.'
        )
      ),
      blendBox,
      el(
        'div.blend-head',
        {},
        'TV transitions',
        this.info(
          'Generated old-TV transitions, picked at random like the blends:\n\nStatic burst: snow over the cut.\nChannel change: the picture loses sync, snow, then the new channel rolls in with a green CH number.\nCRT off / on: the picture collapses to a line and a dot, then opens up again.\nVHS glitch: tearing and colour ghosts.\nVertical roll: the picture rolls up into the next one.\n\nTransition clips: your own clips (static, glitches, light leaks…) from a library folder, played over a cut. Each lasts as long as its clip, up to 4 s. Clips on black work best with Screen or Add.'
        )
      ),
      tvBox,
      s.clipBox,
      this.check(
        s.freeze,
        'Freeze outgoing clip',
        'The old clip stops on its last frame while the new one blends over it.'
      ),
      s.togetherRow,
      el(
        'div.buttons',
        {},
        this.button('Reroll', () => set((x) => (x.seed = Math.floor(Math.random() * 1e9))), '.small')
      ),
      s.note
    );
    $('#swaps').append(this.check(s.on, 'Random swaps in every cell'), s.body);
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
    s.clipBox.hidden = !x.blends.includes('clip');
    s.clipFolder.value = x.transitionFolder;
    s.clipBlend.value = x.transitionBlend;
    s.clipFolder.classList.toggle('error', x.blends.includes('clip') && !Media.folder(x.transitionFolder));
    s.everyRow.hidden = x.when === 'end' || x.when === 'beats';
    s.beatsRow.hidden = x.when !== 'beats';
    s.everyBeats.value = x.everyBeats;
    s.togetherRow.hidden = x.when !== 'random';
    const forced = Project.data.cells.filter((cell) => cell.swaps === 'on').length;
    s.body.classList.toggle('dimmed', !x.on && !forced);
    s.note.textContent = x.on
      ? ''
      : forced
        ? `Off for the grid · on in ${forced} cell${forced === 1 ? '' : 's'}`
        : '';
  },

  /* ── Look: filter and textures ── */
  buildLook() {
    const set = (change) => {
      change(Project.data.look);
      Project.changed('look');
    };
    const l = (this.look = {
      filter: this.select(
        Object.entries(FILTERS).map(([value, [label]]) => [value, label]),
        (value) => set((x) => (x.filter = value))
      ),
      grain: this.amount((value) => set((x) => (x.grain = value))),
      dust: this.amount((value) => set((x) => (x.dust = value))),
      scanlines: this.amount((value) => set((x) => (x.scanlines = value))),
      vhs: this.amount((value) => set((x) => (x.vhs = value))),
    });
    $('#look').append(
      this.row('Filter', l.filter),
      this.row('Grain', l.grain, l.grain.readout),
      this.row('Dust', l.dust, l.dust.readout),
      this.row('Scanlines', l.scanlines, l.scanlines.readout),
      this.row('VHS', l.vhs, l.vhs.readout),
      el(
        'div.buttons',
        {},
        this.button('Reroll noise', () => set((x) => (x.seed = Math.floor(Math.random() * 1e9))), '.small')
      )
    );
  },

  /* ── Scenes and the timeline ── */
  buildScenes() {
    const save = (what = 'scenes') => Project.changed(what);
    const S = (this.scenesUi = {
      list: el('div.scene-list'),
      timeline: el('div.scene-list'),
      on: el('input', {
        type: 'checkbox',
        onchange: (event) => {
          Project.data.timeline.on = event.target.checked;
          save();
        },
      }),
      transition: this.select(Object.entries(SCENE_TRANSITIONS), (value) => {
        Project.data.timeline.transition = value;
        save();
      }),
      length: this.number({ min: 0, max: 10, step: 0.1 }, (value) => {
        Project.data.timeline.length = clamp(value || 0, 0, 10);
        save();
      }),
      total: el('span.unit'),
      now: el('div.note'),
      note: el('div.note'),
    });
    S.body = el(
      'div',
      {},
      el('div.blend-head', {}, 'Timeline'),
      S.timeline,
      el(
        'div.buttons',
        {},
        this.button(
          '+ Add',
          () => {
            const scenes = Project.data.scenes;
            if (!scenes.length) return;
            const items = Project.data.timeline.items;
            const last = items[items.length - 1];
            const next = last
              ? scenes[(scenes.findIndex((s) => s.id === last.scene) + 1) % scenes.length]
              : scenes[0];
            items.push({ scene: next.id, length: last ? last.length : 10 });
            save();
          },
          '.small'
        ),
        this.button(
          'Fit render length',
          () => {
            const total = Scenes.total(Project.data);
            if (total > 0) {
              Project.data.exportDuration = Math.round(total * 100) / 100;
              save('export');
            }
          },
          '.small'
        )
      ),
      this.check(S.on, 'Play the timeline'),
      this.row('Change', S.transition),
      this.row('Over', S.length, el('span.unit', {}, 's'), S.total),
      S.now,
      S.note
    );
    $('#scenes').append(
      S.list,
      el(
        'div.buttons',
        {},
        this.button('Save as scene', () => {
          const scenes = Project.data.scenes;
          const name = `Scene ${scenes.length + 1}`;
          scenes.push({
            id: `s${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`,
            name,
            data: Scenes.snapshot(Project.data),
          });
          save();
        })
      ),
      S.body
    );
    Bus.on('tick', () => this.refreshSceneNow());
  },

  /* the working setup becomes `scene` (and the timeline stops, so what you edit is what you see) */
  loadScene(scene) {
    const project = Project.data;
    Object.assign(project, JSON.parse(JSON.stringify(scene.data)));
    project.timeline.on = false;
    Project.resizeCells(project);
    Preview.selected = new Set([0]);
    Project.changed('all');
  },

  refreshScenes() {
    const S = this.scenesUi;
    const project = Project.data;
    const scenes = project.scenes;
    const timeline = project.timeline;
    S.list.textContent = '';
    scenes.forEach((scene, index) => {
      const name = el('input', {
        type: 'text',
        value: scene.name,
        spellcheck: false,
        maxLength: 40,
        onchange: (event) => {
          scene.name = event.target.value.trim() || `Scene ${index + 1}`;
          Project.changed('scenes');
        },
      });
      S.list.append(
        el(
          'div.scene-row',
          {},
          el('span.scene-grid', {}, `${scene.data.cols}×${scene.data.rows}`),
          name,
          this.button('Load', () => this.loadScene(scene), '.small'),
          this.button(
            'Update',
            () => {
              scene.data = Scenes.snapshot(project);
              Project.changed('scenes');
            },
            '.small'
          ),
          this.button(
            '×',
            () => {
              if (!confirm(`Delete ${scene.name}?`)) return;
              scenes.splice(index, 1);
              timeline.items = timeline.items.filter((item) => item.scene !== scene.id);
              Project.changed('scenes');
            },
            '.small.quiet'
          )
        )
      );
    });
    if (!scenes.length)
      S.list.append(el('div.note', {}, 'No scenes yet. Set up the grid, then save it as a scene.'));
    S.body.hidden = !scenes.length;

    S.timeline.textContent = '';
    timeline.items.forEach((item, index) => {
      const move = (by) => {
        const items = timeline.items;
        const to = index + by;
        if (to < 0 || to >= items.length) return;
        [items[index], items[to]] = [items[to], items[index]];
        Project.changed('scenes');
      };
      const pick = this.select(
        scenes.map((scene) => [scene.id, scene.name]),
        (value) => {
          item.scene = value;
          Project.changed('scenes');
        }
      );
      pick.value = item.scene;
      const length = this.number({ min: 0.1, max: 3600, step: 0.1 }, (value) => {
        item.length = clamp(value || 1, 0.1, 3600);
        Project.changed('scenes');
      });
      length.value = item.length;
      S.timeline.append(
        el(
          'div.scene-row',
          {},
          el('span.scene-grid', {}, `${index + 1}.`),
          pick,
          length,
          el('span.unit', {}, 's'),
          this.button('↑', () => move(-1), '.small.quiet'),
          this.button('↓', () => move(1), '.small.quiet'),
          this.button(
            '×',
            () => {
              timeline.items.splice(index, 1);
              Project.changed('scenes');
            },
            '.small.quiet'
          )
        )
      );
    });
    S.on.checked = timeline.on;
    S.on.disabled = !Scenes.items(project).length;
    S.transition.value = timeline.transition;
    if (document.activeElement !== S.length) S.length.value = timeline.length;
    const total = Scenes.total(project);
    S.total.textContent = total ? `· total ${fmtTime(total)}` : '';
    S.note.textContent = Scenes.on(project)
      ? 'The preview plays the timeline. Load a scene (or turn this off) to edit.'
      : '';
    S.note.hidden = !Scenes.on(project);
    this.refreshSceneNow();
  },

  refreshSceneNow() {
    const S = this.scenesUi;
    if (!S) return;
    const project = Project.data;
    const span = Scenes.on(project) ? Scenes.span(project, Clock.time) : null;
    S.now.hidden = !span;
    if (!span) return;
    const shown = Scenes.at(project, Clock.time);
    S.now.textContent = `▶ ${span.index + 1}. ${shown.sceneName} · ${fmtTime(Clock.time - span.start)} / ${fmtTime(
      span.end - span.start
    )}`;
  },

  /* ── Mosh: trails and events ── */
  buildMosh() {
    const set = (change) => {
      change(Project.data.mosh);
      Project.changed('mosh');
    };
    const m = (this.moshUi = {
      on: el('input', { type: 'checkbox', onchange: (event) => set((x) => (x.on = event.target.checked)) }),
      trails: this.amount((value) => set((x) => (x.trails = Math.min(0.97, value)))),
      trailBlend: this.select(
        Object.entries(TRAIL_BLENDS).map(([value, [label]]) => [value, label]),
        (value) => set((x) => (x.trailBlend = value))
      ),
      events: {},
      chance: this.amount((value) => set((x) => (x.chance = value))),
      trigger: this.select(
        [
          ['time', 'Every N seconds'],
          ['beats', 'Every N beats'],
        ],
        (value) => set((x) => (x.trigger = value))
      ),
      every: this.number({ min: 0.1, max: 60, step: 0.1 }, (value) =>
        set((x) => (x.every = clamp(value || 1, 0.1, 60)))
      ),
      everyBeats: this.number({ min: 1, max: 64, step: 1 }, (value) =>
        set((x) => (x.everyBeats = clamp(Math.round(value) || 4, 1, 64)))
      ),
      length: this.number({ min: 0.1, max: 10, step: 0.1 }, (value) =>
        set((x) => (x.length = clamp(value || 0.6, 0.1, 10)))
      ),
      stutterFrames: this.number({ min: 2, max: 12, step: 1 }, (value) =>
        set((x) => (x.stutterFrames = clamp(Math.round(value) || 3, 2, 12)))
      ),
      rewindSpeed: this.select(
        [
          ['1', '1×'],
          ['2', '2×'],
          ['4', '4×'],
        ],
        (value) => set((x) => (x.rewindSpeed = Number(value)))
      ),
      blockSize: this.amount((value) => set((x) => (x.blockSize = 0.02 + value * 0.18))),
      together: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.together = event.target.checked)),
      }),
    });
    const eventBoxes = Object.entries(MOSH_EVENTS).map(([name, label]) => {
      const box = el('input', {
        type: 'checkbox',
        onchange: (event) =>
          set((x) => {
            x.events = Object.keys(MOSH_EVENTS).filter((key) =>
              key === name ? event.target.checked : x.events.includes(key)
            );
          }),
      });
      m.events[name] = box;
      return el('label.check', {}, box, el('span', {}, label));
    });
    m.body = el(
      'div',
      {},
      this.row('Trails', m.trails, m.trails.readout),
      (m.trailBlendRow = this.row('Trail blend', m.trailBlend)),
      el(
        'div.blend-head',
        {},
        'Events',
        this.info(
          'Now and then a cell breaks up for a moment:\n\nFreeze: holds a frame.\nStutter: repeats the last few frames.\nRewind: plays the last moments backwards.\nSmear: one row or column stretched across the rest.\nBlock bleed: blocks of the last frame drift over the new one, like a broken video file.\n\nEach slot (every N seconds, or every N beats of the Audio track) a cell has an event with this chance, picked from the ticked ones.'
        )
      ),
      el('div.blend-grid', {}, ...eventBoxes),
      this.row('Chance', m.chance, m.chance.readout),
      this.row('Slots', m.trigger),
      (m.everyRow = this.row('Every', m.every, el('span.unit', {}, 's'))),
      (m.everyBeatsRow = this.row('Every', m.everyBeats, el('span.unit', {}, 'beats'))),
      this.row('Length', m.length, el('span.unit', {}, 's (about)')),
      (m.stutterRow = this.row('Stutter', m.stutterFrames, el('span.unit', {}, 'frames'))),
      (m.rewindRow = this.row('Rewind', m.rewindSpeed)),
      (m.blockRow = this.row('Blocks', m.blockSize, m.blockSize.readout)),
      this.check(m.together, 'All cells at the same moments'),
      el(
        'div.buttons',
        {},
        this.button('Reroll', () => set((x) => (x.seed = Math.floor(Math.random() * 1e9))), '.small')
      )
    );
    $('#mosh').append(this.check(m.on, 'Use mosh'), m.body);
  },

  refreshMosh() {
    const mosh = Project.data.mosh;
    const m = this.moshUi;
    m.on.checked = mosh.on;
    m.trails.show(mosh.trails);
    m.trailBlend.value = mosh.trailBlend;
    m.trailBlendRow.hidden = !(mosh.trails > 0);
    for (const [name, box] of Object.entries(m.events)) box.checked = mosh.events.includes(name);
    m.chance.show(mosh.chance);
    m.trigger.value = mosh.trigger;
    if (document.activeElement !== m.every) m.every.value = mosh.every;
    if (document.activeElement !== m.everyBeats) m.everyBeats.value = mosh.everyBeats;
    m.everyRow.hidden = mosh.trigger !== 'time';
    m.everyBeatsRow.hidden = mosh.trigger !== 'beats';
    if (document.activeElement !== m.length) m.length.value = mosh.length;
    if (document.activeElement !== m.stutterFrames) m.stutterFrames.value = mosh.stutterFrames;
    m.stutterRow.hidden = !mosh.events.includes('stutter');
    m.rewindSpeed.value = String(mosh.rewindSpeed);
    m.rewindRow.hidden = !mosh.events.includes('rewind');
    m.blockSize.show((mosh.blockSize - 0.02) / 0.18);
    m.blockRow.hidden = !mosh.events.includes('bleed');
    m.together.checked = mosh.together;
    m.body.classList.toggle('dimmed', !mosh.on);
  },

  /* ── Frame: vignette, border, camera text ── */
  buildFrame() {
    const set = (change) => {
      change(Project.data.frame);
      Project.changed('look');
    };
    const box = (key) =>
      el('input', { type: 'checkbox', onchange: (event) => set((x) => (x[key] = event.target.checked)) });
    const f = (this.frameUi = {
      scope: this.select(
        [
          ['cell', 'Each cell'],
          ['frame', 'Whole frame'],
        ],
        (value) => set((x) => (x.scope = value))
      ),
      vignette: this.amount((value) => set((x) => (x.vignette = value))),
      border: this.select(Object.entries(BORDERS), (value) => set((x) => (x.border = value))),
      colour: el('input', { type: 'color', oninput: (event) => set((x) => (x.colour = event.target.value)) }),
      label: box('label'),
      rec: box('rec'),
      timecode: box('timecode'),
      date: box('date'),
      dateText: el('input', {
        type: 'text',
        maxLength: 24,
        spellcheck: false,
        onchange: (event) => set((x) => (x.dateText = event.target.value.toUpperCase())),
      }),
    });
    $('#frame').append(
      this.row('On', f.scope),
      this.row('Vignette', f.vignette, f.vignette.readout),
      this.row('Border', f.border, f.colour),
      el(
        'div.blend-grid',
        {},
        el('label.check', {}, f.label, el('span', {}, 'CAM label')),
        el('label.check', {}, f.rec, el('span', {}, '● REC')),
        el('label.check', {}, f.timecode, el('span', {}, 'Timecode')),
        el('label.check', {}, f.date, el('span', {}, 'Date'))
      ),
      (f.dateRow = this.row('Date text', f.dateText))
    );
  },

  refreshLook() {
    const look = Project.data.look;
    const l = this.look;
    l.filter.value = look.filter;
    for (const key of ['grain', 'dust', 'scanlines', 'vhs']) l[key].show(look[key]);
    const frame = Project.data.frame;
    const f = this.frameUi;
    f.scope.value = frame.scope;
    f.vignette.show(frame.vignette);
    f.border.value = frame.border;
    f.colour.value = frame.colour;
    for (const key of ['label', 'rec', 'timecode', 'date']) f[key].checked = frame[key];
    if (document.activeElement !== f.dateText) f.dateText.value = frame.dateText;
    f.dateRow.hidden = !frame.date;
  },

  /* ── Cell (the selected cells) ── */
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
          ['avc', 'H.264'],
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
      loopInfo: this.info(),
      format: this.select(
        [
          ['mp4', 'MP4 (browser)'],
          ['png', 'PNG frames'],
          ['ffmpeg', 'ffmpeg helper'],
        ],
        (value) => {
          p().format = value;
          Project.changed('export');
        }
      ),
      helperStatus: el('span.helper-status'),
      helperInfo: this.info(),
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
      bar: el('div.progress'),
      message: el('div.note', { id: 'export-message' }),
    };
    const e = this.exp;
    e.cancel.hidden = true;
    e.bar.hidden = true;
    $('#export').append(
      this.row('Duration', e.duration, el('span.unit', {}, 's')),
      this.check(
        e.loop,
        'Seamless loop',
        'The end of the render flows into its start, so it can play on repeat with no jump.'
      ),
      (e.loopRow = this.row('Loop blend', e.loopBlend, el('span.unit', {}, 's'), e.loopInfo)),
      this.row('Format', e.format),
      (e.codecRow = this.row('Codec', e.codec)),
      (e.qualityRow = this.row('Quality', e.quality)),
      (e.pngBox = el(
        'div',
        {},
        (e.targetRow = this.row('Then make', e.target)),
        (e.helperBox = el('div.note.row', {}, e.helperStatus, e.helperInfo, e.helperCheck)),
        (e.commandBox = el(
          'div.note',
          {},
          e.command,
          el(
            'div.row',
            {},
            e.copy,
            this.info(
              'Each render writes its frames into a new folder inside the one you pick, with convert.bat (Windows) and convert.sh (Mac, Linux) that run this command. Needs ffmpeg installed.'
            )
          )
        ))
      )),
      e.render,
      e.cancel,
      e.bar,
      e.message
    );
    this.buildBatch();
  },

  /* ── Batch: several renders in one go ── */
  buildBatch() {
    const batch = () => Project.data.batch;
    const b = (this.batchUi = {
      list: el('div.blend-grid.batch-list'),
      copies: this.number({ min: 1, max: 50, step: 1 }, (value) => {
        batch().copies = clamp(Math.round(value) || 1, 1, 50);
        Project.changed('export');
      }),
      fourThree: this.select(
        [
          ['as', 'As set'],
          ['both', 'Both: off and on'],
        ],
        (value) => {
          batch().fourThree = value;
          Project.changed('export');
        }
      ),
      summary: el('div.note'),
      render: this.button('Render batch…', () => Exporter.startBatch(), '.wide'),
    });
    $('#export').append(
      el(
        'div.blend-head',
        {},
        'Batch',
        this.info(
          'Several renders in one go, into one folder, with the format and length above.\n\nTick what to render: the working setup, the timeline, or saved scenes. Copies: copy 1 keeps the seeds you have; each further copy gets new random swaps, shuffles, noise and mosh (the same each time you render the batch). 4:3 mode: render each one with 16:9 → 4:3 mode off and on.\n\nFiles are named after what they are, for example videoarray-3x3-1920x1080-timeline-v2-43.mp4.'
        )
      ),
      b.list,
      this.row('Copies', b.copies, el('span.unit', {}, 'new seeds each')),
      this.row('4:3 mode', b.fourThree),
      b.summary,
      b.render
    );
  },

  refreshBatch() {
    const b = this.batchUi;
    const project = Project.data;
    const batch = project.batch;
    b.list.textContent = '';
    for (const [value, label] of Batch.choices(project)) {
      const box = el('input', {
        type: 'checkbox',
        checked: batch.sources.includes(value),
        onchange: (event) => {
          batch.sources = batch.sources.filter((source) => source !== value);
          if (event.target.checked) batch.sources.push(value);
          Project.changed('export');
        },
      });
      b.list.append(el('label.check', {}, box, el('span', {}, label)));
    }
    if (document.activeElement !== b.copies) b.copies.value = batch.copies;
    b.fourThree.value = batch.fourThree;
    const count = Batch.variations(project).length;
    b.summary.textContent = count
      ? `${count} render${count === 1 ? '' : 's'} · ${fmtTime(count * project.exportDuration, 0)} of video`
      : 'Tick something to render.';
    b.render.disabled = !count;
    b.render.textContent =
      project.format === 'ffmpeg' ? 'Render batch with ffmpeg' : `Render batch${count ? ` (${count})` : ''}…`;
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
        ? 'Looking for the helper…'
        : !status
          ? "[!] Helper isn't running"
          : !status.ffmpeg
            ? "[!] Helper can't find ffmpeg"
            : '[ok] Helper ready';
      e.helperInfo.tip = !FfmpegHelper.checked
        ? 'Checking http://localhost:47800 for the ffmpeg helper.'
        : !status
          ? 'Double-click start-ffmpeg-helper.bat in the VideoArray folder (Mac: start-ffmpeg-helper.command) and keep its window open. This panel notices when it starts.'
          : !status.ffmpeg
            ? 'Install ffmpeg (Windows: winget install ffmpeg, or put ffmpeg.exe in the VideoArray folder; Mac: brew install ffmpeg), then close the helper window and start it again.'
            : `${status.ffmpeg.replace(/ Copyright.*/, '')}\n\nRenders are saved in ${status.output}`;
    }
    if (helper !== this.watchingHelper) {
      this.watchingHelper = helper;
      FfmpegHelper.watch(helper);
    }
    e.render.textContent = png ? 'Render PNG frames…' : helper ? 'Render with ffmpeg' : 'Render MP4…';
    e.loop.checked = project.loop.on;
    e.loopBlend.value = project.loop.blend;
    e.loopRow.hidden = !project.loop.on;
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
    e.loopInfo.tip = parts.length
      ? `The first frames blend from what follows the end into the start.\n\nCells: ${parts.join('; ')}.`
      : 'The first frames blend from what follows the end into the start.';
  },

  showExport({ state, progress, message }) {
    const e = this.exp;
    const running = state === 'running';
    e.render.hidden = running;
    this.batchUi.render.hidden = running;
    e.cancel.hidden = !running;
    e.bar.hidden = !running;
    if (running) {
      const width = 24;
      const filled = Math.round(clamp(progress, 0, 1) * width);
      e.bar.textContent = `[${'#'.repeat(filled)}${'.'.repeat(width - filled)}] ${Math.floor(progress * 100)}%`;
    }
    e.message.textContent =
      state === 'cancelled' ? message || 'Cancelled.' : state === 'error' ? `Failed: ${message}` : message;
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
      (this.undoButton = this.button('↶ Undo', () => Project.undo())),
      (this.redoButton = this.button('↷ Redo', () => Project.redo())),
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

  /* ── Preview settings (this computer's, kept in the browser by Preview) ── */
  buildPreviewSettings() {
    const decode = this.select(
      [
        ['cpu', 'Processor'],
        ['gpu', 'Graphics card'],
      ],
      (value) => Preview.setSetting('decode', value)
    );
    const rate = this.select(
      [
        ['0', "Composition's"],
        ['60', '60 max'],
        ['50', '50 max'],
        ['30', '30 max'],
        ['25', '25 max'],
        ['24', '24 max'],
        ['20', '20 max'],
        ['15', '15 max'],
        ['12', '12 max'],
      ],
      (value) => Preview.setSetting('fpsCap', Number(value))
    );
    const size = this.select(
      [
        ['1', 'Full'],
        ['0.5', 'Half'],
      ],
      (value) => Preview.setSetting('size', Number(value))
    );
    decode.id = 'preview-decode';
    rate.id = 'preview-rate';
    size.id = 'preview-size';
    this.previewControls = { decode, rate, size };
    this.previewNote = el('div.note');
    $('#preview-settings').append(
      this.row('Decode', decode),
      this.row('Frame rate', rate),
      this.row('Size', size),
      this.previewNote
    );
    Bus.on('stats', () => this.refreshPreviewNote());
    Bus.on('preview-settings', () => this.refreshPreviewSettings());
    this.refreshPreviewSettings();
  },

  refreshPreviewSettings() {
    const settings = Preview.settings;
    const { decode, rate, size } = this.previewControls;
    decode.value = settings.decode;
    rate.value = String(settings.fpsCap);
    size.value = String(settings.size);
    this.refreshPreviewNote();
  },

  refreshPreviewNote() {
    const stats = Preview.stats;
    const note = this.previewNote;
    if (!note) return;
    if (!stats || !stats.open) {
      note.textContent = '';
      return;
    }
    const gpu = stats.open - stats.cpu;
    note.textContent =
      `${stats.open} video${stats.open === 1 ? '' : 's'} open: ` +
      [stats.cpu ? `${stats.cpu} on the processor` : '', gpu ? `${gpu} on the graphics card` : '']
        .filter(Boolean)
        .join(', ');
  },

  /* open the Preview section (from the frame-rate readout) */
  showPreviewSettings() {
    const section = document.querySelector('section[data-key="preview"]');
    if (section.classList.contains('collapsed')) section.querySelector(':scope > h2').click();
    section.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },

  /* ── Transport ── */
  buildTransport() {
    this.play = $('#play');
    this.play.onclick = () => Clock.toggle();
    $('#to-start').onclick = () => Clock.seek(0);
    this.scrub = $('#scrub');
    this.scrub.oninput = () => Clock.seek((Number(this.scrub.value) / 1000) * Project.data.exportDuration);
    this.timeLabel = $('#time');
    this.fpsLabel = $('#fps');
    this.fpsLabel.onclick = () => this.showPreviewSettings();
    Bus.on('stats', () => this.refreshFps());
  },

  /* the preview's frame rate, and how the clips' decoders keep up (Preview.measure) */
  refreshFps() {
    const stats = Preview.stats;
    const label = this.fpsLabel;
    if (!stats || !stats.live) {
      label.textContent = '– fps';
      label.classList.remove('warn');
      label.title = 'Frame rate: shown while playing';
      return;
    }
    const fps = Math.round(stats.fps);
    const dropped = Math.round(stats.dropped * 100);
    label.textContent = `${fps} fps${dropped ? ` · ${dropped}% dropped` : ''}`;
    label.classList.toggle('warn', stats.fps < stats.target * 0.9 || stats.dropped > 0.05);
    const decoding = stats.cpu
      ? stats.cpu === stats.open
        ? ', all decoded on the processor'
        : `, ${stats.cpu} decoded on the processor`
      : '';
    label.title =
      `Preview: ${stats.fps.toFixed(1)} of ${stats.target} frames a second drawn (${
        stats.capped ? 'the Preview frame-rate cap' : "the composition's frame rate"
      } is the most it draws).\nClips: ${stats.clipFps.toFixed(1)} frames a second each, on average, from ` +
      `${stats.playing} playing videos (${stats.open} open${decoding}).\nDropped: ${(
        stats.dropped * 100
      ).toFixed(
        1
      )}% of their frames came too late to show.\n\nIf the preview falls short or frames drop: make proxies, ` +
      `try the other Decode in the Preview settings (click here), use fewer cells or fewer blends at once, or ` +
      `turn off textures in the Look.`;
  },

  refreshTransport() {
    const length = Project.data.exportDuration;
    this.play.textContent = Clock.playing ? '❚❚ Pause' : '▶ Play';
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
      const typing = event.target.closest('input[type=text], input[type=number], textarea');
      if ((event.ctrlKey || event.metaKey) && !typing) {
        const key = event.key.toLowerCase();
        if (key === 'z' || key === 'y') {
          event.preventDefault();
          if (key === 'y' || event.shiftKey) Project.redo();
          else Project.undo();
          return;
        }
      }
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
