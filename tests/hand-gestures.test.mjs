import assert from 'node:assert/strict';
import test from 'node:test';
import { CameraGestures } from '../src/AuraVR.Server/wwwroot/hand-gestures.mjs';

// Wrist, thumb, index, middle, ring and little finger in MediaPipe landmark order.
function openHand() {
  return [
    [0,.080], [-.045,.060], [-.062,.046], [-.070,.035], [-.082,.024],
    [-.040,0], [-.046,-.033], [-.050,-.061], [-.056,-.093],
    [-.012,-.007], [-.011,-.041], [-.010,-.077], [-.006,-.110],
    [.016,-.006], [.019,-.039], [.024,-.072], [.028,-.101],
    [.039,.008], [.045,-.022], [.052,-.051], [.060,-.074]
  ].map(([x,y]) => ({x,y,z:0}));
}

function curl(hand, base) {
  hand[base + 3] = { ...hand[base], z: .017 };
}

function sample(tracker, hand, time) {
  const result = { landmarks: [], worldLandmarks: [], handedness: [] };
  if (hand) {
    result.worldLandmarks.push(hand);
    result.landmarks.push(hand.map(({x,y,z}) => ({x: .5 + 1.6*x, y: .5 + 1.6*y, z})));
    result.handedness.push([{categoryName: 'Left', score: .98}]);
  }
  return tracker.update(result, 1, false, time)[0]?.flags ?? 0;
}

test('a sustained loose pinch selects each finger and releases when opened', () => {
  for (const [tip, bit] of [[8,2], [12,8], [16,16], [20,32]]) {
    const tracker = new CameraGestures();
    const hand = openHand();
    hand[4] = { ...hand[tip], y: hand[tip].y - .021 };
    assert.equal(sample(tracker, hand, 0), 1);
    assert.equal(sample(tracker, hand, 40), 1 | bit);
    assert.equal(sample(tracker, openHand(), 80), 1);
  }
});

test('overlapping fingertips in the image alone do not press the trigger', () => {
  const tracker = new CameraGestures();
  const hand = openHand();
  hand[4] = { ...hand[8], z: .075 };
  for (const t of [0, 40, 80]) assert.equal(sample(tracker, hand, t), 1);
});

test('classic three-finger grip releases a previous face button', () => {
  const tracker = new CameraGestures();
  tracker.threeFingerGrip = true;
  const hand = openHand();
  hand[4] = { ...hand[12] };
  assert.equal(sample(tracker, hand, 0), 1);
  assert.equal(sample(tracker, hand, 35), 9);
  for (const base of [9, 13, 17]) curl(hand, base);
  hand[4] = { ...hand[12] };
  assert.equal(sample(tracker, hand, 70), 1);
  for (const t of [105, 140]) assert.equal(sample(tracker, hand, t), 5);
});

test('a V with the thumb on the folded fingers survives a missed frame and requires a visible hold', () => {
  const tracker = new CameraGestures();
  const hand = openHand();
  curl(hand, 13);
  curl(hand, 17);
  hand[4] = { ...hand[16] };
  for (let time = 0; time <= 240; time += 40) assert.equal(sample(tracker, hand, time), 1);
  assert.equal(sample(tracker, null, 280), 0);
  for (let time = 320; time <= 520; time += 40) assert.equal(sample(tracker, hand, time), 1);
  assert.equal(sample(tracker, hand, 560), 129);
  assert.equal(sample(tracker, null, 600), 0);
  assert.equal(sample(tracker, hand, 840), 1);
  assert.equal(sample(tracker, openHand(), 880), 1);
});

function observe(tracker, entries, time, swap = false) {
  const result = { landmarks: [], worldLandmarks: [], handedness: [] };
  for (const [x, label, confidence = .96, scale = 1] of entries) {
    const palm = openHand();
    result.worldLandmarks.push(palm);
    result.landmarks.push(palm.map(p => ({ x: x + scale * p.x, y: .5 + scale * p.y, z: p.z })));
    result.handedness.push(label ? [{categoryName: label, score: confidence}] : []);
  }
  return tracker.update(result, 1, swap, time);
}

