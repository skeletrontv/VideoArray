/* panels/gothic.js: the Gothic edge in the Overlays section (a tab of Scenes' left panel): stone, thorns and red signs round the
 * edges of the screens, over whatever plays.
 *
 * Adds to UI: buildGothic, refreshGothic
 *
 * The settings are Project.data.gothic (gothic.js, Gothic.defaults), kept by each scene; Gothic.draw draws them.
 */
'use strict';

UI.SECTION_INFO.gothic =
  'Gothic stone round the edges of the screens, with ribs, claws and thorns growing in from it and red signs on top. The middle stays clear, so whatever plays shows through.\n\nIt listens to the input beside the timeline; with nothing to hear it creeps and changes by itself. Each scene keeps its own.';

Object.assign(UI, {
  buildGothic() {
    const set = (change, options) => {
      change(Project.data.gothic);
      Project.changed('gothic', options);
    };
    const amount = (key) => this.amount((value) => set((g) => (g[key] = value)));
    const colour = (key, title) =>
      el('input', { type: 'color', title, oninput: (event) => set((g) => (g[key] = event.target.value)) });
    const source = (key) => this.select(Object.entries(GEN_SOURCES), (value) => set((g) => (g[key] = value)));
    const ui = (this.gothicUi = {
      on: el('input', {
        type: 'checkbox',
        onchange: (event) => set((g) => (g.on = event.target.checked), { apart: true }),
      }),
      round: this.toggles(
        [
          ['each', 'Each'],
          ['whole', 'All'],
        ],
        (value) => set((g) => (g.round = value), { apart: true })
      ),
      reach: amount('reach'),
      signs: amount('signs'),
      strength: amount('strength'),
      shade: amount('shade'),
      text: el('input', {
        type: 'checkbox',
        onchange: (event) => set((g) => (g.text = event.target.checked), { apart: true }),
      }),
      words: el('input', {
        type: 'text',
        maxLength: 200,
        spellcheck: false,
        onchange: (event) => set((g) => (g.words = event.target.value)),
      }),
      stone: colour('stone', 'The stone'),
      ink: colour('ink', 'The signs'),
      growOn: source('growOn'),
      lightOn: source('lightOn'),
      signsOn: source('signsOn'),
      dots: this.select(
        [
          ['fine', 'Fine'],
          ['medium', 'Medium'],
          ['coarse', 'Coarse'],
        ],
        (value) => set((g) => (g.dots = value))
      ),
      meta: el('span.fold-meta'),
    });
    $('#overlays').append(
      el(
        'div.fold.starts-open',
        { dataset: { key: 'gothic' } },
        el('div.fold-head', {}, el('span', {}, 'Gothic edge'), ui.meta),
        el(
          'div.fold-body',
          {},
          this.check(ui.on, 'On: round the screens', UI.SECTION_INFO.gothic),
          this.toggleRow(
            'Round',
            ui.round,
            'Each: every screen has a frame of its own. All: one frame round the shape the screens make together, as on the Wall tab (the whole cross); without a wall, round the grid.'
          ),
          this.row('Reach', ui.reach, ui.reach.readout),
          this.row('Signs', ui.signs, ui.signs.readout),
          this.check(ui.text, 'Text', 'Red lettering and small print among the signs.'),
          (ui.wordsRow = this.row(
            'Words',
            ui.words,
            this.info('The red lettering: words with commas between them. A to Z, 0 to 9, - . and !')
          )),
          this.row('Colours', ui.stone, ui.ink),
          el(
            'div.fold',
            { dataset: { key: 'gothic-more' } },
            el('div.fold-head', {}, el('span', {}, 'Sound and more')),
            el(
              'div.fold-body',
              {},
              this.row('Lunge on', ui.growOn, this.info('Ribs, claws and thorns shoot in, then draw back.')),
              this.row('Light on', ui.lightOn, this.info('Light runs up the stone.')),
              this.row(
                'Tear on',
                ui.signsOn,
                this.info('The red signs tear, and every five seconds or so a hit brings new ones.')
              ),
              this.row('Strength', ui.strength, ui.strength.readout),
              this.row('Dots', ui.dots),
              this.row('Shadow', ui.shade, ui.shade.readout, this.info('How black it is round the stone.')),
              el(
                'div.buttons',
                {},
                this.button('Reroll', () => set((g) => (g.seed = newSeed()), { apart: true }))
              )
            )
          )
        )
      )
    );
  },

  refreshGothic() {
    const ui = this.gothicUi;
    if (!ui) return;
    const g = Project.data.gothic;
    ui.on.checked = g.on;
    ui.text.checked = g.text;
    ui.wordsRow.hidden = !g.text;
    ui.meta.textContent = g.on ? 'on' : 'off';
    ui.round.show(g.round);
    for (const key of ['reach', 'signs', 'strength', 'shade']) ui[key].show(g[key]);
    for (const key of ['stone', 'ink', 'growOn', 'lightOn', 'signsOn', 'dots']) ui[key].value = g[key];
    if (document.activeElement !== ui.words) ui.words.value = g.words;
  },
});
