import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeDirectory } from './directory-refresh.mjs';

const retained = {
  id: 'stable', name: 'Renée Chan', location: 'Berlin, Germany', country: 'Germany',
  lat: 52.52, lng: 13.4, coordinatePrecision: 'city', avatarUrl: '/portrait.webp',
  profileUrl: 'https://www.linkedin.com/in/renee/', socialLinks: { github: 'https://github.com/renee' },
  isNew: true,
};
const newcomer = { id: 'arrival', name: 'Test Person', location: '', lat: 0, lng: 0 };

test('changing the primary evidence keeps the original reference', () => {
  const old = { ...retained, sourceUrl: 'https://example.org/article' };
  const latest = { ...retained, sourceUrl: 'https://example.org/profile' };
  const [updated] = mergeDirectory('kiro-ambassadors', [latest], [old]);
  assert.deepEqual(updated.previousSourceUrls, [old.sourceUrl]);
  assert.equal(updated.sourceUrl, latest.sourceUrl);
  assert.equal(updated.isNew, false);
});

for (const directory of ['golden-jackets', 'aws-ambassadors', 'kiro-ambassadors']) {
  test(directory + ' compares stable identities and clears old flags on retries', () => {
    const changed = {
      id: 'changed-slug', name: 'Renee Chan', profileUrl: 'https://linkedin.com/in/renee',
      avatarUrl: '', location: 'Germany', country: 'Germany', coordinatePrecision: 'country',
      lat: 51.17, lng: 10.45, socialLinks: { linkedin: retained.profileUrl },
    };
    const absent = { ...newcomer, id: 'old', name: 'Absent Listing', isNew: true };
    const result = mergeDirectory(directory, [newcomer, changed], [retained, absent]);
    const preserved = result.find(entry => entry.id === 'stable');
    assert.equal(preserved.location, retained.location);
    assert.equal(preserved.lat, retained.lat);
    assert.equal(preserved.avatarUrl, retained.avatarUrl);
    assert.equal(preserved.socialLinks.github, retained.socialLinks.github);
    assert.deepEqual(result.filter(entry => entry.isNew).map(entry => entry.id), ['arrival']);
    assert.equal(result.find(entry => entry.id === 'old').isNew, false);
    assert.deepEqual(mergeDirectory(directory, [newcomer, changed], [retained, absent]), result);
  });
}

test('shared partner links are not people and duplicate imports fail', () => {
  const unrelated = { ...newcomer, profileUrl: 'https://partner.example/' };
  const old = { ...retained, profileUrl: unrelated.profileUrl };
  assert.equal(mergeDirectory('aws-ambassadors', [unrelated], [old]).length, 2);
  assert.throws(() => mergeDirectory('aws-ambassadors', [old, old], [old]), /duplicate/);
  assert.throws(() => mergeDirectory('aws-ambassadors', [], [old]), /empty/);
});
