/* panels/live.js: the Live sources section (Global group, in the Scenes view; the whole right panel of
 * the Live view, panels/liveview.js). A live source is a generator: a recipe of ASCII glitch patterns, pixels,
 * vectors, lines, 3D shapes, screens or maps, played by any cell as its source and reacting to the track. This section
 * makes, names and tunes them; the cell's source picker plays them.
 *
 * Defines: TRIGGER_INFO, BIO_INFO, ANGEL_INFO, STATUE_INFO, CRUCIFIX_INFO, SLICE_INFO
 * Adds to UI: buildLive, refreshLive, applyLiveLook, liveGen, liveEditable, addLive, removeLive, deleteLive, openLive,
 * useLive, liveToBin, refreshPlace, refreshCity, sayCity, findCity, mapControls, mapFolds, setPlay, openTransitions, refreshSceneChanges,
 * refreshAtLoop, sliceRows, refreshSlices
 *
 * The recipes are Project.data.generators (normalised by Generators.normalise); Generators (generators.js)
 * draws them. UI.liveId is the one being edited (the interface's, not the project's). In the Live view edits go to a
 * draft (liveEditable), elsewhere straight to the recipe the cells play.
 */
'use strict';

UI.SECTION_INFO.live =
  "Live sources: pictures made fresh every frame instead of played from a file. Make and preview them in the Live view (Open in Live), then send them here. The styles: ASCII glitch patterns; Pixels, Vectors, Lines and 3D shapes; Screens, whole interfaces that run by themselves; Biology, cells and plants under a microscope and colonies in a dish; Angels, feathered wheels of eyes that strike on the bass; Statues, marble ones that break into blocks and wireframe; Crucifix, a flat, spooky one made for a cross of screens; Picture slices, stills from a folder of yours cut by their brightness, each hit another slice; and Maps: invented land surveyed on a terminal, with Movement on Survey for camera moves, focus pulls and displays full of data. Ready-made has some to start from. Each is a file in the Library too, in its Live sources folder: drag it onto cells or into your folders, pick it as a cell's source, or select cells and press Use in selected cells.\n\nCells: how cells playing the same one differ. Same: all alike. Offset: each cell at its own moment, with its own hits, its auto changes on different beats. Own: each also picks its own patterns and noise. Cells filled with Start: Synced (in Fill) all show one and the same picture instead.\n\nScene changes: when it goes on to another pattern, shot or place by itself, the effects picked in Transitions can play over the change.\n\nPut in folder adds it to one of your folders (or drag it there in the Library view), next to clips: swaps and playlists then pick it like a clip, so a folder can mix clips and live sources.\n\nThey react to the track: patterns pulse and tear on the beats, hits flash moments of high contrast, and highlights (the only bright parts) appear in small patches just after a beat. With no track or BPM nothing pulses: movement goes on evenly, and only changes, Glitch, Hits and Highlights keep to 120 a minute (on maps not Glitch and Hits).\n\nThe preview in the Live view goes by the Input beside the timeline and shows only what is heard: a music file while it plays, a BPM, device or tab all the time. Pause the music, and the source just moves on evenly.\n\nEverything comes from the recipe, the time and the sound, so the render matches the preview.";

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
      onPing:
        'Each hit sends a ring out from the place it is looking for, and whatever is marked blips as it passes. In place of Radar ping on the beats.',
      onCity: 'The buildings of a Journey jump up, then settle back.',
      onCall:
        'What brings the next callout. Off: the beats and the survey do. With Narrow down the sound runs the whole survey: each hit brings one, the next hit sends all but one away, the next zooms in on it, one more opens its data, and then it starts over.',
      onCallFlicker:
        'The callouts that are up flicker, each on its own. Strength, under Sound triggers, says how long.',
      onCallDigits: 'Their letters and numbers scramble for a moment.',
      onCallSize: 'They jump bigger, then settle back.',
    }[key]
  );
/* …and for Biology's (GEN_BIO_SOUND) */
const BIO_INFO = (key) =>
  UI.info(
    {
      grow: 'What makes it grow and divide, and turn: the beats, or the hits of a band. Step beats says how many a generation takes. Off: it goes on steadily, at Speed.',
      swell:
        'Cells and colonies puff up, veins and walls thicken, pores open, spikes get longer. Amount sets how far for most of them.',
      stir: 'Things twitch, turn and wave.',
      flash: 'Some light up on each hit, others the next time.',
    }[key]
  );

/* …and for the Angels' (GEN_ANGEL_SOUND) */
const ANGEL_INFO = (key) =>
  UI.info(
    {
      strikeOn:
        'Each hit throws the wheels out past the picture, the outer one first, then the middle, then the inner. They snap back tight round the eye. Reach: the limbs lash in at the eye and tear it open, then recoil. Feather iris: it bursts open on the eye behind. Under the land: the wings are thrown open, ripples run out. Strands: they are whipped straight. Every eye opens wide and turns to you.',
      turnOn:
        'Each hit turns the wheels a notch, each its own way. Reach and Strands: they swing over to the other side. Feather iris: the rings twist against each other. Under the land: three of the buried eyes wake.',
      gazeOn: 'Each hit makes the eyes jump to look somewhere else. They also look about by themselves.',
      tenseOn: 'The louder it is, the further the eyes open and the more the feathers shiver.',
    }[key]
  );

/* …and for the Statues' (GEN_STATUE_SOUND) */
const STATUE_INFO = (key) =>
  UI.info(
    {
      burstOn: 'Each hit throws the blocks out of the stone. A halo swells.',
      flareOn: 'Wires, level lines and characters flare up on each hit.',
      jumpOn:
        'Each hit moves both parts somewhere else on the statue. Off: they wander over it by themselves, the way Parts go says.',
      snapOn: 'Each hit turns the statue an eighth of the way round, on top of its slow turning.',
      wingsOn:
        "Each hit throws Satan's wings open until they stretch, then they fold again. Off, or with nothing to hear: they open and close slowly.",
    }[key]
  );

/* …and for the Picture slices' (GEN_SLICE_SOUND) */
const SLICE_INFO = (key) =>
  UI.info(
    {
      cutOn:
        'Each hit shows another slice of the picture: only its bright parts, only the middle ones, only the dark ones. Bright for a moment, then dull. The rest is black.',
      fillOn: 'Some of the windows, the bright closed shapes in a picture, fill in for a few frames.',
      lineOn: 'One frame of the thin outline of the picture.',
    }[key]
  );

/* …and for the Crucifix's (GEN_CRUCIFIX_SOUND) */
const CRUCIFIX_INFO = (key) =>
  UI.info(
    {
      haloOn: 'The light: rays, bones, the sky round the moon and the lines flare up on each hit.',
      woundOn:
        'Each hit makes the blood run further. X-ray: the nails burn. The eyes open: they tear wide open.',
      jerkOn: 'Each hit tears and shakes the picture for a moment, and the eyes look somewhere else.',
    }[key]
  );