test('image displacement continues only position from its matching neural reference', () => {
  const tracker = new CameraGestures();
  const [measured] = observe(tracker, [[.32, 'Left']], 20);
  assert.ok(measured);
  assert.deepEqual(observe(tracker, [], 85), [null, null]);
  const shift = { x: .04, y: -.01, confidence: .94, referenceTime: 20 };
  const pose = tracker.continuePosition(0, shift, 1, 85);
  assert.equal(pose.flags, 1025);
  assert.notEqual(pose.position[0], measured.position[0]);
  assert.equal(pose.position[2], measured.position[2]);
  assert.deepEqual(pose.rotation, measured.rotation);
  assert.equal(tracker.continuePosition(0, { ...shift, referenceTime: 10 }, 1, 100), null);
  assert.equal(tracker.continuePosition(0, shift, 1, 240), null);
  assert.equal(tracker.continuePosition(1, shift, 1, 85), null);
});

test('corrects a wrong first label after sustained evidence, while ignoring a single bad frame', () => {
  const tracker = new CameraGestures();
  assert.ok(observe(tracker, [[.65,'Left']], 0)[0]);
  for (let i=1; i<=12; i++) observe(tracker, [[.65,'Right']], i*33);
  assert.ok(observe(tracker, [[.65,'Right']], 440)[1]);
  assert.ok(observe(tracker, [[.65,'Left']], 473)[1]);
  assert.ok(observe(tracker, [[.65,null]], 506)[1]);
});

test('a nearby hand keeps its controller through an occlusion followed by a wrong label', () => {
  const tracker = new CameraGestures();
  assert.ok(observe(tracker, [[.72, 'Right']], 20)[1]);
  assert.ok(observe(tracker, [[.74, 'Right']], 85)[1]);
  const originalId = tracker.states[1].trackId;
  assert.deepEqual(observe(tracker, [], 350), [null, null]);
  assert.ok(observe(tracker, [[.70, 'Left']], 935)[1]);
  assert.notEqual(tracker.states[1].trackId, originalId, 'a returning hand starts new gesture history');
});

test('one palm with weak handedness evidence keeps its controller when it crosses the frame', () => {
  const tracker = new CameraGestures();
  assert.ok(observe(tracker, [[.33, null]], 0)[0]);
  for (let i = 1; i <= 24; i++) {
    const x = .33 + .021 * i;
    const [left, right] = observe(tracker, [[x, i % 2 ? 'Right' : null, .65]], i * 33);
    assert.ok(left, 'still assigned to the left controller');
    assert.equal(right, null);
  }
});

test('accepts a small palm found by a crop and rejects collapsed landmarks', () => {
  const tracker = new CameraGestures();
  const [distant] = observe(tracker, [[.3, 'Left', .96, .04]], 0);
  assert.ok(distant?.flags & 1);
  assert.ok(distant.position.every(Number.isFinite));
  assert.ok(distant.position[2] < -.8);
  assert.equal(observe(tracker, [[.3, 'Left', .96, 0]], 33)[0], null);
});

test('filters distant depth jitter while following the new ray and sustained changes', () => {
  const tracker = new CameraGestures();
  const reference = new CameraGestures();
  tracker.imageSpan = reference.imageSpan = 2.5;
  const [start] = observe(tracker, [[.48, 'Left', .96, .5]], 0);
  const next = [[.52, 'Left', .96, .32]];
  const [raw] = observe(reference, next, 33);
  const [filtered] = observe(tracker, next, 33);
  assert.ok(filtered.position[0] > 0, 'new camera ray applies on the first sample');
  assert.ok(start.position[2] - filtered.position[2] < .55 * (start.position[2] - raw.position[2]));
  assert.ok(filtered.position[2] < start.position[2]);
  let settled;
  for (let i = 2; i <= 10; i++) [settled] = observe(tracker, next, i * 33);
  assert.ok(Math.abs(settled.position[2] - raw.position[2]) < .025);
});

function perspectiveSample(depth, angle = 0, distort = false) {
  const tracker = new CameraGestures();
  const aspect = 4 / 3;
  tracker.imageSpan = 2.2;
  const world = openHand().map(({x, y}) => ({
    x: x * Math.cos(angle), y, z: -x * Math.sin(angle)
  }));
  const image = world.map(({x, y, z}) => ({
    x: 0.5 + (0.23 + x) / ((depth + z) * tracker.imageSpan),
    y: 0.5 + (-0.025 + y) * aspect / ((depth + z) * tracker.imageSpan), z
  }));
  if (distort) image[17].x += 0.18;
  const result = { landmarks: [image], worldLandmarks: [world],
    handedness: [[{ categoryName: 'Right', score: .98 }]] };
  return tracker.update(result, aspect, false, 0)[1].position;
}

