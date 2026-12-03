import { travel } from './hand-identity.mjs';
import { MovingRegions } from './hand-motion-search.mjs';

// A separate image-mode detector keeps cropped coordinates out of the full-frame video tracker.
export function handBounds(points) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const point of points) {
    left = Math.min(left, point.x); right = Math.max(right, point.x);
    top = Math.min(top, point.y); bottom = Math.max(bottom, point.y);
  }
  const palm = [points[0], points[5], points[9], points[13], points[17]];
  return { x: (left + right) / 2, y: (top + bottom) / 2, w: right - left, h: bottom - top,
    palmX: palm.reduce((sum, p) => sum + p.x, 0) / palm.length,
    palmY: palm.reduce((sum, p) => sum + p.y, 0) / palm.length };
}

function sameHand(a, b, w, h) {
  const span = Math.min(Math.max(a.w * w, a.h * h), Math.max(b.w * w, b.h * h));
  return Math.hypot((a.palmX - b.palmX) * w, (a.palmY - b.palmY) * h) < Math.max(12, span * 0.46);
}

function scanTile(tile, side, portrait) {
  const centerFirst = [0.5, 0, 1];
  if (portrait) {
    if (!side) return [tile % 2, centerFirst[Math.floor(tile / 2)]];
    const opposite = side > 0 ? 1 : 0;
    return [tile < 3 ? opposite : 1 - opposite, centerFirst[tile % 3]];
  }
  if (!side) return [[0.5, 1, 0][tile % 3], Math.floor(tile / 3)];
  const col = Math.floor(tile / 2) / 2;
  return [side > 0 ? 1 - col : col, tile % 2];
}

export class HandSearch {
  constructor(createDetector) {
    this.createDetector = createDetector;
    this.detector = null;
    this.loading = null;
    this.nextScan = 0;
    this.tile = 0;
    this.fineTile = 0;
    this.scans = 0;
    this.entryProbe = 0;
    this.searchSide = 0;
    this.scanAnchor = null;
    this.retryAfter = [0, 0];
    this.failedTrack = [null, null];
    this.motion = new MovingRegions();
    this.motionFrame = 0;
    this.retryLoadAt = 0;
  }

  warmup() {
    if (this.detector || this.loading || performance.now() < this.retryLoadAt) return;
    this.loading = this.createDetector().then(detector => { this.detector = detector; })
      .catch(error => this.resetDetector(error)).finally(() => { this.loading = null; });
  }

  resetDetector(error) {
    this.retryLoadAt = performance.now() + 2500;
    try { this.detector?.close(); } catch {}
    this.detector = null;
    console.warn('AuraVR: se reintentará la búsqueda regional.', error);
  }

