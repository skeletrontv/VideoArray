/* media.js: adding clips and folders to the library, reading each clip, taking them out again, and remembering
 * the folders so they reconnect next time.
 *
 * Defines: FolderStore, Library
 *
 * Files come from the Add folder / Add files buttons or from drag and drop (folders included); images among them
 * go to Images (images.js). Each clip is opened with Mediabunny (probe) to read its length, first timestamp, size,
 * frame rate and codec, and to check that Chrome can decode it. One it can't (ProRes, DVCPRO HD, HAP…) shows in
 * red with its codec; it can still play once it has a proxy (ProxyMaker). A "proxies" folder inside an added
 * folder pairs its files with the clips of the same name. remove() / removeFolder() take clips out of the library
 * (never off the disk); a folder goes with the folders inside it. What's loaded is kept in Media (core.js).
 * A folder the user adds (picked, dropped, from Drive) also becomes your own folders (fileIntoBins).
 *
 * Remembered folders: a folder picked with Chrome's folder picker (showDirectoryPicker) or dropped on the page
 * comes with a handle, which FolderStore keeps in IndexedDB. Next time, restoreFolders reads each one again by
 * itself if Chrome still allows it (queryPermission), or lists it for the Reconnect button, whose click asks
 * Chrome (requestPermission; Chrome may want a click per folder). Taking a folder out of the library forgets it.
 */
'use strict';

/* ── FolderStore: the handles of remembered folders, in IndexedDB ──
   A record: { key: "clips:Name" | "images:Name", kind: 'clips' | 'images', name, handle, added },
   or { key: "bundle:Show.zip", kind: 'bundle', … } for a project saved with its clips (Bundle) */
