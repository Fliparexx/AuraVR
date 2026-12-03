// Fit the palm rather than the fingertips, which change position when a gesture is made.
const palm = [0, 5, 9, 13, 17];
const nominalPalmSize = 0.078;
const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const median3 = (a, b, c) => a + b + c - Math.min(a, b, c) - Math.max(a, b, c);

export function measureDepth(image, world, aspect, center, width, imageSpan) {
  const rayX = (center.x - 0.5) * imageSpan;
  const rayY = (0.5 - center.y) * imageSpan / aspect;
  const middle = axis => palm.map(index => image[index][axis]).sort((a, b) => a - b)[2];
  const fitRayX = (middle('x') - 0.5) * imageSpan;
  const fitRayY = (0.5 - middle('y')) * imageSpan / aspect;
  const estimates = [];
  let projectedEnergy = 0;
  for (let a = 0; a < palm.length - 1; a++) {
    for (let b = a + 1; b < palm.length; b++) {
      const p = palm[a], q = palm[b];
      const angularSpan = Math.hypot(image[p].x - image[q].x, (image[p].y - image[q].y) / aspect);
      projectedEnergy += angularSpan * angularSpan;
      if (angularSpan < 0.0014) continue;
      const dz = world[p].z - world[q].z;
      // Approximate perspective around the palm center. A forearm pointing
      // sideways can have significant changes in Z across its knuckles.
      const projectedMeters = Math.hypot(world[p].x - world[q].x - fitRayX * dz,
        world[p].y - world[q].y + fitRayY * dz);
      if (projectedMeters >= 0.003) estimates.push(projectedMeters / (angularSpan * imageSpan));
    }
  }
  if (estimates.length < 3) return null;
  estimates.sort((a, b) => a - b);
  const median = (estimates[Math.floor((estimates.length - 1) / 2)] + estimates[Math.floor(estimates.length / 2)]) / 2;
  if (!Number.isFinite(median) || median <= 0) return null;
  const inliers = estimates.filter(value => Math.abs(value - median) <= 0.24 * median);
  const mean = inliers.length ? inliers.reduce((sum, value) => sum + value, 0) / inliers.length : median;
  // A single bad outer knuckle can distort palm width. Calibrate with redundant
  // widths and lengths so variation in the model's overall scale cancels out.
  const breadth = median3(width, 1.43 * distance(world[5], world[13]), 1.55 * distance(world[9], world[17]));
  const length = 0.94 * median3(distance(world[0], world[5]), distance(world[0], world[9]), distance(world[0], world[13]));
  const size = Math.hypot(breadth, clamp(length, 0.76 * breadth, 1.32 * breadth)) / Math.SQRT2;
  if (!(size > 0.005)) return null;
  const apparentSize = Math.sqrt(projectedEnergy / 10);
  const uncertainty = clamp((0.072 - apparentSize) / 0.056, 0, 1);
  return { depth: clamp(mean * nominalPalmSize / size, 0.16, 2),
    uncertainty: Math.max(uncertainty, 1 - inliers.length / estimates.length), rayX, rayY };
}

export function trackDepth(measurement, state, age) {
  const { depth, uncertainty, rayX, rayY } = measurement;
  let filtered = depth;
  if (state.depthEstimate !== null) {
    const seconds = clamp(age / 1000, 0.008, 0.15);
    const change = depth - state.depthEstimate;
    const suspicious = Math.abs(change) > 0.12 + 1.5 * seconds;
    const confirmed = state.pendingDepth !== null &&
      Math.abs(state.pendingDepth - depth) < 0.095 + 1.3 * seconds;
    state.pendingDepth = suspicious ? depth : null;
    // One bad landmark fit should not make the controller lurch. Let motion
    // that remains consistent in the next frame close the gap faster.
    const blend = -Math.expm1(-seconds / (0.033 + (confirmed ? 0.032 : 0.070) * uncertainty));
    const step = suspicious && !confirmed ? clamp(change * blend, -0.85 * seconds, 0.85 * seconds) : change * blend;
    filtered = state.depthEstimate + step;
  }
  state.depthEstimate = filtered;
  const rayLength = Math.hypot(rayX, rayY, 1);
  const reach = filtered * rayLength;
  // Compress the outer part of the usable range continuously. A hard limit
  // made different estimates land on the same plane and then jump off it.
  const boundedReach = reach <= 1.06 ? reach : 1.06 + 0.23 * Math.tanh((reach - 1.06) / 0.23);
  const distanceOnRay = boundedReach / rayLength;
  return [rayX * distanceOnRay, rayY * distanceOnRay, -distanceOnRay];
}
