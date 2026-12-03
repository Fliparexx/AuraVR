let landmarker;
let gestures;
let search;
let flow;
let checkObservations;
let travel;
let previousSwap = false;
let primaryHands = 2;
let oneSince = -Infinity;
let lastSingle = -Infinity;
let lastPair = -Infinity;
let profileChange = null;
let adaptiveProfile = true;
let spatialCamera;
let spatialFailed = false;
let handsWereEnabled = true;

function updateProfile(count, time) {
  if (count === 2) {
    lastPair = time;
    oneSince = -Infinity;
  } else if (count === 1) {
    if (time - lastSingle > 300 || lastSingle <= lastPair) oneSince = time;
    lastSingle = time;
  }
  if (!adaptiveProfile) return;
  const wantPair = count === 2 || (count === 0 && time - lastSingle > 520);
  const wantSolo = count === 1 && time - oneSince >= 380 && time - lastPair >= 850;
  const limit = wantPair ? 2 : wantSolo ? 1 : primaryHands;
  if (limit === primaryHands) return;
  // In VIDEO mode MediaPipe reruns palm detection while fewer than numHands
  // are tracked. Use its inexpensive single-palm path between discovery scans.
  profileChange = Promise.resolve().then(() => landmarker.setOptions({ numHands: limit })).then(() => { primaryHands = limit; })
    .catch(error => {
      adaptiveProfile = false;
      console.warn('AuraVR: se mantendrá el perfil activo de seguimiento.', error);
    });
}

async function prepareHands() {
  if (landmarker) return;
  // This is a classic worker so the MediaPipe WASM loader can use importScripts.
  const { FilesetResolver, HandLandmarker } = await import('./hand-model/vision_bundle.mjs');
  const { CameraGestures } = await import('./hand-gestures.mjs?v=12');
  const { HandSearch } = await import('./hand-search.mjs?v=7');
  const { PalmFlow } = await import('./hand-palm-flow.mjs');
  ({ discardInvalidObservations: checkObservations } = await import('./hand-observation.mjs'));
  ({ travel } = await import('./hand-identity.mjs?v=3'));
  const files = await FilesetResolver.forVisionTasks(new URL('./hand-model/wasm', self.location).href);
  const modelPath = new URL('./hand-model/hand_landmarker.task', self.location).href;
  landmarker = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: 0.43, minHandPresenceConfidence: 0.44, minTrackingConfidence: 0.45
  });
  gestures = new CameraGestures();
  flow = new PalmFlow();
  search = new HandSearch(() => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' }, runningMode: 'IMAGE', numHands: 2,
    minHandDetectionConfidence: 0.46, minHandPresenceConfidence: 0.46
  }));
}

self.onmessage = async ({ data }) => {
  if (data.type === 'start') {
    try {
      if (data.handsEnabled !== false) await prepareHands();
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'error', message: error.message });
    }
  } else if (data.type === 'frame') {
    const { image, capturedAt, swapHands } = data;
    try {
      if (data.spatial && !spatialFailed) {
        try {
          if (!spatialCamera) {
            importScripts('./vendor/jsQR.js');
            const { SpatialCamera } = await import('./spatial-camera.mjs');
            spatialCamera = new SpatialCamera(self.jsQR);
          }
          const scan = spatialCamera.sample(image, data.spatial, capturedAt);
          if (scan !== undefined) self.postMessage({ type: 'spatial', scan, capturedAt });
        } catch (error) {
          spatialFailed = true;
          self.postMessage({ type: 'spatial', scan: { unavailable: true }, capturedAt });
          console.warn('AuraVR 6DoF:', error);
        }
      }
      if (data.handsEnabled === false) {
        handsWereEnabled = false;
        self.postMessage({ type: 'hands', hands: [null, null], capturedAt, needsDetail: !!data.spatial });
        return;
      }
      await prepareHands();
      if (profileChange) {
        await profileChange;
        profileChange = null;
      }
      if (previousSwap !== swapHands || !handsWereEnabled) {
        gestures = new gestures.constructor();
        flow.reset();
        previousSwap = swapHands;
      }
      handsWereEnabled = true;
      const aspect = image.width / image.height;
      const tracks = gestures.identity.tracks;
      const trackedCrops = primaryHands === 2 && search.useTrackedCrops(tracks, capturedAt, aspect);
      const startedAt = performance.now();
      const result = trackedCrops ? { landmarks: [], worldLandmarks: [], handedness: [] } :
        checkObservations(landmarker.detectForVideo(image, capturedAt), aspect);
      const imageMotion = new Map();
      let frameObserved = false;
      if (result.landmarks.length || tracks.some(track => capturedAt - track.seenAt <= 220)) {
        frameObserved = flow.observe(image);
        if (frameObserved && result.landmarks.length < 2) {
          for (const track of tracks) {
            const estimate = flow.estimate(track.id, capturedAt, travel(track, capturedAt - track.seenAt));
            if (estimate?.confidence >= 0.80) imageMotion.set(track.id, estimate);
          }
        }
      }
      if (search) {
        try {
          await search.recover(result, image, capturedAt, tracks, performance.now() - startedAt, trackedCrops, imageMotion,
            primaryHands === 1);
        }
        catch (error) {
          search.resetDetector(error);
        }
      }
      gestures.imageSpan = data.spatial?.focalPerWidth > 0 ? 1 / data.spatial.focalPerWidth : Number.isFinite(data.diagonalFov)
        ? 2 * Math.tan(data.diagonalFov * Math.PI / 360) * aspect / Math.hypot(aspect, 1)
        : undefined;
      const hands = gestures.update(result, aspect, swapHands, capturedAt);
      const coastingHands = hands.map((hand, side) => hand ? null :
        gestures.continuePosition(side, imageMotion.get(gestures.states[side].trackId), aspect, capturedAt));
      if (hands.some(Boolean) && (frameObserved || flow.observe(image))) {
        for (const observation of gestures.observations) {
          if (observation) flow.remember(observation.id, observation.image, capturedAt);
        }
      }
      const needsDetail = tracks.some(track =>
        capturedAt - track.seenAt < 900 && track.scale < 0.08);
      self.postMessage({ type: 'hands', hands, capturedAt, needsDetail, coastingHands });
      updateProfile(hands.filter(Boolean).length, capturedAt);
    } catch (error) {
      self.postMessage({ type: 'skipped', message: error.message });
    } finally {
      image.close();
    }
  }
};
