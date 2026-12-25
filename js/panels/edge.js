/* panels/edge.js: Wall edge in the Overlays section (a tab of Scenes' left panel): a line of light round the wall's screens.
 *
 * Adds to UI: buildEdge, refreshEdge
 *
 * The settings are the Look's (Project.data.look.edge…, core.js), so each scene keeps its own; WallEdge (edge.js) draws it.
 */
'use strict';

UI.SECTION_INFO.edge =
  "A line of light round the wall's screens, over whatever plays on them: round the shape they make together, or round each one. Without a wall it runs round the cells.\n\nIt belongs to the scene that is open: every scene has its own.";

Object.assign(UI, {
  buildEdge() {
    const set = (change, options) => {
      change(Project.data.look);
      Project.changed('look', options);
    };
    const whole = (key, min, max) =>
      this.number({ min, max, step: 1 }, (value) =>
        set((look) => (look[key] = clamp(Math.round(value || 0), min, max)))
      );
    const controls = (this.edgeUi = {
      on: el('input', {
        type: 'checkbox',
        onchange: (event) => set((look) => (look.edge = event.target.checked ? 1 : 0), { apart: true }),
      }),
      edge: this.amount((value) => set((look) => (look.edge = value))),
      edgeStyle: this.select(
        Object.entries(WallEdge.STYLES).map(([key, [label]]) => [key, label]),
        (value) => set((look) => (look.edgeStyle = value))
      ),
      edgeLine: this.toggles(
        [
          ['shape', 'All'],
          ['each', 'Each'],
        ],
        (value) => set((look) => (look.edgeLine = value))
      ),
      edgeColours: this.select(
        Object.entries(GEN_PALETTES)
          .filter(([key]) => key !== 'two')
          .map(([key, [label]]) => [key, label]),
        (value) => set((look) => (look.edgeColours = value))
      ),
      edgeColour: el('input', {
        type: 'color',
        oninput: (event) => set((look) => (look.edgeColour = event.target.value)),
      }),
      edgeCopies: whole('edgeCopies', 0, 20),
      edgeGap: whole('edgeGap', 1, 100),
      edgeWidth: this.range(
        0.2,
        2,
        0.1,
        (value) => set((look) => (look.edgeWidth = value)),
        (value) => `${value}×`
      ),
      edgeOn: this.select(
        [
          ['off', 'Off: always lit'],
          ['beat', 'Beat'],
          ['bass', 'Bass'],
          ['mid', 'Mid'],
          ['high', 'High'],
        ],
        (value) => set((look) => (look.edgeOn = value))
      ),
      meta: el('span.fold-meta'),
    });
    $('#overlays').append(
      el(
        'div.fold.starts-open',
        { dataset: { key: 'edge' } },
        el('div.fold-head', {}, el('span', {}, 'Wall edge'), controls.meta),
        el(
          'div.fold-body',
          {},
          this.check(controls.on, 'On', UI.SECTION_INFO.edge),
          this.row('Light', controls.edge, controls.edge.readout),
          this.row('Style', controls.edgeStyle),
          this.toggleRow(
            'Round',
            controls.edgeLine,
            'All: one line round the shape the screens make together. Each: one round every screen.'
          ),
          this.row('Colour', controls.edgeColours, controls.edgeColour),
          this.row(
            'Infinity',
            controls.edgeCopies,
            this.info(
              'How many more lines run behind the first, further and further in. With a palette each has its own colour, and the colours step inwards on every hit.'
            )
          ),
          this.row('Thickness', controls.edgeWidth, controls.edgeWidth.readout),
          this.row('Spacing', controls.edgeGap, el('span.unit', {}, '%')),
          this.row(
            'Lit by',
            controls.edgeOn,
            this.info('It flares on every hit of this in the sound and dims in between.')
          )
        )
      )
    );
  },

  refreshEdge() {
    const ui = this.edgeUi;
    if (!ui) return;
    const { look } = Project.data;
    ui.on.checked = look.edge > 0;
    ui.meta.textContent = look.edge > 0 ? 'on' : 'off';
    ui.edge.show(look.edge);
    ui.edgeLine.show(look.edgeLine);
    ui.edgeWidth.show(look.edgeWidth);
    for (const key of ['edgeStyle', 'edgeColours', 'edgeColour', 'edgeOn']) ui[key].value = look[key];
    ui.edgeColour.hidden = look.edgeColours !== 'one';
    for (const key of ['edgeCopies', 'edgeGap'])
      if (document.activeElement !== ui[key]) ui[key].value = look[key];
  },
});
