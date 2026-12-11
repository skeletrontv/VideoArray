/* panels/sequencer.js: the Sequencer view: the scenes to place (left), the layered timeline under the preview,
 * the selected bar and the sequence's settings (right), with its seed.
 *
 * Adds to UI: buildSequencer, sequenceLength, addBar, addSceneBar, addRandomBar, selectedBar, refreshSequencer,
 *             laneRow, barNode, barPointer, refreshBar, randomRows, refreshSequenceSettings, refreshSequenceNow
 *
 * The sequence is Project.data.timeline (see scenes.js): bars on layers, layer 0 the base. Drag a scene from the
 * left onto a layer (or click it: it lands on the selected layer at the playhead); drag a bar to move it, its
 * right edge to resize it (both snap to other bars' edges and the playhead); click one to edit it on the right.
 * A random bar shows its takeovers for this pass as marks along its bottom (how tall: how many cells).
 */
'use strict';

UI.SECTION_INFO.sequence =
  'Drag a scene onto a layer of the timeline under the preview (or click it: it goes on the selected layer at the playhead).\n\nThe bottom layer (Base) plays one scene at a time over the whole grid. A scene on a higher layer covers the cells it claims, all of them or only its matrix groups, and the layers below show through the rest. The top layer wins.\n\n+ Random takeover adds a bar that is a rule, not a fixed clip: every so often, for a while, it takes over some cells with one source. The seed decides when, how long and which cells.';
UI.SECTION_INFO.bar =
  "The bar selected on the timeline. Start and Length are in seconds.\n\nCovers (higher layers): All cells, or only the cells in the scene's matrix groups, so the layers below show in the others.\n\nA random takeover rolls, from the seed: a wait (Every), a length (Lasts), how many cells (Cells) and whether it happens (Chance), over and over until the bar ends. Reroll rolls this bar again without changing the seed.";
UI.SECTION_INFO['sequence-settings'] =
  'Play the sequence: the preview and the render play the sequence (the Scenes view always shows the open scene).\n\nChange: how the base layer goes from one scene to the next (a cut, a dip, or a TV transition), over this many seconds. Takeovers cut in and out.\n\nSeed: everything random on the sequence comes from it, so the same seed always gives the same render. Copy one you liked to keep it; type it back to get that render again.\n\nNew roll each lap: in the preview, random bars roll afresh every time the preview loops (for a wall running live). The render always uses the seed as it is.\n\nThe sequence repeats after its last bar. Fit render length makes the render one pass of it.';

