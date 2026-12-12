// A visible forearm only suggests a search region for Hand Landmarker.
export function forearmHints(points, aspect, time = 0, previous = []) {
  const hints = [];
  for (const [side, elbowId, wristId] of [[0,13,15], [1,14,16]]) {
    const elbow = points?.[elbowId], wrist = points?.[wristId];
    if (!visible(elbow)) continue;
    let dx, dy;
    if (visible(wrist)) {
      dx = wrist.x-elbow.x;
      dy = wrist.y-elbow.y;
      const length = Math.hypot(dx*aspect, dy);
      if (length < .035 || length > 1.1) continue;
      previous[side] = {dx, dy, elbow, time, aspect};
    } else {
      // Carry the last measured forearm direction across one pose sample if the elbow still agrees.
      const old = previous[side];
      if (!old || old.aspect !== aspect || time <= old.time || time-old.time > 450 ||
          Math.hypot((elbow.x-old.elbow.x)*aspect, elbow.y-old.elbow.y) > .12) continue;
      ({dx, dy} = old);
    }
    const x = elbow.x + 1.19*dx, y = elbow.y + 1.19*dy;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1)
      hints.push({x, y, extent: Math.min(.60, Math.max(.23, Math.hypot(dx*aspect,dy)))});
  }
  return hints;
}

function visible(point) {
  return point && point.visibility >= .65 && Number.isFinite(point.x + point.y);
}
