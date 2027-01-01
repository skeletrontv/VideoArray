/* showkeeper-test.js: a show that was cut off goes on where it was (js/showkeeper.js). No clips.
 *
 *   node tools/showkeeper-test.js
 *
 * What is noted while it plays and cleared by a pause or by leaving; the launch window's Resume show; resume with a monitor
 * and a sound input, and what it does when they aren't there. Then a live input's hits of a whole night, asked for quickly.
 * (tools/show-keeper.ps1, which starts Chrome again from outside, needs Windows, or PowerShell for Linux.)
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (name, ok, more = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (${JSON.stringify(more)})`}`);
};

(async () => {
  const browser = await chromium.launch({
    channel: 'chromium', // (the headless shell knows no second monitor)
    args: [
      '--enable-unsafe-swiftshader',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--disable-popup-blocking', // (as start-show.bat)
      '--screen-info={0,0 1600x900}{1600,0 1280x720}',
    ],
  });
  const context = await browser.newContext({ viewport: null });
  const errors = [];
  const address = `file://${path.join(__dirname, '..', 'index.html')}`;
  const open = async (hash) => {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (error) => errors.push(error.stack));
    const cdp = await context.newCDPSession(page);
    const { targetInfo } = await cdp.send('Target.getTargetInfo');
    await cdp.send('Browser.grantPermissions', {
      permissions: ['windowManagement', 'audioCapture'],
      browserContextId: targetInfo.browserContextId,
    });
    await page.goto(address + hash);
    await page.waitForFunction(() => typeof UI !== 'undefined' && UI.view && Project.data);
    return page;
  };
  const note = (page) => page.evaluate(() => Saved.read(ShowKeeper.KEY));

  /* ── what is noted ── */
  let page = await open('#continue');
  check('nothing is noted before anything plays', (await note(page)) === null);
  await page.evaluate(() => {
    Project.data.name = 'Night';
    Project.data.playback = 'show';
    Project.changed('all');
    Project.save();
    UI.setView('sequencer');
    Clock.seek(500);
    Clock.play();
  });
  let now = await note(page);
  check('playing is, with its place and view', now && now.time >= 500 && now.view === 'sequencer', now);
  await page.evaluate(() => Clock.pause());
  check('a pause clears it', (await note(page)) === null);
  await page.evaluate(() => Clock.play());
  now = await note(page);
  await page.close({ runBeforeUnload: false });
  page = await open('#continue');
  check('and so does leaving', (await note(page)) === null, await note(page));

  /* ── cut off: the note is still there as the app opens ── */
  const cut = async (hash, change = {}) => {
    const left = { ...now, at: Date.now(), ...change };
    await page.evaluate(
      (left) => window.addEventListener('pagehide', () => Saved.write('videoarray.show', left)),
      left
    );
    await page.close();
    page = await open(hash);
  };
  await cut('');
  const button = () => page.locator('#launch button', { hasText: 'Resume show' });
  check('the launch window offers to go on', await button().isVisible());
  await button().click();
  await page.waitForFunction(() => Clock.playing);
  const there = await page.evaluate(() => [Clock.time, UI.view]);
  check(
    'and it plays from there, in its view',
    Math.abs(there[0] - now.time) < 20 && there[1] === 'sequencer',
    [there, now]
  );

  await cut('#continue', { screens: ['1600,0'], input: '' });
  const result = await page.evaluate(() => ShowKeeper.resume());
  check(
    'a monitor and the sound input come back',
    result.screens === 1 && result.input && !result.problems.length,
    result
  );
  now = await note(page);
  check('and are noted again', now.screens[0] === '1600,0' && now.input === '', now);
  check('once: there is nothing more to resume', (await page.evaluate(() => ShowKeeper.resume())) === null);
  const beat = await page.evaluate(async () => {
    const before = ShowKeeper.pulse();
    await new Promise((done) => setTimeout(done, 1500));
    return [before, ShowKeeper.pulse()];
  });
  check(
    'the pulse counts on',
    beat[1].frames > beat[0].frames && beat[1].playing && beat[1].screens === 1,
    beat
  );

  await cut('#continue', { screens: ['9999,0'], input: '' });
  const without = await page.evaluate(() => ShowKeeper.resume());
  now = await note(page);
  check(
    'a monitor that is gone stops nothing, and is asked for again the next time',
    without.screens === 0 && without.input && without.problems.length === 1 && now.screens[0] === '9999,0',
    [without, now]
  );
  await cut('', { at: Date.now() - 13 * 3600000 });
  check('a note of yesterday is not offered', (await button().count()) === 0);
  await cut('', { id: 'another' });
  check('nor one of another project', (await button().count()) === 0);

  /* ── a whole night of hits ── */
  const hits = await page.evaluate(() => {
    const was = [Sound.live, Sound.liveOn];
    const bass = Array.from({ length: 40000 }, (_, i) => ({ clock: i * 0.5 }));
    Sound.live = { times: { bass } };
    Sound.liveOn = () => true;
    const end = 20000;
    const got = Sound.hitsBetween(Project.data, 'bass', end - 2, end - 0.5);
    const began = performance.now();
    for (let i = 0; i < 2000; i++) Sound.hitsBetween(Project.data, 'bass', end - 2, end);
    const ms = performance.now() - began;
    [Sound.live, Sound.liveOn] = was;
    return { got, ms };
  });
  check('the hits of a stretch, in order', hits.got.join() === '19998,19998.5,19999', hits.got);
  check('found as quickly after hours', hits.ms < 200, hits.ms);

  check('no errors', !errors.length, errors);
  await browser.close();
  if (failed) process.exit(1);
  console.log('all fine');
})();
