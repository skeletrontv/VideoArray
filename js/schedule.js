/* schedule.js: what each cell shows at a given moment: one clip, or two blending into each other.
 *
 * Defines: Schedule, BLEND_MODES
 *
 * Schedule.at(cell, time) → { layers, upcoming } or null:
 *   layers:   [{ key, clip, time, speed, loop, frozen, alpha, blend }] (1 layer, or 2 during a transition:
 *             the outgoing clip first, then the incoming one with its alpha 0→1 and blend mode)
 *   upcoming: [{ key, clip, time }]: clips about to start, so the preview can have them loaded in time.
 * `key` names one stretch of one clip; the preview and export keep one player/decoder per key.
 * `time` counts from the clip's first frame.
 *
 * Two kinds of cell:
 *   Playlist: one clip on repeat, or a folder in order / shuffled (seeded, reshuffled on each pass), starting
 *   `offset` seconds in. Straight cuts.
 *   Swaps (project.swaps.on, or the cell's own setting): a random sequence of segments, each a clip from a pool
 *   (the cell's folder, or the whole library) entered at its start or a random point, at a random speed, held
 *   until it ends and/or for a random time, and blended into the next with a random blend mode.
 *
 * Everything comes from seeds stored in the project, so the preview, the export and a reloaded project all get
 * the same sequence. Change the project's swap seed ("Reroll") for a new one.
 */
'use strict';

/* name → [label, canvas globalCompositeOperation] */
const BLEND_MODES = {
  crossfade: ['Crossfade', 'source-over'],
  add: ['Add', 'lighter'],
  screen: ['Screen', 'screen'],
  multiply: ['Multiply', 'multiply'],
  difference: ['Difference', 'difference'],
  exclusion: ['Exclusion', 'exclusion'],
  overlay: ['Overlay', 'overlay'],
  'hard-light': ['Hard light', 'hard-light'],
  'color-dodge': ['Colour dodge', 'color-dodge'],
  'color-burn': ['Colour burn', 'color-burn'],
  luminosity: ['Luminosity', 'luminosity'],
  hue: ['Hue', 'hue'],
};

