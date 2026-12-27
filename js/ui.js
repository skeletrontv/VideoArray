/* ui.js: what every panel shares: start-up, the form controls, the [i] popovers, the theme and folded
 * sections, and dropping files on the page (keyboard shortcuts: panels/shortcuts.js).
 *
 * Defines: Tip, Chrome, UI
 *
 * Each section of the side panels has its own file in js/panels/, which adds its build… and refresh… functions
 * to UI (with Object.assign) and its [i] text to UI.SECTION_INFO:
 *   along the top: views.js (which sections each view shows)
 *   left panel:    library.js, images.js, wall.js (and the wall editor over the preview), scenes.js, presets.js,
 *                  project.js, preview.js, diagnostics.js
 *   Library view:  browser.js in the middle; on the right generate.js (test cards), formatting.js, drive.js
 *                  (Google Drive), loops.js (the loop finder)
 *   other views:   sequencer.js, cameras.js, countdown.js, newyear.js, eventname.js, borders.js, gothic.js, edge.js (Scenes, Overlays)
 *   under the preview: transport.js (the transport bar: ruler, range, readouts, REC, full screen, monitor view),
 *                  soundblock.js (the sound's input, BPM and trigger lines, left of the ruler)
 *   Global group:  composition.js (with Fill), swaps.js (Transitions), logos.js, audio.js (Sound effects), mosh.js,
 *                  look.js (with Frame), live.js
 *   Cell group:    cell.js
 *   Output group:  export.js (with batch renders)
 *   everywhere:    shortcuts.js (the keys, and the ? cheat sheet)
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
  KEY: 'videoarray.ui', // localStorage: { theme, collapsed: [data-key…], open: [data-key…] }
  THEMES: ['white', 'green', 'red'],
  state: {},

  /* Read what was saved (first thing, so the panels can use it while they're built). */
  load() {
    this.state = Saved.read(this.KEY, {});
    this.state.collapsed = this.state.collapsed || [];
    this.state.open = this.state.open || [];
    if (this.state.view === 'live') this.state.view = 'overlays'; // its name until v2026.12.22.5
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

    // every section (h2), group (group-head) and overlay (.fold.starts-open) folds when its head is clicked, and
    // stays folded next time
    const folding = 'section[data-key], .group[data-key], .fold.starts-open[data-key]';
    for (const node of document.querySelectorAll(folding)) {
      const head = node.matches('section')
        ? node.querySelector(':scope > h2')
        : node.querySelector(node.matches('.fold') ? '.fold-head' : '.group-head');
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
    for (const node of document.querySelectorAll('.fold[data-key]:not(.starts-open)')) {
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
    Saved.write(this.KEY, this.state);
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
    this.buildGenerate();
    this.buildFormatting();
    this.buildDrive();
    this.buildLoops();
    this.buildBrowser();
    this.buildImages();
    this.buildWall();
    this.buildComposition();
    this.buildFill();
    this.buildSwaps();
    this.buildPixelSort();
    this.buildLogos();
    this.buildAudio();
    this.buildMosh();
    this.buildScenes();
    this.buildSequencer();
    this.buildPresets();
    this.buildLook();
    this.buildFrame();
    this.buildLive();
    this.buildCameras();
    this.buildLiveView();
    this.buildBorders();
    this.buildCountdown();
    this.buildNewYear();
    this.buildEventName();
    this.buildEdge();
    this.buildGothic();
    this.buildCell();
    this.buildScreens();
    this.buildExport();
    this.buildProject();
    this.buildPreviewSettings();
    this.buildDiagnostics();
    this.buildTransport();
    this.buildSoundBlock();
    this.bindDropZone();
    this.bindKeys();
    this.buildShortcutSheet();
    this.sectionInfo();
    Chrome.init(); // after the panels exist, so it can fold the sections that were folded last time
    this.buildViews(); // the bar along the top: shows the sections of the view used last
    ScrollHints.init(); // noise bands where a pane has more to show, in place of scroll bars

    // clips were added, read, given a proxy or removed. A big folder sends one of these per clip read (hundreds
    // a second) and each refresh redraws every row, so the panels catch up once per frame at most.
    Bus.on('media', () =>
      this.nextFrame('media', () => {
        this.refreshExport();
        this.refreshLibrary();
        this.refreshLoops();
        this.refreshFaceClips();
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
      this.refreshLive(); // (a folder of pictures)
    });
    // the project changed: an edit, undo / redo, or ('all') a project opened
    Bus.on('project', (what) => {
      this.refreshSettings();
      if (['all', 'bins', 'generators', 'cameras'].includes(what)) this.refreshLibrary();
      if (what === 'labels') this.refreshLibrary();
      if (['all', 'labels', 'generators', 'cameras', 'bins'].includes(what)) this.refreshSourceLists();
      if (what === 'marks' || what === 'all') {
        this.refreshMarks();
        this.refreshInspector();
      }
    });
    Bus.on('selection', () => {
      this.refreshCell();
      this.refreshLive();
      this.refreshCameras();
    });
    // a camera started, stopped, or came or went
    Bus.on('cameras', () => {
      this.refreshCameras();
      this.refreshCell();
      this.refreshProgram();
      Preview.drawOverlayLabels(); // (they say which are off)
    });
    Bus.on('thumb', (id) => {
      const img = document.querySelector(`#library-list [data-clip="${CSS.escape(id)}"] img`);
      const clip = Media.clip(id);
      if (img && clip) img.src = clip.thumb;
      this.refreshLiveThumb(id); // (a live source's)
    });
    // a clip or folder dropped on cells of the preview
    Bus.on('assign', ({ cells, source }) => {
      const { face, ...plays } = source; // (a face of a camera: this cell's while it's there)
      for (const index of cells) {
        Project.data.cells[index].source = plays;
        if (face) FaceFocus.pin(index, plays.id, face);
        else FaceFocus.pins.delete(index);
      }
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
    this.refreshPixelSort();
    this.refreshLook();
    this.refreshLive();
    this.refreshCameras();
    this.refreshCountdown();
    this.refreshNewYear();
    this.refreshEdge();
    this.refreshGothic();
    this.refreshBorders();
    this.refreshEventName();
    this.refreshMosh();
    this.refreshScenes();
    if (this.view === 'sequencer') this.refreshSequencer();
    this.refreshBatch();
    this.refreshLogos();
    this.refreshAudio();
    this.refreshCell();
    this.refreshProgram();
    this.refreshExport();
    this.refreshWall();
    this.drawWallEditor();
    this.refreshUndo();
  },

  /* Are any of `values` (plain data) different from the last time `name` asked? For what costs too much to redo on
     every edit. Objects are compared by content: where controls hold on to one, `same` lists those (undo makes new
     ones that look alike). */
  whenChanged(name, values, same = []) {
    const kept = (this.compared ||= new Map()).get(name);
    const text = JSON.stringify(values);
    if (kept && kept.text === text && kept.same.length === same.length)
      if (same.every((one, i) => one === kept.same[i])) return false;
    this.compared.set(name, { text, same: [...same] });
    return true;
  },

  /* A row's name in a list: a click on it is the row's (it picks, it opens), a double click edits it. Enter or a click
     elsewhere keeps what's typed, Escape doesn't. `rename(name)` → the name it has now. The row starts it: see nameRow. */
  nameField(value, rename) {
    const field = el('input.name-field', {
      type: 'text',
      value,
      spellcheck: false,
      maxLength: 40,
      readOnly: true, // (no pointer events then: videoarray.css)
      tabIndex: -1,
      onblur: () => {
        if (field.readOnly) return;
        field.readOnly = true;
        window.getSelection().removeAllRanges();
        const typed = field.value.trim();
        if (typed !== value) value = rename(typed);
        field.value = value;
      },
      onkeydown: (event) => {
        if (event.key === 'Escape') field.value = value;
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.stopPropagation();
        event.preventDefault();
        field.blur();
      },
    });
    field.edit = () => {
      if (!field.readOnly) return;
      field.readOnly = false;
      field.focus();
      field.select();
    };
    return field;
  },

  /* the row such a name is in: double click or F2 edits it, Enter does what a click does */
  nameRow(row, field) {
    row.tabIndex = 0;
    row.title = 'Double click to rename';
    row.addEventListener('dblclick', (event) => {
      if (!event.target.closest('button') && !Picks.adds(event)) field.edit();
    });
    row.addEventListener('keydown', (event) => {
      if (event.target !== row || !['Enter', 'F2'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'F2') field.edit();
      else row.click();
    });
    return row;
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

  /* The pickers that list folders and clips: Fill's folder (yours too), the swaps' transition folder
     and the cell's source. */
  refreshSourceLists() {
    this.refreshFillFolders();
    this.refreshTransitionFolders();
    this.refreshCellSources();
  },

  /* ── the form controls every panel builds with ── */

  /* A labelled row: the label on the left, the controls on the right. A row with fields in it is laid out on
     the grid every such row shares (UI.splitRow), so fields, joiners and [i] line up from row to row. */
  row(label, ...controls) {
    const items = this.withSuffixes(controls.flat(Infinity).filter((c) => c != null && c !== false));
    const box = el('span.row-controls', {}, ...items);
    const elements = items.filter((c) => c instanceof Element);
    const inputs = elements.filter((c) => c.matches('select, button:not(.info, .icon)'));
    if (
      elements.some((c) => this.isField(c)) ||
      (inputs.length >= 2 && !elements.some((c) => c.matches("input[type='range']")))
    )
      this.splitRow(box, items);
    return el('label.row', {}, el('span.row-label', {}, label), box);
  },

  // a typed value: a number field, a loop time, or a field with its unit inside
  isField(node) {
    return node.matches("input[type='number'], input.loop-time, .field");
  },

  /* A number field followed by its unit (s, px, %, beats…) becomes one box with the unit inside, after the
     value and faded: [ 4 s ]. "s ±" / "s to" keep their joiner outside the box. */
  withSuffixes(controls) {
    const out = [];
    for (let i = 0; i < controls.length; i++) {
      const input = controls[i];
      const unit = controls[i + 1];
      const match =
        input instanceof Element &&
        input.matches("input[type='number']") &&
        unit instanceof Element &&
        unit.matches('span.unit:not(.readout)') &&
        /^(s|px|%|×|beats|hits?|steps?|frames|fps|W÷H|margin|of \d+)(?: (±|to))?$/.exec(
          unit.textContent.trim()
        );
      if (!match) {
        out.push(input);
        continue;
      }
      unit.textContent = match[1];
      unit.className = 'suffix';
      // clicking the unit types into the field
      unit.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        input.focus();
      });
      out.push(el('span.field', {}, input, unit));
      if (match[2]) out.push(el('span.times', {}, match[2]));
      i++;
    }
    return out;
  },

  /* The shared grid of a row with fields:  field | joiner | field | end slot.
     A field, drop-down or button takes the first field column, then the second; a joiner (to, ±, ×) the column
     between; the [i] or an icon button the end slot; a longer note runs on from where it is to the end slot. */
  splitRow(box, items) {
    box.classList.add('split');
    // a field with nothing beside it (but [i] in the end slot) fills the row, as a select does
    const slot = ".info, button.icon, input[type='color']";
    const beside = items.filter((item) => !(item instanceof Element && item.matches(slot)));
    box.classList.toggle('lone', beside.length === 1 && this.isField(beside[0]));
    let column = 1;
    items.forEach((item, index) => {
      if (!(item instanceof Element)) return;
      const rest = items.slice(index + 1);
      const slotAfter = rest.some(
        (c) => c instanceof Element && c.matches(".info, button.icon, input[type='color']")
      );
      const joiner =
        item.matches('.times') || (item.matches('.unit') && /^(to|±|×)$/.test(item.textContent.trim()));
      if (item.matches(".info, button.icon, input[type='color']")) item.style.gridColumn = '4';
      else if (joiner) ((item.style.gridColumn = '2'), (column = 3));
      else if (item.matches('.unit'))
        ((item.style.gridColumn = `${column} / ${slotAfter ? 4 : 5}`), (column = 4));
      else {
        const at = column === 1 ? 1 : 3;
        item.style.gridColumn = String(at);
        column = at === 1 ? 2 : 4;
      }
    });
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

  /* <optgroup>s for a select from [value, label, group] choices: the groups in the order they first come, those of what
     transitions cost (TRANSITION_COSTS) cheapest first */
  grouped(choices) {
    const names = [...new Set(choices.map(([, , group]) => group))];
    const cost = (name) => TRANSITION_COSTS.indexOf(name);
    names.sort((a, b) => (cost(a) >= 0 && cost(b) >= 0 ? cost(a) - cost(b) : 0));
    return names.map((name) =>
      el(
        'optgroup',
        { label: name },
        choices
          .filter(([, , group]) => group === name)
          .map(([value, label]) => el('option', { value }, label))
      )
    );
  },

  /* A button; `classes` like '.primary' or '.small.quiet'. '.reset' marks a clear or reset button: stripes on
     hover, and a flash when it's pressed (UI.flash). */
  button(label, onClick, classes = '') {
    const reset = /\.reset\b/.test(classes);
    return el(
      `button${classes}`,
      {
        type: 'button',
        onclick: (event) => {
          if (reset) this.flash(event.currentTarget);
          return onClick(event);
        },
      },
      reset ? el('span.reset-label', {}, label) : label
    );
  },

  /* A red ✕ that takes an item out of an "+ Add" list (reactions, blends); `title` says what it takes out. */
  takeOutButton(title, onClick) {
    const button = this.button('✕', onClick, '.icon.take-out');
    button.title = title;
    button.setAttribute('aria-label', title);
    return button;
  },

  /* The reroll button: a square die (new random choices from a new seed); `title` says what it rolls. Drawn as
     SVG, so it looks the same whatever fonts the computer has. */
  reroll(onClick, title = 'Reroll: new random choices') {
    const button = this.button('', onClick, '.icon.die');
    button.innerHTML =
      '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">' +
      '<rect x="1.5" y="1.5" width="13" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
      [
        [5, 5],
        [11, 5],
        [8, 8],
        [5, 11],
        [11, 11],
      ]
        .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.35" fill="currentColor"/>`)
        .join('') +
      '</svg>';
    button.title = title;
    button.setAttribute('aria-label', title);
    return button;
  },

  /* The reset button: a square ⟳ that puts settings back to how they started, with the reset stripes and
     flash; `title` says what it resets. */
  /* A group of settings inside a section, open until its head is clicked (Chrome remembers it by `key`). `more`: what
     goes at the right of the head. node.count(n) says on the head how many are changed: "2*". */
  fold(key, name, more, ...rows) {
    const changed = el('span.fold-changed');
    const node = el(
      'div.fold.starts-open.settings-fold',
      { dataset: { key } },
      el('div.fold-head', {}, el('span', {}, name), changed, ...more),
      el('div.fold-body', {}, rows)
    );
    node.count = (n) => {
      changed.textContent = n ? `${n}*` : '';
      changed.title = n ? `${n} changed` : '';
    };
    return node;
  },

  /* A drop-down whose current choice can be picked again: Chrome says nothing when the option picked is the one that
     was. So as the list opens, a hidden copy of the current one stands in for it (the same value, the same words in the
     box), and picking the real one is a change. */
  pickAgain(select) {
    let copy = null;
    const settle = () => {
      if (!copy) return;
      const { value } = select;
      copy.remove();
      copy = null;
      select.value = value;
    };
    const open = () => {
      settle();
      const now = select.selectedOptions[0];
      if (!now) return;
      copy = el('option', { value: now.value, hidden: true }, now.textContent);
      now.before(copy);
      select.selectedIndex = copy.index;
    };
    select.addEventListener('pointerdown', open);
    select.addEventListener('keydown', (event) => {
      const arrow = event.key === 'ArrowDown' || event.key === 'ArrowUp';
      if ([' ', 'Enter', 'F4'].includes(event.key) || (arrow && event.altKey)) open();
      else if (arrow && !select.matches(':open')) settle(); // (closed: they go through the list)
    });
    select.addEventListener('change', settle, true);
    select.addEventListener('blur', settle);
    return select;
  },

  resetButton(onClick, title = 'Reset') {
    const button = this.button('⟳', onClick, '.icon.reset');
    button.title = title;
    button.setAttribute('aria-label', title);
    return button;
  },

  /* A seed field: type a seed to get its render back; a click copies it and "Copied" flashes over it.
     `onSeed(value)` gets a typed seed (a whole number), `current()` the seed to copy. */
  seedField(onSeed, current) {
    const input = el('input.seed', {
      type: 'text',
      spellcheck: false,
      inputMode: 'numeric',
      title: 'The seed: click to copy it, or type one to get its render back',
      onchange: (event) => {
        const value = parseInt(String(event.target.value).replace(/\D/g, ''), 10);
        onSeed(Number.isFinite(value) ? value : null);
      },
    });
    const box = el('span.seed-box', {}, input);
    input.addEventListener('click', () => {
      if (navigator.clipboard) navigator.clipboard.writeText(String(current())).catch(() => {});
      this.flash(box);
    });
    input.box = box;
    return input;
  },

  /* Flash a '.reset' button (or a seed field's box) in the theme colour, fading out over 2 s (again from the
     start if it's pressed while it fades). */
  flash(button) {
    button.classList.remove('flash');
    void button.offsetWidth; // a reflow, so the animation starts over
    button.classList.add('flash');
    button.addEventListener('animationend', () => button.classList.remove('flash'), { once: true });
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

  /* Choices side by side, one lit (a few short words: [[value, label], …]). onPick(value) runs on every click,
     the lit one's too, so picking it again applies it again. node.show(value) lights one without calling
     onPick; node.value is the lit one. Put it in toggleRow, not row: a <label> row would press the first button
     when its label is clicked. */
  toggles(options, onPick) {
    const node = el('span.toggles', { role: 'group' });
    const buttons = options.map(([value, label]) =>
      el(
        'button',
        {
          type: 'button',
          dataset: { value },
          onclick: () => {
            node.show(value);
            onPick(value);
          },
        },
        label
      )
    );
    node.append(...buttons);
    node.show = (value) => {
      node.value = value;
      for (const button of buttons) button.classList.toggle('on', button.dataset.value === value);
    };
    return node;
  },

  /* Step boxes: one small box per beat of the count (Sound.count), lit where an effect fires (a bit each of a
     16-bit mask); the box of the beat playing now is outlined while it plays (UI.followSteps). get() reads the
     mask, set(mask) stores it. In a div.row with a ÷ button in the end slot that cycles every beat → every
     other → every 4th → only the 1. node.refresh() shows the project's mask and count. */
  stepRow(label, get, set) {
    const PATTERNS = [0xffff, 0x5555, 0x1111, 0x0001];
    const boxes = [...Array(16)].map((_, i) =>
      el(
        'button.step',
        {
          type: 'button',
          title: `Beat ${i + 1} of the count`,
          onclick: () => set(get() ^ (1 << i)),
        },
        String(i + 1)
      )
    );
    const strip = el('span.steps', {}, ...boxes);
    const cycle = this.button(
      '÷',
      () => {
        const mask = Sound.mask(Project.data, get());
        const at = PATTERNS.findIndex((p) => Sound.mask(Project.data, p) === mask);
        set(PATTERNS[(at + 1) % PATTERNS.length]);
      },
      '.icon'
    );
    cycle.title = 'Every beat → every other beat → every 4th → only the 1';
    const node = el(
      'div.row.step-row',
      {},
      el('span.row-label', {}, label),
      el('span.row-controls', {}, strip, cycle)
    );
    node.refresh = () => {
      const count = Sound.count(Project.data);
      const mask = Sound.mask(Project.data, get());
      boxes.forEach((box, i) => {
        box.hidden = i >= count;
        box.classList.toggle('on', !!((mask >> i) & 1));
      });
      strip.dataset.count = count;
    };
    node.boxes = boxes;
    (this.stepRows ||= []).push(node);
    return node;
  },

  /* Every frame: outline the box of the beat playing now in every step row on screen, and pulse it on a beat. */
  followSteps(count) {
    const position = count ? count.position : -1;
    const key = count ? `${count.index}` : '-';
    if (key === this.stepsShown) return;
    this.stepsShown = key;
    for (const row of this.stepRows || [])
      row.boxes.forEach((box, i) => box.classList.toggle('now', i === position));
  },

  /* A row for toggles: like row, but a <div>. */
  toggleRow(label, toggles, tip) {
    const controls = el('span.row-controls', {}, toggles, tip ? this.info(tip) : '');
    return el('div.row', {}, el('span.row-label', {}, label), controls);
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

  /* One <optgroup> per folder with its files, each a source to pick: clips, and the live sources in theirs. */
  fileGroups() {
    const entry = (id) => Media.clip(id) || Media.standIn(id);
    return Media.folderList()
      .filter((folder) => folder.clipIds.length) // a folder of folders has no clips of its own
      .map((folder) =>
        el(
          'optgroup',
          { label: folder.id },
          folder.clipIds.map((id) =>
            el('option', { value: this.sourceValue(Fill.sourceOf(id)) }, Media.label(entry(id)))
          )
        )
      );
  },

  /* An <option> for a folder from disk: its path and how many clips it has. */
  folderOption(folder) {
    return el('option', { value: folder.id }, `${folder.id} (${Media.folderClipIds(folder.id).length})`);
  },

  /* The <option>s for Fill.folders, in Fill and the transitions' Clip folder: nested ones indented (no-break
     spaces: an <option> drops ordinary ones at its start), ones with nothing to play off, saying why. `value(one)`: what picking it gives. */
  folderOptions(folders, value) {
    return folders.map((one) =>
      el(
        'option',
        { value: value(one), disabled: !one.ids.length },
        `${'\u00a0\u00a0'.repeat(one.depth)}${one.label} (${one.ids.length || (one.away ? 'not loaded' : 'empty')})`
      )
    );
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
      const { entries, handles, fileHandles } = await Library.fromDrop(event.dataTransfer);
      // a saved project (Save project, Save with clips) opens first; folders dropped with it are added to it
      const saved = entries.findIndex((entry) => /^[^/]+\.(json|zip)$/i.test(entry.path));
      if (saved >= 0) {
        const [{ file }] = entries.splice(saved, 1);
        const handle = fileHandles.find((other) => other.name === file.name);
        if (!Exporter.running) await this.openProjectFile(file, handle);
        if (!entries.length) return;
      }
      this.closeLaunch(); // clips dropped on it go into the project behind it
      Library.add(entries, { asFolders: true });
      for (const handle of handles) Library.remember(handle, 'clips'); // next time they reconnect
    });
  },
};
