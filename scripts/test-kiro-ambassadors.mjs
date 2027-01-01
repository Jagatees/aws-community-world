import assert from 'node:assert/strict';
import test from 'node:test';
import { declaresKiroRole, discoverAliases, fetchKiroAmbassadors, mergeKiroAmbassadors } from './update-kiro-ambassadors.mjs';

function results(feedContents, nextToken, maxResults = feedContents.length) {
  return { categories: { USER: { feedContents, resultsSize: feedContents.length, nextToken, maxResults } } };
}

test('only explicit personal Kiro designations qualify', () => {
  assert.ok(declaresKiroRole({ headline: 'AWS Hero | Kiro Ambassador 🟣 | Developer' }));
  assert.ok(declaresKiroRole({ bio: 'I’m a Kiro Ambassador.' }));
  for (const headline of ['Kiro developer', 'Kiro Ambassador program', 'AWS Ambassador',
    'Former Kiro Ambassador', 'Aspiring Kiro Ambassador', 'Hosted a Kiro Ambassador']) {
    assert.equal(declaresKiroRole({ headline }), false, headline);
  }
});

test('search follows continuation tokens and deduplicates aliases', async () => {
  const role = { alias: 'example', headline: 'Kiro Ambassador' };
  const pages = [results([role], '2', 3), results([role, { ...role, alias: 'second' }], undefined, 3)];
  const seen = [];
  const aliases = await discoverAliases((url, query) => {
    seen.push(query.categories[0].nextToken);
    return pages.shift();
  });
  assert.deepEqual(seen, [undefined, '2']);
  assert.deepEqual([...aliases], ['example', 'second']);
});

test('broken pagination stops before writing', async () => {
  await assert.rejects(discoverAliases(() => results([])), /Incomplete/);
  await assert.rejects(discoverAliases(() => results([{}], '2', 3)), /Stalled/);
  await assert.rejects(discoverAliases(() => results([{}], undefined, 3)), /ended early/);
});

test('live evidence protects prior records and leaves unknown locations unmapped', async () => {
  const source = (url, body) => {
    if (url.includes('kiro.dev')) return '— James Gabriele, Kiro Ambassador';
    if (url.includes('/cs/search')) return results([
      { alias: 'old', headline: 'Kiro Ambassador' },
      { alias: 'verified', headline: 'Kiro Ambassador' },
    ]);
    if (url.includes('dev.to')) return { user: { user_id: 1 }, body_markdown: 'A Kiro Ambassador spoke.' };
    const { alias } = body;
    return { profile: { basicInfo: { alias, name: alias, headline: alias === 'old' ? 'Other' : 'Kiro Ambassador' } } };
  };
  const candidates = await fetchKiroAmbassadors(source);
  assert.deepEqual(candidates.map(row => row.name), ['verified', 'James Gabriele Torzar']);
  assert.ok(candidates.every(row => row.lat === 0 && row.lng === 0 && row.sourceUrl && !row.location));
  const old = [
    { id: 'other', name: 'Other', lat: 40, lng: 20, isNew: true },
    { id: 'james', name: 'James Gabriele Torzar', location: 'Philippines', lat: 12, lng: 121, isNew: true, profileUrl: 'https://example.org/james' },
  ];
  const rows = mergeKiroAmbassadors(candidates, old);
  assert.deepEqual(rows.filter(row => row.isNew).map(row => row.name), ['verified']);
  assert.equal(rows.find(row => row.id === 'james').lat, 12);
  assert.equal(rows.find(row => row.id === 'james').profileUrl, old[1].profileUrl);
  assert.equal(rows.find(row => row.id === 'other').isNew, false);
});
