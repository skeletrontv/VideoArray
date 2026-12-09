/* media.js: adding clips and folders, and reading each clip's length and size.
 *
 * Defines: Library
 *
 * Files come from the "Add folder" / "Add files" buttons or from drag and drop (folders included). Each clip is
 * opened with Mediabunny to read its duration, first timestamp and size, and to check that Chrome can decode
 * it (ProRes and HAP can't be: those clips show as unsupported and are skipped by every cell).
 */
'use strict';

const Library = {
  PROBES_AT_ONCE: 4,
  queue: [],
  running: 0,

  isVideo(name) {
    const extension = name.split('.').pop().toLowerCase();
    return VIDEO_EXTENSIONS.includes(extension) && !name.startsWith('._');
  },

  /* entries: [{ file, path }] where path is "Folder/sub/clip.mp4", or just "clip.mp4" for a loose file */
  add(entries) {
    Images.add(entries); // logos and stills go to the image library
    const videos = entries.filter((entry) => this.isVideo(entry.file.name));
    videos.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    for (const { file, path } of videos) {
      const slash = path.lastIndexOf('/');
      const folderId = slash > 0 ? path.slice(0, slash) : Media.LOOSE;
      const id = slash > 0 ? path : `${Media.LOOSE}/${path}`;

      let folder = Media.folder(folderId);
      if (!folder) {
        folder = { id: folderId, name: folderId.split('/').pop(), clipIds: [] };
        Media.folders.set(folderId, folder);
      }
      const existing = Media.clip(id);
      if (existing && existing.url) URL.revokeObjectURL(existing.url);
      if (!existing) folder.clipIds.push(id);

      const clip = {
        id,
        name: file.name,
        folderId,
        file,
        url: null,
        duration: 0,
        start: 0,
        width: 0,
        height: 0,
        codec: '',
        status: 'probing',
      };
      Media.clips.set(id, clip);
      this.queue.push(clip);
    }
    for (const folder of Media.folders.values()) {
      folder.clipIds.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    }
    Schedule.mediaChanged();
    Bus.emit('media');
    this.pump();
    return videos.length;
  },

  clipUrl(clip) {
    if (!clip.url) clip.url = URL.createObjectURL(clip.file);
    return clip.url;
  },

  pump() {
    while (this.running < this.PROBES_AT_ONCE && this.queue.length) {
      const clip = this.queue.shift();
      this.running++;
      this.probe(clip)
        .catch((error) => {
          clip.status = 'error';
          clip.problem = String(error && error.message ? error.message : error);
        })
        .finally(() => {
          this.running--;
          Schedule.mediaChanged();
          Bus.emit('media');
          this.pump();
        });
    }
  },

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
      if (!(await track.canDecode())) {
        clip.status = 'unsupported';
        clip.problem = `Chrome can't decode ${clip.codec}`;
        return;
      }
      clip.status = clip.duration > 0 ? 'ready' : 'error';
      if (!clip.duration) clip.problem = 'no frames';
    } finally {
      input.dispose();
    }
  },

  /* ── reading dropped folders ── */
  async fromDataTransfer(dataTransfer) {
    const entries = [];
    const roots = [...dataTransfer.items].map((item) => item.webkitGetAsEntry && item.webkitGetAsEntry());
    for (const root of roots.filter(Boolean)) await this.walk(root, '', entries);
    if (!entries.length) {
      for (const file of dataTransfer.files) entries.push({ file, path: file.name });
    }
    return entries;
  },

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

  counts() {
    let ready = 0;
    let waiting = 0;
    let failed = 0;
    for (const clip of Media.clips.values()) {
      if (clip.status === 'ready') ready++;
      else if (clip.status === 'probing') waiting++;
      else failed++;
    }
    return { ready, waiting, failed };
  },
};
