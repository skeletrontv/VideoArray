/* panels/cameras.js: the Cameras section (the Cameras view, with the Cell settings beside it): the camera inputs, the
 * device each one is, splitting one into four, and the cameras cells can show.
 *
 * Adds to UI: buildCameras, refreshCameras, cameraInput, cameraPicked, pickCamera, useCamera, dealCameras,
 *             cameraToBin, refreshCameraPicture, refreshTracking, cameraTilesShown, drawCameraTiles
 *
 * The project keeps the inputs and cameras (cameras.js); the browser, which device each input is. UI.inputId and
 * UI.cameraId are the ones being edited (the interface's, not the project's). The tiles show the input's cameras
 * live, TILE_RATE times a second while they're in view.
 */
'use strict';

UI.SECTION_INFO.cameras =
  "Live cameras: webcams and capture cards. Add an input with +, pick its device and switch it on. Then select cells and press Use in selected cells, drag a camera's picture onto a cell, or pick it as a cell's source. Cameras work like clips there: across spans and matrix groups, in 4:3 mode, with filters and transitions, on the wall.\n\nOne capture card with four cameras in a 2×2 grid: set Carries to 2×2 grid, and each quarter becomes a camera of its own.\n\nEach device is opened once, however many cells show it, and rests while none does. Cameras stay live while the app is paused. Renders and stills show them black.\n\nThe project keeps the inputs, names and trims. Which device an input is belongs to this browser: on another computer you pick it again.";

