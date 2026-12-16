/* boot.js: start-up (must load last).
 *
 * Defines: nothing
 */
'use strict';

(() => {
  if (!('VideoEncoder' in window) || !window.OffscreenCanvas) {
    document.body.innerHTML =
      '<p class="unsupported">VideoArray needs a recent Chrome or Edge (it uses WebCodecs to read and write video).</p>';
    return;
  }
  Project.load();
  Preview.init();
  UI.init();
  ProxyMaker.init();
  Moments.init();
  Library.restoreFolders(); // the folders added last time, where Chrome still allows reading them
  Generator.restore(); // the test cards made last time
})();
