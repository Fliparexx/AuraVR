import { localize, tr } from '../i18n.mjs';
await localize();
const element = id => document.getElementById(id);
const camera = element('camera');
const start = element('start');
const stop = element('stop');
const center = element('center');
const state = element('state');
const position = element('position');
const limbs = element('limbs');
const phoneOnly = element('phoneOnly');
const distance = element('distance');
const torsoLength = element('torso');
const joints = element('joints');
const preview = document.querySelector('canvas');
const context = preview.getContext('2d');
const bridge = window.chrome?.webview;
const samples = [];
let reader, stream, model, projectTorso, projectArms, stableReference;
let focal = 0;
let pendingCenter = null;
let session = 0;
let lastFrame = 0;

// The desktop WebView has its own persistent profile. Only save setup values,
// never camera frames, permissions or a previous room origin.
function rememberSetup() {
  const key = 'auravr.webcam.';
  function save(name, value) {
    try { localStorage.setItem(key + name, value); }
    catch { element('saved').textContent = tr('No se pudieron guardar los ajustes.'); }
  }
  function read(name) {
    try { return localStorage.getItem(key + name); }
    catch { return null; }
  }
  for (const input of [distance, torsoLength]) {
    const saved = read(input.id);
    if (saved !== null) {
      input.value = saved;
      if (!input.validity.valid) input.value = input.defaultValue;
    }
    input.addEventListener('input', () => {
      if (input.validity.valid) save(input.id, input.value);
    });
  }
  limbs.checked = read('limbs') !== 'false';
  phoneOnly.checked = read('phoneOnly') === 'true';
  phoneOnly.disabled = !limbs.checked;
  phoneOnly.addEventListener('change', () => save('phoneOnly', String(phoneOnly.checked)));
  limbs.addEventListener('change', () => save('limbs', String(limbs.checked)));
  camera.addEventListener('change', () => save('device', camera.value));
  return read('device');
}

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
  focal = 0;
  samples.length = 0;
  joints.textContent = '';
  position.textContent = element('stats').textContent = '';
  state.textContent = message;
}

async function loadModel() {
  ({projectTorso, projectArms, stableReference} = await import('./torso.mjs'));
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
    new Option(device.label || tr('Cámara ') + (i+1), device.deviceId)));
  if (selected && inputs.some(input => input.deviceId === selected)) camera.value = selected;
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

function drawLimbs(points, world) {
  const body = world.map(({x, y, z}, i) => {
    const p = points[i];
    return {X:x, Y:y, Z:z, Visible:p.visibility >= .55 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1};
  });
  for (const side of [0, 1]) {
    context.strokeStyle = context.fillStyle = side === 0 ? '#52edab' : '#cbabff';
    for (const [a,b] of [[11,13],[13,15],[23,25],[25,27],[27,31]]) {
      if (!body[a+side].Visible || !body[b+side].Visible) continue;
      const from = points[a+side], to = points[b+side];
      const x = to.x * preview.width, y = to.y * preview.height;
      context.beginPath();
      context.moveTo(from.x * preview.width, from.y * preview.height);
      context.lineTo(x,y);
      context.stroke();
      context.beginPath();
      context.arc(x,y,4,0,2*Math.PI);
      context.fill();
    }
  }
  const visible = i => Number(body[i].Visible);
  joints.textContent = tr('Muñecas ') + (visible(15)+visible(16)) + '/2 · ' + tr('Pies') + ' ' + (visible(27)+visible(28)) + '/2';
  return body;
}

limbs.onchange = () => {
  phoneOnly.disabled = !limbs.checked;
  if (!limbs.checked) {
    joints.textContent = '';
    bridge?.postMessage({Action:'stopLimbs'});
  }
};

async function capture(id, track) {
  reader = new MediaStreamTrackProcessor({track, maxBufferSize:1}).readable.getReader();
  let count = 0;
  let startTime = performance.now();
  let previousTimestamp = -Infinity;
  while (session === id) {
    const {value:frame, done} = await reader.read();
    if (session !== id) { frame?.close(); return; }
    if (done) throw new Error(tr('Se cerró la cámara.'));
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
        const body = limbs.checked ? drawLimbs(points, result.worldLandmarks[0]) : null;
        if (body) projectArms(body, points, aspect, torso, focal);
        bridge.postMessage({Action:'frame', Frame:torso, Age:age, Points:body, PhoneHandsOnly:phoneOnly.checked});
        samples.push(torso);
        if (samples.length > 12) samples.shift();
        state.textContent = tr('Torso visible');
      } else {
        joints.textContent = '';
        samples.length = 0;
        state.textContent = age > 200 ? tr('Detección demasiado lenta') : tr('Buscando hombros y caderas…');
      }
      center.disabled = pendingCenter !== null;
      if (pendingCenter) {
        const remaining = Math.ceil((pendingCenter.deadline - time) / 1000);
        if (remaining > 0) {
          state.textContent = tr('Mira al portátil. Centrado en ') + remaining + ' s…';
        } else {
          const reference = stableReference(samples);
          if (reference) {
            focal = reference.Scale * pendingCenter.distance / pendingCenter.torso;
            bridge.postMessage({Action:'center', Frame:reference, Distance:pendingCenter.distance, Torso:pendingCenter.torso});
            pendingCenter = null;
          } else if (remaining <= -15) {
            pendingCenter = null;
            position.textContent = tr('No se pudo centrar. Vuelve a intentarlo.');
          } else {
            state.textContent = tr('Esperando a que se vean los hombros y las caderas sin moverse…');
          }
        }
      }
      count++;
      if (time - startTime >= 1000) {
        element('stats').textContent = Math.round(1000 * count / (time-startTime)) + ' FPS · ' + Math.round(age) + tr(' ms de análisis');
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
    state.textContent = tr('Cargando MediaPipe en esta PC…');
    model ??= await loadModel();
    if (session !== id) return;
    state.textContent = tr('Esperando permiso de cámara…');
    const input = await navigator.mediaDevices.getUserMedia({audio:false, video:{
      deviceId:camera.value ? {exact:camera.value} : undefined,
      width:{ideal:960}, height:{ideal:540}, frameRate:{ideal:30, max:30}
    }});
    if (session !== id) { input.getTracks().forEach(t => t.stop()); return; }
    stream = input;
    const track = input.getVideoTracks()[0];
    track.onended = () => {
      if (session === id) shutdown(tr('La cámara se desconectó. Vuelve a activarla.'));
    };
    await listCameras(track.getSettings().deviceId);
    if (session !== id) return;
    state.textContent = tr('Buscando el torso…');
    await capture(id, track);
  } catch (error) {
    if (id === session) shutdown(tr('Comprueba el permiso, la cámara y WebView2. ') + error.message);
  }
};

center.onclick = () => {
  if (!distance.reportValidity() || !torsoLength.reportValidity()) return;
  center.disabled = true;
  pendingCenter = {deadline:performance.now()+5000, distance:distance.valueAsNumber/100, torso:torsoLength.valueAsNumber/100};
};
stop.onclick = () => shutdown(tr('Cámara detenida.'));
if (bridge && location.origin === 'https://auravr.local') {
  bridge.addEventListener('message', ({data}) => {
    if (data === 'busy') position.textContent = tr('Detén el seguimiento de OpenVINS en Android para usar la webcam.');
    else position.textContent = data === 'active' ? tr('Centrado') : data;
  });
  listCameras(rememberSetup()).catch(() => {});
} else {
  start.disabled = true;
  state.textContent = tr('Abre este panel desde AuraVR para Windows.');
}
