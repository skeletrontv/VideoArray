/* panels/live.js: the Live sources section (Global group, in the Scenes and Overlays views). A live source is a
 * generator: a recipe of ASCII glitch patterns, lines, 3D shapes or maps, played by any cell as its source and
 * reacting to the track. This section makes, names and tunes them; the cell's source picker plays them.
 *
 * Defines: TRIGGER_INFO
 * Adds to UI: buildLive, refreshLive, applyLiveLook, liveGen, addLive, removeLive, useLive, liveToBin, refreshPlace
 *
 * The recipes are Project.data.generators (normalised by Generators.normalise); Generators (generators.js)
 * draws them. UI.liveId is the one being edited (the interface's, not the project's).
 */
'use strict';

UI.SECTION_INFO.live =
  "Live sources: pictures made fresh every frame instead of played from a file. Four styles: ASCII glitch patterns, Lines, 3D shapes (blobs, voxels), and Maps: invented land surveyed on a terminal, with Movement on Survey for camera moves, focus pulls and displays full of data. Ready-made has some to start from. Pick one as a cell's source (Live sources in the picker), or select cells and press Use in selected cells.\n\nCells: how cells playing the same one differ. Same: all alike. Offset: each cell at its own moment, with its own hits, its auto changes on different beats. Own: each also picks its own patterns and noise.\n\nPut in folder adds it to one of your folders (or drag it there in the Library view), next to clips: swaps and playlists then pick it like a clip, so a folder can mix clips and live sources.\n\nThey react to the track: patterns pulse and tear on the beats, hits flash moments of high contrast, and highlights (the only bright parts) appear in small patches just after a beat. With no track or BPM they follow a steady 120 BPM.\n\nEverything comes from the recipe, the time and the sound, so the render matches the preview.";

/* what each trigger does, for its [i] */
const TRIGGER_INFO = (key) =>
  UI.info(
    {
      onZoom: 'Jumps closer on each hit, then eases back.',
      onMove: 'Slides to another spot nearby, along x and y, and waits there for the next hit.',
      onTurn: 'Swings round to another angle, and waits there for the next hit.',
      onPixels: 'Falls apart into big pixels, then sharpens in steps. Pixelate sets how big.',
      onStrobe: 'A run of squares on the map flashes, one after the other.',
      onPick: 'A frame jumps to another square, and the displays show the numbers of the land in it.',
      onData: 'A window with a chart opens over the map for a moment.',
      onCall:
        'What brings the next callout. Off: the beats and the survey do. With Narrow down the sound runs the whole survey: each hit brings one, the next hit sends all but one away, the next zooms in on it, one more opens its data, and then it starts over.',
      onCallFlicker:
        'The callouts that are up flicker, each on its own. Strength, under Sound triggers, says how long.',
      onCallDigits: 'Their letters and numbers scramble for a moment.',
      onCallSize: 'They jump bigger, then settle back.',
    }[key]
  );

