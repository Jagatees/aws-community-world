import assert from 'node:assert/strict';
import { mergeHeroDirectoryFields } from './community-data-merge.mjs';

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

console.log('Hero directory merge checks passed');
