import { handBounds } from './hand-search.mjs?v=9';
import { HandIdentity } from './hand-identity.mjs?v=3';
import { palmWidthInMeters } from './hand-observation.mjs';
import { measureDepth, trackDepth } from './hand-depth.mjs';

const horizontalImageSpan = 2 * Math.tan(35 * Math.PI / 180);
const pinchTips = [8, 12, 16, 20];
const buttonBits = [2, 8, 16, 32];
const fingers = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
const stickClick = 1 << 6;
const menu = 1 << 7;
const system = 1 << 8;
const thumbRest = 1 << 9;
const opticalPosition = 1 << 10;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const vec = (point) => [point.x, -point.y, -point.z];
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const minus = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]
];
const normalized = (a) => {
  const length = Math.hypot(...a);
  return length > 0.00001 ? a.map(v => v / length) : null;
};

function palmOrientation(world, left, previous) {
  const index = vec(world[5]);
  const middle = vec(world[9]);
  const ring = vec(world[13]);
  const little = vec(world[17]);
  const knuckles = index.map((v, i) => (v + middle[i] + ring[i] + little[i]) / 4);
  const back = normalized(minus(vec(world[0]), knuckles));
  const across = normalized(index.map((v, i) =>
    (3 * (little[i] - v) + ring[i] - middle[i]) * (left ? 1 : -1)));
  if (!back) return null;
  let normal = across && cross(back, across);
  if (!normal || Math.hypot(...normal) < 0.23) {
    // When the outer knuckles overlap, the thumb base often still defines the palm plane.
    const thumbAxis = normalized(minus(little, vec(world[2])).map(v => left ? v : -v));
    normal = thumbAxis && cross(back, thumbAxis);
    if (!normal || Math.hypot(...normal) < 0.35) {
      if (!previous) return null;
      // Keep the last observed roll, while updating the measured wrist direction.
      const [x, y, z, w] = previous;
      const oldUp = [2*(x*y-w*z), 1-2*(x*x+z*z), 2*(y*z+w*x)];
      normal = cross(back, cross(oldUp, back));
      if (Math.hypot(...normal) < 0.23) return null;
    }
  }
  const up = normalized(normal);
  const right = cross(up, back);
  const [m00, m10, m20] = right;
  const [m01, m11, m21] = up;
  const [m02, m12, m22] = back;
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = Math.sqrt(1 + trace) * 2;
    return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  }
  if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
}

function bend(world, [base, joint, tip]) {
  const before = normalized(minus(vec(world[base]), vec(world[joint])));
  const after = normalized(minus(vec(world[tip]), vec(world[joint])));
  return before && after ? dot(before, after) : NaN;
}

function palmCenter(image) {
  return {
    x: image[0].x * 0.42 + (image[5].x + image[9].x + image[13].x + image[17].x) * 0.145,
    y: image[0].y * 0.42 + (image[5].y + image[9].y + image[13].y + image[17].y) * 0.145
  };
}

function pinchDistances(image, world, aspect, width) {
  const planarGap = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) / aspect);
  const palm = Math.hypot(width, 0.94 * distance(world[0], world[9])) / Math.SQRT2;
  const projectedPalm = Math.max(0.001, Math.hypot(planarGap(image[5], image[17]),
    0.94 * planarGap(image[0], image[9])) / Math.SQRT2);
  const pad = (tip, joint) => ({
    x: 0.78 * tip.x + 0.22 * joint.x, y: 0.78 * tip.y + 0.22 * joint.y,
    z: 0.78 * tip.z + 0.22 * joint.z
  });
  return pinchTips.map(i => {
    const spatial = Math.min(distance(world[4], world[i]), distance(world[4], pad(world[i], world[i - 1]))) / palm;
    const planar = Math.min(planarGap(image[4], image[i]), planarGap(image[4], pad(image[i], image[i - 1]))) / projectedPalm;
    // A projected overlap is evidence of contact only when the 3-D tips are also close.
    return Math.max(0.82 * planar, 0.68 * spatial, 0.65 * spatial + 0.35 * Math.min(planar, spatial + 0.15));
  });
}

