/* Makes the ready-made pictures of the Live gallery (npm run looks): looks/<key>.webp for every look in GEN_LOOKS, and
 * js/lookpictures.js, which says what recipe each was made from. Run it after adding or changing a look, or a shader:
 * the gallery draws a look whose recipe changed itself, slowly, and can't tell that a shader did.
 *   node tools/look-pictures.js            every look
 *   node tools/look-pictures.js terrain …  only these
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'looks');

(async () => {
  const only = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  const all = await page.evaluate(() => Object.keys(GEN_LOOKS));
  fs.mkdirSync(out, { recursive: true });
  const missing = [];
  for (const key of only.length ? only : all) {
    const picture = await page.evaluate(async (key) => {
      const { width, height } = UI.CARD;
      const { gen, group } = UI.liveStage.cards.get(key);
      // drawn at twice the size and brought down, so thin lines stay clean
      const big = el('canvas', { width: width * 2, height: height * 2 });
      const time = group === 'biology' ? 6.4 : 3.1;
      const until = performance.now() + 60000;
      Cameras.live = true;
      while (!UI.drawLiveCard({ canvas: big, gen }, time)) {
        if (performance.now() > until) return null;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const small = el('canvas', { width, height });
      const ctx = small.getContext('2d', { alpha: false });
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(big, 0, 0, width, height);
      return small.toDataURL('image/webp', 0.6);
    }, key);
    if (picture)
      fs.writeFileSync(path.join(out, `${key}.webp`), Buffer.from(picture.split(',')[1], 'base64'));
    else missing.push(key);
  }
  const marks = await page.evaluate(() =>
    Object.fromEntries(Object.keys(GEN_LOOKS).map((key) => [key, UI.lookMark(key)]))
  );
  await browser.close();
  // (made only for some: the others keep the marks of the pictures they have)
  const file = path.join(root, 'js', 'lookpictures.js');
  const before = new Function(`${fs.readFileSync(file, 'utf8')}; return LOOK_PICTURES;`)();
  const lines = [];
  for (const key of all) {
    const made = !missing.includes(key) && (!only.length || only.includes(key));
    const mark = made ? marks[key] : before[key];
    if (mark) lines.push(`  ${key}: '${mark}',\n`);
  }
  for (const name of fs.readdirSync(out))
    if (!all.includes(path.parse(name).name)) fs.rmSync(path.join(out, name));
  fs.writeFileSync(
    file,
    `/* lookpictures.js: the ready-made pictures of the Live gallery (looks/<key>.webp): look → the recipe it was made from
 * (UI.lookMark). Made by tools/look-pictures.js (npm run looks); don't edit it by hand.
 *
 * Defines: LOOK_PICTURES
 */
'use strict';

const LOOK_PICTURES = {
${lines.join('')}};
`
  );
  const bytes = fs.readdirSync(out).reduce((sum, name) => sum + fs.statSync(path.join(out, name)).size, 0);
  console.log(`${lines.length} of ${all.length} pictures, ${Math.round(bytes / 1024)} KB`);
  if (missing.length) console.log(`not drawn: ${missing.join(', ')}`);
  process.exit(missing.length ? 1 : 0);
})();
