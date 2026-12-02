(() => {
  const canvas = document.getElementById('vrCanvas');
  const overlay = document.getElementById('startOverlay');
  const btnEnterVr = document.getElementById('btnEnterVr');
  const btnRecenterSetup = document.getElementById('btnRecenterSetup');
  const setupStatus = document.getElementById('setupStatus');
  const hudBar = document.getElementById('hudBar');
  const hudStats = document.getElementById('hudStats');
  const btnHudRecenter = document.getElementById('btnHudRecenter');
  const btnHudFullscreen = document.getElementById('btnHudFullscreen');
  const btnHudSharpness = document.getElementById('btnHudSharpness');
  const btnHudMenu = document.getElementById('btnHudMenu');
  const sharpnessPanel = document.getElementById('sharpnessPanel');
  const sharpness = document.getElementById('sharpness');
  const sharpnessValue = document.getElementById('sharpnessValue');
  const followPcSharpness = document.getElementById('followPcSharpness');
  const btnCloseSharpness = document.getElementById('btnCloseSharpness');
  const viewerResolution = document.getElementById('viewerResolution');
  const trackingMode = document.getElementById('trackingMode');
  const lensCorrection = document.getElementById('lensCorrection');
  const flipView = document.getElementById('flipView');

  let ws = null;
  let wakeLock = null;
  let sensorActive = false;
  let orientationSensor = null;
  let hudHideTimer = null;
  let localSharpness = sharpness.valueAsNumber;

  try {
    const preferences = JSON.parse(localStorage.getItem('auravr-viewer') || '{}');
    if (['auto', 'orientation', 'off'].includes(preferences.tracking)) trackingMode.value = preferences.tracking;
    lensCorrection.checked = preferences.lensCorrection !== false;
    flipView.checked = preferences.flipView === true;
    followPcSharpness.checked = preferences.followPcSharpness !== false;
    if (Number.isFinite(preferences.sharpness)) {
      sharpness.value = preferences.sharpness;
      localSharpness = sharpness.valueAsNumber;
    }
  } catch {}
  let pcSharpness = localSharpness;
  sharpnessValue.textContent = `${sharpness.value}%`;

  function saveViewerPreferences() {
    try {
      localStorage.setItem('auravr-viewer', JSON.stringify({
        tracking: trackingMode.value,
        lensCorrection: lensCorrection.checked,
        flipView: flipView.checked,
        sharpness: localSharpness,
        followPcSharpness: followPcSharpness.checked
      }));
    } catch {}
    canvas.style.transform = flipView.checked ? 'rotate(180deg)' : '';
    renderFrame(null);
  }

  // Lens distortion parameters (updated live by PC Server)
  const lens = {
    k1: 0.34,
    k2: 0.14,
    scale: 1.0,
    ipdMm: 63.0,
    vOffset: 0.0,
    chroma: 0.012,
    width: 2560,
    height: 1440
  };

  // --- WebGL2 Cardboard SBS Barrel Distortion Renderer ---
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    desynchronized: false,
    powerPreference: 'high-performance'
  });

  const vsSource = `#version 300 es
  in vec2 a_pos;
  out vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }`;

  const fsSource = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 outColor;

  uniform sampler2D u_tex;
  uniform float u_k1;
  uniform float u_k2;
  uniform float u_scale;
  uniform float u_ipdShift;
  uniform float u_vOffset;
  uniform float u_chroma;
  uniform float u_eyeAspect;
  uniform float u_sharpness;
  uniform vec2 u_texelSize;

  vec3 sampleEye(vec2 uv, vec2 lower, vec2 upper) {
    return texture(u_tex, clamp(uv, lower, upper)).rgb;
  }

  vec2 distort(vec2 p, float rScale) {
    float r2 = dot(p, p);
    float f = (1.0 + u_k1 * r2 + u_k2 * r2 * r2) * rScale;
    return p * f;
  }

  void main() {
    bool isRight = v_uv.x >= 0.5;

    // Eye-local UV in [0, 1]
    float localX = isRight ? (v_uv.x - 0.5) * 2.0 : v_uv.x * 2.0;
    float localY = v_uv.y;

    // Shift lens center slightly inward/outward based on IPD
    float ipdCenter = isRight ? (0.5 - u_ipdShift) : (0.5 + u_ipdShift);
    vec2 p = vec2((localX - ipdCenter) * 2.0 * u_eyeAspect, (localY - (0.5 + u_vOffset)) * 2.0);
    p /= max(u_scale, 0.3);

    vec2 dG = distort(p, 1.0);
    float eyeBaseX = isRight ? 0.5 : 0.0;
    // Convert from lens coordinates to the appropriate half of the video texture.
    vec2 eyeCenter = vec2(eyeBaseX + 0.25, 0.5);
    vec2 delta = dG * vec2(0.25 / u_eyeAspect, -0.5);
    vec2 uv = eyeCenter + delta;
    vec2 lower = vec2(eyeBaseX, 0.0);
    vec2 upper = vec2(eyeBaseX + 0.5, 1.0);
    // Scale the filter radius with the lens warp and with video downsampling.
    vec2 radius = clamp(fwidth(uv) * 0.75, u_texelSize, u_texelSize * 3.0);

    if (any(lessThan(uv, lower)) || any(greaterThan(uv, upper))) {
      outColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }

    // Clamp samples to each eye's texel centers to keep the other eye out of the filter.
    vec2 sampleMin = lower + u_texelSize * 0.5;
    vec2 sampleMax = upper - u_texelSize * 0.5;
    vec3 center = sampleEye(uv, sampleMin, sampleMax);
    vec3 color = center;
    if (u_chroma != 0.0) {
      vec2 uvRed = uv + delta * u_chroma;
      vec2 uvBlue = uv - delta * u_chroma;
      color.r = all(greaterThanEqual(uvRed, lower)) && all(lessThanEqual(uvRed, upper))
        ? sampleEye(uvRed, sampleMin, sampleMax).r : 0.0;
      color.b = all(greaterThanEqual(uvBlue, lower)) && all(lessThanEqual(uvBlue, upper))
        ? sampleEye(uvBlue, sampleMin, sampleMax).b : 0.0;
    }

    if (u_sharpness > 0.0) {
      vec2 horizontal = vec2(radius.x, 0.0);
      vec2 vertical = vec2(0.0, radius.y);
      vec3 average = (
        sampleEye(uv - horizontal, sampleMin, sampleMax) + sampleEye(uv + horizontal, sampleMin, sampleMax) +
        sampleEye(uv - vertical, sampleMin, sampleMax) + sampleEye(uv + vertical, sampleMin, sampleMax)
      ) * 0.25;
      float detail = dot(center - average, vec3(0.2126, 0.7152, 0.0722));
      color += clamp(detail * u_sharpness, -0.10, 0.10);
    }

    outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }`;

  let program = null;
  let videoTex = null;
  let uniforms = {};
  let textureWidth = 2;
  let textureHeight = 1;

  function initGl() {
    if (program) return;
    if (!gl) {
      setupStatus.textContent = 'WebGL2 no disponible en este navegador.';
      return;
    }
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const error = gl.getShaderInfoLog(s);
        gl.deleteShader(s);
        throw new Error(error);
      }
      return s;
    };
    const vertex = compile(gl.VERTEX_SHADER, vsSource);
    const fragment = compile(gl.FRAGMENT_SHADER, fsSource);
    const linked = gl.createProgram();
    gl.attachShader(linked, vertex);
    gl.attachShader(linked, fragment);
    gl.linkProgram(linked);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(linked, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(linked);
      gl.deleteProgram(linked);
      throw new Error(error);
    }
    program = linked;
    gl.useProgram(program);

    const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    videoTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, videoTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // Initialize 2x1 placeholder
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array([15, 20, 35, 255, 15, 20, 35, 255]));

    for (const name of ['u_k1', 'u_k2', 'u_scale', 'u_ipdShift', 'u_vOffset', 'u_chroma', 'u_eyeAspect', 'u_sharpness', 'u_texelSize']) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    resizeCanvas();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(([entry]) => resizeCanvas(entry.devicePixelContentBoxSize?.[0]));
      try {
        observer.observe(canvas, { box: 'device-pixel-content-box' });
      } catch {
        observer.observe(canvas);
      }
    }
  }

  function resizeCanvas(pixelSize) {
    if (!program) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(2, pixelSize?.inlineSize ?? Math.round(canvas.clientWidth * dpr));
    const h = Math.max(2, pixelSize?.blockSize ?? Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      renderFrame();
    }
    viewerResolution.textContent = `Visor ${gl.drawingBufferWidth} × ${gl.drawingBufferHeight} px`;
  }

  function renderFrame(imageSource, width, height) {
    if (!program || gl.isContextLost()) return;
    if (imageSource) {
      gl.bindTexture(gl.TEXTURE_2D, videoTex);
      if (width === textureWidth && height === textureHeight) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, imageSource);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, imageSource);
        textureWidth = width;
        textureHeight = height;
      }
    }
    const eyeAspect = Math.max(0.4, (gl.drawingBufferWidth * 0.5) / Math.max(1, gl.drawingBufferHeight));
    const correction = lensCorrection.checked;
    gl.uniform1f(uniforms.u_k1, correction ? lens.k1 : 0);
    gl.uniform1f(uniforms.u_k2, correction ? lens.k2 : 0);
    gl.uniform1f(uniforms.u_scale, correction ? lens.scale : 1);
    gl.uniform1f(uniforms.u_ipdShift, correction ? (lens.ipdMm - 63.0) * 0.004 : 0);
    gl.uniform1f(uniforms.u_vOffset, correction ? lens.vOffset : 0);
    gl.uniform1f(uniforms.u_chroma, correction ? lens.chroma : 0);
    gl.uniform1f(uniforms.u_eyeAspect, eyeAspect);
    gl.uniform1f(uniforms.u_sharpness, sharpness.valueAsNumber / 100);
    gl.uniform2f(uniforms.u_texelSize, 1 / textureWidth, 1 / textureHeight);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // --- Video Decoder (WebCodecs H.264 Hardware + JPEG Fallback) ---
  let decoder = null;
  let waitingForKeyframe = true;
  let configuredKey = '';
  let h264Available = typeof VideoDecoder !== 'undefined' && typeof EncodedVideoChunk !== 'undefined';
  let decodedWidth = 0;
  let decodedHeight = 0;
  let decodedCodec = '';
  let lastFrameAt = 0;
  let sensorReceived = false;
  let lastKeyframeRequest = -1000;
  let jpegBusy = false;
  let rxFrames = 0;
  let lastFpsTick = performance.now();
  let currentFps = 0;
  let pingMs = 0;
  let pendingVideo = null;
  let videoPresentation = null;

  function resetDecoder() {
    if (decoder && decoder.state !== 'closed') decoder.close();
    decoder = null;
    configuredKey = '';
    waitingForKeyframe = true;
  }

  function requestKeyframe() {
    const now = performance.now();
    if (ws?.readyState === WebSocket.OPEN && now - lastKeyframeRequest >= 250) {
      lastKeyframeRequest = now;
      ws.send(JSON.stringify({ type: 'request_keyframe' }));
    }
  }

  function avcCodecFromSps(data) {
    for (let i = 0; i + 6 < data.length; i++) {
      if (data[i] !== 0 || data[i + 1] !== 0) continue;
      const nal = data[i + 2] === 1 ? i + 3
        : data[i + 2] === 0 && data[i + 3] === 1 ? i + 4 : -1;
      if (nal >= 0 && nal + 3 < data.length && (data[nal] & 31) === 7) {
        return 'avc1.' + Array.from(data.subarray(nal + 1, nal + 4), b => b.toString(16).padStart(2, '0')).join('');
      }
    }
    return null;
  }

  function useJpeg(error) {
    console.warn('H.264:', error);
    resetDecoder();
    h264Available = false;
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'caps', webcodecs: false }));
    }
  }

  function showVideoFrame(frame, w, h, codec) {
    if (!gl || gl.isContextLost()) return;
    renderFrame(frame, w, h);
    decodedWidth = w;
    decodedHeight = h;
    decodedCodec = codec;
    lastFrameAt = performance.now();
    rxFrames++;
  }

  function queueVideoFrame(frame, width, height, codec) {
    pendingVideo?.frame.close();
    pendingVideo = { frame, width, height, codec };
    if (videoPresentation !== null) return;
    videoPresentation = requestAnimationFrame(() => {
      videoPresentation = null;
      const next = pendingVideo;
      pendingVideo = null;
      try {
        showVideoFrame(next.frame, next.width, next.height, next.codec);
      } finally {
        next.frame.close();
      }
    });
  }

  function configureH264(w, h, codec) {
    resetDecoder();
    configuredKey = `${w}x${h}:${codec}`;
    const active = new VideoDecoder({
      output: (frame) => {
        if (decoder === active) {
          queueVideoFrame(frame, frame.displayWidth, frame.displayHeight, 'H.264');
        } else {
          frame.close();
        }
      },
      error: (error) => {
        if (decoder === active) useJpeg(error);
      }
    });
    decoder = active;
    decoder.configure({
      codec,
      codedWidth: w,
      codedHeight: h,
      hardwareAcceleration: 'prefer-hardware',
      optimizeForLatency: true
    });
  }

  function handleVideoPacket(buf) {
    if (buf.byteLength <= 10) return;
    const view = new DataView(buf);
    const codec = view.getUint8(0);
    const flags = view.getUint8(1);
    const w = view.getUint16(2, true);
    const h = view.getUint16(4, true);
    const tsMs = view.getUint32(6, true);
    const payload = new Uint8Array(buf, 10);
    lens.width = w;
    lens.height = h;

    if (codec === 1) {
      if (!h264Available) return;
      const isKey = (flags & 1) !== 0;
      if (isKey) {
        const avcCodec = avcCodecFromSps(payload);
        if (!avcCodec) {
          resetDecoder();
          requestKeyframe();
          return;
        }
        try {
          if (decoder?.state !== 'configured' || configuredKey !== `${w}x${h}:${avcCodec}` || decoder.decodeQueueSize > 3) {
            configureH264(w, h, avcCodec);
          }
        } catch (error) {
          useJpeg(error);
          return;
        }
        waitingForKeyframe = false;
      } else if (waitingForKeyframe || !decoder || decoder.decodeQueueSize > 3) {
        resetDecoder();
        requestKeyframe();
        return;
      }
      try {
        decoder.decode(new EncodedVideoChunk({
          type: isKey ? 'key' : 'delta',
          timestamp: tsMs * 1000,
          data: payload
        }));
      } catch (error) {
        useJpeg(error);
      }
    } else if (codec === 2) {
      if (decoder) resetDecoder();
      if (jpegBusy) return;
      jpegBusy = true;
      const sourceSocket = ws;
      createImageBitmap(new Blob([payload], { type: 'image/jpeg' }))
        .then(bmp => {
          if (ws === sourceSocket && ws.readyState === WebSocket.OPEN) {
            queueVideoFrame(bmp, bmp.width, bmp.height, 'JPEG');
          } else {
            bmp.close();
          }
        })
        .catch(() => {})
        .finally(() => { jpegBusy = false; });
    }
  }

  // --- Low-Latency WebAudio PCM16 Player ---
  let audioCtx = null;
  let nextAudioTime = 0;

  function initAudio() {
    if (audioCtx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = new Ctx({ latencyHint: 'interactive' });
  }

  function handleAudioPacket(buf) {
    if (!audioCtx || audioCtx.state !== 'running') return;
    const view = new DataView(buf);
    const channels = view.getUint8(1);
    const sampleRate = view.getUint32(2, true);
    const int16 = new Int16Array(buf, 6);
    const frames = Math.floor(int16.length / channels);
    if (frames <= 0) return;

    const abuf = audioCtx.createBuffer(channels, frames, sampleRate);
    for (let c = 0; c < channels; c++) {
      const chData = abuf.getChannelData(c);
      for (let i = 0; i < frames; i++) {
        chData[i] = int16[i * channels + c] / 32768.0;
      }
    }
    const src = audioCtx.createBufferSource();
    src.buffer = abuf;
    src.connect(audioCtx.destination);
    const now = audioCtx.currentTime;
    if (nextAudioTime < now || nextAudioTime > now + 0.12) {
      nextAudioTime = now + 0.025;
    }
    src.start(nextAudioTime);
    nextAudioTime += abuf.duration;
  }

  // --- Head Tracking (Quaternion Math for Cardboard Landscape) ---
  function qMul(a, b) {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
    ];
  }

  // Rotate ENU world (+Z up, +Y north) -> OpenVR (+Y up, -Z north) = -90 deg around X
  const Q_ENU_TO_OPENVR = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];
  const posePacket = new ArrayBuffer(28);
  const legacyPosePacket = new Uint8Array(posePacket, 0, 20);
  const poseView = new DataView(posePacket);
  let timestampedPose = false;
  poseView.setUint8(0, 0x10);

  function getScreenAngle() {
    if (screen.orientation && typeof screen.orientation.angle === 'number') {
      return screen.orientation.angle;
    }
    return typeof window.orientation === 'number' ? window.orientation : 90;
  }

  function sendSensorEnuQuat(qEnu, sampleTime) {
    if (!qEnu || !Array.from(qEnu).every(Number.isFinite)) return;
    sensorReceived = true;
    if (!ws || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount >= posePacket.byteLength) return;
    const angle = getScreenAngle();
    // Map OpenVR HMD axes to phone local axes based on screen rotation
    let qHeadToPhone;
    if (angle === 270 || angle === -90) {
      qHeadToPhone = [0, 0, Math.SQRT1_2, Math.SQRT1_2]; // +90 deg around Z
    } else if (angle === 0) {
      qHeadToPhone = [0, 0, 0, 1];
    } else {
      qHeadToPhone = [0, 0, -Math.SQRT1_2, Math.SQRT1_2]; // -90 deg around Z (standard Cardboard landscape-left)
    }
    const q = qMul(Q_ENU_TO_OPENVR, qMul(qEnu, qHeadToPhone));
    poseView.setFloat32(4, q[0], true);
    poseView.setFloat32(8, q[1], true);
    poseView.setFloat32(12, q[2], true);
    poseView.setFloat32(16, q[3], true);
    const now = performance.now();
    poseView.setFloat64(20, Number.isFinite(sampleTime) && Math.abs(sampleTime - now) < 1000 ? sampleTime : now, true);
    ws.send(timestampedPose ? posePacket : legacyPosePacket);
  }

  function eulerToEnuQuat(alphaDeg, betaDeg, gammaDeg) {
    // W3C DeviceOrientation intrinsic Z-X'-Y''
    const d2r = Math.PI / 180;
    const z = (alphaDeg || 0) * d2r * 0.5;
    const x = (betaDeg || 0) * d2r * 0.5;
    const y = (gammaDeg || 0) * d2r * 0.5;
    const cz = Math.cos(z), sz = Math.sin(z);
    const cx = Math.cos(x), sx = Math.sin(x);
    const cy = Math.cos(y), sy = Math.sin(y);
    return [
      sx * cy * cz - cx * sy * sz,
      cx * sy * cz + sx * cy * sz,
      cx * cy * sz + sx * sy * cz,
      cx * cy * cz - sx * sy * sz
    ];
  }

  async function startSensors() {
    if (sensorActive || trackingMode.value === 'off') return;
    sensorActive = true;

    // iOS 13+ permission
    if (typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        await DeviceOrientationEvent.requestPermission();
      } catch {}
    }

    // Prefer Generic Sensor API (RelativeOrientationSensor -> low drift hardware fusion)
    const SensorCtor = trackingMode.value === 'auto' &&
      (window.RelativeOrientationSensor || window.AbsoluteOrientationSensor);
    if (SensorCtor) {
      try {
        const sensor = new SensorCtor({ frequency: 120, referenceFrame: 'device' });
        orientationSensor = sensor;
        sensor.addEventListener('reading', () => {
          if (orientationSensor === sensor) sendSensorEnuQuat(sensor.quaternion, sensor.timestamp);
        });
        sensor.addEventListener('error', () => {
          if (orientationSensor === sensor) {
            sensor.stop();
            orientationSensor = null;
            window.addEventListener('deviceorientation', onDeviceOrientation, true);
          }
        });
        sensor.start();
        return;
      } catch {}
    }

    window.addEventListener('deviceorientation', onDeviceOrientation, true);
  }

  trackingMode.addEventListener('change', () => {
    saveViewerPreferences();
    orientationSensor?.stop();
    orientationSensor = null;
    window.removeEventListener('deviceorientation', onDeviceOrientation, true);
    sensorActive = false;
    sensorReceived = false;
    if (ws) void startSensors();
  });
  lensCorrection.addEventListener('change', saveViewerPreferences);
  flipView.addEventListener('change', saveViewerPreferences);
  canvas.style.transform = flipView.checked ? 'rotate(180deg)' : '';

  function onDeviceOrientation(ev) {
    if (![ev.alpha, ev.beta, ev.gamma].every(Number.isFinite)) return;
    sendSensorEnuQuat(eulerToEnuQuat(ev.alpha, ev.beta, ev.gamma), ev.timeStamp);
  }

  // --- WebSocket Connection ---
  function connectWebSocket() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/ws`;
    setupStatus.textContent = `Conectando a ${url}...`;
    ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';

    ws.onopen = () => {
      lastFrameAt = 0;
      h264Available = typeof VideoDecoder !== 'undefined' && typeof EncodedVideoChunk !== 'undefined';
      setupStatus.textContent = 'Conectado. Esperando video de la PC.';
      ws.send(JSON.stringify({
        type: 'caps',
        webcodecs: h264Available
      }));
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'lens') {
            timestampedPose = msg.timestampedPose === true;
            lens.k1 = msg.k1;
            lens.k2 = msg.k2;
            lens.scale = msg.scale;
            lens.ipdMm = msg.ipdMm;
            lens.vOffset = msg.vOffset;
            lens.chroma = msg.chroma;
            lens.width = msg.width;
            lens.height = msg.height;
            if (Number.isFinite(msg.sharpness) && pcSharpness !== msg.sharpness) {
              pcSharpness = msg.sharpness;
              if (followPcSharpness.checked) updateSharpness();
            }
          } else if (msg.type === 'pong') {
            pingMs = Math.round(performance.now() - msg.t);
          }
        } catch {}
        return;
      }

      const buf = ev.data;
      if (buf.byteLength < 6) return;
      const pktType = new DataView(buf).getUint8(0);
      if (pktType === 1 || pktType === 2) {
        handleVideoPacket(buf);
      } else if (pktType === 3) {
        handleAudioPacket(buf);
      }
    };

    ws.onclose = () => {
      resetDecoder();
      timestampedPose = false;
      if (videoPresentation !== null) cancelAnimationFrame(videoPresentation);
      videoPresentation = null;
      pendingVideo?.frame.close();
      pendingVideo = null;
      lastFrameAt = 0;
      pingMs = 0;
      setupStatus.textContent = 'Desconectado. Reintentando...';
      setTimeout(connectWebSocket, 1500);
    };
  }

  function sendRecenter() {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'recenter' }));
    }
  }

  async function requestImmersive() {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {}
    try {
      if (screen.orientation && screen.orientation.lock) {
        await screen.orientation.lock('landscape');
      }
    } catch {}
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch {}
  }

  function showHudTemporarily() {
    hudBar.classList.remove('hidden');
    clearTimeout(hudHideTimer);
    if (!sharpnessPanel.hidden) return;
    hudHideTimer = setTimeout(() => {
      hudBar.classList.add('hidden');
    }, 3500);
  }

  btnEnterVr.addEventListener('click', async () => {
    if (!gl) {
      setupStatus.textContent = 'Este navegador necesita WebGL 2 para mostrar el visor.';
      return;
    }
    try {
      initGl();
    } catch (error) {
      console.error('WebGL:', error);
      setupStatus.textContent = 'El navegador no pudo iniciar el visor WebGL.';
      return;
    }
    initAudio();
    const sensors = startSensors();
    const immersive = requestImmersive();
    if (audioCtx && audioCtx.state === 'suspended') {
      try { await audioCtx.resume(); } catch {}
    }
    await Promise.all([immersive, sensors]);
    connectWebSocket();
    overlay.classList.add('hidden');
    showHudTemporarily();
    renderFrame(null);
  });

  btnRecenterSetup.addEventListener('click', sendRecenter);
  btnHudRecenter.addEventListener('click', (e) => { e.stopPropagation(); sendRecenter(); });
  btnHudFullscreen.addEventListener('click', (e) => { e.stopPropagation(); requestImmersive(); });
  function setSharpnessPanel(open) {
    sharpnessPanel.hidden = !open;
    btnHudSharpness.setAttribute('aria-expanded', String(open));
    showHudTemporarily();
  }

  btnHudSharpness.addEventListener('click', () => setSharpnessPanel(sharpnessPanel.hidden));
  btnCloseSharpness.addEventListener('click', () => {
    setSharpnessPanel(false);
    btnHudSharpness.focus({ preventScroll: true });
  });
  function updateSharpness() {
    sharpness.value = followPcSharpness.checked ? pcSharpness : localSharpness;
    sharpnessValue.textContent = `${sharpness.value}%`;
    renderFrame();
  }

  sharpness.addEventListener('input', () => {
    localSharpness = sharpness.valueAsNumber;
    followPcSharpness.checked = false;
    updateSharpness();
  });
  sharpness.addEventListener('change', saveViewerPreferences);
  followPcSharpness.addEventListener('change', () => {
    updateSharpness();
    saveViewerPreferences();
  });

  btnHudMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!sharpnessPanel.hidden) setSharpnessPanel(false);
    overlay.classList.remove('hidden');
  });

  // Tap screen in VR to reveal HUD; double-tap to recenter!
  let lastTap = 0;
  canvas.addEventListener('click', () => {
    const now = performance.now();
    if (now - lastTap < 320) {
      sendRecenter();
    }
    lastTap = now;
    showHudTemporarily();
  });

  window.addEventListener('resize', () => resizeCanvas());

  // Telemetry & Ping loop
  setInterval(() => {
    const now = performance.now();
    const dt = (now - lastFpsTick) / 1000;
    if (dt >= 1.0) {
      currentFps = Math.round(rxFrames / dt);
      rxFrames = 0;
      lastFpsTick = now;
      const connected = ws?.readyState === WebSocket.OPEN;
      const receiving = connected && lastFrameAt > 0 && now - lastFrameAt < 2500;
      const tracking = sensorReceived || trackingMode.value === 'off' ? '' : ' · Sin giroscopio';
      hudStats.textContent = receiving
        ? `${decodedWidth}×${decodedHeight} · ${decodedCodec} · ${currentFps} FPS · ${pingMs} ms${tracking}`
        : connected ? 'Esperando video de la PC' : 'Reconectando con la PC';
      if (connected) {
        setupStatus.textContent = !window.isSecureContext
          ? 'Para usar el giroscopio y H.264, abre el enlace HTTPS de la PC o usa localhost por USB ADB.'
          : receiving ? hudStats.textContent : 'Conectado. Esperando video de la PC.';
      }
    }
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
    }
  }, 1000);
})();
