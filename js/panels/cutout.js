/* panels/cutout.js: Black background, in the Generate section (the Library view's right panel): pick or drop GIFs
 * (or pictures, videos) with a plain background, see one frame cleared, and make 16:9 clips on black of them.
 *
 * Adds to UI: buildCutout, pickCutout, refreshCutout, previewCutout, makeCutout
 *
 * The clearing, reading and encoding are Cutout's (cutout.js). The preview shows the first file picked.
 */
'use strict';

Object.assign(UI, {
  buildCutout() {
    const again = () => this.previewCutout();
    const controls = (this.cutoutUi = {
      files: [],
      open: null, // the first file, open for the preview
      input: el('input', {
        type: 'file',
        hidden: true,
        multiple: true,
        accept: [...Object.keys(Cutout.PICTURES), ...VIDEO_EXTENSIONS].map((name) => '.' + name).join(','),
        onchange: (event) => {
          this.pickCutout([...event.target.files]);
          event.target.value = '';
        },
      }),
      name: el('div.note'),
      canvas: el('canvas', { width: 480, height: 270 }),
      frame: this.range(0, 100, 1, again, (value) => `${value}%`),
      tolerance: this.range(1, 40, 1, again, (value) => `${value}%`),
      holes: el('input', { type: 'checkbox', onchange: again }),
      height: this.select(
        [
          ['0', 'Same as the file'],
          ['720', '1280 × 720'],
          ['1080', '1920 × 1080'],
        ],
        () => {}
      ),
      make: this.button('Make', () => this.makeCutout()),
      status: el('div.note'),
    });
    controls.frame.show(0);
    controls.tolerance.show(4);
    controls.settings = el(
      'div',
      { hidden: true },
      controls.canvas,
      this.row('Frame', controls.frame, controls.frame.readout),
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
      this.row('Size', controls.height),
      el('div.buttons', {}, controls.make)
    );
    $('#generate').append(
      el(
        'div',
        { id: 'cutout-box' },
        el('h3.loop-head', {}, 'Black background'),
        controls.input,
        el(
          'div.row',
          {},
          el('span.row-label', {}, 'File'),
          el(
            'span.row-controls',
            {},
            this.button('Choose GIFs…', () => controls.input.click()),
            this.info(
              "Turns a GIF with a plain background into a 16:9 clip on black: the background is cleared, the picture keeps its height and black is added at the sides. Choose files, or drop them on this box.\n\nIt works for GIFs, WebP, PNG and JPEG (a single picture makes a 4 s clip) and videos (without their sound). The background has to be one even colour, any colour, or already transparent; it can't cut someone out of a real scene.\n\nThe clip joins the library's Generated folder and is kept in this browser."
            )
          )
        ),
        controls.name,
        controls.settings,
        controls.status
      )
    );
  },

  /* Files picked or dropped on the box: the first one is previewed, Make does them all. */
  async pickCutout(picked) {
    const controls = this.cutoutUi;
    if (controls.making) return;
    const files = picked.filter((file) => Cutout.accepts(file.name));
    this.cutoutStatus(files.length ? '' : 'Not a GIF, picture or video', !files.length);
    if (!files.length) return;
    controls.files = files;
    if (controls.open) controls.open.close();
    controls.open = controls.painting = null;
    controls.frame.show(0);
    this.refreshCutout();
    try {
      const open = await Cutout.open(files[0]);
      if (controls.files !== files) return open.close(); // others were picked meanwhile
      controls.open = open;
      await this.previewCutout();
    } catch (error) {
      if (controls.files === files) this.cutoutStatus(errorText(error), true);
    }
  },

  refreshCutout() {
    const controls = this.cutoutUi;
    const { files } = controls;
    controls.settings.hidden = !files.length;
    controls.name.textContent =
      files.length > 1 ? `${files[0].name} and ${files.length - 1} more` : files.length ? files[0].name : '';
    controls.make.textContent = files.length > 1 ? `Make ${files.length} clips` : 'Make clip';
  },

  cutoutStatus(text, error = false) {
    const { status } = this.cutoutUi;
    status.textContent = text;
    status.classList.toggle('error', error);
  },

  cutoutSettings() {
    const controls = this.cutoutUi;
    return {
      tolerance: Number(controls.tolerance.value),
      holes: controls.holes.checked,
      height: Number(controls.height.value),
    };
  },

  /* Draw the chosen frame, cleared. One at a time: a slider moved meanwhile draws once more at the end. */
  async previewCutout() {
    const controls = this.cutoutUi;
    const { open, canvas } = controls;
    if (!open) return;
    controls.stale = true;
    if (controls.painting === open) return;
    controls.painting = open;
    try {
      while (controls.stale && controls.open === open) {
        controls.stale = false;
        const painter = await Cutout.painter(open, this.cutoutSettings());
        const frame = await open.at((open.duration * Number(controls.frame.value)) / 100);
        if (controls.open === open) {
          const place = Cutout.place(open.width, open.height, canvas.height);
          place.w = canvas.width;
          painter.paint(frame, canvas.getContext('2d'), place);
          this.cutoutStatus(
            painter.share < 0.5 ? "The background isn't one even colour, so this may not clear well" : '',
            painter.share < 0.5
          );
        }
        frame.close();
      }
    } catch (error) {
      if (controls.open === open) this.cutoutStatus(errorText(error), true);
    } finally {
      if (controls.painting === open) controls.painting = null;
    }
  },

  async makeCutout() {
    const controls = this.cutoutUi;
    const settings = this.cutoutSettings();
    const { files } = controls;
    const made = [];
    const failed = [];
    controls.making = true;
    controls.make.disabled = true;
    for (const [i, file] of files.entries()) {
      const nth = files.length > 1 ? `${i + 1}/${files.length} ` : '';
      try {
        const id = await Cutout.add(file, settings, (done) =>
          this.cutoutStatus(`${nth}${Math.round(done * 100)}%`)
        );
        made.push(id.split('/').pop());
      } catch (error) {
        failed.push(`${file.name}: ${errorText(error)}`);
      }
    }
    controls.making = false;
    controls.make.disabled = false;
    const done =
      made.length === 1 ? `made ${made[0]}` : made.length ? `made ${plural(made.length, 'clip')}` : '';
    this.cutoutStatus([done, ...failed].filter(Boolean).join(' · '), failed.length > 0);
  },
});
