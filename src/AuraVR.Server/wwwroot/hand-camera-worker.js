let landmarker;
let gestures;
let search;
let flow;
const palmReferences = new Map();
let checkObservations;
let travel;
let previousSwap = false;
let handsWereEnabled = true;

async function prepareHands() {
  if (landmarker) return;
  // This is a classic worker so the MediaPipe WASM loader can use importScripts.
  const { FilesetResolver, HandLandmarker } = await import('./hand-model/vision_bundle.mjs');
  const { CameraGestures } = await import('./hand-gestures.mjs?v=13');
  const { HandSearch } = await import('./hand-search.mjs?v=9');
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
      if (data.handsEnabled === false) {
        handsWereEnabled = false;
        self.postMessage({ type: 'hands', hands: [null, null], capturedAt });
        return;
      }
      await prepareHands();
      if (previousSwap !== swapHands || !handsWereEnabled) {
        gestures = new gestures.constructor();
        flow.reset();
        palmReferences.clear();
        previousSwap = swapHands;
      }
      handsWereEnabled = true;
      const aspect = image.width / image.height;
      const tracks = gestures.identity.tracks;
      const allowSoloCrop = data.palmMotion === true;
      const trackedCrops = search.useTrackedCrops(tracks, capturedAt, aspect, allowSoloCrop);
      const startedAt = performance.now();
      let result = trackedCrops ? { landmarks: [], worldLandmarks: [], handedness: [] } :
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
          const cropMotion = new Map(imageMotion);
          if (data.palmMotion && result.landmarks.length < 2) {
            for (const track of tracks) {
              const ref = palmReferences.get(track.id);
              if (cropMotion.has(track.id) || !ref || ref.time !== track.seenAt || capturedAt - ref.time > 220) continue;
              const query = new URLSearchParams({a: Math.round(ref.time * 1000), b: Math.round(capturedAt * 1000), p: ref.points});
              try {
                const delta = await (await fetch("/palm-motion?" + query, {cache:"no-store"})).json();
                if (Array.isArray(delta) && delta.length === 2 && delta.every(Number.isFinite))
                  cropMotion.set(track.id, {x:delta[0], y:delta[1], referenceTime:ref.time});
              } catch { /* The existing image search handles unavailable native frames. */ }
            }
          }
          await search.recover(result, image, capturedAt, tracks, performance.now() - startedAt, trackedCrops, cropMotion,
            data.armHints);
        }
        catch (error) {
          search.resetDetector(error);
        }
        if (trackedCrops && !result.landmarks.length) {
          result = checkObservations(landmarker.detectForVideo(image, capturedAt), aspect);
          search.lastFullFrame = capturedAt;
        }
      }
      gestures.imageSpan = data.focalPerWidth > 0 ? 1 / data.focalPerWidth : Number.isFinite(data.diagonalFov)
        ? 2 * Math.tan(data.diagonalFov * Math.PI / 360) * aspect / Math.hypot(aspect, 1)
        : undefined;
      gestures.threeFingerGrip = data.threeFingerGrip === true;
      const hands = gestures.update(result, aspect, swapHands, capturedAt);
      const coastingHands = hands.map((hand, side) => hand ? null :
        gestures.continuePosition(side, imageMotion.get(gestures.states[side].trackId), aspect, capturedAt));
      if (data.palmMotion) {
        for (const key of palmReferences.keys()) if (!tracks.some(t => t.id === key)) palmReferences.delete(key);
        for (const obs of gestures.observations) if (obs)
          palmReferences.set(obs.id, {time:capturedAt, points:[0,5,9,13,17].flatMap(i => [obs.image[i].x, obs.image[i].y]).join(",")});
      }
      if (hands.some(Boolean) && (frameObserved || flow.observe(image))) {
        for (const observation of gestures.observations) {
          if (observation) flow.remember(observation.id, observation.image, capturedAt);
        }
      }
      const needsDetail = tracks.some(track =>
        capturedAt - track.seenAt < 900 && track.scale < 0.08);
      self.postMessage({ type: 'hands', hands, capturedAt, needsDetail, coastingHands });

    } catch (error) {
      self.postMessage({ type: 'skipped', message: error.message });
    } finally {
      image.close();
    }
  }
};
