import assert from 'node:assert/strict';
import test from 'node:test';
import { createMinimalEffects } from '../src/utils/minimalEffects.js';

const orange = [1, 0.6, 0];
const blue = [0, 0.6, 1];
const green = [0, 1, 0];

test('the entrance runs once and an interaction finishes it immediately', () => {
  const sample = createMinimalEffects();
  assert.equal(sample(0, orange).wave, 0);
  assert.equal(sample(925, orange).wave, 0.5);
  assert.equal(sample(950, orange, false, true).wave, 1);
  assert.equal(sample(1000, orange).animating, false);
});

test('rapid colour changes start from the visible colour without restarting the wave', () => {
  const sample = createMinimalEffects();
  sample(0, orange);
  sample(2000, blue);
  const halfway = sample(2390, blue);
  assert.deepEqual(halfway.rgb, [0.5, 0.6, 0.5]);
  assert.deepEqual(sample(2390, green), halfway);
  assert.deepEqual(sample(3170, green), { wave: 1, rgb: green, animating: false });
});

test('reduced motion completes the wave and colour transition without replay', () => {
  const sample = createMinimalEffects();
  sample(0, orange);
  sample(100, blue);
  assert.deepEqual(sample(200, blue, true), { wave: 1, rgb: blue, animating: false });
  assert.equal(sample(250, blue).animating, false);
});
