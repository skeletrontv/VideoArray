/* bundle.js: a project saved with its clips: one .zip file that rebuilds everything in another browser, in another
 * version of the app or on another computer.
 *
 * Defines: ZipWriter, ZipReader, Bundle
 *
 * What's in the zip (nothing compressed: video doesn't shrink, and stored files can be played where they are):
 *   project.json          the project, the same file Save project writes
 *   videoarray.json       the list of what follows (`files`), the presets and the saved walls
 *   media/<library path>  every clip and picture in the library, the app's own (Generated, Loops, Formatted) and
 *                         the files of "proxies" folders included
 *   soundtrack/, walls/   the track; the photos of the wall and of the saved walls
 *   proxies/              the proxies made in the app, so they needn't be made again
 *
 * Opening one unpacks nothing: each clip is a slice of the zip (Blob.slice), under the path it had, so everything
 * in the project that names it finds it. The files keep their dates, because kept proxies are keyed by them
 * (ProxyMaker.identity). Opened with Chrome's picker or dropped on the page, the zip is remembered like a folder
 * (FolderStore, kind 'bundle') and its clips come back next time; it has to stay where it is. Unzipped, it also
 * works by hand: open project.json and add the folders in media.
 */
'use strict';

/* ── CRC-32, eight bytes at a time (a show can be many GB) ── */
const crcTables = (() => {
  const tables = Array.from({ length: 8 }, () => new Uint32Array(256));
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let bit = 0; bit < 8; bit++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    tables[0][n] = c;
  }
  for (let n = 0; n < 256; n++)
    for (let t = 1; t < 8; t++) tables[t][n] = (tables[t - 1][n] >>> 8) ^ tables[0][tables[t - 1][n] & 255];
  return tables;
})();

/* the CRC of `bytes` following on from `crc` (0 to start) */
function crc32(bytes, crc = 0) {
  const [t0, t1, t2, t3, t4, t5, t6, t7] = crcTables;
  let c = ~crc;
  let i = 0;
  for (const end = bytes.length - 7; i < end; i += 8) {
    c ^= bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24);
    c =
      t7[c & 255] ^
      t6[(c >>> 8) & 255] ^
      t5[(c >>> 16) & 255] ^
      t4[c >>> 24] ^
      t3[bytes[i + 4]] ^
      t2[bytes[i + 5]] ^
      t1[bytes[i + 6]] ^
      t0[bytes[i + 7]];
  }
  for (; i < bytes.length; i++) c = (c >>> 8) ^ t0[(c ^ bytes[i]) & 255];
  return ~c >>> 0;
}

const ZIP32 = 0xffffffff; // a size or place this big goes in the zip64 fields instead

/* little-endian fields, [bytes, value] each → Uint8Array */
function zipFields(...fields) {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true);
    else if (size === 4) view.setUint32(at, value, true);
    else view.setBigUint64(at, BigInt(value), true);
    at += size;
  }
  return new Uint8Array(view.buffer);
}

/* ── ZipWriter: stored files, one after another, into a file on disk (`writable`) or, without one, a Blob ── */
class ZipWriter {
  constructor(writable = null) {
    this.writable = writable;
    this.parts = []; // without a writable: the pieces of the Blob (files by reference, not copied)
    this.entries = [];
    this.at = 0;
  }

  async write(data, size) {
    if (this.writable) await this.writable.write({ type: 'write', position: this.at, data });
    else this.parts.push(data);
    this.at += size;
  }

