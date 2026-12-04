import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const cameraCode = readFileSync(new URL('../src/AuraVR.Server/wwwroot/hand-camera.js', import.meta.url), 'utf8');
function cameraFixture(devices, mode, minZoom = 1, reject = '', browser = {}) {
  const opened = [];
  let message = '';
  const mediaDevices = {
    enumerateDevices: async () => devices.map(([deviceId, label]) => ({kind:'videoinput', deviceId, label})),
    async getUserMedia({video}) {
      const id = video.deviceId?.exact || 'main';
      assert.equal(video.facingMode.exact, 'environment');
      if (id === reject) throw new DOMException('Lens not accessible','NotAllowedError');
      const settings = { deviceId: id, zoom: 1 };
      const track = { stopped: false, label: devices.find(d => d[0] === id)?.[1], addEventListener() {},
        stop() { this.stopped = true; }, getSettings: () => settings, getCapabilities: () => ({ zoom: { min: minZoom } }),
        applyConstraints: async ({advanced}) => { settings.zoom = advanced[0].zoom; } };
      opened.push(track);
      return { getVideoTracks: () => [track], getTracks: () => [track] };
    }
  };
  const Camera = vm.runInNewContext(cameraCode + '\nAuraHandCamera', { navigator: {mediaDevices}, ...browser });
  const camera = new Camera(() => {}, () => {}, (_, value) => { message = value; });
  if (mode !== undefined) camera.lensMode = mode;
  camera.session = {};
  return { camera, opened, message: () => message };
}

test('opens the explicitly identified rear ultra-wide and releases the first camera', async () => {
  const {camera, opened} = cameraFixture([['front','Front ultra-wide'],['main','Back camera'],['uw','Ultra Wide back']]);
  assert.ok(await camera.openLens(camera.session));
  assert.deepEqual(opened.map(t=>[t.getSettings().deviceId,t.stopped]), [['main',true],['uw',false]]);
  assert.equal(camera.session.wide, true);
});

test('handles logical zoom and reports the actual normal-camera fallback', async () => {
  for (const zoom of [.6, 1]) {
    const {camera, opened, message} = cameraFixture([['main','Camera 0']], undefined, zoom);
    await camera.openLens(camera.session);
    assert.equal(opened.length, 1);
    assert.equal(camera.session.wide, zoom < 1);
    assert.match(message(), zoom < 1 ? /0.6×/ : /normal/);
  }
});

test('forcing the normal rear camera keeps it even when an ultra-wide is available', async () => {
  const {camera, opened} = cameraFixture([['main','Back camera'],['uw','Ultra Wide back']], 'standard', .5);
  await camera.openLens(camera.session);
  assert.deepEqual(opened.map(t => t.getSettings().deviceId), ['main']);
  assert.equal(opened[0].getSettings().zoom, 1);
  assert.equal(camera.session.wide, false);
});

test('starts capture on the normal rear lens if access to the auxiliary camera is denied', async () => {
  const sent = [];
  const video = { play: async () => {}, readyState: 4, videoWidth: 1280, videoHeight: 960, currentTime: 1 };
  const browser = {
    window: {isSecureContext: true}, document: {createElement: () => video}, performance, setTimeout, clearTimeout,
    createImageBitmap: async () => ({width: video.videoWidth, height: video.videoHeight}),
    Worker: class {
      postMessage(packet) { sent.push(packet); }
      terminate() {}
    }
  };
  const {camera, opened, message} = cameraFixture([['main','Rear'],['uw','Rear ultra-wide']], undefined, 1, 'uw', browser);
  camera.session = null;
  await camera.start();
  assert.match(message(), /normal/);
  assert.deepEqual(opened.map(t=>t.stopped), [true,false]);
  const session = camera.session;
  assert.equal(video.srcObject, session.stream);
  session.worker.onmessage({data:{type:'ready'}});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent.map(p=>p.type), ['start','frame']);
  assert.equal(sent[1].image.width, 1280);
  assert.equal(sent[1].diagonalFov, undefined);
  camera.stop();
  assert.ok(opened.every(t=>t.stopped));
  assert.equal(video.srcObject, null);
});

test('supports numbered manual lenses and recovers from a failed lens switch', async () => {
  for (const reject of ['', 'aux']) {
    const {camera, opened} = cameraFixture([['main','Camera 0'],['aux','Camera 2']], 'device:aux', 1, reject);
    await camera.openLens(camera.session);
    assert.equal(camera.session.wide, reject === '');
    assert.equal(opened.at(-1).getSettings().deviceId, reject ? 'main' : 'aux');
    assert.ok(opened[0].stopped);
  }
});

