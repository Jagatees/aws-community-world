import assert from 'node:assert/strict';
import { enrichStudentLeader, mergeHeroDirectoryFields, mergeStudentLeaders } from './community-data-merge.mjs';

const previous = { location: 'VIC, Australia' };

assert.equal(
  mergeHeroDirectoryFields({ name: 'Existing Hero', location: '' }, previous).location,
  'VIC, Australia',
  'missing live locations must not erase stored Hero locations',
);

assert.equal(
  mergeHeroDirectoryFields({ name: 'Existing Hero', location: 'NSW, Australia' }, previous).location,
  'NSW, Australia',
  'non-empty live locations must replace stored Hero locations',
);

assert.equal(
  mergeHeroDirectoryFields({ name: 'New Hero', location: '' }).location,
  '',
  'new Heroes without a source location must remain explicitly unmapped',
);

const formerLeader = {
  name: 'Former Leader',
  profileUrl: 'https://builder.aws.com/community/@former',
  imageUrl: 'https://example.com/former.png',
  socialLinks: { linkedin: 'https://www.linkedin.com/in/former' },
};
const newLeader = {
  name: 'newleader',
  profileUrl: 'https://builder.aws.com/community/@newleader',
  imageUrl: 'https://example.com/newleader.png',
};

assert.deepEqual(mergeStudentLeaders([newLeader], [formerLeader]), [newLeader],
  'a replacement leader must not inherit the old leader’s identity or socials');
assert.deepEqual(mergeStudentLeaders([{
  name: 'former',
  profileUrl: formerLeader.profileUrl,
  imageUrl: '',
}], [newLeader, formerLeader]), [formerLeader],
  'the same profile must retain enriched metadata when the source order changes');
assert.deepEqual(mergeStudentLeaders([], [formerLeader]), [formerLeader],
  'an empty live leader list must not erase stored metadata');

const placeholder = { name: '—', profileUrl: 'https://builder.aws.com/community/@%E2%80%94' };
assert.deepEqual(mergeStudentLeaders([placeholder], [formerLeader]), [formerLeader]);
assert.deepEqual(mergeStudentLeaders([placeholder, newLeader], [formerLeader]), [newLeader]);
assert.deepEqual(mergeStudentLeaders([placeholder]), []);

const [aliasOnly] = mergeStudentLeaders([{ ...newLeader, imageUrl: '/assets/default-avatar-123.svg' }]);
assert.equal(aliasOnly.imageUrl, '');
const basicInfo = {
  alias: 'newleader', name: 'New Leader', avatar: 'https://avatars.builderprofile.aws.dev/leader.webp',
};
assert.deepEqual(enrichStudentLeader(aliasOnly, basicInfo),
  { ...newLeader, name: 'New Leader', imageUrl: basicInfo.avatar });
assert.deepEqual(enrichStudentLeader(formerLeader, basicInfo), formerLeader);
const curated = { ...newLeader, name: 'Curated name' };
assert.deepEqual(enrichStudentLeader(curated, basicInfo), curated);

console.log('Hero and student leader directory merge checks passed');
