/* panels/scenes.js: the Scenes section (left panel, Scenes view): the project's named scenes. Click one to open
 * it into the working setup, which the preview and the right panel show and edit; Save keeps the edits in it.
 *
 * Adds to UI: buildScenes, newScene, openScene, saveScene, revertScene, refreshScenes, sceneRow, refreshSceneNow
 *
 * A scene is a snapshot of the grid's settings (Scenes.snapshot, SCENE_KEYS in scenes.js). Opening one copies it
 * into the working setup and sets Project.data.openScene. Edits change only the working setup: the scene (and
 * the sequence that plays it) changes when you press Save (Scenes.save); Revert opens it again as saved.
 * Opening another scene over unsaved edits asks first. The sequence is panels/sequencer.js.
 */
'use strict';

UI.SECTION_INFO.scenes =
  'A scene is one way of filling the grid: its cells and their sources, matrix groups, Transitions, Look, Frame, Logos and Mosh.\n\nClick a scene to open it. The preview and the right panel then show it. Your changes stay out of the scene until you press Save (the scene shows • while it has unsaved changes); Revert goes back to the scene as saved. The Sequencer only ever plays saved scenes. Rename a scene by typing in its name. ⧉ makes a copy, × deletes it.\n\n+ New scene saves what you see now as a new scene and opens it.\n\nOutput size, frame rate, sound, loop and the wall belong to the project and are the same in every scene. Arrange scenes over time in the Sequencer. With no sequence, Render renders what you see in Scenes.';

Object.assign(UI, {
  buildScenes() {
    const controls = (this.scenesUi = {
      list: el('div.scene-list'),
      note: el('div.note'),
      now: el('div.note'), // which scene the sequence is playing (Sequencer view)
    });
    $('#scenes').append(
      controls.list,
      el(
        'div.buttons',
        {},
        this.button('+ New scene', () => this.newScene()),
        (controls.save = this.button('Save', () => this.saveScene())),
        (controls.revert = this.button('Revert', () => this.revertScene(), '.quiet'))
      ),
      controls.note,
      controls.now
    );
    Bus.on('tick', () => this.refreshSceneNow());
  },

  /* What you see now becomes a new scene, and opens. */
  newScene() {
    const project = Project.data;
    const scenes = project.scenes;
    let n = scenes.length + 1;
    while (scenes.some((scene) => scene.name === `Scene ${n}`)) n++;
    const scene = { id: uid('s'), name: `Scene ${n}`, data: Scenes.snapshot(project) };
    scenes.push(scene);
    project.openScene = scene.id;
    Project.changed('scenes', { apart: true });
  },

  /* Save: the open scene becomes what you see now (the sequence plays it from then on). */
  saveScene() {
    if (!Scenes.dirty(Project.data)) return;
    if (Scenes.save(Project.data)) Project.changed('scenes', { apart: true });
  },

  /* Revert: back to the open scene as saved. */
  revertScene() {
    const scene = Scenes.find(Project.data, Project.data.openScene);
    if (scene && Scenes.dirty(Project.data)) this.openScene(scene, { force: true });
  },

  /* The working setup becomes a copy of `scene` (unsaved edits to the open one: asks first). */
  openScene(scene, { force = false } = {}) {
    const project = Project.data;
    if (project.openScene === scene.id && !force) return;
    if (!force && Scenes.dirty(project)) {
      const open = Scenes.find(project, project.openScene);
      if (!confirm(`${open.name} has unsaved changes. Open ${scene.name} and lose them?`)) {
        this.refreshScenes();
        return;
      }
    }
    Object.assign(project, JSON.parse(JSON.stringify(scene.data)));
    project.openScene = scene.id;
    project.timeline.on = false;
    Project.resizeCells(project);
    Preview.selected = new Set([0]);
    Project.changed('all');
  },

  refreshScenes() {
    const controls = this.scenesUi;
    const project = Project.data;
    const focused = document.activeElement;
    if (!(focused && controls.list.contains(focused) && focused.matches('input'))) {
      controls.list.textContent = '';
      controls.list.append(...project.scenes.map((scene, index) => this.sceneRow(scene, index)));
    } else {
      // a name being typed in stays; only which scene is open moves
      for (const row of controls.list.children) {
        const open = row.dataset.scene === project.openScene;
        row.classList.toggle('open', open);
        row.classList.toggle('dirty', open && Scenes.dirty(project));
      }
    }
    const dirty = Scenes.dirty(project);
    controls.save.disabled = !dirty;
    controls.revert.disabled = !dirty;
    controls.note.textContent = !project.scenes.length
      ? 'No scenes yet. Fill the grid, then make it a scene.'
      : project.openScene
        ? dirty
          ? 'Unsaved changes: Save keeps them in the scene.'
          : ''
        : 'Editing the working setup (not a scene). Click a scene to open it.';
    controls.note.hidden = !controls.note.textContent;
    this.refreshSceneNow();
  },

  /* A scene: its name (click to open, type to rename), its grid, ⧉ copy and × delete. */
  sceneRow(scene, index) {
    const project = Project.data;
    const open = project.openScene === scene.id;
    const dirty = open && Scenes.dirty(project);
    const name = el('input', {
      type: 'text',
      value: scene.name,
      spellcheck: false,
      maxLength: 40,
      title: 'Click to open; type to rename',
      onfocus: () => this.openScene(scene),
      onchange: (event) => {
        scene.name = event.target.value.trim() || `Scene ${index + 1}`;
        Project.changed('scenes');
      },
      onkeydown: (event) => event.key === 'Enter' && event.target.blur(),
    });
    const copy = () => {
      const made = { id: uid('s'), name: `${scene.name} copy`, data: JSON.parse(JSON.stringify(scene.data)) };
      project.scenes.splice(index + 1, 0, made);
      Project.changed('scenes', { apart: true });
    };
    const remove = () => {
      const used = project.timeline.bars.filter((bar) => bar.scene === scene.id).length;
      if (!confirm(`Delete ${scene.name}?${used ? ` It's on the sequence ${plural(used, 'time')}.` : ''}`))
        return;
      project.scenes.splice(index, 1);
      project.timeline.bars = project.timeline.bars.filter((bar) => bar.scene !== scene.id);
      if (open) project.openScene = null;
      Project.changed('scenes', { apart: true });
    };
    return el(
      `div.scene-row${open ? '.open' : ''}${dirty ? '.dirty' : ''}`,
      { dataset: { scene: scene.id } },
      el('span.scene-grid', {}, `${scene.data.cols}×${scene.data.rows}`),
      name,
      this.button('⧉', copy, '.small.quiet'),
      this.button('×', remove, '.small.quiet')
    );
  },

  /* "▶ Opening grid + takeover · 0:04.2" while the sequence plays (every tick). */
  refreshSceneNow() {
    const controls = this.scenesUi;
    if (!controls) return;
    const project = Project.data;
    const on = Scenes.on(project);
    controls.now.hidden = !on;
    if (on) controls.now.textContent = `▶ ${Scenes.at(project, Clock.time, Clock.lap).sceneName}`;
    if (this.refreshSequenceNow) this.refreshSequenceNow();
  },
});