test('shared Android frames keep their capture timestamps without opening a browser camera', async () => {
  const sent = [], updates = [];
  let tick = 35;
  const browser = {
    Blob, performance: { now: () => tick }, setTimeout, clearTimeout,
    createImageBitmap: async jpeg => {
      assert.equal(jpeg.type, 'image/jpeg');
      return { close() {} };
    },
    Worker: class {
      postMessage(packet) { sent.push(packet); }
      terminate() {}
    }
  };
  const { camera, opened } = cameraFixture([['main', 'Rear']], undefined, 1, '', browser);
  camera.session = null;
  camera.useNative = true;
  camera.onHands = (...args) => updates.push(args);
  await camera.start();
  try {
    assert.equal(opened.length, 0);
    assert.deepEqual(sent.map(packet => packet.type), ['start']);
    const worker = camera.session.worker;
    const bytes = new Uint8Array([255, 216, 255, 217]);
    camera.queueNativeFrame(bytes, 250000, .72);
    tick = 55;
    camera.queueNativeFrame(bytes, 250020, .72);
    worker.onmessage({ data: { type: 'ready' } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sent[1].capturedAt, 250020);
    assert.equal(sent[1].focalPerWidth, .72);
    camera.queueNativeFrame(bytes, 250010, .72);
    camera.queueNativeFrame(bytes, 250030, .72);
    camera.queueNativeFrame(bytes, 250040, .72);
    worker.onmessage({ data: { type: 'hands', capturedAt: 250020, hands: [null, null] } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(updates[0][1], 250020);
    assert.equal(updates[0][4], 55, 'local arrival is not used as the Android capture timestamp');
    assert.equal(sent[2].capturedAt, 250040, 'only the most recent waiting image is decoded');
    assert.equal(opened.length, 0);
  } finally {
    camera.stop();
  }
});

test('blank frames keep searching; a silent worker recovers without a click and manual stop cancels retries', async () => {
  let now = 100, id = 0;
  const timers = new Map(), workers = [], received = [], captures = [];
  const browser = {
    window: {isSecureContext:true}, performance: {now:()=>now},
    document: {createElement:()=>({play:async()=>{},readyState:4, videoWidth:1280, videoHeight:960, get currentTime(){return now/1000;}})},
    setTimeout(fn,ms){timers.set(++id,{at:now+ms,fn}); return id;},
    clearTimeout(key){timers.delete(key);},
    createImageBitmap:async(_, options)=>{
      captures.push(options?.resizeWidth ?? 1280);
      return {close(){}};
    },
    Worker:class {
      constructor(){workers.push(this);}
      postMessage(packet){this.last=packet;}
      terminate(){this.ended=true;}
    }
  };
  async function advance(ms) {
    const end=now+ms;
    for (;;) {
      const next=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
      if (!next || next[1].at>end) break;
      now=next[1].at; timers.delete(next[0]); next[1].fn();
      await new Promise(resolve=>setImmediate(resolve));
    }
    now=end;
  }
  const {camera,opened}=cameraFixture([['main','Rear']],undefined,1,'',browser);
  camera.onHands=hands=>received.push(hands);
  camera.session=null;
  await camera.start();
  const first=workers[0];
  first.onmessage({data:{type:'ready'}});
  await new Promise(resolve=>setImmediate(resolve));
  let completed;
  for(let i=0;i<2400;i++){
    await advance(25);
    const frame = first.last;
    if (frame === completed || frame.type !== 'frame' || now - frame.capturedAt < 100) continue;
    completed = frame;
    first.onmessage({data:{type:'hands',hands:[null,null],capturedAt:frame.capturedAt}});
    await new Promise(resolve=>setImmediate(resolve));
  }
  assert.equal(workers.length,1);
  assert.ok(received.length > 350 && received.length < 460, 'slow inference takes a break instead of saturating the worker');
  assert.ok(captures.includes(1280), 'a missing hand triggers periodic native-resolution scans');
  assert.ok(captures.filter(width => width < 1280).length > captures.length / 2,
    'most frames still use the normal capture budget while searching');
  await advance(4000);
  assert.equal(workers.length,2);
  assert.ok(first.ended && opened[0].stopped);
  const second=workers[1];
  second.onmessage({data:{type:'ready'}});
  await new Promise(resolve=>setImmediate(resolve));
  const hands=[{flags:1},null];
  second.onmessage({data:{type:'hands',hands,capturedAt:now,needsDetail:true}});
  assert.equal(received.at(-1),hands);
  await advance(40);
  assert.equal(captures.at(-1),1280, 'a small hand keeps native pixels in the next crop');
  first.onerror();
  assert.equal(camera.session.worker,second);
  second.onerror();
  camera.stop();
  await advance(30000);
  assert.equal(workers.length,2);
  assert.equal(timers.size,0);
});