function updatePinch(state, distances, indexBend, time) {
  const ranked = [0, 1, 2, 3].sort((a, b) => distances[a] - distances[b]);
  const best = ranked[0];
  const gap = distances[ranked[1]] - distances[best];
  const closedFist = state.grip && indexBend > -0.50;
  // Three curled fingers naturally touch the thumb when pointing or making a fist.
  if (state.grip && (state.pinch > 0 || (state.pinch === 0 && closedFist && !(best === 0 && gap > 0.045)))) {
    state.pinch = state.pendingPinch = -1;
    state.releaseSince = null;
  }
  if (state.pinch >= 0) {
    const held = distances[state.pinch];
    const changedFinger = best !== state.pinch && distances[best] < 0.27 && held - distances[best] > 0.15;
    if (held <= 0.45 && !changedFinger) {
      state.releaseSince = null;
      return;
    }
    state.releaseSince ??= time;
    if (!changedFinger && held < 0.57 && time - state.releaseSince < 38) return;
    state.pinch = -1;
    state.releaseSince = null;
  }
  const clear = gap > 0.065 && distances[best] < 0.34;
  const deliberateInFist = best === 0 && distances[0] < 0.23 && gap > 0.11;
  if (!clear || (state.grip && best !== 0) || (closedFist && !deliberateInFist)) {
    state.pendingPinch = -1;
    return;
  }
  if (state.pendingPinch !== best) {
    state.pendingPinch = best;
    state.pinchSince = time;
  }
  if (time - state.pinchSince >= 25) {
    state.pinch = best;
    state.pendingPinch = -1;
  }
}

function clearButtons(state) {
  state.pinch = state.pendingPinch = -1;
  state.releaseSince = null;
  state.grip = false;
  state.stickAnchor = null;
  state.stickClickArmed = state.stickClicked = false;
  state.previousButtons = 0;
}

const newState = () => ({ center: null, depth: null, depthEstimate: null, pendingDepth: null,
  seenAt: -Infinity, missingSince: null, rotation: null, rotationAt: -Infinity,
  pinch: -1, pendingPinch: -1, pinchSince: 0, releaseSince: null, grip: false,
  previousButtons: 0, shortcutBlocked: false, stickAnchor: null, stickClickArmed: false, stickClicked: false, shortcutSince: null, lastShortcut: -Infinity });

export class CameraGestures {
  states = [newState(), newState()];
  identity = new HandIdentity();
  observations = [null, null];

  update(result, aspect, swapHands, time) {
    const hands = [null, null];
    this.observations.fill(null);
    const candidates = [];
    for (let index = 0; index < result.landmarks.length; index++) {
      const label = result.handedness?.[index]?.[0];
      const image = result.landmarks[index];
      const world = result.worldLandmarks[index];
      if (!world || image.length < 21 || world.length < 21) continue;
      const center = palmCenter(image);
      const bounds = handBounds(image);
      const scale = Math.hypot(image[0].x - image[9].x, (image[0].y - image[9].y) / aspect,
        image[5].x - image[17].x, (image[5].y - image[17].y) / aspect);
      if (!(scale > .001) || !Number.isFinite(center.x + center.y)) continue;
      const sign = label?.categoryName === 'Left' ? -1 : label?.categoryName === 'Right' ? 1 : 0;
      const evidence = sign * clamp(2 * (label?.score ?? .5) - 1, 0, 1);
      candidates.push({ evidence, scale, image, world, center, bounds });
    }
    const tracks = this.identity.assign(candidates, aspect, time);
    for (let i = 0; i < tracks.length; i++) {
      const track = tracks[i];
      const side = swapHands ? 1 - track.side : track.side;
      if (this.states[side].trackId !== track.id)
        this.states[side] = { ...newState(), trackId: track.id };
      hands[side] = this.track(this.states[side], candidates[i], aspect, side === 0, time);
      if (hands[side]) this.observations[side] = { id: track.id, image: candidates[i].image };
    }
    for (let side = 0; side < hands.length; side++) {
      if (hands[side]) continue;
      const state = this.states[side];
      state.missingSince ??= time;
      if (state.shortcutSince !== null && state.lastShortcut - state.shortcutSince >= 450)
        state.shortcutBlocked = true;
      clearButtons(state);
    }
    return hands;
  }

  continuePosition(side, estimate, aspect, time) {
    const state = this.states[side];
    if (!estimate || estimate.confidence < 0.90 || !state.center || !state.rotation ||
        estimate.referenceTime !== state.seenAt || time - state.seenAt > 205) return null;
    const x = state.center.x + estimate.x, y = state.center.y + estimate.y;
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
    const span = this.imageSpan ?? horizontalImageSpan;
    // Image tracking measures displacement. Keep depth and rotation from the last neural observation.
    return { flags: 1 | opticalPosition, position: [(x - 0.5) * span * state.depth,
      (0.5 - y) * span * state.depth / aspect, -state.depth], rotation: state.rotation, stick: [0, 0] };
  }

