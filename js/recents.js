/* recents.js: the projects worked on before, kept whole in this browser, so starting or opening another one never
 * loses the one before it.
 *
 * Defines: RecentStore, Recents
 *
 * The project being worked on is Project's (core.js, localStorage). Whenever another takes its place (New, the launch
 * window's X, Open, a recent one), Recents.keep() first puts it here. A record:
 *   { key: Project.data.id, name, json, at (ms), thumb (a small JPEG's data URL, or ''), file }
 * file: { name, size, handle } of the .zip or .json it was opened from or saved to, or none. What opens is always
 * `json`, the project as it was left, so a file that has moved, or that Chrome may not read, costs its clips at most.
 */
'use strict';

const RecentStore = new BrowserStore('videoarray-recent', 'projects');

const Recents = {
  KEY: 'videoarray.last', // of the project in the browser now: { id, at, thumb }
  MOST: 50, //               the longest untouched go beyond this
  NAME: 'VideoArrayProject', // of a project given none

  init() {
    // when it was last worked on, and its picture: noted as the page goes, or is put behind another
    window.addEventListener('pagehide', () => this.note());
    document.addEventListener('visibilitychange', () => document.hidden && this.note());
  },

  /* The project now, as last noted. Not while the launch window is up: nothing is being worked on then. */
  last() {
    const last = Saved.read(this.KEY);
    return last && last.id === Project.data.id ? last : { id: Project.data.id, at: 0, thumb: '' };
  },
  note() {
    if (UI.launching()) return this.last();
    const now = { id: Project.data.id, at: Date.now(), thumb: this.picture() || this.last().thumb };
    Saved.write(this.KEY, now);
    return now;
  },

  /* the preview, small → a data URL, or '' when there's nothing to see (clips not back yet, or it's covered) */
  picture() {
    const from = Preview.canvas;
    if (!from || from.width < 2 || from.height < 2 || Preview.suspended || Preview.covered()) return '';
    const canvas = document.createElement('canvas');
    canvas.height = 144;
    canvas.width = clamp(Math.round((144 * from.width) / from.height), 32, 512);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(from, 0, 0, canvas.width, canvas.height);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const seen = data.some((value, i) => i % 4 < 3 && value > 24);
    return seen ? canvas.toDataURL('image/jpeg', 0.75) : '';
  },

  /* Nothing has been done in it and it has no name of its own: not worth keeping, or continuing. */
  untouched(project = Project.data) {
    if (project.name && !new RegExp(`^${this.NAME}( \\d+)?$`).test(project.name)) return false;
    const skip = new Set(['id', 'name', 'seed', 'dateText']); // (different in every new one)
    const text = (data) => JSON.stringify(data, (key, value) => (skip.has(key) ? undefined : value));
    return text(project) === text(Project.normalise(Project.defaults()));
  },

  title({ name, file } = Project.data) {
    return name || (file && file.name.replace(/\.(zip|json)$/i, '')) || this.NAME;
  },

  /* VideoArrayProject, or with the next number where there are some already */
  async freeName() {
    const names = new Set((await this.list()).map((record) => record.name));
    if (!this.untouched()) names.add(Project.data.name);
    let name = this.NAME;
    for (let n = 2; names.has(name); n++) name = `${this.NAME} ${n}`;
    return name;
  },

  /* the ones before the project now, the latest first */
  async list() {
    const records = await RecentStore.all().catch(() => []);
    return records
      .filter((record) => record.key !== Project.data.id && record.json)
      .sort((a, b) => b.at - a.at);
  },

  /* Put the project now among them. → false when the browser couldn't (its storage is full, or blocked) */
  async keep() {
    if (this.untouched()) return true;
    const { id, name } = Project.data;
    const { at, thumb } = this.note();
    const json = JSON.stringify(Project.data);
    try {
      const before = await RecentStore.get(id);
      await RecentStore.put({ ...before, key: id, name, json, at: at || Date.now(), thumb });
    } catch (error) {
      console.warn('Could not keep the project in Recent', error);
      return false;
    }
    const older = (await this.list()).slice(this.MOST).map((record) => record.key);
    if (older.length) RecentStore.remove(older).catch(() => {});
    return true;
  },

  /* keep(), or the user's word that it may go → may another project take its place? */
  async makeWay() {
    if (await this.keep()) return true;
    return confirm(
      `This browser has no room to keep "${this.title()}" in Recent, so it would be lost. Cancel and use File › Save first, or go on without it?`
    );
  },

  /* The project now came from, or was saved to, this file. */
  async attach(file, handle = null) {
    const { id, name } = Project.data;
    try {
      const before = await RecentStore.get(id);
      await RecentStore.put({
        name,
        json: JSON.stringify(Project.data),
        at: Date.now(),
        thumb: '',
        ...before,
        key: id,
        file: { name: file.name, size: file.size, handle },
      });
    } catch (error) {
      console.warn('Could not note the file in Recent', error);
    }
  },

  /* Start a new one. → false when the user would rather keep what's there */
  async startNew(name = '') {
    if (!(await this.makeWay())) return false;
    const title = name.trim().slice(0, 60) || (await this.freeName());
    Project.replace({ ...Project.defaults(), name: title });
    Project.save();
    return true;
  },

  /* Open one of them, as it was left. → what couldn't be brought back, in words ('' for all of it), or null when it
     wasn't opened. Called from a click, so Chrome can be asked for its files. */
  async open(key) {
    const record = await RecentStore.get(key);
    if (!record) return null;
    const project = JSON.parse(record.json);
    if (!(await this.makeWay())) return null;
    Project.replace(project);
    Project.save();
    Saved.write(this.KEY, { id: record.key, at: record.at, thumb: record.thumb });
    return this.bringClips(record.file);
  },

  /* The clips the project now lacks: from the zip it came in, then from the folders Chrome wants asking for. */
  async bringClips(file) {
    await Library.restored;
    let problem = '';
    if (file && file.handle && /\.zip$/i.test(file.name) && Bundle.missing().length)
      problem = await this.bringZip(file);
    if (Library.waitingFolders.length && Bundle.missing().length) await Library.reconnect();
    return Bundle.missing().length ? problem : '';
  },

  async bringZip({ name, handle }) {
    const record = { key: `bundle:${name}`, kind: 'bundle', name, handle, added: Date.now() };
    let problem;
    try {
      if ((await handle.requestPermission({ mode: 'read' })) === 'granted') {
        await Bundle.reconnect(handle);
        await FolderStore.put(record).catch(() => {});
        return '';
      }
      problem = `Chrome wasn't allowed to read ${name}: its clips are missing. Reconnect is in the Library`;
    } catch (error) {
      const gone = error && error.name === 'NotFoundError';
      record.problem = errorText(error);
      problem = `${name} ${gone ? "isn't where it was" : "can't be read"}: its clips are missing. File › Open finds it again`;
    }
    // the Library's Reconnect line has it from here
    if (!Library.waitingFolders.some((other) => other.key === record.key))
      Library.waitingFolders.push(record);
    Bus.emit('media');
    return problem;
  },
};
