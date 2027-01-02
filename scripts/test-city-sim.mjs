import assert from 'node:assert/strict';
import test from 'node:test';
import { LEVELS, SERVICES } from '../src/city/levels.js';
import {
  CITY_KEY, createGame, hint, isUnlocked, place, readProgress, recordWin, remove,
  run, takeHint, tick, toggleLink, visiblePads,
} from '../src/city/sim.js';

const S3 = 'amazon-s3';
const FN = 'aws-lambda';
const DDB = 'amazon-dynamodb';
const API = 'amazon-api-gateway';
const CDN = 'amazon-cloudfront';
const SQS = 'amazon-simple-queue-service-sqs';
const REK = 'amazon-rekognition';
const GLUE = 'aws-glue';
const ATHENA = 'amazon-athena';
const WATCH = 'amazon-cloudwatch';
const EC2 = 'amazon-ec2';

const putAll = (state, entries) => Object.entries(entries).reduce((s, [p, svc]) => place(s, p, svc), state);
const link = (state, ...pairs) => pairs.reduce((s, [a, b]) => toggleLink(s, a, b), state);

function finish(state) {
  let s = run(state);
  assert.equal(s.phase, 'running');
  const seen = [];
  for (let i = 0; i < 1000 && s.phase === 'running'; i += 1) {
    s = tick(s, 0.1);
    seen.push(s);
  }
  assert.notEqual(s.phase, 'running', 'run must end');
  return { state: s, seen };
}
const end = (state) => finish(state).state;

const solutions = {
  photo: {
    build: (s) => link(
      putAll(s, { 'photo-1': S3, 'photo-2': FN, 'photo-3': REK, 'photo-4': DDB }),
      ['users', 'photo-1'], ['photo-1', 'photo-2'], ['photo-2', 'photo-3'], ['photo-2', 'photo-4'],
    ),
    fix: (s) => link(
      place(s, 'photo-5', SQS),
      ['photo-1', 'photo-2'], ['photo-1', 'photo-5'], ['photo-5', 'photo-2'],
    ),
  },
  tickets: {
    build: (s) => link(
      putAll(s, { 'tickets-1': API, 'tickets-2': FN, 'tickets-3': DDB }),
      ['users', 'tickets-1'], ['tickets-1', 'tickets-2'], ['tickets-2', 'tickets-3'],
    ),
    fix: (s) => link(
      place(s, 'tickets-4', CDN),
      ['users', 'tickets-1'], ['users', 'tickets-4'], ['tickets-4', 'tickets-1'],
    ),
  },
  crowd: {
    build: (s) => link(
      putAll(s, { 'crowd-1': S3, 'crowd-2': GLUE, 'crowd-3': ATHENA }),
      ['users', 'crowd-1'], ['crowd-1', 'crowd-2'], ['crowd-2', 'crowd-3'],
    ),
    // crowd-4 becomes the Glue job, crowd-5 the tidy store, crowd-2 stays the catalog.
    fix: (s) => link(
      putAll(s, { 'crowd-4': GLUE, 'crowd-5': S3 }),
      ['crowd-1', 'crowd-2'], ['crowd-1', 'crowd-4'], ['crowd-4', 'crowd-5'], ['crowd-5', 'crowd-2'],
    ),
  },
};

const toIncident = (id) => {
  const s = end(solutions[id].build(createGame(id)));
  assert.equal(s.phase, 'incident', s.jam?.reason);
  return s;
};

test('level data is well formed and matches the contract', () => {
  assert.deepEqual(LEVELS.map((l) => l.id), ['photo', 'tickets', 'crowd']);
  assert.equal(CITY_KEY, 'aws-community-world.city.v1');
  assert.equal(Object.keys(SERVICES).length, 11);
  for (const service of Object.values(SERVICES)) {
    assert.ok(service.name && service.short && service.does.endsWith('.'));
  }
  for (const level of LEVELS) {
    for (const key of ['title', 'district', 'goal', 'intro', 'recap']) assert.ok(level[key], `${level.id} ${key}`);
    assert.ok(level.topics instanceof RegExp && !level.topics.global);
    assert.match(level.source, /^https:\/\/docs\.aws\.amazon\.com\//);
    assert.ok(level.palette.every((id) => SERVICES[id]));
    for (const stage of Object.values(level.stages)) {
      assert.ok(Object.values(stage.roles).every((id) => level.palette.includes(id)));
      assert.ok(Object.keys(stage.roles).every((role) => stage.missing[role]), `${level.id} missing texts`);
    }
    const spots = level.pads;
    assert.equal(new Set(spots.map((p) => p.id)).size, spots.length);
    for (const a of spots) {
      assert.ok(Math.abs(a.x) <= 9 && Math.abs(a.z) <= 9 && ['build', 'incident'].includes(a.stage));
      for (const b of spots) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 4.5, `${a.id} ${b.id}`);
    }
    // Every decoy in the palette has its own explanation.
    const used = new Set(Object.values(level.stages.build.roles));
    for (const id of level.palette) if (!used.has(id) && id !== WATCH) assert.ok(level.decoys[id], `${level.id} ${id}`);
  }
});