  track(state, { image, world, center }, aspect, left, time) {
    const width = palmWidthInMeters(world);
    if (!width) return null;
    const age = time - state.seenAt;
    if (age > 200) clearButtons(state);
    const resumed = state.center !== null && state.missingSince !== null;
    const movedOnReturn = resumed && Math.hypot(center.x - state.center.x, (center.y - state.center.y) / aspect) > 0.16;
    const measurement = measureDepth(image, world, aspect, center, width, this.imageSpan ?? horizontalImageSpan);
    if (!measurement) return null;
    let rotation = palmOrientation(world, left, time - state.seenAt <= 150 ? state.rotation : null);
    if (rotation) {
      state.rotation = rotation;
      state.rotationAt = time;
    } else if (time - state.rotationAt <= 110) {
      rotation = state.rotation;
    }
    if (!rotation?.every(Number.isFinite)) return null;
    if (state.center && (age > 400 || movedOnReturn || (resumed && age > 240))) {
      Object.assign(state, newState(), { rotation, rotationAt: time });
    } else if (resumed) {
      // Keep the same gesture across a brief occlusion, without counting invisible time as a hold.
      if (state.shortcutSince !== null) state.shortcutSince += age;
      state.pinchSince += age;
    }
    const position = trackDepth(measurement, state, age);
    state.missingSince = null;
    state.center = center;
    state.depth = -position[2];
    state.seenAt = time;

    const distances = pinchDistances(image, world, aspect, width);
    const [indexBend, middleBend, ringBend, littleBend] = fingers.map(finger => bend(world, finger));
    const shortcut = Math.min(distances[0], distances[1]) > 0.43 &&
      indexBend < -0.73 && middleBend < -0.73 && ringBend > -0.61 && littleBend > -0.61 &&
      distance(world[8], world[12]) > Math.max(width * 0.42, 1.3 * distance(world[5], world[9]));
    const clearlyReleased = (ringBend < -0.80 && littleBend < -0.80) || indexBend > -0.4 ||
      middleBend > -0.4 || Math.min(distances[0], distances[1]) < 0.22;
    if (!shortcut && clearlyReleased) state.shortcutBlocked = false;
    if (shortcut || (!clearlyReleased && state.shortcutSince !== null && time - state.lastShortcut < 65)) {
      if (shortcut) {
        if (time - state.lastShortcut > 160) state.shortcutSince = time;
        state.lastShortcut = time;
      }
      state.shortcutSince ??= time;
      state.pinch = state.pendingPinch = -1;
      state.releaseSince = null;
      state.grip = false;
      state.stickAnchor = null;
      state.previousButtons = 0;
      return { flags: 1 | (!state.shortcutBlocked && state.lastShortcut - state.shortcutSince >= 450 ? (left ? menu : system) : 0),
        position, rotation, stick: [0, 0] };
    }
    state.shortcutSince = null;

    const curlThreshold = state.grip ? -0.70 : -0.52;
    const curls = [middleBend, ringBend, littleBend].sort((a, b) => a - b);
    state.grip = curls[1] > curlThreshold && curls[0] > curlThreshold - 0.15;
    updatePinch(state, distances, indexBend, time);
    let flags = 1;
    let stick = [0, 0];
    if (state.pinch >= 0) flags |= buttonBits[state.pinch];
    const closingGrip = this.threeFingerGrip || indexBend > -0.50 || state.pinch === 0;
    if (closingGrip && state.grip && state.pinch <= 0) flags |= 4;
    if (state.pinch < 0 && !state.grip && distance(world[4], world[6]) < width * 0.38) flags |= thumbRest;
    if (state.pinch === 3) {
      if (!state.stickAnchor) {
        state.stickAnchor = [center.x, center.y];
        state.stickClickArmed = false;
        state.stickClicked = false;
      }
      const [anchorX, anchorY] = state.stickAnchor;
      stick = [(center.x - anchorX) / 0.16, (anchorY - center.y) / (0.16 * aspect)].map(axis => {
        return Math.sign(axis) * clamp((Math.abs(axis) - 0.13) / 0.87, 0, 1);
      });
      if (indexBend < -0.75) state.stickClickArmed = true;
      state.stickClicked = state.stickClickArmed && indexBend > (state.stickClicked ? -0.68 : -0.48);
      if (state.stickClicked) flags |= stickClick;
    } else {
      state.stickAnchor = null;
    }
    // Pinches and the shortcut already have their own confirmation window.
    const immediate = 4 | stickClick | thumbRest;
    const confirmed = flags & (~immediate | state.previousButtons);
    state.previousButtons = flags;
    return { flags: confirmed, position, rotation, stick };
  }
}
