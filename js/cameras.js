/* cameras.js: live camera feeds (webcams, capture cards) as something cells play.
 *
 * Defines: CAMERA_SIZES, Cameras
 *
 * An input (project.inputs: { id, name, size, split }) is one device. Its cameras (project.cameras: { id, name,
 * input, part, mirror, trim, track, marks, delay, keep }) are what cells show: the whole picture, or, for a capture
 * card carrying four cameras in a 2×2 grid, a quarter each. A cell plays one as a source { kind: 'camera', id }; the
 * schedule gets a stand-in clip for it (clipFor: `live` like a live source's, and `camera`), so cameras work
 * wherever clips do: spans, matrix groups, your folders, swaps and transitions, 4:3, filters, the wall.
 *
 * Each device is opened once, into one <video>, however many cells and cameras use it; each cell draws its part
 * straight from that video (picture). Which device an input is belongs to this browser, not the project (`kept`:
 * localStorage): matched by the browser's id for it, else by its name, since Chrome can change the ids.
 *
 * Opened from a folder (file://), Chrome never lists the cameras, not even once one is allowed: it gives one entry
 * without id or name (`hidden`), and asks again for each getUserMedia. The question has its own list to pick from, and
 * the camera it opens does tell its id and name, which work from then on: so there `devices` is those met before.
 *
 * An input that nothing on screen shows keeps its device open but pauses its video (tend), so its frames cost next
 * to nothing and it's back at once. Feeds are live only: outside the preview's own drawing (`live`, set by
 * Preview.draw) a camera draws black, so renders and stills show black there.
 *
 * With `track` on, faces and hand signs are marked on the camera's picture (tracking.js);
 * with a `delay` it is shown that many seconds late, and with `keep` clips of faces are saved (cameradelay.js,
 * faceclips.js). Several cameras can show the same part of an input: one live and one late, say (copy).
 */
'use strict';

const CAMERA_SIZES = { 360: [640, 360], 720: [1280, 720], 1080: [1920, 1080] };

