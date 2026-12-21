/* panels/formatting.js: the Formatting section (the Library view's right panel): new clips of the files picked in
 * All files, with a black background, made 16:9, or both.
 *
 * Adds to UI: buildFormatting, formatSettings, refreshFormatting, openFormatting, previewFormatting,
 *             formatStatus, makeFormatted
 *
 * The work is Formatter's (formatting.js). The preview shows a frame of the first file picked; Make does them all.
 */
'use strict';

UI.SECTION_INFO.formatting =
  "Makes new clips of any files you pick: clips, pictures, GIFs. Import them (Add files, or drop them on the page), click one in All files (Shift or Ctrl + click for several), tick what you want and press Make.\n\nThe new clips go into the library's Formatted folder and are kept in this browser; your files stay as they are. A picture makes a 4 s clip. Clips are made without sound (the app never plays a clip's own).";

Object.assign(UI, {
  buildFormatting() {
    const changed = () => {
      this.refreshFormatting();
      this.previewFormatting();
    };
    const again = () => this.previewFormatting();
    const controls = (this.formatUi = {
      items: [], //    the picked files that can be formatted
      item: null, //   the first of them, the one previewed
      open: null, //   … opened (Formatter.open)
      painting: null, // the open file being drawn
      run: null, //    the making under way: { cancel }
      picked: el('div.note'),
      canvas: el('canvas', { width: 480, height: 270 }),
      frame: this.range(0, 100, 1, again, (value) => `${value}%`),
      black: el('input', { type: 'checkbox', checked: true, onchange: changed }),
      tolerance: this.range(1, 40, 1, again, (value) => `${value}%`),
      holes: el('input', { type: 'checkbox', onchange: again }),
      wide: el('input', { type: 'checkbox', checked: true, onchange: changed }),
      height: this.select(
        [
          ['0', 'Same as the file'],
          ['720', '720 tall'],
          ['1080', '1080 tall'],
        ],
        () => {}
      ),
      make: this.button('Make', () => this.makeFormatted(), '.primary'),
      cancel: this.button('Cancel', () => controls.run && (controls.run.cancel = true)),
      status: el('div.note'),
    });
    controls.frame.show(0);
    controls.tolerance.show(4);
    controls.frameRow = this.row('Frame', controls.frame, controls.frame.readout);
    controls.blackRows = [
      this.row(
        'Tolerance',
        controls.tolerance,
        controls.tolerance.readout,
        this.info(
          "How far from the background's colour still counts as background. Raise it if bits of the background are left (noise, compression, a soft shadow); lower it if it eats into the subject."
        )
      ),
      this.check(
        controls.holes,
        'Clear holes too',
        "Also clears patches of the background seen through the subject (between an arm and a body). Off: only what's joined to the edge of the picture goes. Bright spots in the subject that match the background exactly can go black too, so check a few frames."
      ),
    ];
    $('#formatting').append(
      controls.picked,
      controls.canvas,
      controls.frameRow,
      this.check(
        controls.black,
        'Black background',
        "Clears the background to black. It has to be one even colour (any colour) or transparent: it can't cut a subject out of a real scene."
      ),
      ...controls.blackRows,
      this.check(
        controls.wide,
        'Make 16:9',
        'The picture keeps its height and black is added at the sides (above and below, if it is wider than 16:9). Nothing is cropped or stretched.'
      ),
      this.row('Size', controls.height),
      el('div.buttons', {}, controls.make, controls.cancel),
      controls.status
    );
    Bus.on('images', () => this.nextFrame('formatting', () => this.refreshFormatting()));
    this.refreshFormatting();
  },

  formatSettings() {
    const controls = this.formatUi;
    return {
      black: controls.black.checked,
      tolerance: Number(controls.tolerance.value),
      holes: controls.holes.checked,
      wide: controls.wide.checked,
      height: Number(controls.height.value),
    };
  },

  /* Follow what's picked in All files (called from refreshBrowser). */
  refreshFormatting() {
    const controls = this.formatUi;
    if (!controls) return;
    const items = (controls.items = this.browser.sel.map((id) => Formatter.item(id)).filter(Boolean));
    const making = !!controls.run;
    const { black, wide } = this.formatSettings();
    controls.picked.textContent = !items.length
      ? 'Click a clip or an image in All files'
      : items.length > 1
        ? `${plural(items.length, 'file')} picked, showing ${Media.label(items[0])}`
        : Media.label(items[0]);
    controls.canvas.hidden = controls.frameRow.hidden = !items.length;
    for (const row of controls.blackRows) row.hidden = !black;
    controls.make.textContent = items.length > 1 ? `Make ${items.length} clips` : 'Make clip';
    controls.make.disabled = making || !items.length || !(black || wide);
    controls.cancel.hidden = !making;
    if (this.view === 'library' && controls.item !== (items[0] || null))
      this.openFormatting(items[0] || null);
  },

  /* Open the file to preview, in place of the one before. */
  async openFormatting(item) {
    const controls = this.formatUi;
    controls.item = item;
    if (controls.open) controls.open.close();
    controls.open = null;
    controls.frame.show(0);
    if (!controls.run) this.formatStatus('');
    controls.canvas.getContext('2d').clearRect(0, 0, controls.canvas.width, controls.canvas.height);
    if (!item) return;
    try {
      const open = await Formatter.open(item);
      if (controls.item !== item) return open.close(); // another was picked meanwhile
      controls.open = open;
      await this.previewFormatting();
    } catch (error) {
      if (controls.item === item && !controls.run) this.formatStatus(errorText(error), true);
    }
  },

  /* Draw the chosen frame as it will be. One at a time: a slider moved meanwhile draws once more at the end. */
  async previewFormatting() {
    const controls = this.formatUi;
    const { open, canvas } = controls;
    if (!open) return;
    controls.stale = true;
    if (controls.painting === open) return;
    controls.painting = open;
    try {
      while (controls.stale && controls.open === open) {
        controls.stale = false;
        const settings = this.formatSettings();
        const painter = await Formatter.painter(open, settings);
        const frame = await open.at((open.duration * 0.999 * Number(controls.frame.value)) / 100);
        if (controls.open === open) {
          // the canvas in the new clip's shape, about as big as it shows
          const { w, h } = Formatter.place(open.width, open.height, { ...settings, height: 0 });
          const size = Math.min(1, 480 / w, 360 / h);
          [canvas.width, canvas.height] = [Math.round(w * size), Math.round(h * size)];
          const place = Formatter.place(open.width, open.height, { ...settings, height: canvas.height });
          painter.paint(frame, canvas.getContext('2d'), place);
          const uneven = painter.share < 0.5;
          if (!controls.run)
            this.formatStatus(
              uneven ? "The background isn't one even colour, so this may not clear well" : '',
              uneven
            );
        }
        frame.close();
      }
    } catch (error) {
      if (controls.open === open && !controls.run) this.formatStatus(errorText(error), true);
    } finally {
      if (controls.painting === open) controls.painting = null;
    }
  },

  formatStatus(text, error = false) {
    const { status } = this.formatUi;
    status.textContent = text;
    status.classList.toggle('error', error);
  },

  async makeFormatted() {
    const controls = this.formatUi;
    if (controls.run) return;
    const settings = this.formatSettings();
    const items = [...controls.items];
    const run = (controls.run = { cancel: false });
    const made = [];
    const failed = [];
    this.refreshFormatting();
    for (const [i, item] of items.entries()) {
      if (run.cancel) break;
      const nth = items.length > 1 ? `${i + 1}/${items.length} ` : '';
      try {
        const id = await Formatter.add(
          item,
          settings,
          (done) => this.formatStatus(`${nth}${Math.round(done * 100)}%`),
          run
        );
        if (id) made.push(id.split('/').pop());
      } catch (error) {
        failed.push(`${item.name}: ${errorText(error)}`);
      }
    }
    controls.run = null;
    this.refreshFormatting();
    const done =
      made.length === 1
        ? `made ${made[0]}, in ${Formatter.FOLDER}`
        : made.length
          ? `made ${plural(made.length, 'clip')}, in ${Formatter.FOLDER}`
          : '';
    this.formatStatus(
      [run.cancel ? 'cancelled' : '', done, ...failed].filter(Boolean).join(' · '),
      failed.length > 0
    );
  },
});
