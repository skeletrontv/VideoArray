/* trackworker.js: finds faces, hands and bodies in camera pictures, on a thread of its own.
 *
 * Defines: trackerWorker
 *
 * tracking.js starts it from its source text (a page opened as a file can't load a worker from one), so it may use
 * nothing from outside itself but `handSigns` (gestures.js), which it is handed. The models are MediaPipe's, as in
 * Face Sync. One of each serves all cameras: they look at single pictures, and what is remembered between looks is
 * kept here per camera.
 *
 * In:  { op: 'init', files: { name: ArrayBuffer }, delegate: 'CPU' | 'GPU' }       → { op: 'ready', delegate }
 *      { op: 'look', camera, frame: VideoFrame, box, hands, body, now }            → { op: 'seen', camera, … }
 *      (box: the camera's part of the frame, 0–1; hands, body: look for those too)
 *      { op: 'forget', camera }
 * A face: { id, x, y, w, h, praying }, and where its eyes are: lx, ly the left one in the picture, rx, ry the right.
 * Out, besides those: { op: 'failed', problem }
 *
 * Coordinates here are in heights of the camera's part, both ways (x from 0 to its aspect); results go out as
 * shares of the part, 0–1.
 *
 * Small faces: the face finder shrinks what it is given to 128 px and misses faces under about an eighth of its
 * width. So each look also searches where the known faces were, and one or two enlarged squares of the picture, a
 * different one each time (TILES). It also takes the odd hand or pattern for a face, so each new one is checked once
 * with the face mesh, which costs five times as much but isn't fooled (isFace). Hands are found the same way: where one just was, at the wrists of a body, and
 * beside faces.
 */
'use strict';