const Cameras = {
  KEY: 'videoarray.cameras', // localStorage: { input id: { deviceId, label, on, picture: { setting: value } } }
  kept: {},
  devices: [], //  the video inputs Chrome lists: { deviceId, label } (while `hidden`: the ones met before)
  hidden: false, // Chrome keeps its list to itself
  feeds: new Map(), // input id → { video, stream, track, deviceId, state, problem, frame, playing, asked }
  clips: new Map(), // camera id → its stand-in clip (kept, so caches keyed by the object hold)
  live: false,
  LEAD: 2.5, // seconds before a camera comes in that its video starts playing
  TRIM: [-0.2, 0.45], // how far an edge can be moved out or in, as a share of the camera's part

  /* ── the project's side ── */

  newId(kind) {
    return `${kind}-${newSeed().toString(36)}`;
  },

  normalise(project) {
    const list = (value) =>
      (Array.isArray(value) ? value : []).filter((one) => one && typeof one.id === 'string');
    const name = (value, fallback) => String(value || fallback).slice(0, 40);
    project.inputs = list(project.inputs).map((input, i) => ({
      id: input.id,
      name: name(input.name, `Input ${i + 1}`),
      size: CAMERA_SIZES[input.size] ? Number(input.size) : 720,
      split: input.split === '2x2' ? '2x2' : 'whole',
    }));
    const inputs = new Set(project.inputs.map((input) => input.id));
    project.cameras = list(project.cameras)
      .filter((camera) => inputs.has(camera.input))
      .map((camera, i) => ({
        id: camera.id,
        name: name(camera.name, `CAM ${i + 1}`),
        input: camera.input,
        part: [0, 1, 2, 3].includes(camera.part) ? camera.part : 'whole', // quarters: ↖ ↗ ↙ ↘
        mirror: !!camera.mirror,
        track: !!camera.track,
        marks: camera.marks !== false, // tracking's marks are shown
        delay: clamp(Number(camera.delay) || 0, 0, CameraMemory.MOST),
        keep: !!camera.keep,
        // each edge moved in (or out, below 0), as a share of the part's width or height
        trim: Object.fromEntries(
          ['left', 'right', 'top', 'bottom'].map((side) => [
            side,
            clamp(Number(camera.trim && camera.trim[side]) || 0, ...this.TRIM),
          ])
        ),
      }));
  },

  find(project, id) {
    return (project.cameras || []).find((camera) => camera.id === id) || null;
  },
  input(id, project = Project.data) {
    return project.inputs.find((input) => input.id === id) || null;
  },
  of(input, project = Project.data) {
    return project.cameras.filter((camera) => camera.input === input.id);
  },

  /* a new camera of `input`, numbered after the ones there are */
  make(input, part) {
    const taken = new Set(Project.data.cameras.map((camera) => camera.name));
    let n = 1;
    while (taken.has(`CAM ${n}`)) n++;
    const trim = { left: 0, right: 0, top: 0, bottom: 0 };
    const camera = { id: this.newId('camera'), name: `CAM ${n}`, input: input.id, part };
    Object.assign(camera, { mirror: false, track: false, marks: true, delay: 0, keep: false, trim });
    Project.data.cameras.push(camera);
    return camera;
  },

  addInput() {
    const project = Project.data;
    const input = {
      id: this.newId('input'),
      name: `Input ${project.inputs.length + 1}`,
      size: 720,
      split: 'whole',
    };
    project.inputs.push(input);
    this.make(input, 'whole');
    this.edited();
    return input;
  },

  /* another camera of the same picture, with settings of its own from then on → it */
  copy(camera) {
    const { cameras } = Project.data;
    const made = this.make(this.input(camera.input), camera.part);
    Object.assign(made, structuredClone({ ...camera, id: made.id, name: made.name }));
    cameras.splice(cameras.indexOf(camera) + 1, 0, cameras.pop()); // (make put it last)
    this.edited();
    return made;
  },
  /* is there another camera of the same part? (then this one can go) */
  copied(camera) {
    return Project.data.cameras.some(
      (other) => other !== camera && other.input === camera.input && other.part === camera.part
    );
  },

  /* Cells that played its cameras keep the name and show black, like a clip that isn't loaded. */
  removeInput(input) {
    const project = Project.data;
    const gone = new Set(this.of(input).map((camera) => camera.id));
    project.inputs = project.inputs.filter((other) => other !== input);
    this.forget(gone);
    this.stop(input.id);
  },

  /* One input as four cameras (a 2×2 grid) or one again: the first (and its copies) keep their cells and settings. */
  split(input, split) {
    if (input.split === split) return;
    const cameras = this.of(input);
    input.split = split;
    const [from, to] = split === '2x2' ? ['whole', 0] : [0, 'whole'];
    for (const camera of cameras) if (camera.part === from) camera.part = to;
    if (split === '2x2') {
      for (const part of [0, 1, 2, 3])
        if (!cameras.some((camera) => camera.part === part)) this.make(input, part);
      if (input.size < 1080) {
        input.size = 1080; // a quarter of 720p is only 360 lines
        this.resize(input.id);
      }
      this.edited();
    } else this.forget(new Set(cameras.filter(({ part }) => part !== 'whole').map(({ id }) => id)));
  },

  forget(ids) {
    const project = Project.data;
    project.cameras = project.cameras.filter((camera) => !ids.has(camera.id));
    for (const bin of project.bins) bin.clipIds = bin.clipIds.filter((id) => !ids.has(id));
    this.edited();
  },

  /* the cameras there are have changed: playlists are worked out again */
  edited() {
    Schedule.mediaChanged();
    Project.changed('cameras', { apart: true });
  },

  /* the stand-in clip for camera `id` (null if the project has none) */
  clipFor(project, id) {
    const camera = this.find(project, id);
    if (!camera) return null;
    let clip = this.clips.get(id);
    if (!clip) {
      const duration = Generators.LENGTH;
      clip = { id, live: id, camera: true, status: 'ready', duration, width: 1920, height: 1080 };
      clip.folderId = 'Cameras';
      this.clips.set(id, clip);
    }
    clip.name = `◉ ${camera.name}`;
    return clip;
  },

  allClips(project = Project.data) {
    return project.cameras.map((camera) => this.clipFor(project, camera.id));
  },

  /* ── drawing ── */

  /* the camera's part of its input's picture, as shares of it: { x, y, w, h } */
  box({ part, trim }) {
    const size = part === 'whole' ? 1 : 0.5;
    const left = part === 1 || part === 3 ? 0.5 : 0;
    const top = part === 2 || part === 3 ? 0.5 : 0;
    const x = clamp(left + trim.left * size, 0, 1);
    const y = clamp(top + trim.top * size, 0, 1);
    return {
      x,
      y,
      w: Math.max(0.01, clamp(left + (1 - trim.right) * size, 0, 1) - x),
      h: Math.max(0.01, clamp(top + (1 - trim.bottom) * size, 0, 1) - y),
    };
  },

  /* the feed of a camera, if it has a picture to show */
  feedOf(camera) {
    const feed = camera && this.feeds.get(camera.input);
    return feed && feed.state === 'live' && feed.video.readyState >= 2 && feed.video.videoWidth ? feed : null;
  },

  /* names the very frame a camera shows now (see CellPlayer.pictures) */
  shows(id) {
    const camera = this.find(Project.data, id);
    const feed = this.feedOf(camera);
    if (!feed) return `${id}:off`;
    const source = this.source(camera, feed);
    return source && source.at ? `${id}:late:${source.at}` : `${id}:${feed.asked}:${feed.frame}`;
  },

  /* The picture a camera takes its part of → { image, width, height, area: what of the input it is, at }: the
     video, or what it was `delay` seconds ago (null while there's nothing yet). */
  source(camera, feed) {
    const late = camera.delay > 0 ? CameraMemory.source(camera) : undefined;
    if (late !== undefined) return late;
    const { video } = feed;
    const area = { x: 0, y: 0, w: 1, h: 1 };
    return { image: video, width: video.videoWidth, height: video.videoHeight, area };
  },

  /* a layer showing a camera → a picture for Compositor.cells: its part of the video, or black without a feed */
  picture(layer, project) {
    const camera = this.find(project, layer.clip.live);
    const feed = this.live ? this.feedOf(camera) : null;
    const source = feed && this.source(camera, feed);
    const { width, height, draw } = source ? this.view(camera, source) : { width: 1920, height: 1080 };
    const black = (ctx, sx, sy, sw, sh, dx, dy, dw, dh) => {
      ctx.fillStyle = '#000';
      ctx.fillRect(dx, dy, dw, dh);
    };
    return {
      width,
      height,
      paint: draw || black,
      alpha: layer.alpha,
      blend: layer.blend,
      overlay: layer.overlay,
      id: layer.key,
      wall: !!layer.wall,
      transition: !!layer.transition,
    };
  },

  /* a camera's part of a source (above) as a picture of its own, with what tracking marks on it
     → { width, height, draw(ctx, source rect, destination rect) } */
  view(camera, { image, width: across, height: down, area, at }) {
    const box = this.box(camera);
    const left = ((box.x - area.x) / area.w) * across;
    const top = ((box.y - area.y) / area.h) * down;
    const width = (box.w / area.w) * across;
    const height = (box.h / area.h) * down;
    const picture = (ctx, sx, sy, sw, sh, dx, dy, dw, dh) => {
      if (!camera.mirror) {
        ctx.drawImage(image, left + sx, top + sy, sw, sh, dx, dy, dw, dh);
        return;
      }
      ctx.save();
      ctx.translate(2 * dx + dw, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(image, left + width - sx - sw, top + sy, sw, sh, dx, dy, dw, dh);
      ctx.restore();
    };
    const draw = (ctx, ...rects) => {
      picture(ctx, ...rects);
      Tracking.paint(ctx, camera, { width, height, at }, ...rects);
    };
    return { width, height, draw };
  },

  /* ── the devices ── */

  init() {
    this.kept = Saved.read(this.KEY, {});
    Bus.on('project', (what) => {
      for (const id of [...this.feeds.keys()]) if (!this.input(id)) this.close(id); // removed, or another project
      if (what === 'all') this.startKept(false);
    });
    document.addEventListener('visibilitychange', () => this.tend());
    if (navigator.mediaDevices)
      navigator.mediaDevices.addEventListener('devicechange', async () => {
        await this.list();
        this.startKept(true); // one that was unplugged is back
      });
    this.startKept(false);
  },

  keep(id, values) {
    this.kept[id] = { ...this.kept[id], ...values };
    Saved.write(this.KEY, this.kept);
  },

  isOn(id) {
    return !!(this.kept[id] && this.kept[id].on);
  },

  /* start the inputs that were on; `again`: also those that couldn't start, or stopped */
  startKept(again) {
    for (const { id } of Project.data.inputs) {
      const feed = this.feeds.get(id);
      if (this.isOn(id) && (!feed || (again && !['live', 'starting'].includes(feed.state)))) this.start(id);
    }
  },

  /* read the list of devices */
  async list() {
    const media = navigator.mediaDevices;
    if (!media) return [];
    const found = (await media.enumerateDevices()).filter((device) => device.kind === 'videoinput');
    this.hidden = found.length > 0 && found.every((device) => !device.deviceId);
    const met = Object.values(this.kept).filter((one) => one.deviceId);
    this.devices = this.hidden
      ? [...new Map(met.map(({ deviceId, label }) => [deviceId, { deviceId, label }])).values()]
      : found.map(({ deviceId, label }) => ({ deviceId, label }));
    Bus.emit('cameras');
    return this.devices;
  },

  /* what a device is asked for */
  wanted(input) {
    const [width, height] = CAMERA_SIZES[input.size];
    return { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 30 } };
  },

  /* open device `deviceId`; without one, whichever Chrome gives, or lets the user pick → its stream */
  open(input, deviceId) {
    const video = this.wanted(input);
    if (deviceId) video.deviceId = { exact: deviceId };
    return navigator.mediaDevices.getUserMedia({ audio: false, video });
  },

  /* The device input `id` is, among those listed: the same id, else the only one of its name that no other input
     has. null: it has to be picked. */
  match(id) {
    const { deviceId, label } = this.kept[id] || {};
    const same = this.devices.find((device) => device.deviceId && device.deviceId === deviceId);
    if (same) return same;
    const taken = new Set([...this.feeds].map(([other, feed]) => (other === id ? '' : feed.deviceId)));
    const named = this.devices.filter(
      (device) => label && device.label === label && !taken.has(device.deviceId)
    );
    return named.length === 1 ? named[0] : null;
  },

  /* input `id` is this device from now on: start it */
  use(id, deviceId) {
    const device = this.devices.find((one) => one.deviceId === deviceId);
    if (!device) return;
    this.keep(id, { deviceId, label: device.label, picture: {} });
    return this.start(id);
  },

  /* pick input `id`'s device in Chrome's own question (while its list is hidden) */
  ask(id) {
    this.keep(id, { deviceId: '', label: '', picture: {} });
    return this.start(id);
  },

  /* input `id` has another size: opened again, but not where Chrome would ask again */
  async resize(id) {
    const input = this.input(id);
    const feed = this.feeds.get(id);
    if (!input || !this.isOn(id)) return;
    if (!this.hidden || !feed || feed.state !== 'live') return this.start(id);
    try {
      await feed.track.applyConstraints(this.wanted(input));
      if (this.feeds.get(id) !== feed) return;
      CameraMemory.drop(id); // (it was recording the old size)
      await this.applyPicture(id, feed);
      Bus.emit('cameras');
    } catch {
      if (this.feeds.get(id) === feed) return this.start(id);
    }
  },

  async start(id) {
    const input = this.input(id);
    if (!input) return;
    this.close(id);
    const feed = { state: 'starting', problem: '', frame: 0, asked: newSeed(), deviceId: '', playing: false };
    this.feeds.set(id, feed);
    this.keep(id, { on: true });
    Bus.emit('cameras');
    const stale = () => this.feeds.get(id) !== feed; // stopped, or started again, meanwhile
    let stream = null;
    const letGo = () => {
      if (stream) for (const track of stream.getTracks()) track.stop();
      stream = null;
    };
    try {
      if (!navigator.mediaDevices) throw new Error('This browser gives no access to cameras.');
      await this.list();
      if (stale()) return;
      if (this.hidden) {
        // opening one is what makes Chrome ask; most pages get the list after that, one opened from a folder doesn't
        stream = await this.open(input, (this.kept[id] || {}).deviceId);
        await this.list();
        if (stale()) return letGo();
      }
      if (!this.hidden) {
        let device = this.match(id);
        // a new input on a computer with one camera: that's the one
        if (!device && !(this.kept[id] && this.kept[id].label) && this.devices.length === 1)
          [device] = this.devices;
        if (!device) {
          letGo();
          const { label } = this.kept[id] || {};
          const there = this.devices.some((one) => one.label === label);
          feed.state = !this.devices.length || (label && !there) ? 'lost' : 'choose';
          return;
        }
        feed.deviceId = device.deviceId;
        if (stream && stream.getVideoTracks()[0].getSettings().deviceId !== device.deviceId) letGo();
        if (!stream) stream = await this.open(input, device.deviceId);
        if (stale()) return letGo();
      }
      feed.stream = stream;
      feed.track = stream.getVideoTracks()[0];
      feed.track.addEventListener('ended', () => {
        if (stale()) return;
        this.release(feed); // unplugged: devicechange starts it again when it's back
        feed.state = 'lost';
        Bus.emit('cameras');
      });
      feed.deviceId = feed.track.getSettings().deviceId || feed.deviceId;
      this.keep(id, { deviceId: feed.deviceId, label: feed.track.label });
      if (this.hidden) await this.list(); // (it has been met now)
      if (stale()) return letGo();
      await this.applyPicture(id, feed);
      const video = (feed.video = document.createElement('video'));
      video.muted = video.playsInline = true;
      video.srcObject = stream;
      $('#video-holder').append(video); // on the page: Chrome may stop decoding videos it thinks are hidden
      this.follow(id, feed);
      feed.playing = true; // for a first picture; tend pauses it if nothing shows it
      await video.play();
      if (stale()) return;
      feed.state = 'live';
    } catch (error) {
      if (stale()) return letGo();
      this.release(feed);
      if (error.name === 'OverconstrainedError' && error.constraint === 'deviceId') {
        feed.state = 'lost'; // no camera here has that id (now)
        return;
      }
      feed.state = 'error';
      feed.problem =
        {
          NotAllowedError: "Chrome isn't allowed to use the camera: click the icon beside the address.",
          NotReadableError: 'Another program is using it.',
          NotFoundError: 'No camera found.',
          OverconstrainedError: `The camera can't do what it was asked for (${error.constraint}).`, // (has no message)
        }[error.name] || errorText(error);
    } finally {
      Bus.emit('cameras');
      if (feed.state === 'live') this.tend();
    }
  },

  /* switch input `id` off (it stays off next time) */
  stop(id) {
    this.close(id);
    if (this.kept[id]) this.keep(id, { on: false });
    Bus.emit('cameras');
  },

  close(id) {
    const feed = this.feeds.get(id);
    if (!feed) return;
    this.feeds.delete(id);
    this.release(feed);
    CameraMemory.drop(id);
  },

  release(feed) {
    if (feed.stream) for (const track of feed.stream.getTracks()) track.stop();
    if (feed.video) {
      feed.video.srcObject = null;
      feed.video.remove();
    }
    feed.stream = feed.track = null;
    feed.playing = false;
  },

  /* count the frames of input `id`'s feed, and tell what shows them */
  follow(id, feed) {
    const { video } = feed;
    const next = () => {
      if (!feed.stream) return;
      feed.frame++;
      video.requestVideoFrameCallback(next);
      CameraMemory.frame(id, feed);
      Tracking.frame(id, feed);
      Preview.cameraFrame();
      UI.drawCameraTiles();
    };
    video.requestVideoFrameCallback(next);
  },

  /* Play the videos of the inputs something on screen shows, or is about to; pause the others. Tracking looks at
     the cameras on screen only; a delay goes on for a while after its camera leaves it. */
  tend() {
    const wanted = new Set();
    const shown = new Set();
    const project = Preview.shown || Project.data;
    if (!document.hidden && !Preview.suspended) {
      if (!Preview.covered())
        for (const player of Preview.players) for (const id of player.cameras) shown.add(id);
      const input = UI.cameraTilesShown() && UI.cameraInput();
      if (input) for (const { id } of this.of(input)) shown.add(id);
    }
    for (const id of shown) wanted.add((this.find(project, id) || {}).input);
    const late = CameraMemory.tend(shown); // kept recording a while off screen
    if (!document.hidden && !Preview.suspended) for (const id of late) wanted.add(id);
    for (const [id, feed] of this.feeds) {
      if (feed.state !== 'live' || feed.playing === wanted.has(id)) continue;
      feed.playing = wanted.has(id);
      if (feed.playing)
        feed.video.play().catch(() => {}); // (paused again before it started)
      else feed.video.pause();
    }
    Tracking.tend(shown);
  },

  /* ── the camera's own picture settings (exposure, focus…), as far as it offers them ── */

  /* [name, label, the mode that has to be 'manual' for it to count] */
  PICTURE: [
    ['exposureMode', 'Exposure'],
    ['exposureTime', 'Exp. time', 'exposureMode'],
    ['exposureCompensation', 'Exp. +/−'],
    ['brightness', 'Brightness'],
    ['contrast', 'Contrast'],
    ['saturation', 'Saturation'],
    ['sharpness', 'Sharpness'],
    ['whiteBalanceMode', 'White bal.'],
    ['colorTemperature', 'Colour temp', 'whiteBalanceMode'],
    ['focusMode', 'Focus'],
    ['focusDistance', 'Focus dist.', 'focusMode'],
  ],

  /* → [{ name, label, value, modes: ['continuous', 'manual'] | min, max, step }] for input `id` */
  pictureControls(id) {
    const feed = this.feeds.get(id);
    if (!feed || !feed.track || !feed.track.getCapabilities) return [];
    const can = feed.track.getCapabilities();
    const now = feed.track.getSettings();
    return this.PICTURE.flatMap(([name, label]) => {
      const range = can[name];
      if (!range || now[name] === undefined) return [];
      if (Array.isArray(range)) {
        const modes = ['continuous', 'manual'].filter((mode) => range.includes(mode));
        return modes.length > 1 ? [{ name, label, value: now[name], modes }] : [];
      }
      if (!(range.max > range.min)) return [];
      const step = range.step || (range.max - range.min) / 100;
      return [{ name, label, value: now[name], min: range.min, max: range.max, step }];
    });
  },

  /* change one, and keep it for this input in this browser (a value also sets its mode to manual) */
  async setPicture(id, name, value) {
    const feed = this.feeds.get(id);
    if (!feed || !feed.track) return;
    const mode = (this.PICTURE.find(([other]) => other === name) || [])[2];
    const change = { [name]: value };
    if (mode && (feed.track.getCapabilities()[mode] || []).includes('manual')) change[mode] = 'manual';
    this.keep(id, { picture: { ...(this.kept[id] || {}).picture, ...change } });
    await this.applyPicture(id, feed, change);
    Bus.emit('cameras');
  },

  async applyPicture(id, feed, picture = (this.kept[id] || {}).picture || {}) {
    // modes first: a value only counts once its mode is manual, and not at all while it's automatic
    const modes = {};
    const values = {};
    for (const [name, , mode] of this.PICTURE) {
      if (picture[name] === undefined) continue;
      if (typeof picture[name] === 'string') modes[name] = picture[name];
      else if (!mode || picture[mode] !== 'continuous') values[name] = picture[name];
    }
    for (const set of [modes, values]) {
      if (!Object.keys(set).length) continue;
      try {
        await feed.track.applyConstraints({ advanced: [set] });
      } catch (error) {
        console.warn('The camera refused a setting:', set, error);
      }
    }
  },

  /* one line about input `id` */
  status(id) {
    const feed = this.feeds.get(id);
    if (!feed) return 'Off';
    if (feed.state === 'live') {
      const { width, height, frameRate } = feed.track.getSettings();
      return `Live · ${width}×${height}${frameRate ? ` · ${Math.round(frameRate)} fps` : ''}`;
    }
    const { label } = this.kept[id] || {};
    return {
      starting: 'Starting…',
      choose: 'Pick the device.',
      lost: this.hidden
        ? `${label || 'The camera'} wasn't found. Once it's back, switch Off and On, or pick Ask Chrome as the device.`
        : `${label || 'The camera'} isn't connected. It starts again when it's back.`,
      error: feed.problem,
    }[feed.state];
  },
};
