/* panels/scenes.js: the Scenes section (left): saved scenes and the timeline.
 *
 * Adds to UI: buildScenes, loadScene, refreshScenes, refreshSceneNow
 */
'use strict';

UI.SECTION_INFO.scenes =
  'Save the grid as it is (cells, sources, Swaps, Look, Frame, Logos, Mosh) as a scene, and play scenes one after another on the timeline.\n\nLoad puts a scene back to edit; Update saves what you have now into it.\n\nThe timeline repeats after its last scene. Each change is a cut, a dip to black or white, or a TV transition. Output size, frame rate, sound and loop stay the same for every scene. Fit render length sets the render to one pass of the timeline; with Seamless loop on, the change from the last scene back to the first is part of the loop.';

Object.assign(UI, {
  buildScenes() {
    const save = (what = 'scenes') => Project.changed(what);
    const S = (this.scenesUi = {
      list: el('div.scene-list'),
      timeline: el('div.scene-list'),
      on: el('input', {
        type: 'checkbox',
        onchange: (event) => {
          Project.data.timeline.on = event.target.checked;
          save();
        },
      }),
      transition: this.select(Object.entries(SCENE_TRANSITIONS), (value) => {
        Project.data.timeline.transition = value;
        save();
      }),
      length: this.number({ min: 0, max: 10, step: 0.1 }, (value) => {
        Project.data.timeline.length = clamp(value || 0, 0, 10);
        save();
      }),
      total: el('span.unit'),
      now: el('div.note'),
      note: el('div.note'),
    });
    S.body = el(
      'div',
      {},
      el('div.blend-head', {}, 'Timeline'),
      S.timeline,
      el(
        'div.buttons',
        {},
        this.button(
          '+ Add',
          () => {
            const scenes = Project.data.scenes;
            if (!scenes.length) return;
            const items = Project.data.timeline.items;
            const last = items[items.length - 1];
            const next = last
              ? scenes[(scenes.findIndex((s) => s.id === last.scene) + 1) % scenes.length]
              : scenes[0];
            items.push({ scene: next.id, length: last ? last.length : 10 });
            save();
          },
          '.small'
        ),
        this.button(
          'Fit render length',
          () => {
            const total = Scenes.total(Project.data);
            if (total > 0) {
              Project.data.exportDuration = Math.round(total * 100) / 100;
              save('export');
            }
          },
          '.small'
        )
      ),
      this.check(S.on, 'Play the timeline'),
      this.row('Change', S.transition),
      this.row('Over', S.length, el('span.unit', {}, 's'), S.total),
      S.now,
      S.note
    );
    $('#scenes').append(
      S.list,
      el(
        'div.buttons',
        {},
        this.button('Save as scene', () => {
          const scenes = Project.data.scenes;
          const name = `Scene ${scenes.length + 1}`;
          scenes.push({
            id: `s${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`,
            name,
            data: Scenes.snapshot(Project.data),
          });
          save();
        })
      ),
      S.body
    );
    Bus.on('tick', () => this.refreshSceneNow());
  },

  /* the working setup becomes `scene` (and the timeline stops, so what you edit is what you see) */
  loadScene(scene) {
    const project = Project.data;
    Object.assign(project, JSON.parse(JSON.stringify(scene.data)));
    project.timeline.on = false;
    Project.resizeCells(project);
    Preview.selected = new Set([0]);
    Project.changed('all');
  },

  refreshScenes() {
    const S = this.scenesUi;
    const project = Project.data;
    const scenes = project.scenes;
    const timeline = project.timeline;
    S.list.textContent = '';
    scenes.forEach((scene, index) => {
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
      S.list.append(
        el(
          'div.scene-row',
          {},
          el('span.scene-grid', {}, `${scene.data.cols}×${scene.data.rows}`),
          name,
          this.button('Load', () => this.loadScene(scene), '.small'),
          this.button(
            'Update',
            () => {
              scene.data = Scenes.snapshot(project);
              Project.changed('scenes');
            },
            '.small'
          ),
          this.button(
            '×',
            () => {
              if (!confirm(`Delete ${scene.name}?`)) return;
              scenes.splice(index, 1);
              timeline.items = timeline.items.filter((item) => item.scene !== scene.id);
              Project.changed('scenes');
            },
            '.small.quiet'
          )
        )
      );
    });
    if (!scenes.length)
      S.list.append(el('div.note', {}, 'No scenes yet. Set up the grid, then save it as a scene.'));
    S.body.hidden = !scenes.length;

    S.timeline.textContent = '';
    timeline.items.forEach((item, index) => {
      const move = (by) => {
        const items = timeline.items;
        const to = index + by;
        if (to < 0 || to >= items.length) return;
        [items[index], items[to]] = [items[to], items[index]];
        Project.changed('scenes');
      };
      const pick = this.select(
        scenes.map((scene) => [scene.id, scene.name]),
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
      S.timeline.append(
        el(
          'div.scene-row',
          {},
          el('span.scene-grid', {}, `${index + 1}.`),
          pick,
          length,
          el('span.unit', {}, 's'),
          this.button('↑', () => move(-1), '.small.quiet'),
          this.button('↓', () => move(1), '.small.quiet'),
          this.button(
            '×',
            () => {
              timeline.items.splice(index, 1);
              Project.changed('scenes');
            },
            '.small.quiet'
          )
        )
      );
    });
    S.on.checked = timeline.on;
    S.on.disabled = !Scenes.items(project).length;
    S.transition.value = timeline.transition;
    if (document.activeElement !== S.length) S.length.value = timeline.length;
    const total = Scenes.total(project);
    S.total.textContent = total ? `· total ${fmtTime(total)}` : '';
    S.note.textContent = Scenes.on(project)
      ? 'The preview plays the timeline. Load a scene (or turn this off) to edit.'
      : '';
    S.note.hidden = !Scenes.on(project);
    this.refreshSceneNow();
  },

  refreshSceneNow() {
    const S = this.scenesUi;
    if (!S) return;
    const project = Project.data;
    const span = Scenes.on(project) ? Scenes.span(project, Clock.time) : null;
    S.now.hidden = !span;
    if (!span) return;
    const shown = Scenes.at(project, Clock.time);
    S.now.textContent = `▶ ${span.index + 1}. ${shown.sceneName} · ${fmtTime(Clock.time - span.start)} / ${fmtTime(
      span.end - span.start
    )}`;
  },
});
