# VideoArray

A browser tool for building video walls: assign files and folders to a grid of 16:9 cells, watch the result
live, and render a set duration of the whole composition to MP4.

## Running it

Open `index.html` in **Chrome or Edge** (double-click it; no server or install needed). It uses WebCodecs to read
and write video, which other browsers don't fully support yet.

## Using it

1. **Add clips.** *Add folder* (or drop folders anywhere on the page). Every folder that directly holds videos
   becomes one folder in the library, so adding a parent folder with nine subfolders gives nine folders.
   MP4, MOV, M4V, WebM and MKV are read; clips Chrome can't decode (ProRes, HAP) are marked and skipped.
2. **Set up the composition.** Output size, grid (quick 2×2 … 4×4 buttons), cell shape, gap, background, frame
   rate. With *16:9 cells*, a grid that doesn't divide the output evenly gets bars around it, and
   *Fit height to grid* sizes the output to fit it exactly (a 3×2 grid at 1920 wide → 1920 × 720).
3. **Fill the grid.**
   - *One clip per cell*: a folder of 9 clips on a 3×3 grid, each cell its own clip (clips repeat if there
     are fewer clips than cells).
   - *Whole folder in every cell, staggered*: every cell plays the whole folder, each starting a different
     way through it.
   - *A different folder per cell*: cell 1 plays the first folder, cell 2 the second, and so on.
   - Or drag a folder or clip from the library onto a cell. Click a cell to select it, shift-click to select
     several; a drop or a change in the Cell panel applies to every selected cell.
4. **Per cell:** source (a folder plays every clip, in order or shuffled; a clip loops), start offset, fit
   (fill/crop, fit with bars, stretch) and 16:9 → 4:3 mode.
5. **Render.** Set the duration, codec and quality, then *Render MP4…*. Chrome asks where to save and writes the
   file as it renders. Rendering is frame by frame, not real time, so nothing is dropped however big the grid.

**Keys:** `Space` play/pause · `Home` back to the start · `Ctrl/Cmd+A` select every cell.

### 16:9 → 4:3 mode

For 4:3 monitors fed by devices that only send 16:9: each clip's centre 4:3 is cropped and stretched across the
full 16:9 frame. It looks too wide on a 16:9 screen and right on a 4:3 monitor that squeezes the signal. Turn it
on for the whole composition, or per cell.

### Saving

The composition is kept in the browser between visits, and *Save project* / *Open project* use a `.json` file.
Clips are never saved: cells refer to clips by their path inside the folder you added
(`Holiday/day 1/a.mp4`), so adding the same folders again reconnects them. Cells whose clips aren't loaded show
hatched.

## How it works

```
index.html            markup + the ordered <script> tags (plain scripts, one shared scope: works from file://)
css/videoarray.css    all styles
js/core.js            helpers, seeded random, Bus (events), Project (the composition), Media (loaded clips)
js/schedule.js        Schedule.at(cell, time): which clip a cell shows and how far into it
js/composite.js       Layout (grid geometry), Compositor (draws one frame; fit modes and 4:3 mode)
js/media.js           Library: adding files and folders, reading each clip's duration and size
js/preview.js         Clock, CellPlayer (two <video> per cell), Preview (canvas, grid overlay, frame loop)
js/export.js          ClipReader (decoded frames per cell), Exporter (frame-by-frame render to MP4)
js/ui.js              the panels, Fill presets, transport, drag and drop, keys
js/boot.js            start-up (loads last)
vendor/mediabunny.js  Mediabunny (MPL-2.0): reading MP4/MOV and writing MP4 over WebCodecs
tools/                smoke test, vendor build
```

- **One schedule, one compositor.** What each cell shows is a pure function of time (`Schedule.at`), and both
  the preview and the export draw through `Compositor.frame`. The preview plays `<video>` elements in real time;
  the export decodes the exact frame each cell needs at each output frame. So the render matches the preview,
  and shuffles are seeded per cell so they come out the same every time.
- **Preview** draws at screen resolution, not the output size. Each cell keeps two `<video>` elements so the
  next clip is ready before the switch, and cells follow the master clock by nudging their playback speed.
- **Export** writes H.264 (or HEVC, AV1, VP9) MP4 with Chrome's hardware encoder where it has one.

## Development

```sh
npm install          # Prettier, esbuild, Mediabunny (only needed to rebuild vendor/)
npm run format
npm test             # needs Playwright and ffmpeg: renders a test grid and checks it
npm run vendor       # rebuild vendor/mediabunny.js after changing its version in package.json
```

## Planned

- Random clip changes with blends and transitions (on clip end or at random), for mosh-style mashups.
- Loop mode: the end of an export blends into its start so it loops seamlessly.
- Lossless / ProRes export through a small local `ffmpeg` helper (browsers can't encode lossless).
