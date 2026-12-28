/* panels/field.js: the rows of an endless scroll's Targeting look in the Live sources section (panels/live.js): what's on the
 * map, the corner windows and WAR.
 *
 * Adds to UI: fieldControls, fieldRows, buildSides, refreshField
 */
'use strict';

Object.assign(UI, {
  fieldControls(set) {
    const onOff = (key) =>
      this.toggles(
        [
          ['on', 'On'],
          ['off', 'Off'],
        ],
        (value) => set((gen) => (gen[key] = value === 'on'))
      );
    const count = (key, most) =>
      this.number({ min: 0, max: most, step: 1 }, (value) =>
        set((gen) => (gen[key] = clamp(Math.round(value) || 0, 0, most)))
      );
    return {
      hud: this.toggles(Object.entries(GEN_HUDS), (value) => set((gen) => (gen.hud = value))),
      planes: count('planes', GenField.MOST),
      boats: count('boats', GenField.MOST),
      bases: count('bases', GenField.MOST),
      towns: count('towns', GenField.TOWNS),
      roads: onOff('roads'),
      windows: this.amount((value) => set((gen) => (gen.windows = value))),
      // (one moves the other along rather than being refused)
      stayFrom: this.number({ min: 1, max: 60, step: 0.5 }, (value) =>
        set((gen) => {
          gen.stayFrom = clamp(value || 1, 1, 60);
          gen.stayTo = Math.max(gen.stayTo, gen.stayFrom);
        })
      ),
      stayTo: this.number({ min: 1, max: 60, step: 0.5 }, (value) =>
        set((gen) => {
          gen.stayTo = clamp(value || 1, 1, 60);
          gen.stayFrom = Math.min(gen.stayFrom, gen.stayTo);
        })
      ),
      targets: this.select(Object.entries(GEN_AIMS), (value) => set((gen) => (gen.targets = value))),
      arrive: this.select(Object.entries(GEN_ARRIVALS), (value) => set((gen) => (gen.arrive = value))),
      war: onOff('war'),
      sideList: el('div.side-list'),
      addSide: this.button(
        '+ Add a colour',
        () =>
          set(
            (gen) => {
              const free = GenField.COLOURS.find(
                (colour) => !gen.sides.some((side) => side.colour === colour)
              );
              const last = gen.sides[gen.sides.length - 1];
              gen.sides = [...gen.sides, { ...last, colour: free || last.colour }];
            },
            { apart: true }
          ),
        '.small'
      ),
      fire: this.select(Object.entries(GEN_SOURCES), (value) => set((gen) => (gen.fire = value))),
      missiles: this.amount((value) => set((gen) => (gen.missiles = value))),
      contrail: this.range(
        0.5,
        10,
        0.5,
        (value) => set((gen) => (gen.contrail = value)),
        (value) => `${value} s`
      ),
      nukes: this.amount((value) => set((gen) => (gen.nukes = value))),
      crater: this.range(
        10,
        180,
        5,
        (value) => set((gen) => (gen.crater = value)),
        (value) => `${value} s`
      ),
      // (listed, since an object puts its number keys first)
      wreck: this.select(
        ['4', '8', '16', '0'].map((value) => [value, GEN_WRECKS[value]]),
        (value) => set((gen) => (gen.wreck = Number(value)))
      ),
      setField: set,
    };
  },

  /* under Movement: Endless scroll */
  fieldRows(controls) {
    const fold = (key, title, ...rows) =>
      el(
        'div.fold.starts-open',
        { dataset: { key: `live-${key}` } },
        el('div.fold-head', {}, el('span', {}, title)),
        el('div.fold-body', {}, rows)
      );
    const slider = (label, control, tip) =>
      this.row(label, control, control.readout, tip ? this.info(tip) : '');
    return [
      this.toggleRow(
        'Shows',
        controls.hud,
        'Displays: the map with displays beside it and callouts on it. Targeting: the map fills the picture, with vehicles, towns and bases on it and windows in the corners that pick them out.'
      ),
      (controls.fieldBox = el(
        'div',
        {},
        fold(
          'units',
          'On the map',
          (controls.monoRows = el(
            'div',
            {},
            this.row('Aircraft', controls.planes),
            this.row(
              'Boats',
              controls.boats,
              this.info('They need water: a coast, islands, or a real place with some.')
            ),
            this.row('Bases', controls.bases)
          )),
          this.row(
            'Towns',
            controls.towns,
            this.info(
              'All these counts are for the whole land, so only part is in the picture at a time. Real places have streets and names of their own instead of these towns and roads.'
            )
          ),
          this.toggleRow('Roads', controls.roads)
        ),
        fold(
          'windows',
          'Corner windows',
          slider(
            'Frequency',
            controls.windows,
            'How often windows come up, and so how many are up together. Low: mostly one, now and then two. High: nearly always all four corners. 0: none.'
          ),
          this.row(
            'Stays',
            controls.stayFrom,
            el('span.unit', {}, 's to'),
            controls.stayTo,
            el('span.unit', {}, 's'),
            this.info('How long each window stays: a different time each, between these two.')
          ),
          this.row('Aims at', controls.targets),
          this.row('Comes with', controls.arrive)
        ),
        fold(
          'war',
          'War',
          this.toggleRow(
            'War',
            controls.war,
            'Aircraft, boats and bases split into colours, and each colour fires missiles at the others. Off: everything in one colour.'
          ),
          (controls.warRows = el(
            'div',
            {},
            controls.sideList,
            el('div.buttons', {}, controls.addSide),
            this.row(
              'Fires on',
              controls.fire,
              this.info(
                'What sets the missiles off: each beat, or the hits of a band. With no track they go off on a plain pattern on the beats.'
              )
            ),
            slider('Missiles', controls.missiles),
            slider(
              'Trail fades',
              controls.contrail,
              "How long each part of a missile's trail takes to fade. The trail stays on the map where the missile flew."
            ),
            slider(
              'Nukes',
              controls.nukes,
              'How often bombers drop one as they pass over land: on an enemy base or a town if there is one below. What stood there is gone while the crater is. 0: none. About one aircraft in five is a bomber.'
            ),
            slider(
              'Craters stay',
              controls.crater,
              'After this long the land is back, and what stood on it.'
            ),
            this.row('Hit ones', controls.wreck, this.info('What happens to anything a missile hits.'))
          ))
        )
      )),
    ];
  },

  /* a row for each colour at war */
  buildSides(count) {
    const { sideList, setField } = this.liveUi;
    // (new lists each time: the project's history keeps the old ones)
    const change = (i, values) =>
      setField((gen) => (gen.sides = gen.sides.map((side, k) => (k === i ? { ...side, ...values } : side))));
    const names = { planes: 'Aircraft', boats: 'Boats', bases: 'Bases' };
    sideList.textContent = '';
    sideList.append(
      el('div.side-row.side-head', {}, el('span'), Object.values(names).map((name) => el('span', {}, name)), el('span')) // prettier-ignore
    );
    this.sideRows = Array.from({ length: count }, (_, i) => {
      const colour = el('input', {
        type: 'color',
        title: 'Its colour',
        onchange: (event) => change(i, { colour: event.target.value }),
      });
      const fields = Object.entries(names).map(([key, name]) => {
        const field = this.number({ min: 0, max: GenField.MOST, step: 1, title: name }, (value) =>
          change(i, { [key]: clamp(Math.round(value) || 0, 0, GenField.MOST) })
        );
        return [key, field];
      });
      const out = this.takeOutButton('Take this colour out', () =>
        setField((gen) => (gen.sides = gen.sides.filter((_side, k) => k !== i)), { apart: true })
      );
      out.disabled = count <= 2;
      sideList.append(el('div.side-row', {}, colour, fields.map(([, field]) => field), out)); // prettier-ignore
      return { colour, fields };
    });
  },

  refreshField(gen) {
    const controls = this.liveUi;
    const on = GenField.on(gen);
    controls.hud.show(gen.hud);
    controls.fieldBox.hidden = !on;
    // (what belongs to the displays)
    for (const row of [controls.letteringRow, controls.titleRow]) row.hidden = on;
    for (const row of [controls.paceRow, controls.screenRow, controls.displayRow, controls.focusRow])
      row.hidden = on || GenSeek.on(gen);
    if (!on) return;
    controls.marksRow.hidden = controls.callRows.hidden = true;
    for (const key of [
      'planes',
      'boats',
      'bases',
      'towns',
      'stayFrom',
      'stayTo',
      'targets',
      'arrive',
      'fire',
      'wreck',
    ])
      controls[key].value = gen[key];
    for (const key of ['roads', 'war']) controls[key].show(gen[key] ? 'on' : 'off');
    for (const key of ['windows', 'missiles', 'contrail', 'nukes', 'crater']) controls[key].show(gen[key]);
    controls.monoRows.hidden = gen.war;
    controls.warRows.hidden = !gen.war;
    if (this.whenChanged('live-sides', [gen.sides.length])) this.buildSides(gen.sides.length);
    gen.sides.forEach((side, i) => {
      const { colour, fields } = this.sideRows[i];
      colour.value = side.colour;
      for (const [key, field] of fields) field.value = side[key];
    });
    controls.addSide.disabled = gen.sides.length >= GenField.SIDES;
  },
});
