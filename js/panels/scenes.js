/* panels/scenes.js: the Scenes section (left panel, Scenes view): the project's named scenes. Click one to open
 * it; the open scene is what the preview and the right panel show and edit, and every edit is kept in it.
 *
 * Adds to UI: buildScenes, newScene, openScene, refreshScenes, sceneRow, copyScenes, removeScenes, refreshSceneNow
 *
 * A scene is a snapshot of the grid's settings (Scenes.snapshot, SCENE_KEYS in scenes.js). Opening one copies it
 * into the working setup and sets Project.data.openScene; Project.changed copies each edit back (Scenes.syncOpen).
 * The sequence that plays scenes on layers is panels/sequencer.js.
 */
'use strict';

UI.SECTION_INFO.scenes =
  'A scene is one way of filling the grid: its cells and their sources, matrix groups, Transitions, Look, Frame, Logos and Mosh.\n\nClick a scene to open it. The preview and the right panel then show it, and every change you make is kept in it. Rename a scene by typing in its name. ⧉ makes a copy, × deletes it. Ctrl + click picks one more scene, Shift + click a run: ⧉ and × on one of them then do all.\n\n+ New scene saves what you see now as a new scene and opens it.\n\nOutput size, grid, frame rate, sound, loop and the wall belong to the project and are the same in every scene (a scene can have a grid of its own: Composition, This scene only). Arrange scenes over time in the Sequencer. With no sequence, Render renders the open scene.';

Object.assign(UI, {
  buildScenes() {
    const controls = (this.scenesUi = {
      list: el('div.scene-list'),
      note: el('div.note'),
      play: this.button('▶ Play the whole show', () => this.setView('sequencer')), // (there is a sequence)
      now: el('div.note'), // which scene the sequence is playing (Sequencer view)
    });
    this.scenePicks = new Picks(controls.list, { remove: (ids) => this.removeScenes(ids) });
    $('#scenes').append(
      controls.list,
      el(
        'div.buttons',
        {},
        this.button('+ New scene', () => this.newScene())
      ),
      controls.note,
      el('div.buttons', {}, controls.play),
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

  /* The working setup becomes `scene`, and edits go into it from now on. */
  openScene(scene) {
    const project = Project.data;
    if (project.openScene === scene.id) return;
    // a scene saved before Cells: Fill has 16:9 cells, whatever the working setup had
    Object.assign(
      project,
      { cellsFill: false, ownGrid: false, gothic: Gothic.defaults() },
      Scenes.dataOf(project, scene)
    );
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
      const { scenes, openScene } = project;
      const shown = scenes.map((scene) => [scene.name, Scenes.gridName(project, scene)]);
      if (this.whenChanged('scenes', [shown, openScene], [project, ...scenes])) {
        controls.list.textContent = '';
        controls.list.append(...scenes.map((scene, index) => this.sceneRow(scene, index)));
      }
    } else {
      // a name being typed in stays; only which scene is open moves
      for (const row of controls.list.children)
        row.classList.toggle('open', row.dataset.scene === project.openScene);
    }
    this.scenePicks.follow(project.openScene || '');
    controls.note.textContent = !project.scenes.length
      ? 'No scenes yet. Fill the grid, then make it a scene.'
      : project.openScene
        ? ''
        : 'Editing the working setup (not a scene). Click a scene to open it.';
    controls.note.hidden = !controls.note.textContent;
    this.refreshSceneNow();
  },

  /* A scene: its name (click to open, type to rename), its grid, ⧉ copy and × delete. */
  sceneRow(scene, index) {
    const project = Project.data;
    const open = project.openScene === scene.id;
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
    const row = el(
      `div.scene-row${open ? '.open' : ''}`,
      { dataset: { scene: scene.id } },
      el('span.scene-grid', {}, Scenes.gridName(project, scene)),
      name,
      this.button('⧉', () => this.copyScenes(this.scenePicks.on(scene.id)), '.small.quiet'),
      this.button('×', () => this.removeScenes(this.scenePicks.on(scene.id)), '.small.quiet')
    );
    return this.scenePicks.row(row, scene.id);
  },

  /* a copy of each, right after it */
  copyScenes(ids) {
    const project = Project.data;
    project.scenes = project.scenes.flatMap((scene) => {
      if (!ids.includes(scene.id)) return [scene];
      const data = JSON.parse(JSON.stringify(scene.data));
      return [scene, { id: uid('s'), name: `${scene.name} copy`, data }];
    });
    Project.changed('scenes', { apart: true });
  },

  /* those scenes and their bars, asking first */
  removeScenes(ids) {
    const project = Project.data;
    const gone = new Set(ids);
    const scenes = project.scenes.filter((scene) => gone.has(scene.id));
    if (!scenes.length) return;
    const one = scenes.length === 1;
    const used = project.timeline.bars.filter((bar) => gone.has(bar.scene)).length;
    const what = one ? scenes[0].name : `${scenes.length} scenes`;
    const on = used ? ` ${one ? "It's" : "They're"} on the sequence ${plural(used, 'time')}.` : '';
    if (!confirm(`Delete ${what}?${on}`)) return;
    project.scenes = project.scenes.filter((scene) => !gone.has(scene.id));
    project.timeline.bars = project.timeline.bars.filter((bar) => !gone.has(bar.scene));
    if (gone.has(project.openScene)) project.openScene = null;
    Project.changed('scenes', { apart: true });
  },

  /* "▶ Opening grid + takeover · 0:04.2" while the sequence plays (every tick). */
  refreshSceneNow() {
    const controls = this.scenesUi;
    if (!controls) return;
    const project = Project.data;
    const on = Scenes.on(project);
    controls.now.hidden = !on;
    controls.play.hidden = on || !Scenes.bars(project).length;
    if (on) {
      const shown = Preview.shown && Preview.shown.sceneName; // (the preview knows whether it's past midnight)
      controls.now.textContent = `▶ ${shown || Scenes.at(project, Clock.time, Clock.lap).sceneName}`;
    }
    if (this.refreshSequenceNow) this.refreshSequenceNow();
  },
});
