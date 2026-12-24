/* The transition between views (js/viewmotion.js): the view changes at once and lies exactly as without a transition,
 * keys and clicks count on the way, a switch on the way starts from where things have got to, and nothing is left behind.
 * No clips. */
const { chromium } = require('playwright');
const path = require('path');

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed++;
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html'));

  await page.evaluate(() => {
    window.T = {
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      style: (name) => (Chrome.state.motion = name),
      // where everything lies in a view
      places: () =>
        [
          '#left',
          '#right',
          '#center',
          '#preview-stack',
          '#live-stage',
          '#live-view',
          '#transport',
          '#ruler',
          '#sequencer',
          '#browser',
        ]
          .concat('.live-gallery', '#left > *', '#right > *', '.seq-ruler')
          .flatMap((name) => [...document.querySelectorAll(name)])
          .map((node) =>
            ['x', 'y', 'width', 'height'].map((side) => Math.round(node.getBoundingClientRect()[side]))
          )
          .join(' '),
      left: () =>
        document.querySelectorAll('.view-floor, .view-cover, .view-ruler, .leaving').length +
        document.getAnimations().filter((one) => ViewMotion.running.includes(one)).length +
        (document.body.classList.contains('view-moving') ? 1 : 0),
    };
  });

  /* ── every view after every other, in every style, lies as it does without ── */
  const same = await page.evaluate(async () => {
    const keys = Object.keys(UI.VIEWS);
    const off = {};
    UI.showMiddle('composition');
    T.style('off');
    for (const key of [...keys, ...keys]) {
      UI.setView(key);
      await T.wait(60);
      off[key] = T.places();
    }
    const wrong = [];
    const pairs = keys.flatMap((a) => keys.filter((b) => b !== a).map((b) => [a, b]));
    const styles = Object.keys(ViewMotion.STYLES);
    for (const [index, [a, b]] of pairs.entries()) {
      const style = styles[index % styles.length];
      T.style('off');
      UI.setView(a);
      T.style(style);
      UI.setView(b);
      if (UI.view !== b || document.body.dataset.view !== b) wrong.push(`${a} → ${b}: not at once`);
      for (const one of ViewMotion.running) one.finish();
      await T.wait(60);
      if (T.left()) wrong.push(`${a} → ${b} (${style}): left ${T.left()}`);
      if (T.places() !== off[b]) wrong.push(`${a} → ${b} (${style}): lies elsewhere`);
    }
    return { wrong, pairs: pairs.length };
  });
  check(
    !same.wrong.length,
    `${same.pairs} switches end up as without a transition ${same.wrong.slice(0, 5).join('; ')}`
  );

  /* ── the bottom bars ── */
  const bars = await page.evaluate(async () => {
    const top = (name) => Math.round($(name).getBoundingClientRect().top);
    const start = (from, to) => {
      T.style('off');
      UI.setView(from);
      const old = {
        transport: top('#transport'),
        lanes: top('#sequencer'),
        picture: $('#preview-stack').getBoundingClientRect(),
      };
      T.style('slide');
      UI.setView(to);
      for (const one of ViewMotion.running) one.pause(); // (at its start)
      return old;
    };
    const out = {};
    let old = start('scenes', 'sequencer');
    out.lanes = top('#sequencer') === innerHeight;
    out.transport = top('#transport') === old.transport;
    const now = $('#preview-stack').getBoundingClientRect();
    out.picture = Math.abs(now.width - old.picture.width) < 1 && Math.abs(now.top - old.picture.top) < 1;
    old = start('sequencer', 'scenes');
    out.back =
      $('#sequencer').hidden && top('#sequencer') === old.lanes && top('#transport') === old.transport;
    old = start('scenes', 'sources');
    // the slim bar: into the ruler's place, the picture where it was; the tall one: up from behind the transport
    out.strip =
      top('#live-strip') > top('#transport') + 100 &&
      top('#transport') === old.transport &&
      JSON.stringify($('#preview-stack').getBoundingClientRect()) === JSON.stringify(old.picture);
    for (const one of ViewMotion.running) one.currentTime = 140; // (nearly there: it covers the old ruler)
    const spot = $('#ruler').parentNode.getBoundingClientRect();
    out.strip &&= !!document.elementFromPoint(spot.left + 40, spot.bottom - 40).closest('#live-strip');
    out.strip &&= getComputedStyle($('#live-strip')).zIndex === '1';
    UI.liveStage.bar = 'tall';
    UI.placeLive();
    start('scenes', 'sources');
    out.gallery = top('.live-bar') >= $('#transport').getBoundingClientRect().top;
    UI.liveStage.bar = 'slim';
    UI.placeLive();
    ViewMotion.stop();
    return out;
  });
  check(
    bars.lanes && bars.transport && bars.picture,
    'the lanes grow from the bottom edge, with the transport and the picture where they were'
  );
  check(bars.back, 'leaving the Sequencer, the lanes sink from where they were');
  check(bars.strip, "the Live view's slim bar rises into the ruler's place, and nothing else there moves");
  check(bars.gallery, "the Live view's gallery grows up from behind the transport");

  /* ── keys and clicks on the way ── */
  await page.evaluate(() => {
    T.style('off');
    UI.setView('scenes');
    T.style('scan');
    ViewMotion.slow = true;
  });
  await page.keyboard.press('3');
  await page.keyboard.press('7');
  const moving = await page.evaluate(() => [UI.view, ViewMotion.moving].join());
  check(moving === 'sequencer,true', `two keys in a row: the second counts at once (${moving})`);
  await page.waitForTimeout(300);
  const jump = await page.evaluate(() => {
    const top = () => $('#sequencer').getBoundingClientRect().top;
    const [before, floor] = [top(), innerHeight];
    UI.setView('scenes');
    for (const one of ViewMotion.running) one.pause();
    return { before, after: top(), floor };
  });
  check(
    jump.before < jump.floor && Math.abs(jump.before - jump.after) < 12,
    `turning back on the way starts where the lanes had got to (${Math.round(jump.before)} → ${Math.round(jump.after)})`
  );
  await page.evaluate(() => {
    ViewMotion.stop();
    UI.setView('render');
  });
  await page.locator('#view-tabs [data-view=scenes]').click({ timeout: 1000 });
  await page.evaluate(() => $('#play').scrollIntoView());
  const box = await page.locator('section[data-key=presets] h2').boundingBox();
  await page.mouse.click(box.x + 60, box.y + box.height / 2); // under the curtain still
  const clicked = await page.evaluate(() => [
    UI.view,
    ViewMotion.moving,
    $('section[data-key=presets]').classList.contains('collapsed'),
  ]);
  check(
    clicked.join() === 'scenes,true,true',
    `a tab and a section head clicked on the way (${clicked.join()})`
  );
  await page.evaluate(() => {
    ViewMotion.stop();
    ViewMotion.slow = false;
  });

  /* ── by itself ── */
  await page.keyboard.press('7');
  await page.waitForTimeout(600);
  check((await page.evaluate(() => T.left())) === 0, 'it ends by itself, and leaves nothing');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('2');
  check(await page.evaluate(() => UI.view === 'scenes' && !ViewMotion.moving), 'less motion asked for: none');

  /* ── the Live view: the slim bar and the switch in the middle ── */
  await page.keyboard.press('4');
  const live = await page.evaluate(async () => {
    const place = (name) =>
      ['x', 'y', 'width', 'height'].map((side) => Math.round($(name).getBoundingClientRect()[side])).join();
    const out = { opens: UI.liveStage.middle, composition: place('#preview-stack') };
    UI.showMiddle('live');
    await T.wait(200);
    out.live = place('#live-canvas');
    UI.showMiddle('composition');
    UI.liveStage.group = 'maps';
    UI.refreshLiveView();
    await T.wait(100);
    return out;
  });
  check(live.opens === 'composition', 'Live opens on the composition');
  check(live.composition === live.live, `the live preview lies where the composition does (${live.live})`);
  const cards = await page.locator('#live-strip .live-cards').boundingBox();
  const scrolled = () => page.evaluate(() => Math.round($('.live-cards').scrollLeft));
  await page.mouse.move(cards.x + 300, cards.y + 30);
  await page.mouse.wheel(0, 150);
  await page.waitForTimeout(150);
  const wheel = await scrolled();
  await page.mouse.down();
  await page.mouse.move(cards.x + 200, cards.y + 30, { steps: 4 });
  await page.mouse.up();
  const drag = await scrolled();
  const picked = () => page.evaluate(() => [Project.data.generators.length, UI.liveStage.middle].join());
  check(
    wheel > 0 && drag === wheel + 100,
    `the thumbnails go sideways with the wheel (${wheel}) and dragged (${drag})`
  );
  check((await picked()) === '0,composition', 'a drag picks nothing');
  await page.mouse.click(cards.x + 300, cards.y + 30);
  check((await picked()) === '1,live', 'a click picks one, and shows it');
  await page.evaluate(() => {
    $('.live-cards').scrollLeft = 0;
    UI.startLive('radar');
    UI.setView('scenes');
    UI.setView('sources');
  });
  const seen = await page.evaluate(() => {
    const [node, box] = [$('.live-card.on'), $('.live-cards')].map((one) => one.getBoundingClientRect());
    return node.left >= box.left - 1 && node.right <= box.right + 1 && UI.liveStage.middle === 'live';
  });
  check(seen, 'the picked one is kept in view, and the middle remembered, after a look at another tab');

  check(!errors.length, `no errors ${errors.slice(0, 3).join(' | ')}`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
