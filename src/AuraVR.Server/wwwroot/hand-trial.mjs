import {tr} from './i18n.mjs';
// Times in this diagnostic use the viewer's monotonic clock. Android capture
// timestamps still travel untouched with observations used for spatial poses.
export class HandTrial {
  constructor() {
    this.records = [];
    this.mode = '';
    this.setMode(tr('cámara del visor'));
  }

  setMode(mode) {
    if (this.mode === mode) return;
    if (this.pending) this.finish(tr('interrumpida al cambiar de cámara'));
    this.mode = mode;
    this.resetMetrics();
  }

  resetMetrics() {
    this.frames = this.results = 0;
    this.firstFrame = this.firstResult = null;
    this.maxInterval = this.maxResultGap = this.restarts = 0;
    this.processing = [];
    this.sampleIndex = 0;
    this.confirmed = [0, 0];
    this.frameTime = this.resultTime = -Infinity;
    this.visible = [false, false];
  }

  frame(now) {
    this.firstFrame ??= now;
    if (this.frames) this.maxInterval = Math.max(this.maxInterval, now - this.frameTime);
    this.frames++;
    this.frameTime = now;
  }

  processingP95() {
    const sorted = [...this.processing].sort((a,b) => a-b);
    return sorted.length ? Math.round(sorted[Math.ceil(.95 * sorted.length)-1]) : "—";
  }

  observe(hands, now, processingMs) {
    if (Number.isFinite(processingMs) && processingMs >= 0) {
      this.processing[this.sampleIndex] = processingMs;
      this.sampleIndex = (this.sampleIndex + 1) % 120;
    }
    this.firstResult ??= now;
    hands.forEach((hand, i) => { if (hand) this.confirmed[i]++; });
    if (this.results) this.maxResultGap = Math.max(this.maxResultGap, now-this.resultTime);
    this.results++;
    this.resultTime = now;
    this.visible = hands.map(Boolean);
    this.tick(now);
    const test = this.pending;
    if (!test) return;
    const hand = hands[test.side];
    if (test.kind === 'regreso' && hand)
      this.finish(Math.round(now - test.start) + tr(' ms desde la marca'));
    if (test.kind === 'profundidad' && hand && Number.isFinite(hand.position?.[2]))
      test.depth.push(-100 * hand.position[2]);
  }

  start(kind, side, now) {
    this.tick(now);
    if (this.pending) return tr('Espera a que termine la medición.');
    if (now - this.resultTime > 800) return tr('Activa los mandos y espera a que lleguen resultados.');
    if (kind === 'regreso' && this.visible[side]) return tr('Saca esa mano del encuadre antes de marcar su regreso.');
    if (kind === 'profundidad' && !this.visible[side]) return tr('Coloca esa mano a la vista y mantenla quieta.');
    this.pending = { kind, side, start: now, depth: [] };
    return kind === 'regreso' ? tr('Introduce la mano ahora.') : tr('Mantén la mano quieta durante dos segundos.');
  }

  tick(now) {
    const test = this.pending;
    if (!test) return;
    const elapsed = now - test.start;
    if (test.kind === 'regreso' && elapsed >= 5000) this.finish(tr('sin detección en 5 s'));
    if (test.kind === 'profundidad' && elapsed >= 2000) {
      const z = test.depth;
      this.finish(z.length < 3 ? tr('datos insuficientes (') + z.length + tr(' muestras)') :
        tr('variación ') + (Math.max(...z) - Math.min(...z)).toFixed(1) + ' cm (' + z.length + tr(' muestras)'));
    }
  }

  finish(result) {
    const { kind, side } = this.pending;
    this.records.push([this.mode, side ? tr('derecha') : tr('izquierda'), tr(kind), result].join(' · '));
    if (this.records.length > 100) this.records.shift();
    this.pending = null;
  }
}
