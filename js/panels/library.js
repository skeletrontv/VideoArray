/* panels/library.js: the Library section (left): adding clips and folders, the clip list, proxies, removing, and the clip inspector (in/out points, favourites).
 *
 * Adds to UI: buildLibrary, refreshProxies, openFolders, refreshLibrary, refreshMarks, removeButton, confirmRemoval, removeClips, removeLibraryFolder, closeInspector, inspecting, inspectClip, marks, tidyMarks, toggleFavourite, refreshInspector
 */
'use strict';

UI.SECTION_INFO.library =
  'Add folders or single files, or drop them anywhere on the page.\n\nDrag a folder or clip onto a cell to assign it. Drop on a selected cell to assign it to every selected cell. Click a clip for in/out points; ☆ makes it a favourite; ✕ (shown under the pointer) removes a clip or a whole folder from the library: the files stay on your computer, and cells that used it show "not loaded" until you add it again.\n\nChrome plays 8-bit H.264 (MP4 or MOV), VP9 and AV1, and HEVC where the computer has a decoder. It can\'t play ProRes, DNxHR, DVCPRO HD, HAP, AVC-Intra or 10-bit / 4:2:2 H.264, which cameras and editing software often put in MOVs: those show in red with their codec (hover for more).\n\nThese still play: with the ffmpeg helper running (start-ffmpeg-helper.bat, needs ffmpeg: winget install ffmpeg), the app makes a proxy of each one that plays everywhere (see Make proxies). For full-size copies, drag the folder onto make-playable-copies.bat: it writes H.264 copies into a "playable" folder beside the originals.';