function trackerWorker(handSigns) {
  const signs = handSigns();
  const { far, centre, boxOf } = signs;
  const WIDE = 384; //      px across the picture the finders get
  const CLOSE = 256; //     px across an enlarged square
  const MOST = 1280; //     px across a camera's part, as far as its details are used
  const DOUBT = 1000; //    ms something that turned out not to be a face is left alone
  const FACE_HOLD = 700; // ms a face that isn't found stays (longer when looks are further apart),
  const BODY_HOLD = 8000; // or while the body still has its head there
  const FACES = 8;
  const CROPS = 2; //       enlarged searches for hands a look
  const SKIN = { filter: 'grayscale(1) brightness(.78) contrast(1.2)', tint: 'rgb(255,196,160)' };
  // enlarged squares: [side, x, y], in heights and as shares of the room left
  const TILES = [
    [0.95, 0, 0],
    [0.95, 0.5, 0],
    [0.95, 1, 0],
    ...[0, 1].flatMap((y) => [0, 0.25, 0.5, 0.75, 1].map((x) => [0.55, x, y])),
  ];
  const TILE_STEP = 5; //   they're gone through this many at a time, so neighbours don't follow each other
  // where a face's hands may be: from its middle, in face heights
  const ZONES = [
    [-1.3, 0.9],
    [1.3, 0.9],
    [-1.5, 0],
    [1.5, 0],
    [0, 1.6],
  ];

  const cameras = new Map(); // camera id → what is known of it
  const canvases = {};
  let models = null;
  let nextFace = 1;

  self.onmessage = async ({ data }) => {
    try {
      if (data.op === 'init') await init(data);
      else if (data.op === 'forget') cameras.delete(data.camera);
      else if (data.op === 'look') {
        try {
          self.postMessage({ op: 'seen', camera: data.camera, ...look(data) });
        } finally {
          data.frame.close();
        }
      }
    } catch (error) {
      self.postMessage({ op: 'failed', problem: String((error && error.message) || error) });
    }
  };

  async function init({ files, delegate }) {
    const url = (name, type) => URL.createObjectURL(new Blob([files[name]], { type }));
    const vision = await import(url('library', 'text/javascript'));
    const engine = {
      wasmLoaderPath: url('loader', 'text/javascript'),
      wasmBinaryPath: url('engine', 'application/wasm'),
    };
    const make = async (on) => {
      const model = (kind, name, options) =>
        vision[kind].createFromOptions(engine, {
          baseOptions: { modelAssetBuffer: new Uint8Array(files[name]), delegate: on },
          runningMode: 'IMAGE',
          ...options,
        });
      return {
        face: await model('FaceDetector', 'face', { minDetectionConfidence: 0.5 }),
        mesh: await model('FaceLandmarker', 'mesh', { numFaces: 1, minFaceDetectionConfidence: 0.4 }),
        hand: await model('HandLandmarker', 'hand', {
          numHands: 4,
          minHandDetectionConfidence: 0.4,
          minHandPresenceConfidence: 0.45,
        }),
        body: await model('PoseLandmarker', 'body', { numPoses: 2 }),
      };
    };
    let on = delegate;
    try {
      models = await make(on);
    } catch (error) {
      if (on === 'CPU') throw error;
      models = await make((on = 'CPU'));
    }
    self.postMessage({ op: 'ready', delegate: on });
  }

  /* a canvas of its own for each use, with the square or picture drawn into it */
  function canvas(name, w, h) {
    const c = canvases[name] || (canvases[name] = new OffscreenCanvas(w, h));
    if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
    return c.getContext('2d', { willReadFrequently: true });
  }

  /* One look at a camera's picture. */
  function look({ camera, frame, box, hands, body, now }) {
    const began = performance.now();
    const part = {
      x: box.x * frame.displayWidth,
      y: box.y * frame.displayHeight,
      w: box.w * frame.displayWidth,
      h: box.h * frame.displayHeight,
    };
    const aspect = part.w / part.h;
    let known = cameras.get(camera);
    if (!known || Math.abs(known.aspect - aspect) > 0.01) {
      known = { aspect, faces: [], hands: [], bodies: [], looks: 0, handLooks: 0, last: now, handsAt: now };
      cameras.set(camera, known);
    }
    const gap = now - known.last;
    known.last = now;
    known.looks++;

    // the part once, out of the camera's own format; the rest is cut from this
    const scale = Math.min(1, MOST / part.w);
    const [wide, high] = [Math.round(part.w * scale), Math.round(part.h * scale)];
    const cut = canvas('part', wide, high);
    cut.drawImage(frame, part.x, part.y, part.w, part.h, 0, 0, wide, high);

    /* a square of the picture → { ctx, map(point 0–1 → heights) } */
    const square = (at, side, name) => {
      const s = Math.min(Math.max(side, 0.06), 1, aspect);
      const x = Math.max(0, Math.min(aspect - s, at.x - s / 2));
      const y = Math.max(0, Math.min(1 - s, at.y - s / 2));
      const ctx = canvas(name, CLOSE, CLOSE);
      ctx.drawImage(cut.canvas, x * high, y * high, s * high, s * high, 0, 0, CLOSE, CLOSE);
      return {
        ctx,
        aspect,
        x,
        y,
        w: s,
        h: s,
        map: (p) => ({ x: x + p.x * s, y: y + p.y * s, z: (p.z || 0) * s }),
      };
    };
    const whole = canvas('whole', WIDE, Math.max(16, Math.round(WIDE / aspect)));
    whole.drawImage(cut.canvas, 0, 0, whole.canvas.width, whole.canvas.height);
    const picture = {
      ctx: whole,
      aspect,
      x: 0,
      y: 0,
      w: aspect,
      h: 1,
      map: (p) => ({ x: p.x * aspect, y: p.y, z: (p.z || 0) * aspect }),
    };
    if (known.looks % 30 === 1) known.grey = isGrey(whole);

    if (body)
      known.bodies = models.body.detect(whole.canvas).landmarks.map((pts) => ({
        pts: pts.map((p) => ({ ...picture.map(p), v: p.visibility === undefined ? 1 : p.visibility })),
      }));
    findFaces(known, picture, square, now, gap);
    if (body) readBodies(known);
    if (hands) {
      findHands(known, picture, square, now);
      known.handsAt = now;
    }

    const out = ({ x, y, w, h }) => ({ x: x / aspect, y, w: w / aspect, h });
    const eyesOf = ({ eyes }) =>
      eyes ? { lx: eyes[0].x / aspect, ly: eyes[0].y, rx: eyes[1].x / aspect, ry: eyes[1].y } : {};
    return {
      faces: known.faces.map((face) => ({
        id: face.id,
        ...out(face.box),
        ...eyesOf(face),
        praying: face.praying >= 2,
      })),
      signs: pairs(known.hands.filter((hand) => hand.sign)).map(({ id, sign, owner, box: b }) => ({
        id,
        sign,
        owner,
        ...out(b),
      })),
      hands: known.hands.filter((hand) => !hand.lost).length,
      bodies: known.bodies.length,
      grey: known.grey,
      took: performance.now() - began,
    };
  }

  /* two hands making one sign are one mark */
  function pairs(hands) {
    const done = new Set();
    return hands.flatMap((hand) => {
      if (done.has(hand.id)) return [];
      const other = hands.find((one) => one.id === hand.pair && one.sign === hand.sign);
      if (!other) return [hand];
      done.add(other.id);
      return [{ ...hand, box: boxOf([...hand.pts, ...other.pts]) }];
    });
  }

  /* an infrared or black and white picture: the hand finder learned from colour */
  function isGrey(ctx) {
    const { width, height } = ctx.canvas;
    const { data } = ctx.getImageData(0, 0, width, height);
    let colour = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4 * 37, count++)
      colour += Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
    return colour / count < 6;
  }

  /* ── faces ── */

  function facesIn(view, least) {
    const { width, height } = view.ctx.canvas;
    return models.face.detect(view.ctx.canvas).detections.flatMap((found) => {
      const b = found.boundingBox;
      const { score } = found.categories[0];
      if (score < least) return [];
      const from = view.map({ x: b.originX / width, y: b.originY / height });
      const to = view.map({ x: (b.originX + b.width) / width, y: (b.originY + b.height) / height });
      const edge = view.w * 0.01;
      // cut off by the square, not by the picture: another square has it whole
      if (from.x < view.x + edge && view.x > 0.001) return [];
      if (to.x > view.x + view.w - edge && view.x + view.w < view.aspect - 0.001) return [];
      if (from.y < view.y + edge && view.y > 0.001) return [];
      if (to.y > view.y + view.h - edge && view.y + view.h < 0.999) return [];
      const [w, h] = [to.x - from.x, to.y - from.y];
      // the finder's box runs from the brows to the chin: up to the hairline
      const box = { x: from.x - w * 0.03, y: from.y - h * 0.25, w: w * 1.06, h: h * 1.3 };
      const [one, other, , lips] = found.keypoints.map(view.map);
      // the eyes: the left one in the picture first
      const eyes = one && other ? (one.x < other.x ? [one, other] : [other, one]) : null;
      return [{ box, eyes, mouth: lips || centre(box), score }];
    });
  }

  const isFace = (view) => models.mesh.detect(view.ctx.canvas).faceLandmarks.length > 0;

  const same = (a, b) => far(centre(a.box), centre(b.box)) < Math.max(a.box.w, b.box.w) * 0.6;

  function findFaces(state, picture, square, now, gap) {
    const found = [];
    const add = (faces) => {
      for (const face of faces) {
        const twin = found.findIndex((other) => same(face, other));
        if (twin < 0) found.push(face);
        else if (face.score > found[twin].score) found[twin] = face;
      }
    };
    add(facesIn(picture, 0.5));
    for (const face of state.faces)
      if (!found.some((other) => same(face, other)))
        add(facesIn(square(centre(face.box), face.box.h * 2.4, 'close'), 0.5));
    const tiles = state.faces.length ? 1 : 2;
    for (let i = 0; i < tiles && found.length < FACES; i++) {
      state.tile = ((state.tile || 0) + TILE_STEP) % TILES.length;
      const [side, x, y] = TILES[state.tile];
      const at = { x: side / 2 + x * Math.max(0, state.aspect - side), y: side / 2 + y * (1 - side) };
      add(facesIn(square(at, side, 'close'), 0.6));
    }

    // the same faces as last time, by where they are
    const used = new Set();
    state.doubts = (state.doubts || []).filter(({ until }) => until > now);
    const faces = found.slice(0, FACES).flatMap((face) => {
      let best = null;
      let least = Infinity;
      for (const old of state.faces) {
        const away = far(centre(old.box), centre(face.box));
        if (used.has(old) || away >= least || away >= Math.max(old.box.w, face.box.w) * 0.9) continue;
        best = old;
        least = away;
      }
      if (best) used.add(best);
      else if (state.doubts.some((other) => same(face, other))) return [];
      else if (!isFace(square(centre(face.box), face.box.h * 1.9, 'close'))) {
        state.doubts.push({ box: face.box, until: now + DOUBT });
        return [];
      }
      const { id, praying } = best || { id: nextFace++, praying: 0 };
      const head = headAt(state, face);
      return {
        ...face,
        id,
        praying,
        seen: now,
        alive: now,
        head: head && { ...head },
      };
    });
    for (const face of state.faces) {
      if (used.has(face)) continue;
      // turned away or hidden: stays while its body's head is there, and goes with it
      const head = face.head && headAt(state, face);
      if (head && now - face.seen < BODY_HOLD) {
        face.box = {
          ...face.box,
          x: face.box.x + head.x - face.head.x,
          y: face.box.y + head.y - face.head.y,
        };
        if (face.eyes)
          face.eyes = face.eyes.map(({ x, y }) => ({
            x: x + head.x - face.head.x,
            y: y + head.y - face.head.y,
          }));
        face.head = { ...head };
        face.alive = now;
      }
      if (now - face.alive < Math.max(FACE_HOLD, gap * 2.5)) faces.push(face);
    }
    state.faces = faces.sort((a, b) => a.id - b.id);
  }

  /* the head of a body that could be this face's */
  function headAt(state, { box }) {
    let best = null;
    let least = Math.max(box.w, box.h) * 1.2;
    for (const { pts } of state.bodies) {
      const away = pts[0] && pts[0].v > 0.4 ? far(pts[0], centre(box)) : Infinity;
      if (away >= least) continue;
      best = pts[0];
      least = away;
    }
    return best;
  }

  /* praying arms count after two looks at the body */
  function readBodies(state) {
    const praying = new Set();
    for (const body of state.bodies) {
      if (!signs.prayingBody(body)) continue;
      const face = state.faces.find(({ box }) => far(body.pts[0], centre(box)) < box.h * 1.2);
      if (face) praying.add(face.id);
    }
    for (const face of state.faces) face.praying = praying.has(face.id) ? face.praying + 1 : 0;
  }

  /* ── hands ── */

  function handsIn(view, grey) {
    const { canvas: c } = view.ctx;
    if (grey) {
      // highlights down to a mid-tone, and a skin colour over it: as the finder knows hands (Face Sync's IR BOOST)
      const copy = canvas('skin', c.width, c.height);
      copy.filter = SKIN.filter;
      copy.drawImage(c, 0, 0);
      copy.filter = 'none';
      copy.globalCompositeOperation = 'multiply';
      copy.fillStyle = SKIN.tint;
      copy.fillRect(0, 0, c.width, c.height);
      copy.globalCompositeOperation = 'source-over';
      view = { ...view, ctx: copy };
    }
    const { landmarks, handednesses, handedness } = models.hand.detect(view.ctx.canvas);
    const sides = handednesses || handedness || [];
    return landmarks.map((pts, i) =>
      signs.makeHand(pts.map(view.map), sides[i] && sides[i][0] ? sides[i][0].categoryName : '?')
    );
  }

  function findHands(state, picture, square, now) {
    state.handLooks++;
    const found = handsIn(picture, state.grey);
    let left = CROPS;
    const search = (at, side) => {
      left--;
      for (const hand of handsIn(square(at, side, 'close'), state.grey))
        if (!found.some((other) => far(other.pts[0], hand.pts[0]) < 0.5 * Math.max(other.size, hand.size)))
          found.push(hand);
    };
    const near = (at, within) => found.some((hand) => far(centre(hand.box), at) < within);
    // a hand seen last time
    for (const hand of state.hands) {
      const across = Math.max(hand.box.w, hand.box.h);
      if (left && !hand.lost && !near(centre(hand.box), Math.max(0.6 * across, 0.03)))
        search(centre(hand.box), Math.max(across * 2.4, 0.08));
    }
    // a body's wrists: the hand goes on from the wrist past the knuckle (points 15, 16 and 19, 20)
    const seen = (p) => p && p.v > 0.4;
    for (const { pts } of state.bodies) {
      const wide = seen(pts[11]) && seen(pts[12]) ? far(pts[11], pts[12]) : 0.15;
      for (const i of [15, 16]) {
        if (!left || !seen(pts[i]) || pts[i].y > 1 || near(pts[i], 0.7 * wide)) continue;
        const wrist = pts[i];
        const knuckle = seen(pts[i + 4]) ? pts[i + 4] : wrist;
        const at = {
          x: wrist.x + (knuckle.x - wrist.x) * 1.25,
          y: wrist.y + (knuckle.y - wrist.y) * 1.25,
        };
        search(at, Math.max(wide * 0.85, far(wrist, knuckle) * 4.2));
      }
    }
    // beside and below a face without a hand of its own, one place at a time
    const alone = state.faces.filter(({ id }) => !state.hands.some((hand) => hand.owner === id));
    if (left && alone.length) {
      const turn = state.handLooks;
      const { box } = alone[turn % alone.length];
      const [x, y] = ZONES[Math.floor(turn / alone.length) % ZONES.length];
      const at = { x: centre(box).x + x * box.h, y: centre(box).y + y * box.h };
      if (at.x > 0 && at.x < state.aspect && at.y < 1.05 && !near(at, box.h)) search(at, box.h * 2.2);
    }
    const praying = new Set(state.faces.filter((face) => face.praying >= 2).map(({ id }) => id));
    state.hands = signs.track(state.hands, found, state.faces, praying, now, now - state.handsAt);
  }
}