for (const { id } of LEVELS) {
  test(`${id}: full playthrough wins with three stars`, () => {
    let s = createGame(id);
    assert.equal(s.message.speaker, 'Kiro');
    assert.ok(visiblePads(s).every((p) => p.stage === 'build'));
    s = end(solutions[id].build(s));
    assert.equal(s.phase, 'incident', s.jam?.reason);
    assert.equal(s.message.tone, 'bad');
    assert.ok(s.jam && s.health < 100 && s.dropped > 0 && s.served < s.target);
    assert.ok(visiblePads(s).some((p) => p.stage === 'incident'));
    assert.equal(s.failedRuns, 0);
    s = end(solutions[id].fix(s));
    assert.equal(s.phase, 'won', s.jam?.reason);
    assert.equal(s.stars, 3);
    assert.equal(s.served, s.target);
    assert.equal(s.health, 100);
    assert.equal(s.message.tone, 'good');
    assert.equal(run(s), s);
    assert.equal(place(s, visiblePads(s)[0].id, S3), s);
  });

  test(`${id}: running the unchanged design against the incident fails, then recovers`, () => {
    let s = end(toIncident(id));
    assert.equal(s.phase, 'incident');
    assert.equal(s.failedRuns, 1);
    assert.equal(s.message.tone, 'bad');
    assert.ok(s.jam.reason.length > 30);
    assert.ok(s.requests.some((r) => r.status === 'jammed'));
    s = end(solutions[id].fix(s));
    assert.equal(s.phase, 'won', s.jam?.reason);
    assert.equal(s.stars, 2);
  });

  test(`${id}: hints are informative and never change state`, () => {
    let s = createGame(id);
    let previous = hint(s);
    assert.ok(previous.length > 10);
    s = solutions[id].build(s);
    assert.match(hint(s), /Press Run/);
    assert.notEqual(hint(s), previous);
    s = end(s);
    previous = hint(s);
    assert.ok(previous.length > 10);
    const snapshot = JSON.stringify(s);
    hint(s);
    assert.equal(JSON.stringify(s), snapshot);
  });

  test(`${id}: every building can be cleared and the level still solved`, () => {
    let s = toIncident(id);
    for (const p of visiblePads(s)) s = place(s, p.id, EC2_OR(id));
    s = end(s);
    assert.equal(s.phase, 'incident');
    for (const p of visiblePads(s)) s = remove(s, p.id);
    assert.deepEqual(s.links, []);
    assert.deepEqual(s.placed, {});
    s = solutions[id].fix(solutions[id].build(s));
    // build() then fix() on an empty island gives the full incident design.
    s = end(s);
    assert.equal(s.phase, 'won', s.jam?.reason);
  });
}

function EC2_OR(id) {
  return LEVELS.find((l) => l.id === id).palette.includes(EC2) ? EC2 : WATCH;
}

test('empty design jams at the visitors and never gets stuck', () => {
  for (const { id } of LEVELS) {
    const s = end(createGame(id));
    assert.equal(s.phase, 'build');
    assert.equal(s.jam.at, 'users');
    assert.equal(s.failedRuns, 1);
    assert.ok(s.requests.length && s.requests.every((r) => r.status === 'jammed'));
  }
});

test('each missing road jams at the upstream building with a teaching reason', () => {
  for (const { id } of LEVELS) {
    const solved = solutions[id].build(createGame(id));
    const reasons = new Set();
    for (const [from, to] of solved.links) {
      const s = end(toggleLink(solved, from, to));
      assert.equal(s.phase, 'build');
      assert.equal(s.jam.at, from, `${id} ${from}>${to}`);
      reasons.add(s.jam.reason);
    }
    assert.equal(reasons.size, solved.links.length);
  }
});

