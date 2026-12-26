/* genlink.js: live sources of the Maps style that go together: a map and a wireframe city, or two maps, showing the same
 * place and the same spot in it (gen.link: the id of the one it follows).
 *
 * Defines: GenLink
 *
 * `GenLink.follow` turns a recipe with a link into what it shows now: the land of the one it follows (its leader), and
 * `sites(n)`, the place cycle n is about. Both draw with the same `sites` (GenShow.target asks for them), worked out for
 * a 16:9 picture whatever the cells' shapes. A survey keeps in step with its leader's; a wireframe starts on each place
 * once its leader has picked it (gen.led: { n, into (beats since), flow }). The leader is read as the first cell playing
 * it shows it. Nothing is remembered, so a render matches the preview.
 */
'use strict';

const GenLink = {
  BOX: { x: 0, y: 0, w: 1600, h: 900 },
  FOLLOWS: ['survey', 'city'], // the movements that go where the leader goes; the others share its land

  /* the one at the head of the chain `gen` hangs on, or null */
  leader(gen, project) {
    const seen = new Set([gen.id, gen.draft]);
    let one = gen;
    while (one.link) {
      const next = Generators.find(project, one.link);
      if (!next || seen.has(next.id) || next.style !== 'maps') break;
      seen.add(next.id);
      one = next;
    }
    return one === gen ? null : one;
  },

  /* could `gen` follow `other` without going round in a circle? */
  allowed(gen, other, project) {
    if (other === gen || other.style !== 'maps' || other.id === gen.draft) return false;
    for (let one = other, i = 0; one && one.link && i < 50; i++) {
      if (one.link === gen.id || one.link === gen.draft) return false;
      one = Generators.find(project, one.link);
    }
    return true;
  },

  /* how a leader is seen: by the first cell that plays it */
  look(leader, project, now) {
    const cell = (project.cells || []).find(
      ({ source }) => source && source.kind === 'gen' && source.id === leader.id
    );
    return { t: now, cell: cell ? cell.seed : null };
  },

  /* The leader now: { gen, state, length (beats in a cycle), pick (beats into it when its place is known), n, into } */
  lead(gen, project, now) {
    const look = this.look(gen, project, now);
    const state = Generators.state(gen, project, now, look);
    const beat = Generators.beatAt(project, now);
    const { beats } = Generators.variation(gen, look.cell);
    const flow = state.flow ?? 64 + beats + Generators.flowAt(project, now, beat);
    const steps = gen.play === 'journey' ? 10 : 8;
    const length = steps * gen.pace;
    const pick = { survey: 1.7, journey: 5, seek: GenSeek.steps(gen).lock }[gen.play] || 0;
    const n = Math.floor(Math.max(0, flow) / length);
    const out = { gen, state, flow, length, pick: pick * gen.pace, n, into: flow - n * length };
    if (!GenCalls.leads(gen, state)) return out;
    // the sound runs its survey: `callCount` hits, and one that leaves a single place
    const turns = gen.callCount + 3;
    const { index } = state.calls[0];
    out.n = Math.floor(index / turns);
    const q = index - out.n * turns;
    const picked = state.calls[q >= gen.callCount ? q - gen.callCount : q + 3];
    out.hits = { n: q >= gen.callCount ? out.n : out.n - 1, into: picked ? Math.max(0, flow - picked.flow) : 99 }; // prettier-ignore
    return out;
  },

  /* cycle n's place, as { x, y, name }, for the leader and all that follow it */
  sites(lead) {
    const { gen, state, length } = lead;
    const kept = new Map();
    return (n) => {
      if (kept.has(n)) return kept.get(n);
      const at = GenTour.at(gen, n);
      const land = GenMaps.land(at);
      if (!land) return null;
      const seed = state.uOwn;
      const frame = GenShow.views(at, state, this.BOX);
      const { wide, close, square, aspect } = frame;
      const reach = aspect.map((a) => Math.min(0.5, (wide * a) / 2));
      const among = { journey: GenJourney, city: GenWire }[gen.play];
      const site =
        gen.play === 'scroll'
          ? GenScroll.nearest(land, seed, n * length, at, frame)
          : gen.play === 'seek'
            ? GenSeek.target(land, seed, n)
            : GenShow.target(land, seed, n, close, square * wide, reach, among ? among.among(land) : null);
      kept.set(n, site);
      return site;
    };
  },

  /* → { gen, state } to draw a recipe with, or null when it isn't linked to anything (or by anything) */
  follow(gen, project, now, look) {
    if (gen.style !== 'maps') return null;
    const leader = gen.link ? this.leader(gen, project) : null;
    if (!leader) {
      // followed by others? then it goes where they are told it goes
      const followed = (project.generators || []).some(({ link }) => link && link === gen.id);
      if (!followed || !(gen.play in { survey: 1, journey: 1, city: 1 })) return null;
      return { gen: { ...gen, sites: this.sites(this.lead(gen, project, now)) }, state: null };
    }
    const lead = this.lead(leader, project, now);
    const sites = this.sites(lead);
    const { length } = lead;
    const state = Generators.state(gen, project, now, look);
    const as = (n, into, flow, tempo) => {
      const stop = GenTour.at(leader, n);
      const { land, seed, at, km, world, title } = stop;
      const own = {
        vast: GenMaps.vast(leader),
        land,
        seed,
        at,
        km,
        world: world ?? seed,
        title: gen.title || title,
        roam: false,
      };
      // (a list's places too, so it is the very same land)
      if (land === 'city' && leader.order === 'listed')
        for (const key of ['spots', 'order', 'slots', 'of', 'town', 'cityName']) own[key] = stop[key];
      return { gen: { ...gen, ...own, sites, led: { n, into, flow } }, state: { ...state, flow, tempo } };
    };
    const { flow } = lead;
    if (!this.FOLLOWS.includes(gen.play)) {
      const out = as(lead.n, lead.into, state.flow, state.tempo);
      if (GenTour.on(leader)) {
        const moved = GenTour.moved(leader, lead.flow);
        out.gen.toured = GenScenes.timed(
          { n: moved.n, ago: moved.into, every: moved.every },
          lead.state.tempo
        ); // (GenScenes)
      }
      delete out.gen.sites;
      delete out.gen.led;
      return out;
    }
    let { n, into } = lead;
    if (gen.play === 'city') {
      if (lead.hits) ({ n, into } = lead.hits);
      else if (into < lead.pick) [n, into] = [n - 1, into + length - lead.pick];
      else into -= lead.pick;
    }
    const step = (k, since) => {
      const out = as(k, since, flow, lead.state.tempo);
      out.state.uOwn = lead.state.uOwn;
      if (gen.play === 'survey') {
        delete out.gen.led;
        out.gen.pace = length / 8;
        if (lead.hits) {
          Object.assign(out.gen, { calls: 'hunt', callCount: leader.callCount, pace: leader.pace });
          out.state.calls = lead.state.calls;
        }
      }
      return out;
    };
    const out = step(n, into);
    // what it showed before, for the transition
    if (gen.play === 'city' || GenTour.on(leader)) {
      out.gen.since = into;
      out.gen.earlier = () => step(n - 1, into + length);
    }
    return out;
  },
};
