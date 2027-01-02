// Cloud City rules. Pure functions: every change returns a new state.
import { LEVELS, SERVICES, OPTIONAL_SERVICE } from './levels.js';

export const CITY_KEY = 'aws-community-world.city.v1';

const SPAWN_GAP = 0.35; // seconds between visitors
const HOP_TIME = 0.5; // seconds per road
const PILE_TIME = 1.2; // seconds visitors pile up before a run is called failed

const levelOf = (id) => LEVELS.find((level) => level.id === id);
const kiro = (text, tone = 'info') => ({ speaker: 'Kiro', text, tone });
const stageOf = (state) => levelOf(state.levelId).stages[state.stage];
const editable = (state) => state.phase === 'build' || state.phase === 'incident';
const hasLink = (links, from, to) => links.some((link) => link[0] === from && link[1] === to);

export function createGame(levelId) {
  const level = levelOf(levelId);
  if (!level) throw new Error(`Unknown level: ${levelId}`);
  return {
    levelId,
    phase: 'build',
    stage: 'build',
    placed: {},
    links: [],
    message: kiro(level.intro),
    health: 100,
    served: 0,
    target: level.stages.build.target,
    dropped: 0,
    jam: null,
    requests: [],
    stars: 0,
    failedRuns: 0,
    hintsUsed: 0,
    run: null,
  };
}

export function visiblePads(state) {
  return levelOf(state.levelId).pads.filter((p) => p.stage === 'build' || state.stage === 'incident');
}

// An edit clears the last run's jam and visitors. Kiro's explanation stays on screen.
const edited = (state, changes) => ({ ...state, ...changes, jam: null, requests: [], health: 100, dropped: 0, served: 0, run: null });

export function place(state, padId, serviceId) {
  if (!editable(state)) return state;
  if (!visiblePads(state).some((p) => p.id === padId)) return state;
  if (!levelOf(state.levelId).palette.includes(serviceId)) return state;
  if (state.placed[padId] === serviceId) return state;
  return edited(state, { placed: { ...state.placed, [padId]: serviceId } });
}

export function remove(state, padId) {
  if (!editable(state) || !Object.hasOwn(state.placed, padId)) return state;
  const placed = { ...state.placed };
  delete placed[padId];
  return edited(state, { placed, links: state.links.filter((link) => !link.includes(padId)) });
}

export function toggleLink(state, fromId, toId) {
  if (!editable(state) || fromId === toId || toId === 'users') return state;
  const exists = (id) => id === 'users' || Object.hasOwn(state.placed, id);
  if (!exists(fromId) || !exists(toId)) return state;
  const links = hasLink(state.links, fromId, toId)
    ? state.links.filter((link) => !(link[0] === fromId && link[1] === toId))
    : [...state.links, [fromId, toId]];
  return edited(state, { links });
}

// Try every way of giving the placed buildings the stage's roles and keep the closest fit.
function bestFit(state, stage) {
  const roles = Object.entries({ ...stage.roles, ...stage.extras });
  const pads = Object.keys(state.placed);
  const cloudwatch = new Set(pads.filter((id) => state.placed[id] === OPTIONAL_SERVICE));
  const roads = state.links.filter(([from, to]) => !(cloudwatch.has(to) && from !== 'users' && !cloudwatch.has(from)));
  const shares = (a, b) => (stage.share || []).some((pair) => pair.includes(a) && pair.includes(b));
  let best = null;

  const evaluate = (roleMap) => {
    const ids = { users: 'users', ...roleMap };
    const allowed = [];
    const route = [];
    const unmet = [];
    const resolve = ([from, to]) => (ids[from] && ids[to] && ids[from] !== ids[to] ? [ids[from], ids[to]] : null);
    for (const need of stage.needs) {
      let met = false;
      for (const option of need.options) {
        const wanted = option.map(resolve);
        if (!wanted.every((link) => link && hasLink(roads, ...link))) continue;
        if (!met) route.push(...wanted);
        met = true;
        allowed.push(...wanted);
      }
      if (!met) unmet.push(need);
    }
    for (const link of stage.optional.map(resolve)) if (link) allowed.push(link);
    const extra = roads.filter(([from, to]) => !hasLink(allowed, from, to));
    const missing = Object.keys(stage.roles).filter((role) => !roleMap[role]);
    // On a tie, keep roads the player already had in the roles they had (stage.keep).
    const kept = (stage.keep || []).filter(([a, b]) => ids[a] && ids[b]
      && (hasLink(roads, ids[a], ids[b]) || hasLink(roads, ids[b], ids[a]))).length;
    const score = missing.length * 10000 + extra.length * 100 + unmet.length * 10 - kept;
    if (!best || score < best.score) best = { score, ids, route, unmet, extra, missing };
  };

  const assign = (index, roleMap) => {
    if (index === roles.length) return evaluate(roleMap);
    const [role, service] = roles[index];
    const free = pads.filter((id) => state.placed[id] === service
      && Object.entries(roleMap).every(([other, used]) => used !== id || shares(role, other)));
    if (!free.length) return assign(index + 1, roleMap);
    for (const id of free) assign(index + 1, { ...roleMap, [role]: id });
    return undefined;
  };
  assign(0, {});
  return best;
}

