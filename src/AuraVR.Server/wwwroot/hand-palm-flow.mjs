const imageEdge = 288;
const maxAgeMs = 220;
const anchorPoints = [0, 5, 9, 13, 17];

function distanceSquared(a, b) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

function fits(frame, x, y, radius) {
  return x >= radius && y >= radius && x < frame.width - radius && y < frame.height - radius;
}

function readPatch(frame, x, y, radius, step) {
  const side = Math.floor(2 * radius / step) + 1;
  const values = new Float32Array(side * side);
  let sum = 0, square = 0, i = 0;
  for (let row = y - radius; row <= y + radius; row += step) {
    for (let col = x - radius; col <= x + radius; col += step) {
      const value = frame.pixels[row * frame.width + col];
      sum += value;
      square += value * value;
      values[i++] = value;
    }
  }
  const average = sum / values.length;
  const variance = square - sum * average;
  if (variance < values.length * 36) return null;
  for (i = 0; i < values.length; i++) values[i] -= average;
  return { values, variance, step };
}

function similarity(frame, patch, x, y, radius) {
  if (!fits(frame, x, y, radius)) return -1;
  const { pixels, width } = frame;
  const { values, variance, step } = patch;
  let sum = 0, square = 0, product = 0, i = 0;
  for (let row = y - radius; row <= y + radius; row += step) {
    for (let col = x - radius; col <= x + radius; col += step) {
      const value = pixels[row * width + col];
      sum += value;
      square += value * value;
      product += values[i++] * value;
    }
  }
  const currentVariance = square - sum * sum / values.length;
  return currentVariance < Math.max(values.length * 25, variance * 0.14) ? -1 :
    product / Math.sqrt(variance * currentVariance);
}

function matchAnchor(frame, anchor, predicted, distance) {
  const { x, y, radius, coarse, detail } = anchor;
  const best = [];
  // Try each integer shift at low sample density. This preserves thin features
  // that could otherwise fall between the positions of a coarse offset grid.
  for (let dy = predicted.y - distance; dy <= predicted.y + distance; dy++) {
    for (let dx = predicted.x - distance; dx <= predicted.x + distance; dx++) {
      const score = similarity(frame, coarse, x + dx, y + dy, radius);
      if (score < 0.56 || (best.length === 4 && score <= best[3].score)) continue;
      const candidate = { x: dx, y: dy, score };
      const nearby = best.findIndex(item => distanceSquared(item, candidate) < 9);
      if (nearby >= 0) {
        if (best[nearby].score >= score) continue;
        best.splice(nearby, 1);
      }
      best.push(candidate);
      best.sort((a, b) => b.score - a.score);
      if (best.length > 4) best.pop();
    }
  }
  const peaks = best.map(candidate => {
    let peak = null;
    for (let dy = candidate.y - 1; dy <= candidate.y + 1; dy++) {
      for (let dx = candidate.x - 1; dx <= candidate.x + 1; dx++) {
        const score = similarity(frame, detail, x + dx, y + dy, radius);
        if (peak === null || score > peak.score) peak = { x: dx, y: dy, score };
      }
    }
    return peak;
  }).sort((a, b) => b.score - a.score);
  const winner = peaks[0];
  if (!winner || winner.score < 0.79 ||
      peaks.some(other => distanceSquared(winner, other) > 4 && winner.score - other.score < 0.09)) return null;
  return winner;
}

export class PalmFlow {
  constructor() {
    this.canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : null;
    this.context = this.canvas?.getContext('2d', { willReadFrequently: true });
    this.references = new Map();
    this.frame = null;
    this.luma = null;
  }

  reset() {
    this.references.clear();
    this.frame = null;
  }

  observe(image) {
    if (!this.context) return false;
    const scale = Math.min(1, imageEdge / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.luma = new Uint8Array(width * height);
    }
    if (!this.luma) this.luma = new Uint8Array(width * height);
    let rgba;
    try {
      this.context.drawImage(image, 0, 0, width, height);
      rgba = this.context.getImageData(0, 0, width, height).data;
    } catch {
      this.reset();
      return false;
    }
    for (let i = 0; i < this.luma.length; i++) {
      const p = i * 4;
      this.luma[i] = (rgba[p] + 2 * rgba[p + 1] + rgba[p + 2]) >> 2;
    }
    this.observeLuma(width, height, this.luma);
    return true;
  }

  observeLuma(width, height, pixels) {
    if (this.frame && (this.frame.width !== width || this.frame.height !== height)) this.references.clear();
    this.frame = { width, height, pixels };
  }

  remember(trackId, landmarks, time) {
    const frame = this.frame;
    if (!frame) return;
    this.references.delete(trackId);
    const points = anchorPoints.map(index => ({
      x: Math.round(landmarks[index].x * frame.width), y: Math.round(landmarks[index].y * frame.height)
    }));
    const span = Math.sqrt(distanceSquared(points[0], points[2]));
    const radius = Math.max(3, Math.min(6, Math.round(span * 0.21)));
    const anchors = [];
    for (const point of points) {
      const { x, y } = point;
      if (!fits(frame, x, y, radius) || anchors.some(anchor => distanceSquared(anchor, point) < (radius * 1.5) ** 2))
        continue;
      const detail = readPatch(frame, x, y, radius, 1);
      const coarse = detail && readPatch(frame, x, y, radius, 2);
      if (coarse) anchors.push({ ...point, radius, detail, coarse });
    }
    if (anchors.length < 2) return;
    this.references.set(trackId, { anchors, time });
    if (this.references.size > 2) this.references.delete(this.references.keys().next().value);
  }

  estimate(trackId, time, prediction) {
    const source = this.references.get(trackId);
    if (!source || !this.frame || time <= source.time || time - source.time > maxAgeMs) return null;
    const { width, height } = this.frame;
    const edge = Math.max(width, height);
    const distance = Math.round(edge * Math.min(0.067, 0.022 + (time - source.time) * 0.00024));
    const predicted = {
      x: Math.round(Math.max(-0.13, Math.min(0.13, prediction?.x || 0)) * width),
      y: Math.round(Math.max(-0.13, Math.min(0.13, prediction?.y || 0)) * height)
    };
    const matches = source.anchors.map(anchor => matchAnchor(this.frame, anchor, predicted, distance)).filter(Boolean);
    const minMatches = Math.max(2, Math.ceil(source.anchors.length * 0.6));
    let consensus = [];
    // Agreement between separately textured points distinguishes a palm shift
    // from a single finger flexing or the background appearing through the gap.
    for (const match of matches) {
      const group = matches.filter(other => distanceSquared(other, match) <= 5);
      if (group.length > consensus.length) consensus = group;
    }
    if (consensus.length < minMatches) return null;
    let dx = 0, dy = 0, weight = 0;
    for (const match of consensus) {
      dx += match.x * match.score;
      dy += match.y * match.score;
      weight += match.score;
    }
    const confidence = weight / consensus.length;
    if (confidence < (consensus.length === 2 ? 0.89 : 0.82) ||
        Math.hypot(dx / weight, dy / weight) > edge * 0.18) return null;
    return { x: dx / (width * weight), y: dy / (height * weight), confidence, referenceTime: source.time };
  }
}
