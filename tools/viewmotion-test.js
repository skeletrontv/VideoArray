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
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '#continue');

  await page.evaluate(() => {
    window.T = {
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      motion: (on) => (ViewMotion.on = on),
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
          .concat('#live-strip', '#left > *', '#right > *', '.seq-ruler')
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

  /* ── every view after every other, lies as it does without ── */
  const same = await page.evaluate(async () => {
    const keys = Object.keys(UI.VIEWS);
    const off = {};
    UI.showMiddle('composition');
    T.motion(false);
    for (const key of [...keys, ...keys]) {
      UI.setView(key);
      await T.wait(60);
      off[key] = T.places();
    }
    const wrong = [];
    const pairs = keys.flatMap((a) => keys.filter((b) => b !== a).map((b) => [a, b]));
    for (const [a, b] of pairs) {
      T.motion(false);
      UI.setView(a);
      T.motion(true);
      UI.setView(b);
      if (UI.view !== b || document.body.dataset.view !== b) wrong.push(`${a} → ${b}: not at once`);
      for (const one of ViewMotion.running) one.finish();
      await T.wait(60);
      if (T.left()) wrong.push(`${a} → ${b}: left ${T.left()}`);
      if (T.places() !== off[b]) wrong.push(`${a} → ${b}: lies elsewhere`);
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
      T.motion(false);
      UI.setView(from);
      const old = {
        transport: top('#transport'),
        lanes: top('#sequencer'),
        picture: $('#preview-stack').getBoundingClientRect(),
      };
      T.motion(true);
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
    // the Live view's bar: into the ruler's place, the picture where it was
    out.strip =
      top('#live-strip') > top('#transport') + 100 &&
      top('#transport') === old.transport &&
      JSON.stringify($('#preview-stack').getBoundingClientRect()) === JSON.stringify(old.picture);
    for (const one of ViewMotion.running) one.currentTime = 135; // (nearly there: it covers the old ruler)
    const spot = $('#ruler').parentNode.getBoundingClientRect();
    out.strip &&= !!document.elementFromPoint(spot.left + 40, spot.bottom - 40).closest('#live-strip');
    out.strip &&= getComputedStyle($('#live-strip')).zIndex === '1';
    // the Library's file browser: the same way
    old = start('scenes', 'library');
    const picture = $('#preview-stack').getBoundingClientRect();
    out.files =
      top('#browser') === innerHeight &&
      top('#transport') === old.transport &&
      Math.abs(picture.width - old.picture.width) < 1;
    ViewMotion.stop();
    out.files &&= $('#preview-stack').offsetWidth > 300 && top('#browser') > innerHeight / 3;
    const files = top('#browser');
    start('library', 'scenes');
    out.files &&= top('#browser') === files && $('#browser').classList.contains('leaving');
    old = start('sequencer', 'library');
    out.between = top('#browser') === old.lanes && !!$('.view-cover.bar') && $('#sequencer').hidden;
    ViewMotion.stop();
    out.between &&= !$('.view-cover.bar');
    return out;
  });
  check(bars.files, "the Library's file browser grows from the bottom edge, and sinks from where it was");
  check(bars.between, "from the Sequencer to the Library one bar takes the other's place");
  check(
    bars.lanes && bars.transport && bars.picture,
    'the lanes grow from the bottom edge, with the transport and the picture where they were'
  );
  check(bars.back, 'leaving the Sequencer, the lanes sink from where they were');
  check(bars.strip, "the Live view's bar rises into the ruler's place, and nothing else there moves");

  /* ── keys and clicks on the way ── */
  await page.evaluate(() => {
    T.motion(false);
    UI.setView('scenes');
    T.motion(true);
    ViewMotion.rate = 8;
  });
  await page.keyboard.press('3');
  await page.keyboard.press('5');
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
  await page.mouse.click(box.x + 60, box.y + box.height / 2); // under the noise still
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
    ViewMotion.rate = 1;
  });

  /* ── no empty strip under the transport ── */
  const strips = [];
  const size = page.viewportSize();
  await page.evaluate(() => {
    T.motion(false);
    UI.addRandomBar(); // (its settings make the right panel tall)
  });
  for (const [width, height] of [
    [1917, 950],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height });
    strips.push(
      ...(await page.evaluate(() =>
        Object.keys(UI.VIEWS).flatMap((view) => {
          UI.setView(view);
          const bar = [$('#sequencer'), $('#browser')].find((node) => node.offsetParent);
          const under = bar ? bar.getBoundingClientRect().top : innerHeight;
          const gap = Math.round(under - $('#transport').getBoundingClientRect().bottom);
          return gap ? [`${view} at ${innerWidth}: ${gap} px`] : [];
        })
      ))
    );
  }
  check(!strips.length, `in every view the transport stands on what is under it ${strips.join(', ')}`);
  await page.setViewportSize(size);
  await page.evaluate(() => {
    Project.undo();
    UI.setView('scenes');
  });

  /* ── the composition goes on in the Library, and Wall opens on it ── */
  const middle = await page.evaluate(async () => {
    ViewMotion.stop();
    T.motion(false);
    UI.setView('scenes');
    Clock.play();
    UI.setView('library');
    await T.wait(100);
    const out = { library: Clock.playing && !Preview.covered() };
    Clock.pause();
    const { photo } = Wall;
    Wall.photo = () => new OffscreenCanvas(160, 90); // (a wall with a photo)
    UI.setView('wall');
    out.wall = UI.wallEdit.box.hidden && !Preview.covered();
    out.tab =
      UI.view === 'scenes' &&
      $('#side-tabs .on').textContent === 'Wall' &&
      !$('section[data-key=wall]').hidden;
    out.right = ['g-global', 'g-cell'].every((key) => !$(`#right [data-key=${key}]`).hidden);
    const edit = [...document.querySelectorAll('#wall button')].find((one) =>
      /Edit wall/.test(one.textContent)
    );
    edit.click();
    out.editor = !UI.wallEdit.box.hidden && Preview.covered() && edit.classList.contains('on');
    UI.setView('cameras');
    UI.setView('wall');
    out.again = UI.wallEdit.box.hidden && !edit.classList.contains('on');
    // the other tab closes the editor too, and is remembered, as Wall is
    edit.click();
    $('#side-tabs [data-tab=scenes]').click();
    out.scenes =
      !Preview.covered() && $('section[data-key=wall]').hidden && !$('section[data-key=scenes]').hidden;
    UI.setView('cameras');
    out.bare = $('#side-tabs').hidden;
    UI.setView('scenes');
    out.kept = UI.sideTab() === 'scenes';
    Wall.photo = photo;
    T.motion(true);
    return out;
  });
  check(middle.library, 'playback goes on into the Library, where the composition shows');
  check(
    middle.tab && middle.right && middle.scenes && middle.bare && middle.kept,
    'Wall is a tab of the left panel in Scenes, only there, and the one open is remembered'
  );
  check(
    middle.wall && middle.editor && middle.again,
    `Wall opens on the composition, Edit wall on the editor (${JSON.stringify(middle)})`
  );

  /* ── the cell panel: Merge and Split, and a lone field as wide as the drop-downs ── */
  const cell = await page.evaluate(() => {
    T.motion(false);
    UI.setView('scenes');
    UI.setGrid(3, 3);
    const button = (text) =>
      [...document.querySelectorAll('#cell button')].find((one) => one.textContent === text);
    const [merge, split] = [button('Merge'), button('Split')];
    const state = () => `${merge.disabled ? '-' : 'merge'} ${split.disabled ? '-' : 'split'}`;
    const out = [];
    Preview.select(0, false);
    out.push(state());
    Preview.select(1, true);
    out.push(state());
    merge.click();
    out.push(state());
    split.click();
    out.push(state(), Project.data.spans.length);
    const faded = +getComputedStyle(split).opacity < 0.5;
    const fits = [merge, split].every((one) => one.scrollWidth <= one.clientWidth);
    const row = (label) =>
      [...document.querySelectorAll('#cell .row')].find((one) => $('.row-label', one).textContent === label);
    const width = (label, what) => Math.round($(what, row(label)).getBoundingClientRect().width);
    T.motion(true);
    return {
      out: out.join(),
      fits: fits && faded,
      start: width('Start at', '.field'),
      fit: width('Fit', 'select'),
    };
  });
  check(
    cell.out === '- -,merge -,- split,- -,0' && cell.fits,
    `Merge from two cells on, Split for a span, both as wide as their words need (${cell.out})`
  );
  check(cell.start === cell.fit, `Start at is as wide as the drop-downs (${cell.start}, ${cell.fit})`);

  /* ── the Cell group's folds count what's changed; the bars' buttons are one height; ▶| ── */
  const folds = await page.evaluate(() => {
    T.motion(false);
    UI.setView('scenes');
    Preview.select(0, false);
    const heads = () => [...document.querySelectorAll('#cell .fold-changed')].map((one) => one.textContent);
    const out = [heads().join('/')];
    Object.assign(Project.data.cells[0], { filter: 'red', mosh: 'off', hue: 20 });
    Project.changed();
    out.push(heads().join('/'));
    $('#cell .fold-head .reset').click();
    out.push(heads().join('/'));
    $('#cell .fold-head').click();
    out.push($('#cell .fold-body').offsetHeight, UI.cellUi.brightness.offsetHeight > 0);
    $('#cell .fold-head').click();
    Object.assign(Project.data.cells[0], { filter: 'auto', mosh: 'auto' });
    Project.changed();
    const bars = document.querySelectorAll(
      '.transport-row > :is(button, .gauge, #rec), #project-row button, #keys'
    );
    const tall = new Set([...bars].map((one) => one.offsetHeight).filter(Boolean));
    const kept = Project.data.exportDuration;
    const near = [12, 4].map((seconds) => {
      Project.data.exportDuration = seconds;
      $('#to-end').click();
      return Clock.time;
    });
    Project.data.exportDuration = kept;
    Clock.seek(0);
    T.motion(true);
    return { folds: out.join(' '), tall: [...tall].join(), near: near.join() };
  });
  check(
    folds.folds === '/ 2*/1* 2*/ 0 true',
    `Overrides and Color correction fold, and count what's changed (${folds.folds})`
  );
  /* ── a drop-down's current choice can be picked again (Fill's Folder: it fills again) ── */
  const again = await page.evaluate(() => {
    let changes = 0;
    const options = ['a', 'b', 'c'].map((value) => el('option', { value }, value));
    const select = UI.pickAgain(el('select', { id: 'again', onchange: () => changes++ }, options));
    select.style.cssText = 'position:fixed;left:400px;top:200px;z-index:99';
    document.body.append(select);
    select.value = 'b';
    window.again = () => [
      select.value,
      select.selectedOptions[0].textContent,
      select.options.length,
      changes,
    ];
    return window.again().join();
  });
  const list = [again];
  const shown = async () => list.push(await page.evaluate(() => window.again().join()));
  await page.click('#again'); // opens
  await page.keyboard.press('Enter'); // (nothing under the cursor yet: closes)
  await page.click('#again');
  await page.keyboard.press('ArrowDown'); // the one that was
  await page.keyboard.press('Enter');
  await shown();
  await page.evaluate(() => $('#again').remove());
  check(
    list.join(' | ') === 'b,b,3,0 | b,b,3,1',
    `picking a drop-down's current choice again counts as a pick (${list.join(' | ')})`
  );
  check(folds.tall === '33', `the buttons of the top bar and the play bar are one height (${folds.tall})`);
  check(folds.near === '7,0', `▶| goes to 5 s before the end, or the start of a short one (${folds.near})`);

  /* ── the play bar: one line, whatever it says and however narrow ── */
  const narrow = [];
  for (const width of [1920, 1765, 1500, 1440, 1366, 1280, 1200, 1100, 1000]) {
    await page.setViewportSize({ width, height: 800 });
    narrow.push(
      ...(await page.evaluate(async (width) => {
        T.motion(false);
        const wrong = [];
        for (const key of Object.keys(UI.VIEWS)) {
          UI.setView(key);
          for (const rendering of [false, true]) {
            document.body.classList.toggle('exporting', rendering);
            $('#fps b').textContent = '99.9';
            $('#quality b').textContent = '100%';
            $('#transport-status').textContent = 'a long line about what the render is at just now, '.repeat(
              4
            );
            await T.wait(20);
            const row = $('.transport-row');
            const { left, right, height } = row.getBoundingClientRect();
            const nodes = [...row.children].filter((one) => one.offsetWidth);
            const boxes = nodes.map((one) => one.getBoundingClientRect());
            const apart = boxes.every((box, i) => !i || box.left >= boxes[i - 1].right - 0.5);
            const inside = boxes.every((box) => box.left >= left - 0.5 && box.right <= right + 0.5);
            const fits = nodes.every(
              (one) => one.id === 'transport-status' || one.scrollWidth <= one.clientWidth + 1
            );
            if (!apart || !inside || !fits || height > 36)
              wrong.push(`${width} ${key}${rendering ? ' rendering' : ''}`);
          }
          document.body.classList.remove('exporting');
        }
        $('#transport-status').textContent = '';
        UI.refreshGauges();
        T.motion(true);
        return wrong;
      }, width))
    );
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  check(
    !narrow.length,
    `the play bar stays on one line in every view, down to a window of 1000 (${narrow.join(', ') || 'all'})`
  );

  /* ── the top bar: the project's buttons and the name as wide as the panels under them, the tabs whole between ── */
  const top = [];
  for (const width of [1920, 1600, 1440, 1366, 1200, 1100, 1000]) {
    await page.setViewportSize({ width, height: 800 });
    top.push(
      ...(await page.evaluate(async (width) => {
        await T.wait(60);
        const side = (name) => $(name).getBoundingClientRect();
        const buttons = [...document.querySelectorAll('#views button')];
        const tabs = [...document.querySelectorAll('#view-tabs button')];
        const gaps = [...document.querySelectorAll('.tab-gap')].map((one) => one.getBoundingClientRect());
        const last = tabs[tabs.length - 1].getBoundingClientRect();
        const ok =
          side('#project').width === side('#left').width &&
          side('#views .brand').left === side('#right').left &&
          side('#views').height < 73 &&
          tabs.every((one) => Math.abs(one.getBoundingClientRect().width - last.width) < 0.1) &&
          gaps.length === 4 &&
          gaps[0].left === side('#project').right &&
          Math.abs(gaps[3].right - side('#views .brand').left) < 0.1 &&
          Math.abs(gaps[3].left - last.right) < 0.1 &&
          buttons.every((one) => one.scrollWidth <= one.clientWidth + 1);
        return ok ? [] : [width];
      }, width))
    );
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  const bar = await page.evaluate(() => {
    UI.projectStatus(
      'A line far too long for the place it has under File, Undo and Redo in the top bar',
      true
    );
    const long = !$('#project-note').hidden;
    UI.projectStatus('Opened');
    const out = [long, $('#project-note').hidden].join();
    UI.projectStatus('');
    return out;
  });
  const clock = await page.evaluate(async () => {
    const box = (name) => $(name).getBoundingClientRect();
    const at = () => $('#now').textContent;
    const late = () => {
      const now = new Date();
      const [h, m, s] = at().split(':').map(Number);
      return (now.getHours() - h) * 3600 + (now.getMinutes() - m) * 60 + now.getSeconds() - s;
    };
    const first = at();
    await T.wait(1050);
    const text = document.createRange();
    text.selectNodeContents($('#now'));
    UI.projectStatus('A line far too long for the place it has beside the time in the top bar', true);
    const out = {
      shape: /^\d\d:\d\d:\d\d$/.test(at()),
      goesOn: at() !== first,
      right: Math.abs(late()) <= 1,
      under: box('#now').top >= box('#project-row').bottom,
      edge: Math.abs(box('#now').right - box('#project-row .info').right) < 0.1,
      whole: text.getBoundingClientRect().left >= box('#now').left - 0.5,
      apart: box('#project-status').right <= box('#now').left,
    };
    UI.projectStatus('');
    return Object.keys(out).filter((key) => !out[key]);
  });
  check(!clock.length, `the time now is under the [i], whole, and goes on (${clock.join()})`);
  await page.click('#file');
  const file = [await page.locator('#project-actions').innerText()];
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  file.push(await page.evaluate(() => document.activeElement.firstChild.textContent));
  await page.keyboard.press('Escape');
  file.push(await page.locator('#project-actions').isVisible());
  await page.click('#file');
  await page.click('#preview-area', { position: { x: 5, y: 5 } });
  file.push(await page.locator('#project-actions').isVisible());
  check(
    /New[^]*Open[^]*Save[^]*Save with clips/.test(file[0]) && file.slice(1).join() === 'Open…,false,false',
    `File drops down, the arrows go through it, Escape or a click elsewhere closes it (${file.slice(1).join()})`
  );

  /* ── a clicked button isn't left outlined by the next shortcut ── */
  const outlined = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('button')].filter(
          (one) => getComputedStyle(one).outlineStyle !== 'none'
        ).length
    );
  const lit = [];
  for (const [name, key] of [
    ['#view-tabs [data-view=cameras]', '2'],
    ['#side-tabs [data-tab=wall]', '4'],
    ['#monitor-view', 'm'],
    ['#file', 'Escape'],
  ]) {
    if (name.startsWith('#side')) await page.click('#view-tabs [data-view=scenes]');
    await page.click(name);
    await page.keyboard.press(key);
    lit.push(await outlined());
  }
  await page.keyboard.press('Tab');
  lit.push(await outlined());
  await page.click('#preview-area', { position: { x: 5, y: 5 } });
  await page.evaluate(() => {
    UI.setSideTab('scenes');
    UI.setView('scenes');
  });
  check(lit.join() === '0,0,0,0,1', `only Tab outlines the button it is on (${lit})`);
  check(
    !top.length,
    `the top bar lines up with the panels, down to a window of 1000 (${top.join() || 'all'})`
  );
  check(bar === 'true,true', `a long message drops down, a short one doesn't (${bar})`);

  /* ── by itself ── */
  await page.keyboard.press('5');
  await page.waitForTimeout(600);
  check((await page.evaluate(() => T.left())) === 0, 'it ends by itself, and leaves nothing');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('2');
  check(await page.evaluate(() => UI.view === 'scenes' && !ViewMotion.moving), 'less motion asked for: none');

  /* ── the Live view: its bar and the switch in the middle ── */
  await page.keyboard.press('3');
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