function freePlotHint(state, fit, wantedName) {
  if (visiblePads(state).some((p) => !state.placed[p.id])) return `Place ${wantedName} on an empty plot.`;
  const used = new Set(Object.values(fit.ids));
  const spare = Object.keys(state.placed).find((id) => !used.has(id));
  if (!spare) return `Make room for ${wantedName}: replace one of your buildings.`;
  const label = levelOf(state.levelId).pads.find((p) => p.id === spare).label;
  return `Replace the spare ${SERVICES[state.placed[spare]].short} on the ${label} with ${wantedName}.`;
}

// Why the current design would not work, or null when it would.
function diagnose(state) {
  const level = levelOf(state.levelId);
  const stage = stageOf(state);
  const fit = bestFit(state, stage);
  const service = (id) => (id === 'users' ? 'users' : state.placed[id]);
  const name = (id) => (id === 'users' ? 'visitors' : SERVICES[state.placed[id]].short);
  const wanted = new Set(Object.values({ ...stage.roles, ...stage.extras }));

  const decoy = Object.keys(state.placed)
    .find((id) => !wanted.has(state.placed[id]) && state.placed[id] !== OPTIONAL_SERVICE);
  if (decoy) {
    const serviceId = state.placed[decoy];
    const reason = level.decoys[serviceId] || `${SERVICES[serviceId].name} has no job in this design.`;
    return { fit, at: decoy, reason, hint: `Remove ${SERVICES[serviceId].short}. It does not help here.` };
  }

  if (fit.missing.length) {
    const role = fit.missing[0];
    const need = fit.unmet[0];
    return {
      fit,
      at: (need && fit.ids[need.at]) || 'users',
      reason: stage.missing[role],
      hint: freePlotHint(state, fit, SERVICES[stage.roles[role]].name),
    };
  }

  if (fit.extra.length) {
    const [from, to] = fit.extra[0];
    const key = `${service(from)}>${service(to)}`;
    const reversed = stage.needs.some((need) => need.options.some((option) => option.some(
      ([a, b]) => fit.ids[a] === to && fit.ids[b] === from,
    )));
    const reason = stage.wrong?.[key]
      || (reversed ? `That road points the wrong way. Draw it from ${name(to)} to ${name(from)}.` : level.wrong[key])
      || `This design has no job for a road from ${name(from)} to ${name(to)}.`;
    return { fit, at: from, reason, hint: `Remove the road from ${name(from)} to ${name(to)}.` };
  }

  if (fit.unmet.length) {
    const need = fit.unmet[0];
    return { fit, at: fit.ids[need.at] || 'users', reason: need.reason, hint: need.hint };
  }
  return { fit, at: null };
}

// Shortest chain of roads from the visitors to a node.
function pathTo(links, node) {
  const queue = [['users', []]];
  const seen = new Set(['users']);
  for (const [at, path] of queue) {
    if (at === node) return path;
    for (const [from, to] of links) {
      if (from !== at || seen.has(to)) continue;
      seen.add(to);
      queue.push([to, [...path, [from, to]]]);
    }
  }
  return [];
}

export function run(state) {
  if (!editable(state)) return state;
  const problem = diagnose(state);
  const hops = problem.at ? pathTo(state.links, problem.at) : problem.fit.route;
  const target = stageOf(state).target;
  return {
    ...state,
    phase: 'running',
    health: 100,
    served: 0,
    target,
    dropped: 0,
    jam: null,
    requests: [],
    message: kiro('Gates open! Watch where the visitors go.'),
    run: { clock: 0, hops, fail: problem.at ? { at: problem.at, reason: problem.reason } : null },
  };
}

function chains(hops) {
  const result = [];
  for (const hop of hops) {
    const last = result.at(-1);
    if (last && last.at(-1)[1] === hop[0]) last.push(hop);
    else result.push([hop]);
  }
  return result.map((trip) => (trip[0][0] === 'users' ? trip : [...pathTo(hops, trip[0][0]), ...trip]));
}

