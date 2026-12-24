/* panels/look.js: the Look section (Global group), with the Frame's settings in a fold at its end. Look: a colour filter and textures (grain, dust,
 * scanlines, VHS) over every cell. Frame: camera-monitor overlays (vignette, border, CAM label, REC, timecode,
 * date stamp) on each cell or once over the whole frame.
 *
 * Adds to UI: buildLook, filterParts, buildFrame, refreshLook
 *
 * The settings are Project.data.look and Project.data.frame (core.js); Effects (effects.js) draws them. Cells can
 * pick their own filter or turn the textures and the frame off (Cell group).
 */
'use strict';

UI.SECTION_INFO.look =
  'A colour filter and texture over every cell: film grain, dust and scratches, scanlines, VHS tracking and tearing.\n\nThe noise follows a stored seed, so the render matches the preview. Cells can pick their own filter or turn the textures off in the Cell group.';
UI.SECTION_INFO.frame =
  'Camera-monitor overlays: a soft vignette, a border, and text: camera label, blinking REC, timecode and a camcorder date stamp.\n\nOn each cell, or once over the whole frame. Cells can turn them off in the Cell group.';

Object.assign(UI, {
  buildLook() {
    const set = (change) => {
      change(Project.data.look);
      Project.changed('look');
    };
    const controls = (this.lookUi = {
      filter: this.select(
        Object.entries(FILTERS).map(([value, [label]]) => [value, label]),
        (value) => set((look) => (look.filter = value))
      ),
      filterOn: Object.fromEntries(
        ['clips', 'transitions', 'wall', 'all'].map((part) => [
          part,
          el('input', {
            type: 'checkbox',
            onchange: () => set((look) => (look.filterOn = this.filterParts())),
          }),
        ])
      ),
      grain: this.amount((value) => set((look) => (look.grain = value))),
      dust: this.amount((value) => set((look) => (look.dust = value))),
      scanlines: this.amount((value) => set((look) => (look.scanlines = value))),
      vhs: this.amount((value) => set((look) => (look.vhs = value))),
      bulge: el('input', {
        type: 'checkbox',
        onchange: (event) => set((look) => (look.bulge = event.target.checked)),
      }),
      bulgeAmount: this.amount((value) => set((look) => (look.bulgeAmount = value))),
    });
    $('#look').append(
      this.row(
        'Filter',
        controls.filter,
        this.info(
          "What the filter colours:\n\nClips: the cells' own clips, images and live sources.\n\nTransitions: transition clips, and the picture while a TV or glitch transition plays. Tick only this and the colour comes and goes with the transitions.\n\nWall clips: clips spread over a video matrix group.\n\nEverything: all that's drawn on the cell, with the textures, beat reactions, Mosh, logos, the Frame and the countdown.\n\nThe Look's filter is for every cell. For just some, select them and set Filter and Colours in the Cell group."
        )
      ),
      (controls.parts = el(
        'div.blend-grid',
        {},
        [
          ['clips', 'Clips'],
          ['transitions', 'Transitions'],
          ['wall', 'Wall clips'],
          ['all', 'Everything'],
        ].map(([part, label]) => el('label.check', {}, controls.filterOn[part], el('span', {}, label)))
      )),
      this.row('Grain', controls.grain, controls.grain.readout),
      this.row('Dust', controls.dust, controls.dust.readout),
      this.row('Scanlines', controls.scanlines, controls.scanlines.readout),
      this.row('VHS', controls.vhs, controls.vhs.readout),
      this.check(
        controls.bulge,
        'Bulged screens',
        "Every cell on the glass of an old monitor: the picture swells, the corners round off, the edges darken. It bends everything on the cell: clips, cameras, images, live sources, text and logos.\n\nFor just some cells, leave this off, select them and set Bulge to On in the Cell group. Bulge below is how much, for all of them.\n\nFor an old monitor's lines, add Scanlines."
      ),
      this.row('Bulge', controls.bulgeAmount, controls.bulgeAmount.readout),
      el(
        'div.buttons',
        {},
        this.reroll(() => set((look) => (look.seed = newSeed())), 'Reroll the noise')
      )
    );
  },

  /* the ticked parts, as look.filterOn keeps them. Everything keeps the others' ticks for when it's off again. */
  filterParts() {
    const boxes = Object.entries(this.lookUi.filterOn);
    return boxes
      .filter(([, box]) => box.checked)
      .map(([part]) => part)
      .join('+');
  },

  buildFrame() {
    const set = (change) => {
      change(Project.data.frame);
      Project.changed('look');
    };
    const checkbox = (key) =>
      el('input', {
        type: 'checkbox',
        onchange: (event) => set((frame) => (frame[key] = event.target.checked)),
      });
    const controls = (this.frameUi = {
      scope: this.select(
        [
          ['cell', 'Each cell'],
          ['frame', 'Whole frame'],
        ],
        (value) => set((frame) => (frame.scope = value))
      ),
      vignette: this.amount((value) => set((frame) => (frame.vignette = value))),
      border: this.select(Object.entries(BORDERS), (value) => set((frame) => (frame.border = value))),
      // −5% … +20%: a share of the width across and of the height down (Effects.frameMargins)
      edge: this.range(
        -5,
        20,
        0.5,
        (value) => set((frame) => (frame.edge = value / 100)),
        (value) => (value ? `${value > 0 ? '+' : '−'}${Math.abs(value)}%` : '0%')
      ),
      colour: el('input', {
        type: 'color',
        oninput: (event) => set((frame) => (frame.colour = event.target.value)),
      }),
      label: checkbox('label'),
      rec: checkbox('rec'),
      timecode: checkbox('timecode'),
      date: checkbox('date'),
      dateText: el('input', {
        type: 'text',
        maxLength: 24,
        spellcheck: false,
        onchange: (event) => set((frame) => (frame.dateText = event.target.value.toUpperCase())),
      }),
    });
    controls.fold = this.fold(
      'frame',
      'Frame',
      [this.info(this.SECTION_INFO.frame)],
      this.row('On', controls.scope),
      this.row('Vignette', controls.vignette, controls.vignette.readout),
      this.row('Border', controls.border, controls.colour),
      el(
        'div.blend-grid',
        {},
        el('label.check', {}, controls.label, el('span', {}, 'CAM label')),
        el('label.check', {}, controls.rec, el('span', {}, '● REC')),
        el('label.check', {}, controls.timecode, el('span', {}, 'Timecode')),
        el('label.check', {}, controls.date, el('span', {}, 'Date'))
      ),
      (controls.dateRow = this.row('Date text', controls.dateText)),
      this.row(
        'Edge',
        controls.edge,
        controls.edge.readout,
        this.info(
          "Moves the border and the text in towards the centre, or out to the edges. CRT monitors hide a strip around the picture (overscan): if the frame's details get cut off, move them in until they show.\n\n0% is the usual place. The vignette doesn't move."
        )
      )
    );
    $('#look').append(controls.fold);
  },

  refreshLook() {
    const look = Project.data.look;
    const lookControls = this.lookUi;
    lookControls.filter.value = look.filter;
    const parts = String(look.filterOn).split('+');
    for (const [part, box] of Object.entries(lookControls.filterOn)) {
      box.checked = parts.includes(part);
      box.disabled = part !== 'all' && parts.includes('all'); // it has them all
    }
    for (const key of ['grain', 'dust', 'scanlines', 'vhs', 'bulgeAmount']) lookControls[key].show(look[key]);
    lookControls.bulge.checked = look.bulge;
    const frame = Project.data.frame;
    const frameControls = this.frameUi;
    // (the date's text and the colour are nothing by themselves)
    const { dateText, colour, scope, ...plain } = Project.frameDefaults();
    frameControls.fold.count(Object.keys(plain).filter((key) => frame[key] !== plain[key]).length);
    frameControls.scope.value = frame.scope;
    frameControls.vignette.show(frame.vignette);
    frameControls.border.value = frame.border;
    frameControls.edge.show(Math.round((frame.edge || 0) * 1000) / 10);
    frameControls.colour.value = frame.colour;
    for (const key of ['label', 'rec', 'timecode', 'date']) frameControls[key].checked = frame[key];
    if (document.activeElement !== frameControls.dateText) frameControls.dateText.value = frame.dateText;
    frameControls.dateRow.hidden = !frame.date;
  },
});
