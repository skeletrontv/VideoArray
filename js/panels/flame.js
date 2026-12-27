/* panels/flame.js: Record in the Diagnostics section, and the window with the flame graph it makes (flame.js).
 *
 * Adds to UI: FLAME_CHROME, FLAME_LENGTHS, FLAME_WORDS, buildFlame, recordFlame, toggleFlame, drawFlame, flameBlock, flameHeaviest, sayFlame,
 *             flameFact, drawFlameSound, flameLane
 *
 * The graph is as wide as the time there is for a frame, so what the app leaves free shows as the empty part on the
 * right. Under each piece lies what it called; a click on one makes it as wide as the window, a click on a wider one
 * above it goes back. Sound has what a live input heard meanwhile: how loud it came in, the bars and their hits.
 */
'use strict';

Object.assign(UI, {
  FLAME_CHROME: "Chrome's own layout and painting",
  FLAME_LENGTHS: [10, 30, 60, 120], // s

  /* what the pieces are that mostly come up, in plain words */
  FLAME_WORDS: {
    'Preview.loop': 'one turn of the preview',
    'Preview.draw': 'drawing one frame of the grid',
    'Preview.drawCells': "every cell's picture",
    'Preview.measure': 'the figures once a second, and letting go of what nothing uses',
    'Compositor.cells': "every cell's picture onto the canvas",
    'Compositor.finish': 'everything that goes over the cells: Mosh, the Look, borders, countdown',
    'Compositor.finishOver': 'the Look, borders, masks, countdown',
    'Compositor.paintCells': 'the colour filters',
    'Transitions.draw': 'a transition between two pictures',
    'Mosh.apply': 'Mosh',
    'Schedule.at': 'working out what a cell shows now',
    'Scenes.at': 'working out which scene plays now',
    'CellPlayer.update': "a cell's players: opening, following and closing its clips",
    'FrameDeck.pump': 'decoding clips on the processor',
    'UI.liveTick': 'one turn of the Live view',
    'UI.followTransport': 'the play bar and the playhead',
    'Generators.paint': 'a live source',
    'Generators.paintNow': 'a live source',
    'Tracking.frame': 'faces and hands',
    'canvas.drawImage': 'copying a picture (a video frame, a canvas) onto another',
    'canvas.getImageData': 'reading pixels back from the graphics card: slow',
    'graphics card.readPixels': 'reading pixels back from the graphics card: slow',
    'graphics card.drawArrays': 'handing a drawing to the graphics card',
    'graphics card.texImage2D': 'sending a picture to the graphics card',
    'graphics card.linkProgram': 'making a shader',
    'graphics card.getProgramParameter': 'waiting for a shader to be made',
  },

  /* → the row for the Diagnostics section */
  buildFlame() {
    const record = this.button('Record', () => (Flame.recording ? Flame.stop() : this.recordFlame()));
    const show = this.button('Show', () => this.toggleFlame(true));
    record.title = "Play this long and note where each frame's time goes";
    show.disabled = true;
    const length = this.select(
      this.FLAME_LENGTHS.map((seconds) => [seconds, seconds < 120 ? `${seconds} s` : `${seconds / 60} min`]),
      (value) => {
        Flame.length(Number(value));
        Saved.write('videoarray.flame', Number(value));
      }
    );
    const kept = Saved.read('videoarray.flame', 30);
    length.value = this.FLAME_LENGTHS.includes(kept) ? kept : 30;
    length.title = 'How long to record';
    Flame.length(Number(length.value));
    const ui = (this.flameUi = { record, show, length, part: 'average', path: [] });
    const which = this.toggles(
      [
        ['average', 'App'],
        ['worst', 'App, longest'],
        ['card', 'Graphics card'],
        ['sound', 'Sound input'],
      ],
      (value) => {
        ui.part = value;
        ui.path = [];
        this.drawFlame();
      }
    );
    which.show('average');
    Object.assign(ui, {
      sums: el('div.flame-sums'),
      graph: el('div.flame-graph'),
      says: el('div.flame-says'),
      listHead: el('div.shortcut-head', {}, 'TAKES LONGEST ITSELF'),
      list: el('div.flame-list'),
      foot: el('div.shortcut-foot'),
    });
    const save = this.button('Export', () => this.exportDiagnostics(false, ui.foot), '.flame-export');
    save.title = "This recording and Diagnostics' figures as one file: the same as Export there";
    ui.sheet = el(
      'div',
      {
        id: 'flame',
        hidden: true,
        role: 'dialog',
        'aria-label': 'Flame graph',
        onclick: (event) => event.target === ui.sheet && this.toggleFlame(false),
      },
      el(
        'div.shortcut-box',
        {},
        el(
          'div.shortcut-title',
          {},
          el('span', {}, '[ FLAME GRAPH ]'),
          save,
          this.button('✕', () => this.toggleFlame(false), '.small.quiet')
        ),
        el('div.flame-head', {}, which, ui.sums),
        ui.graph,
        ui.says,
        ui.listHead,
        ui.list,
        ui.foot
      )
    );
    document.body.append(ui.sheet);
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || ui.sheet.hidden) return;
        event.preventDefault();
        event.stopPropagation();
        this.toggleFlame(false);
      },
      true
    );
    return this.toggleRow('Flame graph', [length, record, show]);
  },

  /* Records what's on screen, played for it if it stands still, and shows the graph. */
  async recordFlame() {
    const ui = this.flameUi;
    const { said } = this.diagUi;
    const live = this.liveShown();
    const stage = this.liveStage;
    const [playing, running] = [Clock.playing, stage.running];
    if (live) {
      stage.running = true;
      this.wakeLive();
    } else if (!playing) Clock.play();
    said.textContent = '';
    ui.record.classList.add('on');
    ui.length.disabled = true;
    const result = await Flame.start((left) => (ui.record.textContent = `${left} s`));
    ui.record.classList.remove('on');
    ui.length.disabled = false;
    ui.record.textContent = 'Record';
    if (live) stage.running = running;
    else if (!playing && Clock.playing) Clock.pause();
    if (!result) {
      said.textContent = 'Stopped: nothing recorded.';
      return;
    }
    ui.show.disabled = false;
    ui.path = [];
    this.toggleFlame(true);
  },

  toggleFlame(show) {
    this.flameUi.sheet.hidden = !show;
    if (show) this.drawFlame();
  },

  /* ── the graph ── */

  drawFlame() {
    const ui = this.flameUi;
    const { result } = Flame;
    if (!result) return;
    const heard = ui.part === 'sound';
    ui.listHead.hidden = ui.list.hidden = heard;
    ui.foot.textContent = `${heard ? '' : 'click a piece to widen it · '}Export saves all of it as one file · Esc`;
    if (heard) return this.drawFlameSound(result.sound);
    const { gpu } = result;
    const onCard = ui.part === 'card';
    const part =
      ui.part === 'worst'
        ? result.worst
        : onCard
          ? { busy: gpu ? gpu.busy : 0, page: 0, tree: gpu ? gpu.tree : [] }
          : result;
    const ms = (value) => value.toFixed(1);
    const budget = result.budget;
    const free = budget - part.busy - part.page;
    const fact = this.flameFact;
    ui.sums.replaceChildren(
      ui.part === 'worst'
        ? fact('CAME AFTER', `${ms(part.gap)} ms`, part.gap > budget * 1.5)
        : fact('DRAWN', `${result.fps} of ${result.rate} a second`, result.fps < result.rate * 0.9),
      onCard ? '' : fact('APP', `${ms(part.busy)} of ${ms(budget)} ms`, part.busy > budget),
      onCard ? '' : fact('CHROME', `about ${ms(part.page)} ms`),
      gpu
        ? fact('CARD', `about ${ms(gpu.busy)} of ${ms(budget)} ms`, gpu.busy > budget)
        : fact('CARD', 'not measured: no WebGL'),
      onCard ? '' : fact('FREE', `${ms(Math.max(0, free))} ms`, free <= 0)
    );

    const width = Math.max(budget, part.busy + part.page);
    const page = { name: this.FLAME_CHROME, ms: part.page, calls: 0, kids: [] };
    const all = { name: 'All', ms: width, calls: 0, kids: onCard ? part.tree : [...part.tree, page] };
    // (the path is kept by place, so it holds only for the tree it was picked in)
    const path = [all, ...ui.path];
    const open = path.at(-1);
    const rows = [];
    const put = (node, depth, from, share, above) => {
      if (share < 0.0012) return;
      (rows[depth] = rows[depth] || []).push(this.flameBlock(node, from, share, above, budget));
      let x = from;
      for (const kid of node.kids) {
        const part = (kid.ms / node.ms) * share;
        put(kid, depth + 1, x, part, [...above, kid]);
        x += part;
      }
    };
    path
      .slice(0, -1)
      .forEach((node, i) => (rows[i] = [this.flameBlock(node, 0, 1, ui.path.slice(0, i), budget)]));
    put(open, path.length - 1, 0, 1, ui.path);
    ui.graph.replaceChildren(...rows.map((blocks) => el('div.flame-row', {}, blocks)));
    ui.list.replaceChildren(...this.flameHeaviest(part.tree, budget));
    this.sayFlame(null);
  },

  flameFact(name, text, warn) {
    return el(`span${warn ? '.warn' : ''}`, {}, el('small', {}, name), ` ${text}`);
  },

  /* what a live input heard (Flame.sound), or that there was none */
  drawFlameSound(sound) {
    const ui = this.flameUi;
    ui.says.title = '';
    if (!sound) {
      ui.sums.replaceChildren();
      ui.graph.replaceChildren();
      ui.says.textContent = 'No device or tab was open as the sound input while this was recorded.';
      return;
    }
    const { loudest, usual, clipped, gain, hits, each, lines, chrome, muted } = sound;
    const db = (value) => (value <= Flame.QUIET ? 'silent' : `${value.toFixed(0)} dB`);
    const quiet = loudest < -30;
    ui.sums.replaceChildren(
      this.flameFact('LOUDEST', db(loudest), quiet || clipped > 0),
      this.flameFact('USUAL', db(usual)),
      this.flameFact('GAIN', `+${gain} dB`),
      this.flameFact('BEATS', hits.beat),
      this.flameFact('HITS', `${hits.high} high, ${hits.mid} mid, ${hits.bass} bass`)
    );
    const lane = (name, column, bit, line) =>
      this.flameLane(
        name,
        each.map((one) => one[column] / 100),
        each.map((one) => (one[6] & bit ? 1 : 0)),
        line
      );
    // (the level from −72 dB, about a quiet room, to the most there is)
    const level = each.map((one) => clamp(1 + one[1] / 72, 0, 1));
    ui.graph.replaceChildren(
      this.flameLane(
        'Level',
        level,
        each.map((one) => (one[6] & 8 ? 1 : 0))
      ),
      lane('High', 5, 4, lines.high),
      lane('Mid', 4, 2, lines.mid),
      lane('Bass', 3, 1, lines.bass)
    );
    const changed = [
      chrome.autoGainControl && 'changes the volume by itself',
      chrome.noiseSuppression && 'takes out noise',
      chrome.echoCancellation && 'takes out echo',
    ].filter(Boolean);
    ui.says.textContent = [
      muted || loudest <= Flame.QUIET
        ? 'Nothing came in: the input is muted or silent.'
        : clipped
          ? `Too loud: ${plural(clipped, 'frame')} reached the most there is (0 dB). Turn the input down.`
          : quiet
            ? gain
              ? `Quiet, lifted here by its Gain of ${gain} dB.`
              : "Quiet: turn it up in the system, or raise its Gain (the sound's Input)."
            : 'A good level.',
      changed.length ? `Chrome ${changed.join(', ')}.` : '',
      'Ticks: beats and hits. Dashes: the trigger lines.',
    ]
      .filter(Boolean)
      .join(' ');
  },

  /* one curve over the recording: `values` 0–1, `hits` 0 or 1, `line` 0–1 or none (all numbers of ours) */
  flameLane(name, values, hits, line) {
    const x = (i) => ((i / Math.max(1, values.length - 1)) * 1000).toFixed(1);
    const y = (value) => (100 - value * 100).toFixed(1);
    const curve = values.map((value, i) => `L${x(i)} ${y(value)}`).join('');
    const ticks = hits.map((hit, i) => (hit ? `M${x(i)} 0V14` : '')).join('');
    const picture = el('div.flame-curve');
    picture.innerHTML =
      '<svg viewBox="0 0 1000 100" preserveAspectRatio="none">' +
      `<path class="fill" d="M0 100${curve}L1000 100Z"/><path class="ticks" d="${ticks}"/>` +
      (line === undefined ? '' : `<path class="line" d="M0 ${y(line)}H1000"/>`) +
      '</svg>';
    return el('div.flame-lane', {}, el('small', {}, name), picture);
  },

  /* one piece: `from` and `share` of the width; `above`: the pieces it lies under, itself last */
  flameBlock(node, from, share, above, budget) {
    const ui = this.flameUi;
    const own = node.ms - node.kids.reduce((sum, kid) => sum + kid.ms, 0);
    const ours = above.length && above[0].name !== this.FLAME_CHROME;
    const heat = ours ? Math.round(18 + 60 * Math.min(1, own / budget / 0.15)) : 8;
    return el(
      `button.flame-block${heat > 45 ? '.hot' : ''}`,
      {
        type: 'button',
        style: `left:${(from * 100).toFixed(3)}%;width:${(share * 100).toFixed(3)}%;--heat:${heat}%`,
        onclick: () => {
          ui.path = above;
          this.drawFlame();
        },
        onpointerenter: () => this.sayFlame(node, own, budget),
        onfocus: () => this.sayFlame(node, own, budget),
      },
      above.length ? node.name : `${node.ms.toFixed(1)} ms`
    );
  },

  sayFlame(node, own, budget) {
    const { says } = this.flameUi;
    if (!node) {
      const { leftOut, cost, seconds, frames, fps, rate, busy, page, gpu, budget: length } = Flame.result;
      if (this.flameUi.part === 'card') {
        says.title = '';
        says.textContent = !gpu
          ? "Chrome gave no WebGL, so there's no way to wait for the graphics card."
          : gpu.software
            ? 'No graphics card here: Chrome does all of this on the processor.'
            : `${gpu.frames} frames drawn step by step · ${gpu.timer ? "with Chrome's timer for live sources" : 'Chrome has no timer here: by waiting only'} · not in it: decoding clips, showing the page`;
        return;
      }
      // (decoding clips isn't in either graph: it only shows as frames missing)
      const missing = fps < rate * 0.9 && busy + page < length * 0.7;
      const full = gpu && !gpu.software && gpu.busy > length * 0.7;
      says.textContent = !missing
        ? `${frames} frames in ${seconds} s · recording added about ${cost} ms a frame`
        : full
          ? 'Frames are missing though the app has time left: the graphics card is full.'
          : 'Frames are missing though the app and the graphics card have time left: decoding the clips, or what else runs on this computer.';
      says.title = leftOut.length ? `Called too often to be shown by themselves: ${leftOut.join(', ')}` : '';
      return;
    }
    const words = this.FLAME_WORDS[node.name.split(' · ')[0]];
    const times = node.calls ? ` · ${node.calls} calls` : '';
    says.title = '';
    says.textContent = `${node.name}${words ? ` (${words})` : ''}: ${node.ms.toFixed(2)} ms, ${Math.round((node.ms / budget) * 100)}% of a frame · itself ${Math.max(0, own).toFixed(2)} ms${times}`;
  },

  /* the pieces whose own work (without what they call) adds up to most, wherever they were called */
  flameHeaviest(tree, budget) {
    const sums = new Map();
    const add = (node) => {
      const own = node.ms - node.kids.reduce((sum, kid) => sum + kid.ms, 0);
      sums.set(node.name, (sums.get(node.name) || 0) + Math.max(0, own));
      node.kids.forEach(add);
    };
    tree.forEach(add);
    const longest = [...sums].sort((a, b) => b[1] - a[1]).slice(0, 8);
    return longest.map(([name, ms]) =>
      el(
        'div.flame-line',
        { title: this.FLAME_WORDS[name.split(' · ')[0]] || '' },
        el('span.flame-name', {}, name),
        el(
          'span.flame-bar',
          {},
          el('i', { style: `width:${Math.min(100, (ms / budget) * 100).toFixed(1)}%` })
        ),
        el('span', {}, `${ms.toFixed(2)} ms`)
      )
    );
  },
});
