import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import jsQR from '../src/AuraVR.Server/wwwroot/vendor/jsQR.js';
import { calibrateMarkerFocal, SpatialCamera } from '../src/AuraVR.Server/wwwroot/spatial-camera.mjs';
import { estimateMarkerPose } from '../src/AuraVR.Server/wwwroot/spatial-marker.mjs';

const k = { width: 960, height: 720, fx: 702, fy: 716, cx: 462, cy: 349, sizeMeters: 0.22 };

function axisRotation(axis, angle) {
  const scale = Math.sin(angle / 2) / Math.hypot(...axis);
  return [...axis.map(value => value * scale), Math.cos(angle / 2)];
}

function rotate([qx, qy, qz, qw], [x, y, z]) {
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [
    x + qw * tx + qy * tz - qz * ty,
    y + qw * ty + qz * tx - qx * tz,
    z + qw * tz + qx * ty - qy * tx
  ];
}

function projectMarker(position, rotation, intrinsics = k) {
  const [rx, ry, rz, rw] = rotation;
  const inverse = [-rx, -ry, -rz, rw];
  const h = intrinsics.sizeMeters / 2;
  return [[-h, h], [h, h], [h, -h], [-h, -h]].map(([mx, my]) => {
    const [x, y, z] = rotate(inverse, [mx - position[0], my - position[1], -position[2]]);
    assert.ok(z < 0);
    return { x: intrinsics.cx - intrinsics.fx * x / z, y: intrinsics.cy + intrinsics.fy * y / z };
  });
}

function assertPose(result, position, rotation) {
  assert.ok(result);
  for (const [axis, value] of result.position.entries()) assert.ok(Math.abs(value - position[axis]) < 1e-6);
  const agreement = Math.abs(result.rotation.reduce((sum, value, i) => sum + value * rotation[i], 0));
  assert.ok(Math.abs(1 - agreement) < 1e-6);
  assert.ok(result.rmsPx < 1e-6);
}

test('reconstructs lateral, vertical and forward physical translation from a measured marker in meters', () => {
  const rotation = [0, 0, 0, 1];
  for (const position of [[0, 0, 1.2], [0.21, -0.15, 1.05], [-0.1, 0.19, 0.74]])
    assertPose(estimateMarkerPose(projectMarker(position, rotation), k), position, rotation);
});

test('reconstructs combined yaw, pitch, and roll in camera-to-marker direction', () => {
  const rotation = axisRotation([-0.4, 0.7, 0.3], 0.43);
  const position = [0.31, 0.15, 1.24];
  assertPose(estimateMarkerPose(projectMarker(position, rotation), k), position, rotation);
  const landscape = axisRotation([0, 0, 1], 3.0);
  assertPose(estimateMarkerPose(projectMarker(position, landscape), k), position, landscape);
});

test('a configured diagonal FOV supplies the same focal geometry for square pixels', () => {
  const diagonalFov = 65;
  const focal = Math.hypot(k.width, k.height) / (2 * Math.tan(diagonalFov * Math.PI / 360));
  const calibration = { width: k.width, height: k.height, cx: k.width / 2, cy: k.height / 2, sizeMeters: k.sizeMeters };
  const position = [0.02, -0.04, 1.08];
  const rotation = axisRotation([0.6, 0.2, -0.3], 0.2);
  const corners = projectMarker(position, rotation, { ...calibration, fx: focal, fy: focal });
  assertPose(estimateMarkerPose(corners, { ...calibration, diagonalFov }), position, rotation);
  assert.equal(estimateMarkerPose(corners, calibration), null);
});

test('rejects inconsistent, mirrored, near-collinear and very small detections', () => {
  const corners = projectMarker([0, 0, 1.2], [0, 0, 0, 1]);
  assert.equal(estimateMarkerPose([corners[0], corners[3], corners[2], corners[1]], k), null);
  assert.equal(estimateMarkerPose(corners.map((p, i) => i === 2 ? { x: p.x + 68, y: p.y - 41 } : p), k), null);
  assert.equal(estimateMarkerPose(corners.map((p, i) => ({ x: p.x, y: i < 2 ? 340 : 340.1 })), k), null);
  assert.equal(estimateMarkerPose(projectMarker([0, 0, 30], [0, 0, 0, 1]), k), null);
});

test('keeps subpixel corner noise within the residual bound', () => {
  const position = [0.07, 0.06, 1.03];
  const rotation = axisRotation([-0.18, 0.2, 0.35], 0.3);
  const corners = projectMarker(position, rotation).map(({x, y}, i) =>
    ({ x: x + 0.25 * Math.cos(i), y: y + 0.20 * Math.sin(i) }));
  const estimate = estimateMarkerPose(corners, k);
  assert.ok(estimate?.rmsPx < 1.6);
  assert.ok(Math.hypot(...estimate.position.map((value, i) => value - position[i])) < 0.03);
});

test('focal calibration rejects off-center or visibly skewed references', () => {
  const width = 600, height = 450;
  const corners = [{x: 225, y: 150}, {x: 375, y: 150}, {x: 375, y: 300}, {x: 225, y: 300}];
  const calibration = { width, height, calibrationMeters: 0.5, sizeMeters: 0.125 };
  assert.equal(calibrateMarkerFocal(corners, calibration), 1);
  assert.equal(calibrateMarkerFocal(corners.map(p => ({ x: p.x + 120, y: p.y })), calibration), null);
  const skewed = corners.map((p, i) => i === 2 ? {x: p.x + 35, y: p.y - 30} : p);
  assert.equal(calibrateMarkerFocal(skewed, calibration), null);
});

test('decodes the printable marker offline, calibrates, and tracks metric position with one image source', () => {
  const svg = readFileSync(new URL('../src/AuraVR.Server/wwwroot/spatial-marker.svg', import.meta.url), 'utf-8');
  const width = 600, height = 450, cellSize = 6;
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  const markerX = (width - 33 * cellSize) / 2;
  const markerY = (height - 33 * cellSize) / 2;
  for (const [, x, y, length] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    const px = markerX + Number(x) * cellSize, py = markerY + Number(y) * cellSize;
    for (let row = py; row < py + cellSize; row++) {
      for (let col = px; col < px + Number(length) * cellSize; col++) {
        pixels.fill(0, 4 * (row * width + col), 4 * (row * width + col) + 3);
      }
    }
  }
  assert.equal(jsQR(pixels, width, height).data, 'AURAVR-SPATIAL-01');
  const priorCanvas = globalThis.OffscreenCanvas;
  try {
    globalThis.OffscreenCanvas = class {
      getContext() {
        return { drawImage() {}, getImageData: () => ({ data: pixels }) };
      }
    };
    const source = new SpatialCamera(jsQR);
    const image = { width, height };
    const configuration = { calibrationMeters: 0.5, sizeMeters: 0.125 };
    assert.deepEqual(source.sample(image, configuration, 10), {});
    assert.equal(source.sample(image, configuration, 50), undefined);
    assert.deepEqual(source.sample(image, configuration, 90), {});
    const { horizontalFocal } = source.sample(image, configuration, 170);
    assert.ok(Math.abs(horizontalFocal - 1) < 0.01);
    const { pose } = source.sample(image, { sizeMeters: 0.125, focalPerWidth: horizontalFocal }, 260);
    assert.ok(pose?.rmsPx < 1);
    assert.ok(Math.abs(pose.position[2] - 0.5) < 0.005);
    pixels.fill(255);
    assert.deepEqual(source.sample(image, { sizeMeters: 0.125, focalPerWidth: horizontalFocal }, 340), {});
  } finally {
    globalThis.OffscreenCanvas = priorCanvas;
  }
});
