/* gestures.js: hand signs read from hand and body landmarks (from Face Sync's js/core/hands.js and trackHands).
 *
 * Defines: handSigns
 *
 * handSigns() is handed to the tracking worker as source text (tracking.js), so it may use nothing from outside
 * itself. All points are in heights of the camera's picture, both ways (x from 0 to its aspect), not mirrored.
 *
 * A hand is { pts, handed, size, box }: MediaPipe's 21 points (0 wrist · 1–4 thumb · 5–8 index · 9–12 middle ·
 * 13–16 ring · 17–20 pinky). A face is { id, box, mouth }, a body { pts } (33 points, `v` how visible).
 */
'use strict';

function handSigns() {
  const DEGREES = 180 / Math.PI;
  const HOLD = 300; // ms a hand that isn't found keeps its place (longer when looks are further apart)
  const SMOOTH = 0.3; // how much of a small move is taken over at once (big ones: all of it)
  const share = (value) => Math.max(0, Math.min(1, value));
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const steep = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) * DEGREES; // -90: straight up

  function boxOf(pts) {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  const centre = (box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

  function makeHand(pts, handed) {
    return { pts, handed, box: boxOf(pts), size: far(pts[0], pts[9]) || 0.01 };
  }

  /* is the palm toward the camera? true, false, or null: can't tell */
  function palm(hand) {
    const { pts, curl, size, handed } = hand;
    // by depth: curled fingertips fold toward the camera when the palm faces it, away behind the knuckles if not
    const curled = [5, 9, 13, 17].filter((knuckle, i) => curl[i + 1] < 0.5);
    if (curled.length && pts.some((p) => p.z)) {
      const depth = curled.reduce((sum, k) => sum + pts[k + 3].z - pts[k].z, 0) / curled.length / size;
      if (Math.abs(depth) > 0.1) return depth < 0;
    }
    // else by which hand it is, and which way its knuckles run
    if (handed !== 'Left' && handed !== 'Right') return null;
    const [wrist, index, pinky] = [pts[0], pts[5], pts[17]];
    const cross = (index.x - wrist.x) * (pinky.y - wrist.y) - (index.y - wrist.y) * (pinky.x - wrist.x);
    return cross < 0 === (handed === 'Right');
  }

  /* how far each finger is stretched, 0–1: tip against middle joint, from the wrist, so at any turn of the hand */
  function curls({ pts, size }) {
    const thumb = share((far(pts[4], pts[17]) / Math.max(1e-4, far(pts[3], pts[17])) - 0.95) / 0.25);
    return [
      thumb * (far(pts[4], pts[5]) > 0.45 * size ? 1 : 0.3),
      ...[5, 9, 13, 17].map((k) =>
        share((far(pts[k + 3], pts[0]) / Math.max(1e-4, far(pts[k + 1], pts[0])) - 0.85) / 0.35)
      ),
    ];
  }

  /* the sign one hand makes on its own, or null */
  function oneHand(hand) {
    const { pts, size, curl, palm: front } = hand;
    const [thumb, index, long, ring, pinky] = curl.map((value) => value > 0.5);
    // the middle finger clearly taller than a half-raised index
    const alone = far(pts[12], pts[0]) > far(pts[8], pts[0]) * 1.22;
    if (long && !ring && !pinky && (!index || alone)) return front === true ? null : 'MIDDLE FINGER';
    if (index && pinky && !long && !ring) return thumb ? 'I LOVE YOU' : 'DEVIL HORNS';
    if (index && long && !ring && !pinky) return front === false ? null : 'PEACE';
    if (far(pts[4], pts[8]) < 0.3 * size && long && ring && pinky) return 'OK';
    if (index && long && ring && pinky) return 'OPEN PALM';
    if (index || long || ring) return null;
    if (pinky) return thumb ? 'SHAKA' : null;
    if (!thumb) return 'FIST';
    const up = pts[2].y - pts[4].y;
    return up > 0.17 * size ? 'THUMBS UP' : up < -0.17 * size ? 'THUMBS DOWN' : null;
  }

  /* do the lines a–b and c–d cross, give or take `slack` of their length? */
  function cross(a, b, c, d, slack) {
    const r = { x: b.x - a.x, y: b.y - a.y };
    const q = { x: d.x - c.x, y: d.y - c.y };
    const turn = r.x * q.y - r.y * q.x;
    if (Math.abs(turn) < 1e-9) return false;
    const w = { x: c.x - a.x, y: c.y - a.y };
    return [(w.x * q.y - w.y * q.x) / turn, (w.x * r.y - w.y * r.x) / turn].every(
      (at) => at > -slack && at < 1 + slack
    );
  }

  /* Two-hand signs. `held`: the two are showing it already, so the limits are looser. */
  const twoHands = {
    PRAYER(a, b, held, face) {
      const size = (a.size + b.size) / 2;
      return (
        [a, b].every((hand) => upright(hand, 45) && stretched(hand) && belowChin(hand, face)) &&
        far(a.pts[0], b.pts[0]) < 1.1 * size &&
        far(a.pts[12], b.pts[12]) < 0.75 * size
      );
    },
    // two OK shapes meeting, some fingers standing up (curled in, it's a heart)
    TRIANGLE(a, b, held) {
      const size = (a.size + b.size) / 2;
      const near = (held ? 0.8 : 0.6) * size;
      const up = [a, b].map((hand) => [2, 3, 4].filter((i) => hand.curl[i] > (held ? 0.4 : 0.45)).length);
      if (!up[0] || !up[1] || (!held && up[0] + up[1] < 3)) return false;
      const meet = (p, q, r, s) => far(p, r) < near && far(q, s) < near;
      const [ta, ia, tb, ib] = [a.pts[4], a.pts[8], b.pts[4], b.pts[8]];
      if (meet(ta, ia, tb, ib) || meet(ta, ia, ib, tb)) return true;
      const ring = (hand) => far(hand.pts[4], hand.pts[8]) < (held ? 0.6 : 0.5) * hand.size;
      return ring(a) && ring(b) && far(middle(ta, ia), middle(tb, ib)) < (held ? 3.4 : 2.8) * size;
    },
    HEART(a, b) {
      const near = (0.4 * (a.size + b.size)) / 2;
      const [ta, ia, tb, ib] = [a.pts[4], a.pts[8], b.pts[4], b.pts[8]];
      return far(ta, tb) < near && far(ia, ib) < near && ia.y + ib.y < ta.y + tb.y;
    },
    // both pointing, one up, one sideways, the fingers crossing
    CROSS(a, b, held) {
      const pointing = ({ curl }) =>
        curl[1] > (held ? 0.38 : 0.5) && curl.slice(2).every((value) => value < 0.55);
      if (!pointing(a) || !pointing(b)) return false;
      const most = held ? 45 : 35;
      const angle = (hand) => steep(hand.pts[5], hand.pts[8]);
      const up = (hand) => Math.abs(angle(hand) + 90) < most;
      const flat = (hand) => Math.abs(angle(hand)) < most || Math.abs(angle(hand)) > 180 - most;
      if (!(up(a) && flat(b)) && !(up(b) && flat(a))) return false;
      return cross(a.pts[5], a.pts[8], b.pts[5], b.pts[8], held ? 0.45 : 0.25);
    },
  };

  const upright = (hand, most) => Math.abs(steep(hand.pts[0], hand.pts[12]) + 90) < most;
  const stretched = (hand) => far(hand.pts[12], hand.pts[0]) > 1.3 * hand.size;
  function belowChin(hand, face) {
    if (!face) return true;
    const y = face.box.y + face.box.h / 2;
    return hand.pts[12].y > y + face.box.h * 0.32 && hand.pts[0].y > y + face.box.h * 0.95;
  }

  /* pressed palms seen edge-on hide each other: one narrow, upright hand just below a face is praying too */
  function prayingAlone(hand, faces) {
    if (!upright(hand, 40) || !stretched(hand)) return false;
    if (far(hand.pts[5], hand.pts[17]) / hand.size > 0.42) return false;
    return faces.some((face) => {
      const at = centre(face.box);
      return (
        Math.abs(centre(hand.box).x - at.x) < face.box.w * 0.75 &&
        belowChin(hand, face) &&
        hand.pts[0].y - at.y < face.box.h * 3.4
      );
    });
  }

  /* an open hand lying flat under the chin */
  function flower(hand, { box }, held) {
    if (hand.curl.slice(1).filter((value) => value > (held ? 0.35 : 0.45)).length < 3) return false;
    const angle = Math.abs(steep(hand.pts[0], hand.pts[9]));
    const most = held ? 60 : 50;
    if (angle >= most && angle <= 180 - most) return false;
    const chin = box.y + box.h;
    const knuckles = [5, 9, 13, 17].reduce((sum, k) => sum + hand.pts[k].y, 0) / 4;
    if (knuckles < chin - box.h * (held ? 0.3 : 0.22) || knuckles > chin + box.h * (held ? 0.5 : 0.4))
      return false;
    const x = box.x + box.w / 2;
    return hand.box.x + hand.box.w > x - box.w * 0.55 && hand.box.x < x + box.w * 0.55;
  }

  /* is the mouth between the two fingers of a V? */
  function vAtMouth(hand, mouth, held) {
    const { pts, curl, size } = hand;
    const slack = held ? 0.08 : 0;
    if (curl[1] < 0.42 - slack || curl[2] < 0.42 - slack || curl[3] > 0.6 + slack || curl[4] > 0.6 + slack)
      return false;
    const [a, b, c] = [middle(pts[5], pts[9]), pts[8], pts[12]];
    const area = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(area) > 1e-9) {
      const u = ((b.y - c.y) * (mouth.x - c.x) + (c.x - b.x) * (mouth.y - c.y)) / area;
      const v = ((c.y - a.y) * (mouth.x - c.x) + (a.x - c.x) * (mouth.y - c.y)) / area;
      if (u > -0.22 && v > -0.22 && 1 - u - v > -0.22) return true;
    }
    return far(mouth, middle(pts[6], pts[10])) < 0.5 * size;
  }

  /* Praying arms, from the body: elbows out, hands together at chest height. The fingers needn't be seen. */
  function prayingBody({ pts }) {
    if (![11, 12, 13, 14, 15, 16].every((i) => pts[i] && pts[i].v > 0.3)) return false;
    const [ls, rs, le, re, lw, rw] = [11, 12, 13, 14, 15, 16].map((i) => pts[i]);
    const wide = far(ls, rs);
    if (wide < 0.02 || far(lw, rw) > 0.6 * wide) return false;
    // each hand on its own side: past each other, the arms are folded
    if ((lw.x - rw.x) * Math.sign(ls.x - rs.x) < -0.1 * wide) return false;
    const hands = middle(lw, rw);
    const shoulders = (ls.y + rs.y) / 2;
    if (hands.y < shoulders - 0.35 * wide || hands.y > shoulders + 1.3 * wide) return false;
    const elbows = Math.abs(le.x - re.x);
    if (elbows < Math.abs(lw.x - rw.x) + 0.6 * wide || elbows < wide) return false;
    if (hands.x < Math.min(le.x, re.x) || hands.x > Math.max(le.x, re.x)) return false;
    if (Math.min(le.y, re.y) < shoulders - 0.2 * wide) return false;
    return hands.y <= Math.min(le.y, re.y) + 0.1 * wide;
  }

  /* one-hand signs clear enough to win over praying arms (two PEACE signs at the chest look like prayer too) */
  const CLEAR = ['PEACE', 'MIDDLE FINGER', 'DEVIL HORNS', 'THUMBS UP', 'THUMBS DOWN', 'I LOVE YOU', 'OK'];
  let nextId = 1;

  /* The hands found now (`found`) matched to those of the last look (`before`), steadied, and their signs read.
     `praying`: the ids of faces whose arms pray. A sign counts (`sign`) after three readings the same, or two at
     least 150 ms apart. → the hands, those just lost included (`lost`) */
  function track(before, found, faces, praying, now, gap) {
    const used = new Set();
    const hands = found.map((hand) => {
      let best = null;
      let least = Infinity;
      for (const old of before) {
        const away = far(old.pts[0], hand.pts[0]);
        if (used.has(old) || away >= least || away >= Math.max(old.size, hand.size) * 1.8) continue;
        best = old;
        least = away;
      }
      if (!best) return { ...hand, id: nextId++, sign: null, reading: null, times: 0, since: now, palms: [] };
      used.add(best);
      // a small move is mostly jitter: damped; a big one passes
      const pts = hand.pts.map((p, i) => {
        const old = best.pts[i];
        const take = Math.min(1, SMOOTH + (far(p, old) / Math.max(0.01, best.size)) * 2.2);
        const ease = (key) => old[key] + (p[key] - old[key]) * take;
        return { x: ease('x'), y: ease('y'), z: ease('z') };
      });
      return { ...best, ...makeHand(pts, hand.handed) };
    });

    for (const hand of hands) {
      hand.seen = now;
      hand.lost = false;
      hand.pair = null;
      hand.curl = curls(hand);
      const front = palm(hand);
      if (front !== null) hand.palms = [...hand.palms, front].slice(-8);
      const yes = hand.palms.filter(Boolean).length * 2 - hand.palms.length;
      hand.palm = hand.palms.length < 3 || !yes ? null : yes > 0;
      // whose hand: the nearest face, unless it's far
      hand.owner = null;
      let least = 4.5;
      for (const face of faces) {
        const away = far(hand.pts[0], centre(face.box)) / Math.max(0.02, face.box.h);
        if (away >= least) continue;
        least = away;
        hand.owner = face.id;
      }
      const face = faces.find(({ id }) => id === hand.owner);
      hand.raw = oneHand(hand);
      if (faces.some(({ mouth }) => vAtMouth(hand, mouth, hand.sign === 'LEWD V'))) hand.raw = 'LEWD V';
      else if (face && hand.raw !== 'MIDDLE FINGER' && flower(hand, face, hand.sign === 'FLOWER'))
        hand.raw = 'FLOWER';
    }

    hands.forEach((a, i) => {
      for (const b of hands.slice(i + 1)) {
        if (a.pair || b.pair || (a.raw === 'FLOWER' && b.raw === 'FLOWER')) continue;
        const face = faces.find(({ id }) => id === (a.owner || b.owner));
        const sign = Object.keys(twoHands).find((name) =>
          twoHands[name](a, b, a.sign === name && b.sign === name, face)
        );
        if (!sign) continue;
        a.raw = b.raw = sign;
        a.pair = b.id;
        b.pair = a.id;
      }
    });

    for (const hand of hands) {
      if (!hand.pair && prayingAlone(hand, faces)) hand.raw = 'PRAYER';
      if (praying.has(hand.owner) && !CLEAR.includes(hand.raw) && hand.raw !== 'LEWD V') hand.raw = 'PRAYER';
      if (hand.raw === hand.reading) hand.times++;
      else Object.assign(hand, { reading: hand.raw, times: 1, since: now });
      if (hand.times >= 3 || (hand.times === 2 && now - hand.since >= 150)) hand.sign = hand.reading;
    }
    const kept = before.filter((hand) => !used.has(hand) && now - hand.seen < Math.max(HOLD, gap * 1.5));
    return [...hands, ...kept.map((hand) => ({ ...hand, lost: true }))];
  }

  return { makeHand, boxOf, far, centre, prayingBody, track };
}
