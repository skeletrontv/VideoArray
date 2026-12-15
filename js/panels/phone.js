/* panels/phone.js: the phone app. On a narrow screen (PHONE, core.js) the same app shows one vertical picture
 * in the top third and, under it, a pane with big folder tabs: Library, Scene, Logos, Output (UI.PHONE_VIEWS,
 * used by panels/views.js instead of VIEWS). No wall, grid, sequencer or ffmpeg: rows that only make sense on a
 * computer are marked with UI.desk and hidden by the phone styles (html.phone, the end of videoarray.css).
 *
 * Adds to UI: PHONE_VIEWS, desk, buildPhone, shareButton, refreshShare
 *
 * buildPhone (from UI.init, before buildViews) puts the view tabs and both side panels into one scrolling pane
 * (#pane) under the preview. After a render the Output tab offers Share (navigator.share with the MP4 the render
 * also downloads, Exporter.lastFile), which on a phone goes straight to YouTube, Instagram, TikTok or Photos.
 */
'use strict';

if (PHONE) document.documentElement.classList.add('phone');

Object.assign(UI, {
  /* Section and group data-keys per tab, as in VIEWS. Scene's preset list comes after its settings. */
  PHONE_VIEWS: {
    library: { label: 'Library', left: ['library'], right: ['generate'] },
    scenes: { label: 'Scene', left: ['presets'], right: ['reel', 'g-global'] },
    logos: { label: 'Logos', left: ['images'], right: ['logos'] },
    render: { label: 'Output', left: ['project', 'preview'], right: ['g-output'] },
  },

  /* Mark `node` as a computer-only control (hidden in the phone app). → node */
  desk(node) {
    node.classList.add('desk');
    return node;
  },

  /* The phone layout: the tabs and both panels in one pane under the preview. The Logos section leaves the
     Global group for a tab of its own, with the logo files over it. */
  buildPhone() {
    if (!PHONE) return;
    $('#right').prepend($('section[data-key=logos]'));
    const pane = el('div', { id: 'pane' }, $('#view-tabs'), $('#left'), $('#right'));
    $('#center').after(pane);
  },

  /* Share (after a render): hands the finished MP4 to the phone's share sheet. */
  shareButton() {
    const button = this.button(
      'Share video…',
      async () => {
        const file = Exporter.lastFile;
        if (!file) return;
        try {
          await navigator.share({ files: [file], title: file.name });
        } catch (error) {
          if (error && error.name !== 'AbortError') this.exportUi.message.textContent = errorText(error);
        }
      },
      '.wide'
    );
    button.hidden = true;
    return button;
  },

  refreshShare() {
    const button = this.exportUi && this.exportUi.share;
    if (!button) return;
    const file = Exporter.lastFile;
    button.hidden = !(
      PHONE &&
      file &&
      !Exporter.running &&
      navigator.canShare &&
      navigator.canShare({ files: [file] })
    );
  },
});
