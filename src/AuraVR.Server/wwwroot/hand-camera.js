'use strict';

class AuraHandCamera {
  constructor(onHands, onStatus, onLens = () => {}) {
    this.onHands = onHands;
    this.onStatus = onStatus;
    this.session = null;
    this.swapHands = false;
    this.lensMode = 'auto';
    this.wideFov = 120;
    this.onLens = onLens;
  }

  get active() { return this.session !== null; }

  async openLens(session) {
    const media = navigator.mediaDevices;
    const mode = this.lensMode;
    const wideLabel = /ultra[\s_-]*(?:wide|gran|angular|weit)|super[\s_-]*wide|0[.,][5-8]\s*[x×]/i;
    const frontLabel = /front|frontal|selfie|user.facing/i;
    const open = async (deviceId) => {
      const video = { facingMode: { exact: 'environment' }, width: { ideal: 1280 },
        aspectRatio: { ideal: 4/3 }, resizeMode: { ideal: 'none' }, frameRate: { ideal: 60, max: 60 } };
      if (deviceId) video.deviceId = { exact: deviceId };
      const stream = await media.getUserMedia({ audio: false, video });
      if (this.session !== session || session.recovering) {
        stream.getTracks().forEach(track => track.stop());
        return false;
      }
      session.stream = stream;
      return true;
    };
    if (!await open()) return false;
    // Labels and device IDs may only become available after the user grants camera access.
    let devices = [];
    try { devices = (await media.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId && !frontLabel.test(d.label)); }
    catch { /* A browser can grant capture without exposing its other lenses. */ }
    if (this.session !== session || session.recovering) return false;
    let track = session.stream.getVideoTracks()[0];
    const defaultId = track.getSettings().deviceId;
    let message = 'Cámara trasera predeterminada.';
    let wide = false;
    if (mode !== 'standard') {
      const manual = mode.startsWith('device:');
      const target = manual ? devices.find(d => d.deviceId === mode.slice(7)) : devices.find(d => wideLabel.test(d.label));
      if (target && target.deviceId !== track.getSettings().deviceId) {
        session.stream.getTracks().forEach(t => t.stop());
        session.stream = null;
        try { if (!await open(target.deviceId)) return false; }
        catch {
          if (this.session !== session || session.recovering) return false;
          if (!await open()) return false;
        }
        track = session.stream.getVideoTracks()[0];
      }
      if (target && track.getSettings().deviceId === target.deviceId) {
        wide = !manual || wideLabel.test(track.label) || target.deviceId !== defaultId;
        message = (manual ? 'Lente seleccionada: ' : 'Ultra gran angular: ') + (target.label || 'cámara trasera');
      } else if (!manual && wideLabel.test(track.label)) {
        wide = true;
        message = 'Ultra gran angular: ' + track.label;
      } else {
        message = 'Trasera normal activa. Puedes elegir otra lente en la lista si el móvil la expone.';
        const minZoom = track.getCapabilities?.().zoom?.min;
        if (!manual && minZoom > 0 && minZoom < 1) {
          try {
            await track.applyConstraints({ advanced: [{ zoom: minZoom }] });
            const actualZoom = track.getSettings().zoom;
            if (actualZoom > 0 && actualZoom < 1) {
              wide = true;
              message = 'Cámara trasera a ' + actualZoom + '×.';
            }
          } catch { /* Keep the working rear lens when optical zoom is unavailable. */ }
        }
      }
    }
    if (this.session !== session || session.recovering) return false;
    session.wide = wide;
    this.onLens(devices, message);
    return true;
  }