  async recover(result, image, time, tracks, deadline) {
    let hints = [];
    try { hints = this.motion?.observe(image, time, result.landmarks.length < 2) ?? []; }
    catch { this.motion = null; } // Some browsers cannot read the thumbnail back.
    if (result.landmarks.length >= 2) return;
    const w = image.width, h = image.height;
    const boxes = result.landmarks.map(handBounds);
    if (boxes.length === 1) {
      const palm = boxes[0];
      if (!this.scanAnchor || Math.hypot(palm.palmX - this.scanAnchor.palmX,
          (palm.palmY - this.scanAnchor.palmY) * h / w) > 0.17) {
        this.scanAnchor = palm;
        this.tile = 0;
        this.entryProbe = 0;
        this.nextScan = time;
      }
    } else {
      this.scanAnchor = null;
    }
    const recent = tracks.map((track, side) => ({ track, side })).filter(({track}) =>
      track.bounds && time - track.seenAt < 650);
    // One full-frame palm can account for only one track, even as the wrists cross.
    let visible = null, closest = Infinity;
    if (boxes.length) {
      for (const entry of recent) {
        const b = entry.track.bounds;
        const motion = travel(entry.track, time - entry.track.seenAt);
        const predicted = { ...b, palmX: b.palmX + motion.x, palmY: b.palmY + motion.y };
        const gap = Math.hypot((predicted.palmX - boxes[0].palmX) * w, (predicted.palmY - boxes[0].palmY) * h);
        if (gap < closest && sameHand(predicted, boxes[0], w, h)) {
          closest = gap;
          visible = entry;
        }
      }
    }
    const missing = recent.filter(entry => entry !== visible && time >= this.retryAfter[entry.side]);
    if (!this.detector) { this.warmup(); return; }
    if (!missing.length && !hints.length && time < this.nextScan) return;
    const shortEdge = Math.min(w, h);
    let attempts = 0;
    const outOfTime = () => attempts >= 3 || (attempts > 0 && performance.now() >= deadline);
    const search = async (x, y, extent) => {
      attempts++;
      const size = Math.round(Math.min(shortEdge, extent));
      const left = Math.max(0, Math.min(w - size, Math.round(x * w - size / 2)));
      const top = Math.max(0, Math.min(h - size, Math.round(y * h - size / 2)));
      const crop = await createImageBitmap(image, left, top, size, size);
      try {
        const before = boxes.length;
        const found = this.detector.detect(crop);
        for (let i = 0; i < found.landmarks.length && boxes.length < 2; i++) {
          const points = found.landmarks[i].map(p => ({ x: (left + p.x * size) / w,
            y: (top + p.y * size) / h, z: p.z * size / w }));
          const box = handBounds(points);
          if (boxes.some(other => sameHand(box, other, w, h))) continue;
          result.landmarks.push(points);
          result.worldLandmarks.push(found.worldLandmarks[i]);
          result.handedness.push(found.handedness[i]);
          boxes.push(box);
        }
        return boxes.length > before;
      } finally { crop.close(); }
    };
    let motionAttempts = 0;
    // A sharp reversal can put the palm outside its predicted crop in a single frame.
    // Regular sweeps still run in busy scenes where movement belongs to something else.
    if (++this.motionFrame % 4 !== 0) for (const hint of hints) {
      if (boxes.some(b => Math.abs(hint.x-b.x) < b.w*.65 && Math.abs(hint.y-b.y) < b.h*.65)) continue;
      await search(hint.x, hint.y, shortEdge * .42);
      if (boxes.length === 2 || outOfTime()) return;
      if (++motionAttempts === 2) break;
    }
    for (const {track, side} of missing) {
      if (motionAttempts >= 2) break;
      if (boxes.length >= 2 || outOfTime()) return;
      const b = track.bounds;
      const age = time - track.seenAt;
      const motion = travel(track, age);
      const span = Math.max(b.w * w, b.h * h);
      const retry = this.failedTrack[side] === track.seenAt;
      const padding = Math.min(0.22 * shortEdge, age * shortEdge * 0.00020 +
        Math.hypot(motion.x*w,motion.y*h) * 1.1);
      // Keep a small, distant palm large in the crop. Widen the next attempt after a miss.
      const size = Math.max(shortEdge * 0.19, span * 2.2) + padding;
      // On a longer loss, alternate the last observed position with the motion prediction.
      const lead = age > 140 && retry ? 0 : 1;
      const found = await search(b.x + lead * motion.x, b.y + lead * motion.y, size * (retry ? 1.32 : 1));
      this.failedTrack[side] = found || retry ? null : track.seenAt;
      this.retryAfter[side] = found ? 0 : time + (age < 450 ? 30 : 65);
    }
    if (boxes.length >= 2 || outOfTime() || time < this.nextScan || missing.length >= 2) return;
    let side = 0;
    if (boxes.length) {
      const x = boxes[0].palmX;
      side = x < 0.44 ? 1 : x > 0.56 ? -1 : this.searchSide || 1;
    }
    if (side !== this.searchSide) {
      this.tile = 0;
      this.entryProbe = 0;
      this.searchSide = side;
    }
    this.nextScan = time + (boxes.length ? 160 : 40);
    // Probe where arms normally enter the image before sweeping the whole field.
    // If a palm is already visible, start across from it at a similar height.
    if (this.entryProbe < (boxes.length ? 1 : 2)) {
      const x = boxes.length ? 1 - boxes[0].palmX : this.entryProbe === 0 ? 0.25 : 0.75;
      const y = boxes.length ? boxes[0].palmY : 0.55;
      this.entryProbe++;
      await search(x, y, shortEdge * 0.55);
      return;
    }
    let size, column, row;
    if (++this.scans % 3 === 0) {
      // A second magnification covers hands that are too small for the broad search.
      size = shortEdge * 0.42;
      const cols = Math.max(2, Math.ceil(w / (size * 0.8)));
      const rows = Math.max(2, Math.ceil(h / (size * 0.8)));
      const cell = this.fineTile++ % (cols * rows);
      const col = cell % cols;
      const fromLeft = col % 2 === 0 ? Math.floor(col / 2) : cols - 1 - Math.floor(col / 2);
      column = (side > 0 ? cols - 1 - fromLeft : fromLeft) / (cols - 1);
      row = ((Math.floor(rows / 2) + Math.floor(cell / cols)) % rows) / (rows - 1);
    } else {
      size = Math.min(shortEdge, Math.max(shortEdge * 0.69, Math.max(w, h) / 2.65));
      [column, row] = scanTile(this.tile, side, h > w);
      this.tile = (this.tile + 1) % 6;
    }
    await search((size / 2 + column * (w - size)) / w, (size / 2 + row * (h - size)) / h, size);
  }
}
