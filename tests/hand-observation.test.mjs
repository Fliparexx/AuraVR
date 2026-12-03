import assert from 'node:assert/strict';
import test from 'node:test';
import { discardInvalidObservations, isHandObservation } from '../src/AuraVR.Server/wwwroot/hand-observation.mjs';

function hand() {
  return [
    [0, 0.08], [-0.04, 0.06], [-0.055, 0.03], [-0.06, 0.01], [-0.075, -0.01],
    [-0.04, 0], [-0.045, -0.03], [-0.05, -0.06], [-0.052, -0.09],
    [-0.012, -0.01], [-0.012, -0.045], [-0.008, -0.075], [-0.006, -0.11],
    [0.016, -0.008], [0.017, -0.04], [0.019, -0.065], [0.021, -0.1],
    [0.037, 0.005], [0.04, -0.024], [0.045, -0.048], [0.049, -0.071]
  ].map(([x, y]) => ({ x, y, z: 0 }));
}

test('a tiny partly clipped palm stays eligible when its points are distinct', () => {
  const world = hand();
  const image = world.map(point => ({ x: 0.998 + point.x * 0.06, y: 0.5 + point.y * 0.06, z: 0 }));
  assert.ok(image.some(point => point.x > 1));
  assert.ok(isHandObservation(image, world, 4 / 3));
});

test('a foreshortened palm can use the wrist-to-knuckle measurement', () => {
  const world = hand().map(point => ({ x: 0, y: point.y, z: 0 }));
  const image = world.map(point => ({ x: 0.5, y: 0.5 + point.y, z: 0 }));
  assert.ok(isHandObservation(image, world, 1));
});

test('missing, degenerate, and non-finite points cannot occupy a hand slot', () => {
  const points = hand();
  assert.equal(isHandObservation(points.slice(1), points, 1), false);
  assert.equal(isHandObservation(points, points.map(() => ({ x: 0, y: 0, z: 0 })), 1), false);
  assert.equal(isHandObservation(points.map(() => ({ x: 0.5, y: 0.5, z: 0 })), points, 1), false);
  const corrupted = points.slice();
  corrupted[12] = { ...corrupted[12], z: NaN };
  assert.equal(isHandObservation(points, corrupted, 1), false);
  delete corrupted[12];
  assert.equal(isHandObservation(points, corrupted, 1), false);
});

test('compaction keeps remaining MediaPipe arrays associated with the same hand', () => {
  const first = hand();
  const second = hand().map(point => ({ x: -point.x, y: point.y, z: 0 }));
  const label = [{ categoryName: 'Right', score: .98 }];
  const result = {
    landmarks: [first.slice(1), second],
    worldLandmarks: [first, second],
    handedness: [[{ categoryName: 'Left' }], label]
  };
  assert.equal(discardInvalidObservations(result, 1), result);
  assert.deepEqual(result, { landmarks: [second], worldLandmarks: [second], handedness: [label] });
  assert.deepEqual(discardInvalidObservations({ landmarks: [first], worldLandmarks: [first] }, 1),
    { landmarks: [first], worldLandmarks: [first], handedness: [[]] });
});
