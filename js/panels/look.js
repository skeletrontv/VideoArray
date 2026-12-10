/* panels/look.js: the Look and Frame sections (Global): colour filter and textures, vignette, border and camera text.
 *
 * Adds to UI: buildLook, buildFrame, refreshLook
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
    const l = (this.look = {
      filter: this.select(
        Object.entries(FILTERS).map(([value, [label]]) => [value, label]),
        (value) => set((x) => (x.filter = value))
      ),
      grain: this.amount((value) => set((x) => (x.grain = value))),
      dust: this.amount((value) => set((x) => (x.dust = value))),
      scanlines: this.amount((value) => set((x) => (x.scanlines = value))),
      vhs: this.amount((value) => set((x) => (x.vhs = value))),
    });
    $('#look').append(
      this.row('Filter', l.filter),
      this.row('Grain', l.grain, l.grain.readout),
      this.row('Dust', l.dust, l.dust.readout),
      this.row('Scanlines', l.scanlines, l.scanlines.readout),
      this.row('VHS', l.vhs, l.vhs.readout),
      el(
        'div.buttons',
        {},
        this.button('Reroll noise', () => set((x) => (x.seed = Math.floor(Math.random() * 1e9))), '.small')
      )
    );
  },

  buildFrame() {
    const set = (change) => {
      change(Project.data.frame);
      Project.changed('look');
    };
    const box = (key) =>
      el('input', { type: 'checkbox', onchange: (event) => set((x) => (x[key] = event.target.checked)) });
    const f = (this.frameUi = {
      scope: this.select(
        [
          ['cell', 'Each cell'],
          ['frame', 'Whole frame'],
        ],
        (value) => set((x) => (x.scope = value))
      ),
      vignette: this.amount((value) => set((x) => (x.vignette = value))),
      border: this.select(Object.entries(BORDERS), (value) => set((x) => (x.border = value))),
      colour: el('input', { type: 'color', oninput: (event) => set((x) => (x.colour = event.target.value)) }),
      label: box('label'),
      rec: box('rec'),
      timecode: box('timecode'),
      date: box('date'),
      dateText: el('input', {
        type: 'text',
        maxLength: 24,
        spellcheck: false,
        onchange: (event) => set((x) => (x.dateText = event.target.value.toUpperCase())),
      }),
    });
    $('#frame').append(
      this.row('On', f.scope),
      this.row('Vignette', f.vignette, f.vignette.readout),
      this.row('Border', f.border, f.colour),
      el(
        'div.blend-grid',
        {},
        el('label.check', {}, f.label, el('span', {}, 'CAM label')),
        el('label.check', {}, f.rec, el('span', {}, '● REC')),
        el('label.check', {}, f.timecode, el('span', {}, 'Timecode')),
        el('label.check', {}, f.date, el('span', {}, 'Date'))
      ),
      (f.dateRow = this.row('Date text', f.dateText))
    );
  },

  refreshLook() {
    const look = Project.data.look;
    const l = this.look;
    l.filter.value = look.filter;
    for (const key of ['grain', 'dust', 'scanlines', 'vhs']) l[key].show(look[key]);
    const frame = Project.data.frame;
    const f = this.frameUi;
    f.scope.value = frame.scope;
    f.vignette.show(frame.vignette);
    f.border.value = frame.border;
    f.colour.value = frame.colour;
    for (const key of ['label', 'rec', 'timecode', 'date']) f[key].checked = frame[key];
    if (document.activeElement !== f.dateText) f.dateText.value = frame.dateText;
    f.dateRow.hidden = !frame.date;
  },
});