test('each missing building is explained', () => {
  for (const { id } of LEVELS) {
    const solved = solutions[id].build(createGame(id));
    for (const padId of Object.keys(solved.placed)) {
      const s = end(remove(solved, padId));
      assert.equal(s.phase, 'build');
      const level = LEVELS.find((l) => l.id === id);
      assert.ok(Object.values(level.stages.build.missing).includes(s.jam.reason));
    }
  }
});

test('decoys fail with their own explanation', () => {
  for (const level of LEVELS) {
    for (const [serviceId, reason] of Object.entries(level.decoys)) {
      const first = level.pads[0].id;
      const s = end(place(solutions[level.id].build(createGame(level.id)), first, serviceId));
      // CloudFront and Lambda are legitimate alternative parts in some levels.
      if (Object.values(level.stages.build.extras).includes(serviceId)) continue;
      assert.equal(s.phase, 'build');
      assert.equal(s.jam.at, first);
      assert.equal(s.jam.reason, reason);
    }
  }
});

test('wrong and backwards roads are explained', () => {
  let s = solutions.photo.build(createGame('photo'));
  assert.match(end(toggleLink(s, 'photo-3', 'photo-4')).jam.reason, /does not write to DynamoDB/);
  assert.match(end(link(s, ['photo-2', 'photo-4'], ['photo-4', 'photo-2'])).jam.reason, /wrong way/);
  assert.match(end(toggleLink(s, 'users', 'photo-2')).jam.reason, /request size limits/);
  s = solutions.tickets.build(createGame('tickets'));
  assert.match(end(toggleLink(s, 'tickets-1', 'tickets-3')).jam.reason, /integrate with DynamoDB directly/);
});

test('incident: half-done fixes explain what is still wrong', () => {
  let s = toIncident('photo');
  const both = link(place(s, 'photo-5', SQS), ['photo-1', 'photo-5'], ['photo-5', 'photo-2']);
  assert.match(end(both).jam.reason, /direct road/);
  assert.match(end(place(s, 'photo-5', WATCH)).jam.reason, /waiting line/);

  s = toIncident('tickets');
  const bypass = link(place(s, 'tickets-4', CDN), ['users', 'tickets-4'], ['tickets-4', 'tickets-1']);
  assert.match(end(bypass).jam.reason, /miss the cache/);

  s = toIncident('crowd');
  const stale = link(solutions.crowd.fix(s), ['crowd-1', 'crowd-2']);
  assert.match(end(stale).jam.reason, /still describes the raw pile/);
  assert.match(end(link(solutions.crowd.fix(s), ['crowd-1', 'crowd-3'])).jam.reason, /raw pile/);
});

test('accepted alternative designs win', () => {
  // Photo: optional read arrows, CloudFront in front of the upload, CloudWatch watching.
  let s = toIncident('photo');
  s = solutions.photo.fix(s);
  const reads = link(s, ['photo-2', 'photo-1'], ['photo-3', 'photo-1']);
  assert.equal(end(reads).phase, 'won');
  const viaCdn = link(place(s, 'photo-6', CDN), ['users', 'photo-1'], ['users', 'photo-6'], ['photo-6', 'photo-1']);
  assert.equal(end(viaCdn).phase, 'won');
  assert.equal(end(link(place(s, 'photo-6', WATCH), ['photo-2', 'photo-6'])).phase, 'won');

  // Crowd: arrows drawn as requests (crawler reads S3, Athena asks the catalog and reads S3).
  const asRequests = link(
    putAll(createGame('crowd'), { 'crowd-1': S3, 'crowd-2': GLUE, 'crowd-3': ATHENA }),
    ['users', 'crowd-1'], ['crowd-2', 'crowd-1'], ['crowd-3', 'crowd-2'], ['crowd-3', 'crowd-1'],
  );
  assert.equal(end(asRequests).phase, 'incident');

  const base = toIncident('crowd');
  // One Glue building doing both the job and the catalog.
  const oneGlue = link(
    place(base, 'crowd-5', S3),
    ['crowd-2', 'crowd-5'], ['crowd-5', 'crowd-2'],
  );
  assert.equal(end(oneGlue).phase, 'won');
  // The job updates the Data Catalog itself.
  const jobCatalogs = link(
    putAll(base, { 'crowd-4': GLUE, 'crowd-5': S3 }),
    ['crowd-1', 'crowd-2'], ['crowd-1', 'crowd-4'], ['crowd-4', 'crowd-5'], ['crowd-4', 'crowd-2'], ['crowd-5', 'crowd-3'],
  );
  const won = end(jobCatalogs);
  assert.equal(won.phase, 'won', won.jam?.reason);
});

