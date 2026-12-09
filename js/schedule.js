/* schedule.js: which clip each cell shows at a given moment, and how far into it.
 *
 * Defines: Schedule
 *
 * A cell plays a playlist (one clip, or a folder's clips in order or shuffled) on repeat, starting `offset`
 * seconds in. Everything is a pure function of (cell, time), so the preview can scrub anywhere and the export
 * renders exactly what the preview shows. Shuffle is seeded per cell and reshuffles on each pass through the
 * folder; the seed is stored with the cell, so the order survives a reload.
 */
'use strict';

const Schedule = {
  MIN_CLIP: 0.05, // seconds: guards against zero-length clips stalling a playlist
  cache: new Map(), // key → { clips, ends, total }
  mediaVersion: 0, //  bumped when clips are added or probed, which invalidates the cache

  mediaChanged() {
    this.mediaVersion++;
    this.cache.clear();
  },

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

  /* → { clip, time, next } or null. `time` counts from the clip's first frame; `next` is the clip after it. */
  at(cell, time) {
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

    const next =
      low + 1 < entry.clips.length ? entry.clips[low + 1] : this.pass(cell, passIndex + 1).clips[0] || clip;
    return { clip, time: local, next, untilNext: Math.max(this.MIN_CLIP, clip.duration) - local };
  },
};