  /* Add a file. `progress(bytes)` after each piece read; it may throw, to stop. */
  async add(name, blob, progress = () => {}) {
    const PIECE = 8 * 1024 * 1024;
    const date = new Date(blob.lastModified || Date.now());
    const entry = {
      name: new TextEncoder().encode(name),
      size: blob.size,
      crc: 0,
      offset: this.at,
      time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
      day: (clamp(date.getFullYear() - 1980, 0, 127) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    };
    const place = this.parts.length;
    let header = this.header(entry);
    await this.write(header, header.length);
    for (let from = 0; from < blob.size; from += PIECE) {
      const bytes = new Uint8Array(await blob.slice(from, from + PIECE).arrayBuffer());
      entry.crc = crc32(bytes, entry.crc);
      if (this.writable) await this.write(bytes, bytes.length);
      progress(bytes.length);
    }
    // the header again, now the CRC is known
    header = this.header(entry);
    if (this.writable) await this.writable.write({ type: 'write', position: entry.offset, data: header });
    else {
      this.parts[place] = header;
      await this.write(blob, blob.size);
    }
    this.entries.push(entry);
  }

  header({ name, size, crc, time, day }) {
    const big = size >= ZIP32;
    const extra = big ? zipFields([2, 1], [2, 16], [8, size], [8, size]) : new Uint8Array();
    const size32 = big ? ZIP32 : size;
    const fields = zipFields(
      [4, 0x04034b50],
      [2, big ? 45 : 20],
      [2, 0x0800], // names are UTF-8
      [2, 0], //      stored
      [2, time],
      [2, day],
      [4, crc],
      [4, size32],
      [4, size32],
      [2, name.length],
      [2, extra.length]
    );
    return new Uint8Array([...fields, ...name, ...extra]);
  }

  /* The list at the end of the zip. → the Blob, without a writable */
  async finish() {
    const start = this.at;
    for (const { name, size, crc, offset, time, day } of this.entries) {
      const wide = [];
      if (size >= ZIP32) wide.push([8, size], [8, size]);
      if (offset >= ZIP32) wide.push([8, offset]);
      const extra = wide.length ? zipFields([2, 1], [2, wide.length * 8], ...wide) : new Uint8Array();
      const version = wide.length ? 45 : 20;
      const size32 = Math.min(size, ZIP32);
      const fields = zipFields(
        [4, 0x02014b50],
        [2, version],
        [2, version],
        [2, 0x0800],
        [2, 0],
        [2, time],
        [2, day],
        [4, crc],
        [4, size32],
        [4, size32],
        [2, name.length],
        [2, extra.length],
        [2, 0],
        [2, 0],
        [2, 0],
        [4, 0],
        [4, Math.min(offset, ZIP32)]
      );
      await this.write(new Uint8Array([...fields, ...name, ...extra]), 46 + name.length + extra.length);
    }
    const length = this.at - start;
    const count = this.entries.length;
    if (count >= 0xffff || start >= ZIP32 || length >= ZIP32) {
      const end = this.at;
      const record = zipFields(
        [4, 0x06064b50],
        [8, 44],
        [2, 45],
        [2, 45],
        [4, 0],
        [4, 0],
        [8, count],
        [8, count],
        [8, length],
        [8, start]
      );
      const locator = zipFields([4, 0x07064b50], [4, 0], [8, end], [4, 1]);
      await this.write(record, record.length);
      await this.write(locator, locator.length);
    }
    const count16 = Math.min(count, 0xffff);
    const last = zipFields(
      [4, 0x06054b50],
      [2, 0],
      [2, 0],
      [2, count16],
      [2, count16],
      [4, Math.min(length, ZIP32)],
      [4, Math.min(start, ZIP32)],
      [2, 0]
    );
    await this.write(last, last.length);
    return this.writable ? null : new Blob(this.parts, { type: 'application/zip' });
  }
}

/* ── ZipReader: the files in a zip, as slices of it ── */
const ZipReader = {
  async view(file, from, to) {
    return new DataView(await file.slice(from, to).arrayBuffer());
  },

  /* → Map: name → { offset, size, stored } */
  async list(file) {
    const tailAt = Math.max(0, file.size - 65557); // the end record, before a comment of any length
    const tail = await this.view(file, tailAt, file.size);
    let end = tail.byteLength - 22;
    while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error("The zip isn't complete (was it still being copied?)");
    let count = tail.getUint16(end + 10, true);
    let length = tail.getUint32(end + 12, true);
    let start = tail.getUint32(end + 16, true);
    if (end >= 20 && tail.getUint32(end - 20, true) === 0x07064b50) {
      const at = Number(tail.getBigUint64(end - 12, true));
      const record = await this.view(file, at, at + 56);
      count = Number(record.getBigUint64(32, true));
      length = Number(record.getBigUint64(40, true));
      start = Number(record.getBigUint64(48, true));
    }
    const list = await this.view(file, start, start + length);
    const entries = new Map();
    let at = 0;
    for (let i = 0; i < count; i++) {
      if (at + 46 > list.byteLength || list.getUint32(at, true) !== 0x02014b50)
        throw new Error('The zip is damaged');
      const nameLength = list.getUint16(at + 28, true);
      const extraEnd = at + 46 + nameLength + list.getUint16(at + 30, true);
      const name = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, nameLength));
      const entry = {
        stored: list.getUint16(at + 10, true) === 0,
        size: list.getUint32(at + 24, true),
        offset: list.getUint32(at + 42, true),
      };
      const packed = list.getUint32(at + 20, true);
      for (let x = at + 46 + nameLength; x + 4 <= extraEnd; x += 4 + list.getUint16(x + 2, true)) {
        if (list.getUint16(x, true) !== 1) continue;
        let field = x + 4; // zip64: only the fields that didn't fit, in this order
        const next = () => Number(list.getBigUint64((field += 8) - 8, true));
        if (entry.size === ZIP32) entry.size = next();
        if (packed === ZIP32) next();
        if (entry.offset === ZIP32) entry.offset = next();
      }
      entries.set(name, entry);
      at = extraEnd + list.getUint16(at + 32, true);
    }
    return entries;
  },

  /* One file of the zip → a File that reads straight from it */
  async file(zip, entry, name, options) {
    if (!entry.stored)
      throw new Error('This zip was packed again by another program. Unzip it and open its project.json');
    const header = await this.view(zip, entry.offset, entry.offset + 30);
    const from = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    if (from + entry.size > zip.size) throw new Error("The zip isn't complete (was it still being copied?)");
    return new File([zip.slice(from, from + entry.size)], name, options);
  },
};

