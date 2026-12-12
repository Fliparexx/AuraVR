import { travel } from './hand-identity.mjs?v=3';
import { MovingRegions } from './hand-motion-search.mjs?v=2';
import { discardInvalidObservations } from './hand-observation.mjs';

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

// A tight crop can mistake fingers of an already detected palm for a whole second hand.
export function nestedHand(first, second, a, b, w, h) {
  const overlap = (u, du, v, dv) =>
    Math.max(0, Math.min(u+du/2,v+dv/2) - Math.max(u-du/2,v-dv/2));
  const area = overlap(a.x,a.w,b.x,b.w) * overlap(a.y,a.h,b.y,b.h);
  if (area < .62*Math.min(a.w*a.h,b.w*b.h)) return false;
  const spanA = Math.max(a.w*w,a.h*h), spanB = Math.max(b.w*w,b.h*h);
  if (Math.min(spanA,spanB) > .78*Math.max(spanA,spanB)) return false;
  const axis = points => [(points[9].x-points[0].x)*w, (points[9].y-points[0].y)*h];
  const [ax,ay] = axis(first), [bx,by] = axis(second);
  if (ax*bx+ay*by < .76*Math.hypot(ax,ay)*Math.hypot(bx,by)) return false;
  const [small,big] = spanA < spanB ? [first,second] : [second,first];
  return big.some(p => Math.hypot((p.x-small[0].x)*w,(p.y-small[0].y)*h) < .18*Math.max(spanA,spanB));
}

function relativeSpan(box, aspect) {
  return Math.max(box.w * aspect, box.h) / Math.min(aspect, 1);
}

