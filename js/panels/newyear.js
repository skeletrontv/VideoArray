/* panels/newyear.js: Midnight in the Overlays section (a tab of Scenes' left panel): what the countdown's screens do when the
 * new year starts, and the Demo buttons to rehearse it.
 *
 * Adds to UI: buildNewYear, refreshNewYear
 *
 * The settings are in Project.data.countdown (newyear.js, NewYear.defaults); NewYear draws them. The Demo jumps the
 * countdown's clock, as its own buttons do (UI.demoCountdown, panels/countdown.js). The code grid that comes first is
 * midnightgrid.js, with or without the sequence.
 */
'use strict';

UI.SECTION_INFO.newyear =
  'When the countdown reaches midnight: the screens glitch to black, the year strobes in TV static on screens 1–4, then fireworks go up behind it. After them the clips fade back in and the year stays for as long as the countdown says (More: Shown for).\n\nIt needs the Countdown on. Demo jumps the live clock (this computer only): press Live clock when you have finished, or the real midnight is missed. In a render, midnight comes as many seconds in as Video start says (Countdown: More), so the video must be long enough to hold it all.';

Object.assign(UI, {
  buildNewYear() {
    const set = (change, options) => {
      change(Project.data.countdown);
      Project.changed('countdown', options);
    };
    const seconds = (key, max) =>
      this.number({ min: 0, max, step: 1 }, (value) => set((c) => (c[key] = clamp(value || 0, 0, max))));
    const controls = (this.newYearUi = {
      on: el('input', {
        type: 'checkbox',
        onchange: (event) => set((c) => (c.party = event.target.checked), { apart: true }),
      }),
      out: seconds('partyOut', 30),
      strobe: seconds('strobe', 120),
      rate: this.select(
        [1, 2, 3, 4, 6, 8, 10, 12].map((n) => [String(n), `${n} a second${n > NewYear.SAFE ? ' (!)' : ''}`]),
        (value) => set((c) => (c.strobeRate = Number(value)))
      ),
      fireworks: seconds('fireworks', 3600),
      sparks: this.select(
        [
          ['mixed', 'Mixed'],
          ['one', "The year's colour"],
          ...Object.entries(GEN_PALETTES)
            .filter(([, palette]) => palette.length > 1)
            .map(([key, [label]]) => [key, label]),
        ],
        (value) => set((c) => (c.sparks = value))
      ),
      screens: this.toggles(
        [
          ['all', 'All'],
          ['year', '1–4'],
        ],
        (value) => set((c) => (c.partyAll = value === 'all'))
      ),
      grid: el('input', {
        type: 'checkbox',
        onchange: (event) => set((c) => (c.grid = event.target.checked), { apart: true }),
      }),
      gridSource: this.select([['', 'Plain']], (value) => set((c) => (c.gridSource = value))),
      gridBlack: this.number({ min: 0, max: 10, step: 0.1 }, (value) =>
        set((c) => (c.gridBlack = clamp(value || 0, 0, 10)))
      ),
      warning: el(
        'div.note',
        {},
        `(!) More than ${NewYear.SAFE} flashes a second can set off seizures in people with photosensitive epilepsy.`
      ),
      meta: el('span.fold-meta'),
    });
    const unit = () => el('span.unit', {}, 's');
    $('#data').append(
      el(
        'div.fold.starts-open',
        { dataset: { key: 'newyear' } },
        el('div.fold-head', {}, el('span', {}, 'Midnight'), controls.meta),
        el(
          'div.fold-body',
          {},
          this.check(
            controls.grid,
            'Code grid takes over',
            'One second before midnight a code grid glitches in over every screen, until half a second after. Then it glitches to black, and the new year starts from there. The Demo buttons play it too.'
          ),
          (controls.gridRow = this.row(
            'Grid',
            controls.gridSource,
            this.info(
              "One of your live sources in the style Screens, Code grid: its words, colours and text size show. Plain: the app's own."
            )
          )),
          (controls.blackRow = this.row(
            'Stay black',
            controls.gridBlack,
            unit(),
            this.info('How long the screens are black before the new year starts.')
          )),
          this.check(controls.on, 'Strobe and fireworks', UI.SECTION_INFO.newyear),
          (controls.outRow = this.row(
            'To black',
            controls.out,
            unit(),
            this.info('How long the screens glitch until they are black.')
          )),
          this.row('Strobe', controls.strobe, unit(), this.info('How long the year flashes in static.')),
          this.row(
            'Flashes',
            controls.rate,
            this.info(
              `How fast the year strobes. ${NewYear.SAFE} a second is the usual safety limit: faster can set off seizures in people with photosensitive epilepsy, above all on big or many screens. The glitches flicker too, whatever this says.`
            )
          ),
          controls.warning,
          this.row(
            'Fireworks',
            controls.fireworks,
            unit(),
            this.info('How long they go up behind the year.')
          ),
          this.row('Colours', controls.sparks),
          this.toggleRow(
            'Screens',
            controls.screens,
            'All: every screen goes black and gets fireworks, with the year on 1–4. 1–4: the others play on.'
          ),
          el(
            'div.buttons',
            {},
            this.button('Demo: 5 s', () => this.demoCountdown(5)),
            this.button('Fireworks', () => {
              const { out, strobe } = NewYear.parts(Project.data.countdown);
              this.demoCountdown(-(MidnightGrid.after(Project.data.countdown) + out + strobe) / 1000);
            }),
            this.button('Live clock', () => this.liveCountdown())
          )
        )
      )
    );
  },

  refreshNewYear() {
    const ui = this.newYearUi;
    if (!ui) return;
    const c = Project.data.countdown;
    ui.on.checked = c.party;
    ui.meta.textContent = !c.party && !c.grid ? 'off' : c.on ? 'on' : 'countdown off';
    for (const [key, field] of [
      ['partyOut', ui.out],
      ['strobe', ui.strobe],
      ['fireworks', ui.fireworks],
      ['gridBlack', ui.gridBlack],
    ])
      if (document.activeElement !== field) field.value = c[key];
    ui.grid.checked = c.grid;
    const grids = MidnightGrid.sources(Project.data).map((gen) => [gen.id, gen.name]);
    if (this.whenChanged('midnightGrids', grids.flat()))
      ui.gridSource.replaceChildren(
        ...[['', 'Plain'], ...grids].map(([value, label]) => el('option', { value }, label))
      );
    ui.gridSource.value = grids.some(([id]) => id === c.gridSource) ? c.gridSource : '';
    ui.gridRow.hidden = ui.blackRow.hidden = !c.grid;
    ui.outRow.hidden = c.grid; // (black already)
    ui.rate.value = String(c.strobeRate);
    ui.warning.hidden = c.strobeRate <= NewYear.SAFE;
    ui.sparks.value = c.sparks;
    ui.screens.show(c.partyAll ? 'all' : 'year');
  },
});
