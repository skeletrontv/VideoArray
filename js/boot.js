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
  // each step runs even if one before it fails (a panel's error with a saved project once kept the proxy maker
  // from starting); the error is thrown again a moment later, so it still shows in the console
  const steps = [
    () => Diagnostics.init(),
    () => Project.load(),
    () => Preview.init(),
    () => SecondScreen.init(),
    () => ShowKeeper.init(), // (before the launch window, which asks it whether a show was cut off)
    () => UI.init(),
    () => Recents.init(),
    () => UI.openLaunch(true), // the launch window, over the project from last time
    () => Tracking.init(),
    () => FaceClips.init(),
    () => Cameras.init(), // (opens no camera: each is off until it's switched on)
    () => ProxyMaker.init(),
    () => Moments.init(),
    () => (Library.restored = Library.restoreFolders()), // the folders and saved zips added last time, where Chrome still allows reading them
    () => Generator.restore(), // the test cards made last time
  ];
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      setTimeout(() => {
        throw error;
      });
    }
  }
})();
