import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  CHALLENGES, challengeWorkshops, inLearningOrder, nearbyOpenShops, practiceRun,
  readPassport, updatePassport, workshopBrief, workshopTime,
} from '../src/utils/workshopPlay.js';
import { buildShopLayout } from '../src/utils/workshopWorldLayout.js';
import { countServiceWorkshops, DEFAULT_WORKSHOP_FILTERS, readWorkshopFilters, writeWorkshopParams } from '../src/utils/workshops.js';

const catalog = JSON.parse(await readFile('src/data/workshops.json', 'utf8'));
const icons = JSON.parse(await readFile('src/data/aws-service-icons.json', 'utf8'));
const serviceIds = new Set(catalog.services.map(service => service.id));

test('each quest has three distinct decisions, specific retry feedback and real services', () => {
  assert.deepEqual(CHALLENGES.map(entry => entry.id), ['camera', 'tickets', 'stats']);
  for (const quest of CHALLENGES) {
    assert.equal(new URL(quest.source).origin, 'https://docs.aws.amazon.com');
    assert.equal(quest.steps.length, 3);
    assert.equal(new Set(quest.steps.map(step => step.answer)).size, 3);
    for (const step of quest.steps) {
      assert.ok(step.prompt && step.why);
      assert.equal(step.choices.length, 3);
      assert.equal(new Set(step.choices).size, 3);
      assert.ok(step.choices.includes(step.answer));
      step.choices.forEach((id, index) => {
        assert.ok(serviceIds.has(id) && icons[id]?.src, id);
        assert.equal(Boolean(step.hints[index]), id !== step.answer);
      });
    }
  }
});

test('practice samples change outputs, reject duplicate admission and report the actual maximum', () => {
  const run = (id, n) => Array.from({ length: n }, (_, i) => practiceRun(id, i));
  assert.deepEqual(run('camera', 4).map(item => item.label), ['Balloon', 'Cloud', 'Star', 'Balloon']);
  const tickets = run('tickets', 4);
  assert.deepEqual(tickets.map(item => item.ticket), ['#001', '#001', '#001', '#002']);
  assert.match(tickets[1].title, /Admit one/);
  assert.match(tickets[2].title, /Already used/);
  const rides = ['Ferris wheel', 'Carousel', 'Bumper cars', 'Coaster'];
  const results = run('stats', 3);
  for (const { title, counts, detail } of results) {
    assert.ok(title.includes(rides[counts.indexOf(Math.max(...counts))]));
    counts.forEach((count, i) => assert.ok(detail.includes(rides[i] + ' ' + count)));
  }
  assert.equal(new Set(results.map(result => result.counts.indexOf(Math.max(...result.counts)))).size, 3);
});

test('recommendations share a service, favor the scenario and survive catalog rotation', () => {
  for (const quest of CHALLENGES) {
    const matches = challengeWorkshops(quest, catalog.workshops);
    assert.ok(matches.length && matches.length <= 3);
    for (const item of matches) {
      assert.ok(catalog.workshops.includes(item), 'use the real workshop with its original URL');
      assert.ok(quest.steps.some(step => item.serviceIds.includes(step.answer)));
    }
    const generic = { title: 'Unrelated subject', serviceIds: quest.steps.map(step => step.answer), level: '100' };
    assert.deepEqual(challengeWorkshops(quest, [generic]), [generic]);
    assert.deepEqual(challengeWorkshops(quest, [{ ...generic, serviceIds: [] }]), []);
    const relevant = catalog.workshops.find(item => quest.topics.test(item.title) && quest.steps.some(step => item.serviceIds.includes(step.answer)));
    if (relevant) assert.equal(challengeWorkshops(quest, [generic, relevant])[0], relevant);
  }
});

test('all closed shops route to open alternatives, preferring their own street', () => {
  const shops = buildShopLayout(catalog.services, countServiceWorkshops(catalog.workshops));
  for (const shop of shops.filter(item => !item.count)) {
    const choices = nearbyOpenShops(shop.id, shops);
    assert.equal(new Set(choices.map(choice => choice.id)).size, 3);
    assert.ok(choices.every(choice => choice.count > 0));
    if (shops.some(item => item.count && item.streetId === shop.streetId)) assert.equal(choices[0].streetId, shop.streetId);
  }
  assert.deepEqual(nearbyOpenShops('missing', shops), []);
});

test('the same beginner-friendly ordering and duration labels work with incomplete metadata', () => {
  const items = [
    { title: 'Unknown level', durationHours: 1 },
    { title: 'Advanced', level: '300', durationHours: 1 },
    { title: 'Missing time', level: '100' },
    { title: 'Short', level: '100', durationHours: 1, sandboxAvailable: false },
    { title: 'With sandbox', level: '100', durationHours: 1, sandboxAvailable: true },
  ];
  assert.deepEqual(items.slice().sort(inLearningOrder).map(item => item.title), ['With sandbox', 'Short', 'Missing time', 'Advanced', 'Unknown level']);
  assert.equal(workshopTime(items[2]), 'Time not listed');
  assert.equal(workshopBrief(items[4]), 'Level 100 · 1 hour · Sandbox available');
});

test('progress ignores corrupt and expired IDs, keeps 12 recent opens and stores stamps once', () => {
  const empty = readPassport(null, catalog);
  assert.deepEqual(empty, { saved: [], completed: [], cleanup: [], recent: [], stamps: [] });
  for (const value of ['{', 'null', '42', '{"saved":"invalid","recent":[null],"stamps":["unknown"]}']) {
    assert.deepEqual(readPassport(value, catalog), empty);
  }
  const ids = catalog.workshops.slice(0, 18).map(item => item.id);
  const data = readPassport(JSON.stringify({ saved: ['gone', ids[1], ids[1]], recent: ids, stamps: ['camera', 'camera', 'stale'] }), catalog);
  assert.deepEqual(data.saved, [ids[1]]);
  assert.deepEqual(data.recent, ids.slice(0, 12));
  assert.deepEqual(data.stamps, ['camera']);
  assert.equal(updatePassport(data, 'stamps', 'camera'), data);
  assert.deepEqual(updatePassport(data, 'recent', ids[11]).recent, [ids[11], ...ids.slice(0, 11)]);
  assert.deepEqual(updatePassport(data, 'recent', ids[15]).recent, [ids[15], ...ids.slice(0, 11)]);
  const pending = updatePassport(data, 'cleanup', ids[1]);
  const done = updatePassport(pending, 'completed', ids[1]);
  assert.deepEqual(done.cleanup, [ids[1]], 'completing a workshop must never clear cleanup reminders');
  assert.deepEqual(updatePassport(done, 'cleanup', ids[1]).cleanup, []);
  assert.deepEqual(updatePassport(data, 'saved', ids[1]).saved, []);
  assert.deepEqual(readPassport(JSON.stringify(done), catalog), done);
});

test('library and world round trip while private history stays out of shared links', () => {
  const params = new URLSearchParams('view=workshops');
  const filters = { ...DEFAULT_WORKSHOP_FILTERS, browse: 'library', mode: 'world' };
  writeWorkshopParams(params, filters);
  assert.deepEqual(readWorkshopFilters(params), filters);
  assert.deepEqual([...params.keys()].sort(), ['browse', 'mode', 'view']);
  writeWorkshopParams(params, DEFAULT_WORKSHOP_FILTERS);
  assert.equal(params.toString(), 'view=workshops');
});
