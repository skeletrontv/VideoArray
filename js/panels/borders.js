/* panels/borders.js: the Overlays section (a tab of Scenes' left panel) in its two halves, Borders and Data, and the settings of
 * the borders: which one the open scene has, and when they come and go.
 *
 * Adds to UI: buildBorders, setOverlays, showBorderStatus, refreshBorders
 *
 * Borders (#borders): one at a time, the Gothic edge (panels/gothic.js) or the Outline (panels/edge.js), whose own settings show
 * while the scene has it. Data (#data): what tells something, the Countdown and Midnight. Which half shows is this browser's
 * (Chrome.state.overlays). The settings here are Project.data.borders (borders.js, Borders.defaults).
 */
'use strict';

UI.SECTION_INFO.borders =
  'A border round the screens, over whatever plays. There is one at a time, and it comes and goes: it arrives, stays for a while following the sound, leaves the way it came, and then the screens are free till the next one.\n\nWhich border, and how it looks, belongs to the open scene. When they come and go is the same for all scenes.';

Object.assign(UI, {
  buildBorders() {
    const set = (change, options) => {
      change(Project.data.borders);
      Project.changed('borders', options);
    };
    const seconds = (key, min) =>
      this.number({ min, max: 3600, step: 1 }, (value) =>
        set((b) => (b[key] = clamp(Math.round(value || 0), min, 3600)))
      );
    this.overlayTabs = this.toggles(
      [
        ['borders', 'Borders'],
        ['data', 'Data'],
      ],
      (value) => this.setOverlays(value)
    );
    $('#overlays').prepend(el('div.row.overlay-tabs', {}, this.overlayTabs));
    const ui = (this.bordersUi = {
      kind: this.select(
        [
          ['', 'None'],
          ['gothic', 'Gothic edge'],
          ['edge', 'Outline'],
          ['turns', 'Both, taking turns'],
        ],
        (value) => {
          Borders.choose(Project.data, value);
          if (value) Borders.showNow(Clock.time); // (to see what was picked)
          Project.changed('borders', { apart: true });
        }
      ),
      comes: el('input', {
        type: 'checkbox',
        onchange: (event) => set((b) => (b.comes = event.target.checked), { apart: true }),
      }),
      way: this.select(Object.entries(BORDER_WAYS), (value) => set((b) => (b.way = value))),
      on: this.select(Object.entries(GEN_SOURCES), (value) => set((b) => (b.on = value))),
      stay: seconds('stay', 1),
      rest: seconds('rest', 0),
      status: el('div.note'),
    });
    ui.visits = el(
      'div',
      {},
      this.row(
        'Comes by',
        ui.way,
        this.info(
          'How it comes, and goes again.\n\nGlitch: on one screen after another, in a random order, till all of them have it. Strobe: on all together, flashing in time with the music, three times a second at most. Fade: on all together, brighter on every hit. Mix: a different one each time.'
        )
      ),
      this.row('Comes on', ui.on, this.info('The hits in the sound it comes and goes on.')),
      this.row('Stays', ui.stay, el('span.unit', {}, 's')),
      this.row(
        'Break',
        ui.rest,
        el('span.unit', {}, 's'),
        this.info('How long the screens are free between two.')
      ),
      el(
        'div.buttons',
        {},
        this.button('Show now', () => {
          Borders.showNow(Clock.time);
          this.showBorderStatus();
        })
      )
    );
    $('#borders').append(
      this.row('Border', ui.kind, this.info(UI.SECTION_INFO.borders)),
      this.check(ui.comes, 'Comes and goes', 'Off: the border is always there.'),
      ui.visits,
      ui.status
    );
    this.setOverlays(Chrome.state.overlays);
    setInterval(() => {
      if (ui.status.offsetParent && !document.hidden) this.showBorderStatus();
    }, 250);
  },

  /* 'borders' | 'data' */
  setOverlays(which) {
    const shown = which === 'data' ? 'data' : 'borders';
    this.overlayTabs.show(shown);
    $('#borders').hidden = shown !== 'borders';
    $('#data').hidden = shown !== 'data';
    if (Chrome.state.overlays === shown) return;
    Chrome.state.overlays = shown;
    Chrome.save();
  },

  showBorderStatus() {
    const { status } = this.bordersUi;
    const text = Borders.status(Scenes.at(Project.data, Clock.time), Clock.time);
    if (status.textContent !== text) status.textContent = text;
  },

  refreshBorders() {
    const ui = this.bordersUi;
    if (!ui) return;
    const { borders } = Project.data;
    const choice = Borders.choice(Project.data);
    ui.kind.value = choice;
    ui.comes.checked = borders.comes;
    ui.visits.hidden = !borders.comes;
    ui.way.value = borders.way;
    ui.on.value = borders.on;
    for (const key of ['stay', 'rest']) if (document.activeElement !== ui[key]) ui[key].value = borders[key];
    this.gothicUi.fold.hidden = !['gothic', 'turns'].includes(choice);
    this.edgeUi.fold.hidden = !['edge', 'turns'].includes(choice);
    this.showBorderStatus();
  },
});