// Visitors in motion at a given time. With a jam they stop at the end of the path.
function visitors(run, target, clock) {
  const { hops, fail } = run;
  const trips = fail ? [hops] : chains(hops);
  const requests = [];
  let served = 0;
  const count = Math.min(target, Math.floor(clock / SPAWN_GAP) + 1);
  for (let i = 0; i < count; i += 1) {
    const progress = (clock - i * SPAWN_GAP) / HOP_TIME;
    const hop = Math.floor(progress);
    const trip = trips[i % trips.length] || [];
    if (hop < trip.length) {
      const [from, to] = trip[hop];
      requests.push({ key: `r${i}`, from, to, t: Math.max(0, progress - hop), status: 'moving' });
    } else if (fail) {
      // With no road to follow, visitors wait at the entrance.
      const [from, to] = hops.at(-1) || ['users', fail.at];
      requests.push({ key: `r${i}`, from, to, t: hops.length ? 1 : 0, status: 'jammed' });
    } else {
      served += 1;
    }
  }
  return { requests, served };
}

const starsFor = (state) => Math.max(1, 3 - (state.failedRuns > 0) - (state.failedRuns > 2) - (state.hintsUsed > 0));

function startIncident(state) {
  const level = levelOf(state.levelId);
  const next = { ...state, stage: 'incident', phase: 'incident', run: null, failedBefore: state.failedRuns };
  const fit = bestFit(state, level.stages.build);
  const at = fit.ids[level.surge.at] || 'users';
  const [from, to] = pathTo(state.links, at).at(-1) || ['users', at];
  return {
    ...next,
    target: level.stages.incident.target,
    health: 45,
    dropped: level.surge.dropped,
    jam: { at, reason: level.surge.reason },
    requests: Array.from({ length: 6 }, (_, i) => ({ key: `s${i}`, from, to, t: 1, status: 'jammed' })),
    message: kiro(level.surge.text, 'bad'),
  };
}

export function tick(state, seconds) {
  if (state.phase !== 'running' || !(seconds > 0)) return state;
  const clock = state.run.clock + seconds;
  const active = { ...state.run, clock };
  const { requests, served } = visitors(active, state.target, clock);
  const next = { ...state, run: active, requests, served };

  const { fail, hops } = state.run;
  if (fail) {
    const arrival = Math.max(1, hops.length * HOP_TIME);
    if (clock < arrival) return next;
    if (clock < arrival + PILE_TIME) return { ...next, jam: fail, health: 70 };
    return {
      ...next,
      phase: state.stage,
      jam: fail,
      health: 35,
      dropped: requests.filter((r) => r.status === 'jammed').length,
      failedRuns: state.failedRuns + 1,
      message: kiro(fail.reason, 'bad'),
      run: null,
    };
  }

  if (served < state.target) return next;
  if (state.stage === 'build') {
    return startIncident({ ...next, served });
  }
  const success = stageOf(state).success;
  return { ...next, phase: 'won', stars: starsFor(state), requests: [], message: kiro(success, 'good'), run: null };
}

export function hint(state) {
  if (state.phase === 'won') return 'This district is running. Head back to the map for the next one.';
  if (state.phase === 'running') return 'Watch the visitors. Where they stop tells you what to fix.';
  const problem = diagnose(state);
  return problem.at ? problem.hint : 'Your design looks complete. Press Run to try it.';
}

// Addition to the contract: use this for the Hint button so the hint counts against stars.
export function takeHint(state) {
  if (!editable(state)) return state;
  return { ...state, hintsUsed: state.hintsUsed + 1, message: kiro(hint(state)) };
}

const clampStars = (value) => (Number.isFinite(value) ? Math.min(3, Math.max(0, Math.floor(value))) : 0);

// Accepts the raw localStorage string, an already parsed object, or nothing.
export function readProgress(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }
  return { stars: Object.fromEntries(LEVELS.map(({ id }) => [id, clampStars(data?.stars?.[id])])) };
}

export function recordWin(progress, levelId, stars) {
  const current = readProgress(progress);
  if (!levelOf(levelId)) return current;
  return { stars: { ...current.stars, [levelId]: Math.max(current.stars[levelId], clampStars(stars)) } };
}

export function isUnlocked(progress, levelId) {
  const index = LEVELS.findIndex((level) => level.id === levelId);
  if (index < 0) return false;
  return index === 0 || readProgress(progress).stars[LEVELS[index - 1].id] > 0;
}
