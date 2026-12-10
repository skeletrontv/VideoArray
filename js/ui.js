/* ui.js: what every panel shares: start-up, the form controls, the [i] popovers, the theme and folded
 * sections, dropping files on the page, and keyboard shortcuts.
 *
 * Defines: Tip, Chrome, UI
 *
 * Each section of the side panels has its own file in js/panels/, which adds its build… and refresh… functions
 * to UI (with Object.assign) and its [i] text to UI.SECTION_INFO:
 *   left panel:    library.js, images.js, scenes.js, presets.js, project.js, preview.js
 *   under the preview: transport.js (the transport bar: ruler, range, readouts, REC, full screen, monitor view)
 *   Global group:  composition.js (with Distribution), swaps.js (Transitions), logos.js, audio.js, mosh.js,
 *                  look.js (with Frame)
 *   Cell group:    cell.js
 *   Output group:  export.js (with batch renders)
 *
 * How a panel works: build… makes its controls once. A control's handler edits Project.data and calls
 * Project.changed(), which saves the project, records an undo step and emits Bus 'project'. refresh… then copies
 * the project's values back into the controls (UI.init says which events refresh what), so a field you're
 * typing in is never rebuilt under you. Explanations live behind [i] buttons (UI.info → Tip), not in the panels.
 */
'use strict';

