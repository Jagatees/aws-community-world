import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadDirectoryMapData } from '../src/utils/directoryMapData.js';

test('healthy summary never requests the full dataset', async () => {
  const summary = [{ id: 'sbg-1', name: 'Campus' }];
  const result = await loadDirectoryMapData(async () => ({ default: summary }), () => assert.fail('unnecessary full data download'));
  assert.equal(result, summary);
});

test('missing or invalid summary falls back to intact full profiles', async () => {
  const full = [{ id: 'sbg-1', name: 'Campus', ledBy: [{ name: 'Leader', socialLinks: { linkedin: 'https://example.com/leader' } }] }];
  for (const loadSummary of [async () => { throw new TypeError('Failed to fetch dynamically imported module'); }, async () => ({ default: {} }), async () => ({ default: [] })]) {
    let calls = 0;
    const result = await loadDirectoryMapData(loadSummary, async () => { calls++; return { default: full }; });
    assert.equal(result, full);
    assert.equal(calls, 1);
    assert.equal(result[0].ledBy[0].name, 'Leader');
  }
});

test('when both sources fail, surface the error rather than a successful zero count', async () => {
  const fail = async () => { throw new Error('Network offline'); };
  await assert.rejects(loadDirectoryMapData(fail, fail), /Network offline/);
  await assert.rejects(loadDirectoryMapData(fail, async () => ({ default: null })), /Invalid directory data/);
});

test('a later retry can recover after a transient failure', async () => {
  let offline = true;
  const load = async () => {
    if (offline) throw new Error('Network offline');
    return { default: [{ id: 'restored' }] };
  };
  await assert.rejects(loadDirectoryMapData(load, load));
  offline = false;
  assert.equal((await loadDirectoryMapData(load, load))[0].id, 'restored');
});
