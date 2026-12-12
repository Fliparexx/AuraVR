// Midpoints are invariant to a left/right label swap during a turn.
export function projectTorso(points, world, aspect) {
  const [a, b, c, d] = [11, 12, 23, 24].map(i => points?.[i]);
  if (![a, b, c, d].every(p => p && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1)) return null;
  // A side view often hides one shoulder and hip.
  if (!(Math.max(a.visibility, b.visibility) >= .65 && Math.max(c.visibility, d.visibility) >= .6)) return null;
  if (![11,12,23,24].every(index => world?.[index])) return null;
  const shoulderX = (a.x + b.x) / 2;
  const shoulderY = (a.y + b.y) / 2;
  const dx = (shoulderX - (c.x + d.x) / 2) * aspect;
  const dy = (c.y + d.y) / 2 - shoulderY;
  if (dy < .085) return null;

  // World landmarks provide relative torso tilt, not camera distance.
  const axis = key => (world[11][key] + world[12][key] - world[23][key] - world[24][key]) / 2;
  const plane = Math.hypot(axis('x'), axis('y'));
  const cosine = plane / Math.hypot(plane, axis('z'));
  if (!(cosine >= .65)) return null;
  const scale = Math.hypot(dx, dy) / cosine;
  if (!(scale >= .085 && scale <= 1.3)) return null;
  return {Right:(.5 - shoulderX) * aspect, Up:.5 - shoulderY, Scale:scale};
}

export function stableReference(samples) {
  if (samples.length < 10) return null;
  const result = {};
  for (const key of ['Right', 'Up', 'Scale']) {
    const values = samples.map(s => s[key]).sort((a,b) => a-b);
    const median = values[Math.floor(values.length/2)];
    if (values.at(-2) - values[1] > (key === 'Scale' ? median * .09 : .035)) return null;
    result[key] = median;
  }
  return result;
}
