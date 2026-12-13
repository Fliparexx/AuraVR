'use strict';
const handText = text => globalThis.auravrTranslate?.(text) ?? text;

class AuraHandCamera {
  constructor(onHands, onStatus, onLens = () => {}, onFrame = () => {}) {
    this.onHands = onHands;
    this.onStatus = onStatus;
    this.session = null;
    this.swapHands = false;
    this.lensMode = 'auto';
    this.handsEnabled = true;
    this.useNative = false;
    this.wideFov = 120;
    this.onLens = onLens;
    this.onFrame = onFrame;
  }

  get active() { return this.session !== null; }

  async openLens(session) {
    const media = navigator.mediaDevices;
    const mode = this.lensMode;
    const wideLabel = /ultra[\s_-]*(?:wide|gran|angular|weit)|super[\s_-]*wide|0[.,][5-8]\s*[x×]/i;
    const frontLabel = /front|frontal|selfie|user.facing/i;
    const open = async (deviceId) => {
      const video = { facingMode: { exact: 'environment' }, width: { ideal: 1280 },
        aspectRatio: { ideal: 4/3 }, resizeMode: { ideal: 'none' }, frameRate: { ideal: 30, max: 30 } };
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
    let message = handText('Cámara trasera predeterminada.');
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
        message = (manual ? handText('Lente seleccionada: ') : handText('Ultra gran angular: ')) + (target.label || handText('cámara trasera'));
      } else if (!manual && wideLabel.test(track.label)) {
        wide = true;
        message = handText('Ultra gran angular: ') + track.label;
      } else {
        message = handText('Trasera normal activa. Puedes elegir otra lente en la lista si el móvil la expone.');
        const minZoom = track.getCapabilities?.().zoom?.min;
        if (!manual && minZoom > 0 && minZoom < 1) {
          try {
            await track.applyConstraints({ advanced: [{ zoom: minZoom }] });
            const actualZoom = track.getSettings().zoom;
            if (actualZoom > 0 && actualZoom < 1) {
              wide = true;
              message = handText('Cámara trasera a ') + actualZoom + '×.';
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
    if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined' ||
        (!this.useNative && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia))) {
      this.onStatus('idle', handText('Abre el visor desde un enlace HTTPS de confianza o por USB ADB en un navegador compatible.'));
      return;
    }
    if (this.useNative) {
      this.openNativeSession(0);
      return;
    }
    await this.openSession(0);
  }

  openNativeSession(failures) {
    const session = { native: true, worker: null, ready: false, reading: false, pending: null, failures,
      frameErrors: 0, lastSubmittedAt: -Infinity, deadline: null, timer: null, videoCallback: null };
    this.session = session;
    this.onStatus('loading', handText('Preparando los mandos con la cámara de AuraVR para Android…'));
    try {
      this.startWorker(session);
    } catch (error) {
      console.warn('AuraVR manos:', error);
      this.recover(session);
    }
  }

  queueNativeFrame(payload, capturedAt, focalPerWidth, detectionOnly = false) {
    const session = this.session;
    if (!session?.native || session.recovering || !this.handsEnabled ||
        !Number.isFinite(capturedAt) || capturedAt <= session.lastSubmittedAt ||
        !(focalPerWidth > 0 && focalPerWidth < 5)) return;
    session.lastSubmittedAt = capturedAt;
    this.onFrame();
    session.pending = { payload, capturedAt, focalPerWidth, receivedAt: performance.now(), detectionOnly };
    void this.processNativeFrame(session);
  }

  async processNativeFrame(session) {
    if (this.session !== session || session.recovering || !session.ready || session.reading || !session.pending) return;
    const { payload, capturedAt, receivedAt, focalPerWidth, detectionOnly } = session.pending;
    session.pending = null;
    if (performance.now() - receivedAt > 260) return;
    session.reading = true;
    this.arm(session, 3500);
    let image;
    try {
      image = await createImageBitmap(new Blob([payload], { type: 'image/jpeg' }));
      if (this.session !== session || session.recovering) {
        image.close();
        return;
      }
      if (performance.now() - receivedAt > 260) {
        clearTimeout(session.deadline);
        session.reading = false;
        image.close();
        void this.processNativeFrame(session);
        return;
      }
      session.receivedAt = receivedAt;
      session.detectionOnly = detectionOnly;
      session.worker.postMessage({ type: 'frame', image, threeFingerGrip:this.threeFingerGrip, capturedAt, focalPerWidth, armHints:this.armHintsFor(session,image,capturedAt), palmMotion: this.palmMotion === true,
        swapHands: this.swapHands, handsEnabled: this.handsEnabled }, [image]);
    } catch (error) {
      image?.close();
      if (this.session === session && !session.recovering) this.skipFrame(session, error.message);
    }
  }

  // The arm model can finish independently of hand inference. Keep at most one thumbnail in flight.
  armHintsFor(session, image, time) {
    if (!this.armAssist || session.armFailed) return null;
    if (!session.armWorker) {
      const unavailable = () => {
        if (this.session !== session) return;
        session.armFailed = true;
        session.armResult = null;
        session.armWorker?.terminate();
        this.onArmStatus?.(handText("Modelo de brazos no disponible."));
      };
      try {
        const worker = new Worker("/arm-worker.js");
        session.armWorker = worker;
        session.armBusy = true;
        worker.onerror = unavailable;
        worker.onmessage = ({data}) => {
          if (this.session !== session || session.armWorker !== worker) return;
          session.armBusy = false;
          if (data.type === "unavailable") { unavailable(); return; }
          if (data.type === "arms") {
            session.armResult = data;
            this.onArmStatus?.(data.hints.length ? handText("Muñecas localizadas por el brazo: ") + data.hints.length : handText("Buscando codos y muñecas…"));
          }
        };
        worker.postMessage({type:"start"});
      } catch { unavailable(); }
    }
    const worker = session.armWorker;
    if (worker && !session.armBusy && session.visibleCount !== 2 && time >= (session.nextArmTime ?? 0)) {
      session.armBusy = true;
      session.nextArmTime = time + (session.armResult && !session.armResult.hints.length ? 650 : 300);
      const scale = Math.min(1, 320 / Math.max(image.width, image.height));
      createImageBitmap(image, {resizeWidth:Math.max(1,Math.round(image.width*scale)),
        resizeHeight:Math.max(1,Math.round(image.height*scale))}).then(copy => {
        if (session.armWorker !== worker || this.session !== session) copy.close();
        else worker.postMessage({image:copy, time}, [copy]);
      }).catch(() => { session.armBusy = false; });
    }
    const result = session.armResult;
    return result && time >= result.time && time - result.time <= 220 ? result : null;
  }

  setArmAssist(enabled) {
    this.armAssist = enabled;
    if (!enabled && this.session) {
      this.session.armWorker?.terminate();
      Object.assign(this.session, {armWorker:null, armResult:null, armFailed:false});
    }
  }

  startWorker(session) {
    this.arm(session, 25000);
    session.worker = new Worker('/hand-camera-worker.js?v=16');
    session.worker.onmessage = ({ data }) => {
      if (this.session !== session || session.recovering) return;
      if (data.type === 'ready') {
        clearTimeout(session.deadline);
        session.ready = true;
        session.lastMediaAt = performance.now();
        this.onStatus('active', session.native ? handText('Esperando imágenes de la cámara de AuraVR para Android…') :
          handText('Coloca las manos delante de la cámara.'));
        if (session.native) void this.processNativeFrame(session);
        else void this.capture(session);
      } else if (data.type === 'hands') {
        clearTimeout(session.deadline);
        session.visibleCount = data.hands.filter(Boolean).length;
        session.failures = 0;
        session.frameErrors = 0;
        session.reading = false;
        if (session.native) {
          if (this.handsEnabled) this.onHands(data.hands, data.capturedAt, false, data.coastingHands, session.receivedAt, session.detectionOnly);
          void this.processNativeFrame(session);
        } else this.receiveLocalHands(session, data);
      } else if (data.type === 'skipped') {
        this.skipFrame(session, data.message);
      } else if (data.type === 'error') {
        console.warn('AuraVR manos:', data.message);
        this.recover(session);
      }
    };
    session.worker.onerror = session.worker.onmessageerror = () => this.recover(session);
    session.worker.postMessage({ type: 'start', handsEnabled: this.handsEnabled });
  }

  receiveLocalHands(session, data) {
    const now = performance.now();
    const delay = now - data.capturedAt;
    session.visibleCount = data.hands.filter(Boolean).length;
    if (session.visibleCount) session.lastVisibleAt = now;
    if (data.needsDetail) session.keepDetailUntil = now + 850;
    session.processingMs += (delay - session.processingMs) * 0.18;
    // Let video decoding and rendering use the phone between inferences.
    const searching = now - session.lastVisibleAt > 500;
    session.nextCapture = data.capturedAt + Math.max(session.frameInterval, searching ? 56 : 0,
      delay + Math.min(45, Math.max(3, session.processingMs * .39)));
    session.slowFrames = session.processingMs > 105 ? session.slowFrames + 1 : 0;
    session.fastFrames = !searching && session.processingMs < 42 ? session.fastFrames + 1 : 0;
    if (session.slowFrames >= 8 || session.fastFrames >= 120) {
      session.maxEdge = session.slowFrames >= 8 ? Math.max(640, session.maxEdge - 160) :
        Math.min(1280, session.maxEdge + 160);
      session.slowFrames = session.fastFrames = 0;
    }
    if (this.handsEnabled) this.onHands(data.hands, data.capturedAt, false, data.coastingHands);
    void this.capture(session);
  }

  async openSession(failures) {
    const camera = document.createElement('video');
    camera.playsInline = true;
    camera.muted = true;
    const session = { camera, worker: null, stream: null, timer: null, videoCallback: null,
      reading: false, mediaTime: -1, nextCapture: -Infinity, frameInterval: 1000 / 30,
      deadline: null, failures, recovering: false, frameErrors: 0,
      maxEdge: 960, processingMs: 0, lastVisibleAt: -Infinity, slowFrames: 0, fastFrames: 0,
      visibleCount: 0, lastDetailAt: -Infinity, keepDetailUntil: -Infinity };
    this.session = session;
    this.onStatus('loading', failures ? handText('Recuperando la cámara trasera…') : handText('Permite el acceso a la cámara trasera.'));
    try {
      if (failures) this.arm(session, 12000);
      if (!await this.openLens(session) || this.session !== session) return;
      if (session.recovering) { session.stream?.getTracks().forEach(t => t.stop()); return; }
      const stream = session.stream;
      const rate = stream.getVideoTracks()[0]?.getSettings?.().frameRate;
      if (rate > 0) session.frameInterval = 1000 / Math.min(rate, 30);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        this.recover(session);
      });
      camera.srcObject = stream;
      this.arm(session, 6000);
      await camera.play();
      if (this.session !== session || session.recovering) return;
      this.onStatus('loading', handText('Cargando el seguimiento de manos…'));
      this.startWorker(session);
    } catch (error) {
      if (this.session !== session || session.recovering) return;
      console.warn('AuraVR cámara:', error);
      if (error.name === 'NotAllowedError' || error.name === 'SecurityError')
        this.stop(handText('Permite el uso de la cámara en los ajustes del navegador.'));
      else if (!failures && (error.name === 'NotFoundError' || error.name === 'OverconstrainedError'))
        this.stop(handText('No se encontró una cámara trasera compatible.'));
      else this.recover(session);
    }
  }

