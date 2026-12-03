import { estimateMarkerPose } from './spatial-marker.mjs';

const markerText = 'AURAVR-SPATIAL-01';
const scanIntervalMs = 70;
const maximumScanEdge = 600;

export function calibrateMarkerFocal(corners, { width, height, sizeMeters, calibrationMeters }) {
  if (corners?.length !== 4 || !(width > 0 && height > 0 && sizeMeters > 0 && calibrationMeters > 0))
    return null;
  const center = corners.reduce((sum, p) => ({ x: sum.x + p.x / 4, y: sum.y + p.y / 4 }), { x: 0, y: 0 });
  if (Math.abs(center.x - width / 2) > width * 0.17 || Math.abs(center.y - height / 2) > height * 0.17)
    return null;
  const edges = corners.map((p, i) => {
    const next = corners[(i + 1) % 4];
    return { x: next.x - p.x, y: next.y - p.y };
  });
  const lengths = edges.map(edge => Math.hypot(edge.x, edge.y));
  const average = lengths.reduce((sum, value) => sum + value, 0) / 4;
  if (!(average >= 34 && (Math.max(...lengths) - Math.min(...lengths)) / average <= 0.085))
    return null;
  for (let i = 0; i < 4; i++) {
    const a = edges[i], b = edges[(i + 1) % 4];
    if (Math.abs(a.x * b.x + a.y * b.y) / (lengths[i] * lengths[(i + 1) % 4]) > 0.13)
      return null;
  }
  // At a measured distance with the camera square to the marker,
  // its measured edge has width f * physical width / distance.
  const focal = (average / width) * (calibrationMeters / sizeMeters);
  return focal >= 0.22 && focal <= 3.5 ? focal : null;
}

export class SpatialCamera {
  constructor(decode) {
    this.decode = decode;
    this.canvas = null;
    this.context = null;
    this.lastScan = -Infinity;
    this.calibrationKey = '';
    this.calibrationSamples = [];
  }

  sample(image, settings, captureMs) {
    if (!(settings?.sizeMeters > 0) || typeof this.decode !== 'function' || typeof OffscreenCanvas !== 'function') {
      this.calibrationKey = '';
      this.calibrationSamples.length = 0;
      return undefined;
    }
    const { calibrationMeters, focalPerWidth, sizeMeters } = settings;
    if (!(calibrationMeters > 0 || focalPerWidth > 0) || !Number.isFinite(captureMs) ||
        captureMs - this.lastScan < scanIntervalMs) return undefined;
    this.lastScan = captureMs;

    try {
      if (!this.canvas) {
        this.canvas = new OffscreenCanvas(1, 1);
        this.context = this.canvas.getContext('2d', { willReadFrequently: true });
      }
      if (!this.context || !(image.width > 0 && image.height > 0)) return {};
      const scale = Math.min(1, maximumScanEdge / Math.max(image.width, image.height));
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      if (this.canvas.width !== width || this.canvas.height !== height) {
        this.canvas.width = width;
        this.canvas.height = height;
      }
      this.context.drawImage(image, 0, 0, width, height);
      const pixels = this.context.getImageData(0, 0, width, height).data;
      const found = this.decode(pixels, width, height, { inversionAttempts: 'dontInvert' });
      if (found?.data !== markerText) return {};
      const location = found.location;
      const corners = [location.topLeftCorner, location.topRightCorner, location.bottomRightCorner, location.bottomLeftCorner];
      if (calibrationMeters > 0) {
        const key = `${sizeMeters}/${calibrationMeters}/${width}/${height}`;
        if (key !== this.calibrationKey) {
          this.calibrationKey = key;
          this.calibrationSamples.length = 0;
        }
        const estimate = calibrateMarkerFocal(corners, { width, height, calibrationMeters, sizeMeters });
        if (estimate === null) {
          this.calibrationSamples.length = 0;
          return {};
        }
        this.calibrationSamples.push(estimate);
        if (this.calibrationSamples.length < 3) return {};
        const [min, middle, max] = this.calibrationSamples.slice().sort((a, b) => a - b);
        this.calibrationSamples.shift();
        return max - min <= 0.035 * middle ? { horizontalFocal: middle } : {};
      }
      this.calibrationKey = '';
      this.calibrationSamples.length = 0;
      const fx = focalPerWidth * width;
      const fy = fx * (height / image.height) / (width / image.width);
      const pose = estimateMarkerPose(corners, { width, height, sizeMeters, fx, fy });
      return pose ? { pose } : {};
    } catch {
      // A detector/Canvas failure must not disrupt video or hand tracking.
      return {};
    }
  }
}