Object.assign(UI, {
  /* the generator being edited, or null */
  liveGen() {
    const list = Project.data.generators;
    return list.find((gen) => gen.id === this.liveId) || list[0] || null;
  },

  buildLive() {
    const set = (change, options) => {
      const gen = this.liveGen();
      if (!gen) return;
      change(gen);
      Project.changed('generators', options);
    };
    const names = Object.entries(GEN_PATTERNS);
    const controls = (this.liveUi = {
      pick: this.select([], (id) => {
        this.liveId = id;
        this.refreshLive();
      }),
      add: this.button('+', () => this.addLive(), '.icon'),
      remove: this.takeOutButton('Delete this live source', () => this.removeLive()),
      name: el('input', {
        type: 'text',
        maxLength: 40,
        spellcheck: false,
        onchange: (event) => set((gen) => (gen.name = event.target.value.trim() || 'Glitch')),
      }),
      use: this.button('Use in selected cells', () => this.useLive(), '.small'),
      vary: this.toggles(Object.entries(GEN_VARY), (value) => set((gen) => (gen.vary = value))),
      bin: this.select([], (id) => this.liveToBin(id)),
      reroll: this.reroll(
        () => set((gen) => (gen.seed = newSeed()), { apart: true }),
        'Reroll: new hits and patterns'
      ),
      look: this.select(
        [['', 'Ready-made…'], ...Object.entries(GEN_LOOKS).map(([key, [label]]) => [key, label])],
        (key) => key && this.applyLiveLook(key)
      ),
      style: this.select(Object.entries(GEN_STYLES), (value) => set((gen) => (gen.style = value))),
      line: this.select([['auto', 'Auto (changes on beats)'], ...Object.entries(GEN_LINEWORK)], (value) =>
        set((gen) => (gen.line = value))
      ),
      form: this.select([['auto', 'Auto (changes on beats)'], ...Object.entries(GEN_FORMS)], (value) =>
        set((gen) => (gen.form = value))
      ),
      map: this.select([['auto', 'Auto (changes on beats)'], ...Object.entries(GEN_MAPS)], (value) =>
        set((gen) => (gen.map = value))
      ),
      land: el(
        'select',
        { onchange: (event) => set((gen) => (gen.land = event.target.value)) },
        el(
          'optgroup',
          { label: 'Invented' },
          Object.entries(GEN_LANDS).map(([value, label]) => el('option', { value }, label))
        ),
        [...new Set(Object.values(PLACES).map(([, group]) => group))].map((name) =>
          el(
            'optgroup',
            { label: name },
            Object.entries(PLACES)
              .filter(([, [, group]]) => group === name)
              .map(([value, [label]]) => el('option', { value }, label))
          )
        ),
        el('optgroup', { label: 'Anywhere' }, el('option', { value: 'anywhere' }, 'By coordinates…'))
      ),
      at: el('input', {
        type: 'text',
        maxLength: 40,
        spellcheck: false,
        placeholder: '46.8139, -71.2080',
        onchange: (event) => set((gen) => (gen.at = event.target.value.trim())),
      }),
      km: this.number({ min: 4, max: 200, step: 1 }, (value) =>
        set((gen) => (gen.km = clamp(Math.round(value) || 30, 4, 200)))
      ),
      placeNote: el('p.hint'),
      streets: this.toggles(
        [
          ['on', 'On'],
          ['off', 'Off'],
        ],
        (value) => set((gen) => (gen.streets = value === 'on'))
      ),
      zoom: this.amount((value) => set((gen) => (gen.zoom = value))),
      lettering: this.toggles(Object.entries(GEN_LETTERING), (value) =>
        set((gen) => (gen.lettering = value))
      ),
      play: this.toggles(Object.entries(GEN_PLAYS), (value) => set((gen) => (gen.play = value))),
      pace: this.toggles(
        [1, 2, 4, 8].map((beats) => [beats, String(beats)]),
        (value) => set((gen) => (gen.pace = Number(value)))
      ),
      screen: this.toggles(Object.entries(GEN_SCREENS), (value) => set((gen) => (gen.screen = value))),
      display: this.toggles(Object.entries(GEN_DISPLAYS), (value) => set((gen) => (gen.display = value))),
      focus: this.amount((value) => set((gen) => (gen.focus = value))),
      strobe: this.amount((value) => set((gen) => (gen.strobe = value))),
      triggers: Object.keys(GEN_TRIGGERS).map((key) => [
        key,
        this.select(Object.entries(GEN_SOURCES), (value) => set((gen) => (gen[key] = value))),
      ]),
      calls: this.select(Object.entries(GEN_CALLS), (value) => set((gen) => (gen.calls = value))),
      callCount: this.number({ min: 2, max: 9, step: 1 }, (value) =>
        set((gen) => (gen.callCount = clamp(Math.round(value) || 5, 2, 9)))
      ),
      callShow: Object.fromEntries(
        Object.keys(GEN_CALL_WORDS).map((word) => [
          word,
          el('input', {
            type: 'checkbox',
            onchange: () => set((gen) => (gen.callShow = this.callWords())),
          }),
        ])
      ),
      punch: this.amount((value) => set((gen) => (gen.punch = value))),
      title: el('input', {
        type: 'text',
        maxLength: 24,
        spellcheck: false,
        placeholder: 'Invented',
        onchange: (event) => set((gen) => (gen.title = event.target.value.trim())),
      }),
      finish: this.toggles(Object.entries(GEN_FINISHES), (value) => set((gen) => (gen.finish = value))),
      density: this.amount((value) => set((gen) => (gen.density = value))),
      width: this.amount((value) => set((gen) => (gen.width = value))),
      glow: this.amount((value) => set((gen) => (gen.glow = value))),
      edges: this.amount((value) => set((gen) => (gen.edges = value))),
      palette: this.select(
        Object.entries(GEN_PALETTES).map(([value, [label]]) => [value, label]),
        (value) => set((gen) => (gen.palette = value))
      ),
      by: this.select(Object.entries(GEN_COLOUR_BY), (value) => set((gen) => (gen.colourBy = value))),
      drift: this.amount((value) => set((gen) => (gen.drift = value))),
      colour2: el('input', {
        type: 'color',
        title: 'The other end',
        onchange: (event) => set((gen) => (gen.colour2 = event.target.value)),
      }),
      back: el('input', {
        type: 'color',
        onchange: (event) => set((gen) => (gen.back = event.target.value)),
      }),
      pattern: this.select([['auto', 'Auto (changes on beats)'], ...names], (value) =>
        set((gen) => (gen.pattern = value))
      ),
      pattern2: this.select([['none', 'None'], ['auto', 'Auto'], ...names], (value) =>
        set((gen) => (gen.pattern2 = value))
      ),
      blend: this.select(Object.entries(GEN_BLENDS), (value) => set((gen) => (gen.blend = value))),
      mix: this.amount((value) => set((gen) => (gen.mix = value))),
      every: this.select(
        [1, 2, 4, 8, 16, 32].map((n) => [String(n), `Every ${plural(n, 'beat')}`]),
        (value) => set((gen) => (gen.every = Number(value)))
      ),
      amount: this.amount((value) => set((gen) => (gen.amount = value))),
      speed: this.range(
        0.2,
        3,
        0.05,
        (value) => set((gen) => (gen.speed = value)),
        (value) => `${value.toFixed(2)}×`
      ),
      glitch: this.amount((value) => set((gen) => (gen.glitch = value))),
      hits: this.select(
        [
          ['off', 'Off'],
          ['bar', 'Every 4 beats'],
          ['big', 'Big hits'],
          ['often', 'Often'],
          ['chaos', 'Chaos'],
        ],
        (value) => set((gen) => (gen.hits = value))
      ),
      highlights: this.select(Object.entries(GEN_HIGHLIGHTS), (value) =>
        set((gen) => (gen.highlights = value))
      ),
      patches: this.amount((value) => set((gen) => (gen.patches = value))),
      base: this.amount((value) => set((gen) => (gen.base = value))),
      solid: this.amount((value) => set((gen) => (gen.solid = value))),
      chars: this.select(
        Object.entries(GEN_CHARSETS).map(([value, [label]]) => [value, label]),
        (value) => set((gen) => (gen.chars = value))
      ),
      colour: el('input', {
        type: 'color',
        onchange: (event) => set((gen) => (gen.colour = event.target.value)),
      }),
      rows: this.number({ min: 6, max: 200, step: 1 }, (value) =>
        set((gen) => (gen.rows = clamp(Math.round(value) || 36, 6, 200)))
      ),
      empty: el('p.hint', {}, 'No live sources yet: + makes one.'),
    });
    // rows for some of the styles only (refreshLive hides the others)
    controls.styled = [];
    // the callouts' triggers sit with the callouts, the others in a fold of their own
    const triggerRows = (calls) =>
      controls.triggers
        .filter(([key]) => key.startsWith('onCall') === calls)
        .map(([key, pick]) => this.row(GEN_TRIGGERS[key], pick, TRIGGER_INFO(key)));
    const only = (styles, ...rows) => {
      const node = el('div', {}, ...rows);
      controls.styled.push([styles.split(' '), node]);
      return node;
    };
    controls.settings = el(
      'div',
      {},
      this.row('Name', controls.name),
      el('div.buttons', {}, controls.use, controls.reroll),
      this.toggleRow('Cells', controls.vary),
      this.row('Folder', controls.bin),
      this.row(
        'Ready-made',
        controls.look,
        this.info('Sets the style, shape and colours of this live source. Then change what you like.')
      ),
      this.row('Style', controls.style),
      only('ascii', this.row('Pattern', controls.pattern)),
      only('lines', this.row('Pattern', controls.line)),
      only('forms', this.row('Shape', controls.form)),
      only(
        'maps',
        this.row('Map', controls.map),
        this.row(
          'Land',
          controls.land,
          this.info(
            'Invented land is worked out from the recipe: Reroll makes another. The real places come with the app and work offline: true heights, water, streets, metro, buildings and names. By coordinates downloads the heights of any spot on Earth once, then keeps them.\n\nHeights: Terrain Tiles (Mapzen, AWS Open Data). Streets, water, buildings and names: Overture Maps, © OpenStreetMap contributors.'
          )
        ),
        (controls.anywhereRows = el(
          'div',
          {},
          this.row(
            'Position',
            controls.at,
            this.info(
              'Latitude, longitude, as Google Maps gives them when you right-click a spot. Only the map tiles round it are asked for, from an open server.'
            )
          ),
          this.row('Width', controls.km, el('span.unit', {}, 'km')),
          controls.placeNote
        )),
        (controls.streetsRow = this.toggleRow(
          'Streets',
          controls.streets,
          'The streets and metro lines of a real place. Small streets show once it is close enough.'
        )),
        this.row('Zoom', controls.zoom, controls.zoom.readout),
        this.toggleRow(
          'Lettering',
          controls.lettering,
          'Full: readouts round the map as well as names on it. Map: only what is on the map itself. How much there is follows the size of the cell: small cells get the name, one or two big things and no small print.'
        ),
        this.toggleRow(
          'Movement',
          controls.play,
          'Drift: the map slides by, with a terminal round it. Survey: eight steps on the beats, over and over: find a sector, lay a grid over it and pick a square, zoom in as big pixels, sharpen, read the square on the displays, turn, track along, and back out to the next.'
        ),
        (controls.surveyRows = el(
          'div',
          {},
          this.toggleRow(
            'Step beats',
            controls.pace,
            'How long each step of the survey takes: 4 is a bar. With no track or BPM the beats come at 120 a minute.'
          ),
          this.toggleRow(
            'Cells show',
            controls.screen,
            'Both: the map with displays beside it. Data: only displays, different ones in each cell. Mix: some cells one, some the other.'
          ),
          this.toggleRow(
            'Displays',
            controls.display,
            'Hi-fi: lit segments, a spectrum of the heights, level meters, a compass. Tape: reels, a counter, needles, a waveform. Mix: one or the other for each survey. They need Lettering on Full.'
          ),
          this.row(
            'Pixelate',
            controls.focus,
            controls.focus.readout,
            this.info('How big the pixels get while it zooms in, before it sharpens.')
          ),
          this.row(
            'Strobe',
            controls.strobe,
            controls.strobe.readout,
            this.info('How long squares, windows and displays flicker as they come on.')
          ),
          this.row(
            'Callouts',
            controls.calls,
            this.info(
              'Places marked on the map with their name, height and coordinates. Sequence: they flicker on and off one after the other. Narrow down: several appear, all but one flicker away, and the map zooms in on the one that is left. Small cells show less of them. They need Lettering on Full or Map.'
            )
          ),
          (controls.callRows = el(
            'div',
            {},
            this.row('How many', controls.callCount),
            el(
              'div.blend-grid',
              {},
              Object.entries(GEN_CALL_WORDS).map(([word, label]) =>
                el('label.check', {}, controls.callShow[word], el('span', {}, label))
              )
            ),
            el(
              'div.fold.starts-open',
              { dataset: { key: 'live-calls' } },
              el('div.fold-head', {}, el('span', {}, 'Callouts on the sound')),
              el('div.fold-body', {}, triggerRows(true))
            )
          )),
          el(
            'div.fold',
            { dataset: { key: 'live-triggers' } },
            el('div.fold-head', {}, el('span', {}, 'Sound triggers')),
            el(
              'div.fold-body',
              {},
              triggerRows(false),
              this.row(
                'Strength',
                controls.punch,
                controls.punch.readout,
                this.info(
                  'How far, how big and how many.\n\nThe hits are those of the track, or in the preview those of a live input (Sound section, Sensitivity). With neither they play a plain pattern on the beats: bass and mid in turn, highs on half beats.'
                )
              )
            )
          )
        )),
        this.row('Title', controls.title, this.info('The name written on the map. Empty: an invented one.'))
      ),
      only(
        'lines forms maps',
        this.toggleRow(
          'Finish',
          controls.finish,
          'Pixels and ASCII draw it coarse, in squares or characters (Rows says how many down a cell). They are also the lightest to draw.'
        )
      ),
      only(
        'ascii',
        this.row(
          'Layer B',
          controls.pattern2,
          this.info('A second pattern mixed in by the blend: Auto picks one with each change.')
        ),
        this.row('Blend', controls.blend),
        this.row('B amount', controls.mix, controls.mix.readout)
      ),
      (controls.changes = this.row('Auto change', controls.every)),
      this.row(
        'Amount',
        controls.amount,
        controls.amount.readout,
        this.info(
          'ASCII: how strong the pattern is. Lines and 3D: how far things bend, move and rise. Maps: how high slices stand, how deep the shadows are, and the light that runs up the land after a beat.'
        )
      ),
      only('lines forms maps', this.row('Density', controls.density, controls.density.readout)),
      only('lines maps', this.row('Thickness', controls.width, controls.width.readout)),
      only(
        'forms',
        this.row(
          'Edges',
          controls.edges,
          controls.edges.readout,
          this.info('Outlines on the shapes; past half way the faces fade, until only the outlines are left.')
        )
      ),
      (controls.glowRow = this.row('Glow', controls.glow, controls.glow.readout)),
      this.row('Speed', controls.speed, controls.speed.readout),
      this.row(
        'Glitch',
        controls.glitch,
        controls.glitch.readout,
        this.info('Rows torn sideways for a moment after each beat.')
      ),
      this.row(
        'Hits',
        controls.hits,
        this.info(
          'Moments of high contrast on beats: invert, threshold, blackout, a white flash, corruption or a freeze, for a fraction of a second.'
        )
      ),
      only(
        'ascii',
        this.row(
          'Highlights',
          controls.highlights,
          this.info('Where and when characters may go bright. Everything else stays at the base level.')
        ),
        this.row(
          'Patches',
          controls.patches,
          controls.patches.readout,
          this.info('How much of the picture a highlight may cover.')
        ),
        this.row(
          'Base level',
          controls.base,
          controls.base.readout,
          this.info('The brightest anything gets outside a highlight.')
        ),
        this.row(
          'Solid highs',
          controls.solid,
          controls.solid.readout,
          this.info(
            'The brightest highlighted characters fill their cell, so highlights read as white, not grey text.'
          )
        )
      ),
      (controls.charsRow = this.row('Characters', controls.chars)),
      (controls.rowsRow = this.row(
        'Rows',
        controls.rows,
        this.info('Characters or pixels down a cell: more rows, finer ones.')
      )),
      this.row('Colours', controls.palette),
      (controls.colourRow = this.row('Colour', controls.colour, controls.colour2)),
      (controls.paletteRows = el(
        'div',
        {},
        this.row(
          'Coloured by',
          controls.by,
          this.info(
            'What picks the colour. Shape: each line, or the height and angle of a 3D shape. Brightness: dark to light. Or across the picture.'
          )
        ),
        this.row(
          'Drift',
          controls.drift,
          controls.drift.readout,
          this.info('How fast the colours move along.')
        )
      )),
      this.row('Background', controls.back)
    );
    $('#live').append(
      this.row('Source', controls.pick, controls.add, controls.remove),
      controls.empty,
      controls.settings
    );
  },

  addLive() {
    const gen = Generators.defaults();
    gen.name = `Glitch ${Project.data.generators.length + 1}`;
    Project.data.generators.push(gen);
    this.liveId = gen.id;
    Project.changed('generators', { apart: true });
  },

  /* the ticked words, as gen.callShow keeps them */
  callWords() {
    return Object.entries(this.liveUi.callShow)
      .filter(([, box]) => box.checked)
      .map(([word]) => word)
      .join('+');
  },

  /* how the land being looked up is doing (Places tells when it's there) */
  refreshPlace() {
    const controls = this.liveUi;
    const gen = this.liveGen();
    if (!controls || !gen) return;
    const typed = gen.style === 'maps' && gen.land === 'anywhere';
    controls.anywhereRows.hidden = !typed;
    const packed = PLACES[gen.land];
    controls.streetsRow.hidden = !packed;
    if (!typed) return;
    const key = Places.key(gen);
    controls.placeNote.textContent = !key
      ? 'Type a latitude and a longitude, such as 46.8139, -71.2080.'
      : Places.lands.has(key)
        ? 'Kept in this browser: works offline from now on.'
        : Places.failed.has(key)
          ? "The heights couldn't be downloaded. Is there a connection?"
          : 'Downloading the heights…';
  },

  /* a ready-made look (GEN_LOOKS) for the one being edited */
  applyLiveLook(key) {
    const gen = this.liveGen();
    if (!gen) return;
    const [label, settings] = GEN_LOOKS[key];
    const plainName = /^(Glitch \d+|Glitch)$/.test(gen.name);
    if (plainName || Object.values(GEN_LOOKS).some(([name]) => name === gen.name)) gen.name = label;
    Object.assign(gen, GEN_LOOK_BASE, settings);
    Project.changed('generators', { apart: true });
  },

  /* Cells that play it keep its name and draw black, like a clip that isn't loaded. */
  removeLive() {
    const gen = this.liveGen();
    if (!gen) return;
    Project.data.generators = Project.data.generators.filter((other) => other !== gen);
    for (const bin of Project.data.bins) bin.clipIds = bin.clipIds.filter((id) => id !== gen.id);
    this.liveId = null;
    Schedule.mediaChanged(); // folders that held it play without it
    Project.changed('bins', { apart: true });
  },

  /* put it in one of your folders, after its files (it then plays like a clip there) */
  liveToBin(binId) {
    const gen = this.liveGen();
    const bin = Media.bin(binId);
    if (gen && bin && !bin.clipIds.includes(gen.id)) {
      bin.clipIds.push(gen.id);
      Project.changed('bins', { apart: true });
    }
    this.refreshLive();
  },

  useLive() {
    const gen = this.liveGen();
    if (!gen || !Preview.selected.size) return;
    for (const index of Preview.selected) Project.data.cells[index].source = { kind: 'gen', id: gen.id };
    Project.changed('cells', { apart: true });
  },

  refreshLive() {
    const controls = this.liveUi;
    if (!controls) return;
    const list = Project.data.generators;
    const gen = this.liveGen();
    controls.pick.textContent = '';
    controls.pick.append(...list.map((g) => el('option', { value: g.id }, g.name)));
    controls.pick.disabled = !list.length;
    controls.remove.disabled = !gen;
    controls.empty.hidden = !!gen;
    controls.settings.hidden = !gen;
    if (!gen) return;
    controls.pick.value = gen.id;
    controls.use.disabled = !Preview.selected.size;
    if (document.activeElement !== controls.name) controls.name.value = gen.name;
    for (const key of [
      'style',
      'line',
      'form',
      'map',
      'land',
      'pattern',
      'pattern2',
      'blend',
      'hits',
      'highlights',
      'chars',
      'palette',
    ])
      controls[key].value = gen[key];
    const sliders = ['mix', 'amount', 'glitch', 'patches', 'base', 'solid', 'speed'];
    for (const key of [
      ...sliders,
      'density',
      'width',
      'glow',
      'edges',
      'drift',
      'zoom',
      'play',
      'screen',
      'display',
      'focus',
      'strobe',
      'punch',
      'finish',
      'lettering',
    ])
      controls[key].show(gen[key]);
    controls.pace.show(String(gen.pace));
    if (document.activeElement !== controls.title) controls.title.value = gen.title;
    if (document.activeElement !== controls.at) controls.at.value = gen.at;
    controls.km.value = gen.km;
    controls.streets.show(gen.streets ? 'on' : 'off');
    this.refreshPlace();
    controls.look.value = '';
    controls.by.value = gen.colourBy;
    for (const key of ['colour2', 'back']) controls[key].value = gen[key];
    const ascii = gen.style === 'ascii';
    for (const [key, pick] of controls.triggers) pick.value = gen[key];
    controls.calls.value = gen.calls;
    controls.callCount.value = gen.callCount;
    for (const [word, box] of Object.entries(controls.callShow))
      box.checked = gen.callShow.split('+').includes(word);
    controls.callRows.hidden = gen.calls === 'off';
    for (const [styles, node] of controls.styled) node.hidden = !styles.includes(gen.style);
    const picks = ascii ? [gen.pattern, gen.pattern2] : [GenShapes.picked(gen)];
    const survey = gen.style === 'maps' && gen.play === 'survey';
    controls.surveyRows.hidden = !survey;
    controls.glowRow.hidden = ascii || (gen.style === 'maps' && !survey);
    controls.changes.hidden = !picks.includes('auto');
    controls.charsRow.hidden = !ascii && gen.finish !== 'ascii';
    controls.rowsRow.hidden = !ascii && gen.finish === 'plain';
    controls.colourRow.hidden = !['one', 'two'].includes(gen.palette);
    controls.colour2.hidden = gen.palette !== 'two';
    controls.paletteRows.hidden = gen.palette === 'one';
    controls.every.value = String(gen.every);
    controls.rows.value = gen.rows;
    controls.colour.value = gen.colour;
    controls.vary.show(gen.vary);
    const bins = Project.data.bins;
    const inBins = bins.filter((bin) => bin.clipIds.includes(gen.id)).map((bin) => bin.name);
    controls.bin.textContent = '';
    controls.bin.append(
      el(
        'option',
        { value: '' },
        inBins.length ? `In ${inBins.join(', ')}` : bins.length ? 'Put in folder…' : 'No folders yet'
      ),
      ...bins
        .filter((bin) => !bin.clipIds.includes(gen.id))
        .map((bin) => el('option', { value: bin.id }, `+ ${bin.name}`))
    );
    controls.bin.value = '';
    controls.bin.disabled = !bins.length;
    controls.blend.disabled = controls.mix.disabled = gen.pattern2 === 'none';
  },
});
