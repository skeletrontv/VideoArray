/* panels/sequencer.js: the Sequencer view: the scenes to place (left), the layered timeline under the preview,
 * the selected bar and the sequence's settings (right), with its seed.
 *
 * Adds to UI: buildSequencer, sequenceLength, seqPass, seqTimeAt, seqPct, setZoom, zoomBy, drawSequenceGrid, layerName,
 *             wallScene, addLayer, removeLayer, renameLayer, snapTime, addBar, addSceneBar, addRandomBar, fitSequence,
 *             addMaskBar, selectedBar, refreshSequencer,
 *             laneRow, barNode, barPointer, refreshBar, randomRows, refreshSequenceSettings, refreshSequenceNow,
 *             cloneBar, copyBar, pasteBar, duplicateBar, bladeBar
 *
 * The sequence is Project.data.timeline (see scenes.js): bars on layers, layer 0 the base. Drag a scene from the
 * left onto a layer (or click it: it lands on the selected layer at the playhead); drag a bar to move it, its
 * edges to trim it (both snap to other bars' edges and the playhead); click one to edit it on the right.
 * The lanes share one timeline with the transport: setView moves the transport's ruler (#ruler) over them, so
 * they span the render length like it. The sequence starts over after its last bar: its later passes show as
 * faint copies. A random bar shows its takeovers in each pass as marks along its bottom (how tall: how many
 * cells). Drag on an empty lane to move the playhead. The ruler's lines run down through the lanes; Snap
 * (Chrome.state.snap) pulls bars to them, the playhead and other bars' edges. Zoom (UI.seq.zoom, not saved) shows
 * part of the render: the wheel scrolls it, Alt + wheel zooms, and the ruler follows (UI.rulerWindow).
 * Duplicating: Alt + drag a bar drags a copy (the bar stays); Ctrl+C / Ctrl+V copy the selected bar and paste it
 * at the playhead on the selected layer; Ctrl+D puts a copy right after it. A copy is the same bar with a new id
 * (a random bar keeps its rule and rolls, so it repeats the same takeovers). Either end of a bar drags to trim
 * it; B cuts the selected bar in two at the playhead, and both halves play on as the whole did (a random bar's
 * `rollIn` keeps its takeovers in place; Scenes.transitionAt plays through a cut between the same scene).
 */
'use strict';

UI.SECTION_INFO.sequence =
  'Drag a scene onto a layer of the timeline under the preview (or click it: it goes on the selected layer at the playhead).\n\nThe sequence plays scenes, never the setup you are editing: what you change in the open scene in Scenes changes it here too.\n\nThe bottom layer (Base) plays one scene at a time over the whole grid; where it has no bar the grid is empty. A scene on a higher layer covers all of it (its cells and look) or only its matrix groups, and the layers below show through the rest. The top layer wins.\n\n+ Random takeover adds a bar that is a rule, not a fixed clip: every so often, for a while, it takes over some cells with one source, or the whole picture with one of your scenes. The seed decides when, how long and which cells.\n\n+ Mask adds a bar that is black and opens onto the layers below it, screen by screen, over its length or on the sound.';
UI.SECTION_INFO.bar =
  "The bar selected on the timeline. Start and Length are in seconds.\n\nCovers (higher layers): All cells, or only the cells in the scene's matrix groups, so the layers below show in the others.\n\nA random takeover rolls, from the seed: a wait (Every), a length (Lasts), how many cells (Cells) and whether it happens (Chance), over and over until the bar ends. Takes over: Scenes puts one of the ticked scenes over the whole picture, each in its turn. The die rolls this bar again without changing the seed.\n\nA mask covers the layers below it with black. Reveal opens the screens in an order until all are open as the bar ends (Closes: the other way). Flashes open a few at a time, others at each change. Rows and the centre are those of the wall set up in Scenes, Wall. Layers above the mask, the countdown and midnight are never covered.";
UI.SECTION_INFO['sequence-settings'] =
  'Play the sequence: the preview and the render play the sequence (the Scenes view always shows the open scene).\n\nChange: what happens wherever a scene starts or ends, on any layer (a cut, a dip, or a TV transition), over this many seconds. A bar cut in two plays on without one. Takeovers of some cells always cut in and out; those by whole scenes come and go with it.\n\nSeed: everything random on the sequence comes from it, so the same seed always gives the same render. Click it to copy one you liked; type it back to get that render again. The die picks a new one.\n\nNew roll each lap: in the preview, random bars roll afresh every time the preview loops (for a wall running live). The render always uses the seed as it is.\n\nThe sequence repeats after its last bar. Fit render length makes the render one pass of it.';

