/* panels/fpsdetails.js: what pointing at the play bar's FPS box shows: how evenly the frames come, how long one takes,
 * what holds the number where it is, and how much is playing. Diagnostics (panels/diagnostics.js) has the computer's
 * side, for finding faults; this is about the picture on screen now.
 *
 * Adds to UI: bindFpsDetails, pace, fpsDetails, fpsLimit, fpsGraph
 *
 * Nothing is worked out until the pointer is on the box, and then once a second (Bus 'stats', or 'diagnostics' in the
 * Live view). The graphics card's own time is only measured meanwhile (Diagnostics.watch).
 */
'use strict';

Object.assign(UI, {
  FPS_SECONDS: 3, // the details are about the last so many

  bindFpsDetails() {
    const { box } = this.gauges.fps;
    const point = (on) => {
      this.fpsPointed = on;
      Diagnostics.watch('fps', on);
      this.refreshFps();
    };
    box.addEventListener('pointerenter', () => point(true));
    box.addEventListener('pointerleave', () => point(false));
    Bus.on('diagnostics', () => this.liveShown() && this.refreshFps());
  },

  /* How the preview on screen is doing, the grid's or the Live view's: { where, fps, target, dropped }, or null while
     it stands still. */
  pace() {
    if (Exporter.running) return null;
    if (this.liveShown()) {
      const { fps, running } = this.liveStage;
      if (!fps || !(running || Clock.playing)) return null;
      return { where: 'live', fps, target: Math.min(60, Preview.rate()), dropped: 0 };
    }
    const { stats } = Preview;
    return stats && stats.live ? { where: 'grid', ...stats } : null;
  },

  /* → the rows for the tip */
  fpsDetails(pace) {
    const { where, fps, target } = pace;
    const budget = 1000 / target;
    const row = (name, text, warn = false) =>
      text && el(`span.gauge-row${warn ? '.warn' : ''}`, {}, el('small', {}, name), el('span', {}, text));
    const frames = Diagnostics.frames[where].slice(-Math.round(target * this.FPS_SECONDS));
    const gaps = Diagnostics.spread(frames.map((one) => one.gap));
    const script = Diagnostics.spread(frames.map((one) => one.ms));
    const card = Diagnostics.cardTime(where, frames.length);
    const late = frames.filter((one) => one.gap > budget * 1.5).length;
    const ms = (value) => value.toFixed(1);
    const { width, height } = where === 'live' ? this.liveViewUi.canvas : Preview.canvas;
    const { count, pixels } = Generators.lastWork;
    const size = `${width} × ${height}`;
    const quality =
      Preview.settings.quality === 'auto' ? this.autoStep() || 'Auto' : `${Preview.settings.quality}%`;
    return [
      row('Drawn', `${fps.toFixed(1)} of ${target} a second`, fps < target * 0.9),
      row('Limit', this.fpsLimit(where)),
      gaps && this.fpsGraph(frames, budget),
      gaps && row('Frame', `every ${ms(gaps.average)} ms, longest ${ms(gaps.worst)}`),
      gaps && row('Late', `${late} of the last ${frames.length}`, late > frames.length * 0.1),
      script && row('App', `${ms(script.average)} of ${ms(budget)} ms`, script.average > budget),
      count > 0 &&
        card &&
        !card.unsure &&
        row('Card', `${ms(card.average)} of ${ms(budget)} ms, live sources`, card.average > budget),
      count > 0 &&
        row(
          'Live',
          `${plural(count, 'picture')} a frame${pixels ? `, ${(pixels / 1e6).toFixed(2)} MP` : ''}`
        ),
      pace.playing > 0 &&
        row(
          'Clips',
          `${pace.playing} playing, ${(pace.dropped * 100).toFixed(1)}% dropped`,
          pace.dropped > 0.05
        ),
      row('Size', size),
      row('Quality', quality, Preview.power > 0),
      // (as often as it has been seen to; under 49, no screen but a page that never kept up)
      Preview.refresh > 49 && row('Screen', `about ${Math.round(Preview.refresh)} Hz`),
    ];
  },

  /* why it draws no more than it does */
  fpsLimit(where) {
    const rate = Preview.rate();
    const { fps } = Preview.shown || Project.data;
    const { fpsCap } = Preview.settings;
    if (where === 'live' && rate > 60) return '60, the Live view';
    if (rate < fps && rate < (fpsCap || Infinity)) return `${rate}, Quality Auto`;
    if (rate < fps) return `${rate}, set in this box`;
    return `${rate}, the composition${fpsCap === fps ? ' + this box' : ''}`;
  },

  /* A bar for each frame: how long after the one before it came. The line is where it should be. */
  fpsGraph(frames, budget) {
    const [W, H] = [220, 30];
    const svg = (tag, attributes) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      return node;
    };
    const step = W / frames.length;
    const line = H / 2.5; // (the graph ends at two and a half frames)
    const bars = { fine: '', late: '' };
    frames.forEach(({ gap }, i) => {
      const h = Math.min(H, (gap / budget) * line);
      const x = (i * step).toFixed(2);
      bars[gap > budget * 1.5 ? 'late' : 'fine'] +=
        `M${x} ${H}v${(-h).toFixed(2)}h${(step * 0.7).toFixed(2)}V${H}z`;
    });
    const graph = svg('svg', { class: 'gauge-graph', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
    graph.append(
      svg('path', { d: bars.fine }),
      svg('path', { class: 'late', d: bars.late }),
      svg('path', { class: 'due', d: `M0 ${H - line}H${W}` })
    );
    return graph;
  },
});
