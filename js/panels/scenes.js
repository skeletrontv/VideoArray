/* panels/scenes.js: the Scenes section (left panel): saved scenes, and the timeline that plays them in turn.
 *
 * Adds to UI: buildScenes, saveScene, addTimelineItem, loadScene, refreshScenes, sceneRow, timelineRow,
 *             refreshSceneNow
 *
 * A scene is a snapshot of the grid's settings (Scenes.snapshot, SCENE_KEYS in scenes.js); the timeline is
 * Project.data.timeline: { on, transition, length, items: [{ scene: id, length }] }. Scenes.at draws it.
 */
'use strict';

UI.SECTION_INFO.scenes =
  'Save the grid as it is (cells, sources, Transitions, Look, Frame, Logos, Mosh) as a scene, and play scenes one after another on the timeline.\n\nLoad puts a scene back to edit; Update saves what you have now into it.\n\nThe timeline repeats after its last scene. Each change is a cut, a dip to black or white, or a TV transition. Output size, frame rate, sound and loop stay the same for every scene. Fit render length sets the render to one pass of the timeline; with Seamless loop on, the change from the last scene back to the first is part of the loop.';

Object.assign(UI, {
  buildScenes() {
    const timeline = () => Project.data.timeline;
    const controls = (this.scenesUi = {
      list: el('div.scene-list'), //     the saved scenes
      timeline: el('div.scene-list'), // the timeline's items
      on: el('input', {
        type: 'checkbox',
        onchange: (event) => {
          timeline().on = event.target.checked;
          Project.changed('scenes');
        },
      }),
      transition: this.select(Object.entries(SCENE_TRANSITIONS), (value) => {
        timeline().transition = value;
        Project.changed('scenes');
      }),
      length: this.number({ min: 0, max: 10, step: 0.1 }, (value) => {
        timeline().length = clamp(value || 0, 0, 10);
        Project.changed('scenes');
      }),
      total: el('span.unit'),
      now: el('div.note'), //  which scene is playing (while the timeline plays)
      note: el('div.note'),
    });
    const fitRenderLength = () => {
      const total = Scenes.total(Project.data);
      if (total <= 0) return;
      Project.data.exportDuration = Math.round(total * 100) / 100;
      Project.changed('export');
    };
    // the timeline's part, shown once there are scenes
    controls.body = el(
      'div',
      {},
      el('div.blend-head', {}, 'Timeline'),
      controls.timeline,
      el(
        'div.buttons',
        {},
        this.button('+ Add', () => this.addTimelineItem(), '.small'),
        this.button('Fit render length', fitRenderLength, '.small')
      ),
      this.check(controls.on, 'Play the timeline'),
      this.row('Change', controls.transition),
      this.row('Over', controls.length, el('span.unit', {}, 's'), controls.total),
      controls.now,
      controls.note
    );
    $('#scenes').append(
      controls.list,
      el(
        'div.buttons',
        {},
        this.button('Save as scene', () => this.saveScene())
      ),
      controls.body
    );
    Bus.on('tick', () => this.refreshSceneNow());
  },

  /* The working setup becomes a new scene. */
  saveScene() {
    const scenes = Project.data.scenes;
    scenes.push({ id: uid('s'), name: `Scene ${scenes.length + 1}`, data: Scenes.snapshot(Project.data) });
    Project.changed('scenes');
  },

  /* A new timeline item: the scene after the last item's, for as long as it. */
  addTimelineItem() {
    const scenes = Project.data.scenes;
    if (!scenes.length) return;
    const items = Project.data.timeline.items;
    const last = items[items.length - 1];
    const next = last
      ? scenes[(scenes.findIndex((scene) => scene.id === last.scene) + 1) % scenes.length]
      : scenes[0];
    items.push({ scene: next.id, length: last ? last.length : 10 });
    Project.changed('scenes');
  },

  /* The working setup becomes `scene` (and the timeline stops, so what you edit is what you see). */
  loadScene(scene) {
    const project = Project.data;
    Object.assign(project, JSON.parse(JSON.stringify(scene.data)));
    project.timeline.on = false;
    Project.resizeCells(project);
    Preview.selected = new Set([0]);
    Project.changed('all');
  },

  refreshScenes() {
    const controls = this.scenesUi;
    const project = Project.data;
    const timeline = project.timeline;
    controls.list.textContent = '';
    controls.list.append(...project.scenes.map((scene, index) => this.sceneRow(scene, index)));
    if (!project.scenes.length)
      controls.list.append(el('div.note', {}, 'No scenes yet. Set up the grid, then save it as a scene.'));
    controls.body.hidden = !project.scenes.length;

    controls.timeline.textContent = '';
    controls.timeline.append(...timeline.items.map((item, index) => this.timelineRow(item, index)));
    controls.on.checked = timeline.on;
    controls.on.disabled = !Scenes.items(project).length;
    controls.transition.value = timeline.transition;
    if (document.activeElement !== controls.length) controls.length.value = timeline.length;
    const total = Scenes.total(project);
    controls.total.textContent = total ? `· total ${fmtTime(total)}` : '';
    controls.note.textContent = Scenes.on(project)
      ? 'The preview plays the timeline. Load a scene (or turn this off) to edit.'
      : '';
    controls.note.hidden = !Scenes.on(project);
    this.refreshSceneNow();
  },

  /* A saved scene: its grid, its name (editable), Load, Update (save the working setup into it) and ×. */
  sceneRow(scene, index) {
    const project = Project.data;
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
    const update = () => {
      scene.data = Scenes.snapshot(project);
      Project.changed('scenes');
    };
    const remove = () => {
      if (!confirm(`Delete ${scene.name}?`)) return;
      project.scenes.splice(index, 1);
      project.timeline.items = project.timeline.items.filter((item) => item.scene !== scene.id);
      Project.changed('scenes');
    };
    return el(
      'div.scene-row',
      {},
      el('span.scene-grid', {}, `${scene.data.cols}×${scene.data.rows}`),
      name,
      this.button('Load', () => this.loadScene(scene), '.small'),
      this.button('Update', update, '.small'),
      this.button('×', remove, '.small.quiet')
    );
  },

  /* A timeline item: which scene, for how long, ↑ ↓ to move it and × to take it out. */
  timelineRow(item, index) {
    const items = Project.data.timeline.items;
    const move = (by) => {
      const to = index + by;
      if (to < 0 || to >= items.length) return;
      [items[index], items[to]] = [items[to], items[index]];
      Project.changed('scenes');
    };
    const pick = this.select(
      Project.data.scenes.map((scene) => [scene.id, scene.name]),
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
    const remove = () => {
      items.splice(index, 1);
      Project.changed('scenes');
    };
    return el(
      'div.scene-row',
      {},
      el('span.scene-grid', {}, `${index + 1}.`),
      pick,
      length,
      el('span.unit', {}, 's'),
      this.button('↑', () => move(-1), '.small.quiet'),
      this.button('↓', () => move(1), '.small.quiet'),
      this.button('×', remove, '.small.quiet')
    );
  },

  /* "▶ 2. Scene 3 · 0:04.2 / 0:10.0" while the timeline plays (every tick). */
  refreshSceneNow() {
    const controls = this.scenesUi;
    if (!controls) return;
    const project = Project.data;
    const span = Scenes.on(project) ? Scenes.span(project, Clock.time) : null;
    controls.now.hidden = !span;
    if (!span) return;
    const shown = Scenes.at(project, Clock.time);
    const into = fmtTime(Clock.time - span.start);
    controls.now.textContent = `▶ ${span.index + 1}. ${shown.sceneName} · ${into} / ${fmtTime(span.end - span.start)}`;
  },
});