Object.assign(UI, {
  TILE_RATE: 10,

  /* the input being edited, or null */
  cameraInput() {
    const list = Project.data.inputs;
    return list.find((input) => input.id === this.inputId) || list[0] || null;
  },
  /* and its camera being edited */
  cameraPicked() {
    const input = this.cameraInput();
    const list = input ? Cameras.of(input) : [];
    return list.find((camera) => camera.id === this.cameraId) || list[0] || null;
  },

  buildCameras() {
    const setInput = (change, options) => {
      const input = this.cameraInput();
      if (!input) return;
      change(input);
      Project.changed('cameras', options);
    };
    const set = (change, options) => {
      const camera = this.cameraPicked();
      if (!camera) return;
      change(camera);
      Project.changed('cameras', options);
    };
    const text = (onChange) =>
      el('input', {
        type: 'text',
        maxLength: 40,
        spellcheck: false,
        onchange: (event) => onChange(event.target.value.trim()),
      });
    const [least, most] = Cameras.TRIM.map((share) => share * 100);
    const trim = (side) => {
      const field = this.number({ min: least, max: most, step: 0.5 }, (value) =>
        set((camera) => (camera.trim[side] = clamp(value || 0, least, most) / 100))
      );
      field.title = side[0].toUpperCase() + side.slice(1);
      return field;
    };
    const percent = () => el('span.unit', {}, '%');
    const controls = (this.camerasUi = {
      pick: this.select([], (id) => {
        this.inputId = id;
        this.refreshCameras();
        Cameras.tend();
      }),
      add: this.button('+', () => this.addCameraInput(), '.icon'),
      remove: this.takeOutButton('Delete this input and its cameras', () => {
        const input = this.cameraInput();
        if (input) Cameras.removeInput(input);
      }),
      empty: el('p.hint', {}, 'No cameras yet: + adds one.'),
      name: text((value) => setInput((input) => (input.name = value || 'Input'))),
      device: this.select([], (deviceId) => {
        if (deviceId) Cameras.use(this.cameraInput().id, deviceId);
      }),
      on: this.toggles(
        [
          ['off', 'Off'],
          ['on', 'On'],
        ],
        (value) => {
          const { id } = this.cameraInput();
          if (value === 'on') Cameras.start(id);
          else Cameras.stop(id);
        }
      ),
      size: this.select(
        Object.entries(CAMERA_SIZES).map(([lines, [w, h]]) => [lines, `${w} × ${h}`]),
        (value) => {
          setInput((input) => (input.size = Number(value)));
          const { id } = this.cameraInput();
          if (Cameras.isOn(id)) Cameras.start(id); // opened again at that size
        }
      ),
      split: this.toggles(
        [
          ['whole', 'One cam'],
          ['2x2', '2×2 grid'],
        ],
        (value) => Cameras.split(this.cameraInput(), value)
      ),
      status: el('div.note.camera-status'),
      tiles: el('div.camera-tiles'),
      camera: text((value) => set((camera) => (camera.name = value || 'CAM'))),
      mirror: el('input', {
        type: 'checkbox',
        onchange: (event) => set((camera) => (camera.mirror = event.target.checked), { apart: true }),
      }),
      track: this.toggles(
        [
          ['off', 'Off'],
          ['on', 'On'],
        ],
        (value) => set((camera) => (camera.track = value === 'on'), { apart: true })
      ),
      trackOn: this.select(
        [
          ['cpu', 'Processor'],
          ['gpu', 'Graphics card'],
        ],
        (value) => Tracking.setOn(value)
      ),
      tracking: el('div.note.camera-status'),
      trim: { left: trim('left'), right: trim('right'), top: trim('top'), bottom: trim('bottom') },
      bin: this.select([], (id) => this.cameraToBin(id)),
      use: this.button('Use in selected cells', () => this.useCamera(), '.small'),
      deal: this.button('Fill the grid', () => this.dealCameras(), '.small'),
      picture: el('div.fold-body'),
    });
    controls.deal.title = 'Every cell gets a camera, in turn (all inputs)';
    controls.settings = el(
      'div',
      {},
      this.row('Name', controls.name),
      this.row(
        'Device',
        controls.device,
        this.info(
          'The webcam or capture card. Chrome asks once whether this page may use your cameras. An input finds its device again by itself, also after unplugging; with two of the same name, pick which is which.'
        )
      ),
      this.toggleRow('Feed', controls.on),
      this.row(
        'Size',
        controls.size,
        this.info(
          'What the device is asked for; it gives the nearest it has. Smaller is lighter on slow computers. A 2×2 input wants 1920 × 1080: each camera gets a quarter of it.'
        )
      ),
      this.toggleRow('Carries', controls.split),
      controls.status,
      controls.tiles,
      this.row('Camera', controls.camera),
      this.check(controls.mirror, 'Mirror'),
      this.row(
        'Left, right',
        controls.trim.left,
        percent(),
        controls.trim.right,
        percent(),
        this.info(
          "Trims the camera's edges, as a share of its width or height: to lose the lines between the four pictures, or black borders. Below 0 moves an edge out, for a grid that isn't split exactly in the middle."
        )
      ),
      this.row('Top, bottom', controls.trim.top, percent(), controls.trim.bottom, percent()),
      this.toggleRow(
        'Tracking',
        controls.track,
        "Finds faces, hands and bodies in this camera's picture: a box round each face, and the name of a hand sign (peace, thumbs up, heart…) at the hand. Each picture of a 2×2 input is looked at on its own.\n\nThe first time it downloads what it needs (27 MB) and keeps it in this browser; after that it works offline. Pictures never leave this computer.\n\nCameras take turns, hands and bodies are looked for less often than faces, and it eases off when the preview falls behind. Nothing runs while it's off or the camera isn't on screen."
      ),
      (controls.trackFold = el(
        'div',
        {},
        controls.tracking,
        this.row(
          'Runs on',
          controls.trackOn,
          this.info(
            'For all cameras, on this computer. Processor leaves the graphics card to the picture. If the processor is the busy one, try Graphics card.'
          )
        )
      )),
      this.row('Folder', controls.bin),
      el('div.buttons', {}, controls.use, controls.deal),
      (controls.fold = el(
        'div.fold',
        { dataset: { key: 'camera-picture' } },
        el('div.fold-head', {}, el('span', {}, 'Exposure, focus')),
        controls.picture
      ))
    );
    $('#cameras').append(
      this.row('Input', controls.pick, controls.add, controls.remove),
      controls.empty,
      controls.settings
    );
  },

  addCameraInput() {
    const input = Cameras.addInput();
    this.inputId = input.id;
    this.refreshCameras();
    Cameras.start(input.id); // (with several devices it asks which)
  },

  pickCamera(id) {
    this.cameraId = id;
    this.refreshCameras();
  },

  useCamera() {
    const camera = this.cameraPicked();
    if (!camera || !Preview.selected.size) return;
    for (const index of Preview.selected)
      Project.data.cells[index].source = { kind: 'camera', id: camera.id };
    Project.changed('cells', { apart: true });
  },

  /* every cell in view gets a camera, in turn */
  dealCameras() {
    const { cameras, cells } = Project.data;
    if (!cameras.length) return;
    let n = 0;
    Preview.layout.rects.forEach((rect, index) => {
      if (rect) cells[index].source = { kind: 'camera', id: cameras[n++ % cameras.length].id };
    });
    Project.changed('cells', { apart: true });
  },

  /* put it in one of your folders, after its files (it then plays like a clip there) */
  cameraToBin(binId) {
    const camera = this.cameraPicked();
    const bin = Media.bin(binId);
    if (camera && bin && !bin.clipIds.includes(camera.id)) {
      bin.clipIds.push(camera.id);
      Project.changed('bins', { apart: true });
    }
    this.refreshCameras();
  },

  refreshCameras() {
    const ui = this.camerasUi;
    if (!ui) return;
    const input = this.cameraInput();
    const camera = this.cameraPicked();
    ui.pick.textContent = '';
    ui.pick.append(...Project.data.inputs.map((one) => el('option', { value: one.id }, one.name)));
    ui.pick.disabled = ui.remove.disabled = !input;
    ui.empty.hidden = !!input;
    ui.settings.hidden = !input;
    if (!input) return;
    ui.pick.value = input.id;
    if (document.activeElement !== ui.name) ui.name.value = input.name;
    ui.size.value = String(input.size);
    ui.split.show(input.split);
    const on = Cameras.isOn(input.id);
    ui.on.show(on ? 'on' : 'off');
    const feed = Cameras.feeds.get(input.id);
    ui.status.textContent = Cameras.status(input.id);
    ui.status.classList.toggle('warn', !!feed && ['choose', 'lost', 'error'].includes(feed.state));

    const kept = Cameras.kept[input.id] || {};
    const device = (feed && feed.deviceId && { deviceId: feed.deviceId }) || Cameras.match(input.id);
    const listed = Cameras.devices.filter((one) => one.deviceId);
    ui.device.textContent = '';
    if (!device)
      ui.device.append(el('option', { value: '' }, kept.label ? `${kept.label}?` : 'Pick a device'));
    ui.device.append(
      ...listed.map((one, i) => el('option', { value: one.deviceId }, one.label || `Camera ${i + 1}`))
    );
    ui.device.value = device ? device.deviceId : '';

    // the tiles stay while the cameras are the same (their canvases keep the last picture)
    const cameras = Cameras.of(input);
    const key = cameras.map((one) => one.id).join();
    if (ui.tiles.dataset.key !== key) {
      ui.tiles.dataset.key = key;
      ui.tiles.replaceChildren(
        ...cameras.map(({ id }) =>
          el(
            'div.camera-tile', // (not a button: those are all --control tall)
            {
              role: 'button',
              draggable: true,
              title: 'Click to edit it, drag it onto a cell',
              dataset: { camera: id },
              onclick: () => this.pickCamera(id),
              ondragstart: this.dragSource({ kind: 'camera', id }),
            },
            el('canvas', { width: 256, height: 144 }),
            el('span')
          )
        )
      );
      ui.tiles.classList.toggle('four', cameras.length > 1);
    }
    [...ui.tiles.children].forEach((tile, i) => {
      tile.lastChild.textContent = cameras[i].name;
      tile.classList.toggle('on', cameras[i] === camera);
    });
    this.drawCameraTiles(true);

    if (document.activeElement !== ui.camera) ui.camera.value = camera.name;
    ui.mirror.checked = camera.mirror;
    ui.track.show(camera.track ? 'on' : 'off');
    ui.trackFold.hidden = !camera.track;
    ui.trackOn.value = Tracking.on;
    this.refreshTracking(camera);
    for (const [side, field] of Object.entries(ui.trim))
      if (document.activeElement !== field) field.value = Math.round(camera.trim[side] * 1000) / 10;
    ui.use.disabled = !Preview.selected.size;
    const bins = Project.data.bins;
    const inBins = bins.filter((bin) => bin.clipIds.includes(camera.id)).map((bin) => bin.name);
    ui.bin.replaceChildren(
      el(
        'option',
        { value: '' },
        inBins.length ? `In ${inBins.join(', ')}` : bins.length ? 'Put in folder…' : 'No folders yet'
      ),
      ...bins
        .filter((bin) => !bin.clipIds.includes(camera.id))
        .map((bin) => el('option', { value: bin.id }, `+ ${bin.name}`))
    );
    ui.bin.disabled = !bins.length;
    this.refreshCameraPicture(input);
  },

  /* the sliders for what the running camera lets Chrome change */
  refreshCameraPicture(input) {
    const ui = this.camerasUi;
    const list = Cameras.pictureControls(input.id);
    const key = [input.id, ...list.map(({ name }) => name)].join();
    if (ui.picture.dataset.key !== key) {
      ui.picture.dataset.key = key;
      ui.pictureControls = list.map(({ name, modes, min, max, step }) => {
        const change = (value) => Cameras.setPicture(input.id, name, value);
        if (!modes) return this.range(min, max, step, change, (value) => String(Math.round(value * 10) / 10));
        const words = { continuous: 'Auto', manual: 'Manual' };
        return this.toggles(
          modes.map((mode) => [mode, words[mode]]),
          change
        );
      });
      const rows = list.map(({ label, modes }, i) => {
        const control = ui.pictureControls[i];
        return modes ? this.toggleRow(label, control) : this.row(label, control, control.readout);
      });
      const none = "Switched on, a camera's own settings show here, if it has any Chrome can change.";
      ui.picture.replaceChildren(...(rows.length ? rows : [el('p.hint', {}, none)]));
    }
    list.forEach(({ value }, i) => {
      const control = ui.pictureControls[i];
      if (document.activeElement !== control) control.show(value);
    });
  },

  /* the line under Tracking (kept up with the tiles) */
  refreshTracking(camera = this.cameraPicked()) {
    const { tracking } = this.camerasUi;
    if (!camera || !camera.track) return;
    const text = Tracking.status(camera);
    if (tracking.textContent !== text) tracking.textContent = text;
    tracking.classList.toggle('warn', Tracking.state === 'error');
  },

  /* the tiles are on screen (so their input has to play: Cameras.tend) */
  cameraTilesShown() {
    return this.view === 'cameras' && !!this.camerasUi && this.camerasUi.tiles.offsetParent !== null;
  },

  /* the input's cameras as they are now, onto their tiles */
  drawCameraTiles(now = false) {
    if (this.view !== 'cameras') return;
    const at = performance.now();
    if (!now && at - (this.tilesDrawn || 0) < 1000 / this.TILE_RATE - 5) return;
    if (!this.cameraTilesShown()) return;
    this.tilesDrawn = at;
    this.refreshTracking();
    for (const tile of this.camerasUi.tiles.children) {
      const camera = Cameras.find(Project.data, tile.dataset.camera);
      const feed = Cameras.feedOf(camera);
      const ctx = tile.firstChild.getContext('2d', { alpha: false });
      const { width, height } = tile.firstChild;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, width, height);
      if (!feed) continue;
      const { width: w, height: h, draw } = Cameras.view(camera, feed.video);
      const fit = Math.min(width / w, height / h);
      draw(ctx, 0, 0, w, h, (width - w * fit) / 2, (height - h * fit) / 2, w * fit, h * fit);
    }
  },
});
