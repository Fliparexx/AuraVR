const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const unit = v => {
  const length = Math.hypot(...v);
  return length > 1e-9 ? v.map(value => value / length) : null;
};

// Convert three orthonormal rows to a quaternion in XYZW order.
function quaternion(x, y, z) {
  const trace = x[0] + y[1] + z[2];
  if (trace > 0) {
    const s = 2 * Math.sqrt(1 + trace);
    return [(z[1] - y[2]) / s, (x[2] - z[0]) / s, (y[0] - x[1]) / s, 0.25 * s];
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]);
    return [0.25 * s, (x[1] + y[0]) / s, (x[2] + z[0]) / s, (z[1] - y[2]) / s];
  }
  if (y[1] > z[2]) {
    const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]);
    return [(x[1] + y[0]) / s, 0.25 * s, (y[2] + z[1]) / s, (x[2] - z[0]) / s];
  }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]);
  return [(x[2] + z[0]) / s, (y[2] + z[1]) / s, 0.25 * s, (y[0] - x[1]) / s];
}

function squareProjection(points) {
  const [tl, tr, br, bl] = points;
  const d1x = tr.x - br.x, d1y = tr.y - br.y;
  const d2x = bl.x - br.x, d2y = bl.y - br.y;
  const d3x = tl.x - tr.x + br.x - bl.x, d3y = tl.y - tr.y + br.y - bl.y;
  const determinant = d1x * d2y - d2x * d1y;
  if (Math.abs(determinant) < 1e-9) return null;
  const gu = (d3x * d2y - d2x * d3y) / determinant;
  const gv = (d1x * d3y - d3x * d1y) / determinant;
  return {
    u: [tr.x * (1 + gu) - tl.x, tr.y * (1 + gu) - tl.y, -gu],
    v: [bl.x * (1 + gv) - tl.x, bl.y * (1 + gv) - tl.y, -gv],
    origin: [tl.x, tl.y, -1]
  };
}

// Input is a front-face QR in canonical TL, TR, BR, BL order (full-frame pixels).
// Both camera and fixed marker world are right-handed with +X right, +Y up.
// The camera looks along -Z; the marker's +Z comes out of its printed face.
export function estimateMarkerPose(corners, calibration = {}) {
  const { width, height, sizeMeters, cx = width / 2, cy = height / 2, diagonalFov } = calibration;
  let { fx, fy } = calibration;
  if (fx == null && fy == null && diagonalFov > 20 && diagonalFov < 150)
    fx = fy = Math.hypot(width, height) / (2 * Math.tan(diagonalFov * Math.PI / 360));
  if (corners?.length !== 4 || ![width, height, sizeMeters, cx, cy, fx, fy].every(Number.isFinite) ||
      !(width > 0 && height > 0 && sizeMeters > 0 && fx > 0 && fy > 0) ||
      corners.some(p => !p || !(p.x >= 0 && p.x < width && p.y >= 0 && p.y < height))) return null;

  let perimeter = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4], c = corners[(i + 2) % 4];
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < 12 || dx * (c.y - b.y) - dy * (c.x - b.x) < 32) return null;
    perimeter += length;
  }

  const projection = squareProjection(corners.map(({x, y}) => ({x: (x - cx) / fx, y: (cy - y) / fy})));
  if (!projection) return null;
  const { u, v, origin } = projection;
  // The homography uses unit-square U right/V down. Center it and convert
  // those columns to per-meter X right/Y up before extracting the camera pose.
  const middle = origin.map((value, i) => value + 0.5 * (u[i] + v[i]));
  const centerScale = -middle[2];
  if (!(centerScale > 1e-6)) return null;
  const uLength = Math.hypot(...u), vLength = Math.hypot(...v);
  if (!(uLength > 1e-8 && vLength > 1e-8) || Math.abs(uLength - vLength) > 0.4 * (uLength + vLength))
    return null;
  const right = u.map(value => value / uLength);
  const up = v.map(value => -value / vLength);
  if (Math.abs(dot(right, up)) > 0.38) return null;
  const diagonal = unit(right.map((value, i) => value + up[i]));
  const other = unit(right.map((value, i) => value - up[i]));
  if (!diagonal || !other) return null;
  const x = diagonal.map((value, i) => (value + other[i]) * Math.SQRT1_2);
  const y = diagonal.map((value, i) => (value - other[i]) * Math.SQRT1_2);
  const z = cross(x, y);
  const translation = middle.map(value => value * (2 * sizeMeters / (uLength + vLength)));
  // Invert the marker-to-camera transform. Its columns become the
  // camera-to-marker rotation rows and project the camera origin into meters.
  const position = [-dot(x, translation), -dot(y, translation), -dot(z, translation)];
  if (!(position[2] > 0.08 * Math.hypot(...position))) return null;

  const halfSize = 0.5 * sizeMeters;
  const markerCorners = [[-halfSize, halfSize], [halfSize, halfSize], [halfSize, -halfSize], [-halfSize, -halfSize]];
  let residual = 0;
  for (let i = 0; i < 4; i++) {
    const [mx, my] = markerCorners[i];
    const p = translation.map((value, axis) => value + mx * x[axis] + my * y[axis]);
    if (!(p[2] < -0.01)) return null;
    const dx = cx - fx * p[0] / p[2] - corners[i].x;
    const dy = cy + fy * p[1] / p[2] - corners[i].y;
    residual += dx * dx + dy * dy;
  }
  const rmsPx = Math.sqrt(residual / 4);
  if (!(rmsPx <= Math.max(1.6, perimeter * 0.0045))) return null;
  return { position, rotation: quaternion(x, y, z), rmsPx };
}