test('stars drop with failed runs and hints but a win always earns one', () => {
  let s = createGame('tickets');
  s = takeHint(s);
  assert.equal(s.hintsUsed, 1);
  assert.equal(s.message.tone, 'info');
  for (let i = 0; i < 4; i += 1) s = end(s);
  assert.equal(s.failedRuns, 4);
  s = end(solutions.tickets.build(s));
  s = end(solutions.tickets.fix(s));
  assert.equal(s.phase, 'won');
  assert.equal(s.stars, 1);
  const hinted = end(solutions.tickets.fix(end(solutions.tickets.build(takeHint(createGame('tickets'))))));
  assert.equal(hinted.stars, 2);
  // A second attempt starts clean.
  assert.equal(createGame('tickets').failedRuns, 0);
});

test('invalid actions return the same state and valid ones do not mutate', () => {
  const s = createGame('photo');
  assert.throws(() => createGame('nope'), /Unknown level/);
  assert.equal(place(s, 'photo-5', S3), s, 'incident pad hidden');
  assert.equal(place(s, 'photo-1', API), s, 'not in palette');
  assert.equal(place(s, 'nowhere', S3), s);
  assert.equal(remove(s, 'photo-1'), s);
  assert.equal(toggleLink(s, 'users', 'photo-1'), s, 'empty pad');
  assert.equal(tick(s, 1), s);
  const placed = place(s, 'photo-1', S3);
  assert.deepEqual(s.placed, {});
  assert.equal(place(placed, 'photo-1', S3), placed);
  assert.equal(toggleLink(placed, 'photo-1', 'photo-1'), placed);
  assert.equal(toggleLink(placed, 'photo-1', 'users'), placed);
  const running = run(placed);
  assert.equal(run(running), running);
  assert.equal(place(running, 'photo-2', FN), running);
  assert.equal(takeHint(running), running);
  assert.equal(tick(running, 0), running);
  assert.equal(tick(running, -1), running);
  assert.equal(tick(running, Number.NaN), running);
});

test('replacing a building keeps roads; removing drops them; edits clear the jam', () => {
  let s = solutions.photo.build(createGame('photo'));
  assert.equal(place(s, 'photo-1', DDB).links.length, 4);
  assert.equal(remove(s, 'photo-2').links.length, 1);
  s = end(toggleLink(s, 'users', 'photo-1'));
  assert.ok(s.jam);
  s = toggleLink(s, 'users', 'photo-1');
  assert.equal(s.jam, null);
  assert.deepEqual(s.requests, []);
  assert.equal(s.health, 100);
});

test('requests follow real roads with valid progress', () => {
  for (const { id } of LEVELS) {
    const built = solutions[id].build(createGame(id));
    const { seen } = finish(built);
    let moving = 0;
    for (const s of seen.filter((x) => x.phase === 'running')) {
      assert.equal(new Set(s.requests.map((r) => r.key)).size, s.requests.length);
      for (const r of s.requests) {
        assert.ok(r.t >= 0 && r.t <= 1 && r.status === 'moving');
        assert.ok(s.links.some(([a, b]) => a === r.from && b === r.to));
        moving += 1;
      }
    }
    assert.ok(moving > 0);
  }
});

test('one huge tick gives the same outcome as many small ones', () => {
  const s = solutions.tickets.build(createGame('tickets'));
  assert.equal(tick(run(s), 1000).phase, 'incident');
  assert.equal(tick(run(createGame('tickets')), 1000).phase, 'build');
});

