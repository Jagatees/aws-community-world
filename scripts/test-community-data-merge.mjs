import assert from 'node:assert/strict';
import { mergeHeroDirectoryFields, mergeStudentLeaders } from './community-data-merge.mjs';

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

console.log('Hero and student leader directory merge checks passed');
