/* Scroll hints test: the bands of noise where a pane can scroll further. Every view, scrolled to several places: each
 * edge with more beyond it has its band, whole, on its pane, under what sticks to the pane's top and never over
 * a pop-up; and the noise changes at one rate whether nobody touches anything, the pointer moves or a pane scrolls.
 *
 * node tools/scrollhints-test.js (npm test runs it). Needs Playwright (with Chromium).
 */
const { chromium } = require('playwright');
const path = require('path');

const root = path.join(__dirname, '..');
const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (width, height) => {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto('file://' + path.join(root, 'index.html') + '#continue');
    await page.evaluate(() => {
      window.wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      window.nameOf = (pane) => (pane.id ? `#${pane.id}` : `.${pane.className}`);
      /* what's wrong with the bands as they are now */
      window.wrong = () => {
        const out = [];
        for (const pane of ScrollHints.panes) {
          const rect = pane.getBoundingClientRect();
          if (rect.width < 30 || rect.height < 30) continue;
          for (const edge of ScrollHints.edges(pane)) {
            const i = ScrollHints.bands.findIndex((band) => band.pane === pane && band.edge === edge);
            const what = `${document.body.dataset.view} ${nameOf(pane)} ${edge}`;
            if (i < 0) {
              out.push(`${what}: none`);
              continue;
            }
            const node = ScrollHints.nodes[i];
            const r = node.getBoundingClientRect();
            const across = edge === 'top' || edge === 'bottom';
            // seen: nothing but its pane's own contents under it, none of them stuck there, along all of it
            node.style.pointerEvents = 'auto';
            for (let k = 1; k < 40; k++) {
              const at = across ? [r.x + (r.width * k) / 40, r.y + 6] : [r.x + 6, r.y + (r.height * k) / 40];
              const [top, under] = document.elementsFromPoint(...at);
              if (top !== node) out.push(`${what}: covered by ${nameOf(top)}`);
              else if (!pane.contains(under)) out.push(`${what}: over ${nameOf(under)}`);
              else {
                let stuck = under;
                while (stuck !== pane && getComputedStyle(stuck).position !== 'sticky')
                  stuck = stuck.parentElement;
                if (stuck !== pane && stuck.getBoundingClientRect().top <= rect.top + 3)
                  out.push(`${what}: over ${nameOf(stuck)}, stuck there`);
              }
            }
            node.style.pointerEvents = '';
          }
        }
        return out;
      };
    });
    return page;
  };

  /* ── where the bands are ── */
  for (const [width, height] of [
    [1536, 730],
    [1100, 560],
  ]) {
    const page = await open(width, height);
    const found = await page.evaluate(async () => {
      const seen = new Set();
      const bad = new Set();
      for (const view of ['scenes', 'library', 'sources', 'cameras', 'sequencer', 'render']) {
        UI.setView(view);
        await wait(600);
        for (const part of [0, 0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1]) {
          for (const pane of ScrollHints.panes) {
            pane.scrollTop = part * (pane.scrollHeight - pane.clientHeight);
            pane.scrollLeft = part * (pane.scrollWidth - pane.clientWidth);
          }
          await wait(80);
          wrong().forEach((what) => bad.add(what));
          for (const { pane, edge } of ScrollHints.bands) seen.add(`${view} ${nameOf(pane)} ${edge}`);
        }
      }
      return { seen: [...seen], bad: [...bad] };
    });
    check(
      found.seen.length >= 6 && !found.bad.length,
      `${width} × ${height}: every edge with more beyond it has its band, in the clear (${found.seen.length} seen; ${found.bad.slice(0, 8).join('; ')})`
    );
    await page.close();
  }

  const page = await open(1100, 560);

  /* ── pop-ups cover the bands under them, and only those ── */
  const popups = await page.evaluate(async () => {
    UI.setView('scenes');
    await wait(600);
    const right = document.querySelector('#right');
    right.scrollTop = 100;
    await wait(80);
    const bandAt = (edge) => ScrollHints.bands.findIndex((band) => band.pane === right && band.edge === edge);
    // something small over the middle of the band, as a menu is
    const pop = el('div', {
      style: `position: fixed; z-index: 30; right: 100px; bottom: 0; width: 60px; height: 40px; background: red`,
    });
    document.body.append(pop);
    ScrollHints.dirty = true;
    await wait(80);
    const i = bandAt('bottom');
    const out = { kept: i >= 0 };
    if (i >= 0) {
      ScrollHints.nodes[i].style.pointerEvents = 'auto';
      const y = innerHeight - 5;
      out.under = document.elementFromPoint(innerWidth - 130, y) === pop;
      out.beside = document.elementFromPoint(innerWidth - 20, y) === ScrollHints.nodes[i];
      ScrollHints.nodes[i].style.pointerEvents = '';
    }
    pop.remove();
    // a pane in a pop-up has its bands over the pop-up
    UI.toggleShortcuts();
    await wait(100);
    ScrollHints.scan();
    await wait(80);
    const box = document.querySelector('.shortcut-box');
    const more = box.scrollHeight > box.clientHeight + 1;
    out.box = !more || ScrollHints.bands.some(({ pane, z }) => pane === box && z > 60);
    out.more = more;
    UI.toggleShortcuts();
    // a section folded with a click: the bands follow at once, not at the next look
    await wait(80);
    right.scrollTop = 0;
    document.querySelectorAll('#right .group:not(.collapsed) .group-head').forEach((head) => head.click());
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    out.folded = right.scrollHeight <= right.clientHeight + 1 && bandAt('bottom') < 0;
    document.querySelectorAll('#right .group.collapsed .group-head').forEach((head) => head.click());
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    out.unfolded = bandAt('bottom') >= 0;
    return out;
  });
  check(
    popups.kept && popups.under && popups.beside && popups.box && popups.folded && popups.unfolded,
    `a pop-up covers only what it lies over, and folds move the bands at once (${JSON.stringify(popups)})`
  );

  /* ── a scrolling list in a scrolling panel: its bands go out of sight with it ── */
  const nested = await page.evaluate(async () => {
    const right = document.querySelector('#right');
    const body = right.querySelector('.group-body');
    const list = el('ul.place-list', { style: 'height: 60px; max-height: 60px; overflow-y: auto' });
    for (let i = 0; i < 20; i++) list.append(el('li', {}, `place ${i}`));
    body.append(el('div', { style: 'height: 300px' }), list, el('div', { style: 'height: 600px' }));
    ScrollHints.scan();
    const bad = new Set();
    let [shown, hidden] = [0, 0];
    const at = list.getBoundingClientRect().top - right.getBoundingClientRect().top + right.scrollTop;
    for (let y = at - right.clientHeight - 20; y < at + 80; y += 23) {
      right.scrollTop = y;
      list.scrollTop = 40;
      await wait(50);
      const mine = ScrollHints.bands.filter((band) => band.pane === list);
      mine.length === 2 ? shown++ : hidden++;
      const box = right.getBoundingClientRect();
      if (mine.some((b) => b.y < box.top || b.y + b.h > box.bottom + 1)) bad.add('outside the panel');
    }
    list.previousSibling.remove();
    list.nextSibling.remove();
    list.remove();
    ScrollHints.scan();
    return { shown, hidden, bad: [...bad] };
  });
  check(
    nested.shown > 3 && nested.hidden > 1 && !nested.bad.length,
    `a list in a panel has its own bands while it's in view (${JSON.stringify(nested)})`
  );

  /* ── the rate ── */
  const rate = await page.evaluate(async () => {
    const right = document.querySelector('#right');
    right.scrollTop = 200;
    await wait(200);
    // the band under the scrolling pane: every change of its noise
    const look = () => {
      const i = ScrollHints.bands.findIndex((band) => band.pane === right && band.edge === 'bottom');
      return ScrollHints.nodes[i].style.backgroundPosition;
    };
    const count = async (each) => {
      const start = performance.now();
      let changes = 0;
      let last = look();
      for (let n = 0; performance.now() < start + 2500; n++) {
        each(n);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (look() !== last) changes++;
        last = look();
      }
      return +((changes * 1000) / (performance.now() - start)).toFixed(1);
    };
    const out = {};
    out.scrolling = await count((n) => (right.scrollTop = 200 + (n % 60)));
    out.pointer = await count(() => window.dispatchEvent(new PointerEvent('pointermove')));
    out.resizing = await count(() => window.dispatchEvent(new Event('resize')));
    await wait(ScrollHints.ACTIVE_FOR);
    out.still = await count(() => {});
    return out;
  });
  check(
    Object.values(rate).every((times) => Math.abs(times - 12) <= 1.2),
    `the noise changes 12 times a second whatever happens (${JSON.stringify(rate)})`
  );

  check(!errors.length, `no errors (${errors.join(' | ')})`);
  await browser.close();
  console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})();
