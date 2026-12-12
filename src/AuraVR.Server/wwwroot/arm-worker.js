let pose, forearmHints;
const previous = [];
self.onmessage = async ({data}) => {
  try {
    if (data.type === 'start') {
      const {FilesetResolver, PoseLandmarker} = await import('./hand-model/vision_bundle.mjs');
      ({forearmHints} = await import('./arm-hints.mjs'));
      const files = await FilesetResolver.forVisionTasks(new URL('./hand-model/wasm', self.location).href);
      pose = await PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: './hand-model/pose_landmarker_lite.task', delegate: 'CPU' },
        runningMode: 'VIDEO', numPoses: 1, outputSegmentationMasks: false
      });
      self.postMessage({type:'ready'});
    } else {
      const result = pose.detectForVideo(data.image, data.time);
      const hints = forearmHints(result.landmarks[0], data.image.width / data.image.height, data.time, previous);
      self.postMessage({type:'arms', time:data.time, hints});
    }
  } catch {
    self.postMessage({type:'unavailable'});
  } finally {
    data.image?.close();
  }
};