function canUseTightCrop(track, aspect) {
  return relativeSpan(track.bounds, aspect) < 0.18 && Math.hypot(track.vx, track.vy / aspect) < 0.00095;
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
    this.nextProbe = 0;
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
    this.lastFullFrame = -Infinity;
    this.nextSoloDiscovery = -Infinity;
    this.lastSoloDiscovery = -Infinity;
    this.soloDiscoveryRounds = 0;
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

  useTrackedCrops(tracks, time, aspect, allowSolo = false) {
    // Give the full-frame detector regular chances to find a hand that moved
    // outside its crop. Use the magnified crops between those passes.
    const recent = tracks.filter(track => track.bounds && time - track.seenAt < 175);
    return this.detector && recent.length >= (allowSolo ? 1 : 2) && time - this.lastFullFrame < (recent.length === 1 ? 100 : 210) &&
      recent.every(track => canUseTightCrop(track, aspect) && this.failedTrack[tracks.indexOf(track)] !== track.seenAt);
  }

  async recover(result, image, time, tracks, primaryMs, trackedCrops, imageMotion, arms) {
    if (!trackedCrops) this.lastFullFrame = time;
    if (result.landmarks.length >= 2) return;
    const startedAt = performance.now();
    const w = image.width, h = image.height;
    const boxes = result.landmarks.map(handBounds);
    if (boxes.length === 1) {
      const palm = boxes[0];
      if (!this.scanAnchor || Math.hypot(palm.palmX - this.scanAnchor.palmX,
          (palm.palmY - this.scanAnchor.palmY) * h / w) > 0.17) {
        this.scanAnchor = palm;
        this.nextScan = time;
      }
    } else {
      this.scanAnchor = null;
    }
    const recent = tracks.map((track, side) => {
      const shift = imageMotion.get(track.id);
      return { track, side, shift: shift?.referenceTime === track.seenAt ? shift : null };
    }).filter(({track}) => track.bounds && (time-track.seenAt < 650 ||
      (boxes.length === 1 && time-track.seenAt < 1400 && Math.floor(time/100) % 3 === 0)));
    const searchingForSecond = boxes.length === 1 && recent.length < 2;
    let hints = [];
    try { hints = this.motion?.observe(image, time) ?? []; }
    catch { this.motion = null; } // Some browsers cannot read the thumbnail back.
    const freshArm = arms?.hints?.length && arms.time !== this.lastArmProbe && time >= arms.time && time-arms.time <= 220;
    const incomingMotion = searchingForSecond && time - this.lastSoloDiscovery >= 105 && hints.find(hint =>
      hint.score > 3600 && Math.hypot(hint.x - boxes[0].palmX, (hint.y - boxes[0].palmY) * h / w) >
        Math.max(0.14, 1.3 * Math.max(boxes[0].w, boxes[0].h * h / w)));
    if (searchingForSecond && !incomingMotion && !freshArm && time < this.nextSoloDiscovery) return;
    // One full-frame palm can account for only one track, even as the wrists cross.
    let visible = null, closest = Infinity;
    if (boxes.length) {
      for (const entry of recent) {
        const b = entry.track.bounds;
        const motion = entry.shift ?? travel(entry.track, time - entry.track.seenAt);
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
    // A lone, established hand should not pay for a second detector every frame.
    // If a known hand drops out, search immediately so its controls stay responsive.
    if (!searchingForSecond && !missing.length && time < this.nextProbe) return;
    if (!searchingForSecond && !missing.length && !freshArm && !hints.length && time < this.nextScan) return;
    const shortEdge = Math.min(w, h);
    let attempts = 0;
    // Two distant palms may both need a crop. Reserve a third attempt for
    // full-frame misses while there is still time in the current frame budget.
    const maxAttempts = trackedCrops ? 2 : boxes.length ? 1 : 3;
    const aspect = w / h;
    const nearHandVisible = boxes.length === 1 && relativeSpan(boxes[0], aspect) > 0.13;
    const outOfTime = () => attempts >= maxAttempts ||
      (attempts > 0 && primaryMs + performance.now() - startedAt >= 140);
    const appendHands = (found, project) => {
      for (let i = 0; i < found.landmarks.length && boxes.length < 2; i++) {
        const points = project ? found.landmarks[i].map(project) : found.landmarks[i];
        const box = handBounds(points);
        if (boxes.some((other, j) => sameHand(box, other, w, h) ||
            nestedHand(result.landmarks[j], points, other, box, w, h))) continue;
        result.landmarks.push(points);
        result.worldLandmarks.push(found.worldLandmarks[i]);
        result.handedness.push(found.handedness[i]);
        boxes.push(box);
      }
    };
    if (searchingForSecond) {
      this.lastSoloDiscovery = time;
      // VIDEO mode already searches the full image for two palms. Spend this pass on a crop.
      this.nextSoloDiscovery = time + 105;
      this.soloDiscoveryRounds++;
    }
    const search = async (x, y, extent) => {
      attempts++;
      const size = Math.round(Math.min(shortEdge, extent));
      const left = Math.max(0, Math.min(w - size, Math.round(x * w - size / 2)));
      const top = Math.max(0, Math.min(h - size, Math.round(y * h - size / 2)));
      const crop = await createImageBitmap(image, left, top, size, size);
      try {
        const before = boxes.length;
        const found = discardInvalidObservations(this.detector.detect(crop), 1);
        appendHands(found, p => ({ x: (left + p.x * size) / w, y: (top + p.y * size) / h, z: p.z * size / w }));
        return boxes.length > before;
      } finally {
        crop.close();
        this.nextProbe = time + (result.landmarks.length ? 92 : 0);
      }
    };
    if (freshArm) {
      const unseen = arms.hints.filter(hint => !boxes.some(box =>
        Math.hypot((box.palmX-hint.x)*w, (box.palmY-hint.y)*h) < Math.max(box.w*w, box.h*h)));
      if (unseen.length) {
        this.lastArmProbe = arms.time;
        this.armRound = (this.armRound ?? 0) + 1;
        const hint = unseen[this.armRound % unseen.length];
        await search(hint.x, hint.y, hint.extent * h);
        if (boxes.length === 2 || outOfTime()) return;
      }
    }
    if (incomingMotion && this.soloDiscoveryRounds % 4 !== 0) {
      await search(incomingMotion.x, incomingMotion.y, shortEdge * 0.43);
      return;
    }
    const preferred = missing.filter(({track, side, shift}) => (shift || canUseTightCrop(track, aspect)) &&
      this.failedTrack[side] !== track.seenAt);
    for (const {track, side, shift} of preferred) {
      if (boxes.length === 2 || outOfTime()) return;
      const b = track.bounds;
      const span = relativeSpan(b, aspect) * shortEdge;
      const age = time - track.seenAt;
      const motion = shift ?? travel(track, age);
      const x = b.x + motion.x, y = b.y + motion.y;
      // Nearby moving detail can correct a stale prediction. Keep the crop tight
      // so a palm at arm's length occupies enough of the detector's input.
      const hint = !shift && hints.find(p => Math.hypot((p.x - x) * w, (p.y - y) * h)
        < Math.max(shortEdge * 0.07, span * 1.1) &&
        boxes.every(other => Math.abs(p.x - other.x) > other.w * .65 || Math.abs(p.y - other.y) > other.h * .65));
      const padding = shift ? shortEdge * 0.025 :
        Math.min(shortEdge * 0.08, Math.hypot(motion.x * w, motion.y * h) * 0.60);
      const extent = Math.max(shortEdge * 0.14, span * 2.5) + padding;
      const found = await search(hint ? (hint.x + x) / 2 : x, hint ? (hint.y + y) / 2 : y, extent);
      this.failedTrack[side] = found ? null : track.seenAt;
      this.retryAfter[side] = found ? 0 : time + 32;
    }
    if (trackedCrops || boxes.length === 2 || outOfTime()) return;
    let motionAttempts = 0;
    // A sharp reversal can put the palm outside its predicted crop in a single frame.
    // Regular sweeps still run in busy scenes where movement belongs to something else.
    if (++this.motionFrame % 4 !== 0) for (const hint of hints) {
      if (boxes.some(b => Math.abs(hint.x-b.x) < b.w*.65 && Math.abs(hint.y-b.y) < b.h*.65)) continue;
      await search(hint.x, hint.y, shortEdge * (nearHandVisible ? 0.34 : 0.42));
      if (boxes.length === 2 || outOfTime()) return;
      if (++motionAttempts === 2) break;
    }
    for (const {track, side} of missing) {
      if (preferred.some(entry => entry.side === side)) continue;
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
      const lead = retry ? 0 : 1;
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
    // Keep the sweep direction stable for a complete pass when the visible palm crosses center.
    if (this.tile === 0 && this.scans % 2 === 0) this.searchSide = side;
    side = this.searchSide;
    this.nextScan = time + (boxes.length ? 160 : 40);
    // Probe where arms normally enter the image before sweeping the whole field.
    // If a palm is already visible, start across from it at a similar height.
    if (this.entryProbe < (boxes.length ? 1 : 2)) {
      const opposite = boxes.length ? 1 - boxes[0].palmX : this.entryProbe === 0 ? 0.25 : 0.75;
      const x = nearHandVisible ? Math.min(0.87, Math.max(0.13, 0.5 + (opposite - 0.5) * 1.3)) : opposite;
      const y = boxes.length ? boxes[0].palmY : 0.55;
      this.entryProbe++;
      await search(x, y, shortEdge * 0.40);
      return;
    }
    let size, column, row;
    if (++this.scans % 2 === 0) {
      // A second magnification covers hands that are too small for the broad search.
      size = shortEdge * 0.32;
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