/* ── Tip: the popover behind every [i] button. Hover shows it; a click pins it until you click elsewhere. ── */
const Tip = {
  init() {
    this.box = $('#tip');
    this.pinned = null; // the [i] button whose text stays up
    const infoOf = (event) => event.target.closest && event.target.closest('button.info');
    document.addEventListener('mouseover', (event) => {
      const button = infoOf(event);
      if (button && !this.pinned) this.show(button);
    });
    document.addEventListener('mouseout', (event) => {
      if (infoOf(event) && !this.pinned) this.hide();
    });
    // capture phase: the [i] button sits inside labels and section heads, which must not get the click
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

  /* Show the button's text under it, right-aligned to it (above it when there's no room below). */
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

/* ── Chrome: the colour theme and which sections are folded, kept in this browser (not in the project) ── */
const Chrome = {
  KEY: 'videoarray.ui', // localStorage: { theme, collapsed: [data-key…], open: [data-key…], librarySort }
  THEMES: ['white', 'green', 'red'],
  state: {},

  /* Read what was saved (first thing, so the panels can use it while they're built). */
  load() {
    try {
      this.state = JSON.parse(localStorage.getItem(this.KEY)) || {};
    } catch {
      this.state = {};
    }
    this.state.collapsed = this.state.collapsed || [];
    this.state.open = this.state.open || [];
  },

  /* Apply the saved theme and collapsed sections, and make the theme buttons and section headings work. */
  init() {
    this.setTheme(this.state.theme || 'white');
    $('#themes').append(
      ...this.THEMES.map((theme) =>
        el('button', { type: 'button', dataset: { theme }, onclick: () => this.setTheme(theme) }, theme)
      )
    );
    this.refreshThemes();

    // every section (h2) and group (group-head) folds when its head is clicked, and stays folded next time
    for (const node of document.querySelectorAll('section[data-key], .group[data-key]')) {
      const head = node.matches('section')
        ? node.querySelector(':scope > h2')
        : node.querySelector('.group-head');
      node.classList.toggle('collapsed', this.state.collapsed.includes(node.dataset.key));
      head.addEventListener('click', (event) => {
        if (event.target.closest('button, input, select')) return; // a control in the head, not a fold
        node.classList.toggle('collapsed');
        const collapsed = new Set(this.state.collapsed);
        if (node.classList.contains('collapsed')) collapsed.add(node.dataset.key);
        else collapsed.delete(node.dataset.key);
        this.state.collapsed = [...collapsed];
        this.save();
      });
    }

    // a fold inside a section (.fold: the Library's proxy settings) is folded until its head is clicked, and
    // stays open next time once opened
    for (const node of document.querySelectorAll('.fold[data-key]')) {
      node.classList.toggle('collapsed', !this.state.open.includes(node.dataset.key));
      node.querySelector('.fold-head').addEventListener('click', (event) => {
        if (event.target.closest('button, input, select')) return;
        node.classList.toggle('collapsed');
        const open = new Set(this.state.open);
        if (node.classList.contains('collapsed')) open.delete(node.dataset.key);
        else open.add(node.dataset.key);
        this.state.open = [...open];
        this.save();
      });
    }
  },

  setTheme(theme) {
    if (!this.THEMES.includes(theme)) theme = 'white';
    document.documentElement.dataset.theme = theme; // css/videoarray.css picks the colours from it
    this.state.theme = theme;
    this.save();
    this.refreshThemes();
    Bus.emit('theme'); // for what's drawn on canvases in the theme's colours (the ruler)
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

/* ── UI: start-up and the controls every panel uses ── */
const UI = {
  /* Build every panel, then keep each one up to date with the events that change what it shows. */
  init() {
    Tip.init();
    Chrome.load(); // the saved interface choices, which some panels read while they're built
    // each panel once, from js/panels/
    this.buildLibrary();
    this.buildImages();
    this.buildComposition();
    this.buildFill();
    this.buildSwaps();
    this.buildLogos();
    this.buildAudio();
    this.buildMosh();
    this.buildScenes();
    this.buildPresets();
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
    Chrome.init(); // after the panels exist, so it can fold the sections that were folded last time

    // clips were added, read, given a proxy or removed. A big folder sends one of these per clip read (hundreds
    // a second) and each refresh redraws every row, so the panels catch up once per frame at most.
    Bus.on('media', () =>
      this.nextFrame('media', () => {
        this.refreshExport();
        this.refreshLibrary();
        this.refreshSourceLists();
        this.refreshSwaps();
        this.refreshCell();
      })
    );
    // images were added or removed
    Bus.on('images', () => {
      this.refreshImages();
      this.refreshSourceLists();
      this.refreshLogos();
      this.refreshCell();
    });
    // the project changed: an edit, undo / redo, or ('all') a project opened
    Bus.on('project', (what) => {
      this.refreshSettings();
      if (what === 'all') this.refreshLibrary();
      if (what === 'marks' || what === 'all') {
        this.refreshMarks();
        this.refreshInspector();
      }
    });
    Bus.on('selection', () => this.refreshCell());
    Bus.on('thumb', (id) => {
      const img = document.querySelector(`#library-list [data-clip="${CSS.escape(id)}"] img`);
      const clip = Media.clip(id);
      if (img && clip) img.src = clip.thumb;
    });
    // a clip or folder dropped on cells of the preview
    Bus.on('assign', ({ cells, source }) => {
      for (const index of cells) Project.data.cells[index].source = source;
      Project.changed('cells', { apart: true });
    });
    Bus.on('swapcells', ({ from, to }) => this.swapCells(from, to)); // a cell dragged onto another
    Bus.on('clock', () => this.refreshTransport()); // play / pause at once (the playhead follows by itself)
    Bus.on('export', (detail) => this.showExport(detail));
    Bus.on('helper', () => this.refreshExport());

    this.refreshLibrary();
    this.refreshImages();
    this.refreshSourceLists();
    this.refreshSettings();
  },

  /* Every panel that shows the project's settings (run after each change to the project). */
  refreshSettings() {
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
    this.refreshUndo();
  },

  /* Run `fn` on the next frame, once however often it's asked for before then (one wait per `name`). */
  nextFrame(name, fn) {
    this.waiting ||= new Set();
    if (this.waiting.has(name)) return;
    this.waiting.add(name);
    requestAnimationFrame(() => {
      this.waiting.delete(name);
      fn();
    });
  },

  /* The pickers that list the loaded folders and clips: Distribution's folder, the swaps' transition folder
     and the cell's source. */
  refreshSourceLists() {
    this.refreshFillFolders();
    this.refreshTransitionFolders();
    this.refreshCellSources();
  },

  /* ── the form controls every panel builds with ── */

  /* A labelled row: the label on the left, the controls on the right. */
  row(label, ...controls) {
    return el('label.row', {}, el('span.row-label', {}, label), el('span.row-controls', {}, ...controls));
  },

  /* A number field; onChange gets the number when the field is changed (not on each key). */
  number(attributes, onChange) {
    return el('input', {
      type: 'number',
      ...attributes,
      onchange: (event) => onChange(Number(event.target.value)),
    });
  },

  /* A drop-down from [[value, label], …]; onChange gets the chosen value (a string). */
  select(options, onChange) {
    return el(
      'select',
      { onchange: (event) => onChange(event.target.value) },
      options.map(([value, label]) => el('option', { value }, label))
    );
  },

  /* A button; `classes` like '.primary' or '.small.quiet'. */
  button(label, onClick, classes = '') {
    return el(`button${classes}`, { type: 'button', onclick: onClick }, label);
  },

  /* An [i] button; Tip shows its text (button.tip, which can be changed later). */
  info(text = '') {
    const button = el('button.info', { type: 'button', 'aria-label': 'More information' }, 'i');
    button.tip = text;
    return button;
  },

  /* A slider over [min, max] with a formatted readout (put input.readout beside it). input.show(value) sets
     both without calling onInput. */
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

  /* A 0–1 amount as a 0–100 slider, with its value beside it (input.readout); input.show(value) sets both. */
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

  /* "[########............] 42%": a progress bar in text (the render's, the proxies') */
  asciiBar(fraction, width = 24) {
    const filled = Math.round(clamp(fraction, 0, 1) * width);
    return `[${'#'.repeat(filled)}${'.'.repeat(width - filled)}] ${Math.floor(clamp(fraction, 0, 1) * 100)}%`;
  },

  /* One line of text that scrolls back and forth when it's too long for its box (a file name). node.show(text)
     sets it; it measures again when the text or the box's width changes, so a box that was hidden (width 0)
     starts scrolling once it shows. */
  marquee() {
    const text = el('span');
    const node = el('div.marquee', {}, text);
    node.show = (value) => {
      const width = node.clientWidth;
      if (value === node.shownText && width === node.shownWidth) return;
      node.shownText = value;
      node.shownWidth = width;
      text.textContent = value;
      const overflow = width ? text.offsetWidth - width : 0;
      node.classList.toggle('scrolling', overflow > 0);
      node.title = overflow > 0 ? value : '';
      if (overflow > 0) {
        node.style.setProperty('--marquee-shift', `${overflow + 6}px`);
        node.style.setProperty('--marquee-time', `${(2 + overflow / 25).toFixed(1)}s`); // ~25 px a second
      }
    };
    return node;
  },

  /* A checkbox row: the box, its label and an optional [i] text. */
  check(input, label, tip) {
    return el('label.row.check', {}, input, el('span', {}, label), tip ? this.info(tip) : '');
  },

  /* A source as a picker's value, "kind:id" ('' for none), and back: { kind, id } or null. */
  sourceValue(source) {
    return source ? `${source.kind}:${source.id}` : '';
  },
  sourceFromValue(value) {
    const colon = value.indexOf(':');
    return value ? { kind: value.slice(0, colon), id: value.slice(colon + 1) } : null;
  },

  /* An <option> for a loaded folder: its path and how many clips it has. */
  folderOption(folder) {
    return el('option', { value: folder.id }, `${folder.id} (${folder.clipIds.length})`);
  },

  /* The [i] text of each section, by its data-key in index.html: each panel file adds its own. */
  SECTION_INFO: {},

  sectionInfo() {
    for (const [key, text] of Object.entries(this.SECTION_INFO)) {
      const head = document.querySelector(`section[data-key="${key}"] > h2`);
      if (head) head.append(this.info(text));
    }
  },

  /* ── the page as a whole ── */

  /* Folders and files dragged in from the computer can be dropped anywhere on the page. (Clips dragged from the
     library onto a cell are the preview's: see Preview.) */
  bindDropZone() {
    let depth = 0; // dragenter/dragleave fire for every element crossed; count them to know when it really left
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
      const { entries, handles } = await Library.fromDrop(event.dataTransfer);
      Library.add(entries);
      for (const handle of handles) Library.remember(handle, 'clips'); // next time they reconnect
    });
  },

  /* Space play / pause, Home back to the start, Ctrl+A select every cell, Ctrl+Z undo, Ctrl+Shift+Z or Ctrl+Y
     redo. Not while typing in a field, which keeps its own undo. */
  bindKeys() {
    window.addEventListener('keydown', (event) => {
      const command = event.ctrlKey || event.metaKey;
      const typing = event.target.closest(
        'input[type=text], input[type=search], input[type=number], textarea'
      );
      const key = event.key.toLowerCase();
      // a render reads the project as it goes, and has the decoders: no edits, playing or seeking until it ends
      const busy = Exporter.running;
      if (command && !typing && (key === 'z' || key === 'y')) {
        event.preventDefault();
        if (busy) return;
        if (key === 'y' || event.shiftKey) Project.redo();
        else Project.undo();
        return;
      }
      if (event.target.closest('input, select, textarea')) return;
      if (event.code === 'Space') {
        event.preventDefault();
        if (!busy) Clock.toggle();
      } else if (event.code === 'Home') {
        if (!busy) Clock.seek(0);
      } else if (key === 'f' && !command && !event.altKey) {
        this.toggleFullscreen();
      } else if (key === 'm' && !command && !event.altKey) {
        this.toggleMonitorView();
      } else if ((key === 'i' || key === 'o') && !command && !event.altKey) {
        if (!busy) this.markRange(key === 'i' ? 'in' : 'out');
      } else if (key === 's' && !command && !event.altKey) {
        if (!busy) Exporter.saveStill();
      } else if (key === 'a' && command) {
        event.preventDefault();
        Preview.selectAll();
      } else if (key === 'c' && command && !String(window.getSelection())) {
        // copy the selected cell (unless some text on the page is selected: that copies as usual)
        if (this.copyCell()) event.preventDefault();
      } else if (key === 'v' && command && !busy) {
        if (this.pasteCell()) event.preventDefault();
      }
    });
  },
};
