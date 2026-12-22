/* panels/live.js: the Live sources section (Global group, in the Scenes and Overlays views). A live source is a
 * generator: a recipe of glitch patterns drawn as ASCII characters, played by any cell as its source and
 * reacting to the track. This section makes, names and tunes them; the cell's source picker plays them.
 *
 * Adds to UI: buildLive, refreshLive, liveGen, addLive, removeLive, useLive, liveToBin
 *
 * The recipes are Project.data.generators (normalised by Generators.normalise); Generators (generators.js)
 * draws them. UI.liveId is the one being edited (the interface's, not the project's).
 */
'use strict';

UI.SECTION_INFO.live =
  "Live sources: glitch patterns drawn as ASCII characters, made fresh every frame instead of played from a file. Pick one as a cell's source (Live sources in the picker), or select cells and press Use in selected cells.\n\nCells: how cells playing the same one differ. Same: all alike. Offset: each cell at its own moment, with its own hits, its auto changes on different beats. Own: each also picks its own patterns and noise.\n\nPut in folder adds it to one of your folders (or drag it there in the Library view), next to clips: swaps and playlists then pick it like a clip, so a folder can mix clips and live sources.\n\nThey react to the track: patterns pulse and tear on the beats, hits flash moments of high contrast, and highlights (the only bright parts) appear in small patches just after a beat. With no track or BPM they follow a steady 120 BPM.\n\nEverything comes from the recipe, the time and the sound, so the render matches the preview.";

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
    controls.settings = el(
      'div',
      {},
      this.row('Name', controls.name),
      el('div.buttons', {}, controls.use, controls.reroll),
      this.toggleRow('Cells', controls.vary),
      this.row('Folder', controls.bin),
      this.row('Pattern', controls.pattern),
      this.row(
        'Layer B',
        controls.pattern2,
        this.info('A second pattern mixed in by the blend: Auto picks one with each change.')
      ),
      this.row('Blend', controls.blend),
      this.row('B amount', controls.mix, controls.mix.readout),
      this.row('Auto change', controls.every),
      this.row('Amount', controls.amount, controls.amount.readout),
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
      ),
      this.row('Characters', controls.chars),
      this.row('Colour', controls.colour),
      this.row('Rows', controls.rows, this.info('Characters down a cell: more rows, finer characters.'))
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
    for (const key of ['pattern', 'pattern2', 'blend', 'hits', 'highlights', 'chars'])
      controls[key].value = gen[key];
    for (const key of ['mix', 'amount', 'glitch', 'patches', 'base', 'solid', 'speed'])
      controls[key].show(gen[key]);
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