  async start() {
    if (this.active) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia ||
        typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') {
      this.onStatus('idle', 'Abre el visor desde un enlace HTTPS de confianza o por USB ADB en un navegador compatible.');
      return;
    }
    await this.openSession(0);
  }

  async openSession(failures) {
    const camera = document.createElement('video');
    camera.playsInline = true;
    camera.muted = true;
    const session = { camera, worker: null, stream: null, timer: null, reading: false, mediaTime: -1,
      lastCapture: -Infinity, minInterval: 1000 / 30, deadline: null, failures, recovering: false,
      maxEdge: 1280, slowFrames: 0, fastFrames: 0 };
    this.session = session;
    this.onStatus('loading', failures ? 'Recuperando la cámara trasera…' : 'Permite el acceso a la cámara trasera.');
    try {
      if (failures) this.arm(session, 12000);
      if (!await this.openLens(session) || this.session !== session) return;
      if (session.recovering) { session.stream?.getTracks().forEach(t => t.stop()); return; }
      const stream = session.stream;
      const rate = stream.getVideoTracks()[0]?.getSettings?.().frameRate;
      if (rate > 0) session.minInterval = 1000 / Math.min(rate, 60);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        this.recover(session);
      });
      camera.srcObject = stream;
      this.arm(session, 6000);
      await camera.play();
      if (this.session !== session || session.recovering) return;
      this.onStatus('loading', 'Cargando el seguimiento de manos…');
      this.arm(session, 25000);
      session.worker = new Worker('/hand-camera-worker.js?v=8');
      session.worker.onmessage = ({ data }) => {
        if (this.session !== session || session.recovering) return;
        if (data.type === 'ready') {
          clearTimeout(session.deadline);
          session.lastMediaAt = performance.now();
          this.onStatus('active', 'Coloca las manos delante de la cámara.');
          // The hidden camera can keep playing after compositor callbacks stop.
          // Read only new video frames and keep at most one inference in flight.
          void this.capture(session);
        } else if (data.type === 'hands') {
          clearTimeout(session.deadline);
          session.failures = 0;
          session.reading = false;
          const delay = performance.now() - data.capturedAt;
          session.slowFrames = delay > 200 ? session.slowFrames + 1 : 0;
          session.fastFrames = delay < 80 ? session.fastFrames + 1 : 0;
          if (session.slowFrames >= 3 || session.fastFrames >= 90) {
            session.maxEdge = session.slowFrames >= 3 ? Math.max(640, session.maxEdge - 320) :
              Math.min(1280, session.maxEdge + 320);
            session.slowFrames = session.fastFrames = 0;
          }
          this.onHands(data.hands, data.capturedAt);
          void this.capture(session);
        } else if (data.type === 'error') {
          console.warn('AuraVR manos:', data.message);
          this.recover(session);
        }
      };
      session.worker.onerror = session.worker.onmessageerror = () => this.recover(session);
      session.worker.postMessage({ type: 'start' });
    } catch (error) {
      if (this.session !== session || session.recovering) return;
      console.warn('AuraVR cámara:', error);
      if (error.name === 'NotAllowedError' || error.name === 'SecurityError')
        this.stop('Permite el uso de la cámara en los ajustes del navegador.');
      else if (!failures && (error.name === 'NotFoundError' || error.name === 'OverconstrainedError'))
        this.stop('No se encontró una cámara trasera compatible.');
      else this.recover(session);
    }
  }

  arm(session, ms) {
    clearTimeout(session.deadline);
    session.deadline = setTimeout(() => this.recover(session), ms);
  }

  recover(session) {
    if (this.session !== session || session.recovering) return;
    session.recovering = true;
    this.release(session);
    this.onHands([null, null], performance.now());
    this.onStatus('loading', 'Recuperando el seguimiento de manos…');
    session.timer = setTimeout(() => {
      if (this.session === session) void this.openSession(session.failures + 1);
    }, Math.min(4000, 250 * 2 ** Math.min(session.failures, 4)));
  }

  async capture(session) {
    const { camera } = session;
    const capturedAt = performance.now();
    if (this.session !== session || session.reading || session.recovering) return;
    const remaining = session.minInterval - (capturedAt - session.lastCapture);
    if (remaining > 1 || camera.readyState < 2 || !camera.videoWidth || camera.currentTime === session.mediaTime) {
      if (capturedAt - session.lastMediaAt > 3000) { this.recover(session); return; }
      session.timer = setTimeout(() => void this.capture(session), Math.max(5, remaining));
      return;
    }
    session.mediaTime = camera.currentTime;
    session.lastCapture = capturedAt;
    session.lastMediaAt = capturedAt;
    session.reading = true;
    this.arm(session, 3500);
    // The regional detector crops this frame before resizing to its model input.
    const scale = Math.min(1, session.maxEdge / Math.max(camera.videoWidth, camera.videoHeight));
    try {
      const image = scale === 1 ? await createImageBitmap(camera) : await createImageBitmap(camera, {
        resizeWidth: Math.max(1, Math.round(camera.videoWidth * scale)),
        resizeHeight: Math.max(1, Math.round(camera.videoHeight * scale))
      });
      if (this.session !== session || session.recovering) {
        image.close();
        return;
      }
      session.worker.postMessage({ type: 'frame', image, capturedAt, swapHands: this.swapHands,
        diagonalFov: session.wide ? this.wideFov : undefined }, [image]);
    } catch (error) {
      console.warn('AuraVR cuadro de cámara:', error);
      this.recover(session);
    }
  }

  release(session) {
    clearTimeout(session.deadline);
    clearTimeout(session.timer);
    session.worker?.terminate();
    session.stream?.getTracks().forEach(track => track.stop());
    session.camera.srcObject = null;
  }

  stop(message = 'Cámara apagada.') {
    const session = this.session;
    this.session = null;
    if (session) {
      this.release(session);
      this.onHands(null, 0);
    }
    this.onStatus('idle', message);
  }
}