test('progress tolerates corrupt data', () => {
  const zero = { stars: { photo: 0, tickets: 0, crowd: 0 } };
  for (const raw of [null, undefined, '', 'not json', '{', 'null', '5', '"x"', '[]', '{}', '{"stars":null}', '{"stars":[3]}', 42]) {
    assert.deepEqual(readProgress(raw), zero, String(raw));
  }
  assert.deepEqual(
    readProgress('{"stars":{"photo":99,"tickets":-4,"crowd":"3","extra":2}}'),
    { stars: { photo: 3, tickets: 0, crowd: 0 } },
  );
  assert.equal(readProgress('{"stars":{"photo":2.9}}').stars.photo, 2);
});

test('wins are kept at their best and unlock the next district', () => {
  let p = readProgress(null);
  assert.deepEqual([isUnlocked(p, 'photo'), isUnlocked(p, 'tickets'), isUnlocked(p, 'crowd')], [true, false, false]);
  const before = JSON.stringify(p);
  const next = recordWin(p, 'photo', 2);
  assert.equal(JSON.stringify(p), before);
  p = recordWin(next, 'photo', 1);
  assert.equal(p.stars.photo, 2);
  assert.equal(isUnlocked(p, 'tickets'), true);
  assert.equal(isUnlocked(p, 'crowd'), false);
  p = recordWin(p, 'tickets', 3);
  assert.equal(isUnlocked(readProgress(JSON.stringify(p)), 'crowd'), true);
  assert.deepEqual(recordWin(p, 'nope', 3), p);
  assert.equal(isUnlocked(p, 'nope'), false);
  assert.deepEqual(recordWin(null, 'photo', 3).stars.photo, 3);
});

test('crowd: new but unconnected buildings ask for a tidy copy', () => {
  const s = end(putAll(toIncident('crowd'), { 'crowd-4': GLUE, 'crowd-5': S3 }));
  assert.equal(s.phase, 'incident');
  assert.match(s.jam.reason, /Draw a road from the job to a second S3 store/);
});

test('random play never throws and can always be recovered to a win', () => {
  let seed = 7;
  const random = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (const level of LEVELS) {
    for (let game = 0; game < 40; game += 1) {
      let s = game % 2 ? toIncident(level.id) : createGame(level.id);
      for (let step = 0; step < 60; step += 1) {
        const pads = visiblePads(s).map((p) => p.id);
        const nodes = ['users', ...pads];
        const action = random(6);
        if (action < 2) s = place(s, pads[random(pads.length)], level.palette[random(level.palette.length)]);
        else if (action === 2) s = remove(s, pads[random(pads.length)]);
        else if (action === 3) s = toggleLink(s, nodes[random(nodes.length)], nodes[random(nodes.length)]);
        else if (action === 4) s = run(s);
        else s = tick(s, 2);
        assert.ok(s.health >= 0 && s.health <= 100 && typeof hint(s) === 'string');
        if (s.phase === 'won') break;
      }
      if (s.phase === 'won') continue;
      s = tick(s, 1000);
      if (s.phase === 'won') continue;
      for (const p of visiblePads(s)) s = remove(s, p.id);
      if (s.phase === 'build') s = end(solutions[level.id].build(s));
      else s = solutions[level.id].build(s);
      s = end(solutions[level.id].fix(s));
      assert.equal(s.phase, 'won', `${level.id} ${game}: ${s.jam?.reason}`);
    }
  }
});
test('roads through CloudWatch do not pass as a winning design', () => {
  const build = (state, placed, roads) => {
    for (const [pad, service] of placed) state = place(state, pad, service);
    for (const [from, to] of roads) state = toggleLink(state, from, to);
    state = run(state);
    while (state.phase === 'running') state = tick(state, 0.1);
    return state;
  };
  let state = build(createGame('tickets'),
    [['tickets-1', 'amazon-api-gateway'], ['tickets-2', 'aws-lambda'], ['tickets-3', 'amazon-dynamodb']],
    [['users', 'tickets-1'], ['tickets-1', 'tickets-2'], ['tickets-2', 'tickets-3']]);
  assert.equal(state.phase, 'incident');
  state = build(state,
    [['tickets-4', 'amazon-cloudfront'], ['tickets-5', 'amazon-cloudwatch']],
    [['users', 'tickets-1'], ['users', 'tickets-4'], ['tickets-4', 'tickets-1'], ['tickets-5', 'tickets-3']]);
  assert.notEqual(state.phase, 'won');
  assert.match(state.jam.reason, /CloudWatch/);
});
