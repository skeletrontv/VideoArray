/* gencalls.js: callouts on the Maps style's survey: places marked with their name, height and coordinates, that
 * flicker on and off in turn, or narrow down to one the camera then goes to.
 *
 * Defines: GEN_CALLS, GEN_CALL_WORDS, GenCalls
 *
 * gen.calls: 'stream' brings a new callout every so many beats, the oldest leaving; 'hunt' brings gen.callCount of
 * them during the survey's GRID step, all but one leave again, and the one that stays is where the survey zooms in
 * (between hunts it streams). With gen.onCall set, hits bring them instead of beats, and a hunt runs the whole survey:
 * `count` hits bring one each, the next sends the others away, the next zooms in, one more opens the data, and the
 * hit after that starts the next hunt (GenCalls.moment stands in for GenShow.moment).
 *
 * Nothing is counted while playing: which callouts are up follows from `state.flow` and `state.calls`, the latest hits
 * (Generators.recent: [{ index, since, flow }], the newest first), so a render matches the preview. Where they are is
 * hashed from the seed and their number, on the land as the camera saw it when they came, and stays put there.
 * A callout is { site, age, gone }: beats since it came, and since it began to leave (below 0: it hasn't).
 */
'use strict';

const GEN_CALLS = { off: 'Off', stream: 'Sequence', hunt: 'Narrow down' };
const GEN_CALL_WORDS = { name: 'Name', height: 'Height', place: 'Coordinates' };

