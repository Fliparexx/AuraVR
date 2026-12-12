import test from 'node:test';
import assert from 'node:assert/strict';
import {projectTorso, stableReference} from '../src/AuraVR.Server/wwwroot/body/torso.mjs';

test('a projected turn through both profiles and the back preserves torso scale', () => {
  for (let yaw = 0; yaw <= 360; yaw += 5) {
    const points = [], world = [];
    for (const i of [11,12,23,24]) {
      const side = i % 2 ? -1 : 1;
      const angle = yaw * Math.PI / 180;
      const x = side * .18 * Math.cos(angle);
      const z = side * .18 * Math.sin(angle);
      const y = i < 20 ? -.25 : .25;
      world[i] = {x, y, z};
      points[i] = {x:.5 + x/2, y:.5 + y/2, visibility:z > .15 ? .25 : .95};
    }
    const frame = projectTorso(points, world, 1);
    assert.ok(Math.abs(frame.Right) < 1e-6);
    assert.equal(frame.Scale, .25);
  }
});

test('missing torso and unstable centering do not supply a reference', () => {
  assert.equal(projectTorso(undefined,undefined,1), null);
  const frame = {Right:0, Up:.2, Scale:.3};
  assert.equal(stableReference([frame]),null);
  const samples = Array(12).fill(frame);
  assert.deepEqual(stableReference(samples),frame);
  assert.equal(stableReference(samples.map((f,i) => ({...f, Right:.03*i}))),null);
});
