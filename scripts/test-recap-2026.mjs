import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInsights, directories, regions } from '../src/utils/recap2026.js';
import archive from '../src/data/recap-2026.json' with { type: 'json' };

const { countries, world, catalog } = archive;
const sum = values => values.reduce((a, b) => a + b, 0);

test('the four archive snapshots reconcile with the global story', () => {
  assert.deepEqual(world.counts.map(sum), [3987, 5040, 4909, 5551]);
  assert.deepEqual(directories.map(([, start]) => start), world.counts[0]);
  assert.deepEqual(directories.map(([, , end]) => end), world.counts.at(-1));
  const missing = buildInsights().find(chapter => chapter.title === 'Missing locations');
  assert.deepEqual(missing.rows.map(([, n]) => n), [0, 164, 192, 24]);
  assert.equal(sum(world.topics.map(([, n]) => n)), 3042);
  assert.equal(sum(world.heroes.map(([, n]) => n)), 259);
  assert.equal(world.events.length, 52);
  assert.equal(sum(catalog.levels.map(([, n]) => n)), 207);
  assert.equal(catalog.hours, 751);
});

test('all country stories have chapter navigation, valid numbers and matching totals', () => {
  assert.equal(regions.length, 141);
  assert.equal(new Set(regions.map(([, name]) => name)).size, regions.length);
  for (const [code, name] of regions) {
    const story = buildInsights(code);
    assert.equal(story[0].title, name);
    const { counts, topics } = countries[code];
    assert.deepEqual(story[0].rows.map(row => row.slice(1)),
      counts.map(([h, b, u, s]) => [h + b, u + s, h + b + u + s]));
    const delta = sum(counts.at(-1)) - sum(counts[0]);
    assert.equal(story[1].headline, delta === 0 ? 'Same total' : Math.abs(delta) + (delta > 0 ? ' more' : ' fewer'));
    story[1].rows.forEach(([, start, end], i) => {
      assert.deepEqual([start, end], [counts[0][i], counts.at(-1)[i]]);
    });
    const specialties = story.filter(c => c.columns?.[0] === 'Topic').flatMap(c => c.rows);
    assert.deepEqual(specialties.map(row => row[1]), topics.map(row => row[1]));
    assert.equal(sum(specialties.map(row => row[1])), counts.at(-1)[1]);
    assert.equal(story.at(-1).headline, sum(countries[code].counts.at(-1)).toLocaleString('en-US'));
    assert.equal(new Set(story.map(c => c.title)).size, story.length);
    assert.doesNotMatch(JSON.stringify(story), /NaN|undefined|Infinity/);
    for (const chapter of story) {
      assert.ok(chapter.rows.length > 0 && chapter.rows.length <= 8);
      assert.ok(chapter.rows.every(([key, value]) => key && value != null));
    }
  }
});

test('historical country aliases merge, sparse stories retain coverage, local specialties show denominators', () => {
  assert.equal(countries.UK, undefined);
  assert.equal(countries.GB.counts[0][3], 13);
  assert.equal(buildInsights('QA').find(c => c.title === 'Earlier coverage').headline, '4');
  const [, change, topic] = buildInsights('SG');
  assert.equal(change.headline + ' ' + change.title, '1 fewer AWS Hero profile');
  assert.deepEqual(change.rows[0], ['AWS Heroes', 4, 3]);
  assert.equal(topic.headline + ' ' + topic.title, '8 of 33 Builders focus on AI Engineering');
  assert.match(topic.copy, /main topic on each AWS Community Builder profile/);
  assert.deepEqual(topic.rows[0], ['AI Engineering', 8]);
});
