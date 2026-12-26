/* panels/shortcuts.js: the keyboard shortcuts, and the cheat sheet that lists them (? or the ? button).
 *
 * Adds to UI: SHORTCUTS, bindKeys, selectCellByNumber, emptySelectedCells, buildShortcutSheet, toggleShortcuts
 *
 * Every shortcut is one entry of UI.SHORTCUTS: the keys and what they do (shown in the cheat sheet), when it
 * applies (`match`) and what it runs. The sheet is made from the same list, so it can't drift from the keys.
 * Keys are ignored while typing in a field, except where an entry says otherwise (`where`), and while a render
 * runs, except the ones that only change the view (`rendering: true`).
 */
'use strict';

Object.assign(UI, {
  /* { group, keys, does, match(event, key, command), run(event), where?, rendering? }
     where: 'field' (also in text fields), 'not-text' (also in checkboxes and drop-downs); unset: nowhere in a
     form field. A `run` that returns false didn't use the key (the browser keeps it). */
  SHORTCUTS: [
    {
      group: 'Playback',
      keys: 'Space',
      does: 'play / pause (the loop preview while the loop finder is open), whatever button was clicked last',
      where: 'not-text',
      match: (event) => event.code === 'Space',
      run: () => (UI.loopEditorOpen() ? UI.toggleLoopPlay() : Clock.toggle()),
    },
    {
      group: 'Playback',
      keys: '← →',
      does: 'a frame back / on (Shift: a second)',
      match: (event, key, command) => !command && (event.key === 'ArrowLeft' || event.key === 'ArrowRight'),
      run: (event) => {
        const fps = Project.data.fps;
        const step = (event.shiftKey ? fps : 1) * (event.key === 'ArrowLeft' ? -1 : 1);
        Clock.seek(UI.frameTime(Math.round(Clock.time * fps) + step));
      },
    },
    {
      group: 'Playback',
      keys: 'Home  End',
      does: 'first / last frame',
      match: (event) => event.key === 'Home' || event.key === 'End',
      run: (event) => Clock.seek(UI.frameTime(event.key === 'Home' ? 0 : Infinity)),
    },
    {
      group: 'Render',
      keys: 'I  O',
      does: 'the range starts / ends here',
      match: (event, key, command) => !command && !event.altKey && (key === 'i' || key === 'o'),
      run: (event) => UI.markRange(event.key.toLowerCase() === 'i' ? 'in' : 'out'),
    },
    {
      group: 'Render',
      keys: 'Alt+X',
      does: 'forget the range',
      match: (event, key) => event.altKey && key === 'x',
      run: () => UI.clearRange(),
    },
    {
      group: 'Render',
      keys: 'S',
      does: 'save a still of this frame',
      match: (event, key, command) => !command && !event.altKey && key === 's',
      run: () => Exporter.saveStill(),
    },
    {
      group: 'Playback',
      keys: 'T  Shift+T',
      does: 'tap the tempo of the BPM input (the first tap is the 1) / this beat is the 1',
      match: (event, key, command) => !command && !event.altKey && key === 't',
      run: (event) => (event.shiftKey ? Sound.setOne() : Sound.tap()),
    },
    {
      group: 'View',
      keys: '1 – 6',
      does: 'Library, Scenes, Live, Cameras, Sequencer, Render (the numbers on the tabs)',
      match: (event, key, command) =>
        !command && !event.altKey && !event.shiftKey && /^(Digit|Numpad)[1-6]$/.test(event.code),
      run: (event) => UI.setView(Object.keys(UI.VIEWS)[Number(event.code.slice(-1)) - 1]),
    },
    {
      group: 'Cells',
      keys: 'Alt+1 – 9',
      does: 'select that cell (Alt+Shift: add it)',
      match: (event, key, command) => !command && event.altKey && /^(Digit|Numpad)[1-9]$/.test(event.code),
      run: (event) => UI.selectCellByNumber(Number(event.code.slice(-1)), event.shiftKey),
    },
    {
      group: 'Cells',
      keys: 'Ctrl+A',
      does: 'select every cell',
      match: (event, key, command) => command && key === 'a',
      run: () => Preview.selectAll(),
    },
    {
      group: 'Cells',
      keys: 'Ctrl+C  Ctrl+V',
      does: 'copy / paste a cell (Sequencer: the selected bar, pasted at the playhead on the selected layer)',
      // with text selected on the page, Ctrl+C copies the text as usual
      match: (event, key, command) => command && (key === 'c' || key === 'v'),
      run: (event) => {
        const copy = event.key.toLowerCase() === 'c';
        if (copy && String(window.getSelection())) return false;
        if (UI.view === 'sequencer') return copy ? UI.copyBar() : UI.pasteBar();
        return copy ? UI.copyCell() : UI.pasteCell();
      },
    },
    {
      group: 'Sequencer',
      keys: 'B',
      does: 'cut the selected bar at the playhead',
      match: (event, key, command) => !command && !event.altKey && key === 'b' && UI.view === 'sequencer',
      run: () => UI.bladeBar(),
    },
    {
      group: 'Sequencer',
      keys: 'Ctrl+D  Alt+drag',
      does: 'duplicate the selected bar (right after it) · drag a copy of a bar',
      match: (event, key, command) => command && key === 'd' && UI.view === 'sequencer',
      run: () => UI.duplicateBar(),
    },
    {
      group: 'Library',
      keys: '↑ ↓',
      does: 'the file above / below in the Library view (Shift: pick a run)',
      match: (event, key, command) =>
        !command &&
        !event.altKey &&
        UI.view === 'library' &&
        !UI.loopEditorOpen() &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown'),
      run: (event) => UI.browserStep(event.key === 'ArrowUp' ? -1 : 1, event.shiftKey),
    },
    {
      group: 'Lists',
      keys: 'Ctrl+click  Shift+click',
      does: 'pick one more / a run in a list (scenes, live sources, folders, presets…); a button on one of them does all',
      match: () => false, // (the mouse: picks.js)
      run: () => false,
    },
    {
      group: 'Lists',
      keys: 'Delete',
      does: 'with several picked in the list clicked last: take them all out, as their ✕ does',
      match: (event) =>
        (event.key === 'Delete' || event.key === 'Backspace') &&
        !!Picks.last &&
        Picks.last.several &&
        !!Picks.last.box.offsetParent,
      run: () => Picks.last.remove([...Picks.last.ids]),
    },
    {
      group: 'Library',
      keys: 'Delete',
      does: 'take the picked files out of the folder (its list) or out of the project (All files)',
      match: (event) =>
        (event.key === 'Delete' || event.key === 'Backspace') &&
        UI.view === 'library' &&
        UI.browser.keys && // (else the cells)
        !UI.loopEditorOpen(),
      run: () => UI.browserDelete(),
    },
    {
      group: 'Cells',
      keys: 'Delete',
      does: 'empty the selected cells (Sequencer: remove the selected bar)',
      match: (event) => event.key === 'Delete' || event.key === 'Backspace',
      run: () => UI.emptySelectedCells(),
    },
    {
      group: 'View',
      keys: 'F',
      does: 'full screen',
      match: (event, key, command) => !command && !event.altKey && key === 'f',
      run: () => UI.toggleFullscreen(),
      rendering: true,
    },
    {
      group: 'View',
      keys: 'M',
      does: 'monitor view (each cell as a 4:3 monitor)',
      match: (event, key, command) => !command && !event.altKey && key === 'm',
      run: () => UI.toggleMonitorView(),
      rendering: true,
    },
    {
      group: 'View',
      keys: 'W',
      does: 'wall view (each cell on its screen in the wall photo)',
      match: (event, key, command) => !command && !event.altKey && key === 'w',
      run: () => UI.toggleWallView(),
      rendering: true,
    },
    {
      group: 'View',
      keys: 'Q',
      does: 'preview quality 50%, and back (lighter, for live shows on slow computers)',
      match: (event, key, command) => !command && !event.altKey && key === 'q',
      run: () => UI.toggleQuality(),
      rendering: true,
    },
    {
      group: 'View',
      keys: '?',
      does: 'this list',
      match: (event) => event.key === '?',
      run: () => UI.toggleShortcuts(),
      rendering: true,
    },
    {
      group: 'Project',
      keys: 'Ctrl+Z',
      does: 'undo',
      match: (event, key, command) => command && key === 'z' && !event.shiftKey,
      run: () => Project.undo(),
      where: 'not-text', // a text field keeps its own undo
    },
    {
      group: 'Project',
      keys: 'Ctrl+Shift+Z  Ctrl+Y',
      does: 'redo',
      match: (event, key, command) => command && (key === 'y' || (key === 'z' && event.shiftKey)),
      run: () => Project.redo(),
      where: 'not-text',
    },
    {
      group: 'Project',
      keys: 'Ctrl+S',
      does: 'save the project file',
      match: (event, key, command) => command && key === 's',
      run: () => UI.saveProjectFile(),
      where: 'field',
    },
  ],

  bindKeys() {
    // the focus is outlined from a Tab to the next click (see button:focus in the CSS)
    const tabbing = (on) => document.body.classList.toggle('tabbing', on);
    window.addEventListener('keydown', (event) => event.key === 'Tab' && tabbing(true), true);
    window.addEventListener('pointerdown', () => tabbing(false), true);
    window.addEventListener('keydown', (event) => {
      if (event.defaultPrevented) return; // a control used it (the ruler's arrows, the Find box's Escape)
      const key = event.key.toLowerCase();
      const command = event.ctrlKey || event.metaKey;
      const field = event.target.closest('input, select, textarea');
      const text = event.target.closest('input[type=text], input[type=search], input[type=number], textarea');
      const shortcut = this.SHORTCUTS.find((entry) => entry.match(event, key, command));
      if (!shortcut) return;
      if (!this.shortcutSheet.hidden && shortcut.run !== this.SHORTCUTS.find((e) => e.keys === '?').run) {
        event.preventDefault(); // the sheet is open: only ? and Esc (which close it) do anything
        return;
      }
      if (field && shortcut.where !== 'field' && !(shortcut.where === 'not-text' && !text)) return;
      // a render reads the project as it goes and has the decoders: no edits, playing or seeking until it ends
      if (Exporter.running && !shortcut.rendering) {
        event.preventDefault();
        return;
      }
      if (shortcut.run(event) !== false) event.preventDefault();
    });
    // Space only ever plays: a focused button or checkbox would otherwise press itself when the key comes up
    window.addEventListener(
      'keyup',
      (event) => {
        if (event.code !== 'Space' || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.target.closest('input[type=text], input[type=search], input[type=number], textarea'))
          return;
        if (this.shortcutSheet && !this.shortcutSheet.hidden) return;
        event.preventDefault();
      },
      true
    );
  },

  /* 1–9: select that cell (Shift adds it, or takes it out). A cell inside a span selects the span. */
  selectCellByNumber(number, add) {
    const project = Project.data;
    let index = number - 1;
    if (index >= project.cells.length) return false;
    if (!Preview.layout.rects[index]) {
      const span = Layout.validSpans(project).find(
        (s) =>
          index % project.cols >= s.col &&
          index % project.cols < s.col + s.cols &&
          Math.floor(index / project.cols) >= s.row &&
          Math.floor(index / project.cols) < s.row + s.rows
      );
      if (!span) return false;
      index = span.row * project.cols + span.col;
    }
    Preview.select(index, add);
  },

  /* Delete: the selected cells play nothing (their settings stay). One undo step. In the Sequencer, whose
     preview plays the sequence, it removes the selected bar instead and never touches the cells. */
  emptySelectedCells() {
    if (this.liveShown()) return; // (the cells aren't on screen there)
    if (this.view === 'sequencer') {
      const bar = this.selectedBar();
      if (!bar) return;
      Project.data.timeline.bars = Project.data.timeline.bars.filter((other) => other !== bar);
      this.seq.selected = null;
      Project.changed('scenes', { apart: true });
      return;
    }
    const cells = Project.data.cells;
    const filled = [...Preview.selected].filter((index) => cells[index] && cells[index].source);
    if (!filled.length) return;
    for (const index of filled) cells[index].source = null;
    Project.changed('cells', { apart: true });
  },

  /* ── the cheat sheet ── */

  buildShortcutSheet() {
    const groups = [...new Set(this.SHORTCUTS.map((entry) => entry.group))];
    const sheet = (this.shortcutSheet = el(
      'div',
      {
        id: 'shortcuts',
        hidden: true,
        role: 'dialog',
        'aria-label': 'Keyboard shortcuts',
        onclick: (event) => event.target === sheet && this.toggleShortcuts(false),
      },
      el(
        'div.shortcut-box',
        {},
        el(
          'div.shortcut-title',
          {},
          el('span', {}, '[ KEYBOARD ]'),
          this.button('✕', () => this.toggleShortcuts(false), '.small.quiet')
        ),
        el(
          'div.shortcut-groups',
          {},
          groups.map((group) =>
            el(
              'div.shortcut-group',
              {},
              el('div.shortcut-head', {}, group.toUpperCase()),
              this.SHORTCUTS.filter((entry) => entry.group === group).map((entry) =>
                el('div.shortcut', {}, el('kbd', {}, entry.keys), el('span', {}, entry.does))
              )
            )
          )
        ),
        el('div.shortcut-foot', {}, '? or Esc to close · Mac: ⌘ for Ctrl')
      )
    ));
    document.body.append(sheet);
    // Escape closes it (before anything else hears the key)
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' && !sheet.hidden) {
          event.preventDefault();
          event.stopPropagation();
          this.toggleShortcuts(false);
        }
      },
      true
    );
    $('#keys').onclick = () => this.toggleShortcuts();
  },

  toggleShortcuts(show = this.shortcutSheet.hidden) {
    this.shortcutSheet.hidden = !show;
    $('#keys').classList.toggle('on', show);
  },
});
