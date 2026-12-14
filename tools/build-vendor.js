/* Rebuilds vendor/mediabunny.js (a plain-script bundle exposing the global `Mediabunny`) and vendor/libheif.js
   (the global `libheif`) from node_modules. Run `npm install` first. Bump the versions in package.json to update
   them. */
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const version = require(path.join(root, 'node_modules/mediabunny/package.json')).version;
esbuild.buildSync({
  stdin: { contents: "export * from 'mediabunny';", resolveDir: root },
  bundle: true,
  minify: true,
  format: 'iife',
  globalName: 'Mediabunny',
  banner: { js: `/* Mediabunny ${version}, https://mediabunny.dev, MPL-2.0 (see mediabunny.LICENSE). */` },
  outfile: path.join(root, 'vendor/mediabunny.js'),
});
fs.copyFileSync(
  path.join(root, 'node_modules/mediabunny/LICENSE'),
  path.join(root, 'vendor/mediabunny.LICENSE')
);
console.log(`vendor/mediabunny.js ← mediabunny ${version}`);

// libheif (iPhone HEIC photos for the Wall): a plain script exposing the global `libheif`, the wasm inside it.
// Loaded only when a HEIC photo is opened (Wall.heicToJpeg), not from index.html.
const heif = path.join(root, 'node_modules/libheif-js');
const heifVersion = require(path.join(heif, 'package.json')).version;
fs.writeFileSync(
  path.join(root, 'vendor/libheif.js'),
  `/* libheif-js ${heifVersion}, https://github.com/catdad-experiments/libheif-js, LGPL-3.0 (see libheif.LICENSE). */\n` +
    fs.readFileSync(path.join(heif, 'libheif-wasm/libheif-bundle.js'), 'utf8')
);
fs.copyFileSync(path.join(heif, 'libheif-wasm/LICENSE'), path.join(root, 'vendor/libheif.LICENSE'));
console.log(`vendor/libheif.js ← libheif-js ${heifVersion}`);
