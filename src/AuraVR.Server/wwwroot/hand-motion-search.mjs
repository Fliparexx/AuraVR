// Frame differences only guide where to run the hand detector. They never produce a pose.
export class MovingRegions {
  constructor() {
    this.canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : null;
    this.ctx = this.canvas?.getContext('2d', { willReadFrequently: true });
    this.lastTime = -Infinity;
    this.count = 0;
  }

  observe(image, time, needed) {
    if (!this.ctx) return [];
    const w = 80, h = Math.min(100, Math.max(24, Math.round(w * image.height / image.width)));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
      this.frames = Array.from({length: 3}, () => new Uint8Array(w*h));
      this.integral = new Float32Array((w+1)*(h+1));
      this.count = 0;
    }
    if (time - this.lastTime > 350) this.count = 0;
    this.lastTime = time;
    const [current, last, older] = this.frames;
    this.ctx.drawImage(image, 0, 0, w, h);
    const rgba = this.ctx.getImageData(0, 0, w, h).data;
    for (let i=0; i<current.length; i++)
      current[i] = (rgba[4*i] + 2*rgba[4*i+1] + rgba[4*i+2]) >> 2;
    this.frames = [older, current, last];
    if (++this.count < 3 || !needed) return [];

    const sums = this.integral, stride = w + 1;
    let changed = 0;
    for (let y=0; y<h; y++) {
      let row = 0;
      for (let x=0; x<w; x++) {
        const i = y*w+x;
        const delta = Math.min(Math.abs(current[i]-last[i]), Math.abs(current[i]-older[i]));
        if (delta > 14) {
          changed++;
          const edge = Math.abs(current[i]-current[x ? i-1 : i]) + Math.abs(current[i]-current[y ? i-w : i]);
          row += Math.min(delta, 96) * Math.min(edge, 56);
        }
        sums[(y+1)*stride+x+1] = row + sums[y*stride+x+1];
      }
    }
    if (changed < 3 || changed > w*h*.40) return [];
    const peaks = [];
    for (let y=3; y<h-2; y+=3) for (let x=3; x<w-2; x+=3) {
      const score = sums[(y+3)*stride+x+3] - sums[(y-3)*stride+x+3]
        - sums[(y+3)*stride+x-3] + sums[(y-3)*stride+x-3];
      if (score > 1500) peaks.push({ x:x/w, y:y/h, score });
    }
    peaks.sort((a,b) => b.score-a.score);
    const selected = [];
    for (const peak of peaks) {
      if (selected.every(p => Math.hypot((p.x-peak.x)*w,(p.y-peak.y)*h) > 11))
        selected.push(peak);
      if (selected.length === 3) break;
    }
    return selected;
  }
}
