/* panels/eventname.js: the Event name in the Overlays section (a tab of Scenes' left panel, its Data half): two lines over the
 * three screens in a row, what they say, when they come and how they look.
 *
 * Adds to UI: buildEventName, showEventNameStatus, refreshEventName
 *
 * The settings are Project.data.eventName (eventname.js, EventName.defaults); EventName.draw draws them.
 */
'use strict';

UI.SECTION_INFO.eventName =
  "The event's name over three screens side by side, a word on each: the wall's row of three, such as the arms of a cross, else cells 1–3. The first line is there only briefly, then it glitches into the second.\n\nIt comes over whatever plays, and is the same for all scenes. It gives way to the countdown: no name during a time check, in the last ten minutes before midnight, or while the year is up.";

Object.assign(UI, {
  buildEventName() {
    const set = (change, options) => {
      change(Project.data.eventName);
      Project.changed('eventname', options);
    };
    const seconds = (key, min, max) =>
      this.number({ min, max, step: 1 }, (value) =>
        set((e) => (e[key] = clamp(Math.round(value || 0), min, max)))
      );
    const text = (key, placeholder) =>
      el('input', {
        type: 'text',
        maxLength: 60,
        spellcheck: false,
        placeholder,
        onchange: (event) => set((e) => (e[key] = event.target.value.trim()), { apart: true }),
      });
    const colour = (key, title) =>
      el('input', { type: 'color', title, oninput: (event) => set((e) => (e[key] = event.target.value)) });
    const ui = (this.eventNameUi = {
      meta: el('span.meta'),
      on: el('input', {
        type: 'checkbox',
        onchange: (event) => set((e) => (e.on = event.target.checked), { apart: true }),
      }),
      first: text('first', 'e.g. the place'),
      name: text('name', 'e.g. the event'),
      brief: seconds('brief', 1, 60),
      stay: seconds('stay', 1, 60),
      every: seconds('every', 0, 3600),
      after: seconds('after', 0, 3600),
      scene: this.select([['', 'None']], (value) => set((e) => (e.scene = value))),
      apart: el('input', {
        type: 'checkbox',
        onchange: (event) => set((e) => (e.apart = event.target.checked), { apart: true }),
      }),
      colour: colour('colour', "The first line's colour"),
      colour2: colour('colour2', "The second line's colour"),
      backdrop: this.amount((value) => set((e) => (e.backdrop = value))),
      glitch: this.select(
        [['mix', 'Mix'], ...EventName.GLITCHES.map((name) => [name, TRANSITIONS[name][0]])],
        (value) => set((e) => (e.glitch = value))
      ),
      status: el('div.note'),
    });
    const unit = () => el('span.unit', {}, 's');
    $('#data').append(
      el(
        'div.fold.starts-open',
        { dataset: { key: 'eventname' } },
        el('div.fold-head', {}, el('span', {}, 'Event name'), ui.meta),
        el(
          'div.fold-body',
          {},
          this.check(ui.on, 'On', UI.SECTION_INFO.eventName),
          this.row(
            'First',
            ui.first,
            this.info(
              'A word a screen. With more than three, put | between what goes on each: RED | ROOF | CHURCH. Empty: the second line comes by itself.'
            )
          ),
          this.row('Then', ui.name, this.info('What the first line glitches into.')),
          this.row('First for', ui.brief, unit()),
          this.row('Then for', ui.stay, unit()),
          this.row(
            'Every',
            ui.every,
            unit(),
            this.info('From one to the next, all through the show. 0: only with the scene below.')
          ),
          this.row(
            'With scene',
            ui.scene,
            this.info('It also comes each time the sequence gets to this scene.')
          ),
          (ui.afterRow = this.row('After', ui.after, unit(), this.info('How far into that scene it comes.'))),
          (ui.apartRow = this.check(
            ui.apart,
            'First line only then',
            'The first line comes with that scene alone. At any other time there is only the second.'
          )),
          this.row('Colours', ui.colour, ui.colour2),
          this.row(
            'Dim behind',
            ui.backdrop,
            ui.backdrop.readout,
            this.info('How dark the picture behind the words gets.')
          ),
          this.row(
            'Glitch',
            ui.glitch,
            this.info('What the screens break up with. Mix: a different one each time, all of them light.')
          ),
          el(
            'div.buttons',
            {},
            this.button('Show now', () => {
              if (!Project.data.eventName.on) set((e) => (e.on = true), { apart: true });
              EventName.showNow(Clock.time);
              this.showEventNameStatus();
            })
          ),
          ui.status
        )
      )
    );
    setInterval(() => {
      if (ui.status.offsetParent && !document.hidden) this.showEventNameStatus();
    }, 250);
  },

  showEventNameStatus() {
    const { status } = this.eventNameUi;
    const text = EventName.status(Project.data, Clock.time);
    if (status.textContent !== text) status.textContent = text;
  },

  refreshEventName() {
    const ui = this.eventNameUi;
    if (!ui) return;
    const e = Project.data.eventName;
    ui.on.checked = e.on;
    ui.meta.textContent = e.on ? 'on' : 'off';
    for (const key of ['first', 'name', 'brief', 'stay', 'every', 'after'])
      if (document.activeElement !== ui[key]) ui[key].value = e[key];
    const scenes = Project.data.scenes.map((scene) => [scene.id, scene.name]);
    if (this.whenChanged('eventNameScenes', scenes.flat()))
      ui.scene.replaceChildren(
        ...[['', 'None'], ...scenes].map(([value, label]) => el('option', { value }, label))
      );
    ui.scene.value = Scenes.find(Project.data, e.scene) ? e.scene : '';
    ui.apart.checked = e.apart;
    ui.afterRow.hidden = ui.apartRow.hidden = !ui.scene.value;
    ui.colour.value = e.colour;
    ui.colour2.value = e.colour2;
    ui.backdrop.show(e.backdrop);
    ui.glitch.value = e.glitch;
    this.showEventNameStatus();
  },
});
