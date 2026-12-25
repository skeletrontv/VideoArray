/* panels/cameratricks.js: two groups in the Cameras section, for the camera being edited: Filter and effect (with what the
 * sound does to them), and Faces and hands (zooming in, a face on each screen, glasses, hand signs).
 *
 * Adds to UI: buildCameraLook, buildCameraFaces, refreshCameraTricks, dealFaces, drawCameraFaces
 *
 * What they set is the camera's (Cameras.LOOKS). The row of faces is what tracking sees now: which of them are left out,
 * and which is in which cell, is FaceFocus's, not the project's.
 */
'use strict';

Object.assign(UI, {
  FACE_TILE: 56, // px of a face's picture (drawn twice as big)

  buildCameraLook(set) {
    const pick = (key, list) =>
      this.select(
        Object.entries(list).map(([value, name]) => [value, Array.isArray(name) ? name[0] : name]),
        (value) => set((camera) => (camera[key] = value), { apart: true })
      );
    const ui = (this.cameraLookUi = {
      filter: pick('filter', CAMERA_FILTERS),
      effect: pick('effect', CAMERA_EFFECTS),
      effectSize: this.range(
        0.4,
        3,
        0.1,
        (value) => set((camera) => (camera.effectSize = value)),
        (value) => `${Math.round(value * 100)}%`
      ),
      onPulse: pick('onPulse', CAMERA_SOUNDS),
      onGlitch: pick('onGlitch', CAMERA_SOUNDS),
      onPixels: pick('onPixels', CAMERA_SOUNDS),
    });
    ui.sizeRow = this.row('Size', ui.effectSize, ui.effectSize.readout);
    ui.fold = this.fold(
      'camera-look',
      'Filter and effect',
      [],
      this.row(
        'Filter',
        ui.filter,
        this.info(
          "What the camera's colours become. It works together with an effect: Topo with Heat draws contour lines in heat colours.\n\nIt's this camera's own, in every cell that shows it. The cell's and the Look's colour filters go on top."
        )
      ),
      this.row(
        'Effect',
        ui.effect,
        this.info(
          "What the picture is drawn with.\n\nTopo, Depth map, Ridges and Sway in depth use a depth map that's made up from the light in the picture: bright and near are the same to it. With Tracking on, faces and shoulders stand out from the rest, which makes it far more convincing."
        )
      ),
      ui.sizeRow,
      this.row(
        'Pulse on',
        ui.onPulse,
        this.info(
          'The effect swells with each hit: bigger dots and blocks, higher ridges, contour lines that jump.\n\nThe sound is what the show listens to: a track or a BPM while it plays, or a device. With nothing to hear, nothing happens.'
        )
      ),
      this.row(
        'Glitch on',
        ui.onGlitch,
        this.info('Each hit tears the picture into strips and pulls its colours apart.')
      ),
      this.row(
        'Pixelate on',
        ui.onPixels,
        this.info('Each hit turns the picture into big blocks for a moment.')
      )
    );
    return ui.fold;
  },

  buildCameraFaces(set) {
    /* what needs tracking switches it on, without its marks: they'd be in the way */
    const change = (values) =>
      set(
        (camera) => {
          const { focus = 'off', wear = 'none', signs = false } = values;
          if (!camera.track && (focus !== 'off' || wear !== 'none' || signs))
            Object.assign(camera, { track: true, marks: false });
          Object.assign(camera, values);
        },
        { apart: true }
      );
    const pick = (key, list) => this.select(Object.entries(list), (value) => change({ [key]: value }));
    const ui = (this.cameraFacesUi = {
      focus: pick('focus', CAMERA_FOCUS),
      faceSize: this.range(
        0.2,
        0.9,
        0.05,
        (value) => set((camera) => (camera.faceSize = value)),
        (value) => `${Math.round(value * 100)}%`
      ),
      faceEvery: this.number({ min: 1, max: 60, step: 0.5 }, (value) =>
        set((camera) => (camera.faceEvery = clamp(value || 4, 1, 60)))
      ),
      onFace: pick('onFace', CAMERA_SOUNDS),
      wear: pick('wear', CAMERA_WEAR),
      signs: this.toggles(
        [
          ['off', 'Off'],
          ['on', 'On'],
        ],
        (value) => change({ signs: value === 'on' })
      ),
      faces: el('div.camera-faces'),
      none: el('p.hint'),
      deal: this.button('One face per screen', () => this.dealFaces(), '.small'),
    });
    ui.deal.title = 'The selected cells, or all of them, each show another face of this camera';
    ui.fold = this.fold(
      'camera-faces',
      'Faces and hands',
      [],
      this.row(
        'Zoom in on',
        ui.focus,
        this.info(
          'All faces: as close as keeps everyone in the picture.\n\nOne by one: from one face to the next.\n\nOne per screen: each cell playing this camera shows a face of its own; with more cells than faces they come round again.\n\nWith nobody there it goes back out to the whole picture. A wide shot of a room at 1920 × 1080 gives sharper faces than 1280 × 720 (Size, above). It switches Tracking on.'
        )
      ),
      (ui.sizeRow = this.row('Face size', ui.faceSize, ui.faceSize.readout)),
      (ui.everyRow = this.row('Next after', ui.faceEvery, el('span.unit', {}, 's'))),
      (ui.nextRow = this.row(
        'Next on',
        ui.onFace,
        this.info(
          'Each hit goes on to the next face; One per screen, the faces move up a screen. While there is something to hear, this goes instead of the seconds.'
        )
      )),
      ui.faces,
      ui.none,
      el('div.buttons', {}, ui.deal),
      this.row(
        'Glasses',
        ui.wear,
        this.info(
          'Puts 2027 glasses on every face. They follow the head as it moves and tilts. It switches Tracking on.\n\nThey run a moment behind quick moves; a slower computer shows more of that.'
        )
      ),
      this.toggleRow(
        'Hand signs',
        ui.signs,
        'Hand signs set something off in the picture. It switches Tracking on.\n\n• Heart (two hands), I love you: hearts rise from the hand\n• Thumbs up: confetti\n• Praying hands: a halo\n• Peace: gold 2027 glasses, for 20 seconds\n• Devil horns: glitch\n• Fist: the camera pushes in\n• Middle finger: pixelated\n\nHold a sign for half a second. Hands are looked for two or three times a second.'
      )
    );
    return ui.fold;
  },

  /* the selected cells (none: every one in view) show this camera, a face each */
  dealFaces() {
    const camera = this.cameraPicked();
    if (!camera) return;
    const { cells } = Project.data;
    const all = Preview.layout.rects.flatMap((rect, index) => (rect ? [index] : []));
    for (const index of Preview.selected.size ? Preview.selected : all) {
      cells[index].source = { kind: 'camera', id: camera.id };
      FaceFocus.pins.delete(index);
    }
    if (!camera.track) Object.assign(camera, { track: true, marks: false });
    camera.focus = 'each';
    Schedule.mediaChanged();
    Project.changed('cameras', { apart: true });
  },

  refreshCameraTricks(camera) {
    const looks = this.cameraLookUi;
    const faces = this.cameraFacesUi;
    for (const key of ['filter', 'effect', 'onPulse', 'onGlitch', 'onPixels']) looks[key].value = camera[key];
    looks.effectSize.show(camera.effectSize);
    looks.sizeRow.hidden = camera.effect === 'none';
    for (const key of ['focus', 'onFace', 'wear']) faces[key].value = camera[key];
    faces.signs.show(camera.signs ? 'on' : 'off');
    faces.faceSize.show(camera.faceSize);
    if (document.activeElement !== faces.faceEvery) faces.faceEvery.value = camera.faceEvery;
    faces.sizeRow.hidden = camera.focus === 'off';
    faces.everyRow.hidden = camera.focus !== 'turns';
    faces.nextRow.hidden = !['turns', 'each'].includes(camera.focus);
    const changed = (keys) => keys.filter((key) => camera[key] !== Cameras.LOOKS[key]).length;
    looks.fold.count(changed(['filter', 'effect', 'effectSize', 'onPulse', 'onGlitch', 'onPixels']));
    faces.fold.count(changed(['focus', 'faceSize', 'faceEvery', 'onFace', 'wear', 'signs']));
    this.drawCameraFaces();
  },

  /* The faces the camera sees now, as little pictures: a click leaves one out (or takes it in again), and one can be
     dragged onto a cell. Kept up with the tiles. */
  drawCameraFaces() {
    const ui = this.cameraFacesUi;
    const camera = this.cameraPicked();
    if (!camera) return;
    const feed = Cameras.feedOf(camera);
    const source = camera.track && feed ? Cameras.source(camera, feed) : null;
    const seen = source && Tracking.now(camera, source.at);
    const faces = seen ? seen.faces : [];
    const { out } = FaceFocus.of(camera.id);
    ui.none.textContent = !camera.track
      ? 'The faces the camera sees show here once Tracking is on.'
      : faces.length
        ? 'Click a face to leave it out, or drag it onto a cell.'
        : 'No faces in view.';
    const key = `${camera.id} ${faces.map(({ id }) => id).join()}`;
    if (ui.faces.dataset.key !== key) {
      ui.faces.dataset.key = key;
      ui.faces.replaceChildren(
        ...faces.map(({ id }) =>
          el(
            'div.camera-face',
            {
              role: 'button',
              draggable: true,
              dataset: { face: id },
              onclick: () => {
                FaceFocus.toggle(camera, id);
                this.drawCameraFaces();
              },
              ondragstart: this.dragSource({ kind: 'camera', id: camera.id, face: id }),
            },
            el('canvas', { width: this.FACE_TILE * 2, height: this.FACE_TILE * 2 })
          )
        )
      );
    }
    if (!faces.length) return;
    const { width, height, draw } = Cameras.view({ ...camera, effect: 'none', marks: false }, source);
    faces.forEach(({ id, drawn }, i) => {
      const tile = ui.faces.children[i];
      const left = out.has(id);
      tile.classList.toggle('out', left);
      tile.title = left
        ? 'Left out: click to show this face again'
        : 'Click to leave it out, drag it onto a cell';
      const ctx = tile.firstChild.getContext('2d', { alpha: false });
      const side = Math.min(drawn.h * height * 1.5, height);
      const x = (camera.mirror ? 1 - drawn.x - drawn.w / 2 : drawn.x + drawn.w / 2) * width;
      const y = (drawn.y + drawn.h / 2) * height;
      const { width: w, height: h } = ctx.canvas;
      const from = [clamp(x - side / 2, 0, width - side), clamp(y - side / 2, 0, height - side)];
      draw(ctx, ...from, side, side, 0, 0, w, h);
    });
  },
});
