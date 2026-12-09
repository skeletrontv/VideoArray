/* Rebuilds vendor/mediabunny.js (a plain-script bundle exposing the global `Mediabunny`) from node_modules.
   Run `npm install` first. Bump the mediabunny version in package.json to update it. */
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
