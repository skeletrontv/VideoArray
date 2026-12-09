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
5. **Random swaps and blends** (*Swaps & blends* panel, for the whole grid; each cell can also be set to on or
   off on its own). Each cell keeps switching to a new clip and blends it in:
   - *Swap*: when the clip ends, at random times (*Every* N seconds ± a random amount), or whichever comes first.
   - *New clip from*: the cell's own folder, or any clip in the library. A cell given a single clip starts on it.
   - *Starting*: the new clip starts from its beginning or at a random point.
   - *Speed*: each new clip plays at a random speed in this range (1 to 1 = normal speed).
   - *Blend over*: how long each blend takes (0 = hard cuts). *Blends*: one of the ticked modes is picked at
     random for each swap. A blend mode (screen, difference…) mixes the new clip in over the first half of the
     blend, then crossfades to the clean clip, so every swap ends on the new clip.
   - *Freeze the outgoing clip*: the old clip stops on its last frame while the new one blends over it.
   - *All cells swap at the same moments* (random times only).
   - *Reroll*: a new random sequence. The sequence comes from a stored seed, so the same settings always give
     the same result: in the preview, in every render, and after reopening the project.
6. **Render.** Set the duration and the format, then *Render…*. Rendering is frame by frame, not real time,
   so nothing is dropped however big the grid.
   - **MP4 (made in the browser):** H.264, HEVC, AV1 or VP9 at the chosen quality. Chrome asks where to save
     and writes the file as it renders.
   - **PNG frames (lossless):** pick a folder; each render writes its frames (`frame_000001.png` …) into a new
     folder inside it, plus `convert.bat` (Windows: double-click it) and `convert.sh` (Mac, Linux:
     `sh convert.sh`), which turn the frames into the format chosen under *Then make* with
     [ffmpeg](https://ffmpeg.org) (install it first: browsers can't write these formats themselves):
     ProRes 422 HQ, ProRes 4444, FFV1 (truly lossless: every frame identical to the PNGs), DNxHR HQ, or H.264
     for players and devices. The file lands next to the frames folder. The command is also shown in the
     panel, with a copy button. Every YUV format is converted and tagged as BT.709, video (limited) range,
     which hardware players expect. MP4s made in the browser come out full range, which a few players show
     washed out or too dark: if a device shows that, use this H.264 instead.
   - **Straight to ffmpeg:** the same formats in one step, with no PNG folder: see below.
7. **Seamless loop** (Export panel). The render's last frame flows into its first, so it can play on repeat
   with no jump. Over the first *Loop blend* seconds each cell blends from what it would show just after the
   end into its start, so frame 0 is exactly the frame that follows the last one. Cells that repeat exactly
   within the duration (a 3 s clip in a 30 s render) need no blend and are left alone. Swapping cells avoid
   starting anything near the end, and their loop point is blended like one more swap (their swap blend
   length and a mode from their ticked blends). The preview plays the same loop.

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

### The ffmpeg helper (one-click ProRes, FFV1, DNxHR, H.264)

Browsers can't write these formats, so a small helper on your computer does it with
[ffmpeg](https://ffmpeg.org):

1. Install ffmpeg once. **Windows:** `winget install ffmpeg` in a terminal, or download a build and put
   `ffmpeg.exe` in the VideoArray folder. **Mac:** `brew install ffmpeg`.
2. **Windows:** double-click `start-ffmpeg-helper.bat`. **Mac:** double-click `start-ffmpeg-helper.command`
   (Linux: `python3 tools/ffmpeg-helper.py`). A window opens; keep it open while you render. It shows
   ffmpeg's progress.
3. In the Export panel pick **Straight to ffmpeg**: it says *Helper ready* once it finds the helper. Pick the
   format under *Make* and click *Render with ffmpeg*. The file is saved in `Videos\VideoArray` (Mac:
   `Movies/VideoArray`); the panel shows the folder. Cancelling stops ffmpeg and deletes the unfinished file.

Each frame goes from the page to the helper as raw pixels and straight into ffmpeg, so the result is exactly the
rendered frames (FFV1 matches the PNG export bit for bit). The helper listens on this computer only
(`localhost:47800`), answers only the VideoArray page, never runs a command it is sent (the page names one of its
own formats), and only writes into its output folder. To save somewhere else, start it with
`start-ffmpeg-helper.bat -OutDir D:\Renders` (Mac/Linux: `--out ~/Renders`).

## How it works

```
index.html            markup + the ordered <script> tags (plain scripts, one shared scope: works from file://)
css/videoarray.css    all styles
js/core.js            helpers, seeded random, Bus (events), Project (the composition), Media (loaded clips)
js/schedule.js        Schedule.at(cell, time): which clips a cell shows (two while blending), and how far in;
                      the seeded random swap timelines; BLEND_MODES
js/composite.js       Layout (grid geometry), Compositor (draws one frame; fit modes, 4:3 mode, blends)
js/media.js           Library: adding files and folders, reading each clip's duration and size
js/preview.js         Clock, CellPlayer (up to three <video> per cell), Preview (canvas, overlay, frame loop)
js/export.js          ClipReader (decoded frames per cell), Mp4Output, PngOutput (+ ffmpeg scripts),
                      Exporter (the frame-by-frame render loop)
js/helper.js          FfmpegHelper (talks to the helper), HelperOutput (the "Straight to ffmpeg" export)
js/ui.js              the panels, Fill presets, transport, drag and drop, keys
js/boot.js            start-up (loads last)
vendor/mediabunny.js  Mediabunny (MPL-2.0): reading MP4/MOV and writing MP4 over WebCodecs
start-ffmpeg-helper.*  double-click launchers for the ffmpeg helper (.bat Windows, .command Mac)
tools/                ffmpeg-helper.ps1 (Windows) / .py (Mac, Linux), smoke test, vendor build
```

- **One schedule, one compositor.** What each cell shows is a pure function of time (`Schedule.at`), and both
  the preview and the export draw through `Compositor.frame`. The preview plays `<video>` elements in real time;
  the export decodes the exact frame each cell needs at each output frame. So the render matches the preview,
  and shuffles are seeded per cell so they come out the same every time.
- **Preview** draws at screen resolution, not the output size. Each cell keeps up to three `<video>` elements
  (the clip on screen, one blending in, the next one loading) so switches have no gap, and cells follow the
  master clock by nudging their playback speed. A cell that falls behind keeps its last frame while it jumps
  back in step. The export never falls behind: it waits for every frame.
- **Export** writes H.264 (or HEVC, AV1, VP9) MP4 with Chrome's hardware encoder where it has one.

## Development

```sh
npm install          # Prettier, esbuild, Mediabunny (only needed to rebuild vendor/)
npm run format
npm test             # needs Playwright, ffmpeg and python3: renders a test grid and checks it
npm run vendor       # rebuild vendor/mediabunny.js after changing its version in package.json
```
