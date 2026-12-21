/* images.js: the image library (logos and stills), kept apart from the video clips.
 *
 * Defines: IMAGE_EXTENSIONS, Images (add, remove, removeFolder, listFor…)
 *
 * PNG, WebP, JPEG, GIF (first frame) and SVG files are decoded once into ImageBitmaps, which draw on both the
 * preview canvas and the export's OffscreenCanvas. SVGs are drawn at 2048 px on their long side so they stay
 * sharp on a 4K frame. Ids are paths, as for clips ("Brand/logo-white.png"); a folder's id is its path, and
 * single files go into "Loose images". Images dropped on the page together with videos land here by extension.
 */
'use strict';

const IMAGE_EXTENSIONS = ['png', 'webp', 'jpg', 'jpeg', 'gif', 'svg', 'bmp', 'avif'];

const Images = {
  images: new Map(), //  id → { id, name, folderId, file, bitmap, width, height, status, url }
  folders: new Map(), // id → { id, name, imageIds: [] }
  LOOSE: 'Loose images',
  version: 0, //          bumped when images load (the tinted cache keys on it)

  isImage(name) {
    const extension = name.split('.').pop().toLowerCase();
    return IMAGE_EXTENSIONS.includes(extension) && !name.startsWith('._');
  },

  image(id) {
    return this.images.get(id) || null;
  },
  folder(id) {
    return this.folders.get(id) || null;
  },
  folderList() {
    return [...this.folders.values()].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  },

  /* the loaded images a source names: { kind: 'image', id } or { kind: 'images', id } (a folder) */
  listFor(source) {
    if (!source) return [];
    if (source.kind === 'image') {
      const image = this.image(source.id);
      return image && image.status === 'ready' ? [image] : [];
    }
    const folder = this.folder(source.id);
    if (!folder) return [];
    return folder.imageIds
      .map((id) => this.images.get(id))
      .filter((image) => image && image.status === 'ready');
  },

  /* entries: [{ file, path }] as for Library.add */
  add(entries) {
    const files = entries.filter((entry) => this.isImage(entry.file.name));
    files.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    for (const { file, path } of files) {
      const slash = path.lastIndexOf('/');
      const folderId = slash > 0 ? path.slice(0, slash) : this.LOOSE;
      const id = slash > 0 ? path : `${this.LOOSE}/${path}`;
      let folder = this.folder(folderId);
      if (!folder) {
        folder = { id: folderId, name: folderId.split('/').pop(), imageIds: [] };
        this.folders.set(folderId, folder);
      }
      const old = this.image(id);
      if (old) {
        if (old.url) URL.revokeObjectURL(old.url);
        if (old.bitmap) old.bitmap.close();
      } else {
        folder.imageIds.push(id);
      }
      const image = {
        id,
        name: file.name,
        folderId,
        file,
        bitmap: null,
        width: 0,
        height: 0,
        status: 'loading',
      };
      this.images.set(id, image);
      this.load(image)
        .catch((error) => {
          image.status = 'error';
          image.problem = errorText(error);
        })
        .finally(() => {
          this.version++;
          Bus.emit('images');
          Bus.emit('project', 'images'); // repaint
        });
    }
    for (const folder of this.folders.values())
      folder.imageIds.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (files.length) Bus.emit('images');
    return files.length;
  },

  /* take images out of the library (the files on disk stay); what named them shows "not loaded" */
  remove(ids) {
    if (Exporter.running) return 0;
    let count = 0;
    const emptied = []; // folders with nothing left: remembered ones are forgotten
    for (const id of ids) {
      const image = this.image(id);
      if (!image) continue;
      this.images.delete(id);
      const folder = this.folder(image.folderId);
      if (folder) {
        folder.imageIds = folder.imageIds.filter((other) => other !== id);
        if (!folder.imageIds.length) {
          this.folders.delete(folder.id);
          emptied.push(folder.id);
        }
      }
      if (image.bitmap) image.bitmap.close();
      Library.release(image);
      count++;
    }
    if (!count) return 0;
    Library.forgetEmptied('images', emptied, this.folders);
    Bundle.forgetEmptied();
    this.tintCache.clear();
    this.version++;
    Bus.emit('images');
    Bus.emit('project', 'images'); // repaint
    return count;
  },

  removeFolder(folderId) {
    const folder = this.folder(folderId);
    return folder ? this.remove([...folder.imageIds]) : 0;
  },

  /* Read an image file into a bitmap. An SVG is drawn at 2048 pixels on its long side, so it stays sharp when
     a logo is shown large. */
  async load(image) {
    image.url = URL.createObjectURL(image.file);
    if (/\.svg$/i.test(image.name)) {
      const element = new Image();
      element.src = image.url;
      await element.decode();
      let width = element.naturalWidth || 1024;
      let height = element.naturalHeight || 1024;
      const scale = 2048 / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext('2d').drawImage(element, 0, 0, width, height);
      image.bitmap = await createImageBitmap(canvas);
    } else {
      image.bitmap = await createImageBitmap(image.file);
    }
    image.width = image.bitmap.width;
    image.height = image.bitmap.height;
    image.status = 'ready';
  },

  /* The image in one solid colour, keeping its transparency (logo modes white / black / tint). Cached. */
  tintCache: new Map(),
  /* The image in one flat colour with its transparency kept (a logo in white, black or a tint); cached. */
  tinted(image, colour) {
    const key = `${image.id}|${colour}|${this.version}`;
    let canvas = this.tintCache.get(key);
    if (!canvas) {
      canvas = new OffscreenCanvas(image.width, image.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image.bitmap, 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, image.width, image.height);
      if (this.tintCache.size > 64) this.tintCache.clear();
      this.tintCache.set(key, canvas);
    }
    return canvas;
  },

  counts() {
    let ready = 0;
    let failed = 0;
    for (const image of this.images.values()) {
      if (image.status === 'ready') ready++;
      else if (image.status !== 'loading') failed++;
    }
    return { ready, failed, total: this.images.size };
  },
};
