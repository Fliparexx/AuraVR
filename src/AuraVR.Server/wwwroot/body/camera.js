const element = id => document.getElementById(id);
const camera = element('camera');
const start = element('start');
const stop = element('stop');
const center = element('center');
const state = element('state');
const position = element('position');
const preview = document.querySelector('canvas');
const context = preview.getContext('2d');
const bridge = window.chrome?.webview;
const samples = [];
let reader, stream, model, projectTorso, stableReference;
let pendingCenter = null;
let session = 0;
let lastFrame = 0;

function shutdown(message) {
  session++;
  reader?.cancel().catch(() => {});
  reader = null;
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  bridge.postMessage({Action:'stop'});
  context.clearRect(0,0,preview.width,preview.height);
  start.disabled = camera.disabled = false;
  stop.disabled = center.disabled = true;
  pendingCenter = null;
  samples.length = 0;
  position.textContent = element('stats').textContent = '';
  state.textContent = message;
}

async function loadModel() {
  ({projectTorso, stableReference} = await import('./torso.mjs'));
  const {FilesetResolver, PoseLandmarker} = await import('../hand-model/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(new URL('../hand-model/wasm', location.href).href);
  return PoseLandmarker.createFromOptions(files, {
    baseOptions:{modelAssetPath:'../hand-model/pose_landmarker_lite.task', delegate:'CPU'},
    runningMode:'VIDEO', numPoses:1, outputSegmentationMasks:false
  });
}

async function listCameras(selected) {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs = devices.filter(device => device.kind === 'videoinput');
  if (!inputs.length) return;
  camera.replaceChildren(...inputs.map((device,i) =>
    new Option(device.label || 'Cámara ' + (i+1), device.deviceId)));
  if (selected) camera.value = selected;
}

function drawTorso(points) {
  context.beginPath();
  for (const index of [11,12,24,23]) {
    const p = points[index];
    context.lineTo(p.x * preview.width, p.y * preview.height);
  }
  context.closePath();
  context.lineWidth = 3;
  context.strokeStyle = '#80e7f3';
  context.stroke();
}

async function capture(id, track) {
  reader = new MediaStreamTrackProcessor({track, maxBufferSize:1}).readable.getReader();
  let count = 0;
  let startTime = performance.now();
  let previousTimestamp = -Infinity;
  while (session === id) {
    const {value:frame, done} = await reader.read();
    if (session !== id) { frame?.close(); return; }
    if (done) throw new Error('Se cerró la cámara.');
    const time = performance.now();
    try {
      if (frame.timestamp <= previousTimestamp) continue;
      previousTimestamp = frame.timestamp;
      const aspect = frame.displayWidth / frame.displayHeight;
      if (preview.height !== Math.round(preview.width/aspect)) preview.height = Math.round(preview.width/aspect);
      context.drawImage(frame, 0, 0, preview.width, preview.height);
      const result = model.detectForVideo(preview, time);
      const age = performance.now() - time;
      const points = result.landmarks[0];
      const torso = age <= 200 && projectTorso(points, result.worldLandmarks[0], aspect);
      if (time - lastFrame > 250) samples.length = 0;
      lastFrame = time;
      if (torso) {
        drawTorso(points);
        bridge.postMessage({Action:'frame', Frame:torso, Age:age});
        samples.push(torso);
        if (samples.length > 12) samples.shift();
        state.textContent = 'Torso visible';
      } else {
        samples.length = 0;
        state.textContent = age > 200 ? 'Detección demasiado lenta' : 'Buscando hombros y caderas…';
      }
      center.disabled = pendingCenter !== null;
      if (pendingCenter) {
        const remaining = Math.ceil((pendingCenter.deadline - time) / 1000);
        if (remaining > 0) {
          state.textContent = 'Mira al portátil. Centrado en ' + remaining + ' s…';
        } else {
          const reference = stableReference(samples);
          if (reference) {
            bridge.postMessage({Action:'center', Frame:reference, Distance:pendingCenter.distance, Torso:pendingCenter.torso});
            pendingCenter = null;
          } else if (remaining <= -15) {
            pendingCenter = null;
            position.textContent = 'No se pudo centrar. Vuelve a intentarlo.';
          } else {
            state.textContent = 'Esperando a que se vean los hombros y las caderas sin moverse…';
          }
        }
      }
      count++;
      if (time - startTime >= 1000) {
        element('stats').textContent = Math.round(1000 * count / (time-startTime)) + ' FPS · ' + Math.round(age) + ' ms de análisis';
        count = 0;
        startTime = time;
      }
    } finally { frame.close(); }
  }
}

start.onclick = async () => {
  const id = ++session;
  start.disabled = camera.disabled = true;
  stop.disabled = false;
  try {
    state.textContent = 'Cargando MediaPipe en esta PC…';
    model ??= await loadModel();
    if (session !== id) return;
    state.textContent = 'Esperando permiso de cámara…';
    const input = await navigator.mediaDevices.getUserMedia({audio:false, video:{
      deviceId:camera.value ? {exact:camera.value} : undefined,
      width:{ideal:960}, height:{ideal:540}, frameRate:{ideal:30, max:30}
    }});
    if (session !== id) { input.getTracks().forEach(t => t.stop()); return; }
    stream = input;
    const track = input.getVideoTracks()[0];
    track.onended = () => {
      if (session === id) shutdown('La cámara se desconectó. Vuelve a activarla.');
    };
    await listCameras(track.getSettings().deviceId);
    if (session !== id) return;
    state.textContent = 'Buscando el torso…';
    await capture(id, track);
  } catch (error) {
    if (id === session) shutdown('Comprueba el permiso, la cámara y WebView2. ' + error.message);
  }
};

center.onclick = () => {
  const distance = element('distance');
  const torso = element('torso');
  if (!distance.reportValidity() || !torso.reportValidity()) return;
  center.disabled = true;
  pendingCenter = {deadline:performance.now()+5000, distance:distance.valueAsNumber/100, torso:torso.valueAsNumber/100};
};
stop.onclick = () => shutdown('Cámara detenida.');
if (bridge && location.origin === 'https://auravr.local') {
  bridge.addEventListener('message', ({data}) => {
    if (data === 'busy') position.textContent = 'Detén el seguimiento de OpenVINS en Android para usar la webcam.';
    else position.textContent = data === 'active' ? 'Centrado' : data;
  });
  listCameras().catch(() => {});
} else {
  start.disabled = true;
  state.textContent = 'Abre este panel desde AuraVR para Windows.';
}