Object.assign(UI, {
  /* the generator being edited, or null: in the Live view a draft too, or the changed copy of a sent one */
  liveGen() {
    if (this.view === 'sources') {
      const list = Project.data.generators;
      const gen = list.find((one) => one.id === this.liveId) || list.find((one) => !one.draft) || list[0];
      return (gen && list.find((one) => one.draft === gen.id)) || gen || null;
    }
    const list = Generators.sent();
    return list.find((gen) => gen.id === this.liveId) || list[0] || null;
  },

  /* The one an edit goes to: in the Live view never one the scenes play, but a draft copy of it (made here). */
  liveEditable() {
    const gen = this.liveGen();
    if (gen && this.view === 'sources') this.showMiddle('live'); // (the composition doesn't show a draft)
    if (!gen || this.view !== 'sources' || gen.draft) return gen;
    const copy = { ...JSON.parse(JSON.stringify(gen)), id: uid('g'), draft: gen.id };
    this.liveId = gen.id;
    Project.data.generators.push(copy);
    return copy;
  },

  buildLive() {
    const set = (change, options) => {
      const gen = this.liveEditable();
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
      style: el(
        'select',
        { onchange: (event) => set((gen) => this.setStyle(gen, event.target.value)) },
        Object.values(GEN_GROUPS).map(([label, styles]) =>
          el(
            'optgroup',
            { label },
            styles.map((value) => el('option', { value }, GEN_STYLES[value]))
          )
        )
      ),
      dots: this.select([['auto', 'Auto (changes on beats)'], ...Object.entries(GEN_DOTS)], (value) =>
        set((gen) => (gen.dots = value))
      ),
      vector: this.select([['auto', 'Auto (changes on beats)'], ...Object.entries(GEN_VECTORS)], (value) =>
        set((gen) => (gen.vector = value))
      ),
      desk: this.select([['auto', 'Auto (changes on beats)'], ...Object.entries(GEN_DESKS)], (value) =>
        set((gen) => (gen.desk = value))
      ),
      bio: el(
        'select',
        { onchange: (event) => set((gen) => (gen.bio = event.target.value)) },
        el('option', { value: 'auto' }, 'Auto (changes on beats)'),
        Object.entries(GEN_BIO_GROUPS).map(([label, names]) =>
          el(
            'optgroup',
            { label },
            names.map((value) => el('option', { value }, GEN_BIO[value]))
          )
        )
      ),
      scope: this.select(Object.entries(GEN_SCOPES), (value) => set((gen) => (gen.scope = value))),
      readout: this.toggles(Object.entries(GEN_BIO_READOUTS), (value) => set((gen) => (gen.readout = value))),
      bioZoom: this.amount((value) => set((gen) => (gen.zoom = value))),
      bioPace: this.toggles(
        [1, 2, 4, 8].map((beats) => [beats, String(beats)]),
        (value) => set((gen) => (gen.pace = Number(value)))
      ),
      bioPunch: this.amount((value) => set((gen) => (gen.punch = value))),
      angel: this.select(Object.entries(GEN_ANGELS), (value) => set((gen) => (gen.angel = value))),
      weave: this.select(Object.entries(GEN_WEAVES), (value) => set((gen) => (gen.weave = value))),
      strike: this.select(Object.entries(GEN_STRIKES), (value) => set((gen) => (gen.strike = value))),
      rest: this.select(Object.entries(GEN_RESTS), (value) => set((gen) => (gen.rest = value))),
      ink: this.toggles(Object.entries(GEN_ANGEL_INKS), (value) => set((gen) => (gen.ink = value))),
      grain: this.amount((value) => set((gen) => (gen.grain = value))),
      angelZoom: this.amount((value) => set((gen) => (gen.zoom = value))),
      angelPunch: this.amount((value) => set((gen) => (gen.punch = value))),
      stagger: this.amount((value) => set((gen) => (gen.stagger = value * 0.3))),
      angelSound: Object.keys(GEN_ANGEL_SOUND).map((key) => [
        key,
        this.select(Object.entries(GEN_SOURCES), (value) => set((gen) => (gen[key] = value))),
      ]),
      statue: this.select([['auto', 'Auto (changes on beats)'], ...Object.entries(GEN_STATUES)], (value) =>
        set((gen) => (gen.statue = value))
      ),
      ...Object.fromEntries(
        ['partA', 'partB'].map((key) => [
          key,
          this.select([...Object.entries(GEN_STATUE_PARTS), ['auto', 'Auto (changes on beats)']], (value) =>
            set((gen) => (gen[key] = value))
          ),
        ])
      ),
      wander: this.toggles(Object.entries(GEN_STATUE_WAYS), (value) => set((gen) => (gen.wander = value))),
      stone: this.select(
        Object.entries(GEN_STATUE_STONES).map(([key, [label]]) => [key, label]),
        (value) => set((gen) => (gen.stone = value))
      ),
      worn: this.toggles(
        [
          ['on', 'On'],
          ['off', 'Off'],
        ],
        (value) => set((gen) => (gen.worn = value === 'on'))
      ),
      spin: this.range(
        0,
        40,
        0.5,
        (value) => set((gen) => (gen.spin = value)),
        (value) => (value ? `${(60 / value).toFixed(value > 6 ? 1 : 0)} s` : 'Off')
      ),
      floats: this.toggles(Object.entries(GEN_STATUE_FLOATS), (value) => set((gen) => (gen.floats = value))),
      detail: this.select(Object.entries(GEN_STATUE_DETAILS), (value) => set((gen) => (gen.detail = value))),
      statueZoom: this.range(
        0,
        GenStatues.CLOSEST * 100,
        1,
        (value) =>
          set((gen) => (gen.zoom = Math.min(value / 100, gen.style === 'statues' ? GenStatues.CLOSEST : 1))),
        (value) => String(value).padStart(3, ' ')
      ),
      statuePunch: this.amount((value) => set((gen) => (gen.punch = value))),
      crucifix: this.select(
        [['auto', 'Auto (changes on beats)'], ...Object.entries(GEN_CRUCIFIXES)],
        (value) => set((gen) => (gen.crucifix = value))
      ),
      crucifixPunch: this.amount((value) => set((gen) => (gen.punch = value))),
      crucifixSound: Object.keys(GEN_CRUCIFIX_SOUND).map((key) => [
        key,
        this.select(Object.entries(GEN_SOURCES), (value) => set((gen) => (gen[key] = value))),
      ]),
      statueSound: Object.keys(GEN_STATUE_SOUND).map((key) => [
        key,
        this.select(Object.entries(GEN_SOURCES), (value) => set((gen) => (gen[key] = value))),
      ]),
      bioSound: Object.keys(GEN_BIO_SOUND).map((key) => [
        key,
        this.select(Object.entries(GEN_SOURCES), (value) => set((gen) => (gen[key] = value))),
      ]),
      mirror: this.toggles(Object.entries(GEN_MIRRORS), (value) => set((gen) => (gen.mirror = value))),
      crt: this.amount((value) => set((gen) => (gen.crt = value))),
      lettersize: this.amount((value) => set((gen) => (gen.zoom = value))),
      heading: el('input', {
        type: 'text',
        maxLength: 24,
        spellcheck: false,
        placeholder: 'Invented',
        onchange: (event) => set((gen) => (gen.title = event.target.value.trim())),
      }),
      terrain: this.select(
        ['4', '8', '16', 'mixed', 'off'].map((key) => [key, GEN_TERRAINS[key]]),
        (value) => set((gen) => (gen.terrain = value))
      ),
      scans: this.toggles(
        [
          ['off', 'Off'],
          ['on', 'On'],
        ],
        (value) => set((gen) => (gen.scans = value === 'on'))
      ),
      panes: this.select(
        ['off', '4', '8', '16', 'mixed'].map((key) => [key, GEN_TERRAINS[key]]),
        (value) => set((gen) => (gen.panes = value))
      ),
      words: el('input', {
        type: 'text',
        maxLength: GenScreens.WORDS_MOST,
        spellcheck: false,
        placeholder: 'one, two, three',
        onchange: (event) => set((gen) => (gen.words = event.target.value.trim())),
      }),
      wordShare: this.amount((value) => set((gen) => (gen.wordShare = value))),
      open: this.button('Open in Live', () => this.setView('sources'), '.small'),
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
        el(
          'optgroup',
          { label: 'Tour: somewhere else each time' },
          Object.entries(GEN_TOURS).map(([value, label]) => el('option', { value }, label))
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
        el(
          'optgroup',
          { label: 'Anywhere' },
          el('option', { value: 'city' }, 'Any city, place or list…'),
          el('option', { value: 'anywhere' }, 'By coordinates…')
        )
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
      city: el('input', {
        type: 'text',
        maxLength: 80,
        spellcheck: false,
        placeholder: 'Montreal',
        onchange: (event) => this.findCity(event.target.value.trim()),
      }),
      cityKm: this.number({ min: 4, max: 200, step: 1 }, (value) =>
        set((gen) => (gen.km = clamp(Math.round(value) || 30, 4, 200)))
      ),
      cityNote: el('p.hint'),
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
      play: this.select(Object.entries(GEN_PLAYS), (value) => set((gen) => this.setPlay(gen, value))),
      change: this.select(Object.entries(GEN_CHANGES), (value) => set((gen) => (gen.change = value))),
      scenes: this.select([], (value) => set((gen) => (gen.scenes = value))),
      scenesNote: el('p.hint'),
      atLoop: this.select([], (value) => set((gen) => (gen.atLoop = value))),
      atLoopNote: el('p.hint'),
      loopEffect: this.select([], (value) => set((gen) => (gen.loopEffect = value))),
      toTransitions: this.button('Open Transitions', () => this.openTransitions(), '.small'),
      link: this.select([], (value) => set((gen) => this.setLink(gen, value))),
      partner: this.button('Add a linked wireframe', () => this.addPartner(), '.small'),
      scroll: this.toggles(Object.entries(GEN_WAYS), (value) => set((gen) => (gen.scroll = value))),
      scrollSpeed: this.amount((value) => set((gen) => (gen.scrollSpeed = value))),
      start: this.toggles(Object.entries(GEN_STARTS), (value) => set((gen) => (gen.start = value))),
      ground: this.toggles(Object.entries(GEN_GROUNDS), (value) => set((gen) => (gen.ground = value))),
      traffic: this.amount((value) => set((gen) => (gen.traffic = value))),
      marks: this.toggles(
        [
          ['on', 'On'],
          ['off', 'Off'],
        ],
        (value) => set((gen) => (gen.marks = value === 'on'))
      ),
      // (listed, since an object puts its number keys first)
      radar: this.select(
        ['off', '1', '2', '4', '8'].map((value) => [value, GEN_RADARS[value]]),
        (value) => set((gen) => (gen.radar = value))
      ),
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
      ...this.mapControls(set),
      ...this.fieldControls(set),
      // (a zoom takes eight of the steps gen.pace is for)
      seekEvery: this.toggles(
        [1, 2, 4, 8].map((pace) => [String(pace), String(pace * 8)]),
        (value) => set((gen) => (gen.pace = Number(value)))
      ),
      closer: this.amount((value) => set((gen) => (gen.closer = value))),
      scout: this.amount((value) => set((gen) => (gen.scout = value))),
      rounds: this.amount((value) => set((gen) => (gen.rounds = value))),
      ...this.lensControls(set),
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
    // the wireframe city: the maps' own drawing with a movement of its own, so its land, displays and sound are theirs too
    $('option[value=maps]', controls.style).after(el('option', { value: 'wire' }, 'Wireframe city'));
    controls.play.append(
      el(
        'optgroup',
        { label: 'Sequences of shots' },
        Object.entries(MAP_SEQUENCES).map(([key, [label]]) => el('option', { value: `shots:${key}` }, label))
      )
    );
    controls.settings = el(
      'div',
      {},
      this.row('Name', controls.name),
      el(
        'div.buttons',
        {},
        (controls.placing = el('span.live-placing.not-in-live', {}, controls.use, controls.open)),
        controls.reroll
      ),
      this.toggleRow('Cells', controls.vary),
      (controls.binRow = this.row('Folder', controls.bin)),
      this.row(
        'Ready-made',
        controls.look,
        this.info('Sets the style, shape and colours of this live source. Then change what you like.')
      ),
      this.row('Style', controls.style),
      only('ascii', this.row('Pattern', controls.pattern)),
      only('lines', this.row('Pattern', controls.line)),
      only('forms', this.row('Shape', controls.form)),
      only('dots', this.row('Pattern', controls.dots)),
      only('vectors', this.row('Pattern', controls.vector)),
      only(
        'screens',
        this.row('Screen', controls.desk),
        (controls.scansRow = this.row(
          'Scans',
          controls.scans,
          this.info(
            'Some of its windows show scanned land, a specimen and noise. Across a wall each screen then has windows of its own, and now and then one land goes across all of them.'
          )
        )),
        (controls.terrainRow = this.row(
          'New terrain',
          controls.terrain,
          this.info(
            'How often the land under the windows is swapped for a completely different one. Mixed: now 4 beats, now 8, now 16.'
          )
        )),
        (controls.panesRow = this.row(
          'New layout',
          controls.panes,
          this.info(
            'How often its panes set themselves out differently. Mixed: now 4 beats, now 8, now 16. (Mission control, Node windows, CAD, Control desk and Index.)'
          )
        )),
        (controls.headingRow = this.row(
          'Title',
          controls.heading,
          this.info('The name written on it. Empty: an invented one.')
        )),
        (controls.wordsRow = this.row(
          'Words',
          controls.words,
          this.info(
            'Your own words or short phrases in what the Code grid types, with commas between them. Empty: none.'
          )
        )),
        (controls.wordShareRow = this.row(
          'Frequency',
          controls.wordShare,
          controls.wordShare.readout,
          this.info(
            'How much of the code and the numbers your words take the place of. 0: none of it. 100: nothing but your words.'
          )
        )),
        this.row('Text size', controls.lettersize, controls.lettersize.readout),
        this.row(
          'Monitor',
          controls.crt,
          controls.crt.readout,
          this.info(
            'An old monitor in front of it: bulging glass, scan lines, colours pulled apart at the edges. 0: none, and lighter to draw.'
          )
        )
      ),
      only(
        'bio',
        this.row('Specimen', controls.bio),
        this.row(
          'Microscope',
          controls.scope,
          this.info(
            'Glow: lit outlines and insides on black. Electron: grey relief with bright edges, as from an electron microscope; Colours tint it. Stained: ink on a slide, for a light Background. Lines: outlines only.'
          )
        ),
        this.row('Zoom', controls.bioZoom, controls.bioZoom.readout),
        this.toggleRow(
          'Readouts',
          controls.readout,
          'Scale: a scale bar and the magnification, which follow the view. Full: frames that follow single cells or colonies too, saying what they are doing. The specimens are invented.'
        ),
        el(
          'div.fold.starts-open',
          { dataset: { key: 'live-bio' } },
          el('div.fold-head', {}, el('span', {}, 'What the sound does')),
          el(
            'div.fold-body',
            {},
            controls.bioSound.map(([key, pick]) => this.row(GEN_BIO_SOUND[key], pick, BIO_INFO(key))),
            this.toggleRow(
              'Step beats',
              controls.bioPace,
              'How many beats (or hits) a step of growth takes: a generation of cells, a ring of a colony.'
            ),
            this.row(
              'Strength',
              controls.bioPunch,
              controls.bioPunch.readout,
              this.info('How strongly they swell, stir and light up.')
            )
          )
        )
      ),
      only(
        'angels',
        this.row('Angel', controls.angel),
        (controls.weaveRow = this.row(
          'Grows as',
          controls.weave,
          this.info(
            'One eye: the Feather iris by itself. The others grow over a whole wall: eyes of different sizes on some of its monitors, joined by feathers that run on behind the bezels.\n\nPlait: rings of broad feathers, joined by thick plaits. Plumage: feathers over everything, small eyes among the big ones. One body: one huge eye, its limbs reaching down every arm. Threads: ropes of thin strands with black around them.\n\nTo put it on the wall, send it to Whole wall. Wall, under the preview, shows it there first. Reroll grows another one. Zoom makes the eyes and ropes bigger or smaller, Density sets how many feathers.'
          )
        )),
        this.toggleRow(
          'Ink',
          controls.ink,
          'Dither: black and one colour, in dots. Etched: lines that swell where it is bright (Under the land: only its level lines). Smooth: all the shades between. Finish on Pixels or ASCII draws it in those instead.'
        ),
        (controls.grainRow = this.row(
          'Grain',
          controls.grain,
          controls.grain.readout,
          this.info('How big the dots are, or how far apart the lines. Bigger dots are lighter to draw.')
        )),
        this.row('Zoom', controls.angelZoom, controls.angelZoom.readout),
        el(
          'div.fold.starts-open',
          { dataset: { key: 'live-angel' } },
          el('div.fold-head', {}, el('span', {}, 'What the sound does')),
          el(
            'div.fold-body',
            {},
            (controls.strikeRow = this.row(
              'Strike',
              controls.strike,
              this.info(
                'What a strike does. Burst: the wheels are thrown out past the picture. Clench: they slam shut round the eye, every eye closed, then spring open. Lunge: the eye comes at you. Tumble: each wheel is flung right over. Halo: they lock flat, facing you, and hold still. Slash: they turn on edge and sweep across like blades. Bristle: the feathers shoot out as spines. Judder: out in three jerks. Another each hit: all of them, in a shuffled order. In each the outer wheel goes first (Stagger).'
              )
            )),
            (controls.restRow = this.row(
              'Rings rest',
              controls.rest,
              this.info(
                'The angles the wheels stand at between strikes. Always the same: as Throne first had them. Its own: another for each source (and each cell, with Cells on Own). New after each strike: every strike leaves the wheels at new angles; with nothing to listen to they drift slowly from one to the next.'
              )
            )),
            controls.angelSound.map(([key, pick]) => this.row(GEN_ANGEL_SOUND[key], pick, ANGEL_INFO(key))),
            this.row(
              'Stagger',
              controls.stagger,
              controls.stagger.readout,
              this.info(
                'How long after the outer wheel the next one strikes, in thousandths of a second. The other angels: how far apart their parts strike. 0: all at once.'
              )
            ),
            this.row(
              'Strength',
              controls.angelPunch,
              controls.angelPunch.readout,
              this.info('How far everything is thrown, and how strongly it tenses. 0: no strikes.')
            )
          )
        )
      ),
      only(
        'statues',
        this.row(
          'Statue',
          controls.statue,
          this.info(
            'Scans of real sculptures. Mary is a mourning Penelope and Satan the god Pan, with wings and horns drawn on; the cross is drawn too. Jesus on the cross and the Pietà are by Scan the World (CC BY-NC-SA 4.0): credit them, and show them only where nobody makes money. The others are from Three D Scans. All together is four statues, so the heaviest.'
          )
        ),
        this.row(
          'Detail',
          controls.detail,
          this.info(
            'How much work a statue is: its triangles, how fine the marble is, how smooth its edges are. Low is for slow computers and grids full of statues: 4,000 triangles. Medium: 10,000. High: 32,000. Full: up to 100,000. Auto goes by how big the statue is on the screen, and lower when Quality on Auto finds the computer falling behind. A render on Auto goes by size alone.'
          )
        ),
        this.row(
          'First part',
          controls.partA,
          this.info(
            'What a part of the statue turns into. Amount: how much of it. Density: how small the blocks, how close the wires, lines and characters. Blocks are the most work, characters the least.'
          )
        ),
        this.row('Second part', controls.partB),
        this.toggleRow('Parts go', controls.wander, 'Which way the parts wander over the statue.'),
        this.row(
          'Rotation',
          controls.spin,
          controls.spin.readout,
          this.info(
            'How fast it turns: the seconds a whole turn takes. The altar is carved on one side only, so it sways instead. Speed is for everything else: the parts, the floating, the wings.'
          )
        ),
        this.toggleRow(
          'Turning',
          controls.floats,
          'Upright: round its own height. Float: that, swaying and bobbing in space. Tumble: every way round.'
        ),
        this.row('Stone', controls.stone),
        this.toggleRow('Wears', controls.worn, "Mary's halo, Satan's wings and horns, Jesus's cross."),
        this.row('Zoom', controls.statueZoom, controls.statueZoom.readout),
        el(
          'div.fold.starts-open',
          { dataset: { key: 'live-statue' } },
          el('div.fold-head', {}, el('span', {}, 'What the sound does')),
          el(
            'div.fold-body',
            {},
            controls.statueSound.map(([key, pick]) =>
              this.row(GEN_STATUE_SOUND[key], pick, STATUE_INFO(key))
            ),
            this.row(
              'Strength',
              controls.statuePunch,
              controls.statuePunch.readout,
              this.info('How far the blocks fly and how bright it flares. 0: neither.')
            )
          )
        )
      ),
      only(
        'crucifix',
        this.row(
          'Design',
          controls.crucifix,
          this.info(
            "Made for a cross of screens: put its cells in one video matrix group and each screen shows its own part, whatever the gaps between them: the sign, the hands, the head, the body, the feet. In a cell by itself, or on another wall, it's one whole figure.\n\nDrawn after a scan by Scan the World (CC BY-NC-SA 4.0): credit them, and show it only where nobody makes money."
          )
        ),
        el(
          'div.fold.starts-open',
          { dataset: { key: 'live-crucifix' } },
          el('div.fold-head', {}, el('span', {}, 'What the sound does')),
          el(
            'div.fold-body',
            {},
            controls.crucifixSound.map(([key, pick]) =>
              this.row(GEN_CRUCIFIX_SOUND[key], pick, CRUCIFIX_INFO(key))
            ),
            this.row(
              'Strength',
              controls.crucifixPunch,
              controls.crucifixPunch.readout,
              this.info('How strongly it answers the hits. 0: not at all.')
            )
          )
        )
      ),
      only('stills', ...this.sliceRows(controls)),
      only(
        'dots vectors lines forms bio angels statues',
        this.toggleRow(
          'Mirror',
          controls.mirror,
          'Folds the picture over itself: left and right, all four quarters, or six slices like a kaleidoscope.'
        )
      ),
      only(
        'maps',
        (controls.mapRow = this.row('Map', controls.map)),
        this.row(
          'Land',
          controls.land,
          this.info(
            'Invented land is worked out from the recipe: Reroll makes another. Harbour city, River delta and Mountain towns have streets, a metro and buildings too. A tour goes to another place with each survey or journey. The real places come with the app and work offline: true heights, water, streets, metro, buildings and names. By coordinates downloads the heights of any spot on Earth once, then keeps them.\n\nHeights: Terrain Tiles (Mapzen, AWS Open Data). Streets, water, buildings and names: Overture Maps, © OpenStreetMap contributors.'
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
        (controls.cityRows = el(
          'div',
          {},
          this.row(
            'Place',
            controls.city,
            this.info(
              'A city, a town, or a part of one: Montreal, or London, Ontario, or Mile End, Montreal. Its streets, water, neighbourhoods and heights are downloaded once (some 20 to 80 MB for a city) and kept in this browser, so it plays offline from then on. Save with clips takes them along.\n\nMovement: Zoom in on targets goes to neighbourhoods picked for it, down to their streets, unless you give it a list of places. The list alone will do: the maps go round what is on it.\n\nThe name is looked up in a list that comes with the app; only map tiles are asked for from an open server.\n\nWhen you show or publish it, credit: © OpenStreetMap contributors, Overture Maps Foundation.'
            )
          ),
          (controls.cityKmRow = this.row('Width', controls.cityKm, el('span.unit', {}, 'km'))),
          this.buildPlaceList(controls),
          controls.cityNote
        )),
        (controls.streetsRow = this.toggleRow(
          'Streets',
          controls.streets,
          'The streets and metro lines of a real place. Small streets show once it is close enough.'
        )),
        this.row('Zoom', controls.zoom, controls.zoom.readout),
        (controls.letteringRow = this.toggleRow(
          'Lettering',
          controls.lettering,
          'Full: readouts round the map as well as names on it. Map: only what is on the map itself. How much there is follows the size of the cell: small cells get the name, one or two big things and no small print.'
        )),
        this.row(
          'Movement',
          controls.play,
          this.info(
            'City rises: the map from above, then its roads, train lines and buildings stand up out of it, traffic runs, and the view circles it; then the next place. Endless scroll: the land goes by without end, and what stands out on it is locked on to and called out.\n\nOn the beat: the map makes a move every few beats, with a terminal round it or panels over it; the sliders under How it moves say how. Zoom in on targets: a wide map, seen from high up; small callouts come up, one is locked on to, and the view zooms in on it, calls out the ground there, then goes back out to the next. Survey: eight steps on the beats, over and over: find a sector, lay a grid over it and pick a square, zoom in as big pixels, sharpen, read the square on the displays, turn, track along, and back out to the next. Journey: ten steps from a turning globe to a region, its map, several sites, the one that is picked, and a wireframe model of it that builds up and turns.\n\nSequences are shots cut on the beat, all of the same land: Descent goes down from high above to one summit; Enhance searches closer and closer in hard steps; War room joins up targets over the whole country; Night glider flies low in the dark; Map table turns a model round; Place to place stops to look at each. Zoom moves every shot closer or further, and each shot brings its own panels, unless Readouts is set to Panels: then yours stay.'
          )
        ),
        (controls.shotsRow = this.row('Shots', controls.shots)),
        this.row(
          'Linked to',
          controls.link,
          this.info(
            'Follows another map or wireframe: the same land, and the spot that one picks. A wireframe starts to rise the moment its map has picked a place, and circles it until the next. Put the two in cells side by side; for one after the other in the same cell, Movement: Journey or City rises does it by itself. Survey and City rises follow the spot, the other movements only share the land.\n\nThe button makes the partner: a wireframe for a map, a map for a wireframe.'
          )
        ),
        el('div.buttons', {}, controls.partner),
        (controls.scrollRows = el(
          'div',
          {},
          this.toggleRow(
            'Goes',
            controls.scroll,
            'Which way the view travels. Invented land goes on for ever. A real place ends, so there the view goes to and fro, a little further along each time; Map: Fly-over keeps going.'
          ),
          this.row('Pace', controls.scrollSpeed, controls.scrollSpeed.readout),
          this.fieldRows(controls)
        )),
        (controls.seekRows = el(
          'div',
          {},
          this.toggleRow(
            'Zoom beats',
            controls.seekEvery,
            'How long one target takes, from the wide view in and back out: 32 beats are 8 bars. The zooms themselves are always about a beat long. With no track or BPM the beats come at 120 a minute. It keeps an even tempo, never moving with single beats.'
          ),
          this.row(
            'Closer',
            controls.closer,
            controls.closer.readout,
            this.info(
              'How close it gets to a target: 3 to 12 times. Zoom, above, says how far off it starts: 0 is the furthest.'
            )
          ),
          this.row(
            'Scan',
            controls.scout,
            controls.scout.readout,
            this.info(
              'Before each target the wide view goes round over the land, this far out. 0: it goes straight to the target. Turn Zoom, above, up a little, so there is land left to go over.'
            )
          ),
          this.row(
            'Turn',
            controls.rounds,
            controls.rounds.readout,
            this.info(
              'How far the view turns round the target while it is close, always seen from straight above: 100% is once round.'
            )
          ),
          this.lensRows(controls)
        )),
        (controls.wireRows = el(
          'div',
          {},
          (controls.startRow = this.toggleRow(
            'Rises from',
            controls.start,
            'Its map: starts as the map seen from above, tips over, and the city stands up out of it. Nothing: the ground draws itself first.'
          )),
          this.toggleRow('Ground', controls.ground),
          this.row(
            'Traffic',
            controls.traffic,
            controls.traffic.readout,
            this.info('Cars along the roads and trains on their lines. 0: none.')
          )
        )),
        (controls.marksRow = this.toggleRow(
          'Callouts',
          controls.marks,
          'Small labels on what is picked out: places as they scroll by or before a zoom, the tallest buildings and the trains of a city, sites on the globe.'
        )),
        (controls.changeRow = this.row(
          'Transition',
          controls.change,
          this.info(
            'How one picture takes over from the next: between the globe, the map and the city of a Journey, when a tour moves on to another place, and when Map is on Auto. Mix: a different one each time.'
          )
        )),
        ...this.mapFolds(controls),
        (controls.surveyRows = el(
          'div',
          {},
          (controls.paceRow = this.toggleRow(
            'Step beats',
            controls.pace,
            'How long each step takes: 4 is a bar. With no track or BPM the steps still come at 120 a minute, but nothing pulses.'
          )),
          (controls.screenRow = this.toggleRow(
            'Cells show',
            controls.screen,
            'Both: the map with displays beside it. Data: only displays, different ones in each cell. Mix: some cells one, some the other.'
          )),
          (controls.displayRow = this.toggleRow(
            'Displays',
            controls.display,
            'Hi-fi: lit segments, a spectrum of the heights, level meters, a compass. Tape: reels, a counter, needles, a waveform. Mix: one or the other for each survey. They need Lettering on Full.'
          )),
          (controls.focusRow = this.row(
            'Pixelate',
            controls.focus,
            controls.focus.readout,
            this.info('How big the pixels get while it zooms in, before it sharpens.')
          )),
          (controls.strobeRow = this.row(
            'Strobe',
            controls.strobe,
            controls.strobe.readout,
            this.info('How long squares, windows and displays flicker as they come on.')
          )),
          this.row(
            'Radar ping',
            controls.radar,
            this.info(
              'Rings going out from the place it is looking for; whatever is marked on the map blips as one passes over it. To have the sound send them, pick a band for Radar ping under Sound triggers.'
            )
          ),
          (controls.callsRow = this.row(
            'Callouts',
            controls.calls,
            this.info(
              'Places marked on the map with their name, height and coordinates. Sequence: they flicker on and off one after the other. Narrow down: several appear, all but one flicker away, and the map zooms in on the one that is left. Small cells show less of them. They need Lettering on Full or Map.'
            )
          )),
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
            (controls.callSound = el(
              'div.fold.starts-open',
              { dataset: { key: 'live-calls' } },
              el('div.fold-head', {}, el('span', {}, 'Callouts on the sound')),
              el('div.fold-body', {}, triggerRows(true))
            ))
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
                  'How far, how big and how many.\n\nThe hits are those of the track, or in the preview those of a live input (Sound section, Sensitivity). With only a BPM they play a plain pattern on its beats: bass and mid in turn, highs on half beats. With no sound at all, only Pick square, Open data, Radar ping and the callouts’ Next one go on, at 120 a minute; nothing shakes the map.'
                )
              )
            )
          )
        )),
        (controls.titleRow = this.row(
          'Title',
          controls.title,
          this.info('The name written on the map. Empty: an invented one.')
        ))
      ),
      only(
        'dots vectors lines forms maps bio angels statues crucifix',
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
      (controls.changes = this.row(
        'Auto change',
        controls.every,
        this.info(
          'How often Auto picks another. Screens also move on by themselves this often: another view, layout or window.'
        )
      )),
      (controls.scenesRows = el(
        'div',
        {},
        this.row(
          'Scene changes',
          controls.scenes,
          this.info(
            "What happens when this live source goes on to something else by itself: another pattern, shape or map picked by Auto, a new shot of a sequence, the next place of a tour, the stages of a Journey, a Survey's next area and its zoom in, a screen's next view.\n\nYour Transitions: one of the effects picked in Transitions (Scenes view) plays over each change, for as long as Blend says there, but never longer than half the time to the next change. The old picture holds still while the new one comes in. Random transition can stay off: that is for cells swapping clips. Transition clips and Mosh don't take part.\n\nMaps can also keep their own Transition, or cut."
          )
        ),
        controls.scenesNote,
        (controls.scenesButtons = el('div.buttons', {}, controls.toTransitions))
      )),
      this.row(
        'At the loop',
        controls.atLoop,
        this.info(
          "What it does where the Clip ends and starts again, with Seamless loop on in Render.\n\nFit: its movement is timed to end where it began, so there is nothing to see. For what turns, waves, flows or goes round in cycles.\n\nTransition: an effect goes from the end over into the start, for as long as Loop blend says in Render. For what never comes back, like an endless scroll.\n\nCut: it just starts again.\n\nAuto: Fit where that's possible without rushing it, else Transition. A Show has no end, so nothing of this happens there."
        )
      ),
      (controls.loopEffectRow = this.row('Loop effect', controls.loopEffect)),
      controls.atLoopNote,
      (controls.amountRow = this.row(
        'Amount',
        controls.amount,
        controls.amount.readout,
        this.info(
          'ASCII: how strong the pattern is. Pixels, Vectors, Lines, 3D and Biology: how far things bend, move and rise. Screens: how much the sound moves them. Maps: how high the land stands, how deep its shadows are. Angels: how long the feathers, spikes and hairs are; Under the land: how steep it looks. Statues: how much of them breaks into parts. Crucifix: how much blood, how far the eyes open.'
        )
      )),
      only(
        'dots vectors screens lines forms maps bio angels statues crucifix',
        this.row('Density', controls.density, controls.density.readout)
      ),
      only(
        'vectors lines maps bio angels statues',
        this.row('Thickness', controls.width, controls.width.readout)
      ),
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
      (controls.speedRow = this.row('Speed', controls.speed, controls.speed.readout)),
      (controls.glitchRow = this.row(
        'Glitch',
        controls.glitch,
        controls.glitch.readout,
        this.info(
          'Rows torn sideways for a moment after each beat. On maps only when there is sound or a BPM.'
        )
      )),
      (controls.hitsRow = this.row(
        'Hits',
        controls.hits,
        this.info(
          'Moments of high contrast on beats: invert, threshold, blackout, a white flash, corruption or a freeze, for a fraction of a second. On maps only when there is sound or a BPM.'
        )
      )),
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
      (controls.paletteRow = this.row('Colours', controls.palette)),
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
      (controls.pickRow = this.row('Source', controls.pick, controls.add, controls.remove)),
      controls.empty,
      controls.settings
    );
  },

  /* Movement: a GEN_PLAYS name, or a sequence of shots ('shots:' and its MAP_SEQUENCES name) */
  setPlay(gen, value) {
    const shots = value.startsWith('shots:');
    gen.play = shots ? 'drift' : value;
    gen.sequence = shots ? value.slice(6) : 'off';
  },

  /* Style: a GEN_STYLES name, or 'wire', the maps' style with its city movement */
  setStyle(gen, value) {
    if (value === 'wire') {
      Object.assign(gen, { style: 'maps', play: 'city', sequence: 'off', ground: 'lines' });
      gen.traffic ||= 0.6;
    } else {
      if (value === 'maps' && gen.style === 'maps' && gen.play === 'city') gen.play = 'survey';
      gen.style = value;
      if (value !== 'statues') gen.zoom = Math.min(gen.zoom, 1); // (only theirs goes further)
      // (what breaks out of the stone needs a colour of its own)
      if (['statues', 'crucifix'].includes(value) && gen.palette === 'one') gen.palette = 'two';
      if (value === 'stills') Object.assign(gen, { palette: 'one', finish: 'plain', every: 4 });
    }
  },

  /* The Picture slices' rows: the folder, when the next picture comes, what the sound does, the film. Each control sits in
     controls.slices under its setting's name, with how to show a value in it. → the rows */
  sliceRows(controls) {
    const set = (edit) => {
      const gen = this.liveEditable();
      if (!gen) return;
      edit(gen);
      Project.changed('generators');
    };
    const keep = (key) => (value) => set((gen) => (gen[key] = value));
    const slices = (controls.slices = {});
    const pick = (key, options) => {
      const node = this.select(Object.entries(options), keep(key));
      slices[key] = { node, show: (value) => (node.value = value) };
      return node;
    };
    const some = (key, options) => {
      const node = this.toggles(Object.entries(options), keep(key));
      slices[key] = { node, show: (value) => node.show(value) };
      return node;
    };
    const slider = (key, label, info) => {
      const node = this.amount(keep(key));
      slices[key] = { node, show: (value) => node.show(value) };
      return this.row(label, node, node.readout, ...(info ? [this.info(info)] : []));
    };
    const onOff = (key, label, info) => {
      const node = this.toggles(
        [
          ['on', 'On'],
          ['off', 'Off'],
        ],
        (value) => keep(key)(value === 'on')
      );
      slices[key] = { node, show: (value) => node.show(value ? 'on' : 'off') };
      return this.toggleRow(label, node, info);
    };
    const fold = (key, name, ...rows) =>
      el(
        'div.fold.starts-open',
        { dataset: { key } },
        el('div.fold-head', {}, el('span', {}, name)),
        el('div.fold-body', {}, ...rows)
      );

    // a folder added from here is the one it plays
    controls.pictures = this.select([], keep('pictures'));
    const taken = () => new Set(Images.folders.keys());
    const use = (before) => {
      const added = Images.folderList().find(({ id }) => !before.has(id));
      if (added) set((gen) => (gen.pictures = added.id));
    };
    const files = el('input', {
      type: 'file',
      hidden: true,
      multiple: true,
      webkitdirectory: true,
      onchange: (event) => {
        const before = taken();
        Images.add(Library.fromInput(event.target.files));
        event.target.value = '';
        use(before);
      },
    });
    controls.every2 = this.select(
      [1, 2, 4, 8, 16, 32].map((n) => [String(n), plural(n, 'beat')]),
      (value) => set((gen) => (gen.every = Number(value)))
    );
    return [
      this.row(
        'Pictures',
        controls.pictures,
        this.info(
          'A folder of the image library (Logos & images, in the Library view). Photos with strong light work best: windows, arches, silhouettes. Upright ones get their sides filled. Without a folder it plays three drawn churches that come with the app.\n\nSave with clips takes the pictures along.'
        )
      ),
      (controls.picturesNote = el('p.hint')),
      el(
        'div.buttons',
        {},
        files,
        this.button('Add folder', async () => {
          const before = taken();
          await this.addFolder('images', files);
          use(before);
        })
      ),
      this.toggleRow('Order', some('pictureOrder', GEN_SLICE_ORDERS)),
      this.row(
        'Next after',
        controls.every2,
        this.info('How many beats each picture stays. A few black frames come before the next one.')
      ),
      this.toggleRow(
        'Black for',
        some('blackFor', GEN_SLICE_GAPS),
        'How many black frames before each new picture.'
      ),
      onOff('closeUp', 'Close-up', 'Halfway through, each picture is shown again from closer by.'),
      this.row(
        'On a wall',
        pick('acrossWall', GEN_SLICE_WALLS),
        this.info(
          'For cells in one video matrix group. One each: every screen has a picture of its own. Across: one picture over all of them. In turn: first one each, then one across.'
        )
      ),
      fold(
        'live-slices-sound',
        'What the sound does',
        ...Object.entries(GEN_SLICE_SOUND).map(([key, label]) =>
          this.row(label, pick(key, GEN_SOURCES), SLICE_INFO(key))
        )
      ),
      fold(
        'live-slices',
        'Slices',
        slider('cutWidth', 'Width', 'How much of the brightness one slice takes.'),
        slider('cutPlace', 'Position', 'Darker or brighter parts of the picture.'),
        slider('cutSlide', 'Slide', 'How far a slice wanders through the brightness while it shows.'),
        slider(
          'cutHold',
          'Hold',
          'What happens between hits. Every few frames the slice stays (Hold), jumps to another (Swap) or goes black (Drop): the three sliders say how often each.'
        ),
        slider('cutSwap', 'Swap', 'How often it jumps to another slice between hits.'),
        slider('cutDrop', 'Drop', 'How often it goes black for a few frames between hits.'),
        slider('dull', 'Dull', 'How bright it stays after the first frames of a hit.')
      ),
      fold(
        'live-slices-lines',
        'Windows and outline',
        slider('fillShare', 'How many', 'How many of the windows fill in on a hit.'),
        this.toggleRow(
          'Windows',
          some('fillTone', GEN_SLICE_TONES),
          'White on black, or black in the bright picture.'
        ),
        this.toggleRow(
          'Outline',
          some('outlines', GEN_SLICE_LINES),
          'Hits: for one frame on each hit. All: over the whole picture all the time, brighter on hits.'
        )
      ),
      fold(
        'live-slices-film',
        'Film',
        slider(
          'filmGrain',
          'Grain',
          'Fine noise, which crumbles the edges of a slice more the longer it shows.'
        ),
        slider('clumps', 'Clumps', 'Soft patches that eat into the edges of a slice.'),
        onOff('whiteFlash', 'White flash', 'One white frame as each picture comes.'),
        onOff(
          'flashLimit',
          'Flash limit',
          'No part of a screen flashes more than three times in a second: what would go over is dimmed. Fast flashing can set off seizures in some people, so leave this on in front of an audience.'
        )
      ),
    ];
  },

  refreshSlices(gen) {
    const controls = this.liveUi;
    const on = gen.style === 'stills';
    const rows = ['amountRow', 'speedRow', 'glitchRow', 'hitsRow', 'paletteRow'];
    for (const row of rows) controls[row].hidden = on;
    if (!on) return;
    const folders = Images.folderList().map(({ id, name, imageIds }) => [id, name, imageIds.length]);
    if (this.whenChanged('live-pictures', [folders, gen.pictures])) {
      const { pictures } = controls;
      pictures.textContent = '';
      pictures.append(
        el('option', { value: '' }, 'Drawn churches (built in)'),
        ...folders.map(([value, name, count]) => el('option', { value }, `${name} (${count})`))
      );
      if (gen.pictures && !Images.folder(gen.pictures))
        pictures.append(el('option', { value: gen.pictures }, `${gen.pictures.split('/').pop()} (not loaded)`)); // prettier-ignore
    }
    controls.pictures.value = gen.pictures;
    controls.picturesNote.textContent = GenSlices.problem(gen);
    controls.picturesNote.hidden = !controls.picturesNote.textContent;
    controls.every2.value = String(gen.every);
    for (const [key, { show }] of Object.entries(controls.slices)) show(gen[key]);
    controls.slices.fillTone.node.parentNode.hidden = gen.fillOn === 'off';
    controls.scenesRows.hidden = controls.changes.hidden = controls.glowRow.hidden = true;
    controls.paletteRows.hidden = controls.colour2.hidden = true;
    controls.colourRow.hidden = false;
  },

  /* to where the effects are picked: the Transitions section, in the Scenes view */
  openTransitions() {
    this.setView('scenes');
    const section = $('section[data-key="swaps"]');
    if (section.classList.contains('collapsed')) $('h2', section).click();
    const effects = $('.fold[data-key="swap-effects"]', section);
    if (effects.classList.contains('collapsed')) $('.fold-head', effects).click();
    section.scrollIntoView({ block: 'start' });
  },

  /* Scene changes: a map has a choice of its own too (its Transition), the others only cut by themselves */
  refreshSceneChanges(gen) {
    const controls = this.liveUi;
    const maps = gen.style === 'maps';
    if (this.whenChanged('live-scenes', [maps])) {
      controls.scenes.textContent = '';
      for (const [value, label] of Object.entries(GEN_SCENES))
        if (maps || value !== 'cut') controls.scenes.append(el('option', { value }, maps || value !== 'own' ? label : 'Cut')); // prettier-ignore
      // (with the maps' own rows, beside the Transition it stands in for)
      if (maps) controls.changeRow.before(controls.scenesRows);
      else controls.changes.after(controls.scenesRows);
    }
    controls.scenes.value = !maps && gen.scenes === 'cut' ? 'own' : gen.scenes;
    controls.changeRow.hidden = gen.scenes !== 'own';
    const says = GenScenes.says(gen, Project.data);
    controls.scenesNote.textContent = says;
    controls.scenesNote.hidden = !says;
    controls.scenesButtons.hidden = gen.scenes !== 'project';
  },

  /* At the loop: what Auto comes to, and only the ways this one has */
  refreshAtLoop(gen) {
    const controls = this.liveUi;
    const project = Project.data;
    const fits = GenLoop.fits(gen, project);
    const auto = GEN_AT_LOOP[GenLoop.way({ ...gen, atLoop: 'auto' }, project)];
    if (this.whenChanged('live-loop', [fits, auto])) {
      controls.atLoop.replaceChildren(
        ...Object.entries(GEN_AT_LOOP).map(([value, label]) =>
          el(
            'option',
            { value, disabled: value === 'fit' && !fits },
            value === 'auto' ? `Auto (${auto})` : label
          )
        )
      );
      if (!controls.loopEffect.options.length) {
        const blends = Object.entries(BLEND_MODES).map(([value, [label]]) => [value, label, 'Blends']);
        const tv = Object.entries(TRANSITIONS).map(([value, [label, group]]) => [value, label, group]);
        controls.loopEffect.append(...this.grouped([...tv, ...blends]));
      }
    }
    const way = GenLoop.way(gen, project);
    controls.atLoop.value = gen.atLoop === 'fit' && !fits ? 'transition' : gen.atLoop;
    controls.loopEffect.value = gen.loopEffect;
    controls.loopEffectRow.hidden = way !== 'transition';
    controls.atLoopNote.textContent = GenLoop.says(gen, project);
  },

  /* follow another one; a movement that can't go where it goes becomes one that can */
  setLink(gen, id) {
    gen.link = id;
    if (id && gen.play === 'drift') this.setPlay(gen, 'survey');
  },

  /* a new one linked to this one, looking like it: a wireframe for a map, a map for a wireframe */
  addPartner() {
    const from = this.liveGen();
    if (!from) return;
    // (a changed copy that isn't sent yet stands for the one it is of)
    const id = typeof from.draft === 'string' ? from.draft : from.id;
    const wire = from.play !== 'city';
    const gen = { ...structuredClone(from), id: uid('g'), seed: newSeed(), link: id, sequence: 'off' };
    delete gen.draft;
    if (this.view === 'sources') gen.draft = true;
    if (wire) this.setStyle(gen, 'wire');
    else gen.play = 'survey';
    gen.name = this.liveName(`${from.name} ${wire ? 'wireframe' : 'map'}`.slice(0, 36));
    Project.data.generators.push(gen);
    this.liveId = gen.id;
    Schedule.mediaChanged();
    Project.changed('generators', { apart: true });
  },

  /* the maps' own controls: how it moves, the readouts (MAP_DEFAULTS says what each does) */
  mapControls(set) {
    const own = {};
    const choice = (key, options, number = false) =>
      (own[key] = this.select(options, (value) => set((gen) => (gen[key] = number ? Number(value) : value))));
    const paces = [
      ['0.5', 'Half as long'],
      ['1', 'Normal length'],
      ['2', 'Twice as long'],
    ];
    choice('shots', paces, true);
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
    // (a survey and a journey have a camera of their own: these are only for maps on the beat)
    const drift = (row) => {
      controls.driftRows.push(row);
      return row;
    };
    controls.driftRows = [];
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
      (controls.moveFold = fold(
        'map-movement',
        'How it moves',
        drift(
          this.row(
            'Moves',
            controls.on,
            this.info(
              'How often the map makes a move: a step, a turn, a jolt, a scan. With no sound and no BPM it glides on evenly instead: no jolts, no scan.'
            )
          )
        ),
        drift(slider('Step', 'step', 'How far the map travels with each move.')),
        drift(
          slider(
            'Snap',
            'snap',
            'How sudden a move is. 0: it takes until the next one, so the map keeps flowing.'
          )
        ),
        drift(slider('Jolt', 'jolt', 'Closer for a moment on each move.')),
        drift(slider('Turn', 'turn', 'How far stacked slices turn with each move.')),
        slider(
          'Bass lift',
          'lift',
          'Bass raises the land and thickens the lines (with only a BPM: each beat does; with no sound: nothing).'
        ),
        drift(
          slider(
            'Drift',
            'glide',
            'Slow movement that goes on between the beats. Speed sets its pace. At 0 only the beat moves the map.'
          )
        ),
        slider(
          'Terrain pulse',
          'landPulse',
          'Contour survey: every bass hit lights the land from the shore up to its summits and swells its lines. The map itself keeps its even pace.'
        ),
        slider('Scan', 'scan', 'The light that runs over the land after each move.'),
        (controls.scanRow = this.row('Scan goes', controls.scanBy)),
        (controls.pathRow = this.row(
          'Path',
          controls.aim,
          this.info('Summit to summit: each move goes to another summit. Fly-overs always go straight on.')
        ))
      )),
      (controls.readoutFold = fold(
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
      )),
    ];
  },

  addLive() {
    const gen = Generators.defaults();
    gen.name = this.liveName('Live source 1');
    if (this.view === 'sources') gen.draft = true;
    Project.data.generators.push(gen);
    this.liveId = gen.id;
    Schedule.mediaChanged(); // (cells playing the Library's Live sources folder play it too)
    Project.changed('generators', { apart: true });
  },

  /* the ticked words, as gen.callShow keeps them */
  callWords() {
    return Object.entries(this.liveUi.callShow)
      .filter(([, box]) => box.checked)
      .map(([word]) => word)
      .join('+');
  },

  /* the rows for the maps' movements */
  refreshMoves(gen, list) {
    const controls = this.liveUi;
    const { play } = gen;
    if (gen.style === 'maps' && play === 'city') controls.style.value = 'wire';
    for (const key of ['scroll', 'scrollSpeed', 'start', 'ground', 'traffic']) controls[key].show(gen[key]);
    controls.marks.show(gen.marks ? 'on' : 'off');
    const city = play === 'city';
    controls.scrollRows.hidden = play !== 'scroll';
    const seek = play === 'seek';
    controls.seekRows.hidden = !seek;
    controls.seekEvery.show(String(gen.pace));
    for (const key of ['closer', 'scout', 'rounds']) controls[key].show(gen[key]);
    if (seek) this.refreshLens(gen);
    controls.callSound.hidden = controls.strobeRow.hidden = seek; // (nothing on it flickers)
    controls.wireRows.hidden = !city && play !== 'journey';
    controls.startRow.hidden = !city;
    controls.marksRow.hidden = !['city', 'journey', 'scroll', 'seek'].includes(play);
    // (an endless scroll, a zoom-in map and a wireframe have callouts of their own)
    controls.callsRow.hidden = city || play === 'scroll' || seek;
    controls.callRows.hidden = city || (play === 'scroll' || seek ? !gen.marks : gen.calls === 'off');
    const others = list.filter((other) => GenLink.allowed(gen, other, Project.data));
    const same = [gen.id, ...others.flatMap(({ id, name }) => [id, name])];
    if (this.whenChanged('live-links', same)) {
      controls.link.textContent = '';
      controls.link.append(
        el('option', { value: '' }, 'Nothing'),
        ...others.map(({ id, name }) => el('option', { value: id }, name))
      );
    }
    controls.link.value = others.some(({ id }) => id === gen.link) ? gen.link : '';
    controls.land.disabled = !!controls.link.value; // (it has the other's)
    controls.partner.textContent = city ? 'Add a linked map' : 'Add a linked wireframe';
  },

  /* how the land being looked up is doing (Places tells when it's there) */
  refreshPlace() {
    const controls = this.liveUi;
    const gen = this.liveGen();
    if (!controls || !gen) return;
    const typed = gen.style === 'maps' && gen.land === 'anywhere';
    const city = gen.style === 'maps' && gen.land === 'city';
    controls.anywhereRows.hidden = !typed;
    controls.cityRows.hidden = !city;
    if (city) this.refreshCity(gen);
    const packed = PLACES[gen.land];
    controls.streetsRow.hidden = !packed && !city && !(gen.land in GEN_COUNTRIES) && !GenTour.is(gen.land);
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

  /* ── any city (citymap.js) ── */

  refreshCity(gen) {
    const controls = this.liveUi;
    const { spots } = gen;
    // (a list's maps are as wide as they need to be)
    controls.cityKmRow.hidden = !gen.city && !!PlaceLists.route(gen);
    if (document.activeElement !== controls.city) controls.city.value = gen.city;
    controls.cityKm.value = gen.km;
    this.refreshPlaceList(gen);
    const key = Places.key(gen);
    const land = key && Places.lands.get(key);
    const step = CityMap.progress.get(key);
    const said = this.citySays && this.citySays.id === gen.id ? this.citySays.text : '';
    const listed = spots.length && !said ? this.placesSay(gen) : '';
    controls.cityNote.textContent =
      said ||
      listed ||
      (!key
        ? 'Type the name of a place, or add a list.'
        : land
          ? `${gen.cityName || 'This place'}: kept in this browser, works offline.`
          : Places.failed.has(key)
            ? "The map couldn't be downloaded. Is there a connection?"
            : `Downloading ${gen.cityName || 'the map'}… ${step ? Math.round((step.done / step.all) * 100) : 0}%`);
  },

  /* Say something about it under the controls, until the next thing is typed */
  sayCity(gen, text) {
    this.citySays = text && { id: gen.id, text };
    this.refreshPlace();
  },

  async findCity(text) {
    const gen = this.liveEditable();
    if (!gen) return;
    const turn = (this.cityTurn = {});
    gen.city = text;
    if (!text) {
      gen.at = '';
      this.sayCity(gen, '');
      Project.changed('generators');
      return;
    }
    this.sayCity(gen, 'Looking it up…');
    let found = null;
    let trouble = '';
    try {
      found = await Cities.find(text);
      if (found && found.part) {
        const part = await CityMap.whereabouts(found.part, found);
        const { town, ...rest } = found;
        if (part) found = { ...rest, ...part, name: part.name, where: found.name, km: 8 };
        else trouble = `No such part of ${found.name}: this is all of it.`;
      }
    } catch (error) {
      trouble = `It couldn't be looked up: ${errorText(error)}`;
    }
    // (typed again, or another one opened, in the meantime)
    if (this.cityTurn !== turn || !Project.data.generators.includes(gen)) return;
    if (!found) {
      this.sayCity(gen, trouble || 'No such place in the list. Try the nearest town, or its coordinates.');
      return;
    }
    gen.at = `${found.lat.toFixed(4)}, ${found.lon.toFixed(4)}`;
    gen.km = found.km;
    gen.cityName = [found.name, found.where].filter(Boolean).join(', ');
    gen.town = found.town ? { lat: found.town.lat, lon: found.town.lon, code: found.code } : null;
    this.sayCity(gen, trouble);
    Project.changed('generators', { apart: true });
  },

  /* a ready-made look (GEN_LOOKS) for the one being edited */
  applyLiveLook(key) {
    const gen = this.liveEditable();
    if (!gen) return;
    const [label, settings] = GEN_LOOKS[key];
    const plainName = /^(Glitch|Live source)( \d+)?$/.test(gen.name);
    if (plainName || Object.values(GEN_LOOKS).some(([name]) => name === gen.name)) gen.name = label;
    Object.assign(gen, GEN_LOOK_BASE, settings);
    Project.changed('generators', { apart: true });
  },

  /* Cells that play it keep its name and draw black, like a clip that isn't loaded. */
  removeLive() {
    // (a changed copy goes with the one it's of)
    const ids = this.livePicked().map((gen) => (Generators.find(Project.data, gen.draft) || gen).id);
    if (!ids.length || (ids.length > 1 && !this.confirmLive(ids))) return;
    this.takeOutLive(ids);
    Project.changed('bins', { apart: true }); // (folders that held it play without it)
  },

  /* those recipes, their changed copies and their places in your folders, gone; the caller records the edit */
  takeOutLive(ids) {
    const gone = new Set(ids);
    const project = Project.data;
    project.generators = project.generators.filter((gen) => !gone.has(gen.id) && !gone.has(gen.draft));
    for (const bin of project.bins) bin.clipIds = bin.clipIds.filter((id) => !gone.has(id));
    if (gone.has(this.liveId)) this.liveId = null;
    ids.forEach((id) => LiveThumbs.forget(id));
  },

  /* ✕ in the Library: asks first when cells play them. → whether they went */
  deleteLive(ids) {
    if (!this.confirmLive(ids)) return false;
    this.takeOutLive(ids);
    Project.changed('bins', { apart: true });
    return true;
  },

  confirmLive(ids) {
    if (Exporter.running) return false;
    const { cells } = Library.usage((source) => source.kind === 'gen' && ids.includes(source.id));
    if (!cells) return true;
    const what = ids.length > 1 ? plural(ids.length, 'live source') : 'this live source';
    return window.confirm(
      `Delete ${what}?\n\n${plural(cells, 'cell')} would lose what they play. Ctrl+Z brings ${ids.length > 1 ? 'them' : 'it'} back.`
    );
  },

  /* change one in the Live view */
  openLive(id) {
    this.liveId = id;
    this.livePicks.only(id);
    this.setView('sources');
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
    const list = Generators.sent();
    const gen = this.liveGen();
    this.refreshLiveView(gen);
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
      'dots',
      'vector',
      'desk',
      'bio',
      'angel',
      'weave',
      'statue',
      'crucifix',
      'partA',
      'partB',
      'stone',
      'detail',
      'strike',
      'rest',
      'scope',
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
      'screen',
      'display',
      'focus',
      'strobe',
      'punch',
      'finish',
      'lettering',
      'mirror',
      'crt',
      'wordShare',
      'readout',
    ])
      controls[key].show(gen[key]);
    controls.lettersize.show(gen.zoom);
    controls.bioZoom.show(gen.zoom);
    controls.bioPunch.show(gen.punch);
    controls.angelZoom.show(gen.zoom);
    controls.angelPunch.show(gen.punch);
    controls.grain.show(gen.grain);
    controls.grainRow.hidden = gen.finish !== 'plain' || gen.ink === 'smooth';
    controls.stagger.show(gen.stagger / 0.3);
    controls.stagger.readout.textContent = String(Math.round(gen.stagger * 1000));
    controls.ink.show(gen.ink);
    controls.weaveRow.hidden = gen.angel !== 'iris';
    controls.statueZoom.show(Math.round(gen.zoom * 100));
    controls.statuePunch.show(gen.punch);
    controls.crucifixPunch.show(gen.punch);
    for (const [key, pick] of controls.crucifixSound) pick.value = gen[key];
    controls.wander.show(gen.wander);
    controls.floats.show(gen.floats);
    controls.spin.show(gen.spin);
    controls.worn.show(gen.worn ? 'on' : 'off');
    for (const [key, pick] of controls.statueSound) pick.value = gen[key];
    controls.strikeRow.hidden = controls.restRow.hidden = gen.angel !== 'throne';
    for (const [key, pick] of controls.angelSound) pick.value = gen[key];
    controls.bioPace.show(String(gen.pace));
    for (const [key, pick] of controls.bioSound) pick.value = gen[key];
    if (document.activeElement !== controls.heading) controls.heading.value = gen.title;
    if (document.activeElement !== controls.words) controls.words.value = gen.words;
    const typing = gen.style === 'screens' && ['code', 'auto'].includes(gen.desk);
    controls.scansRow.hidden = gen.desk !== 'desktop';
    controls.scans.show(gen.scans ? 'on' : 'off');
    controls.terrainRow.hidden = gen.desk !== 'field' && !(gen.desk === 'desktop' && gen.scans);
    controls.terrain.value = gen.terrain;
    controls.panesRow.hidden = ![...GEN_PANED, 'auto'].includes(gen.desk);
    controls.panes.value = gen.panes;
    controls.wordsRow.hidden = controls.wordShareRow.hidden = !typing;
    controls.wordShare.disabled = !gen.words;
    controls.pace.show(String(gen.pace));
    for (const key of ['shots', 'on', 'stops', 'aim', 'scanBy', 'pointer', ...Object.keys(MAP_PANELS)])
      controls[key].value = String(gen[key]);
    for (const key of ['layout', ...MAP_AMOUNTS]) controls[key].show(gen[key]);
    const shots = gen.sequence !== 'off';
    controls.shotsRow.hidden = !shots;
    // (a shot brings its own)
    for (const row of ['mapRow', 'scanRow', 'pointerRow']) controls[row].hidden = shots;
    controls.pathRow.hidden = shots || gen.play !== 'drift';
    for (const row of controls.driftRows) row.hidden = gen.play !== 'drift';
    // (an endless scroll and a zoom-in map go by evenly, whatever the beat)
    controls.moveFold.hidden = ['scroll', 'seek'].includes(gen.play);
    controls.readoutFold.hidden = gen.play !== 'drift';
    controls.placeRows.hidden = gen.layout !== 'panels';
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
    controls.play.value = shots ? `shots:${gen.sequence}` : gen.play;
    controls.change.value = gen.change;
    controls.radar.value = gen.radar;
    controls.callCount.value = gen.callCount;
    for (const [word, box] of Object.entries(controls.callShow))
      box.checked = gen.callShow.split('+').includes(word);
    this.refreshMoves(gen, list);
    this.refreshSceneChanges(gen);
    this.refreshAtLoop(gen);
    for (const [styles, node] of controls.styled) node.hidden = !styles.includes(gen.style);
    const picks =
      gen.style === 'maps' && shots ? [] : ascii ? [gen.pattern, gen.pattern2] : [GenShapes.picked(gen)];
    const parts = gen.style === 'statues' ? [gen.partA, gen.partB] : [];
    picks.push(...parts);
    const survey = gen.style === 'maps' && gen.play !== 'drift';
    controls.surveyRows.hidden = !survey;
    this.refreshField(gen); // (after refreshMoves: it hides some of those rows)
    const screens = gen.style === 'screens';
    const plain = !ascii && (screens || gen.finish === 'plain');
    controls.glowRow.hidden = ascii || gen.style === 'dots' || (gen.style === 'maps' && !survey);
    controls.scenesRows.hidden = gen.style === 'angels'; // (it has none)
    controls.changes.hidden = !screens && !picks.includes('auto');
    const lettered = parts.some((part) => part === 'chars' || part === 'auto');
    controls.charsRow.hidden = !lettered && (plain || (!ascii && gen.finish !== 'ascii'));
    controls.rowsRow.hidden = plain;
    controls.colourRow.hidden = !['one', 'two'].includes(gen.palette);
    controls.colour2.hidden = gen.palette !== 'two';
    controls.paletteRows.hidden = screens || gen.palette === 'one';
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
    this.refreshSlices(gen);
  },
});
