/* livethumbs.js: a small picture of each live source, for its row in the Library's list (as a clip has a thumbnail).
 *
 * Defines: LiveThumbs
 *
 * One is drawn when its row is first shown, once its recipe has been left alone for a moment, and kept in this
 * browser (LookStore, as the Live view's gallery) under the source's id until the recipe or the app changes. They're made
 * one at a time on a timer that stops when none is waiting, and never while the show plays or a render runs: a new
 * look can need a shader made. Until there is one, the row shows the ≋ mark. Bus 'thumb' tells the list.
 */
'use strict';

const LiveThumbs = {
  WIDTH: 96,
  HEIGHT: 54,
  SETTLE: 700, //     ms a recipe must stay the same before its picture is made (a slider being dragged)
  EVERY: 150, //      ms between tries
  GIVE_UP: 20000, //  ms of trying for one: its shader can't be made here, or its place can't be downloaded
  pictures: new Map(), // recipe id → { mark, url }
  waiting: new Map(), //  recipe id → { mark, since, tried }: `tried` ms spent trying
  gaveUp: new Map(), //   recipe id → the mark it was given up for
  timer: 0,
  kept: null, // the browser's records, by key, once read

  key(id) {
    return `source:${id}`;
  },

  /* what decides the picture: the app's version and the recipe, but not its name */
  mark(gen) {
    return `${Diagnostics.version()} ${JSON.stringify({ ...gen, name: '', id: '' })}`;
  },

  /* The picture there is for `gen` now ('' for none); a missing or old one is asked for. */
  url(gen) {
    const mark = this.mark(gen);
    const have = this.pictures.get(gen.id);
    if ((!have || have.mark !== mark) && this.gaveUp.get(gen.id) !== mark) {
      const asked = this.waiting.get(gen.id);
      if (!asked || asked.mark !== mark)
        this.waiting.set(gen.id, { mark, since: performance.now(), tried: 0 });
      this.wake();
    }
    return have ? have.url : '';
  },

  wake() {
    this.timer ||= setTimeout(() => this.next(), this.EVERY);
  },

  async next() {
    try {
      this.kept ||= new Map((await LookStore.all().catch(() => [])).map((record) => [record.key, record]));
      const busy = Clock.playing || Exporter.running || document.hidden;
      if (!busy) this.make();
    } finally {
      this.timer = 0;
      if (this.waiting.size) this.wake();
    }
  },

  /* the next one waiting: from the browser's records, or drawn (round and round, so a slow one holds up no other) */
  make() {
    const now = performance.now();
    const [id, asked] = [...this.waiting].find(([, one]) => now - one.since >= this.SETTLE) || [];
    if (!id) return;
    this.waiting.delete(id);
    const gen = Generators.find(Project.data, id);
    if (!gen || this.mark(gen) !== asked.mark) return; // (deleted, or changed since: its row asks again)
    const record = this.kept.get(this.key(id));
    if (record && record.mark === asked.mark) return this.show(id, asked.mark, record.picture);
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [this.WIDTH, this.HEIGHT];
    const live = Cameras.live;
    Cameras.live = true; // (shaders and lands are made in the background)
    let drawn = false;
    try {
      drawn = UI.drawLiveCard({ canvas, gen }, gen.style === 'bio' ? 6.4 : 3.1);
    } catch (error) {
      console.warn('No picture of a live source', error);
      asked.tried = Infinity;
    } finally {
      Cameras.live = live;
    }
    if (drawn) {
      canvas.toBlob((picture) => {
        if (!picture) return;
        const made = { key: this.key(id), mark: asked.mark, picture };
        this.kept.set(made.key, made);
        LookStore.put(made).catch(() => {}); // (storage full: drawn again next time)
        this.show(id, asked.mark, picture);
      });
      return;
    }
    asked.tried += this.EVERY;
    if (asked.tried < this.GIVE_UP) this.waiting.set(id, asked);
    else this.gaveUp.set(id, asked.mark);
  },

  show(id, mark, picture) {
    const old = this.pictures.get(id);
    if (old) URL.revokeObjectURL(old.url);
    this.pictures.set(id, { mark, url: URL.createObjectURL(picture) });
    Bus.emit('thumb', id);
  },

  /* its source was deleted (undo brings the row back, which asks again) */
  forget(id) {
    this.waiting.delete(id);
    if (this.kept) this.kept.delete(this.key(id));
    LookStore.remove(this.key(id)).catch(() => {});
  },
};