const Bundle = {
  LIST: 'videoarray.json',
  opened: new Map(), // key in FolderStore → { handle, paths }: the zips the library is playing from
  saving: null, //      { cancelled } while a save runs

  /* ── saving ── */

  /* Everything that goes in, as it is now. → { files: [{ entry, kind, blob, … }], list } */
  async contents() {
    const files = [];
    const media = (path, file) => files.push({ entry: `media/${path}`, kind: 'media', path, blob: file });
    for (const clip of Media.clips.values()) media(clip.id, clip.file);
    for (const image of Images.images.values()) if (!Media.clip(image.id)) media(image.id, image.file);
    let made = 0;
    for (const proxy of Media.proxies.values()) {
      if (!proxy.inApp) {
        media(proxy.id.replace(/^proxy:/, ''), proxy.file); // from a "proxies" folder
        continue;
      }
      const record = await ProxyStore.get(proxy.key).catch(() => null);
      if (!record) continue;
      const { blob, ...about } = record;
      files.push({ entry: `proxies/${++made}.mp4`, kind: 'proxy', record: about, blob });
    }
    if (Sound.loaded)
      files.push({
        entry: `soundtrack/${Sound.file.name || 'recording.webm'}`,
        kind: 'track',
        name: Sound.name,
        blob: Sound.file,
      });
    // the heights of places typed in
    const places = new Set(
      Project.data.generators.filter((gen) => gen.land === 'anywhere').map((gen) => Places.key(gen))
    );
    // …and the maps of cities
    for (const gen of Project.data.generators)
      if (gen.land === 'city')
        for (const one of PlaceLists.maps(gen)) for (const key of await CityMap.keys(one)) places.add(key);
    for (const key of places) {
      const record = key && (await PlaceStore.get(key).catch(() => null));
      if (record)
        files.push({ entry: `places/${key}`, kind: 'place', key, blob: new Blob([record.heights]) });
    }
    const setups = await WallSetups.all().catch(() => []);
    const photos = new Set([Project.data.wall, ...setups.map((setup) => setup.wall)].map((w) => w.photo));
    for (const key of photos) {
      const record = key && (await WallPhotos.get(key).catch(() => null));
      if (record)
        files.push({ entry: `walls/${key}`, kind: 'photo', key, name: record.name, blob: record.blob });
    }
    return { files, list: { app: 'VideoArray', bundle: 1, presets: Presets.list, setups } };
  },

  /* Write the project and all its media into `writable` (FileSystemWritableFileStream), or a Blob without one.
     report(bytes done, bytes in all). → { blob, clips, left: the names of files that couldn't be read } */
  async save(writable, report = () => {}) {
    const run = (this.saving = { cancelled: false });
    try {
      const project = JSON.stringify(Project.data, null, 2); // as it was at the click
      const { files, list } = await this.contents();
      const left = [];
      const ready = [];
      for (const file of files) {
        try {
          await file.blob.slice(0, 1).arrayBuffer(); // moved, changed or on a drive that's gone?
          ready.push(file);
        } catch {
          left.push(file.path || file.name || file.entry);
        }
      }
      const total = ready.reduce((sum, file) => sum + file.blob.size, 0);
      let done = 0;
      const progress = (bytes) => {
        if (run.cancelled) throw new DOMException('Cancelled', 'AbortError');
        report((done += bytes), total);
      };
      const zip = new ZipWriter(writable);
      list.files = ready.map(({ blob, ...file }) => ({
        ...file,
        type: blob.type,
        modified: blob.lastModified,
      }));
      await zip.add('project.json', new Blob([project]));
      await zip.add(this.LIST, new Blob([JSON.stringify(list)]));
      for (const file of ready) {
        try {
          await zip.add(file.entry, file.blob, progress);
        } catch (error) {
          if (error.name !== 'NotReadableError' && error.name !== 'NotFoundError') throw error;
          throw new Error(`Couldn't read ${file.path || file.entry}: is its drive still connected?`);
        }
      }
      progress(0);
      const blob = await zip.finish();
      if (writable) await writable.close();
      const clips = ready.filter((file) => file.kind === 'media' && Media.clip(file.path)).length;
      return { blob, clips, left };
    } catch (error) {
      if (writable) await writable.abort().catch(() => {}); // leaves no half-written file
      throw error;
    } finally {
      this.saving = null;
    }
  },

  /* Saved over a zip the library plays from: its clips are read from the new file from now on (the old one is
     gone). A zip opened without a handle is known only by its name; the new file holds the same clips anyway. */
  async savedOver(handle) {
    for (const [key, opened] of [...this.opened]) {
      const same = opened.handle ? await handle.isSameEntry(opened.handle) : key === `bundle:${handle.name}`;
      if (same) this.addMedia(await this.read(await handle.getFile()), key, opened.handle);
    }
  },

  /* ── opening ── */

  /* A saved zip → { project (the JSON), list, files: [{ …its line in the list, file }] } */
  async read(zip) {
    const entries = await ZipReader.list(zip);
    if (!entries.has('project.json') || !entries.has(this.LIST))
      throw new Error("It has no project saved by VideoArray's Save with clips");
    const json = async (name) =>
      JSON.parse(await (await ZipReader.file(zip, entries.get(name), name)).text());
    const list = await json(this.LIST);
    const files = [];
    for (const line of list.files || []) {
      const entry = entries.get(line.entry);
      if (!entry) continue;
      const name = (line.path || line.entry).split('/').pop();
      const options = { type: line.type || '' };
      if (Number.isFinite(line.modified)) options.lastModified = line.modified;
      files.push({ ...line, file: await ZipReader.file(zip, entry, name, options) });
    }
    return { project: await json('project.json'), list, files };
  },

  /* Open a saved zip: its project in place of the one here (Undo brings that back), its media added to the
     library. `handle`: remembers the zip, so the clips come back next time. report(files kept, files to keep). */
  async open(zip, handle = null, report = () => {}) {
    const bundle = await this.read(zip);
    await this.keepExtras(bundle, report);
    this.nameTrack(bundle);
    Project.replace({ ...bundle.project, id: '' }); // (a project of its own: see UI.openProjectFile)
    const key = `bundle:${zip.name}`;
    this.addMedia(bundle, key, handle);
    if (handle)
      FolderStore.put({ key, kind: 'bundle', name: zip.name, handle, added: Date.now() }).catch((error) =>
        console.warn('Could not remember the zip', error)
      );
    await this.loadTrack(bundle);
  },

  /* A remembered zip, next time (Library.restoreFolders, Reconnect): its clips and its track. */
  async reconnect(handle) {
    const zip = await handle.getFile();
    const bundle = await this.read(zip);
    const count = this.addMedia(bundle, `bundle:${zip.name}`, handle);
    this.loadTrack(bundle).catch((error) => console.warn('Could not read the track', error));
    return count;
  },

  addMedia(bundle, key, handle) {
    const entries = bundle.files
      .filter((file) => file.kind === 'media')
      .map(({ file, path }) => ({ file, path }));
    this.opened.set(key, { handle, paths: entries.map((entry) => entry.path) });
    Library.add(entries); // not as new folders of yours: the project has them
    return entries.length;
  },

  /* What the browser keeps rather than the project: proxies, wall photos, saved walls and presets. Those already
     here stay as they are. */
  async keepExtras({ list, files }, report) {
    const extras = files.filter(({ kind }) => kind === 'proxy' || kind === 'photo' || kind === 'place');
    for (const [done, { kind, record, key, name, file }] of extras.entries()) {
      report(done, extras.length);
      try {
        if (kind === 'proxy') {
          if (!(await ProxyStore.get(record.key))) await ProxyStore.put({ ...record, blob: file });
        } else if (kind === 'place') {
          if (!(await PlaceStore.get(key))) await PlaceStore.put({ key, heights: await file.arrayBuffer() });
        } else if (kind === 'photo' && !(await WallPhotos.get(key))) {
          await WallPhotos.put({ key, name, blob: file });
          Wall.photos.delete(key); // it may have been looked for before
        }
      } catch (error) {
        console.warn('Could not keep', name || kind, error); // storage full: proxies are made again
      }
    }
    if (extras.length) ProxyMaker.measure(); // the Library's "Stored" line
    const walls = new Set(Wall.setups.map((setup) => setup.key));
    for (const setup of list.setups || [])
      if (!walls.has(setup.key)) await WallSetups.put(setup).catch(() => {});
    await Wall.loadSetups();
    const presets = new Set(Presets.list.map((preset) => preset.id));
    const added = (list.presets || []).filter((preset) => preset && preset.parts && !presets.has(preset.id));
    if (added.length) {
      Presets.list.push(...added);
      Presets.changed();
    }
  },

  /* Zips from before v2026.12.25.16: a project started with a track loaded played it without its name. */
  nameTrack({ project, files }) {
    const track = files.find((file) => file.kind === 'track');
    const { audio } = project;
    if (!track || !audio || !audio.on || audio.name || audio.bpm > 0) return;
    if (!audio.input || audio.input === 'file') audio.name = track.name;
  },

  /* The saved track, if the project still names it. Its settings (on or off, the offset) stay the project's. */
  async loadTrack({ files }) {
    const track = files.find((file) => file.kind === 'track');
    if (!track || Project.data.audio.name !== track.name) return;
    await Sound.loadFile(track.file, track.name);
  },

  /* a zip the library plays from has a file at this path */
  holds(path) {
    return [...this.opened.values()].some(({ paths }) => paths.includes(path));
  },

  /* After clips or images left the library: a zip none of whose files are in it any more is forgotten. */
  forgetEmptied() {
    for (const [key, { paths }] of this.opened) {
      if (paths.some((path) => Media.clip(path) || Images.image(path))) continue;
      this.opened.delete(key);
      FolderStore.remove([key]).catch(() => {});
    }
  },

  /* ── what a project names that isn't in the library ──
     → the folders to add (for each clip or folder missing, the highest folder that isn't here), or the file's name
     where its folder is here (or it was a loose file) */
  missing(project = Project.data) {
    // every folder that's here, and the ones above it
    const here = new Set([Media.LOOSE, Images.LOOSE, Generators.FOLDER]);
    const upTo = (id) => id.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/'));
    for (const id of [...Media.folders.keys(), ...Images.folders.keys()])
      for (const folder of upTo(id)) here.add(folder);
    const names = new Set();
    const clip = (id) => {
      if (!id || Media.clip(id) || Images.image(id) || Media.standIn(id, project)) return;
      const absent = upTo(id)
        .slice(0, -1)
        .find((folder) => !here.has(folder));
      names.add(absent || id.split('/').pop());
    };
    const folder = (id) => {
      const absent = id && upTo(id).find((above) => !here.has(above));
      if (absent) names.add(absent);
    };
    const source = (from) => {
      if (!from || !from.id) return;
      if (from.kind === 'clip' || from.kind === 'image') clip(from.id);
      else if (from.kind === 'folder' || from.kind === 'images') folder(from.id);
    };
    for (const bin of project.bins) bin.clipIds.forEach(clip);
    for (const data of [project, ...project.scenes.map((scene) => scene.data || {})]) {
      for (const cell of data.cells || []) source(cell.source);
      if (data.swaps) source(Media.transitionSource(data.swaps.transitionFolder)); // (a bin's clips: above)
      if (data.logos) source(data.logos.source);
    }
    for (const bar of project.timeline.bars) if (bar.rule) source(bar.rule.source);
    for (const gen of project.generators) if (gen.style === 'stills') folder(gen.pictures);
    return [...names].sort();
  },
};
