/* panels/generate.js: "Test cards" in the Library section: make a placeholder clip (a countdown leader, colour
 * bars, a solid colour, TV snow, a text card or an alignment grid) into the library's Generated folder.
 *
 * Adds to UI: buildGenerate, makeCard
 *
 * The cards are drawn and encoded by Generator (generate.js) and kept in this browser. Folded under "Test cards"
 * until opened (like the proxy settings).
 */
'use strict';

Object.assign(UI, {
  buildGenerate() {
    const controls = (this.generateUi = {
      kind: this.select(
        Object.entries(CARDS).map(([name, [label]]) => [name, label]),
        () => this.refreshGenerate()
      ),
      colour: el('input', { type: 'color', value: '#3dff74' }),
      text: el('input', { type: 'text', value: 'PLACEHOLDER', maxLength: 40, spellcheck: false }),
      seconds: el('input', { type: 'number', min: 1, max: 60, step: 1, value: 4 }),
      make: this.button('Make', () => this.makeCard(), '.small'),
      status: el('span.unit'),
    });
    controls.colourRow = this.row('Colour', controls.colour);
    controls.textRow = this.row('Text', controls.text);
    const box = el(
      'div.fold',
      { id: 'generate-box', dataset: { key: 'generate' } },
      el('div.fold-head', {}, el('span', {}, 'Test cards'), el('span.fold-meta', {}, 'make')),
      el(
        'div.fold-body',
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
        this.row('Length', controls.seconds, el('span.unit', {}, 's'), controls.make, controls.status)
      )
    );
    ($('#proxy-box') || $('#library-status')).after(box);
    this.refreshGenerate();
  },

  refreshGenerate() {
    const controls = this.generateUi;
    const kind = controls.kind.value;
    controls.colourRow.hidden = kind !== 'colour' && kind !== 'text';
    controls.textRow.hidden = kind !== 'text';
  },

  async makeCard() {
    const controls = this.generateUi;
    const recipe = {
      kind: controls.kind.value,
      seconds: clamp(Math.round(Number(controls.seconds.value) || 4), 1, 60),
      colour: controls.colour.value,
      text: controls.text.value.trim() || 'PLACEHOLDER',
    };
    controls.make.disabled = true;
    try {
      const path = await Generator.add(
        recipe,
        (done) => (controls.status.textContent = `${Math.round(done * 100)}%`)
      );
      controls.status.textContent = `made ${path.split('/').pop()}`;
    } catch (error) {
      controls.status.textContent = errorText(error);
    } finally {
      controls.make.disabled = false;
    }
  },
});
