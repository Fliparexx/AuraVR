import test from 'node:test';
import assert from 'node:assert/strict';
import {projectTorso, projectArms, stableReference} from '../src/AuraVR.Server/wwwroot/body/torso.mjs';

test('webcam arm rays match the preview even when the model places wrists across the chest', () => {
  const body = Array.from({length:33}, () => ({X:0,Y:0,Z:0,Visible:true}));
  body[23].Y = body[24].Y = .5;
  const points = Array.from({length:33}, () => ({x:.5,y:.5}));
  const frame = {Right:.10, Up:.05, Scale:.25};
  // Shoulder midpoint is at (-.20,-.10) in camera space, two metres away.
  body[15].X = -.3;
  body[15].Z = -.4;
  points[15] = {x:.5+.30/1.6/2, y:.5-.40/1.6};
  points[16] = {x:.5-.70/2/2, y:.5+.20/2};
  projectArms(body, points, 2, frame, 1);
  assert.ok(Math.abs(body[15].X - .5) < 1e-6);
  assert.ok(Math.abs(body[15].Y + .3) < 1e-6);
  assert.equal(body[15].Z, -.4);
  assert.ok(Math.abs(body[16].X + .5) < 1e-6);
  assert.ok(Math.abs(body[16].Y - .3) < 1e-6);
});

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