  arm(session, ms) {
    clearTimeout(session.deadline);
    session.deadline = setTimeout(() => this.recover(session), ms);
  }

  recover(session) {
    if (this.session !== session || session.recovering) return;
    this.onRestart?.();
    session.recovering = true;
    this.release(session);
    if (this.handsEnabled) this.onHands(null, 0, false, null, session.native ? performance.now() : undefined);
    this.onStatus('loading', handText('Recuperando el seguimiento de manos…'));
    session.timer = setTimeout(() => {
      if (this.session !== session) return;
      if (session.native) this.openNativeSession(session.failures + 1);
      else void this.openSession(session.failures + 1);
    }, Math.min(4000, 250 * 2 ** Math.min(session.failures, 4)));
  }

  waitForFrame(session, delay, watchVideo = false) {
    const wake = () => {
      this.cancelFrameWait(session);
      void this.capture(session);
    };
    session.timer = setTimeout(wake, delay);
    // Some mobile browsers stop presenting a detached video's frames but keep its media clock running.
    if (watchVideo && session.camera.requestVideoFrameCallback)
      session.videoCallback = session.camera.requestVideoFrameCallback(wake);
  }

  cancelFrameWait(session) {
    clearTimeout(session.timer);
    if (session.videoCallback !== null) {
      session.camera.cancelVideoFrameCallback?.(session.videoCallback);
      session.videoCallback = null;
    }
  }

