/* panels/images.js: the Logos & images section (left panel): the image library (logos and stills), kept apart
 * from the clips.
 *
 * Adds to UI: buildImages, refreshImages, imageFolderRow, imageRow, removeImages
 *
 * The images are Images' (images.js). Rows drag onto cells like clips do: a folder as { kind: 'images', id }
 * (the cell cycles through it), one image as { kind: 'image', id }. The Logos section uses them too.
 */
'use strict';

UI.SECTION_INFO.images =
  'Logos and other images (PNG, SVG, WebP, JPEG), kept apart from the clips. Images dropped on the page land here. ✕ on a row removes it from the library (the files stay on your computer).\n\nUse them in the Logos section, or drag an image or a folder of them onto a cell to make it an image cell: the image on a colour, like a channel ident (a folder cycles through its images).';

Object.assign(UI, {
  openImageFolders: new Set(), // the image folders shown open in the list (by id)

  buildImages() {
    // the two buttons open hidden file inputs
    const picker = (directory) =>
      el('input', {
        type: 'file',
        hidden: true,
        multiple: true,
        webkitdirectory: directory,
        accept: directory ? undefined : IMAGE_EXTENSIONS.map((extension) => '.' + extension).join(','),
        onchange: (event) => {
          Images.add(Library.fromInput(event.target.files));
          event.target.value = ''; // so picking the same folder again still counts as a change
        },
      });
    const folderInput = picker(true);
    const fileInput = picker(false);
    $('#image-actions').append(
      folderInput,
      fileInput,
      this.button('Add folder', () => this.addFolder('images', folderInput)),
      this.button('Add files', () => fileInput.click())
    );
  },

  /* One row per folder (click to open it), and one per image in the open folders. */
  refreshImages() {
    const { ready, failed, total } = Images.counts();
    $('#image-status').textContent = total
      ? `${plural(ready, 'image')}${failed ? ` · ${failed} can't load` : ''}`
      : 'No logos yet. Add a folder of PNG / SVG.';
    const list = $('#image-list');
    list.textContent = '';
    for (const folder of Images.folderList()) {
      list.append(this.imageFolderRow(folder));
      if (this.openImageFolders.has(folder.id))
        list.append(...folder.imageIds.map((id) => this.imageRow(Images.image(id))));
    }
  },

  imageFolderRow(folder) {
    const open = this.openImageFolders.has(folder.id);
    return el(
      'div.folder',
      {
        draggable: true,
        title: `${folder.id}\nDrag onto a cell to make it an image cell`,
        ondragstart: this.dragSource({ kind: 'images', id: folder.id }),
        onclick: () => {
          if (open) this.openImageFolders.delete(folder.id);
          else this.openImageFolders.add(folder.id);
          this.refreshImages();
        },
      },
      el('span.twisty', {}, open ? '▾' : '▸'),
      el('span.name', {}, folder.name),
      el('span.meta', {}, String(folder.imageIds.length)),
      this.removeButton('Remove this folder from the library (the files stay on your computer)', () =>
        this.removeImages(
          folder.imageIds,
          `the folder "${folder.name}" (${plural(folder.imageIds.length, 'image')})`,
          folder.id
        )
      )
    );
  },

  /* An image row: thumbnail, name (… while it loads, "can't load" in red if it didn't) and ✕. */
  imageRow(image) {
    const bad = image.status === 'error';
    return el(
      `div.clip.image-row${bad ? '.bad' : ''}`,
      {
        draggable: !bad,
        title: bad ? image.problem : `${image.name}\n${image.width}×${image.height}`,
        ondragstart: this.dragSource({ kind: 'image', id: image.id }),
      },
      image.url && !bad ? el('img.thumb', { src: image.url, alt: '' }) : el('span.thumb'),
      el('span.name', {}, image.name),
      el('span.meta', {}, image.status === 'loading' ? '…' : bad ? "can't load" : ''),
      this.removeButton('Remove this image from the library (the file stays on your computer)', () =>
        this.removeImages([image.id], `"${image.name}"`)
      )
    );
  },

  /* Remove images (or, with folderId, a whole folder), asking first when cells or logos use them. */
  removeImages(ids, what, folderId = null) {
    const gone = new Set(ids);
    const usage = Library.usage(
      (source) =>
        (source.kind === 'image' && gone.has(source.id)) ||
        (source.kind === 'images' && source.id === folderId)
    );
    if (!this.confirmRemoval(what, usage)) return;
    if (folderId) this.openImageFolders.delete(folderId);
    Images.remove(ids);
  },
});