Object.assign(UI, {
  SEQ_LABEL: 96, // px: the layer names on the left of the lanes (.seq-name, .seq-corner)
  SEQ_PASSES: 50, // repeats of the sequence drawn along the lanes at most
  SEQ_MIN_ZOOM: 1, // seconds across the lanes, zoomed in all the way
  SEQ_SNAP: 8, // px: how near an edge snaps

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
        this.button('+ Random takeover', () => this.addRandomBar(), '.small'),
        this.button('+ Mask', () => this.addMaskBar(), '.small')
      ),
      el('div.note', {}, 'Drag a scene onto a layer.')
    );
    this.seq.scenes = scenes;

    // under the transport: the ruler (the transport's own, moved here by setView) over the lanes
    const box = $('#sequencer');
    const corner = el('div.seq-corner');
    const rulerSlot = el('div.seq-slot');
    const ruler = el('div.seq-ruler', {}, corner, rulerSlot);
    const lanes = el('div.seq-lanes');
    const playhead = el('div.seq-playhead');
    const grid = el('div.seq-grid');
    const thumb = el('b', { title: 'Drag to scroll' });
    const scroll = el('div.seq-scroll', {}, thumb);
    const body = el('div.seq-body', {}, ruler, grid, lanes, playhead, scroll);
    const snap = el('input', {
      type: 'checkbox',
      onchange: (event) => {
        Chrome.state.snap = event.target.checked;
        Chrome.save();
      },
    });
    snap.checked = Chrome.state.snap !== false;
    const zoomLabel = el('span.seq-zoom');
    const removeLayer = this.button('− Layer', () => this.removeLayer(), '.small');
    const tools = el(
      'div.seq-tools',
      {},
      this.check(
        snap,
        'Snap',
        "Moving or resizing a bar snaps it to the ruler's lines, the playhead and the other bars' starts and ends (within a few pixels)."
      ),
      this.button('+ Layer', () => this.addLayer(), '.small'),
      removeLayer,
      el(
        'span.seq-legend',
        { title: 'Bar colours' },
        el('i.scene'),
        'Cells',
        el('i.wall'),
        'Wall (matrix groups)',
        el('i.random'),
        'Striped: random',
        el('i.mask'),
        'Mask'
      ),
      el('span.gap'),
      this.info(
        "The wheel scrolls the timeline sideways when zoomed in; Alt + wheel zooms in and out around the pointer, and so do + and − on the right (⤢ shows the whole render again). Drag the bar under the layers to scroll too. While playing, the view follows the playhead.\n\nDouble-click a layer's name to rename it. − Layer removes the selected layer and its bars (Ctrl+Z brings them back)."
      )
    );
    // the strip on the right: zoom in, out, and back to the whole render
    const side = el(
      'div.seq-side',
      {},
      el(
        'button.seq-zoom-button',
        { type: 'button', title: 'Zoom in (Alt + wheel)', onclick: () => this.zoomBy(1 / 1.6) },
        '+'
      ),
      el(
        'button.seq-zoom-button',
        { type: 'button', title: 'Zoom out (Alt + wheel)', onclick: () => this.zoomBy(1.6) },
        '−'
      ),
      el(
        'button.seq-zoom-button',
        { type: 'button', title: 'Show the whole timeline', onclick: () => this.setZoom(null) },
        '⤢'
      ),
      zoomLabel
    );
    box.append(tools, el('div.seq-main', {}, body, side));
    Object.assign(this.seq, { ruler, corner, rulerSlot, lanes, playhead, body, grid, scroll, thumb, snap });
    Object.assign(this.seq, { zoom: null, zoomLabel, removeLayer });
    new ResizeObserver(() => {
      this.seq.width = body.clientWidth;
      this.refreshSequenceNow();
    }).observe(body);

    // the wheel scrolls sideways (when zoomed in), Alt + wheel (or a pinch) zooms around the pointer
    box.addEventListener(
      'wheel',
      (event) => {
        const win = this.rulerWindow();
        if (event.altKey || event.ctrlKey) {
          event.preventDefault();
          const at = this.seqTimeAt(event.clientX);
          this.zoomBy(Math.exp(clamp(event.deltaY, -200, 200) * 0.003), at === null ? undefined : at);
          return;
        }
        if (!this.seq.zoom) return; // nothing to scroll sideways: the lanes scroll up and down as usual
        event.preventDefault();
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        const pixels = delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
        const width = Math.max(1, rulerSlot.clientWidth);
        this.setZoom({ start: win.start + (pixels * win.length) / width, length: win.length });
      },
      { passive: false }
    );
    // the scroll bar: drag its thumb, or click beside it to centre the view there
    scroll.addEventListener('pointerdown', (event) => {
      if (!this.seq.zoom) return;
      event.preventDefault();
      const win = this.rulerWindow();
      const length = this.rulerLength();
      const box = scroll.getBoundingClientRect();
      if (event.target !== thumb)
        this.setZoom({
          start: ((event.clientX - box.left) / box.width) * length - win.length / 2,
          length: win.length,
        });
      this.seq.scrolling = {
        x: event.clientX,
        start: this.rulerWindow().start,
        perPixel: length / box.width,
      };
      scroll.setPointerCapture(event.pointerId);
    });
    scroll.addEventListener('pointermove', (event) => {
      const drag = this.seq.scrolling;
      if (drag)
        this.setZoom({
          start: drag.start + (event.clientX - drag.x) * drag.perPixel,
          length: this.rulerWindow().length,
        });
    });
    scroll.addEventListener('pointerup', () => (this.seq.scrolling = null));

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
      transition: el(
        'select',
        {
          onchange: (event) => {
            timeline().transition = event.target.value;
            Project.changed('scenes');
          },
        },
        this.grouped(
          Object.entries(SCENE_TRANSITIONS).map(([value, [label, group]]) => [value, label, group])
        )
      ),
      length: this.number({ min: 0, max: 10, step: 0.1 }, (value) => {
        timeline().length = clamp(value || 0, 0, 10);
        Project.changed('scenes');
      }),
      seed: this.seedField(
        (value) => {
          if (value === null) return this.refreshSequenceSettings();
          timeline().seed = value % 1e9;
          Project.changed('scenes', { apart: true });
        },
        () => timeline().seed
      ),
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
        settings.seed.box,
        this.reroll(() => {
          timeline().seed = newSeed() % 100000;
          Project.changed('scenes', { apart: true });
        }, 'A new seed')
      ),
      this.check(settings.live, 'New roll each lap (preview)'),
      el(
        'div.buttons',
        {},
        this.button('Fit render length', () => this.fitSequence(), '.small')
      ),
      settings.total
    );

    window.addEventListener('pointermove', (event) => this.barPointer('move', event));
    window.addEventListener('pointerup', (event) => this.barPointer('up', event));
    window.addEventListener('resize', () => this.view === 'sequencer' && this.refreshSequencer());
  },

  /* the seconds the lanes show: the render length, like the ruler over them */
  sequenceLength() {
    return Math.max(0.1, this.rulerLength() || 0);
  },

  /* the pass of the sequence a Show is in (its lanes show that one first); 0 in a Clip, where they show them all */
  seqPass() {
    const pass = this.rulerPass();
    return pass ? Math.floor(Clock.time / pass) : 0;
  },

  /* the time under the pointer at screen x (on the lanes), on a whole frame, or null off them */
  seqTimeAt(clientX) {
    const rect = this.seq.rulerSlot.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const share = clamp((clientX - rect.left) / rect.width, 0, 1);
    const win = this.rulerWindow();
    return this.rulerFrame(win.start + share * win.length);
  },

  /* where `time` sits across the lanes, in % of their width (the ruler's window) */
  seqPct(time, win = this.rulerWindow()) {
    return ((time - win.start) / win.length) * 100;
  },

  /* ── zoom ── */

  /* Show `zoom` = { start, length } seconds of the render, or all of it (null). */
  setZoom(zoom) {
    const length = this.rulerLength();
    if (zoom) {
      zoom.length = clamp(zoom.length, this.SEQ_MIN_ZOOM, length);
      if (zoom.length >= length - 1e-6) zoom = null;
      else zoom.start = clamp(zoom.start, 0, length - zoom.length);
    }
    this.seq.zoom = zoom;
    this.drawRuler();
    if (!this.seq.queued) {
      this.seq.queued = true;
      requestAnimationFrame(() => {
        this.seq.queued = false;
        this.refreshSequencer();
      });
    }
  },

  /* Zoom out (factor > 1) or in, keeping `at` (default: the playhead, or the middle) where it is. */
  zoomBy(factor, at) {
    const win = this.rulerWindow();
    const now = this.onRuler(Clock.time);
    if (at === undefined)
      at = now >= win.start && now <= win.start + win.length ? now : win.start + win.length / 2;
    const length = clamp(win.length * factor, this.SEQ_MIN_ZOOM, this.rulerLength());
    this.setZoom({ start: at - (at - win.start) * (length / win.length), length });
  },

  /* The ruler's lines carried down through the lanes (after each drawRuler). */
  drawSequenceGrid() {
    if (!this.seq || this.view !== 'sequencer') return;
    const win = this.rulerWindow();
    this.seq.grid.textContent = '';
    this.seq.grid.append(
      ...(this.rulerTicks || [])
        .filter((tick) => tick.level > 0)
        .map((tick) =>
          el(`i${tick.level === 2 ? '.major' : ''}`, { style: `left: ${this.seqPct(tick.time, win)}%` })
        )
    );
  },

  /* a scene made for the wall: some of its cells are in a video matrix group (violet on the timeline, like the
     takeovers, which play as matrix groups; other scenes gold) */
  wallScene(scene) {
    return scene.data.cells.some((cell) => cell && cell.matrix);
  },

  /* ── layers ── */

  layerName(layer) {
    return Project.data.timeline.names[layer] || (layer === 0 ? 'Base' : `Layer ${layer + 1}`);
  },

  addLayer() {
    const timeline = Project.data.timeline;
    if (timeline.layers >= 8) return;
    timeline.layers++;
    this.seq.layer = timeline.layers - 1;
    Project.changed('scenes', { apart: true });
  },

  /* Remove the selected layer (never the base) and its bars; the layers above move down. */
  removeLayer() {
    const timeline = Project.data.timeline;
    const layer = this.seq.layer;
    if (layer < 1 || layer >= timeline.layers) return;
    timeline.bars = timeline.bars.filter((bar) => (bar.layer || 0) !== layer);
    for (const bar of timeline.bars) if (bar.layer > layer) bar.layer--;
    timeline.names.splice(layer, 1);
    timeline.layers--;
    this.seq.layer = Math.min(layer, timeline.layers - 1);
    if (!this.selectedBar()) this.seq.selected = null;
    Project.changed('scenes', { apart: true });
  },

  /* Double-click on a layer's name: type a new one (Enter or leaving keeps it, Esc cancels, empty: the default). */
  renameLayer(layer, button) {
    const timeline = Project.data.timeline;
    const input = el('input', {
      type: 'text',
      value: timeline.names[layer] || '',
      placeholder: this.layerName(layer),
    });
    let done = false;
    const finish = (keep) => {
      if (done) return;
      done = true;
      if (keep) {
        while (timeline.names.length <= layer) timeline.names.push('');
        timeline.names[layer] = input.value.trim().slice(0, 40);
        Project.changed('scenes', { apart: true });
      } else this.refreshSequencer();
    };
    input.addEventListener('keydown', (event) => {
      event.stopPropagation(); // typing isn't a shortcut
      if (event.key === 'Enter') finish(true);
      if (event.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('pointerdown', (event) => event.stopPropagation());
    button.textContent = '';
    button.append(input);
    input.focus();
    input.select();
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
  addSceneBar(sceneId, layer = this.seq.layer, start = this.onRuler(Clock.time)) {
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
      // a scene with matrix groups covers only them on a higher layer; any other covers every cell
      claim: layer && this.wallScene(Scenes.find(Project.data, sceneId)) ? 'groups' : 'all',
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
    this.addBar({ kind: 'random', layer, start: this.onRuler(Clock.time), length: 60, rule });
  },

  /* a mask over the layers below, as long as what plays under the playhead has left (30 s at most) */
  addMaskBar() {
    const { timeline } = Project.data;
    const start = this.onRuler(Clock.time);
    const under = Scenes.baseAt(Project.data, start);
    this.addBar({
      kind: 'mask',
      layer: Math.max(1, this.seq.layer || timeline.layers - 1),
      start,
      length: under ? clamp(under.start + under.length - start, 1, 30) : 10,
      mask: { ...Masks.defaults(), salt: newSeed() % 1000 },
    });
  },

  /* the render length: one pass of the sequence */
  fitSequence() {
    const total = Scenes.total(Project.data);
    if (total <= 0) return;
    Project.data.exportDuration = Math.round(total * 100) / 100;
    Project.changed('export');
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

    // the corner over the layer names: what one pass lasts, and Fit when it runs past the render
    const length = this.sequenceLength();
    const total = Scenes.total(project);
    this.seq.corner.textContent = '';
    if (total > length + 1e-6)
      this.seq.corner.append(
        this.button('Fit ⇥', () => this.fitSequence(), '.small'),
        el('span.seq-warn', { title: `One pass lasts ${fmtTime(total)}: longer than the render` }, '!')
      );
    else
      this.seq.corner.append(
        el(
          'span',
          { title: total ? `The sequence starts over every ${fmtTime(total)}` : '' },
          total ? `↻ ${fmtTime(total).replace(/\.0$/, '')}` : 'Layers'
        )
      );
    // the zoom, the scroll bar, the lanes
    const win = this.rulerWindow();
    this.seq.zoomLabel.textContent = this.seq.zoom ? fmtTime(win.length).replace(/\.0$/, '') : 'all';
    this.seq.zoomLabel.title = this.seq.zoom
      ? `${fmtTime(win.length)} across the timeline`
      : 'The whole render';
    this.seq.scroll.hidden = !this.seq.zoom;
    this.seq.thumb.style.left = `${(win.start / length) * 100}%`;
    this.seq.thumb.style.width = `${Math.max(1, (win.length / length) * 100)}%`;
    this.seq.removeLayer.disabled = this.seq.layer < 1;
    this.seq.lanes.textContent = '';
    for (let layer = timeline.layers - 1; layer >= 0; layer--)
      this.seq.lanes.append(this.laneRow(layer, win));
    this.drawSequenceGrid();
    this.refreshBar();
    this.refreshSequenceSettings();
    this.refreshSequenceNow();
  },

  laneRow(layer, win) {
    const timeline = Project.data.timeline;
    const lane = el('div.seq-lane');
    const name = el(
      'button.seq-name',
      {
        type: 'button',
        title: 'Click to pick this layer, double-click to rename it',
        onclick: () => {
          if (this.seq.layer === layer) return;
          this.seq.layer = layer;
          this.refreshSequencer();
        },
        ondblclick: () => this.renameLayer(layer, name),
      },
      this.layerName(layer)
    );
    const row = el(`div.seq-row${layer === this.seq.layer ? '.on' : ''}`, {}, name, lane);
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
      this.addSceneBar(id, layer, this.snapTime(this.seqTimeAt(event.clientX)));
    });
    lane.addEventListener('pointerdown', (event) => {
      if (event.target !== lane || event.button !== 0) return;
      this.seq.layer = layer;
      this.seq.selected = null;
      Clock.seek(this.fromRuler(this.seqTimeAt(event.clientX)));
      this.seq.scrub = true; // dragging on the empty lane moves the playhead, like the ruler
      this.refreshSequencer();
    });

    // the bars, then their repeats: the sequence starts over after its last bar, as far as the render goes
    const project = Project.data;
    const total = Scenes.total(project);
    const end = win.start + win.length;
    const firstPass = total > 0 ? Math.max(0, Math.floor(win.start / total)) : 0;
    const lastPass = total > 0 ? Math.min(firstPass + this.SEQ_PASSES, Math.ceil(end / total - 1e-9)) : 1;
    const cells = project.cells.length;
    const shows = (start, length) => start < end && start + length > win.start;
    for (const bar of timeline.bars.filter((b) => (b.layer || 0) === layer)) {
      for (let p = firstPass; p < lastPass; p++) {
        const start = p * total + bar.start;
        if (p === 0) lane.append(this.barNode(bar, win));
        else if (shows(start, bar.length)) lane.append(this.barNode(bar, win, start));
        if (
          bar.kind !== 'random' ||
          !Scenes.takes(project, bar.rule) ||
          bar.length <= 0 ||
          !shows(start, bar.length)
        )
          continue;
        for (const event of Scenes.events(
          project,
          bar,
          Scenes.pass(project, p + this.seqPass(), Clock.lap),
          cells
        ))
          lane.append(
            el('div.seq-roll', {
              style: `left: ${this.seqPct(p * total + event.start, win)}%; width: ${((event.end - event.start) / win.length) * 100}%; height: ${4 + (event.scene ? 1 : event.cells.length / cells) * 12}px`,
              title: `${event.scene ? Scenes.find(project, event.scene).name : plural(event.cells.length, 'cell')} for ${(event.end - event.start).toFixed(1)} s`,
            })
          );
      }
    }
    // where each pass starts over
    for (let p = Math.max(1, firstPass); p < lastPass; p++)
      if (p * total > win.start && p * total < end)
        lane.append(el('div.seq-pass', { style: `left: ${this.seqPct(p * total, win)}%` }));
    return row;
  },

  /* a bar on its lane; with `repeat`, a copy of it where a later pass of the sequence plays it (not editable) */
  barNode(bar, win, repeat = null) {
    const scene = bar.kind === 'scene' ? Scenes.find(Project.data, bar.scene) : null;
    const taken = bar.kind === 'random' && Scenes.takes(Project.data, bar.rule);
    const name =
      bar.kind === 'mask'
        ? 'Mask'
        : bar.kind === 'random'
          ? this.takeoverName(bar, taken)
          : scene
            ? scene.name
            : '(deleted scene)';
    const meta =
      bar.kind === 'mask'
        ? this.maskNote(bar.mask)
        : bar.kind === 'random'
          ? `${taken ? (bar.rule.takes === 'scenes' ? plural(taken.length, 'scene') : taken.id) : bar.rule.takes === 'scenes' ? 'tick a scene' : 'pick a source'} · every ${bar.rule.every[0]}–${bar.rule.every[1]} s · ${bar.rule.chance}%`
          : (bar.layer || 0) > 0
            ? bar.claim === 'groups'
              ? 'its matrix groups'
              : 'all cells'
            : scene
              ? `${Scenes.gridName(Project.data, scene)} · ${fmtTime(bar.length)}`
              : '';
    const start = repeat === null ? bar.start : repeat;
    const wall = scene && this.wallScene(scene) ? '.wall' : '';
    const node = el(
      `div.seq-bar.${bar.kind}${wall}${bar.kind === 'mask' ? (bar.mask.mode === 'flash' ? '.flash' : bar.mask.closes ? '.closes' : '') : ''}${bar.id === this.seq.selected ? '.on' : ''}${repeat === null ? '' : '.repeat'}`,
      {
        // a bar that starts off to the left keeps its name in sight (padding in % is of the lane's width)
        style: `left: ${this.seqPct(start, win)}%; width: ${(bar.length / win.length) * 100}%${start < win.start ? `; padding-left: calc(${((win.start - start) / win.length) * 100}% + 11px)` : ''}`,
        title: `${name}: ${fmtTime(start)} to ${fmtTime(start + bar.length)}${repeat === null ? '' : ' (the sequence again)'}`,
      },
      el('b', {}, name),
      ' ',
      el('span', {}, meta),
      repeat === null ? el('span.seq-grip.start', { title: 'Drag to trim the start' }) : null,
      repeat === null ? el('span.seq-grip.end', { title: 'Drag to trim the end' }) : null
    );
    if (repeat !== null) return node;
    node.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.seq.selected = bar.id;
      this.seq.layer = bar.layer || 0;
      const grip = event.target.closest('.seq-grip');
      const resize = grip ? (grip.classList.contains('start') ? 'start' : 'end') : null;
      // Alt + drag: drag a copy, the bar stays where it is (no copy unless it moves)
      const copy = event.altKey && !resize;
      const dragged = copy ? this.cloneBar(bar) : bar;
      if (copy) {
        Project.data.timeline.bars.push(dragged);
        this.seq.selected = dragged.id;
      }
      this.seq.drag = {
        bar: dragged,
        copy,
        resize,
        x: event.clientX,
        start: bar.start,
        length: bar.length,
        rollIn: bar.rollIn || 0,
        moved: false,
      };
      this.refreshSequencer();
    });
    return node;
  },

  /* a random bar's name: by scenes that all start alike ("Iris: One body", "Iris: Plait") what they start with */
  takeoverName(bar, taken) {
    if (bar.rule.takes !== 'scenes' || !taken) return 'Random takeover';
    const names = taken.map((id) => Scenes.find(Project.data, id).name);
    if (names.length === 1) return names[0];
    const kinds = [...new Set(names.map((name) => name.split(':')[0]))];
    return `Takeover: ${kinds.slice(0, 2).join(', ')}${kinds.length > 2 ? '…' : ''}`;
  },

  /* Dragging a bar ('move'), or its right edge, and letting go ('up': one undo step). */
  barPointer(type, event) {
    if (this.seq && this.seq.scrub) {
      if (type === 'up') this.seq.scrub = false;
      else Clock.seek(this.fromRuler(this.seqTimeAt(event.clientX)));
      return;
    }
    const drag = this.seq && this.seq.drag;
    if (!drag) return;
    if (type === 'up') {
      this.seq.drag = null;
      if (drag.moved) Project.changed('scenes', { apart: true });
      else if (drag.copy) {
        // an Alt + click that didn't move: no copy, the original stays selected
        const bars = Project.data.timeline.bars;
        bars.splice(bars.indexOf(drag.bar), 1);
        this.seq.selected =
          bars.find((bar) => bar.start === drag.start && bar.layer === drag.bar.layer)?.id || null;
        this.refreshSequencer();
      }
      return;
    }
    const perPixel = this.rulerWindow().length / Math.max(1, this.seq.rulerSlot.clientWidth);
    const dt = (event.clientX - drag.x) * perPixel;
    if (!drag.moved && Math.abs(event.clientX - drag.x) < 3) return;
    drag.moved = true;
    const snap = (t) => this.snapTime(t, drag.bar, perPixel);
    const bar = drag.bar;
    if (drag.resize === 'end') {
      bar.length = Math.max(0.5, snap(drag.start + drag.length + dt) - drag.start);
      this.maskWhole(bar);
    } else if (drag.resize === 'start') {
      // the end stays; what's left of the bar plays as before (a random bar's rolls don't move)
      const end = drag.start + drag.length;
      const start = clamp(snap(drag.start + dt), 0, end - 0.5);
      bar.start = start;
      bar.length = end - start;
      if (bar.kind === 'random') bar.rollIn = Math.max(0, drag.rollIn + (start - drag.start));
      this.maskWhole(bar);
    } else {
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

  /* a copy of `bar` with its own id */
  cloneBar(bar) {
    return Object.assign(JSON.parse(JSON.stringify(bar)), { id: uid('b') });
  },

  /* Ctrl+C in the Sequencer: the selected bar, kept in this window (false: nothing selected, the key stays) */
  copyBar() {
    const bar = this.selectedBar();
    if (!bar) return false;
    this.seq.clipboard = JSON.parse(JSON.stringify(bar));
  },

  /* Ctrl+V: the copied bar at the playhead, on the selected layer */
  pasteBar() {
    const copied = this.seq.clipboard;
    if (!copied) return false;
    this.addBar(
      Object.assign(this.cloneBar(copied), {
        layer: this.seq.layer,
        start: this.snapTime(this.onRuler(Clock.time)),
      })
    );
  },

  /* Ctrl+D: a copy of the selected bar starting where it ends, on its layer */
  duplicateBar() {
    const bar = this.selectedBar();
    if (!bar) return false;
    this.addBar(Object.assign(this.cloneBar(bar), { start: bar.start + bar.length }));
  },

  /* B: cut the selected bar in two at the playhead; the right half is selected */
  bladeBar() {
    const bar = this.selectedBar();
    if (!bar) return false;
    const total = Scenes.total(Project.data) || 1;
    const fps = Project.data.fps;
    const t = Math.round((Clock.time % total) * fps) / fps; // the playhead in the sequence's own pass
    if (t <= bar.start + 1 / fps || t >= bar.start + bar.length - 1 / fps) return;
    const right = Object.assign(this.cloneBar(bar), { start: t, length: bar.start + bar.length - t });
    if (bar.kind !== 'scene') right.rollIn = (bar.rollIn || 0) + (t - bar.start);
    if (bar.kind === 'mask') bar.whole = right.whole = bar.whole || bar.length; // (each half goes on with its part)
    bar.length = t - bar.start;
    const bars = Project.data.timeline.bars;
    bars.splice(bars.indexOf(bar) + 1, 0, right);
    this.seq.selected = right.id;
    Project.changed('scenes', { apart: true });
  },

  /* `time` snapped (with Snap on) to the nearest of: the ruler's lines, the playhead, the start, and the other
     bars' starts and ends, within SEQ_SNAP pixels; otherwise to a whole frame. */
  snapTime(
    time,
    except = null,
    perPixel = this.rulerWindow().length / Math.max(1, this.seq.rulerSlot.clientWidth)
  ) {
    const fps = Project.data.fps;
    if (this.seq.snap.checked) {
      const edges = [0, this.onRuler(Clock.time), ...(this.rulerTicks || []).map((tick) => tick.time)];
      for (const other of Project.data.timeline.bars)
        if (other !== except) edges.push(other.start, other.start + other.length);
      let best = null;
      for (const edge of edges)
        if (
          Math.abs(edge - time) < this.SEQ_SNAP * perPixel &&
          (best === null || Math.abs(edge - time) < Math.abs(best - time))
        )
          best = edge;
      if (best !== null) return best;
    }
    return Math.round(time * fps) / fps;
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
        .map((layer) => [String(layer), this.layerName(layer)]),
      (value) => {
        bar.layer = Number(value);
        this.seq.layer = bar.layer;
        if (bar.kind !== 'scene' && bar.layer === 0) bar.layer = 1;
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
        field(bar.length, { min: 0.5, step: 0.1 }, (v) => {
          bar.length = Math.max(0.5, v || 0.5);
          this.maskWhole(bar);
        }),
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
    if (bar.kind === 'mask') box.append(...this.maskRows(bar, field));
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
      Project.data.bins.length
        ? el(
            'optgroup',
            { label: 'Your folders' },
            this.binList().map(([bin, depth]) =>
              option(`bin:${bin.id}`, `${'  '.repeat(depth)}▦ ${bin.name}`)
            )
          )
        : '',
      ...this.fileGroups()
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
    const byScene = rule.takes === 'scenes';
    const taken = Scenes.takes(Project.data, rule);
    const rolls = taken ? Scenes.events(Project.data, bar, 0, cells).length : 0;
    const takes = this.toggles(
      [
        ['cells', 'Cells'],
        ['scenes', 'Scenes'],
      ],
      (value) => {
        if (value === rule.takes) return;
        rule.takes = value;
        // (some cells every few seconds is one thing, the whole picture another)
        if (value === 'scenes' && !rule.scenes.length)
          Object.assign(rule, { every: [60, 120], last: [20, 20], chance: 100 });
        Project.changed('scenes', { apart: true });
      }
    );
    takes.show(rule.takes);
    const tick = (scene) => {
      const input = el('input', {
        type: 'checkbox',
        onchange: () => {
          const ticked = new Set(rule.scenes);
          ticked[input.checked ? 'add' : 'delete'](scene.id);
          rule.scenes = Project.data.scenes.map((one) => one.id).filter((id) => ticked.has(id));
          Project.changed('scenes', { apart: true });
        },
      });
      input.checked = rule.scenes.includes(scene.id);
      return this.check(input, scene.name);
    };
    return [
      this.toggleRow(
        'Takes over',
        takes,
        'Cells: some cells, with one source. Scenes: the whole picture, with the scenes ticked below, one after another. Every is the wait from one to the next, Lasts how long each stays.'
      ),
      ...(byScene ? Project.data.scenes.map(tick) : [this.row('Source', source)]),
      pair('Every', 'every', 's', 1, 600),
      pair('Lasts', 'last', 's', 1, 600),
      byScene ? '' : pair('Cells', 'screens', `of ${cells}`, 1, Math.max(1, cells)),
      this.row(
        'Chance',
        field(rule.chance, { min: 0, max: 100, step: 5 }, (v) => (rule.chance = clamp(v || 0, 0, 100))),
        el('span.unit', {}, '%')
      ),
      el(
        'div.buttons',
        {},
        this.reroll(() => {
          rule.salt = (rule.salt || 0) + 1;
          Project.changed('scenes', { apart: true });
        }, 'Reroll this bar'),
        el('span.unit', {}, taken ? `${plural(rolls, 'takeover')} in the first pass` : '')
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

  /* the lanes' playhead (every tick); while playing, the zoomed view pages along to keep it in sight */
  refreshSequenceNow() {
    if (!this.seq || this.view !== 'sequencer') return;
    let win = this.rulerWindow();
    const t = this.onRuler(Clock.time);
    // a Show's passes each roll their random takeovers: show the ones of this pass
    if (this.whenChanged('seq-pass', [this.seqPass()])) this.refreshSequencer();
    if (
      this.seq.zoom &&
      Clock.playing &&
      !Exporter.running &&
      (t < win.start || t > win.start + win.length)
    ) {
      this.setZoom({ start: t - win.length * 0.05, length: win.length });
      win = this.rulerWindow();
    }
    const share = (t - win.start) / win.length;
    this.seq.playhead.hidden = share < -1e-6 || share > 1 + 1e-6;
    // (a transform, from the width as last measured: `left` would lay out the page every frame)
    const x = this.SEQ_LABEL + ((this.seq.width || 0) - this.SEQ_LABEL) * clamp(share, 0, 1);
    const ratio = window.devicePixelRatio || 1;
    this.seq.playhead.style.transform = `translateX(${Math.round(x * ratio) / ratio}px)`; // (sharp: one pixel wide)
  },
});
