import test from 'node:test';
import assert from 'node:assert/strict';
import { PalmFlow } from '../src/AuraVR.Server/wwwroot/hand-palm-flow.mjs';

const width = 240;
const height = 180;
const landmarks = Array.from({length: 21}, () => ({x: 0.5, y: 0.5}));
for (const [index, x, y] of [[0, 119, 103], [5, 103, 87], [9, 115, 83], [13, 127, 86], [17, 138, 91]]) {
  landmarks[index] = { x: x / width, y: y / height };
}

function texture(x, y) {
  const seed = Math.imul(x + 721, 22777) ^ Math.imul(y + 307, 258329);
  return 65 + ((Math.imul(seed ^ seed >>> 13, 1597334677) >>> 23) % 110);
}

function frame(sample) {
  return Uint8Array.from({length: width * height}, (_, i) => sample(i % width, Math.floor(i / width)));
}

test('recovers coherent palm translation with changed lighting and an approximate motion prediction', () => {
  const flow = new PalmFlow();
  flow.observeLuma(width, height, frame(texture));
  flow.remember(5, landmarks, 30);
  flow.observeLuma(width, height, frame((x, y) => Math.round(texture(x - 9, y + 7) * 1.15 + 18)));
  const shift = flow.estimate(5, 100, {x: 5 / width, y: -3 / height});
  assert.ok(shift);
  assert.ok(Math.abs(shift.x * width - 9) < 1);
  assert.ok(Math.abs(shift.y * height + 7) < 1);
  assert.ok(shift.confidence > 0.95);
});

test('keeps a coherent palm match when one finger patch is occluded', () => {
  const flow = new PalmFlow();
  flow.observeLuma(width, height, frame(texture));
  flow.remember(3, landmarks, 30);
  flow.observeLuma(width, height, frame((x, y) =>
    x >= 136 && x < 153 && y >= 84 && y < 104 ? 100 : texture(x - 6, y)));
  const shift = flow.estimate(3, 95);
  assert.ok(shift);
  assert.ok(Math.abs(shift.x * width - 6) < 1);
  assert.ok(Math.abs(shift.y * height) < 1);
});

test('discards ambiguous repeating patterns, flat patches and a lost palm', () => {
  const flow = new PalmFlow();
  const stripes = x => x % 8 > 4 ? 100 : 180;
  flow.observeLuma(width, height, frame(stripes));
  flow.remember(2, landmarks, 0);
  flow.observeLuma(width, height, frame(x => stripes(x + 2)));
  assert.equal(flow.estimate(2, 65), null);

  flow.observeLuma(width, height, frame(() => 180));
  flow.remember(2, landmarks, 70);
  assert.equal(flow.estimate(2, 120), null);

  flow.observeLuma(width, height, frame(texture));
  flow.remember(2, landmarks, 130);
  flow.observeLuma(width, height, frame((x, y) => texture(x + 881, y - 606)));
  assert.equal(flow.estimate(2, 180), null);
});

test('does not predict stale or reset references and bounds memory to two palms', () => {
  const flow = new PalmFlow();
  flow.observeLuma(width, height, frame(texture));
  flow.remember(1, landmarks, 0);
  flow.remember(2, landmarks, 1);
  flow.remember(3, landmarks, 2);
  assert.equal(flow.estimate(1, 3), null);
  assert.ok(flow.estimate(2, 3));
  assert.equal(flow.estimate(3, 223), null);
  flow.reset();
  assert.equal(flow.estimate(2, 10), null);
});
