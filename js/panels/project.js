/* panels/project.js: the Project section (left): save / open a project file, undo and redo.
 *
 * Adds to UI: buildProject, refreshUndo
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

  refreshUndo() {
    this.undoButton.disabled = !Project.history.past.length;
    this.redoButton.disabled = !Project.history.future.length;
  },
});