  skipFrame(session, message) {
    clearTimeout(session.deadline);
    session.reading = false;
    if (++session.frameErrors >= 4) {
      console.warn('AuraVR cuadros de cámara:', message);
      this.recover(session);
    } else if (session.native) {
      void this.processNativeFrame(session);
    } else {
      this.waitForFrame(session, session.frameInterval);
    }
  }

  async capture(session) {
    const { camera } = session;
    const capturedAt = performance.now();
    if (this.session !== session || session.reading || session.recovering) return;
    const remaining = session.nextCapture - capturedAt;
    if (remaining > 1) {
      this.waitForFrame(session, remaining);
      return;
    }
    if (camera.readyState < 2 || !camera.videoWidth || camera.currentTime === session.mediaTime) {
      if (capturedAt - session.lastMediaAt > 3000) { this.recover(session); return; }
      this.waitForFrame(session, Math.max(33, session.frameInterval), true);
      return;
    }
    session.mediaTime = camera.currentTime;
    this.onFrame();
    session.lastMediaAt = capturedAt;
    session.reading = true;
    this.arm(session, 3500);
    // Preserve camera pixels before the worker crops a small palm. Also probe
    // at native resolution periodically while looking for a missing hand.
    const detail = capturedAt < session.keepDetailUntil ||
      (session.visibleCount < 2 && capturedAt - session.lastDetailAt >= 340);
    if (detail) session.lastDetailAt = capturedAt;
    const maxEdge = detail ? Math.max(session.maxEdge, 1280) : session.maxEdge;
    const scale = Math.min(1, maxEdge / Math.max(camera.videoWidth, camera.videoHeight));
    let image;
    try {
      image = scale === 1 ? await createImageBitmap(camera) : await createImageBitmap(camera, {
        resizeWidth: Math.max(1, Math.round(camera.videoWidth * scale)),
        resizeHeight: Math.max(1, Math.round(camera.videoHeight * scale))
      });
      if (this.session !== session || session.recovering) {
        image.close();
        return;
      }
      session.worker.postMessage({ type: 'frame', image, threeFingerGrip:this.threeFingerGrip, capturedAt, swapHands: this.swapHands, armHints:this.armHintsFor(session,image,capturedAt),
        handsEnabled: this.handsEnabled,
        diagonalFov: session.wide ? this.wideFov : undefined }, [image]);
    } catch (error) {
      image?.close();
      if (this.session === session && !session.recovering) this.skipFrame(session, error.message);
    }
  }

  release(session) {
    clearTimeout(session.deadline);
    this.cancelFrameWait(session);
    session.armWorker?.terminate();
    session.armWorker = null;
    session.worker?.terminate();
    session.stream?.getTracks().forEach(track => track.stop());
    if (session.camera) session.camera.srcObject = null;
  }

  stop(message = handText('Cámara apagada.')) {
    const session = this.session;
    this.session = null;
    if (session) {
      this.release(session);
      this.onHands(null, 0, false, null, session.native ? performance.now() : undefined);
    }
    this.onStatus('idle', message);
  }
}
