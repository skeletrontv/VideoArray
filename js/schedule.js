/* schedule.js: what each cell shows at a given moment: one clip, or two blending into each other.
 *
 * Defines: Schedule, BLEND_MODES
 *
 * Schedule.at(cell, time) → { layers, upcoming } or null:
 *   layers:   [{ key, clip, time, speed, loop, frozen, alpha, blend, overlay }], bottom first: 1 layer, or 2
 *             during a transition (the outgoing clip, then the incoming one with its alpha 0→1 and its blend),
 *             plus a transition clip on top (`overlay`) for the blend 'clip'
 *   upcoming: [{ key, clip, time, in }]: clips about to start (`in` seconds from now), so the preview can have
 *     them loaded in time.
 * `key` names one stretch of one clip; the preview and export keep one player/decoder per key.
 * `time` is a time in the clip's file, counted from its first frame (in points included: see Schedule.layer).
 *
 * Two kinds of cell:
 *   Playlist: one clip on repeat, or a folder in order / shuffled (seeded, reshuffled on each pass), starting
 *   `offset` seconds in. Straight cuts.
 *   Swaps (project.swaps.on, or the cell's own setting): a random sequence of segments, each a clip from a pool
 *   (the cell's folder, or the whole library) entered at its start, a random point or a lively one (moments.js),
 *   at a random speed, held until it ends and/or for a random time, and blended into the next with a random blend mode or TV transition
 *   (TRANSITIONS, drawn by transitions.js). The blend 'clip' cuts at the middle of the transition under a clip
 *   from the transition folder; that clip is a third layer with `overlay: true`, drawn with
 *   swaps.transitionBlend. With swaps.clipEffects the transition clip is an ordinary layer instead: it comes in
 *   over the outgoing clip with one of the other effects picked (segment.clipIn), plays on its own, and the next
 *   clip comes in over it with another (clipOut), each over the Length (at most half the clip).
 *
 * Wall clips (Matrix.wallMode): at() marks each layer showing a wall clip `wall: true`; a cell that isn't a matrix
 * group's lead (Matrix.follower) leaves the wall clips out of its pools and transition clips.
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
  /* A Show can have run for hours when a cell first needs its swaps, or a setting changes: those timelines start from a
     whole ERA before then rather than from 0. Cells with the same settings start from the same one (All cells at once). */
  ERA: 600, // seconds
  KEEP: 400, // segments of a Show's timeline kept behind the time it's at
  eras: new Map(), // the settings' part of a timeline's key → where its timelines start
  mediaVersion: 0, //  bumped when clips are added or probed, which invalidates both caches

  mediaChanged() {
    this.mediaVersion++;
    this.cache.clear();
    this.swapCache.clear();
    this.eras.clear();
  },

  /* Fill's Start: Synced with nothing but live sources to play: all such cells show the same at the same moment, so what they
     pick at random (a shuffled order, swaps) comes from one seed. Clips keep their own. */
  synced(cell) {
    return !!cell.synced && !!cell.source && this.allLive(cell);
  },
  /* nothing but live sources to play */
  allLive(cell) {
    const key = `synced|${cell.source.kind}:${cell.source.id}`;
    let live = this.cache.get(key);
    if (live === undefined) {
      const clips = Media.playlistFor(cell.source);
      live = clips.length > 0 && clips.every((clip) => clip.live && !clip.camera);
      this.cache.set(key, live);
    }
    return live;
  },
  seedOf(cell) {
    return this.synced(cell) ? 0 : cell.seed;
  },

  swapsOn(cell, project = Project.data) {
    return cell.swaps === 'on' || (cell.swaps !== 'off' && project.swaps.on);
  },

  /* What a cell shows at `time` → { layers, upcoming } (see the top of this file), or null for an empty cell
     or an image cell. In loop mode, near time 0 the cell's state at time + duration blends into its state at
     `time` (see loopBlend). */
  at(cell, time, project = Project.data) {
    const state = this.stateAt(cell, time, project);
    // wall clips mode: mark the layers showing a wall clip (Compositor.cells spreads a group lead's over the group)
    if (state && Matrix.wallMode(project))
      for (const layer of state.layers) layer.wall = Media.isWall(layer.clip, project);
    return state;
  },

  /* a live source from a folder draws itself at the composition time: its layers carry `now` (Generators.picture) */
  liveNow(state, moment) {
    if (!state || !state.layers.some((layer) => layer.clip.live)) return state;
    return {
      ...state,
      layers: state.layers.map((layer) => (layer.clip.live ? { ...layer, now: moment } : layer)),
    };
  },

  /* A live input has no beats to list ahead, so swaps couldn't land on them. Cells that swap every so many beats and play
     nothing but live sources (which go by the composition time, whatever the schedule's) are scheduled in heard beats
     instead, BEAT seconds each: they swap on the beats as they come, and stay as they are when the music stops. */
  BEAT: 0.5,
  heard(cell, project) {
    return project.swaps.when === 'beats' && Sound.liveBeats(project) && this.allLive(cell);
  },
  heardTime(project, time) {
    return Generators.flowAt(project, time, Sound.lastBeat(project, time)) * this.BEAT;
  },

  stateAt(cell, time, project) {
    // image cells and live sources draw themselves: see Logos.drawCell, Generators.drawCell
    if (!cell.source || Logos.isImageSource(cell.source) || Generators.isSource(cell.source)) return null;
    const skip = Matrix.follower(project, cell) ? Media.wallIds(project) : null; // not a lead: no wall clips
    const plain = (moment) =>
      this.liveNow(
        this.swapsOn(cell, project)
          ? this.swapAt(cell, this.heard(cell, project) ? this.heardTime(project, moment) : moment, project)
          : this.playlistAt(cell, moment, skip),
        moment
      );
    const blend = this.loopBlend(cell, project);
    if (!blend || time < 0) return plain(time);
    if (time >= blend.length) {
      const state = plain(time);
      if (!state || time < project.exportDuration - this.LOOKAHEAD) return state;
      // nearly at the end: get the start's clips loaded for the loop point
      const atStart = this.stateAt(cell, 0, project);
      const known = new Set(state.layers.map((layer) => layer.key));
      const extra = atStart.layers.filter((layer) => !known.has(layer.key));
      return {
        layers: state.layers,
        upcoming: [
          ...state.upcoming,
          ...extra.map(({ key, clip, time: at }) => ({
            key,
            clip,
            time: at,
            in: project.exportDuration - time,
          })),
        ],
      };
    }

    // the loop point: blend from where the cell would carry on after the end into where it starts
    const tail = plain(time + project.exportDuration);
    const head = plain(time);
    if (!tail || !head) return head;
    const amount = clamp(time / blend.length, 0, 1);
    const tailKeys = new Set(tail.layers.map((layer) => layer.key));
    const headLayers = head.layers.map((layer, index) => ({
      ...layer,
      // the same stretch of clip at two different times needs two players
      key: tailKeys.has(layer.key) ? `w${layer.key}` : layer.key,
      alpha: layer.alpha * amount,
      blend: index === 0 ? blend.mode : layer.blend,
    }));
    return { layers: [...tail.layers, ...headLayers], upcoming: head.upcoming };
  },

  /* ── loop mode ──
     A render of duration D loops if its first frame follows on from its last. Each cell's first `length`
     seconds blend from what it would show just after D (time + D) into what it shows from 0, so at frame 0
     the picture is exactly the one that follows frame D − 1. Cells need no blend when they repeat exactly
     within D (a 3 s clip in a 30 s render). Swapping cells are generated so nothing new starts close to D,
     and the loop point is blended like one more swap (its length is the swap blend; 0 = a cut, as elsewhere).
     → { length, mode } or null */
  loopBlend(cell, project) {
    const loop = project.loop;
    const duration = project.exportDuration;
    if (!looping(project) || !(duration > 0)) return null;
    if (this.swapsOn(cell, project)) {
      const line = this.timeline(cell, 0, project);
      const last = line && line.segments[line.segments.length - 1];
      const length = Math.min(project.swaps.transition, duration / 2);
      // (a transition clip needs its own layer, which the loop point doesn't have: crossfade instead)
      return last && length > 0 ? { length, mode: last.blend === 'clip' ? 'crossfade' : last.blend } : null;
    }
    const skip = Matrix.follower(project, cell) ? Media.wallIds(project) : null;
    if (this.repeatsWithin(cell, duration, project.fps, skip)) return null;
    const length = Math.min(loop.blend, duration / 2);
    return length > 0 ? { length, mode: 'crossfade' } : null;
  },

  /* True when the cell shows exactly the same thing at t and t + duration (to within half a frame). */
  repeatsWithin(cell, duration, fps, skip = null) {
    const clips = this.pass(cell, 0, skip).clips;
    if (!clips.length) return false;
    if (clips.some((clip) => clip.live && !clip.camera)) return false; // (a live source goes by the time)
    if (clips.length > 1 && cell.order === 'shuffle' && ['folder', 'bin'].includes(cell.source.kind))
      return false;
    const period = this.cycleLength(cell, skip);
    const cycles = Math.round(duration / period);
    return cycles >= 1 && Math.abs(duration - cycles * period) < 0.5 / fps;
  },

  /* ── playlists ── */

  /* The playlist for one pass. `pass` only matters for shuffle; `skip`: the wall clips to leave out (a Set from
     Media.wallIds, for a Matrix.follower), or null. */
  pass(cell, pass, skip = null) {
    const shuffle = cell.order === 'shuffle' && cell.source && ['folder', 'bin'].includes(cell.source.kind);
    const wall = skip;
    const key = `${this.mediaVersion}|${cell.source ? cell.source.kind + ':' + cell.source.id : ''}|${
      shuffle ? this.seedOf(cell) + ':' + pass : 'seq'
    }${wall ? `|w${wall.key}` : ''}`;
    let entry = this.cache.get(key);
    if (entry) return entry;

    let clips = Media.playlistFor(cell.source);
    if (wall) clips = clips.filter((clip) => !wall.has(clip.id));
    if (shuffle) clips = shuffled(clips, this.seedOf(cell) + pass * 7919);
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
  cycleLength(cell, skip = null) {
    return this.pass(cell, 0, skip).total;
  },

  /* A playlist cell: the clip playing at `time` (one clip on repeat, or a folder pass after pass), and the
     next one once it's near. */
  playlistAt(cell, time, skip = null) {
    const first = this.pass(cell, 0, skip);
    if (!first.clips.length) return null;
    const position = time + (cell.offset || 0);
    const passIndex = Math.floor(position / first.total);
    const entry = this.pass(cell, passIndex, skip);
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
    const next = nextPass === passIndex ? entry.clips[nextIndex] : this.pass(cell, nextPass, skip).clips[0];
    const untilNext = Math.max(this.MIN_CLIP, clip.duration) - local;
    return {
      layers: [this.layer(`${passIndex}:${low}`, clip, local, 1, false)],
      upcoming:
        untilNext < this.LOOKAHEAD
          ? [{ key: `${nextPass}:${nextIndex}`, clip: next, time: next.inPoint || 0, in: untilNext }]
          : [],
    };
  },

  /* `time` counts from the clip's in point (Media.trimmed); the layer's time counts from the file's first frame */
  /* A layer showing `clip` at `time` seconds into its playable part. The in point is added here, so a layer's
     time is always a time in the file. */
  layer(key, clip, time, speed, loop) {
    return {
      key,
      clip,
      time: time + (clip.inPoint || 0),
      speed,
      loop,
      frozen: false,
      alpha: 1,
      blend: 'crossfade',
    };
  },

  /* ── swaps ── */

  /* The clips a swapping cell picks from. */
  swapPool(cell, settings) {
    if (settings.pool === 'library') {
      const from = Media.transitionSource(settings.transitionFolder); // transition clips are never content
      const own = new Set(from && from.kind === 'bin' ? Media.binClipIds(from.id) : []);
      return [...Media.clips.values()]
        .filter(
          (clip) =>
            clip.status === 'ready' && clip.folderId !== settings.transitionFolder && !own.has(clip.id)
        )
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((clip) => Media.trimmed(clip));
    }
    if (settings.pool === 'favourites') return Media.favourites();
    return Media.playlistFor(cell.source);
  },

  /* what swaps land on: `sync` (Sound.syncTimes' name) or null, and whether they go by the beats at all */
  syncOf(settings) {
    const sync = settings.sync && settings.sync !== 'off' ? settings.sync : null;
    return { sync, beats: settings.when === 'beats' || !!sync };
  },

  /* All the settings a swap timeline depends on, as text: part of its key. Inside inFrame (one frame of
     the preview, in which nothing can change) it's put together once for all cells. */
  rules(project) {
    const known = this.frameRules && this.frameRules.get(project);
    if (known) return known;
    const settings = project.swaps;
    const rules = `${showing(project) ? 'show|' : ''}${JSON.stringify(
      settings,
      (name, value) => (name === 'pixelsort' ? undefined : value) // how it draws, not when cells swap
    )}|${this.syncOf(settings).beats ? `${Sound.version}|${JSON.stringify(project.audio)}` : ''}|${
      settings.inPoint === 'lively' ? `m${Moments.version}` : ''
    }`;
    if (this.frameRules) this.frameRules.set(project, rules);
    return rules;
  },
  frameRules: null, // Map (project → rules) within a frame
  inFrame(fn) {
    this.frameRules = new Map();
    try {
      return fn();
    } finally {
      this.frameRules = null;
    }
  },

  /* The cell's swap timeline, extended as far as `time` (segments are generated in order from time 0, so any
     moment can be looked up, and the same seeds always give the same timeline). */
  timeline(cell, time, project) {
    const settings = project.swaps;
    // (swaps to clips from the whole library or the favourites stay each cell's own)
    const seed = ['library', 'favourites'].includes(settings.pool) ? cell.seed : this.seedOf(cell);
    const loop = looping(project) ? project.exportDuration : 0;
    const { sync, beats } = this.syncOf(settings);
    const wall = Matrix.follower(project, cell) ? Media.wallIds(project) : null; // leave wall clips to the lead
    const show = showing(project);
    const rules = this.rules(project);
    const heard = this.heard(cell, project);
    const key = `${heard ? 'heard|' : ''}${wall ? `w${wall.key}|` : ''}${this.mediaVersion}|${cell.source.kind}:${cell.source.id}|${seed}|${loop}|${rules}`;
    let line = this.swapCache.get(key);
    let base = 0;
    if (show) {
      if (this.eras.size > 200) this.eras.clear();
      base = this.eras.get(rules);
      if (base === undefined || time < base)
        this.eras.set(rules, (base = Math.floor(time / this.ERA) * this.ERA));
      if (line && time < line.from) line = null; // (back to before what's kept)
    }
    if (!line) {
      let pool = this.swapPool(cell, settings);
      if (wall) pool = pool.filter((clip) => !wall.has(clip.id));
      if (!pool.length) return null;
      line = {
        pool,
        settings,
        from: base,
        heard,
        count: 0,
        random: seededRandom((seed ^ settings.seed ^ base) >>> 0),
        effectRandom: seededRandom((seed ^ settings.seed ^ base ^ 0x2545f491) >>> 0), // swaps.clipEffects' picks
        // "all cells at once": the swap times come from the shared seed, so every cell cuts together
        timing: seededRandom(((settings.together ? 0 : seed) ^ settings.seed ^ base) >>> 0),
        segments: [],
        // the beats (or hits) swaps count or land on: Sound.syncTimes
        beats: null,
        horizon: null, // how far they're listed (Sound.horizon)
        snap: !!sync && settings.when !== 'beats', // other timings: each swap moves to the nearest of them
        transitionPool: Media.playlistFor(Media.transitionSource(settings.transitionFolder)).filter(
          (clip) => !wall || !wall.has(clip.id)
        ),
        // loop mode: the last segment runs from before the end to past it, with no swap near the loop point
        loopAt: loop || null,
        loopEnd: loop ? loop + Math.min(Math.max(0, settings.transition), loop / 2) : null,
      };
      if (this.swapCache.size > 500) this.swapCache.clear();
      this.swapCache.set(key, line);
    }
    if (beats && !heard && Sound.tempoOn(project) && line.horizon !== Sound.horizon(project)) {
      line.horizon = Sound.horizon(project);
      line.beats = Sound.syncTimes(project, sync || 'beat', settings.syncSteps);
    }
    if (!line.segments.length) {
      // a cell given a single clip starts on it; otherwise the first clip is random too
      const startClip = cell.source.kind === 'clip' ? Media.playlistFor(cell.source)[0] : null;
      this.addSegment(line, base, startClip);
    }
    while (line.segments[line.segments.length - 1].start <= time + this.LOOKAHEAD) {
      const last = line.segments[line.segments.length - 1];
      if (last.final) break;
      this.addSegment(line, last.end - last.fade, null, last.clip, last.fade);
      if (show && line.segments.length > this.KEEP * 2) {
        line.segments.splice(0, this.KEEP);
        line.from = line.segments[1].start; // (the first one kept is there for the transition out of it)
      }
    }
    return line;
  },

  /* Add the next segment of a swap timeline, starting at `start`: its clip (`clip`, or one from the pool that
     isn't `previous`), in point, speed, length, and how the segment after it blends in. `previousFade`: how long
     the last segment takes to blend into this one.
     Keep the random() and timing() calls in this order: a saved project's swaps are whatever they draw, so
     reordering them would change every existing composition. */
  addSegment(line, start, clip, previous, previousFade = 0) {
    const { settings, pool, random, timing } = line;
    if (!clip) {
      clip = pool[Math.floor(random() * pool.length)];
      if (clip === previous && pool.length > 1) clip = pool[(pool.indexOf(clip) + 1) % pool.length];
    }
    const duration = Math.max(this.MIN_CLIP, clip.duration);
    const lively = settings.inPoint === 'lively';
    // drawn here, as it always was (Lively moment draws the same number, then weights it: moments.js)
    const pick = settings.inPoint === 'random' || lively ? random() : 0;
    const low = Math.max(0.05, Math.min(settings.speedMin, settings.speedMax));
    const high = Math.max(0.05, settings.speedMin, settings.speedMax);
    const speed = low === high ? low : low + random() * (high - low);
    let inPoint = pick * duration * 0.85;
    if (lively) {
      // a lively start leaves at least Every (and the blend out) of the clip to play at this speed; a clip
      // shorter than that starts at its beginning. The score window is about one segment's worth of clip.
      const every = Math.max(0, settings.every);
      const needed = (every + Math.max(0, settings.transition)) * speed;
      const window = clamp((every || 2) * speed, 0.5, 6);
      inPoint = Moments.inPoint(clip, pick, Math.max(0, duration - needed), window);
    }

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
          : settings.when === 'beats'
            ? this.beatLength(line, start, timing)
            : Math.min(untilEnd, randomLength);
    const transition = Math.max(0, settings.transition);
    // long enough for the transition coming in (a transition clip can be longer) and the one going out
    length = Math.max(
      length,
      this.MIN_SEGMENT,
      transition * 2,
      previousFade + Math.max(transition, this.MIN_SEGMENT)
    );
    if (line.snap) length = this.snapLength(line, start, length, transition, previousFade);

    let final = false;
    if (line.loopAt) {
      // don't start a segment too close to the loop point: stretch this one across it instead
      const margin = Math.max(this.MIN_SEGMENT, transition, Math.min(settings.every, 2));
      if (start + length >= line.loopAt - margin) {
        length = line.loopEnd - start;
        final = true;
      }
    }

    const modes = settings.blends.filter(
      (mode) => BLEND_MODES[mode] || TRANSITIONS[mode] || (mode === 'clip' && line.transitionPool.length)
    );
    const blend = modes.length ? modes[Math.floor(random() * modes.length)] : 'crossfade';
    // no transition effects at all: a plain cut (no random call, so the other rolls stay as they were)
    let fade = settings.blends.length ? Math.min(transition, length / 2) : 0;
    let overlayClip = null;
    if (blend === 'clip') {
      // the transition lasts as long as its clip (up to 4 s, and half this segment)
      overlayClip = line.transitionPool[Math.floor(random() * line.transitionPool.length)];
      fade = Math.min(Math.max(overlayClip.duration, this.MIN_SEGMENT), 4, length / 2);
    }
    // swaps.clipEffects: the transition clip comes in over the outgoing clip with one of the other effects and
    // goes out to the next with another. Picked from a stream of their own, so the rest of the timeline (and
    // every project without the setting) rolls as before
    let clipIn = null;
    let clipOut = null;
    if (blend === 'clip' && settings.clipEffects) {
      const others = modes.filter((mode) => mode !== 'clip');
      const pick = () =>
        others.length ? others[Math.floor(line.effectRandom() * others.length)] : 'crossfade';
      clipIn = pick();
      clipOut = pick();
    }
    line.segments.push({
      index: line.count++,
      clip,
      inPoint,
      speed,
      start,
      end: start + length,
      fade, // how long this segment blends into the next
      blend, // how the NEXT segment blends in over this one
      overlayClip, // blend 'clip': the transition clip played over the cut
      clipIn, // swaps.clipEffects: how the transition clip comes in, and how the next clip comes in over it
      clipOut,
      loop: inPoint + length * speed > duration + 0.001, // plays past its end (random timing), so it wraps
      final, // loop mode: the segment that crosses the loop point
    });
  },

  /* swaps on the beat: from `start`, run to the beat `everyBeats` beats ahead, so the transition is centred on
     it. Without a track, every 0.5 s × everyBeats (a 120 BPM guess). */
  beatLength(line, start, timing) {
    const settings = line.settings;
    let count = Math.max(1, Math.round(settings.everyBeats));
    const roll = timing();
    if (roll < settings.jitter / 2) count = Math.max(1, Math.round(count / 2));
    else if (roll > 1 - settings.jitter / 2) count *= 2;
    const half = Math.max(0, settings.transition) / 2;
    if (line.heard)
      return (Math.ceil((start + half * 2 + 0.05) / this.BEAT) + count - 1) * this.BEAT + half - start;
    const beats = line.beats;
    if (!beats || !beats.length) return count * 0.5;
    // the first beat clearly after this segment's own transition in
    let low = 0;
    let high = beats.length;
    const after = start + half * 2 + 0.05;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (beats[mid] < after) low = mid + 1;
      else high = mid;
    }
    const index = low + count - 1;
    if (index >= beats.length) return count * 0.5;
    return beats[index] + half - start;
  },

  /* Sync (swaps.sync, with Every / When the clip ends): the swap moves to the beat or hit nearest where it
     would have been, never so early that the segment is shorter than its transitions need. Draws no random
     numbers, so the rest of the timeline rolls as before. */
  snapLength(line, start, length, transition, previousFade) {
    const beats = line.beats;
    if (!beats || !beats.length) return length;
    const half = transition / 2;
    const shortest = Math.max(
      this.MIN_SEGMENT,
      transition * 2,
      previousFade + Math.max(transition, this.MIN_SEGMENT)
    );
    const earliest = start + shortest - half; // the transition is centred on the beat
    const want = start + length - half;
    let index = Sound.beatBefore(beats, want);
    if (index < 0 || beats[index] < earliest) index++;
    while (index < beats.length && beats[index] < earliest) index++;
    if (index >= beats.length) return length;
    // the one after may be nearer
    if (index + 1 < beats.length && beats[index] < want && beats[index + 1] - want < want - beats[index])
      index++;
    return beats[index] + half - start;
  },

  /* The layer a swap segment shows at `time`. With Freeze on, an outgoing segment holds the frame its
     transition began on. */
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

  /* A swap cell: the segment playing at `time`, and during a transition the next one blending in over it
     (with its transition clip on top for the blend 'clip'). */
  swapAt(cell, time, project) {
    // (in loop mode the timeline is built around the render's own start and end, so no offset)
    const offset = looping(project) ? 0 : cell.offset || 0;
    const position = Math.max(0, time + offset);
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
    if (before && position < before.end && before.fade > 0 && before.clipIn) {
      // a transition clip brought in and out with effects (swaps.clipEffects): it comes in over the outgoing
      // clip, plays on its own, and the incoming clip comes in over it, each over a Length (at most half of it)
      const elapsed = position - current.start;
      const edge = this.clipEdge(before, line.settings);
      const clip = this.overlayLayer(before, elapsed, line.settings);
      clip.overlay = false;
      if (elapsed < edge) {
        layers.push(this.segmentLayer(before, position, line.settings, true));
        clip.alpha = clamp(elapsed / edge, 0, 1);
        clip.blend = before.clipIn;
        layers.push(clip);
      } else if (elapsed < before.fade - edge) {
        clip.alpha = 1;
        clip.blend = 'crossfade';
        layers.push(clip);
      } else {
        clip.alpha = 1;
        clip.blend = 'crossfade';
        layers.push(clip);
        const incoming = this.segmentLayer(current, position, line.settings, false);
        incoming.alpha = clamp((elapsed - (before.fade - edge)) / edge, 0, 1);
        incoming.blend = before.clipOut;
        layers.push(incoming);
      }
    } else if (before && position < before.end && before.fade > 0) {
      // mid-transition: the previous segment underneath, this one blending in
      layers.push(this.segmentLayer(before, position, line.settings, true));
      const incoming = this.segmentLayer(current, position, line.settings, false);
      incoming.alpha = clamp((position - current.start) / before.fade, 0, 1);
      incoming.blend = before.blend;
      layers.push(incoming);
      if (before.overlayClip) layers.push(this.overlayLayer(before, position - current.start, line.settings));
    } else {
      layers.push(this.segmentLayer(current, position, line.settings, false));
    }

    const upcoming = [];
    if (before && before.clipIn && position < before.end) {
      // the incoming clip is hidden behind the transition clip until it comes in over it: have it ready then
      const edge = this.clipEdge(before, line.settings);
      const shows = before.fade - edge - (position - current.start);
      if (shows > 0) {
        const layer = this.segmentLayer(current, current.start + before.fade - edge, line.settings, false);
        upcoming.push({ key: layer.key, clip: current.clip, time: layer.time, in: shows });
      }
    }
    const next = segments[low + 1];
    if (next && next.start - position < this.LOOKAHEAD) {
      upcoming.push({
        key: `s${next.index}`,
        clip: next.clip,
        time: next.inPoint + (next.clip.inPoint || 0),
        in: next.start - position,
      });
      if (current.overlayClip)
        upcoming.push({
          key: `t${current.index}`,
          clip: current.overlayClip,
          time: 0,
          in: next.start - position,
        });
    }
    return { layers, upcoming };
  },

  /* The latest swap at or before `time` → { index, time } (the moment the new clip started coming in), or null
     before the first swap or for a cell that doesn't swap. Used by logos timed to swaps. */
  lastSwap(cell, time, project = Project.data) {
    if (!cell.source || Logos.isImageSource(cell.source) || Generators.isSource(cell.source)) return null;
    if (!this.swapsOn(cell, project)) return null;
    const offset = looping(project) ? 0 : cell.offset || 0;
    const position = Math.max(0, time + offset);
    const line = this.timeline(cell, position, project);
    if (!line) return null;
    const found = line.segments.findLast((segment) => segment.start <= position && segment.index > 0);
    return found ? { index: found.index, time: found.start - offset } : null;
  },

  /* swaps.clipEffects: how long a transition clip takes to come in, and the next clip to come in over it */
  clipEdge(segment, settings) {
    return Math.max(0.001, Math.min(Math.max(settings.transition, this.MIN_SEGMENT), segment.fade / 2));
  },

  /* the transition clip over the cut from `segment` to the next, `elapsed` seconds into the transition */
  /* The transition clip played over a cut (the blend 'clip'), drawn on top with swaps.transitionBlend. */
  overlayLayer(segment, elapsed, settings) {
    const clip = segment.overlayClip;
    const time = clamp(elapsed, 0, Math.max(0, clip.duration - 0.001));
    const layer = this.layer(`t${segment.index}`, clip, time, 1, false);
    layer.blend = BLEND_MODES[settings.transitionBlend] ? settings.transitionBlend : 'screen';
    layer.overlay = true;
    layer.transition = true; // (still so where swaps.clipEffects makes it an ordinary layer)
    return layer;
  },
};