Object.assign(UI, {
  SEQ_LABEL: 110, // px: the layer names on the left of the lanes

  buildSequencer() {
    const timeline = () => Project.data.timeline;
    this.seq = { selected: null, layer: 0, drag: null };

    // left: the scenes to place, and a random takeover
    const scenes = el('div.scene-list');
    $('#sequence').append(
      scenes,
      el(
        'div.buttons',
        {},
        this.button('+ Random takeover', () => this.addRandomBar(), '.small')
      ),
      el('div.note', {}, 'Drag a scene onto a layer.')
    );
    this.seq.scenes = scenes;

    // under the preview: the lanes
    const box = $('#sequencer');
    const ruler = el('div.seq-ruler');
    const lanes = el('div.seq-lanes');
    const playhead = el('div.seq-playhead');
    const body = el('div.seq-body', {}, ruler, lanes, playhead);
    box.append(body);
    Object.assign(this.seq, { ruler, lanes, playhead, body });
    // a click on the ruler moves the playhead
    ruler.addEventListener('pointerdown', (event) => {
      const at = this.seqTimeAt(event.clientX);
      if (at !== null) Clock.seek(this.frameTime ? this.frameTime(at) : at);
    });

    // right: the selected bar, and the sequence's settings
    this.seq.bar = $('#bar');
    const settings = (this.seq.settings = {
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
      seed: el('input.seed', {
        type: 'text',
        spellcheck: false,
        inputMode: 'numeric',
        title: 'The seed: type one to get its render back',
        onchange: (event) => {
          const value = parseInt(String(event.target.value).replace(/\D/g, ''), 10);
          if (Number.isFinite(value)) {
            timeline().seed = value % 1e9;
            Project.changed('scenes', { apart: true });
          } else this.refreshSequenceSettings();
        },
      }),
      live: el('input', {
        type: 'checkbox',
        onchange: (event) => {
          timeline().live = event.target.checked;
          Project.changed('scenes');
        },
      }),
      total: el('span.unit'),
    });
    $('#sequence-settings').append(
      this.check(settings.on, 'Play the sequence'),
      this.row('Change', settings.transition),
      this.row('Over', settings.length, el('span.unit', {}, 's')),
      this.row(
        'Seed',
        settings.seed,
        this.button(
          'Copy',
          () => navigator.clipboard && navigator.clipboard.writeText(String(timeline().seed)).catch(() => {}),
          '.small'
        ),
        this.button(
          '⟳ New',
          () => {
            timeline().seed = newSeed() % 100000;
            Project.changed('scenes', { apart: true });
          },
          '.small'
        )
      ),
      this.check(settings.live, 'New roll each lap (preview)'),
      el(
        'div.buttons',
        {},
        this.button(
          'Fit render length',
          () => {
            const total = Scenes.total(Project.data);
            if (total <= 0) return;
            Project.data.exportDuration = Math.round(total * 100) / 100;
            Project.changed('export');
          },
          '.small'
        ),
        this.button(
          '+ Layer',
          () => {
            timeline().layers = Math.min(8, timeline().layers + 1);
            Project.changed('scenes');
          },
          '.small'
        )
      ),
      settings.total
    );

    window.addEventListener('pointermove', (event) => this.barPointer('move', event));
    window.addEventListener('pointerup', (event) => this.barPointer('up', event));
    window.addEventListener('resize', () => this.view === 'sequencer' && this.refreshSequencer());
  },

  /* the seconds the lanes show: a pass of the sequence or the render, whichever is longer */
  sequenceLength() {
    const project = Project.data;
    return Math.max(10, Scenes.total(project), project.exportDuration || 0);
  },

  /* the time under the pointer at screen x (on the lanes), or null off them */
  seqTimeAt(clientX) {
    const rect = this.seq.ruler.getBoundingClientRect();
    const left = rect.left + this.SEQ_LABEL;
    const width = rect.width - this.SEQ_LABEL;
    if (width <= 0) return null;
    return clamp((clientX - left) / width, 0, 1) * this.sequenceLength();
  },

  addBar(bar) {
    const timeline = Project.data.timeline;
    const made = Object.assign({ id: uid('b'), layer: this.seq.layer, start: 0, length: 10 }, bar);
    made.start = Math.max(0, Math.round(made.start * 10) / 10);
    timeline.bars.push(made);
    timeline.layers = Math.max(timeline.layers, made.layer + 1);
    this.seq.selected = made.id;
    if (!timeline.on && UI.view === 'sequencer') timeline.on = true;
    Project.changed('scenes', { apart: true });
  },

  /* a scene on `layer` at `start` (the playhead): as long as the gap it lands in allows, 10 s at most */
  addSceneBar(sceneId, layer = this.seq.layer, start = Clock.time) {
    const others = Project.data.timeline.bars.filter(
      (bar) => bar.layer === layer && bar.start > start + 0.05
    );
    const room = others.length ? Math.min(...others.map((bar) => bar.start)) - start : 10;
    this.addBar({
      kind: 'scene',
      scene: sceneId,
      layer,
      start,
      length: clamp(room, 1, 10),
      claim: layer ? 'groups' : 'all',
    });
  },

  addRandomBar() {
    const timeline = Project.data.timeline;
    const layer = Math.max(1, this.seq.layer || timeline.layers - 1);
    const folder = Media.folderList()[0];
    const rule = Object.assign(Scenes.ruleDefaults(), {
      source: folder ? { kind: 'folder', id: folder.id } : null,
      salt: newSeed() % 1000,
    });
    this.addBar({ kind: 'random', layer, start: Clock.time, length: 60, rule });
  },

  selectedBar() {
    return Project.data.timeline.bars.find((bar) => bar.id === this.seq.selected) || null;
  },

  /* The scenes list (left), the lanes, the selected bar and the settings (right). */
  refreshSequencer() {
    if (!this.seq) return;
    const project = Project.data;
    const timeline = project.timeline;
    this.seq.scenes.textContent = '';
    this.seq.scenes.append(
      ...project.scenes.map((scene) =>
        el(
          'button.scene-chip',
          {
            type: 'button',
            draggable: true,
            title: 'Drag onto a layer, or click to add at the playhead',
            ondragstart: (event) => {
              event.dataTransfer.setData('text/x-videoarray-scene', scene.id);
              event.dataTransfer.effectAllowed = 'copy';
            },
            onclick: () => this.addSceneBar(scene.id),
          },
          scene.name
        )
      )
    );
    if (!project.scenes.length)
      this.seq.scenes.append(el('div.note', {}, 'No scenes yet: make some in Scenes.'));

    // the ruler: a label every so many seconds
    const length = this.sequenceLength();
    const width = Math.max(1, this.seq.body.clientWidth - this.SEQ_LABEL);
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => (s / length) * width >= 60) || 600;
    this.seq.ruler.textContent = '';
    this.seq.ruler.append(el('span.seq-corner', {}, 'Layers'));
    for (let t = 0; t <= length + 1e-6; t += step)
      this.seq.ruler.append(
        el(
          'span.seq-tick',
          { style: `left: calc(${this.SEQ_LABEL}px + (100% - ${this.SEQ_LABEL}px) * ${t / length})` },
          fmtTime(t)
        )
      );
    this.seq.lanes.textContent = '';
    for (let layer = timeline.layers - 1; layer >= 0; layer--)
      this.seq.lanes.append(this.laneRow(layer, length));
    this.refreshBar();
    this.refreshSequenceSettings();
    this.refreshSequenceNow();
  },

  laneRow(layer, length) {
    const timeline = Project.data.timeline;
    const lane = el('div.seq-lane');
    const row = el(
      `div.seq-row${layer === this.seq.layer ? '.on' : ''}`,
      {},
      el(
        'button.seq-name',
        { type: 'button', onclick: () => ((this.seq.layer = layer), this.refreshSequencer()) },
        layer === 0 ? 'Base' : `Layer ${layer + 1}`
      ),
      lane
    );
    lane.addEventListener('dragover', (event) => {
      if (event.dataTransfer.types.includes('text/x-videoarray-scene')) {
        event.preventDefault();
        lane.classList.add('drop');
      }
    });
    lane.addEventListener('dragleave', () => lane.classList.remove('drop'));
    lane.addEventListener('drop', (event) => {
      lane.classList.remove('drop');
      const id = event.dataTransfer.getData('text/x-videoarray-scene');
      if (!id) return;
      event.preventDefault();
      this.seq.layer = layer;
      this.addSceneBar(id, layer, Math.round(this.seqTimeAt(event.clientX) * 10) / 10);
    });
    lane.addEventListener('pointerdown', (event) => {
      if (event.target !== lane) return;
      this.seq.layer = layer;
      this.seq.selected = null;
      Clock.seek(this.seqTimeAt(event.clientX));
      this.refreshSequencer();
    });
    const pass = Scenes.pass(
      Project.data,
      Math.floor(Clock.time / Math.max(1e-6, Scenes.total(Project.data)) + 1e-9) || 0,
      Clock.lap
    );
    for (const bar of timeline.bars.filter((b) => (b.layer || 0) === layer)) {
      lane.append(this.barNode(bar, length));
      if (bar.kind === 'random' && bar.rule.source && bar.length > 0) {
        const cells = Project.data.cells.length;
        for (const event of Scenes.events(Project.data, bar, pass, cells))
          lane.append(
            el('div.seq-roll', {
              style: `left: ${(event.start / length) * 100}%; width: ${((event.end - event.start) / length) * 100}%; height: ${6 + (event.cells.length / cells) * 18}px`,
              title: `${plural(event.cells.length, 'cell')} for ${(event.end - event.start).toFixed(1)} s`,
            })
          );
      }
    }
    return row;
  },

  barNode(bar, length) {
    const scene = bar.kind === 'scene' ? Scenes.find(Project.data, bar.scene) : null;
    const name = bar.kind === 'random' ? 'Random takeover' : scene ? scene.name : '(deleted scene)';
    const meta =
      bar.kind === 'random'
        ? `${bar.rule.source ? bar.rule.source.id : 'pick a source'} · every ${bar.rule.every[0]}–${bar.rule.every[1]} s · ${bar.rule.chance}%`
        : (bar.layer || 0) > 0
          ? bar.claim === 'groups'
            ? 'its matrix groups'
            : 'all cells'
          : `${fmtTime(bar.length)}`;
    const node = el(
      `div.seq-bar.${bar.kind}${bar.id === this.seq.selected ? '.on' : ''}`,
      {
        style: `left: ${(bar.start / length) * 100}%; width: ${(bar.length / length) * 100}%`,
        title: `${name}: ${fmtTime(bar.start)} for ${fmtTime(bar.length)}`,
      },
      el('b', {}, name),
      ' ',
      el('span', {}, meta),
      el('span.seq-grip')
    );
    node.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.seq.selected = bar.id;
      this.seq.layer = bar.layer || 0;
      const resize = event.target.classList.contains('seq-grip');
      this.seq.drag = { bar, resize, x: event.clientX, start: bar.start, length: bar.length, moved: false };
      this.refreshSequencer();
    });
    return node;
  },

  /* Dragging a bar ('move'), or its right edge, and letting go ('up': one undo step). */
  barPointer(type, event) {
    const drag = this.seq && this.seq.drag;
    if (!drag) return;
    if (type === 'up') {
      this.seq.drag = null;
      if (drag.moved) Project.changed('scenes', { apart: true });
      return;
    }
    const width = Math.max(1, this.seq.body.clientWidth - this.SEQ_LABEL);
    const length = this.sequenceLength();
    const perPixel = length / width;
    const dt = (event.clientX - drag.x) * perPixel;
    if (!drag.moved && Math.abs(event.clientX - drag.x) < 3) return;
    drag.moved = true;
    // snap to the other bars' edges and the playhead, within 8 px
    const edges = [0, Clock.time];
    for (const other of Project.data.timeline.bars)
      if (other !== drag.bar) edges.push(other.start, other.start + other.length);
    const snap = (t) => {
      const near = edges.find((edge) => Math.abs(edge - t) < 8 * perPixel);
      return near === undefined ? Math.round(t * 10) / 10 : near;
    };
    const bar = drag.bar;
    if (drag.resize) bar.length = Math.max(0.5, snap(drag.start + drag.length + dt) - drag.start);
    else {
      const start = Math.max(0, snap(drag.start + dt));
      const end = snap(drag.start + dt + drag.length);
      bar.start =
        Math.abs(end - (drag.start + dt + drag.length)) < Math.abs(start - (drag.start + dt))
          ? Math.max(0, end - drag.length)
          : start;
    }
    Scenes.stamp++;
    Preview.dirty = true;
    this.refreshSequencer();
  },

  /* The selected bar's settings (right panel). */
  refreshBar() {
    const box = this.seq.bar;
    const focused = document.activeElement;
    if (focused && box.contains(focused) && focused.matches('input[type=number]')) return;
    box.textContent = '';
    const bar = this.selectedBar();
    const section = box.closest('section');
    if (!bar) {
      box.append(el('div.note', {}, 'Click a bar on the timeline to edit it.'));
      return;
    }
    const project = Project.data;
    const changed = () => Project.changed('scenes');
    const field = (value, attributes, set) => {
      const input = this.number(attributes, (v) => {
        set(v);
        changed();
      });
      input.value = value;
      return input;
    };
    if (bar.kind === 'scene') {
      const pick = this.select(
        project.scenes.map((scene) => [scene.id, scene.name]),
        (value) => {
          bar.scene = value;
          changed();
        }
      );
      pick.value = bar.scene;
      box.append(this.row('Scene', pick));
    }
    const layers = this.select(
      [...Array(project.timeline.layers).keys()]
        .reverse()
        .map((layer) => [String(layer), layer ? `Layer ${layer + 1}` : 'Base']),
      (value) => {
        bar.layer = Number(value);
        this.seq.layer = bar.layer;
        if (bar.kind === 'random' && bar.layer === 0) bar.layer = 1;
        changed();
      }
    );
    layers.value = String(bar.layer || 0);
    box.append(
      this.row('Layer', layers),
      this.row(
        'Start',
        field(bar.start, { min: 0, step: 0.1 }, (v) => (bar.start = Math.max(0, v || 0))),
        el('span.unit', {}, 's')
      ),
      this.row(
        'Length',
        field(bar.length, { min: 0.5, step: 0.1 }, (v) => (bar.length = Math.max(0.5, v || 0.5))),
        el('span.unit', {}, 's')
      )
    );
    if (bar.kind === 'scene' && (bar.layer || 0) > 0) {
      const covers = this.select(
        [
          ['all', 'All cells'],
          ['groups', 'Its matrix groups'],
        ],
        (value) => {
          bar.claim = value;
          changed();
        }
      );
      covers.value = bar.claim;
      box.append(this.row('Covers', covers));
    }
    if (bar.kind === 'random') box.append(...this.randomRows(bar, field));
    box.append(
      el(
        'div.buttons',
        {},
        this.button(
          'Remove bar',
          () => {
            project.timeline.bars = project.timeline.bars.filter((other) => other !== bar);
            this.seq.selected = null;
            Project.changed('scenes', { apart: true });
          },
          '.small.quiet'
        )
      )
    );
    if (section) section.classList.remove('collapsed');
  },

  /* a random bar's rule: its source, the ranges it rolls from, its chance, and Reroll */
  randomRows(bar, field) {
    const rule = bar.rule;
    const option = (value, label) => el('option', { value }, label);
    const source = el(
      'select',
      {
        onchange: (event) => {
          rule.source = this.sourceFromValue(event.target.value);
          Project.changed('scenes');
        },
      },
      option('', '— pick a source —'),
      el(
        'optgroup',
        { label: 'Folders' },
        option('favourites:★', '★ Favourites'),
        Media.folderList().map((folder) => option(`folder:${folder.id}`, folder.id))
      ),
      ...Media.folderList().map((folder) =>
        el(
          'optgroup',
          { label: folder.id },
          folder.clipIds.map((id) => option(`clip:${id}`, Media.clip(id).name))
        )
      )
    );
    source.value = this.sourceValue(rule.source);
    const pair = (label, key, unit, min, max) =>
      this.row(
        label,
        field(rule[key][0], { min, max, step: 1 }, (v) => {
          rule[key][0] = clamp(v || min, min, max);
          rule[key][1] = Math.max(rule[key][0], rule[key][1]);
        }),
        el('span.unit', {}, 'to'),
        field(rule[key][1], { min, max, step: 1 }, (v) => {
          rule[key][1] = clamp(v || min, min, max);
          rule[key][0] = Math.min(rule[key][0], rule[key][1]);
        }),
        el('span.unit', {}, unit)
      );
    const cells = Project.data.cells.length;
    const rolls = rule.source ? Scenes.events(Project.data, bar, 0, cells).length : 0;
    return [
      this.row('Source', source),
      pair('Every', 'every', 's', 1, 600),
      pair('Lasts', 'last', 's', 1, 600),
      pair('Cells', 'screens', `of ${cells}`, 1, Math.max(1, cells)),
      this.row(
        'Chance',
        field(rule.chance, { min: 0, max: 100, step: 5 }, (v) => (rule.chance = clamp(v || 0, 0, 100))),
        el('span.unit', {}, '%')
      ),
      el(
        'div.buttons',
        {},
        this.button(
          '⟳ Reroll',
          () => {
            rule.salt = (rule.salt || 0) + 1;
            Project.changed('scenes', { apart: true });
          },
          '.small'
        ),
        el('span.unit', {}, rule.source ? `${plural(rolls, 'takeover')} in the first pass` : '')
      ),
    ];
  },

  refreshSequenceSettings() {
    const settings = this.seq.settings;
    const timeline = Project.data.timeline;
    settings.on.checked = timeline.on;
    settings.on.disabled = !Scenes.bars(Project.data).length;
    settings.transition.value = timeline.transition;
    settings.live.checked = timeline.live;
    if (document.activeElement !== settings.length) settings.length.value = timeline.length;
    if (document.activeElement !== settings.seed) settings.seed.value = String(timeline.seed);
    const total = Scenes.total(Project.data);
    settings.total.textContent = total ? `One pass: ${fmtTime(total)}` : '';
  },

  /* the lanes' playhead (every tick) */
  refreshSequenceNow() {
    if (!this.seq || this.view !== 'sequencer') return;
    const length = this.sequenceLength();
    const t = Clock.time % length;
    this.seq.playhead.style.left = `calc(${this.SEQ_LABEL}px + (100% - ${this.SEQ_LABEL}px) * ${t / length})`;
  },
});
