/* panels/drive.js: "Google Drive" in the Library section: paste a shared folder's link and its videos (and
 * logos) are downloaded into the library, with the user's own Google API key.
 *
 * Adds to UI: buildDrive, refreshDrive, addDriveFolder
 *
 * The reading is Drive's (drive.js). Folded under "Google Drive" until opened (like the test cards).
 */
'use strict';

UI.DRIVE_HELP =
  'Load clips straight from a Google Drive folder that is shared with "anyone with the link". No sign-in: the page reads it with a Google API key of your own, which is free.\n\nGetting a key (once, about 3 minutes):\n1. Open console.cloud.google.com and sign in with any Google account.\n2. Make a project (the project picker at the top › New project; any name).\n3. APIs & Services › Library: find "Google Drive API" and press Enable.\n4. APIs & Services › Credentials › Create credentials › API key. Copy it.\n5. Optional but wise: edit the key and under API restrictions pick only "Google Drive API".\n6. Paste it in API key here and press Save.\n\nThe key stays in this browser only; it is not saved in projects or renders. Anyone with it could use your free quota, so don\'t share it.\n\nThen paste the folder\'s link (Share › Copy link in Drive) and press Add. Subfolders come too. The videos are downloaded into memory each time you load the folder (nothing is kept on disk), so big folders take a while; ↻ loads a linked folder again after reopening the app.';

Object.assign(UI, {
  buildDrive() {
    const state = Drive.load();
    const controls = (this.driveUi = {
      key: el('input', {
        type: 'password',
        placeholder: 'paste your API key',
        autocomplete: 'off',
        spellcheck: false,
        value: state.key,
      }),
      link: el('input', { type: 'text', placeholder: 'drive.google.com/drive/folders/…', spellcheck: false }),
      add: this.button('Add', () => this.addDriveFolder(controls.link.value), '.small'),
      status: el('div.note'),
      list: el('div.drive-list'),
    });
    controls.link.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.addDriveFolder(controls.link.value);
    });
    const box = el(
      'div.fold',
      { id: 'drive-box', dataset: { key: 'drive' } },
      el('div.fold-head', {}, el('span', {}, 'Google Drive'), el('span.fold-meta', {}, 'link')),
      el(
        'div.fold-body',
        {},
        this.row(
          'API key',
          controls.key,
          this.button(
            'Save',
            () => {
              Drive.setKey(controls.key.value);
              this.refreshDrive(Drive.load().key ? 'Key saved in this browser.' : 'Key removed.');
            },
            '.small'
          ),
          this.info(this.DRIVE_HELP)
        ),
        this.row('Folder', controls.link, controls.add),
        controls.status,
        controls.list
      )
    );
    ($('#generate-box') || $('#proxy-box') || $('#library-status')).after(box);
    this.refreshDrive();
  },

  /* the linked folders (↻ load again, × forget) and a status line */
  refreshDrive(status) {
    const controls = this.driveUi;
    const state = Drive.load();
    if (status !== undefined) controls.status.textContent = status;
    else if (!state.key) controls.status.textContent = 'Needs your own free API key: see [i].';
    controls.list.textContent = '';
    controls.list.append(
      ...state.folders.map((folder) =>
        el(
          'div.drive-row',
          {},
          el('span', { title: folder.id }, folder.name),
          this.button('↻', () => this.addDriveFolder(folder.id), '.small'),
          this.button(
            '×',
            () => {
              Drive.forget(folder.id);
              this.refreshDrive('');
            },
            '.small.quiet'
          )
        )
      )
    );
  },

  async addDriveFolder(link) {
    const controls = this.driveUi;
    if (controls.busy) return;
    if (controls.key.value.trim() !== Drive.load().key) Drive.setKey(controls.key.value);
    controls.busy = true;
    controls.add.disabled = true;
    controls.status.textContent = 'Reading the folder…';
    try {
      const { name, count } = await Drive.addFolder(link, ({ done, total, bytes, totalBytes }) => {
        const share = totalBytes ? bytes / totalBytes : done / total;
        controls.status.textContent = `${this.asciiBar(share, 12)} ${done}/${total} · ${(bytes / 1e6).toFixed(0)} of ${(totalBytes / 1e6).toFixed(0)} MB`;
      });
      controls.link.value = '';
      this.refreshDrive(`Added ${plural(count, 'file')} from "${name}".`);
    } catch (error) {
      this.refreshDrive(errorText(error));
    } finally {
      controls.busy = false;
      controls.add.disabled = false;
    }
  },
});
