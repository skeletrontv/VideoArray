/* panels/project.js: the project, at the left of the top bar in every view: the File menu (start a new composition,
 * open one or a recent one, save it alone as .json or with its clips as .zip), undo, redo and Diagnostic (diagnostics.js). The line under them says what's going on; what
 * doesn't fit on it drops down under it for a while (#project-note), and again when it's pointed at. At its right end,
 * under the [i], is the time now (#now), by the computer's clock.
 *
 * Adds to UI: buildProject, tellTime, bindFileMenu, showFileMenu, projectStatus, showProjectNote, nameList, saveProjectFile, saveWithClips, pickProject, projectFileName,
 *             openProjectFile, refreshMissing, refreshUndo
 *
 * The project itself is Project's (core.js): kept in this browser after every change, with its undo history. The
 * zip is Bundle's (bundle.js).
 */
'use strict';

UI.SECTION_INFO.project =
  'The composition is kept in this browser between visits, and so are the ones before it (Recent).\n\nSave with clips writes one .zip with everything: the project, every clip and picture in the library, your folders, the soundtrack, the wall photo, proxies, presets and saved walls. To carry on in another browser or on another computer, copy the zip there and use Open, or drop it on the page. Nothing is unpacked: the clips play from the zip, so keep it where it is. It is as big as your clips together.\n\nSave writes only a small .json: clips are found by their folder names, so on another computer add the same folders again. Clips made in the app (Generated, Loops, Formatted, Face clips) and the soundtrack only travel with Save with clips.\n\nOpen takes either. It replaces the composition (which stays under Recent) and adds to the clips already loaded.';

