// Track the observed palm first. A single classification or a change in detection order
// must not move its gestures to the other SteamVR controller.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const freshTrack = () => ({ center: null, bounds: null, seenAt: -Infinity, vx: 0, vy: 0,
  scale: 0, vote: 0, side: null, id: 0 });

export function travel(track, age) {
  const horizon = clamp(age, 0, 120);
  return { x: clamp(track.vx * horizon, -0.13, 0.13), y: clamp(track.vy * horizon, -0.13, 0.13) };
}

function reappearanceDistance(track, hand, aspect, time) {
  if (!track.center || track.side === null || time - track.seenAt > 1350) return null;
  const distance = Math.hypot(hand.center.x - track.center.x, (hand.center.y - track.center.y) / aspect);
  const sizeChange = Math.abs(Math.log(hand.scale / track.scale));
  const expectedSide = track.side === 0 ? -1 : 1;
  const sameScreenSide = expectedSide * (hand.center.x - 0.5) > 0.05;
  return distance < 0.14 && sizeChange < 0.7 && (sameScreenSide || expectedSide * hand.evidence > -0.55)
    ? distance : null;
}

function matchCost(track, hand, aspect, time) {
  const age = time - track.seenAt;
  if (!track.center) return 0.245;
  if (age > 650) return 0.10 + (reappearanceDistance(track, hand, aspect, time) ?? 0.145);
  const motion = travel(track, age);
  const distance = Math.hypot(hand.center.x - track.center.x - motion.x,
    (hand.center.y - track.center.y - motion.y) / aspect);
  const sizeChange = Math.min(1.5, Math.abs(Math.log(hand.scale / track.scale)));
  const disagreement = Math.max(0, -track.vote * hand.evidence);
  return distance + 0.04 * sizeChange + 0.052 * disagreement + Math.min(age, 500) * 0.00012;
}

function sidePreference(track) {
  // Position only breaks ambiguous votes; a confident crossed hand keeps its anatomical side.
  const position = clamp((track.center.x - 0.5) * 1.5, -0.5, 0.5);
  const previous = track.side === null ? 0 : track.side === 0 ? -0.20 : 0.20;
  return track.vote + position * (0.48 - 0.38 * Math.abs(track.vote)) + previous;
}

export class HandIdentity {
  tracks = [freshTrack(), freshTrack()];
  nextId = 1;

  assign(hands, aspect, time) {
    if (!hands.length) return [];
    let [first, second] = this.tracks;
    const cost = (track, hand) => matchCost(track, hand, aspect, time);
    const direct = cost(first, hands[0]) + (hands[1] ? cost(second, hands[1]) : 0);
    const reversed = cost(second, hands[0]) + (hands[1] ? cost(first, hands[1]) : 0);
    if (reversed < direct) [first, second] = [second, first];

    const matched = hands[1] ? [first, second] : [first];
    for (let i = 0; i < matched.length; i++) {
      const track = matched[i], hand = hands[i];
      const age = time - track.seenAt;
      if (!track.center || age > 650 || cost(track, hand) > 0.41) {
        // Remember the controller through a brief occlusion, but start new
        // motion, gesture and image history as soon as the hand reappears.
        const resumed = reappearanceDistance(track, hand, aspect, time) !== null;
        Object.assign(track, freshTrack(), { id: this.nextId++, side: resumed ? track.side : null,
          vote: resumed ? 0.75 * track.vote + 0.25 * hand.evidence : hand.evidence });
      } else {
        const dt = Math.max(1, age);
        const blend = 1 - Math.exp(-Math.min(dt, 90) / 100);
        // Accumulate decisive classifications; an uncertain label has little influence.
        track.vote += (hand.evidence - track.vote) * blend * Math.abs(hand.evidence);
        const velocityBlend = age > 180 ? 1 : 1 - Math.exp(-dt / 44);
        track.vx += (clamp((hand.center.x - track.center.x) / dt, -0.003, 0.003) - track.vx) * velocityBlend;
        track.vy += (clamp((hand.center.y - track.center.y) / dt, -0.003, 0.003) - track.vy) * velocityBlend;
      }
      Object.assign(track, { center: hand.center, bounds: hand.bounds, scale: hand.scale, seenAt: time });
    }
    if (matched.length === 2) {
      const linked = first.side !== null && second.side === 1 - first.side;
      const bothDisagree = first.side === 0 ? first.vote > 0.48 && second.vote < -0.48 :
        first.vote < -0.48 && second.vote > 0.48;
      if (!linked || bothDisagree) {
        first.side = sidePreference(first) <= sidePreference(second) ? 0 : 1;
      }
      second.side = 1 - first.side;
    } else {
      let preference = sidePreference(first);
      if (first.side === null && second.side !== null && time - second.seenAt < 200)
        preference += (second.side === 0 ? 1 : -1) * 0.32;
      // A palm can cross the screen with no reliable handedness label. Keep its
      // controller until repeated anatomical evidence supports changing sides.
      if (first.side === null) first.side = preference < 0 ? 0 : 1;
      else if (first.side === 0 && first.vote > 0.48) first.side = 1;
      else if (first.side === 1 && first.vote < -0.48) first.side = 0;
    }
    return matched;
  }
}