const Schedule = {
  MIN_CLIP: 0.05, // seconds: guards against zero-length clips stalling a playlist
  MIN_SEGMENT: 0.25, // seconds: the shortest a swap segment can last
  LOOKAHEAD: 4, // seconds: how early upcoming clips are announced
  cache: new Map(), // playlists: key → { clips, ends, total }
  swapCache: new Map(), // swap timelines: key → { segments, ... }
  mediaVersion: 0, //  bumped when clips are added or probed, which invalidates both caches

  mediaChanged() {
    this.mediaVersion++;
    this.cache.clear();
    this.swapCache.clear();
  },

  swapsOn(cell, project = Project.data) {
    return cell.swaps === 'on' || (cell.swaps !== 'off' && project.swaps.on);
  },

  at(cell, time, project = Project.data) {
    if (!cell.source) return null;
    return this.swapsOn(cell, project) ? this.swapAt(cell, time, project) : this.playlistAt(cell, time);
  },

  /* ── playlists ── */

  /* The playlist for one pass. `pass` only matters for shuffle. */
  pass(cell, pass) {
    const shuffle = cell.order === 'shuffle' && cell.source && cell.source.kind === 'folder';
    const key = `${this.mediaVersion}|${cell.source ? cell.source.kind + ':' + cell.source.id : ''}|${
      shuffle ? cell.seed + ':' + pass : 'seq'
    }`;
    let entry = this.cache.get(key);
    if (entry) return entry;

    let clips = Media.playlistFor(cell.source);
    if (shuffle) clips = shuffled(clips, cell.seed + pass * 7919);
    const ends = [];
    let total = 0;
    for (const clip of clips) {
      total += Math.max(this.MIN_CLIP, clip.duration);
      ends.push(total);
    }
    entry = { clips, ends, total };
    if (this.cache.size > 2000) this.cache.clear();
    this.cache.set(key, entry);
    return entry;
  },

  /* Length of one pass through the cell's playlist (the same for every pass, shuffled or not). */
  cycleLength(cell) {
    return this.pass(cell, 0).total;
  },

  playlistAt(cell, time) {
    const first = this.pass(cell, 0);
    if (!first.clips.length) return null;
    const position = time + (cell.offset || 0);
    const passIndex = Math.floor(position / first.total);
    const entry = this.pass(cell, passIndex);
    let local = position - passIndex * first.total;

    // binary search for the clip whose span holds `local`
    let low = 0;
    let high = entry.ends.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (entry.ends[mid] > local) high = mid;
      else low = mid + 1;
    }
    const clip = entry.clips[low];
    const clipStart = low ? entry.ends[low - 1] : 0;
    local = clamp(local - clipStart, 0, clip.duration);

    // a single clip just loops: one key for ever, so the preview loops it without reloading
    if (first.clips.length === 1) {
      return { layers: [this.layer(`loop:${clip.id}`, clip, local, 1, true)], upcoming: [] };
    }
    const nextPass = low + 1 < entry.clips.length ? passIndex : passIndex + 1;
    const nextIndex = low + 1 < entry.clips.length ? low + 1 : 0;
    const next = nextPass === passIndex ? entry.clips[nextIndex] : this.pass(cell, nextPass).clips[0];
    const untilNext = Math.max(this.MIN_CLIP, clip.duration) - local;
    return {
      layers: [this.layer(`${passIndex}:${low}`, clip, local, 1, false)],
      upcoming: untilNext < this.LOOKAHEAD ? [{ key: `${nextPass}:${nextIndex}`, clip: next, time: 0 }] : [],
    };
  },

  layer(key, clip, time, speed, loop) {
    return { key, clip, time, speed, loop, frozen: false, alpha: 1, blend: 'crossfade' };
  },

  /* ── swaps ── */

  /* The clips a swapping cell picks from. */
  swapPool(cell, settings) {
    if (settings.pool === 'library') {
      return [...Media.clips.values()]
        .filter((clip) => clip.status === 'ready')
        .sort((a, b) => a.id.localeCompare(b.id));
    }
    return Media.playlistFor(cell.source);
  },

  /* The cell's swap timeline, extended as far as `time` (segments are generated in order from time 0, so any
     moment can be looked up, and the same seeds always give the same timeline). */
  timeline(cell, time, project) {
    const settings = project.swaps;
    const key = `${this.mediaVersion}|${cell.source.kind}:${cell.source.id}|${cell.seed}|${JSON.stringify(settings)}`;
    let line = this.swapCache.get(key);
    if (!line) {
      const pool = this.swapPool(cell, settings);
      if (!pool.length) return null;
      line = {
        pool,
        settings,
        random: seededRandom((cell.seed ^ settings.seed) >>> 0),
        // "all cells at once": the swap times come from the shared seed, so every cell cuts together
        timing: seededRandom(settings.together ? settings.seed : (cell.seed ^ settings.seed) >>> 0),
        segments: [],
      };
      // a cell given a single clip starts on it; otherwise the first clip is random too
      const startClip = cell.source.kind === 'clip' ? Media.playlistFor(cell.source)[0] : null;
      this.addSegment(line, 0, startClip);
      if (this.swapCache.size > 500) this.swapCache.clear();
      this.swapCache.set(key, line);
    }
    while (line.segments[line.segments.length - 1].start <= time + this.LOOKAHEAD) {
      const last = line.segments[line.segments.length - 1];
      this.addSegment(line, last.end - last.fade, null, last.clip);
    }
    return line;
  },

  addSegment(line, start, clip, previous) {
    const { settings, pool, random, timing } = line;
    if (!clip) {
      clip = pool[Math.floor(random() * pool.length)];
      if (clip === previous && pool.length > 1) clip = pool[(pool.indexOf(clip) + 1) % pool.length];
    }
    const duration = Math.max(this.MIN_CLIP, clip.duration);
    const inPoint = settings.inPoint === 'random' ? random() * duration * 0.85 : 0;
    const low = Math.max(0.05, Math.min(settings.speedMin, settings.speedMax));
    const high = Math.max(0.05, settings.speedMin, settings.speedMax);
    const speed = low === high ? low : low + random() * (high - low);

    const untilEnd = (duration - inPoint) / speed;
    const randomLength = Math.max(
      this.MIN_SEGMENT,
      settings.every * (1 + settings.jitter * (2 * timing() - 1))
    );
    let length =
      settings.when === 'end'
        ? untilEnd
        : settings.when === 'random'
          ? randomLength
          : Math.min(untilEnd, randomLength);
    const transition = Math.max(0, settings.transition);
    length = Math.max(length, this.MIN_SEGMENT, transition * 2);

    const modes = settings.blends.filter((mode) => BLEND_MODES[mode]);
    const blend = modes.length ? modes[Math.floor(random() * modes.length)] : 'crossfade';
    line.segments.push({
      index: line.segments.length,
      clip,
      inPoint,
      speed,
      start,
      end: start + length,
      fade: Math.min(transition, length / 2), // how long this segment blends into the next
      blend, // how the NEXT segment blends in over this one
      loop: inPoint + length * speed > duration + 0.001, // plays past its end (random timing), so it wraps
    });
  },

  segmentLayer(segment, time, settings, outgoing) {
    const duration = Math.max(this.MIN_CLIP, segment.clip.duration);
    let local = time;
    let frozen = false;
    if (outgoing && settings.freeze) {
      local = Math.min(time, segment.end - segment.fade); // hold the frame where the transition began
      frozen = true;
    }
    let clipTime = segment.inPoint + Math.max(0, local - segment.start) * segment.speed;
    clipTime = segment.loop ? clipTime % duration : Math.min(clipTime, segment.clip.duration);
    const layer = this.layer(`s${segment.index}`, segment.clip, clipTime, segment.speed, segment.loop);
    layer.frozen = frozen;
    return layer;
  },

  swapAt(cell, time, project) {
    const position = Math.max(0, time + (cell.offset || 0));
    const line = this.timeline(cell, position, project);
    if (!line) return null;
    const segments = line.segments;

    // the last segment to have started
    let low = 0;
    let high = segments.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (segments[mid].start <= position) low = mid;
      else high = mid - 1;
    }
    const current = segments[low];
    const before = low > 0 ? segments[low - 1] : null;
    const layers = [];
    if (before && position < before.end && before.fade > 0) {
      // mid-transition: the previous segment underneath, this one blending in
      layers.push(this.segmentLayer(before, position, line.settings, true));
      const incoming = this.segmentLayer(current, position, line.settings, false);
      incoming.alpha = clamp((position - current.start) / before.fade, 0, 1);
      incoming.blend = before.blend;
      layers.push(incoming);
    } else {
      layers.push(this.segmentLayer(current, position, line.settings, false));
    }

    const upcoming = [];
    const next = segments[low + 1];
    if (next && next.start - position < this.LOOKAHEAD) {
      upcoming.push({ key: `s${next.index}`, clip: next.clip, time: next.inPoint });
    }
    return { layers, upcoming };
  },
};
