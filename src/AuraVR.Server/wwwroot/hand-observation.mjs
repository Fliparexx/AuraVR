const landmarkCount = 21;
const knuckles = [5, 9, 13, 17];
const palmSpans = [[5, 17], [0, 5], [0, 9], [0, 13], [0, 17], [5, 13], [9, 17]];

function finiteLandmarks(points) {
  if (points?.length !== landmarkCount) return false;
  // An indexed loop also detects holes in a malformed landmark array.
  for (let i = 0; i < landmarkCount; i++) {
    const point = points[i];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) return false;
  }
  return true;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function palmWidthInMeters(world) {
  const across = distance(world[5], world[17]);
  if (across >= 0.025 && across <= 0.16) return across;
  const along = 0.94 * distance(world[0], world[9]);
  return along >= 0.025 && along <= 0.16 ? along : null;
}

export function isHandObservation(image, world, aspect) {
  if (!Number.isFinite(aspect) || aspect <= 0 || !finiteLandmarks(image) || !finiteLandmarks(world)) return false;
  if (palmWidthInMeters(world) === null) return false;

  // Allow foreshortened palms. The wrist and multiple knuckles still need to
  // define some projected scale, even when the estimated wrist roll is unusable.
  let projectedEnergy = 0;
  for (const [a, b] of palmSpans) {
    const dx = image[a].x - image[b].x;
    const dy = (image[a].y - image[b].y) / aspect;
    projectedEnergy += dx * dx + dy * dy;
  }
  if (!Number.isFinite(projectedEnergy) || projectedEnergy <= 0.000001) return false;

  let distinctWristSpans = 0;
  let distinctFingerSegments = 0;
  for (const index of knuckles) {
    if (distance(world[0], world[index]) > 0.01) distinctWristSpans++;
    if (distance(world[index], world[index + 1]) > 0.002) distinctFingerSegments++;
  }
  return distinctWristSpans >= 2 && distinctFingerSegments >= 2;
}

// Compact the parallel MediaPipe arrays in place so recovery can also append
// to them. Unknown handedness does not prevent a valid observation.
export function discardInvalidObservations(result, aspect) {
  const landmarks = result.landmarks ??= [];
  const world = result.worldLandmarks ??= [];
  const handedness = result.handedness ??= [];
  let count = 0;
  for (let i = 0; i < landmarks.length; i++) {
    if (!isHandObservation(landmarks[i], world[i], aspect)) continue;
    landmarks[count] = landmarks[i];
    world[count] = world[i];
    handedness[count] = handedness[i] ?? [];
    count++;
  }
  landmarks.length = world.length = handedness.length = count;
  return result;
}