Object.assign(UI, {
  buildLibrary() {
    const folderInput = el('input', {
      type: 'file',
      hidden: true,
      webkitdirectory: true,
      multiple: true,
      onchange: (event) => {
        Library.add(Library.fromInput(event.target.files));
        event.target.value = '';
      },
    });
    const fileInput = el('input', {
      type: 'file',
      hidden: true,
      multiple: true,
      accept: VIDEO_EXTENSIONS.map((extension) => '.' + extension).join(','),
      onchange: (event) => {
        Library.add(Library.fromInput(event.target.files));
        event.target.value = '';
      },
    });
    $('#library-actions').append(
      folderInput,
      fileInput,
      this.button('Add folder', () => folderInput.click(), '.primary'),
      this.button('Add files', () => fileInput.click())
    );
    // proxies: small copies for speed, made by the app (ProxyMaker) or found in a "proxies" folder
    const set = (change) => {
      change(Project.data.proxies);
      Schedule.mediaChanged();
      Project.changed('proxies');
    };
    const P = (this.proxyUi = {
      make: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.make = event.target.checked)),
      }),
      height: this.select(
        [240, 360, 480, 720].map((h) => [String(h), `${h}p`]),
        (value) => set((x) => (x.height = Number(value)))
      ),
      preview: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.preview = event.target.checked)),
      }),
      render: this.select(
        [
          ['cells', 'Proxy, not spans'],
          ['all', 'Proxy everywhere'],
          ['never', 'Full-size clips'],
        ],
        (value) => set((x) => (x.render = value))
      ),
      status: el('div.proxy-status'),
      pause: this.button('Pause', () => ProxyMaker.pause(!ProxyMaker.paused)),
      clear: this.button('Clear unused', async () => {
        const removed = await ProxyMaker.clearUnused();
        P.note = removed ? `cleared ${removed}` : 'nothing unused';
        this.refreshProxies();
      }),
      kept: el('span.unit'),
    });
    P.box = el(
      'div',
      { id: 'proxy-box' },
      this.check(
        P.make,
        'Make proxies',
        "Proxies are small copies of your clips that the preview plays instead, so many cells stay smooth: decoding a 240p copy is a tiny fraction of the work of a full-size clip.\n\nThey are made here, one clip at a time, as soon as you add a folder: no files are written beside your clips. They are kept in Chrome's own storage, so adding the same folder again later finds them straight away. Clear unused forgets the ones made from clips that aren't in the library now.\n\nClips Chrome can't play (ProRes, DVCPRO HD, DNxHR…) need the ffmpeg helper running (start-ffmpeg-helper.bat): they are sent to it and come back as proxies that play everywhere.\n\nClips above 30 frames a second get proxies at half the rate (60 → 30, 50 → 25; faster ones less), since the preview draws at most 30 a second by default. A render at a higher frame rate reads the full-size clip instead.\n\nClips already no taller than 1.5 × the proxy size don't need one. A \"proxies\" folder of your own (make-proxies.bat) still works and wins over the ones made here.\n\nRender with: proxies in single cells and the full-size clip where one clip spans several cells (the default), proxies everywhere (fastest), or always the full-size clips."
      ),
      this.row('Proxy size', P.height),
      this.check(P.preview, 'Preview with proxies'),
      this.row('Render with', P.render),
      P.status,
      el('div.row-controls.proxy-actions', {}, P.pause, P.clear, P.kept)
    );
    $('#library-status').after(P.box);
    Bus.on('proxymaker', () => this.refreshProxies());
  },

  refreshProxies() {
    const P = this.proxyUi;
    const proxies = Project.data.proxies;
    P.box.hidden = !Media.clips.size && !Media.proxies.size;
    P.make.checked = proxies.make;
    P.height.value = String(proxies.height);
    P.height.disabled = !proxies.make;
    P.preview.checked = proxies.preview;
    P.render.value = proxies.render;

    const job = ProxyMaker.current;
    const waiting = ProxyMaker.queue.length;
    const forHelper = ProxyMaker.helperWaiting();
    const lines = [];
    if (job) {
      const what = job.stage === 'sending' ? 'sending to ffmpeg' : job.way === 'helper' ? 'ffmpeg' : 'making';
      lines.push(
        `${what} ${job.clip.name} ${Math.round(job.progress * 100)}%${waiting ? ` · ${waiting} to go` : ''}`
      );
    } else if (ProxyMaker.paused && waiting) {
      lines.push(`paused · ${waiting} to go`);
    } else if (waiting > forHelper && Exporter.running) {
      lines.push(`waiting for the render · ${waiting} to go`);
    }
    if (forHelper && !ProxyMaker.helperReady()) {
      const status = FfmpegHelper.status;
      lines.push(
        status && !status.proxies
          ? `${forHelper} need the ffmpeg helper: close its window and start it again (it's an older version)`
          : status && !status.ffmpeg
            ? `${forHelper} need ffmpeg: install it (winget install ffmpeg), then restart the helper`
            : `${forHelper} can't play here: start start-ffmpeg-helper.bat to convert them`
      );
    }
    const failed = ProxyMaker.failed.size;
    if (failed) lines.push(`${failed} failed (hover a red clip for why)`);
    if (ProxyMaker.storeProblem) lines.push(ProxyMaker.storeProblem);
    P.status.textContent = lines.join('\n');
    P.status.hidden = !lines.length;
    P.pause.textContent = ProxyMaker.paused ? 'Resume' : 'Pause';
    P.pause.hidden = !(ProxyMaker.paused || job || waiting);
    const { count, bytes } = ProxyMaker.stored;
    P.kept.textContent = `${P.note ? `${P.note} · ` : ''}kept ${count} · ${
      bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`
    }`;
    P.note = '';
  },

  openFolders: new Set(),

  refreshLibrary() {
    const list = $('#library-list');
    list.textContent = '';
    const folders = Media.folderList();
    const { ready, waiting, failed } = Library.counts();
    const { proxies } = Library.counts();
    $('#library-status').textContent = folders.length
      ? `${ready} clips ready${proxies ? ` · ${proxies} proxies` : ''}${waiting ? ` · reading ${waiting}` : ''}${
          failed ? ` · ${failed} can't play` : ''
        }`
      : 'No clips yet. Add or drop a folder.';
    this.refreshProxies();

    const dragSource = (source) => (event) => {
      event.dataTransfer.setData('application/x-videoarray', JSON.stringify(source));
      event.dataTransfer.effectAllowed = 'copy';
    };

    for (const folder of folders) {
      const open = this.openFolders.has(folder.id);
      const clips = folder.clipIds.map((id) => Media.clip(id));
      const length = clips.reduce((sum, clip) => sum + (clip.status === 'ready' ? clip.duration : 0), 0);
      const head = el(
        'div.folder',
        {
          draggable: true,
          title: `${folder.id}\nDrag onto a cell, or onto selected cells`,
          ondragstart: dragSource({ kind: 'folder', id: folder.id }),
          onclick: () => {
            open ? this.openFolders.delete(folder.id) : this.openFolders.add(folder.id);
            this.refreshLibrary();
          },
        },
        el('span.twisty', {}, open ? '▾' : '▸'),
        el('span.name', {}, folder.name),
        el('span.meta', {}, `${clips.length} · ${fmtTime(length, 0)}`),
        this.removeButton('Remove this folder from the library (the files stay on your computer)', () =>
          this.removeLibraryFolder(folder)
        )
      );
      list.append(head);
      if (!open) continue;
      const marks = Project.data.clipMarks;
      for (const clip of clips) {
        const problem = clip.status !== 'ready' && clip.status !== 'probing';
        const mark = marks[clip.id];
        const trimmed = clip.status === 'ready' ? Media.trimmed(clip) : clip;
        const thumb = el('img.clip-thumb', { alt: '', src: clip.thumb || undefined });
        if (!clip.thumb) Library.thumbnail(clip);
        list.append(
          el(
            `div.clip${problem ? '.bad' : ''}${this.inspecting === clip.id ? '.inspecting' : ''}`,
            {
              draggable: !problem,
              dataset: { clip: clip.id },
              title:
                (problem
                  ? clip.problem
                  : `${clip.name}\n${clip.width}×${clip.height} ${clip.codec}\nClick for in/out points; drag onto a cell`) +
                (clip.proxyProblem ? `\nNo proxy: ${clip.proxyProblem}` : ''),
              ondragstart: dragSource({ kind: 'clip', id: clip.id }),
              onclick: (event) => !problem && !event.target.closest('button') && this.inspectClip(clip.id),
            },
            thumb,
            el('span.name', {}, clip.name),
            el(
              'span.meta',
              {},
              clip.status === 'probing'
                ? '…'
                : problem
                  ? `✕ ${(clip.codecLabel || "can't play").replace(/ \(.*\)$/, '')}`
                  : `${Media.proxyFor(clip) ? `${Media.proxyFor(clip).height}p ` : ''}${
                      trimmed.trimmed ? '[ ] ' : ''
                    }${fmtTime(trimmed.duration, 1)}`
            ),
            problem
              ? null
              : el(
                  `button.star${mark && mark.fav ? '.on' : ''}`,
                  {
                    type: 'button',
                    title: 'Favourite: favourites can fill cells (★ Favourites) and feed swaps',
                    onclick: () => this.toggleFavourite(clip.id),
                  },
                  mark && mark.fav ? '★' : '☆'
                ),
            this.removeButton('Remove this clip from the library (the file stays on your computer)', () =>
              this.removeClips([clip.id], `"${clip.name}"`)
            )
          )
        );
      }
    }
  },

  /* stars and lengths in the library rows, changed in place (a rebuild would swallow a click in progress) */
  refreshMarks() {
    const marks = Project.data.clipMarks;
    for (const row of document.querySelectorAll('#library-list .clip[data-clip]')) {
      const clip = Media.clip(row.dataset.clip);
      if (!clip || clip.status !== 'ready') continue;
      const mark = marks[clip.id];
      const star = row.querySelector('button.star');
      if (star) {
        star.textContent = mark && mark.fav ? '★' : '☆';
        star.classList.toggle('on', !!(mark && mark.fav));
      }
      const trimmed = Media.trimmed(clip);
      const proxy = Media.proxyFor(clip);
      row.querySelector('.meta').textContent = `${proxy ? `${proxy.height}p ` : ''}${
        trimmed.trimmed ? '[ ] ' : ''
      }${fmtTime(trimmed.duration, 1)}`;
    }
  },

  removeButton(title, onClick) {
    return el(
      'button.remove',
      {
        type: 'button',
        title,
        'aria-label': title,
        onclick: (event) => {
          event.stopPropagation(); // a folder row would open or close
          onClick();
        },
      },
      '✕'
    );
  },

  /* ask first when cells or settings use it; → whether to go ahead */
  confirmRemoval(what, usage) {
    if (Exporter.running) return false;
    if (!usage.cells && !usage.settings) return true;
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const users = [
      usage.cells && plural(usage.cells, 'cell'),
      usage.settings && plural(usage.settings, 'setting'),
    ]
      .filter(Boolean)
      .join(' and ');
    return window.confirm(
      `Remove ${what} from the library?\n\n${users} use${usage.cells + usage.settings === 1 ? 's' : ''} it: ` +
        'they\'ll show "not loaded" until you add it again.\n\nThe files on your computer won\'t be touched.'
    );
  },

  removeClips(ids, what) {
    const gone = new Set(ids);
    const usage = Library.usage((source) => source.kind === 'clip' && gone.has(source.id));
    if (!this.confirmRemoval(what, usage)) return;
    if (gone.has(this.inspecting)) this.closeInspector();
    Library.remove(ids);
  },

  removeLibraryFolder(folder) {
    const gone = new Set(folder.clipIds);
    const usage = Library.usage(
      (source) =>
        (source.kind === 'folder' && source.id === folder.id) ||
        (source.kind === 'clip' && gone.has(source.id)),
      [folder.id]
    );
    const what = `the folder "${folder.name}" (${folder.clipIds.length} clip${folder.clipIds.length === 1 ? '' : 's'})`;
    if (!this.confirmRemoval(what, usage)) return;
    if (gone.has(this.inspecting)) this.closeInspector();
    this.openFolders.delete(folder.id);
    Library.removeFolder(folder.id);
  },

  closeInspector() {
    this.inspecting = null;
    if (this.inspector) {
      const video = this.inspector.video;
      video.pause();
      video.removeAttribute('src');
      video.load();
      this.inspector = null;
    }
    this.refreshInspector();
  },

  inspecting: null,

  inspectClip(id) {
    this.inspecting = this.inspecting === id ? null : id;
    for (const row of document.querySelectorAll('#library-list .clip[data-clip]'))
      row.classList.toggle('inspecting', row.dataset.clip === this.inspecting);
    this.refreshInspector();
  },

  marks(id) {
    const marks = Project.data.clipMarks;
    return marks[id] || (marks[id] = { in: 0, out: 0, fav: false });
  },

  /* drop marks that say nothing, so the project stays small */
  tidyMarks(id) {
    const marks = Project.data.clipMarks;
    const mark = marks[id];
    if (mark && !mark.fav && !(mark.in > 0) && !(mark.out > 0)) delete marks[id];
  },

  toggleFavourite(id) {
    const mark = this.marks(id);
    mark.fav = !mark.fav;
    this.tidyMarks(id);
    Project.changed('marks');
  },

  refreshInspector() {
    const box = $('#clip-inspector');
    const clip = this.inspecting && Media.clip(this.inspecting);
    if (!clip || clip.status !== 'ready') {
      box.hidden = true;
      const video = box.querySelector('video');
      if (video) video.pause();
      return;
    }
    box.hidden = false;
    let ui = this.inspector;
    if (!ui || ui.id !== clip.id) {
      box.textContent = '';
      const set = (change) => {
        change(this.marks(clip.id));
        this.tidyMarks(clip.id);
        Project.changed('marks');
      };
      const video = el('video', { src: Library.clipUrl(clip), controls: true, muted: true, preload: 'auto' });
      video.muted = true;
      ui = this.inspector = {
        id: clip.id,
        video,
        in: this.number({ min: 0, step: 0.01 }, (value) =>
          set((m) => (m.in = clamp(value || 0, 0, clip.duration)))
        ),
        out: this.number({ min: 0, step: 0.01 }, (value) =>
          set((m) => (m.out = value > 0 ? clamp(value, 0, clip.duration) : 0))
        ),
        fav: this.button('☆', () => this.toggleFavourite(clip.id), '.small'),
        length: el('span.unit'),
      };
      // play between the in and out points
      video.addEventListener('timeupdate', () => {
        const mark = Project.data.clipMarks[clip.id];
        if (mark && mark.out > 0 && video.currentTime >= mark.out) video.currentTime = mark.in || 0;
      });
      box.append(
        el(
          'div.inspector-head',
          {},
          el('span.name', {}, clip.name),
          ui.fav,
          this.button('×', () => this.inspectClip(clip.id), '.small.quiet')
        ),
        video,
        this.row(
          'In',
          ui.in,
          this.button('Set', () => set((m) => (m.in = Math.round(video.currentTime * 100) / 100)), '.small')
        ),
        this.row(
          'Out',
          ui.out,
          this.button('Set', () => set((m) => (m.out = Math.round(video.currentTime * 100) / 100)), '.small')
        ),
        el(
          'div.buttons',
          {},
          ui.length,
          this.button('Clear in/out', () => set((m) => Object.assign(m, { in: 0, out: 0 })), '.small.quiet')
        )
      );
    }
    const mark = Project.data.clipMarks[clip.id] || { in: 0, out: 0, fav: false };
    if (document.activeElement !== ui.in) ui.in.value = mark.in || 0;
    if (document.activeElement !== ui.out) ui.out.value = mark.out > 0 ? mark.out : '';
    ui.out.placeholder = fmtTime(clip.duration, 2);
    ui.fav.textContent = mark.fav ? '★' : '☆';
    ui.fav.classList.toggle('on', !!mark.fav);
    const trimmed = Media.trimmed(clip);
    ui.length.textContent = `plays ${fmtTime(trimmed.duration, 2)} of ${fmtTime(clip.duration, 2)}`;
  },
});
