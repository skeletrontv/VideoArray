/* panels/project.js: the Project section (left panel): save the composition to a .json file, open one, undo,
 * redo, and start a new one.
 *
 * Adds to UI: buildProject, saveProjectFile, openProjectFile, refreshUndo
 *
 * The project itself is Project's (core.js): kept in this browser after every change, with its undo history.
 */
'use strict';

UI.SECTION_INFO.project =
  "The composition is kept in this browser between visits. Clips aren't: add the same folders again and cells reconnect to them.\n\nSave project writes a .json file you can open later or on another machine.";

Object.assign(UI, {
  buildProject() {
    const fileInput = el('input', {
      type: 'file',
      hidden: true,
      accept: '.json,application/json',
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
      this.button('Open project', () => fileInput.click()),
      (this.undoButton = this.button('↶ Undo', () => Project.undo())),
      (this.redoButton = this.button('↷ Redo', () => Project.redo())),
      this.button('New', startNew)
    );
  },

  /* Download the project as videoarray-project.json. */
  saveProjectFile() {
    const blob = new Blob([JSON.stringify(Project.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = el('a', { href: url, download: 'videoarray-project.json' });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },

  async openProjectFile(file) {
    try {
      Project.replace(JSON.parse(await file.text()));
    } catch (error) {
      alert(`That file isn't a VideoArray project.\n${errorText(error)}`);
    }
  },

  refreshUndo() {
    this.undoButton.disabled = !Project.history.past.length;
    this.redoButton.disabled = !Project.history.future.length;
  },
});