test('depth is steady when an off-center palm rolls or one knuckle has a bad projection', () => {
  const frontal = perspectiveSample(.65);
  const rolled = perspectiveSample(.65, .95);
  const noisy = perspectiveSample(.65, .95, true);
  assert.ok(Math.abs(frontal[2] - rolled[2]) < .02);
  assert.ok(Math.abs(rolled[2] - noisy[2]) < .02);
});

test('distance remains ordered near the soft reach limit', () => {
  const [near, middle, far] = [0.8, 1.16, 1.45].map(depth => -perspectiveSample(depth)[2]);
  assert.ok(middle > near + .2);
  assert.ok(far > middle + .04 && far < 1.3);
});

test('maintains both anatomical sides crossing the middle, reversing detection order and briefly occluding one hand', () => {
  const tracker = new CameraGestures();
  for (let i=0; i<=20; i++) {
    const x = .22 + .028 * i;
    const left = [x, i>=8 && i<=12 ? null : 'Left'];
    const right = [1-x, i>=8 && i<=12 ? null : 'Right'];
    const entries = i===9 || i===10 ? [right] : i%2===0 ? [left,right] : [right,left];
    const hands = observe(tracker, entries, i*33);
    assert.ok(hands[1]);
    if(entries.length===1) assert.equal(hands[0], null);
    else if(i!==10) assert.equal(hands[0].position[0] < hands[1].position[0], x < .5);
  }
  const [mappedLeft,mappedRight] = observe(tracker, [[.78,'Left'],[.22,'Right']], 700, true);
  assert.ok(mappedLeft.position[0] < mappedRight.position[0]);
});

test('a one-frame contact or a contact spanning a loss cannot click', () => {
  const tracker = new CameraGestures();
  const hand = openHand();
  hand[4] = {...hand[8]};
  assert.equal(sample(tracker, hand, 10), 1);
  assert.equal(sample(tracker, null, 43), 0);
  assert.equal(sample(tracker, hand, 85), 1);
  assert.equal(sample(tracker, openHand(), 115), 1);
  assert.equal(sample(tracker, hand, 150), 1);
  assert.equal(sample(tracker, hand, 190), 3);
  assert.equal(sample(tracker, null, 220), 0);
  assert.equal(sample(tracker, hand, 260), 1);
});

test('a false 3-D contact with separated fingertips in camera pixels cannot trigger', () => {
  const tracker = new CameraGestures();
  const palm = openHand();
  const world = structuredClone(palm);
  world[4] = {...world[8]};
  const observation = {
    worldLandmarks:[world], landmarks:[palm.map(({x,y,z}) => ({x:.5+1.6*x,y:.5+1.6*y,z}))],
    handedness:[[{categoryName:'Left',score:.96}]]
  };
  for (const t of [0,20,45,80]) assert.equal(tracker.update(observation,1,false,t)[0].flags,1);
});

test('pointing stays neutral by default while closing the fist confirms grip', () => {
  const tracker = new CameraGestures();
  const hand = openHand();
  for (const base of [9,13,17]) curl(hand,base);
  for (const time of [0,40,80]) assert.equal(sample(tracker,hand,time),1);
  curl(hand,5);
  assert.equal(sample(tracker,hand,120),1);
  assert.equal(sample(tracker,hand,160),5);
});

test('a held menu cannot click again after a brief dropout until fingers release', () => {
  const tracker = new CameraGestures();
  const v = openHand();
  curl(v,13); curl(v,17);
  for(let t=0;t<500;t+=50) sample(tracker,v,t);
  assert.equal(sample(tracker,v,500),129);
  sample(tracker,null,540);
  for(let t=580;t<1200;t+=40) assert.equal(sample(tracker,v,t),1);
  sample(tracker,openHand(),1220);
  for(let t=1260;t<1750;t+=40) sample(tracker,v,t);
  assert.equal(sample(tracker,v,1760),129);
});

test('a deliberate index pinch can hold trigger and grip together', () => {
  const tracker = new CameraGestures(), hand = openHand();
  for (const base of [9,13,17]) curl(hand, base);
  hand[4] = {...hand[8]};
  assert.equal(sample(tracker,hand,0),1);
  sample(tracker,hand,40);
  assert.equal(sample(tracker,hand,80),7);
  assert.equal(sample(tracker,openHand(),120),1);
});