const FolderStore = {
  NAME: 'videoarray-folders',
  STORE: 'folders',
  opening: null,

  open() {
    if (!this.opening) {
      this.opening = new Promise((resolve, reject) => {
        const request = indexedDB.open(this.NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(this.STORE, { keyPath: 'key' });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch((error) => {
        this.opening = null;
        throw error;
      });
    }
    return this.opening;
  },

  /* One request in its own transaction → the request's result. */
  async run(mode, use) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.STORE, mode);
      const request = use(transaction.objectStore(this.STORE));
      transaction.oncomplete = () => resolve(request ? request.result : undefined);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  },

  all() {
    return this.run('readonly', (store) => store.getAll());
  },

  put(record) {
    return this.run('readwrite', (store) => store.put(record));
  },

  remove(keys) {
    return this.run('readwrite', (store) => {
      for (const key of keys) store.delete(key);
    });
  },
};

const Library = {
  PROBES_AT_ONCE: 4,
  queue: [],
  running: 0,
  waitingFolders: [], // remembered folders Chrome wants a click for: records of FolderStore (see reconnect)

  isVideo(name) {
    const extension = name.split('.').pop().toLowerCase();
    return VIDEO_EXTENSIONS.includes(extension) && !name.startsWith('._');
  },

  /* entries: [{ file, path }] where path is "Folder/sub/clip.mp4", or just "clip.mp4" for a loose file.
     `asFolders`: a folder the user added (picked, dropped, from Drive) also becomes your own folders, its sub
     folders inside it (fileIntoBins); not when remembered folders reconnect or the app adds what it made. */
  add(entries, { asFolders = false } = {}) {
    Images.add(entries); // logos and stills go to the image library
    const videos = entries.filter((entry) => this.isVideo(entry.file.name));
    videos.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    const filed = []; // clips in a folder: { id, folderPath }
    for (const { file, path } of videos) {
      const slash = path.lastIndexOf('/');
      const folderPath = slash > 0 ? path.slice(0, slash) : '';
      const above = folderPath.lastIndexOf('/');
      // a clip in a "proxies" folder is a small copy of the clip with the same name one folder up (Media.proxies)
      if (above > 0 && /^proxies?$/i.test(folderPath.slice(above + 1)))
        this.addProxy(file, path, folderPath.slice(0, above));
      else if (slash > 0) {
        this.addClip(file, path, folderPath);
        filed.push({ id: path, folderPath });
      } else this.addClip(file, `${Media.LOOSE}/${path}`, Media.LOOSE);
    }
    for (const folder of Media.folders.values()) {
      folder.clipIds.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    }
    if (asFolders && filed.length) this.fileIntoBins(filed);
    Schedule.mediaChanged();
    Bus.emit('media');
    this.pump();
    return videos.length;
  },

  /* Added folders → your own folders (Project.data.bins), one per folder from disk, nested as on disk and
     marked with its `path`. Adding the same folder again fills the folders made last time (their names, colours,
     places and order kept), adding only the files they don't list yet. */
  fileIntoBins(filed) {
    const bins = Project.data.bins;
    let edited = false;
    const binFor = (path) => {
      let bin = bins.find((other) => other.path === path);
      if (bin) return bin;
      const slash = path.lastIndexOf('/');
      const parent = slash > 0 ? binFor(path.slice(0, slash)).id : '';
      bin = {
        id: uid('bin'),
        name: path.slice(slash + 1).slice(0, 60),
        colour: 'none',
        parent,
        path,
        clipIds: [],
      };
      bins.push(bin);
      edited = true;
      return bin;
    };
    for (const { id, folderPath } of filed) {
      const bin = binFor(folderPath);
      if (bin.clipIds.includes(id)) continue;
      bin.clipIds.push(id);
      edited = true;
    }
    if (edited) Project.changed('bins');
  },

  /* a video file → a clip in the library (replacing one with the same path), queued to be read */
  addClip(file, id, folderId) {
    // the folder, and the ones above it (a folder holding only folders plays all of them: Media.folderClipIds)
    const parts = folderId === Media.LOOSE ? [folderId] : folderId.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const id = parts.slice(0, i).join('/');
      if (!Media.folder(id)) Media.folders.set(id, { id, name: parts[i - 1], clipIds: [] });
    }
    const folder = Media.folder(folderId);
    const existing = Media.clip(id);
    if (existing) this.release(existing); // a <video> may still be reading it: see release
    if (!existing) folder.clipIds.push(id);
    const clip = { id, folderId, ...this.unread(file) };
    Media.clips.set(id, clip);
    this.queue.push(clip);
  },

  /* a file from a "proxies" folder → the proxy of the clip with the same name in `folderId`, queued to be read */
  addProxy(file, path, folderId) {
    const key = Media.proxyKey(folderId, file.name);
    const old = Media.proxies.get(key);
    if (old) this.release(old);
    const proxy = { id: `proxy:${path}`, ...this.unread(file), isProxy: true };
    Media.proxies.set(key, proxy);
    this.queue.push(proxy);
  },

  /* what is known about a file before probe() has read it */
  unread(file) {
    return {
      name: file.name,
      file,
      url: null,
      duration: 0,
      start: 0,
      width: 0,
      height: 0,
      codec: '',
      status: 'probing',
    };
  },

  /* ── taking clips out of the library (the files on disk stay as they are) ──
     Cells and settings that named them keep the name and show "not loaded", as after reopening the app, so adding
     the folder again brings them back. Their proxies from a "proxies" folder go too; proxies made in the app
     stay kept for next time (Clear unused forgets them). */
  /* a folder and the ones inside it; each goes, with its proxies, once nothing is left in or under it */
  removeFolder(folderId) {
    return Media.folder(folderId) ? this.remove(Media.folderClipIds(folderId)) : 0;
  },

  /* Take clips out of the library → how many went. Not while a render is reading them. */
  remove(clipIds) {
    if (Exporter.running) return 0;
    const gone = new Set();
    const folders = new Set();
    for (const id of clipIds) {
      const clip = Media.clip(id);
      if (!clip) continue;
      Media.clips.delete(id);
      clip.removed = true;
      this.release(clip);
      gone.add(id);
      folders.add(clip.folderId);
    }
    if (!gone.size) return 0;
    Generator.forget(gone); // a test card made here is forgotten with it
    for (const folderId of folders) {
      const folder = Media.folder(folderId);
      if (!folder) continue;
      folder.clipIds = folder.clipIds.filter((id) => !gone.has(id));
      this.dropProxies(folderId);
    }
    // a folder goes once nothing is left in it or under it (the ones above only listed what's below)
    for (const id of [...Media.folders.keys()])
      if (!Media.folderClipIds(id).length) {
        Media.folders.delete(id);
        folders.add(id);
      }
    // a remembered folder with nothing of it left in the library is forgotten
    this.forgetEmptied('clips', folders, Media.folders);
    Bundle.forgetEmptied();
    this.queue = this.queue.filter((item) => !item.removed);
    this.thumbQueue = this.thumbQueue.filter((item) => !item.removed);
    ProxyMaker.forget();
    Media.trimCache.clear();
    Schedule.mediaChanged();
    Bus.emit('media');
    return gone.size;
  },

  /* proxies in a folder that no clip there pairs with any more */
  dropProxies(folderId) {
    const folder = Media.folder(folderId);
    const paired = new Set(
      (folder ? folder.clipIds : []).map((id) => Media.proxyKey(folderId, Media.clip(id).name))
    );
    for (const [key, proxy] of Media.proxies) {
      if (key.slice(0, key.lastIndexOf('/')) !== folderId || paired.has(key)) continue;
      Media.proxies.delete(key);
      proxy.removed = true;
      this.release(proxy);
    }
  },

  /* let go of a file's blob URL (a clip or proxy removed, or replaced by a newer one), a little later: a <video>
     may still be reading it. `released` tells the preview to close any deck still on it (Preview.dropReleased),
     since a <video> can go on fetching from its URL after the revoke ("Not allowed to load local resource"). */
  release(item) {
    const url = item.url;
    item.url = null;
    item.released = true;
    if (url) setTimeout(() => URL.revokeObjectURL(url), 10000);
  },

  /* How many places name what's about to be removed: cells (the working setup and saved scenes), the swaps'
     transition folder and the logos. `match(source)` says whether a source is affected. */
  usage(match, folderIds = []) {
    let cells = 0;
    let settings = 0;
    for (const data of [Project.data, ...Project.data.scenes.map((scene) => scene.data || {})]) {
      for (const cell of data.cells || []) if (cell.source && match(cell.source)) cells++;
      if (data.swaps && folderIds.includes(data.swaps.transitionFolder)) settings++;
      if (data.logos && data.logos.source && match(data.logos.source)) settings++;
    }
    return { cells, settings };
  },

  /* ── thumbnails: one small frame per clip, made one at a time when its row is first shown ── */
  thumbQueue: [],
  thumbBusy: false,
  thumbnail(clip) {
    if (clip.thumb || clip.thumbWanted || clip.status !== 'ready') return;
    if (Media.proxyFor(clip)) clip.thumbFrom = Media.proxyFor(clip); // smaller, so quicker
    clip.thumbWanted = true;
    this.thumbQueue.push(clip);
    this.pumpThumbs();
  },

  /* Make the waiting thumbnails one at a time, from a hidden <video>. */
  async pumpThumbs() {
    if (this.thumbBusy) return;
    this.thumbBusy = true;
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 54;
    const ctx = canvas.getContext('2d');
    while (this.thumbQueue.length) {
      const clip = this.thumbQueue.shift();
      try {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('timeout')), 8000);
          video.onloadedmetadata = () => {
            video.currentTime = Math.min(clip.duration * 0.25, 2);
          };
          video.onseeked = () => {
            clearTimeout(timer);
            const fit = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
            const w = video.videoWidth * fit;
            const h = video.videoHeight * fit;
            ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
            resolve();
          };
          video.onerror = () => {
            clearTimeout(timer);
            reject(new Error('unreadable'));
          };
          video.src = this.clipUrl(clip.thumbFrom || clip);
        });
        clip.thumb = canvas.toDataURL('image/jpeg', 0.75);
        Bus.emit('thumb', clip.id);
      } catch {}
    }
    video.onloadedmetadata = video.onseeked = video.onerror = null;
    video.removeAttribute('src');
    video.load();
    this.thumbBusy = false;
  },

  clipUrl(clip) {
    if (!clip.url) clip.url = URL.createObjectURL(clip.file);
    return clip.url;
  },

  /* Read the queued clips, PROBES_AT_ONCE at a time. */
  pump() {
    while (this.running < this.PROBES_AT_ONCE && this.queue.length) {
      const clip = this.queue.shift();
      this.running++;
      this.probe(clip)
        .catch((error) => {
          clip.status = 'error';
          clip.problem = errorText(error);
        })
        .finally(() => {
          this.running--;
          Media.linkProxies();
          Schedule.mediaChanged();
          Bus.emit('media');
          this.pump();
        });
    }
  },

  /* Open a clip with Mediabunny: its length, first timestamp, size, frame rate and codec, and whether Chrome
     can decode it. */
  async probe(clip) {
    const input = new Mediabunny.Input({
      source: new Mediabunny.BlobSource(clip.file),
      formats: Mediabunny.ALL_FORMATS,
    });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) {
        clip.status = 'error';
        clip.problem = 'no video track';
        return;
      }
      clip.codec = (await track.getCodec()) || 'unknown';
      clip.width = await track.getDisplayWidth();
      clip.height = await track.getDisplayHeight();
      clip.start = await input.getFirstTimestamp([track]);
      const end = await input.computeDuration([track]);
      clip.duration = Math.max(0, end - clip.start);
      try {
        // frames a second, from the first packets (proxies of fast clips are made at a lower rate)
        const stats = await track.computePacketStats(120);
        if (Number.isFinite(stats.averagePacketRate)) clip.fps = stats.averagePacketRate;
      } catch {}
      if (!(await track.canDecode())) {
        const named = await this.codecName(clip.file);
        clip.status = 'unsupported';
        clip.problem = `Chrome can't decode ${named || clip.codec}. Convert it to H.264 (see the [i] help).`;
        clip.codecLabel = named || clip.codec;
        return;
      }
      clip.status = clip.duration > 0 ? 'ready' : 'error';
      if (!clip.duration) clip.problem = 'no frames';
    } finally {
      input.dispose();
    }
  },

  /* The codec a MOV/MP4 says it holds, from its sample description (its four-letter code), for a clear
     "can't play" message: Chrome decodes 8-bit 4:2:0 H.264, HEVC (with hardware support), VP8/9 and AV1, but not
     ProRes, DNxHR, HAP or 10-bit / 4:2:2 H.264, which cameras and editing software often write into MOVs. */
  CODEC_NAMES: {
    apco: 'ProRes 422 Proxy',
    apcs: 'ProRes 422 LT',
    apcn: 'ProRes 422',
    apch: 'ProRes 422 HQ',
    ap4h: 'ProRes 4444',
    ap4x: 'ProRes 4444 XQ',
    AVdh: 'DNxHR',
    AVdn: 'DNxHD',
    Hap1: 'HAP',
    Hap5: 'HAP Alpha',
    HapY: 'HAP Q',
    HapM: 'HAP Q Alpha',
    avc1: 'H.264 (10-bit or 4:2:2)',
    avc3: 'H.264 (10-bit or 4:2:2)',
    hvc1: 'HEVC (this PC has no HEVC decoder for it)',
    hev1: 'HEVC (this PC has no HEVC decoder for it)',
    mjpa: 'Motion JPEG',
    mjpb: 'Motion JPEG',
    jpeg: 'Motion JPEG',
    dvh1: 'Dolby Vision',
    cfhd: 'GoPro CineForm',
    dvh2: 'DVCPRO HD 1080',
    dvh3: 'DVCPRO HD 1080',
    dvh5: 'DVCPRO HD 1080',
    dvh6: 'DVCPRO HD 1080',
    dvhp: 'DVCPRO HD 720',
    dvhq: 'DVCPRO HD 720',
    dv5n: 'DVCPRO 50',
    dv5p: 'DVCPRO 50',
    'raw ': 'uncompressed video',
    v210: 'uncompressed 10-bit video',
    r10k: 'uncompressed 10-bit RGB',
    png: 'PNG frames',
    'png ': 'PNG frames',
    mp4v: 'MPEG-4 Part 2',
    dvc: 'DV',
    'dvc ': 'DV',
    dvcp: 'DV',
    dvpp: 'DV',
    xdvc: 'XDCAM',
    xd5b: 'XDCAM HD422',
  },

  /* The name of a file's codec, from the four-letter code in its sample description ('stsd'), for clips
     Chrome can't decode, which Mediabunny can't always name (ProRes, DVCPRO HD, HAP…) → the name, or null */
  async codecName(file) {
    const CHUNK = 4 * 1024 * 1024;
    const parts = [file.slice(0, CHUNK)];
    if (file.size > CHUNK) parts.push(file.slice(Math.max(CHUNK, file.size - CHUNK)));
    for (const part of parts) {
      const bytes = new Uint8Array(await part.arrayBuffer());
      // ... 'stsd' version+flags(4) count(4) entrySize(4) fourcc(4)
      for (let i = 0; i + 20 <= bytes.length; i++) {
        if (bytes[i] !== 0x73 || bytes[i + 1] !== 0x74 || bytes[i + 2] !== 0x73 || bytes[i + 3] !== 0x64)
          continue;
        const code = String.fromCharCode(...bytes.subarray(i + 16, i + 20));
        if (/^[\x20-\x7e]{4}$/.test(code) && !/^(soun|mp4a|sowt|twos|lpcm|in24|ipcm|tmcd)$/.test(code)) {
          if (/^ai[0-9a-z]{2}$/.test(code)) return 'AVC-Intra (10-bit H.264)';
          return this.CODEC_NAMES[code] || `the "${code.trim()}" codec`;
        }
      }
    }
    return null;
  },

  /* ── reading dropped folders ── */

  /* A drop → { entries: [{ file, path }], handles: the dropped folders' handles, to remember them, and
     fileHandles: the loose files' }. Read through
     Chrome's handles where it gives them, the older entries API otherwise. Everything is asked for before the
     first await: a drop's items can't be read once its event is over. */
  async fromDrop(dataTransfer) {
    const items = [...dataTransfer.items].filter((item) => item.kind === 'file');
    const asking = items.map((item) =>
      item.getAsFileSystemHandle ? item.getAsFileSystemHandle().catch(() => null) : null
    );
    const roots = items.map((item) => item.webkitGetAsEntry && item.webkitGetAsEntry());
    const files = [...dataTransfer.files];
    const handles = await Promise.all(asking);
    const folders = handles.filter((handle) => handle && handle.kind === 'directory');
    const fileHandles = handles.filter((handle) => handle && handle.kind === 'file');
    const entries = [];
    if (handles.length && handles.every(Boolean)) {
      try {
        for (const handle of handles) await this.readHandle(handle, '', entries);
        return { entries, handles: folders, fileHandles };
      } catch {
        entries.length = 0; // read them the older way instead
      }
    }
    for (const root of roots.filter(Boolean)) await this.walk(root, '', entries);
    if (!entries.length) for (const file of files) entries.push({ file, path: file.name });
    return { entries, handles: folders, fileHandles };
  },

  /* Every file in a dropped folder and its subfolders (the older entries API), with its path, added to `out`. */
  async walk(entry, parent, out) {
    const path = parent ? `${parent}/${entry.name}` : entry.name;
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      out.push({ file, path });
      return;
    }
    const reader = entry.createReader();
    for (;;) {
      // readEntries answers in batches until it returns an empty one
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const child of batch) await this.walk(child, path, out);
    }
  },

  fromInput(fileList) {
    return [...fileList].map((file) => ({ file, path: file.webkitRelativePath || file.name }));
  },

  /* ── remembered folders ── */

  /* Chrome's own folder picker, which gives a handle to remember. Not where it isn't available, or where it
     once refused (pickerRefused, kept with the interface choices): the Add folder buttons fall back to the
     classic picker, which gives files but no handle. */
  canPickFolders() {
    return typeof window.showDirectoryPicker === 'function' && !Chrome.state.pickerRefused;
  },

  /* Pick a folder with Chrome's picker → its handle, or null if the dialog was closed. Throws if Chrome refuses
     the picker here (and remembers that, so the next click uses the classic one). */
  async pickFolder() {
    try {
      return await window.showDirectoryPicker({ id: 'videoarray-media', mode: 'read' });
    } catch (error) {
      if (error && error.name === 'AbortError') return null;
      Chrome.state.pickerRefused = true;
      Chrome.save();
      throw error;
    }
  },

  /* Every file under a folder handle → entries [{ file, path }], paths starting with the folder's name. */
  async readHandle(handle, parent = '', out = []) {
    const path = parent ? `${parent}/${handle.name}` : handle.name;
    if (handle.kind === 'file') {
      out.push({ file: await handle.getFile(), path });
      return out;
    }
    for await (const child of handle.values()) await this.readHandle(child, path, out);
    return out;
  },

  /* Read a folder handle into a library ('clips': the clips and images in it, as a drop does; 'images': its
     images only, as the Logos & images section's Add folder does), and remember it. `asFolders`: picked now
     (not reconnected), so it also becomes your own folders (see add). → how many files */
  async addHandle(handle, kind, asFolders = false) {
    if (kind === 'bundle') return Bundle.reconnect(handle);
    const entries = await this.readHandle(handle);
    if (kind === 'images') Images.add(entries);
    else this.add(entries, { asFolders });
    this.remember(handle, kind);
    return entries.length;
  },

  remember(handle, kind) {
    if (!handle || handle.kind !== 'directory') return;
    FolderStore.put({
      key: `${kind}:${handle.name}`,
      kind,
      name: handle.name,
      handle,
      added: Date.now(),
    }).catch((error) => console.warn('Could not remember the folder', error));
  },

  /* At start-up: read every remembered folder Chrome still allows; list the others for the Reconnect button. */
  async restoreFolders() {
    let records = [];
    try {
      records = await FolderStore.all();
    } catch {
      return; // no IndexedDB here: nothing to reconnect
    }
    const waiting = [];
    for (const record of records.sort((a, b) => a.added - b.added)) {
      try {
        if ((await record.handle.queryPermission({ mode: 'read' })) === 'granted')
          await this.addHandle(record.handle, record.kind);
        else waiting.push(record);
      } catch (error) {
        record.problem = errorText(error); // moved, deleted, or on a drive that isn't there now
        waiting.push(record);
      }
    }
    this.waitingFolders = waiting;
    Bus.emit('media');
  },

  /* The Reconnect button: ask Chrome for each waiting folder and read the ones it allows. Chrome may want one
     click per folder: once it stops asking, the rest wait for the next click. → how many were reconnected */
  async reconnect() {
    let count = 0;
    for (const record of [...this.waitingFolders]) {
      let state;
      try {
        state = await record.handle.requestPermission({ mode: 'read' });
      } catch {
        break; // no click left to ask with: the button stays for the rest
      }
      if (state !== 'granted') continue;
      try {
        await this.addHandle(record.handle, record.kind);
        delete record.problem;
        this.waitingFolders = this.waitingFolders.filter((other) => other !== record);
        count++;
      } catch (error) {
        record.problem = errorText(error);
      }
    }
    Bus.emit('media');
    return count;
  },

  /* Stop remembering the waiting folders (the Forget button). */
  forgetWaiting() {
    FolderStore.remove(this.waitingFolders.map((record) => record.key)).catch(() => {});
    this.waitingFolders = [];
    Bus.emit('media');
  },

  /* After a removal: the remembered folders (of `kind`) that `folderIds` belonged to, if nothing under them is
     left in `loaded` (Media.folders or Images.folders), are forgotten. */
  forgetEmptied(kind, folderIds, loaded) {
    const roots = new Set([...folderIds].map((id) => id.split('/')[0]));
    const keys = [];
    for (const root of roots) {
      const left = [...loaded.keys()].some((id) => id === root || id.startsWith(`${root}/`));
      if (!left) keys.push(`${kind}:${root}`);
    }
    if (keys.length) FolderStore.remove(keys).catch(() => {});
  },

  /* → { ready, waiting, failed, proxies }: clips read, clips still being read, clips that can't be used, and
     proxies from "proxies" folders. */
  counts() {
    let ready = 0;
    let waiting = 0;
    let failed = 0;
    for (const clip of Media.clips.values()) {
      if (clip.status === 'ready') ready++;
      else if (clip.status === 'probing') waiting++;
      else failed++;
    }
    let proxies = 0;
    for (const proxy of Media.proxies.values()) {
      if (proxy.status === 'probing') waiting++;
      else if (proxy.status === 'ready') proxies++;
    }
    return { ready, waiting, failed, proxies };
  },
};
