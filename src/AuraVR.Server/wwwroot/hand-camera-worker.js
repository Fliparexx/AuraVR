let landmarker;
let gestures;
let search;
let previousSwap = false;

self.onmessage = async ({ data }) => {
  if (data.type === 'start') {
    try {
      // This is a classic worker so the MediaPipe WASM loader can use importScripts.
      const { FilesetResolver, HandLandmarker } = await import('./hand-model/vision_bundle.mjs');
      const { CameraGestures } = await import('./hand-gestures.mjs?v=7');
      const { HandSearch } = await import('./hand-search.mjs?v=3');
      const files = await FilesetResolver.forVisionTasks(new URL('./hand-model/wasm', self.location).href);
      const modelPath = new URL('./hand-model/hand_landmarker.task', self.location).href;
      landmarker = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.43, minHandPresenceConfidence: 0.44, minTrackingConfidence: 0.45
      });
      gestures = new CameraGestures();
      search = new HandSearch(() => HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' }, runningMode: 'IMAGE', numHands: 2,
        minHandDetectionConfidence: 0.50, minHandPresenceConfidence: 0.50
      }));
      search.warmup();
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'error', message: error.message });
    }
  } else if (data.type === 'frame') {
    const { image, capturedAt, swapHands } = data;
    try {
      if (previousSwap !== swapHands) {
        gestures = new gestures.constructor();
        previousSwap = swapHands;
      }
      const deadline = performance.now() + 145;
      const result = landmarker.detectForVideo(image, capturedAt);
      if (search) {
        try { await search.recover(result, image, capturedAt, gestures.identity.tracks, deadline); }
        catch (error) {
          search.resetDetector(error);
        }
      }
      const aspect = image.width / image.height;
      gestures.imageSpan = Number.isFinite(data.diagonalFov)
        ? 2 * Math.tan(data.diagonalFov * Math.PI / 360) * aspect / Math.hypot(aspect, 1)
        : undefined;
      const hands = gestures.update(result, aspect, swapHands, capturedAt);
      self.postMessage({ type: 'hands', hands, capturedAt });
    } catch (error) {
      self.postMessage({ type: 'error', message: error.message });
    } finally {
      image.close();
    }
  }
};
