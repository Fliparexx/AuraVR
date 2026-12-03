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

test('closing three fingers while pointing releases a previous face button', () => {
  const tracker = new CameraGestures();
  const hand = openHand();
  hand[4] = { ...hand[12] };
  assert.equal(sample(tracker, hand, 0), 9);
  for (const base of [9, 13, 17]) curl(hand, base);
  hand[4] = { ...hand[12] };
  for (const t of [40, 80, 120]) assert.equal(sample(tracker, hand, t), 5);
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
  for (const [x, label, confidence = .96] of entries) {
    const palm = openHand();
    result.worldLandmarks.push(palm);
    result.landmarks.push(palm.map(p => ({ x: x + p.x, y: .5 + p.y, z: p.z })));
    result.handedness.push(label ? [{categoryName: label, score: confidence}] : []);
  }
  return tracker.update(result, 1, swap, time);
}

test('corrects a wrong first label after sustained evidence, while ignoring a single bad frame', () => {
  const tracker = new CameraGestures();
  assert.ok(observe(tracker, [[.65,'Left']], 0)[0]);
  for (let i=1; i<=12; i++) observe(tracker, [[.65,'Right']], i*33);
  assert.ok(observe(tracker, [[.65,'Right']], 440)[1]);
  assert.ok(observe(tracker, [[.65,'Left']], 473)[1]);
  assert.ok(observe(tracker, [[.65,null]], 506)[1]);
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
