/* panels/generate.js: the Generate section (the Library view's right panel), home of the content makers. Test cards:
 * make a placeholder clip (a countdown leader, colour bars, a solid colour, TV snow, a text card, an alignment grid,
 * or border effects round the wall's shape) into the library's Generated folder.
 *
 * Adds to UI: refreshGenerate, buildGenerate, makeCard, putOnWall
 *
 * The cards are drawn and encoded by Generator (generate.js) and kept in this browser.
 */
'use strict';

UI.SECTION_INFO.generate =
  "Makers of new clips, right here in the app. Test cards: placeholder loops (a countdown, colour bars, snow, a text card…) that join the library's Generated folder.";

Object.assign(UI, {
  buildGenerate() {
    const controls = (this.generateUi = {
      kind: this.select(
        Object.entries(CARDS).map(([name, [label]]) => [name, label]),
        () => this.refreshGenerate()
      ),
      colour: el('input', { type: 'color', value: '#3dff74' }),
      text: el('input', { type: 'text', value: 'PLACEHOLDER', maxLength: 40, spellcheck: false }),
      style: this.select(
        Object.entries(OUTLINE_STYLES).map(([name, [label]]) => [name, label]),
        () => this.refreshGenerate()
      ),
      chasers: el('input', { type: 'number', min: 1, max: 24, step: 1, value: 2 }),
      stagger: el('input', { type: 'number', min: 0, max: 100, step: 5, value: 0 }),
      line: this.select(
        [
          ['shape', 'Round the shape'],
          ['each', 'Round each screen'],
        ],
        () => {}
      ),
      width: el('input', { type: 'number', min: 0.25, max: 8, step: 0.25, value: 1 }),
      scaleX: el('input', { type: 'number', min: 10, max: 300, step: 1, value: 100 }),
      scaleY: el('input', { type: 'number', min: 10, max: 300, step: 1, value: 100 }),
      copies: el('input', {
        type: 'number',
        min: 0,
        max: 50,
        step: 1,
        value: 0,
        oninput: () => this.refreshGenerate(),
      }),
      steps: this.toggles(
        [
          ['inset', 'Inset'],
          ['shrink', 'Shrink'],
        ],
        () => {}
      ),
      gap: el('input', { type: 'number', min: 1, max: 200, step: 1, value: 10 }),
      gapY: el('input', { type: 'number', min: 1, max: 200, step: 1, value: 10 }),
      offsetX: el('input', { type: 'number', min: -100, max: 100, step: 1, value: 0 }),
      offsetY: el('input', { type: 'number', min: -100, max: 100, step: 1, value: 0 }),
      fade: el('input', { type: 'number', min: 0, max: 100, step: 1, value: 30 }),
      flow: this.toggles(
        [
          ['still', 'Still'],
          ['flow', 'Flowing'],
        ],
        () => {}
      ),
      onWall: el('input', { type: 'checkbox', checked: true }),
      seconds: el('input', { type: 'number', min: 1, max: 60, step: 1, value: 4 }),
      make: this.button('Make', () => this.makeCard(), '.small'),
      status: el('span.unit'),
    });
    controls.colourRow = this.row('Colour', controls.colour);
    controls.textRow = this.row('Text', controls.text);
    controls.lineRow = this.row('Line', controls.line);
    controls.widthRow = this.row(
      'Width',
      controls.width,
      el('span.unit', {}, '×'),
      this.info(
        "How thick the line is: 1 is the usual (4.5% of a screen's height), 2 twice as thick, 0.5 half. The line stays just inside the glass at any width."
      )
    );
    controls.scaleRow = this.row(
      'Scale',
      controls.scaleX,
      el('span.unit', {}, '%'),
      el('span.times', {}, '/'),
      controls.scaleY,
      el('span.unit', {}, '%'),
      this.info(
        "Scale (across, then down): stretch or squash the outline from its centre (the centre screen of the cross; round each screen, that screen's middle). 100 / 100 is on the glass; 80 / 100 pulls the sides in, 100 / 120 pushes the top and bottom out past the screens."
      )
    );
    controls.copiesRow = this.row(
      'Infinity',
      controls.copies,
      this.info(
        "Infinity: more outlines behind the first, each one step further into the distance, like an infinity mirror. 0 is off.\n\nSteps: Inset sets each copy in from the one in front by the same distance all round, so the lines stay evenly spaced, like an outline drawn inside an outline; the copies stop where the shape runs out (an arm used up). Shrink makes each copy smaller towards the centre screen instead (round each screen, towards its middle), so the spacing is wider on long arms.\n\nGap (across, then down): with Inset, the distance between lines as a share of a screen's height, from the sides (x) and from the top and bottom (y): 10% / 10% is even all round. With Shrink, how much smaller each copy is: 15% / 15% makes each one 15% smaller both ways.\n\nOffset (across, then down): moves the copies as they go back, as a share of the card's width (x) and height (y): 20 / 0 drifts them right, 0 / -20 up (with Inset the furthest copy moves the whole way, the ones between part way; with Shrink it moves the point they close in on). The first outline stays on the glass.\n\nFade: how much dimmer each step is (30%: each copy 70% as bright as the one in front).\n\nStill: the copies stay put. Flowing: they stream away from the border over the loop, fading in from it and out at the back, and the effect runs on every copy."
      )
    );
    controls.depthRows = [
      this.toggleRow('Steps', controls.steps),
      this.row(
        'Gap',
        controls.gap,
        el('span.unit', {}, '%'),
        el('span.times', {}, '/'),
        controls.gapY,
        el('span.unit', {}, '%')
      ),
      this.row(
        'Offset',
        controls.offsetX,
        el('span.unit', {}, '%'),
        el('span.times', {}, '/'),
        controls.offsetY,
        el('span.unit', {}, '%')
      ),
      this.row('Fade', controls.fade, el('span.unit', {}, '%')),
      this.toggleRow('Depth', controls.flow),
    ];
    controls.flow.show('flow');
    controls.steps.show('inset');
    controls.onWallRow = this.check(
      controls.onWall,
      'Put it on the wall',
      "Once it's made, the card goes straight onto the wall: the cells feeding its screens (cells 1 to 7 for the cross) join one video matrix group (the one they're in, or A), and the group's first cell plays the card, tagged ▦ Wall. The matrix then cuts it up, each cell getting the piece behind its screen. Undo takes it back. Off: the card only joins the library."
    );
    controls.chaseRow = this.row(
      'Chasers',
      controls.chasers,
      el('span.times', {}, '/'),
      controls.stagger,
      el('span.unit', {}, '%'),
      this.info(
        "Chase: how many lights run round each line (each screen's, with Round each screen; each copy's, with Infinity), then the stagger.\n\nStagger: 0% spaces them evenly. Higher moves each light from its even place by up to that share of the space between them, at random, so no two lines (or copies) match: 100% scatters them freely. The draw is new each time you press Make."
      )
    );
    controls.styleRow = this.row(
      'Effect',
      controls.style,
      this.info(
        `Wall outline: a border effect round the shape of your wall's screens (set up in Scenes, under Wall: a photo, or Lay out a plan like the cross), drawn just inside the glass so it runs across the monitors and turns in the bezels.\n\n${Object.values(
          OUTLINE_STYLES
        )
          .map(([label, text]) => `${label}: ${text}.`)
          .join(
            '\n'
          )}\n\nLine: round the outline of the whole shape, or round each screen on its own.\n\nThe card is made in the shape of the screens of the first video matrix group on the wall (or of every screen fed by a cell), up to 1920 pixels a side. Put it in that group's first cell: the matrix cuts it up into the cells, each monitor showing its piece. Change the wall, make the card again. For 16:9→4:3 mode, lay the wall out with Monitors: 4:3 first (Wall view), so the card has the 4:3 screens' shape.`
      )
    );
    const box = el(
      'div',
      { id: 'generate-box' },
      el('h3.loop-head', {}, 'Test cards'),
      el(
        'div',
        {},
        this.row(
          'Card',
          controls.kind,
          this.info(
            "Placeholder clips made right here, for when the real footage isn't there yet: a film-leader countdown (4, 3, 2, 1 with the sweeping hand), colour bars with a moving line and a timecode, a solid colour, TV snow, a text card, or an alignment grid with a dot going round.\n\nEach is a short loop (1280 × 720, 30 fps) that plays seamlessly, added to the Generated folder of the library. Use it like any clip: in cells, scenes and random takeovers. They are kept in this browser, so they come back next time; ✕ forgets one."
          )
        ),
        controls.colourRow,
        controls.textRow,
        controls.styleRow,
        controls.chaseRow,
        controls.lineRow,
        controls.widthRow,
        controls.scaleRow,
        controls.copiesRow,
        controls.depthRows,
        controls.onWallRow,
        this.row('Length', controls.seconds, el('span.unit', {}, 's'), controls.make),
        el('div.note', {}, controls.status)
      )
    );
    $('#generate').append(box);
    this.refreshGenerate();
  },

  refreshGenerate() {
    const controls = this.generateUi;
    const kind = controls.kind.value;
    controls.colourRow.hidden = kind !== 'colour' && kind !== 'text' && kind !== 'outline';
    for (const row of [
      controls.styleRow,
      controls.lineRow,
      controls.widthRow,
      controls.scaleRow,
      controls.copiesRow,
      controls.onWallRow,
    ])
      row.hidden = kind !== 'outline';
    controls.chaseRow.hidden = kind !== 'outline' || controls.style.value !== 'chase';
    for (const row of controls.depthRows)
      row.hidden = kind !== 'outline' || !(Number(controls.copies.value) > 0);
    controls.textRow.hidden = kind !== 'text';
  },

  /* A Wall outline card onto the wall: the cells feeding `screens` join one matrix group (the first one any of
     them is in, or A), its first cell plays the clip, and the clip is tagged a wall clip. One undo step. → the
     lead cell's index */
  putOnWall(clipId, screens) {
    const cells = Project.data.cells;
    const indices = screens.map((s) => s.cell).sort((a, b) => a - b);
    const group = indices.map((i) => cells[i].matrix).find(Boolean) || MATRIX_GROUPS[0];
    for (const i of indices) cells[i].matrix = group;
    cells[indices[0]].source = { kind: 'clip', id: clipId };
    cells[indices[0]].fit = 'stretch'; // (made in the screens' shape: all of it, 4:3 mode or not)
    Project.data.wallClips[clipId] = true; // a wall clip, so the group is one picture while it plays
    Project.changed('bins', { apart: true }); // (bins: the wall clips change too)
    return indices[0];
  },

  async makeCard() {
    const controls = this.generateUi;
    const recipe = {
      kind: controls.kind.value,
      seconds: clamp(Math.round(Number(controls.seconds.value) || 4), 1, 60),
      colour: controls.colour.value,
      text: controls.text.value.trim() || 'PLACEHOLDER',
    };
    let screens = [];
    if (recipe.kind === 'outline') {
      const project = Project.data;
      recipe.style = controls.style.value;
      if (recipe.style === 'chase') {
        recipe.chasers = clamp(Math.round(Number(controls.chasers.value) || 2), 1, 24);
        recipe.stagger = clamp(Number(controls.stagger.value) || 0, 0, 100);
        recipe.seed = newSeed();
      }
      recipe.line = controls.line.value;
      recipe.width = clamp(Number(controls.width.value) || 1, 0.25, 8);
      recipe.scaleX = clamp(Number(controls.scaleX.value) || 100, 10, 300);
      recipe.scaleY = clamp(Number(controls.scaleY.value) || 100, 10, 300);
      recipe.copies = clamp(Math.round(Number(controls.copies.value) || 0), 0, 50);
      recipe.steps = controls.steps.value === 'shrink' ? 'shrink' : 'inset';
      recipe.gap = clamp(Number(controls.gap.value) || 10, 1, 200);
      recipe.gapY = clamp(Number(controls.gapY.value) || 10, 1, 200);
      recipe.offsetX = clamp(Number(controls.offsetX.value) || 0, -100, 100);
      recipe.offsetY = clamp(Number(controls.offsetY.value) || 0, -100, 100);
      recipe.fade = clamp(Number(controls.fade.value) || 0, 0, 100);
      recipe.flow = controls.flow.value === 'flow';
      screens = Wall.outlineScreens(project.wall, project.cells);
      recipe.outline = Wall.outline(project.wall, screens, recipe.line === 'each');
      if (!recipe.outline) {
        controls.status.textContent = 'Set up the wall first, in Scenes, under Wall (a photo, or Lay out)';
        return;
      }
    }
    controls.make.disabled = true;
    try {
      const path = await Generator.add(
        recipe,
        (done) => (controls.status.textContent = `${Math.round(done * 100)}%`)
      );
      controls.status.textContent = `made ${path.split('/').pop()}`;
      if (recipe.kind === 'outline' && controls.onWall.checked) {
        const lead = this.putOnWall(path, screens);
        controls.status.textContent += `, playing on the wall from cell ${lead + 1}`;
      }
    } catch (error) {
      controls.status.textContent = errorText(error);
    } finally {
      controls.make.disabled = false;
    }
  },
});
