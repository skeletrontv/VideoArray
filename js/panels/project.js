/* panels/project.js: the Project section (left panel): save the composition, alone (.json) or with its clips
 * (.zip), open either, undo, redo, and start a new one.
 *
 * Adds to UI: buildProject, projectStatus, nameList, downloadFile, saveProjectFile, saveWithClips, pickProject,
 *             openProjectFile, refreshMissing, refreshUndo
 *
 * The project itself is Project's (core.js): kept in this browser after every change, with its undo history. The
 * zip is Bundle's (bundle.js).
 */
'use strict';

UI.SECTION_INFO.project =
  'The composition is kept in this browser between visits.\n\nSave with clips writes one .zip with everything: the project, every clip and picture in the library, your folders, the soundtrack, the wall photo, proxies, presets and saved walls. To carry on in another browser or on another computer, copy the zip there and use Open project, or drop it on the page. Nothing is unpacked: the clips play from the zip, so keep it where it is. It is as big as your clips together.\n\nSave project writes only a small .json: clips are found by their folder names, so on another computer add the same folders again. Clips made in the app (Generated, Loops, Formatted, Face clips) and the soundtrack only travel with Save with clips.\n\nOpen project opens either. It replaces the composition (Undo brings it back) and adds to the clips already loaded.';

Object.assign(UI, {
  buildProject() {
    const fileInput = el('input', {
      type: 'file',
      hidden: true,
      accept: '.json,.zip,application/json,application/zip',
      onchange: (event) => {
        const file = event.target.files[0];
        event.target.value = ''; // so opening the same file again still counts as a change
        if (file) this.openProjectFile(file);
      },
    });
    const startNew = () => {
      const sure = confirm(
        'Start a new composition? The current grid settings will be cleared (your clips stay loaded).'
      );
      if (sure) Project.replace(Project.defaults());
    };
    $('#project-actions').append(
      fileInput,
      this.button('Save project', () => this.saveProjectFile()),
      (this.saveWithClipsButton = this.button('Save with clips', () => this.saveWithClips())),
      this.button('Open project', () => this.pickProject(fileInput)),
      (this.undoButton = this.button('↶ Undo', () => Project.undo())),
      (this.redoButton = this.button('↷ Redo', () => Project.redo())),
      this.button('New', startNew)
    );
    Bus.on('saved', () =>
      Project.unsaved
        ? this.projectStatus(
            "This browser can't keep your changes (its storage is full): use Save project",
            true
          )
        : this.projectStatus('')
    );
    // folders a project just opened still lacks: the line goes as they're added
    for (const name of ['media', 'images'])
      Bus.on(name, () => this.missingShown && this.nextFrame('missing', () => this.refreshMissing()));
  },

  projectStatus(text, error = false) {
    this.missingShown = false;
    const line = $('#project-status');
    line.textContent = text;
    line.classList.toggle('error', error);
  },

  /* a few names, and how many more */
  nameList(names) {
    const more = names.length - 4;
    return names.slice(0, 4).join(', ') + (more > 0 ? ` and ${more} more` : '');
  },

  /* Give the user a file through the browser's downloads. */
  downloadFile(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = el('a', { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  },

  /* Download the project as videoarray-project.json. */
  saveProjectFile() {
    const json = JSON.stringify(Project.data, null, 2);
    this.downloadFile(new Blob([json], { type: 'application/json' }), 'videoarray-project.json');
  },

  /* Save with clips (Bundle.save): Chrome's save dialog, straight to disk; the button cancels meanwhile. Without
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
    const name = `videoarray-${day}.zip`;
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
      this.saveWithClipsButton.textContent = 'Cancel save';
      this.projectStatus('Saving…');
      const gb = (bytes) =>
        bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.ceil(bytes / 1e6)} MB`;
      const { blob, clips, left } = await Bundle.save(
        handle && (await handle.createWritable()),
        (done, total) =>
          this.projectStatus(`${this.asciiBar(total ? done / total : 1, 12)} ${gb(done)} of ${gb(total)}`)
      );
      if (blob) this.downloadFile(blob, name);
      const missing = [...new Set([...left, ...(absent ? [absent] : [])])];
      const lacks = missing.length ? `. Left out: ${this.nameList(missing)}` : '';
      this.projectStatus(`Saved with ${plural(clips, 'clip')}${lacks}`, missing.length > 0);
      if (handle) await Bundle.savedOver(handle);
    } catch (error) {
      if (error && error.name === 'AbortError') this.projectStatus('Save cancelled');
      else this.projectStatus(`Couldn't save: ${errorText(error)}`, true);
    } finally {
      this.choosingSave = false;
      this.saveWithClipsButton.textContent = 'Save with clips';
    }
  },

  /* Open project: Chrome's file picker, so a zip is remembered for next time; the classic one (`input`) where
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

  /* Open a saved project: a .json, or a .zip with its clips (`handle`: to remember the zip). */
  async openProjectFile(file, handle = null) {
    if (Bundle.saving) return; // its progress shows: opening would change what is being saved
    this.projectStatus('Opening…');
    const zip = /\.zip$/i.test(file.name);
    this.openedNote = zip && !handle ? ". Chrome can't remember this zip: open it again next time" : '';
    try {
      if (zip)
        await Bundle.open(file, handle, (done, total) => this.projectStatus(`Opening… ${done} / ${total}`));
      else {
        const data = JSON.parse(await file.text());
        if (!data || !Array.isArray(data.cells)) throw new Error('It has no composition in it');
        Project.replace(data);
      }
      this.refreshMissing();
    } catch (error) {
      this.projectStatus('');
      alert(`Couldn't open ${file.name}.\n${errorText(error)}`);
    }
  },

  /* Under the buttons after opening a project: the folders it uses that aren't in the library. */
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
