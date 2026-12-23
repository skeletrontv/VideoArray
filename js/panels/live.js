/* panels/live.js: the Live sources section (Global group, in the Scenes and Overlays views). A live source is a
 * generator: a recipe of ASCII glitch patterns, lines, 3D shapes or maps, played by any cell as its source and
 * reacting to the track. This section makes, names and tunes them; the cell's source picker plays them.
 *
 * Adds to UI: buildLive, refreshLive, applyLiveLook, liveGen, addLive, removeLive, useLive, liveToBin,
 * mapControls, mapFolds
 *
 * The recipes are Project.data.generators (normalised by Generators.normalise); Generators (generators.js)
 * draws them. UI.liveId is the one being edited (the interface's, not the project's).
 */
'use strict';

UI.SECTION_INFO.live =
  "Live sources: pictures made fresh every frame instead of played from a file. Four styles: ASCII glitch patterns, Lines, 3D shapes (blobs, voxels), and Maps: invented land surveyed on a terminal. Ready-made has some to start from. Pick one as a cell's source (Live sources in the picker), or select cells and press Use in selected cells.\n\nCells: how cells playing the same one differ. Same: all alike. Offset: each cell at its own moment, with its own hits, its auto changes on different beats. Own: each also picks its own patterns and noise.\n\nPut in folder adds it to one of your folders (or drag it there in the Library view), next to clips: swaps and playlists then pick it like a clip, so a folder can mix clips and live sources.\n\nThey react to the track: patterns pulse and tear on the beats, hits flash moments of high contrast, and highlights (the only bright parts) appear in small patches just after a beat. With no track or BPM they follow a steady 120 BPM.\n\nEverything comes from the recipe, the time and the sound, so the render matches the preview.";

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
      land: this.select(Object.entries(GEN_LANDS), (value) => set((gen) => (gen.land = value))),
      zoom: this.amount((value) => set((gen) => (gen.zoom = value))),
      lettering: this.toggles(Object.entries(GEN_LETTERING), (value) =>
        set((gen) => (gen.lettering = value))
      ),
      title: el('input', {
        type: 'text',
        maxLength: 24,
        spellcheck: false,
        placeholder: 'Invented',
        onchange: (event) => set((gen) => (gen.title = event.target.value.trim())),
      }),
      ...this.mapControls(set),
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
        this.row(
          'Sequence',
          controls.sequence,
          this.info(
            'Shots cut on the beat, all of the same land: Descent goes down from high above to one summit; Enhance searches closer and closer in hard steps; War room joins up targets over the whole country; Night glider flies low in the dark; Map table turns a model round; Journey goes from place to place.\n\nLand, Title, colours and the Movement sliders stay yours; Zoom moves every shot closer or further. Each shot brings its own panels, unless Readouts is set to Panels: then yours stay.'
          )
        ),
        (controls.paceRow = this.row('Shots', controls.pace)),
        (controls.mapRow = this.row('Map', controls.map)),
        this.row(
          'Land',
          controls.land,
          this.info('Invented land, worked out from the recipe: Reroll makes another.')
        ),
        this.row('Zoom', controls.zoom, controls.zoom.readout),
        this.toggleRow(
          'Lettering',
          controls.lettering,
          'Full: readouts round the map as well as names on it. Map: only what is on the map itself. How much there is follows the size of the cell: small cells get the name, one or two big things and no small print.'
        ),
        this.row('Title', controls.title, this.info('The name written on the map. Empty: an invented one.')),
        ...this.mapFolds(controls)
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
          'ASCII: how strong the pattern is. Lines and 3D: how far things bend, move and rise. Maps: how high the land stands, how deep its shadows are.'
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
      only('lines forms', this.row('Glow', controls.glow, controls.glow.readout)),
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

  /* the maps' own controls: the sequence, how it moves, the readouts (MAP_DEFAULTS says what each does) */
  mapControls(set) {
    const own = {};
    const choice = (key, options, number = false) =>
      (own[key] = this.select(options, (value) => set((gen) => (gen[key] = number ? Number(value) : value))));
    choice('sequence', [
      ['off', 'Off'],
      ...Object.entries(MAP_SEQUENCES).map(([key, [label]]) => [key, label]),
    ]);
    const paces = [
      ['0.5', 'Half as long'],
      ['1', 'Normal length'],
      ['2', 'Twice as long'],
    ];
    choice('pace', paces, true);
    const beats = [1, 2, 4, 8, 16].map((n) => [String(n), n === 1 ? 'Every beat' : `Every ${n} beats`]);
    choice('on', beats, true);
    choice('stops', beats, true);
    choice('aim', Object.entries(MAP_AIMS));
    choice('scanBy', Object.entries(MAP_SCANS));
    choice('pointer', Object.entries(MAP_POINTERS));
    for (const key of Object.keys(MAP_PANELS)) choice(key, Object.entries(MAP_PLACES));
    own.layout = this.toggles(Object.entries(MAP_LAYOUTS), (value) => set((gen) => (gen.layout = value)));
    for (const key of MAP_AMOUNTS) own[key] = this.amount((value) => set((gen) => (gen[key] = value)));
    return own;
  },

  /* …their rows, in two folds */
  mapFolds(controls) {
    const fold = (key, name, ...rows) =>
      el(
        'div.fold',
        { dataset: { key } },
        el('div.fold-head', {}, el('span', {}, name)),
        el('div.fold-body', {}, ...rows)
      );
    const slider = (name, key, text) => this.row(name, controls[key], controls[key].readout, this.info(text));
    controls.placeRows = el(
      'div',
      {},
      ...Object.entries(MAP_PANELS).map(([key, name]) => this.row(name, controls[key])),
      slider(
        'React',
        'react',
        'How much the panels follow the music: some turn over on a beat, all swell a little, and moving ones scramble until they arrive.'
      )
    );
    return [
      fold(
        'map-movement',
        'Movement',
        this.row(
          'Moves',
          controls.on,
          this.info('How often the map makes a move: a step, a turn, a punch in, a scan.')
        ),
        slider('Step', 'step', 'How far the map travels with each move.'),
        slider(
          'Snap',
          'snap',
          'How sudden a move is. 0: it takes until the next one, so the map keeps flowing.'
        ),
        slider('Punch', 'punch', 'Closer for a moment on each move.'),
        slider('Turn', 'turn', 'How far stacked slices turn with each move.'),
        slider(
          'Bass lift',
          'lift',
          'Bass raises the land and thickens the lines (with no track: each beat does).'
        ),
        slider(
          'Drift',
          'glide',
          'Slow movement that goes on between the beats. Speed sets its pace. At 0 only the beat moves the map.'
        ),
        slider('Scan', 'scan', 'The light that runs over the land after each move.'),
        (controls.scanRow = this.row('Scan goes', controls.scanBy)),
        (controls.pathRow = this.row(
          'Path',
          controls.aim,
          this.info('Summit to summit: each move goes to another summit. Fly-overs always go straight on.')
        ))
      ),
      fold(
        'map-readouts',
        'Cursor and readouts',
        (controls.pointerRow = this.row('Cursor', controls.pointer)),
        this.row(
          'Goes on',
          controls.stops,
          this.info('How often the cursor, and the panels that move, go somewhere new.')
        ),
        slider('Trail', 'trail', 'Lines back through the places the cursor was.'),
        this.toggleRow(
          'Readouts',
          controls.layout,
          'Frame: round the map, always in the same place. Panels: over the map, each where you put it: at an edge or corner, beside the cursor, keeping clear of it, or roaming to another place each time the cursor goes on. They show with Lettering on Full.'
        ),
        controls.placeRows
      ),
    ];
  },

  addLive() {
    const gen = Generators.defaults();
    gen.name = `Glitch ${Project.data.generators.length + 1}`;
    Project.data.generators.push(gen);
    this.liveId = gen.id;
    Project.changed('generators', { apart: true });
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
      'finish',
      'lettering',
    ])
      controls[key].show(gen[key]);
    for (const key of [
      'sequence',
      'pace',
      'on',
      'stops',
      'aim',
      'scanBy',
      'pointer',
      ...Object.keys(MAP_PANELS),
    ])
      controls[key].value = String(gen[key]);
    for (const key of ['layout', ...MAP_AMOUNTS]) controls[key].show(gen[key]);
    const shots = gen.sequence !== 'off';
    controls.paceRow.hidden = !shots;
    // (a shot brings its own)
    for (const row of ['mapRow', 'scanRow', 'pathRow', 'pointerRow']) controls[row].hidden = shots;
    controls.placeRows.hidden = gen.layout !== 'panels';
    if (document.activeElement !== controls.title) controls.title.value = gen.title;
    controls.look.value = '';
    controls.by.value = gen.colourBy;
    for (const key of ['colour2', 'back']) controls[key].value = gen[key];
    const ascii = gen.style === 'ascii';
    for (const [styles, node] of controls.styled) node.hidden = !styles.includes(gen.style);
    const picks =
      gen.style === 'maps' && shots ? [] : ascii ? [gen.pattern, gen.pattern2] : [GenShapes.picked(gen)];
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