const GenCalls = {
  LEAVING: 0.6, // beats a callout flickers before it is gone
  TRAVEL: 0.7, //  hunts on hits, in seconds: on to the next sector…
  ZOOM: 0.6, //    …closer…
  SHARPEN: 0.7, // …and sharp
  BIGGER: 1.25, // than the other lettering, in a big cell
  BEATS: 2.5, //   a second after a hit counts as this many beats

  /* how many of the latest hits it takes to know everything */
  needs: (gen) => gen.callCount * 2 + 4,

  /* does the sound run the whole survey? */
  leads: (gen, state) => gen.calls === 'hunt' && !!(state.calls && state.calls.length),

  /* ── a hunt on hits ── */

  /* seconds since the hit `back` before the latest (long ago, if there was none) */
  ago: (calls, back) => (calls[back] ? calls[back].since : 99),

  /* GenShow.moment's answer, from the hits */
  moment(land, seed, calls, count, pace, wide, close, square, aspect = [1, 1]) {
    const { ease, out, mix } = GenShow;
    const turns = count + 3;
    const [{ index, since }] = calls;
    const n = Math.floor(index / turns);
    const q = index - n * turns; // which hit of this hunt
    const side = square * wide;
    const reach = (span) => aspect.map((a) => Math.min(0.5, (span * a) / 2));
    const inside = ({ x, y, span, spin }) => {
      if (!land.real) return { x, y, span, spin };
      const [rx, ry] = reach(span);
      return { x: clamp(x, rx, 1 - rx), y: clamp(y, ry, 1 - ry), span, spin };
    };
    const target = (k) => GenShow.target(land, seed, k, close, side, reach(wide));
    const [spot, last] = [target(n), target(n - 1)];
    const sectorOf = (at) => ({ x: -(at.column + 0.5) * side, y: -(at.row + 0.5) * side });
    const over = (at) => inside({ x: at.x + sectorOf(at).x, y: at.y + sectorOf(at).y, span: wide, spin: 0 });
    // from a camera to a place seen close up, `age` seconds after the hit
    const nearer = (cam, at, age) => {
      if (age < 0) return cam;
      const jumps = Math.min(4, (age / this.ZOOM) * 4);
      const k = jumps >= 4 ? 1 : (Math.floor(jumps) + out((jumps % 1) * 1.6)) / 4;
      const home = out(age / this.ZOOM / 0.6);
      const turning = ease(clamp((age - this.ZOOM - this.SHARPEN) / 5, 0, 1));
      return {
        x: cam.x + GenMaps.wrap(at.x - cam.x, land) * home,
        y: cam.y + GenMaps.wrap(at.y - cam.y, land) * home,
        span: cam.span * (close / cam.span) ** k,
        spin: cam.spin + at.turn * 0.4 * turning,
      };
    };
    const started = this.ago(calls, q);
    const travel = ease(clamp(started / this.TRAVEL, 0, 1));
    let cam = over(spot);
    if (travel < 1) {
      const left = calls[q + 2] ? calls[q + 2].since - started : 99; // how long it had been going closer
      const from = inside(nearer(over(last), last, left));
      cam = {
        x: from.x + GenMaps.wrap(cam.x - from.x, land) * travel,
        y: from.y + GenMaps.wrap(cam.y - from.y, land) * travel,
        span: from.span * (cam.span / from.span) ** travel,
        spin: mix(from.spin, 0, travel),
      };
    }
    const age = q > count ? this.ago(calls, q - count - 1) : -1;
    cam = inside(nearer(cam, spot, age));
    // which of the survey's steps that looks like
    let step = 'GRID';
    let p = Math.min(0.69, (started - this.TRAVEL) / 2);
    let block = 0;
    if (q <= count && started < this.TRAVEL) {
      step = 'FIND';
      p = started / this.TRAVEL;
      block = Math.max(0, 0.7 - Math.floor(p * 10) / 8);
    } else if (q === count) p = 0.7 + 0.29 * Math.min(1, since / 0.6);
    else if (q > count && age < this.ZOOM) {
      step = 'ZOOM';
      p = age / this.ZOOM;
      block = Math.floor(p * 4 + 1) / 4;
    } else if (q > count) {
      const sharper = clamp((age - this.ZOOM) / this.SHARPEN, 0, 0.999);
      const reading = q === count + 2 && sharper >= 0.99;
      step = reading ? 'READ' : 'FOCUS';
      p = reading ? Math.min(0.8, since / 1.6) : sharper;
      block = reading ? 0 : 1 - Math.floor(sharper * 8 + 0.01) / 8;
      if (sharper >= 0.99) block = 0;
    }
    return {
      n,
      index: GenShow.STEPS.indexOf(step),
      step,
      p,
      b: p * pace,
      pace,
      spot,
      side,
      sector: sectorOf(spot),
      wide,
      cam,
      block,
      magnified: wide / cam.span,
      hit: q,
    };
  },

  /* ── which are up ── */

  /* → { list: [{ site, age, gone }], left: how many a hunt has left (0: no hunt on) } */
  up(pen, map, s, size, at) {
    const { gen, state } = s;
    const none = { list: [], left: 0 };
    if (gen.calls === 'off') return none;
    const count = size === 'little' ? Math.min(3, gen.callCount) : gen.callCount;
    if (gen.calls === 'hunt') {
      const list = this.leads(gen, state)
        ? this.onHits(pen, map, s, size, gen.callCount)
        : this.onSteps(pen, map, s, size, count);
      if (list) return { list, left: list.filter(({ age, gone }) => age >= 0 && gone < 0).length };
    }
    return { list: this.stream(s, count, at), left: 0 };
  },

  /* a hunt on the survey's own steps; null while there's none */
  onSteps(pen, map, s, size, count) {
    const { step, b, p, pace, spot } = s;
    if (s.index < 1 || s.index > 5) return null;
    if (s.index === 5 && b > this.LEAVING) return null;
    const sites = this.sites(pen, map, s, size, count);
    if (step !== 'GRID') return [{ site: this.site(s.land, spot), age: 99, gone: s.index === 5 ? b : -1 }];
    const last = Math.max(1, count - 1);
    let others = 0;
    return sites.map((site, k) => {
      const age = b - (0.06 + (0.42 * k) / count) * pace;
      const leaves = site.stays ? 2 : 0.54 + (0.14 * others++) / last;
      return { site, age, gone: p < leaves ? -1 : (p - leaves) * pace };
    });
  },

  /* …and on hits */
  onHits(pen, map, s, size, count) {
    const { calls } = s.state;
    const q = s.hit;
    const beats = (back) => this.ago(calls, back) * this.BEATS;
    if (q > count) return [{ site: this.site(s.land, s.spot), age: 99, gone: -1 }];
    let others = 0;
    return this.sites(pen, map, s, size, count)
      .slice(0, q + 1)
      .map((site, k) => {
        const gone = q < count || site.stays ? -1 : beats(0) - 0.18 * others++;
        return { site, age: beats(q - k), gone };
      });
  },

  /* a new one every beat or so (or every hit), `count` at a time */
  stream(s, count, at) {
    const { land, seed, gen, state } = s;
    const list = [];
    if (state.calls) {
      const beats = (back) => this.ago(state.calls, back) * this.BEATS;
      const flows = state.calls.map((hit) => hit.flow + 1);
      const all = this.placed(land, seed, state.calls.map((hit) => hit.index), flows, count, at); // prettier-ignore
      for (let k = Math.min(count, all.length - 1); k >= 0; k--)
        list.push({ site: all[k], age: beats(k), gone: k < count ? -1 : beats(0) });
    } else {
      const each = Math.max(0.5, gen.pace / 4);
      const n = Math.floor(s.flow / each);
      const numbers = Array.from({ length: count * 2 + 1 }, (_, k) => n - k);
      const flows = numbers.map((k) => (k + Math.min(1.5, count / 3)) * each);
      const all = this.placed(land, seed, numbers, flows, count, at);
      for (let k = count; k >= 0; k--)
        list.push({ site: all[k], age: s.flow - (n - k) * each, gone: k < count ? -1 : s.flow - n * each });
    }
    return list;
  },

  /* where stream callouts `numbers` (the newest first) went: spread over what the camera sees at `flows` */
  placed(land, seed, numbers, flows, count, at) {
    const own = GenShow.hash(seed, 0, 111);
    const free = numbers.map((n, k) => {
      const { x, y, span, spin } = at(flows[k]);
      // (these steps spread any few in a row well apart)
      const across = 0.14 + 0.68 * ((((own + n * 0.7549) % 1) + 1) % 1);
      const down = 0.14 + 0.66 * ((((own * 7 + n * 0.5698) % 1) + 1) % 1);
      const view = { land, x, y, span, spin };
      const spot = GenMaps.under(view, at.box, across * at.box.w, down * at.box.h);
      return { spot, near: this.named(land, spot, span * 0.14), right: across < 0.55, up: down > 0.4, n };
    });
    return free.slice(0, count + 1).map(({ spot, near, right, up, n }, k) => {
      // a name one before it has stays with that one
      const taken = near && free.slice(k + 1, k + 1 + count).some((other) => other.near === near);
      return this.site(land, near && !taken ? near : spot, { right, up, number: n });
    });
  },

  /* the place with a name nearest to a spot, or null */
  named(land, { x, y }, within) {
    let best = null;
    let least = within;
    for (const peak of land.peaks) {
      const far = Math.hypot(GenMaps.wrap(peak.x - x, land), GenMaps.wrap(peak.y - y, land));
      if (far < least) [best, least] = [peak, far];
    }
    return best;
  },

  /* What a callout says of a place; `right` / `up`: which way from it. */
  site(land, { x, y, name }, { right = true, up = true, number = 0, stays = false } = {}) {
    if (land.real) [x, y] = [clamp(x, 0.002, 0.998), clamp(y, 0.002, 0.998)];
    const h = GenMaps.height(land, x, y);
    const water = GenMaps.wet(land, x, y, h);
    const km = (v) => ((v - Math.floor(v)) * GenMaps.KM).toFixed(2).padStart(5, '0');
    return {
      x,
      y,
      h,
      right,
      up,
      stays,
      share: water ? 0 : clamp((h - land.sea) / (1 - land.sea), 0, 1),
      name: name || `SITE ${String((((Math.round(number) * 37) % 1000) + 1000) % 1000).padStart(3, '0')}`,
      height: water ? 'WATER' : `${GenMaps.metres(land, h)} M`,
      place: land.real ? Places.coordinates(land, x, y) : [`E ${km(x)}`, `N ${km(y)}`],
    };
  },

  /* The places of hunt `s.n`, in the order they come: the survey's target and others in its sector, none of their
     boxes over another (kept with the land). */
  sites(pen, map, s, size, count) {
    const { land, seed, spot, n } = s;
    const words = s.gen.callShow;
    const key = [seed, n, count, size, words, Math.round(map.w), Math.round(map.h), pen.t, s.slices].join();
    land.hunts ||= new Map();
    let list = land.hunts.get(key);
    if (list) return list;
    const short = Math.min(map.w, map.h);
    const hash = (salt) => GenShow.hash(seed, n, salt);
    // the sector as the camera sees it while they come
    let [cx, cy] = [spot.x + s.sector.x, spot.y + s.sector.y];
    if (land.real) {
      const [rx, ry] = [map.w, map.h].map((long) => Math.min(0.5, ((long / short) * s.wide) / 2));
      [cx, cy] = [clamp(cx, rx, 1 - rx), clamp(cy, ry, 1 - ry)];
    }
    const view = { land, x: cx, y: cy, span: s.wide, spin: 0 };
    const box = { x: 0, y: 0, w: s.slices ? short : map.w, h: s.slices ? short : map.h };
    const taken = [];
    list = [];
    const add = (at, options, must) => {
      const { x, y } = GenMaps.place({ ...view, map: '' }, box, at);
      for (let way = 0; way < 4; way++) {
        const right = way % 2 ? x > box.w / 2 : x <= box.w / 2;
        const up = way > 1 ? y <= box.h / 2 : y > box.h / 2;
        const site = this.site(land, at, { ...options, right, up });
        const own = this.box(pen, box, x, y, site, words, size);
        own.points = [x, y];
        const clear = (o) => {
          const apart = own.x > o.x + o.w || o.x > own.x + own.w || own.y > o.y + o.h || o.y > own.y + own.h;
          const over = ([px, py], b) =>
            px > b.x - pen.t && px < b.x + b.w + pen.t && py > b.y - pen.t && py < b.y + b.h + pen.t;
          return apart && !over(own.points, o) && !over(o.points, own);
        };
        if (!must && !taken.every(clear)) continue;
        taken.push(own);
        list.push(site);
        return;
      }
    };
    add(spot, { number: n, stays: true }, true);
    for (let k = 0; k < 160 && list.length < count; k++) {
      const [px, py] = [0.08 + 0.84 * hash(200 + k * 2), 0.1 + 0.8 * hash(201 + k * 2)];
      const free = GenMaps.under(view, box, px * box.w, py * box.h);
      const near = this.named(land, free, s.wide * 0.12);
      const known = near && list.some(({ name }) => name === near.name);
      const at = near && !known ? near : free;
      const where = GenMaps.place({ ...view, map: '' }, box, at);
      if (!where.inside) continue;
      add(at, { number: n * 9 + k }, k > 140);
    }
    // the one that stays comes anywhere in the row
    const [first] = list.splice(0, 1);
    list.splice(Math.floor(hash(112) * (list.length + 1)), 0, first);
    if (land.hunts.size > 100) land.hunts.clear();
    land.hunts.set(key, list);
    return list;
  },

  /* ── drawing ── */

  /* the lines of one: [text, size, on a block of the ink] each */
  lines(site, words, size) {
    const has = (word) => words.split('+').includes(word);
    if (size === 'little') return has('height') ? [[site.height, 1]] : [];
    const lines = [];
    if (has('name')) lines.push([site.name, 1, true]);
    if (has('height')) lines.push([site.height, size === 'full' ? 1.7 : 1.2]);
    if (has('place') && size === 'full') for (const line of site.place) lines.push([line, 1]);
    if (!lines.length && has('place')) lines.push([site.place[0], 0.9], [site.place[1], 0.9]);
    return lines;
  },

  /* its box, `k` × its size, for a point at x, y: up or down to one side, inside the map */
  box(pen, map, x, y, site, words, size, k = 1) {
    if (size === 'full') k *= this.BIGGER;
    const t = pen.t * k;
    const lines = this.lines(site, words, size);
    const w = Math.max(...lines.map(([text, big]) => pen.width(text, big * k)), t * 2) + t * 0.7;
    const h = lines.reduce((sum, [, big]) => sum + big * t * 1.02, 0) + t * (size === 'full' ? 0.75 : 0.2);
    const off = t * (size === 'full' ? 1.5 : 0.8);
    const left = site.right ? x + off : x - off - w;
    const top = site.up ? y - off - h * 0.6 : y + off - h * 0.4;
    const edge = t * 0.4;
    return {
      x: clamp(left, map.x + edge, Math.max(map.x + edge, map.x + map.w - w - edge)),
      y: clamp(top, map.y + edge, Math.max(map.y + edge, map.y + map.h - h - edge)),
      w,
      h: lines.length ? h : 0,
      lines,
    };
  },

  /* is it lit, `gone` beats after it began to leave? */
  leaving(pen, gone) {
    if (gone < 0) return true;
    return gone < this.LEAVING * Math.max(0.15, pen.strobing) && Math.floor(gone / 0.09) % 2 === 1;
  },

  paint(pen, map, s, list, over, size) {
    const { t, ctx } = pen;
    const { gen, state } = s;
    const { onCallFlicker, onCallDigits, onCallSize } = state.hits;
    const { punch } = gen;
    const since = (hit) => (hit ? hit[1] : 99);
    const grown = 1 + 0.5 * punch * Math.exp(-since(onCallSize) / 0.16) * (onCallSize ? 1 : 0);
    const mixed = since(onCallDigits) < 0.05 + 0.25 * punch;
    const blinking = since(onCallFlicker) < 0.05 + 0.25 * punch;
    const drawn = [];
    list.forEach(({ site, age, gone }, i) => {
      if (!pen.flash(age, 0.7) || !this.leaving(pen, gone)) return;
      // each at its own moment
      const beat = Math.floor(since(onCallFlicker) / 0.05);
      if (blinking && GenShow.hash(s.seed + i, beat + (onCallFlicker[0] % 997) * 16, 113) < 0.5) return;
      const dx = GenMaps.wrap(site.x - s.spot.x, s.land);
      const dy = GenMaps.wrap(site.y - s.spot.y, s.land);
      // (the land repeats: the copy the camera is over)
      const [ox, oy] = [s.raw.x - s.spot.x, s.raw.y - s.spot.y];
      const [ux, uy] = s.land.real
        ? [dx, dy]
        : [ox + GenMaps.wrap(dx - ox, s.land), oy + GenMaps.wrap(dy - oy, s.land)];
      if (s.slices && Math.max(Math.abs(ux - ox), Math.abs(uy - oy)) > s.raw.span / 2) return;
      const [x, y] = over(ux, uy, s.slices ? site.h : 0);
      if (x < map.x || x > map.x + map.w || y < map.y || y > map.y + map.h) return;
      const box = this.box(pen, map, x, y, site, gen.callShow, size, grown);
      this.mark(pen, x, y, size, age, site.stays);
      // one crowded out by an older one is only its mark (as the camera backs out, they come together)
      // (at their usual size; a hunt's were placed clear of each other)
      const own = this.box(pen, map, x, y, site, gen.callShow, size);
      const meets = (o) =>
        own.x < o.x + o.w && o.x < own.x + own.w && own.y < o.y + o.h && o.y < own.y + own.h;
      const crowded = !s.calls.left && drawn.some(meets);
      if (!box.h || crowded) return;
      drawn.push(own);
      const side = box.x + box.w / 2 > x ? box.x : box.x + box.w;
      const turn = clamp(y, box.y + t * 0.5, box.y + box.h - t * 0.5);
      if (size !== 'little') {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (side - x) * 0.6, turn);
        ctx.lineTo(side, turn);
        pen.outlined(0.09);
      }
      pen.back(box.x, box.y, box.w, box.h);
      const settled = clamp((age - 0.15) / 0.8, 0, 1); // the characters fall into place, from the left
      const hit = onCallDigits ? onCallDigits[0] : 0;
      let top = box.y;
      const k = grown * (size === 'full' ? this.BIGGER : 1);
      const big = t * k;
      box.lines.forEach(([text, tall, block], j) => {
        const shown = this.settling(text, mixed ? 0 : settled, s.seed + i * 7 + j, hit, state.uTime, block);
        if (block) {
          pen.fill(box.x, top, box.w, tall * big * 1.08);
          pen.text(shown, box.x + big * 0.35, top + big * 0.05, tall * k, pen.paper);
        } else {
          const colour = tall > 1.1 ? pen.accent : pen.ink;
          pen.text(shown, box.x + big * 0.35, top + big * 0.08, tall * k, colour);
        }
        top += tall * big * 1.02;
      });
      if (size !== 'full') return;
      // how high that is, between the lowest and the highest there is
      const room = { x: box.x + big * 0.35, y: top + big * 0.22, w: box.w - big * 0.7, h: big * 0.32 };
      pen.ladder(room, 12, Math.max(0.05, site.share) * Math.min(1, settled * 1.5), 0.8);
      pen.box(box.x, box.y, box.w, box.h, 0.08);
    });
  },

  /* the point itself: a ring closing on a dot */
  mark(pen, x, y, size, age, stays) {
    const { t, ctx } = pen;
    const r = t * (size === 'full' ? 0.62 : 0.4);
    const wide = r * (1 + 2.2 * (1 - GenShow.out(age / 0.8)));
    ctx.beginPath();
    ctx.arc(x, y, wide, 0, 2 * Math.PI);
    pen.outlined(0.1);
    pen.dot(x, y, r * 0.42, stays && age > 90 ? pen.accent : pen.ink);
  },

  /* `text` with the characters past `k` (0–1) of it still changing (only the numbers, unless it's a name) */
  settling(text, k, salt, hit, time, name) {
    if (k >= 1) return text;
    const tick = Math.floor(time * 20);
    return [...text]
      .map((c, i) => {
        if (c === ' ' || c === '.' || i < k * text.length) return c;
        const random = GenShow.hash(salt + hit * 31, tick * 41 + i, 114);
        if (/\d/.test(c)) return String(Math.floor(random * 10));
        return name ? String.fromCharCode(65 + Math.floor(random * 26)) : c;
      })
      .join('');
  },
};