Object.assign(UI, {
  buildProject() {
    const fileInput = (this.projectInput = el('input', {
      type: 'file',
      hidden: true,
      accept: '.json,.zip,application/json,application/zip',
      onchange: (event) => {
        const file = event.target.files[0];
        event.target.value = ''; // so opening the same file again still counts as a change
        if (file) this.openProjectFile(file);
      },
    }));
    const startNew = () => {
      const sure = confirm(
        'Start a new composition? The one here stays in File › Recent, and your clips stay loaded.'
      );
      if (sure) Recents.startNew();
    };
    const item = (name, note, run, title) =>
      el(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          title,
          onclick: () => {
            this.showFileMenu(false);
            run();
          },
        },
        el('span', {}, name),
        el('small', {}, note)
      );
    const withClips = item(
      'Save with clips',
      '.zip',
      () => this.saveWithClips(),
      'The project and all its clips in one .zip'
    );
    this.saveWithClipsName = withClips.firstChild;
    this.fileMenu = $('#project-actions');
    this.fileMenu.append(
      item('New', '', startNew, 'Start a new composition'),
      item('Open…', '', () => this.pickProject(fileInput), 'A project (.json), or one with its clips (.zip)'),
      item(
        'Recent…',
        '',
        () => this.openLaunch(),
        'The projects before this one, in the window the app opens with'
      ),
      item('Save', 'Ctrl+S', () => this.saveProjectFile(), 'The project alone, a small .json'),
      withClips
    );
    this.bindFileMenu();
    this.tellTime();
    document.addEventListener('visibilitychange', () => this.tellTime());
    this.undoButton = this.button('↺', () => Project.undo(), '.arrow');
    this.redoButton = this.button('↻', () => Project.redo(), '.arrow');
    this.undoButton.setAttribute('aria-label', 'Undo');
    this.redoButton.setAttribute('aria-label', 'Redo');
    this.undoButton.title = 'Undo (Ctrl+Z)';
    this.redoButton.title = 'Redo (Ctrl+Shift+Z)';
    $('#project-row').append(
      this.undoButton,
      this.redoButton,
      this.buildDiagnosticButton(),
      this.info(this.SECTION_INFO.project)
    );
    this.cancelSave = this.button('Cancel', () => this.saveWithClips());
    this.cancelSave.hidden = true;
    $('#now').before(this.cancelSave);
    $('#project').append(fileInput);
    $('#project-status').onmouseenter = () => this.showProjectNote(true);
    $('#project-status').onmouseleave = () => this.showProjectNote(false);
    Bus.on('saved', () =>
      Project.unsaved
        ? this.projectStatus("This browser can't keep your changes (its storage is full): use Save", true)
        : this.projectStatus('')
    );
    // folders a project just opened still lacks: the line goes as they're added
    for (const name of ['media', 'images'])
      Bus.on(name, () => this.missingShown && this.nextFrame('missing', () => this.refreshMissing()));
  },

  /* The time now, HH:MM:SS: once a second, as the second changes. It stops while the page is hidden. */
  tellTime() {
    clearTimeout(this.nowTimer);
    if (document.hidden) return;
    const now = new Date();
    $('#now').textContent = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((part) => String(part).padStart(2, '0'))
      .join(':');
    this.nowTimer = setTimeout(() => this.tellTime(), 1000 - now.getMilliseconds());
  },

  /* File: its menu drops down under the bar. A click elsewhere, Escape or a choice closes it. */
  bindFileMenu() {
    const button = $('#file');
    button.onclick = () => this.showFileMenu(this.fileMenu.hidden);
    window.addEventListener('pointerdown', (event) => {
      if (!event.target.closest('#file, #project-actions')) this.showFileMenu(false);
    });
    const keys = (event) => {
      if (this.fileMenu.hidden) return;
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (event.key === 'Escape') {
        this.showFileMenu(false);
        button.focus();
      } else if (step) {
        const items = [...this.fileMenu.children];
        const at = items.indexOf(document.activeElement);
        items[at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length].focus();
      } else return;
      event.preventDefault(); // (the arrows and Escape do other things elsewhere)
    };
    $('#project').addEventListener('keydown', keys);
  },

  showFileMenu(show) {
    if (show) this.showProjectNote(false); // (it has the same place)
    this.fileMenu.hidden = !show;
    $('#file').classList.toggle('on', show);
    $('#file').setAttribute('aria-expanded', String(show));
  },

  projectStatus(text, error = false) {
    if (this.launching()) this.launchStatus(text, error); // (it's over the line up here)
    this.missingShown = false;
    const line = $('#project-status');
    line.textContent = text;
    line.classList.toggle('error', error);
    $('#project-note').textContent = text;
    $('#project-note').classList.toggle('error', error);
    this.showProjectNote(true);
    clearTimeout(this.projectNoteTimer);
    this.projectNoteTimer = setTimeout(() => this.showProjectNote(false), error ? 15000 : 8000);
  },

  /* the whole line, under the bar: only where it's cut short above */
  showProjectNote(show) {
    const line = $('#project-status');
    $('#project-note').hidden = !show || !this.fileMenu.hidden || line.scrollWidth <= line.clientWidth;
  },

  /* a few names, and how many more */
  nameList(names) {
    const more = names.length - 4;
    return names.slice(0, 4).join(', ') + (more > 0 ? ` and ${more} more` : '');
  },

  /* a file name from the project's name, or `other` when it has none */
  projectFileName(other) {
    const name = Project.data.name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim();
    return name || other;
  },

  /* Download the project as <its name>.json. */
  saveProjectFile() {
    const json = JSON.stringify(Project.data, null, 2);
    saveAs(
      new Blob([json], { type: 'application/json' }),
      `${this.projectFileName('videoarray-project')}.json`
    );
  },

  /* Save with clips (Bundle.save): Chrome's save dialog, straight to disk; called again it cancels. Without
     the dialog the zip is downloaded. */
  async saveWithClips() {
    if (Bundle.saving) {
      Bundle.saving.cancelled = true;
      return;
    }
    if (this.choosingSave) return;
    const waiting = Library.counts().waiting;
    if (waiting) return this.projectStatus(`Still reading ${plural(waiting, 'clip')}: try again in a moment`);
    // folders the project uses that aren't loaded can't go in: say so before a long save, once
    const absent = this.nameList(Bundle.missing());
    if (absent && this.saveWarned !== absent) {
      this.saveWarned = absent;
      return this.projectStatus(`Not loaded: ${absent}. Add it first, or click again to save without`, true);
    }
    this.saveWarned = '';
    this.choosingSave = true;
    const now = new Date();
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((n) => String(n).padStart(2, '0'))
      .join('-');
    const name = `${this.projectFileName(`videoarray-${day}`)}.zip`;
    let handle = null;
    try {
      if (window.showSaveFilePicker) {
        try {
          handle = await window.showSaveFilePicker({
            suggestedName: name,
            types: [
              { description: 'VideoArray project with clips', accept: { 'application/zip': ['.zip'] } },
            ],
          });
        } catch (error) {
          if (error && error.name === 'AbortError') return;
          console.warn('Save dialog unavailable, downloading instead', error);
        }
      }
      this.saveWithClipsName.textContent = 'Cancel save';
      this.cancelSave.hidden = false;
      this.projectStatus('Saving…');
      const gb = (bytes) =>
        bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.ceil(bytes / 1e6)} MB`;
      const { blob, clips, left } = await Bundle.save(
        handle && (await handle.createWritable()),
        (done, total) =>
          this.projectStatus(`${this.asciiBar(total ? done / total : 1, 6)} ${gb(done)} of ${gb(total)}`)
      );
      if (blob) saveAs(blob, name);
      const missing = [...new Set([...left, ...(absent ? [absent] : [])])];
      const lacks = missing.length ? `. Left out: ${this.nameList(missing)}` : '';
      this.projectStatus(`Saved with ${plural(clips, 'clip')}${lacks}`, missing.length > 0);
      if (handle) {
        await Bundle.savedOver(handle);
        await Recents.attach(await handle.getFile(), handle);
      }
    } catch (error) {
      if (error && error.name === 'AbortError') this.projectStatus('Save cancelled');
      else this.projectStatus(`Couldn't save: ${errorText(error)}`, true);
    } finally {
      this.choosingSave = false;
      this.saveWithClipsName.textContent = 'Save with clips';
      this.cancelSave.hidden = true;
    }
  },

  /* Open: Chrome's file picker, so a zip is remembered for next time; the classic one (`input`) where
     that isn't available or refuses. */
  async pickProject(input) {
    if (!Library.canPickFolders() || !window.showOpenFilePicker) return input.click();
    let handle;
    try {
      [handle] = await window.showOpenFilePicker({
        types: [
          {
            description: 'VideoArray project',
            accept: { 'application/zip': ['.zip'], 'application/json': ['.json'] },
          },
        ],
      });
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      console.warn('File picker refused, using the classic one', error);
      return input.click();
    }
    await this.openProjectFile(await handle.getFile(), handle);
  },

  /* Open a saved project: a .json, or a .zip with its clips (`handle`: to remember the zip). The one here goes to
     Recent first, and the opened one gets an id of its own: an older save of the project that's here must not take
     its place there. */
  async openProjectFile(file, handle = null) {
    if (Bundle.saving) return; // its progress shows: opening would change what is being saved
    this.projectStatus('Opening…');
    const zip = /\.zip$/i.test(file.name);
    this.openedNote = zip && !handle ? ". Chrome can't remember this zip: open it again next time" : '';
    try {
      if (!(await Recents.makeWay())) return this.projectStatus('');
      if (zip)
        await Bundle.open(file, handle, (done, total) => this.projectStatus(`Opening… ${done} / ${total}`));
      else {
        const data = JSON.parse(await file.text());
        if (!data || !Array.isArray(data.cells)) throw new Error('It has no composition in it');
        Project.replace({ ...data, id: '' });
      }
      await Recents.attach(file, handle);
      this.closeLaunch();
      // saved while its sequence played: on to where it does (Scenes shows the open scene alone)
      if (Scenes.on(Project.data) && this.view === 'scenes') this.setView('sequencer');
      this.refreshMissing();
    } catch (error) {
      this.projectStatus('');
      alert(`Couldn't open ${file.name}.\n${errorText(error)}`);
    }
  },

  /* After opening a project: the folders it uses that aren't in the library. */
  refreshMissing() {
    const missing = Bundle.missing();
    this.projectStatus(`Opened${missing.length ? `. Now add: ${this.nameList(missing)}` : this.openedNote}`);
    this.missingShown = missing.length > 0;
  },

  refreshUndo() {
    this.undoButton.disabled = !Project.history.past.length;
    this.redoButton.disabled = !Project.history.future.length;
  },
});
