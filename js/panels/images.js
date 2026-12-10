/* panels/images.js: the Logos & images section (left): the image library.
 *
 * Adds to UI: buildImages, openImageFolders, refreshImages, removeImages
 */
'use strict';

UI.SECTION_INFO.images =
  'Logos and other images (PNG, SVG, WebP, JPEG), kept apart from the clips. Images dropped on the page land here. ✕ on a row removes it from the library (the files stay on your computer).\n\nUse them in the Logos section, or drag an image or a folder of them onto a cell to make it an image cell: the image on a colour, like a channel ident (a folder cycles through its images).';

Object.assign(UI, {
  buildImages() {
    const input = (directory) =>
      el('input', {
        type: 'file',
        hidden: true,
        multiple: true,
        webkitdirectory: directory,
        accept: directory ? undefined : IMAGE_EXTENSIONS.map((extension) => '.' + extension).join(','),
        onchange: (event) => {
          Images.add(Library.fromInput(event.target.files));
          event.target.value = '';
        },
      });
    const folderInput = input(true);
    const fileInput = input(false);
    $('#image-actions').append(
      folderInput,
      fileInput,
      this.button('Add folder', () => folderInput.click()),
      this.button('Add files', () => fileInput.click())
    );
  },

  openImageFolders: new Set(),

  refreshImages() {
    const list = $('#image-list');
    list.textContent = '';
    const { ready, failed, total } = Images.counts();
    $('#image-status').textContent = total
      ? `${ready} image${ready === 1 ? '' : 's'}${failed ? ` · ${failed} can't load` : ''}`
      : 'No logos yet. Add a folder of PNG / SVG.';
    const drag = (source) => (event) => {
      event.dataTransfer.setData('application/x-videoarray', JSON.stringify(source));
      event.dataTransfer.effectAllowed = 'copy';
    };
    for (const folder of Images.folderList()) {
      const open = this.openImageFolders.has(folder.id);
      list.append(
        el(
          'div.folder',
          {
            draggable: true,
            title: `${folder.id}\nDrag onto a cell to make it an image cell`,
            ondragstart: drag({ kind: 'images', id: folder.id }),
            onclick: () => {
              open ? this.openImageFolders.delete(folder.id) : this.openImageFolders.add(folder.id);
              this.refreshImages();
            },
          },
          el('span.twisty', {}, open ? '▾' : '▸'),
          el('span.name', {}, folder.name),
          el('span.meta', {}, String(folder.imageIds.length)),
          this.removeButton('Remove this folder from the library (the files stay on your computer)', () =>
            this.removeImages(
              folder.imageIds,
              `the folder "${folder.name}" (${folder.imageIds.length} images)`,
              folder.id
            )
          )
        )
      );
      if (!open) continue;
      for (const id of folder.imageIds) {
        const image = Images.image(id);
        const bad = image.status === 'error';
        list.append(
          el(
            `div.clip.image-row${bad ? '.bad' : ''}`,
            {
              draggable: !bad,
              title: bad ? image.problem : `${image.name}\n${image.width}×${image.height}`,
              ondragstart: drag({ kind: 'image', id }),
            },
            image.url && !bad ? el('img.thumb', { src: image.url, alt: '' }) : el('span.thumb'),
            el('span.name', {}, image.name),
            el('span.meta', {}, image.status === 'loading' ? '…' : bad ? "can't load" : ''),
            this.removeButton('Remove this image from the library (the file stays on your computer)', () =>
              this.removeImages([id], `"${image.name}"`)
            )
          )
        );
      }
    }
  },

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
