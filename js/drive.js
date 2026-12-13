/* drive.js: clips from a shared Google Drive folder ("anyone with the link"), read with the user's own Google
 * API key: no sign-in. The page lists the folder (and its subfolders) with the Drive API and downloads each
 * video into memory, then hands it to the library like a folder from disk, under the Drive folder's name.
 *
 * Defines: Drive
 *
 * The key and the linked folders belong to this browser (localStorage `videoarray.drive`), never the project.
 * Drive's API answers pages from file:// (it allows any origin), so this works with no server. Plain share links
 * (drive.google.com/…) can't be read by a page; the API can, for files shared with "anyone with the link".
 * Nothing is kept after the page closes: a linked folder is downloaded again with ↻ (cells and scenes keep the
 * clips' names meanwhile and show "not loaded", as after reopening the app).
 */
'use strict';

const Drive = {
  API: 'https://www.googleapis.com/drive/v3/files',
  STORE_KEY: 'videoarray.drive',
  FOLDER_TYPE: 'application/vnd.google-apps.folder',
  DEPTH: 4, // subfolders read this deep at most
  AT_ONCE: 2, // downloads at a time

  state: null, // { key, folders: [{ id, name }] }

  load() {
    if (this.state) return this.state;
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(this.STORE_KEY) || '{}') || {};
    } catch (error) {
      saved = {};
    }
    this.state = {
      key: typeof saved.key === 'string' ? saved.key : '',
      folders: Array.isArray(saved.folders) ? saved.folders.filter((folder) => folder && folder.id) : [],
    };
    return this.state;
  },

  save() {
    localStorage.setItem(this.STORE_KEY, JSON.stringify(this.state));
  },

  setKey(key) {
    this.load().key = String(key || '').trim();
    this.save();
  },

  /* a folder link (…/folders/ID, …?id=ID) or a bare id → the folder's id, or '' */
  folderId(link) {
    const text = String(link || '').trim();
    const match = text.match(/\/folders\/([\w-]{10,})/) || text.match(/[?&]id=([\w-]{10,})/);
    if (match) return match[1];
    return /^[\w-]{10,}$/.test(text) ? text : '';
  },

  /* GET from the API → JSON, with Google's own error message when it refuses */
  async get(path, params) {
    const key = this.load().key;
    if (!key) throw new Error('paste your Google API key first');
    const query = new URLSearchParams({ ...params, key, supportsAllDrives: 'true' });
    const response = await fetch(`${this.API}${path}?${query}`);
    if (!response.ok) throw new Error(await this.problem(response));
    return response.json();
  },

  async problem(response) {
    let message = '';
    try {
      const body = await response.json();
      message = (body.error && body.error.message) || '';
    } catch (error) {
      message = '';
    }
    if (response.status === 404) return 'folder not found: is it shared with "anyone with the link"?';
    if (/API key not valid/i.test(message)) return 'that API key is not valid';
    if (/has not been used|is disabled/i.test(message)) return 'turn on the Google Drive API for your key';
    return `Google said ${response.status}${message ? `: ${message}` : ''}`;
  },

  /* the folder's files, its subfolders' too (as far as DEPTH) → [{ id, name, size, modified, path }] */
  async list(folderId, prefix, depth = 0) {
    const files = [];
    let pageToken = '';
    do {
      const page = await this.get('', {
        q: `'${folderId}' in parents and trashed = false`,
        fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime)',
        pageSize: '1000',
        includeItemsFromAllDrives: 'true',
        ...(pageToken ? { pageToken } : {}),
      });
      for (const file of page.files || []) {
        const path = `${prefix}/${file.name}`;
        if (file.mimeType === this.FOLDER_TYPE) {
          if (depth < this.DEPTH) files.push(...(await this.list(file.id, path, depth + 1)));
        } else
          files.push({
            id: file.id,
            name: file.name,
            size: Number(file.size) || 0,
            modified: Date.parse(file.modifiedTime) || Date.now(),
            path,
          });
      }
      pageToken = page.nextPageToken || '';
    } while (pageToken);
    return files;
  },

  /* one file's bytes → a File, reporting bytes as they arrive */
  async download(file, onBytes) {
    const key = this.load().key;
    const query = new URLSearchParams({ alt: 'media', key, supportsAllDrives: 'true' });
    const response = await fetch(`${this.API}/${file.id}?${query}`);
    if (!response.ok) throw new Error(`${file.name}: ${await this.problem(response)}`);
    const reader = response.body.getReader();
    const parts = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      onBytes(value.length);
    }
    return new File(parts, file.name, {
      type: response.headers.get('content-type') || '',
      lastModified: file.modified,
    });
  },

  /* Read a linked folder into the library. progress({ done, total, bytes, totalBytes, name }) as it goes.
     → { name, count } (how many videos and images it added) */
  async addFolder(link, progress = () => {}) {
    const id = this.folderId(link);
    if (!id) throw new Error('that is not a Drive folder link');
    const folder = await this.get(`/${id}`, { fields: 'id, name, mimeType' });
    if (folder.mimeType !== this.FOLDER_TYPE) throw new Error('that link is a file, not a folder');
    const name = folder.name.replace(/\//g, '-') || 'Drive';
    const listed = await this.list(id, name);
    const wanted = listed.filter((file) => Library.isVideo(file.name) || Images.isImage(file.name));
    if (!wanted.length) throw new Error(`no videos or images in "${name}"`);
    const state = this.load();
    state.folders = state.folders.filter((known) => known.id !== id);
    state.folders.push({ id, name });
    this.save();

    const totalBytes = wanted.reduce((sum, file) => sum + file.size, 0);
    let bytes = 0;
    let done = 0;
    let count = 0;
    const queue = [...wanted];
    const report = (current) => progress({ done, total: wanted.length, bytes, totalBytes, name: current });
    const worker = async () => {
      while (queue.length) {
        const file = queue.shift();
        report(file.name);
        const blob = await this.download(file, (n) => {
          bytes += n;
          report(file.name);
        });
        Library.add([{ file: blob, path: file.path }], { asFolders: true });
        count++;
        done++;
        report(file.name);
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.AT_ONCE, wanted.length) }, worker));
    return { name, count };
  },

  forget(id) {
    const state = this.load();
    state.folders = state.folders.filter((folder) => folder.id !== id);
    this.save();
  },
};
