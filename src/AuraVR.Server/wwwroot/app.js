import { localize, tr } from './i18n.mjs';
import { readVioPairing } from './vio-pairing.mjs?v=2';
import { AndroidViewerSocket } from './android-viewer-socket.mjs';
import { videoNames, decoderConfig, codecFromKey, supportsVideo } from './video-codecs.mjs';
import { HandTrial } from './hand-trial.mjs';

await localize();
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
  const btnHudHands = document.getElementById('btnHudHands');
  const btnHandControls = document.getElementById('btnHandControls');
  const handStatus = document.getElementById('handStatus');
  const swapHands = document.getElementById('swapHands');
  const sharpnessPanel = document.getElementById('sharpnessPanel');
  const sharpness = document.getElementById('sharpness');
  const sharpnessValue = document.getElementById('sharpnessValue');
  const followPcSharpness = document.getElementById('followPcSharpness');
  const btnCloseSharpness = document.getElementById('btnCloseSharpness');
  const viewerResolution = document.getElementById('viewerResolution');
  const trackingMode = document.getElementById('trackingMode');
  const lensCorrection = document.getElementById('lensCorrection');
  const flipView = document.getElementById('flipView');
  const handLens = document.getElementById('handLens');
  const lensStatus = document.getElementById('lensStatus');
  const wideFov = document.getElementById('wideFov');
  const wideFovLabel = document.getElementById('wideFovLabel');
  const panelSize = document.getElementById('panelSize');
  const panelSizeLabel = document.getElementById('panelSizeLabel');
  const smoothGradients = document.getElementById('smoothGradients');
  const vioStatus = document.getElementById('vioStatus');
  const vioPairingControls = document.getElementById('vioPairingControls');
  const btnPairVio = document.getElementById('btnPairVio');
  const btnCopyVioLink = document.getElementById('btnCopyVioLink');
  const vioLink = document.getElementById('vioLink');
  const vioPairingHelp = document.getElementById('vioPairingHelp');
  const handLensControls = document.getElementById('handLensControls');
  const embeddedViewer = new URLSearchParams(location.search).get('auravrViewer') === '1';
  document.getElementById('downloadViewerCert').hidden = embeddedViewer;
  btnHudFullscreen.hidden = embeddedViewer;
  let vioPairing = readVioPairing();
  let vioAvailable = null;
  let vioHandsAvailable = false;
  let hasVioHandsStatus = false;
  let vioState = 'idle';
  let vioSubscription = false;
  let nativeHandsRequested = false;

  function updateVioPairingControls(open) {
    vioPairingControls.hidden = embeddedViewer || !vioPairing;
    if (open && !vioPairingControls.hidden) vioPairingControls.closest('details').open = true;
  }

  updateVioPairingControls(true);
  btnPairVio.addEventListener('click', () => {
    if (vioPairing) location.assign(vioPairing.androidLink);
  });
  btnCopyVioLink.addEventListener('click', async () => {
    if (!vioPairing) return;
    const link = vioPairing.viewerLink;
    vioPairingHelp.hidden = false;
    try {
      await navigator.clipboard.writeText(link);
      vioPairingHelp.textContent = tr('Enlace copiado. Pégalo en AuraVR VIO.');
    } catch {
      vioLink.value = link;
      vioLink.hidden = false;
      vioLink.focus();
      vioLink.select();
      vioPairingHelp.textContent = tr('Selecciona y copia el enlace para pegarlo en AuraVR VIO.');
    }
  });

  let ws = null;
  let wakeLock = null;
  let sensorActive = false;
  let orientationSensor = null;
  let hudHideTimer = null;
  let cameraControllersAllowed = false;
  let cameraOpticalPosition = false;
  let localSharpness = sharpness.valueAsNumber;

  window.addEventListener('hashchange', () => {
    if (!location.hash.startsWith('#vio=')) return;
    vioPairing = readVioPairing();
    vioLink.hidden = vioPairingHelp.hidden = true;
    vioLink.value = '';
    updateVioPairingControls(true);
    if (ws?.readyState === WebSocket.OPEN) sendViewerCaps();
  });

  try {
    const preferences = JSON.parse(localStorage.getItem('auravr-viewer') || '{}');
    if (['auto', 'orientation', 'off'].includes(preferences.tracking)) trackingMode.value = preferences.tracking;
    lensCorrection.checked = preferences.lensCorrection !== false;
    flipView.checked = preferences.flipView === true;
    swapHands.checked = preferences.swapHands === true;
    if (preferences.handLens?.startsWith('device:'))
      handLens.add(new Option(tr('Lente seleccionada anteriormente'), preferences.handLens));
    handLens.value = preferences.handLens;
    if (!handLens.value) handLens.value = 'auto';
    if (preferences.wideFov >= 60 && preferences.wideFov <= 150) wideFov.value = preferences.wideFov;
    if (preferences.panelSize >= 4 && preferences.panelSize <= 9) panelSize.value = preferences.panelSize;
    smoothGradients.checked = preferences.smoothGradients !== false;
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
        swapHands: swapHands.checked,
        handLens: handLens.value,
        wideFov: wideFov.valueAsNumber,
        panelSize: panelSize.valueAsNumber,
        smoothGradients: smoothGradients.checked,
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
  uniform float u_inputRadius;
  uniform vec2 u_projectionTan;
  uniform float u_maxTan;
  uniform bool u_smoothGradients;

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
    p *= u_inputRadius / max(u_scale, 0.3);

    vec2 dG = distort(p, 1.0);
    float eyeBaseX = isRight ? 0.5 : 0.0;
    // Convert from lens coordinates to the appropriate half of the video texture.
    vec2 eyeCenter = vec2(eyeBaseX + 0.25, 0.5);
    vec2 delta = dG * vec2(0.25, -0.5) / u_projectionTan;
    vec2 uv = eyeCenter + delta;
    vec2 lower = vec2(eyeBaseX, 0.0);
    vec2 upper = vec2(eyeBaseX + 0.5, 1.0);
    // Scale the filter radius with the lens warp and with video downsampling.
    vec2 radius = clamp(fwidth(uv) * 0.75, u_texelSize, u_texelSize * 3.0);

    if (any(greaterThan(abs(dG), vec2(u_maxTan))) || any(lessThan(uv, lower)) || any(greaterThan(uv, upper))) {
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

    if (u_smoothGradients) {
      vec2 offset = max(radius, u_texelSize) * 3.0;
      vec3 a = sampleEye(uv + offset, sampleMin, sampleMax);
      vec3 b = sampleEye(uv - offset, sampleMin, sampleMax);
      vec3 c = sampleEye(uv + vec2(offset.x, -offset.y), sampleMin, sampleMax);
      vec3 d = sampleEye(uv + vec2(-offset.x, offset.y), sampleMin, sampleMax);
      vec3 span = max(max(max(a,b),max(c,d)),center) - min(min(min(a,b),min(c,d)),center);
      float contrast = max(span.r, max(span.g,span.b)) * 255.0;
      float blend = smoothstep(0.1, 1.0, contrast) * (1.0 - smoothstep(3.0, 7.0, contrast));
      // A fixed sub-level dither rounds fractional tones without flicker between frames.
      float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
      color += blend * ((a+b+c+d)*0.25 - center + noise / 255.0);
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
      setupStatus.textContent = tr('WebGL2 no disponible en este navegador.');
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

    for (const name of ['u_k1', 'u_k2', 'u_scale', 'u_ipdShift', 'u_vOffset', 'u_chroma', 'u_eyeAspect', 'u_sharpness', 'u_texelSize',
      'u_inputRadius', 'u_projectionTan', 'u_maxTan', 'u_smoothGradients']) {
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
    viewerResolution.textContent = `${tr('Visor')} ${gl.drawingBufferWidth} × ${gl.drawingBufferHeight} px`;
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
    const physical = correction && lens.screenToLensMm > 0;
    // The Cardboard profile uses distances on the display and tangents of optical angles.
    const panelHeight = (panelSize.valueAsNumber || 6.67) * 25.4 / Math.hypot(2 * eyeAspect, 1);
    const panelWidth = panelHeight * 2 * eyeAspect;
    const tanY = physical ? Math.tan(lens.projectionFov * Math.PI / 360) : 1;
    const tanX = physical ? tanY * (lens.width / 2) / lens.height : eyeAspect;
    gl.uniform1f(uniforms.u_inputRadius, physical ? panelHeight / (2 * lens.screenToLensMm) : 1);
    gl.uniform2f(uniforms.u_projectionTan, tanX, tanY);
    gl.uniform1f(uniforms.u_maxTan, physical ? Math.tan(lens.lensFov * Math.PI / 360) : 1000);
    gl.uniform1i(uniforms.u_smoothGradients, smoothGradients.checked ? 1 : 0);
    gl.uniform1f(uniforms.u_k1, correction ? lens.k1 : 0);
    gl.uniform1f(uniforms.u_k2, correction ? lens.k2 : 0);
    gl.uniform1f(uniforms.u_scale, correction ? lens.scale : 1);
    const shift = physical ? 0.5 - lens.ipdMm / panelWidth : (lens.ipdMm - 63.0) * 0.004;
    // Cardboard assumes a 3 mm display border for bottom-aligned trays.
    const trayOffset = physical ? (lens.trayToLensMm - 3) / panelHeight - 0.5 : 0;
    gl.uniform1f(uniforms.u_ipdShift, correction ? shift : 0);
    gl.uniform1f(uniforms.u_vOffset, correction ? trayOffset + lens.vOffset : 0);
    gl.uniform1f(uniforms.u_chroma, correction ? lens.chroma : 0);
    gl.uniform1f(uniforms.u_eyeAspect, eyeAspect);
    gl.uniform1f(uniforms.u_sharpness, sharpness.valueAsNumber / 100);
    gl.uniform2f(uniforms.u_texelSize, 1 / textureWidth, 1 / textureHeight);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // --- Video Decoder (WebCodecs + JPEG) ---
  let decoder = null;
  let waitingForKeyframe = true;
  let configuredKey = '';
  let webCodecsAvailable = false;
  let extraCodec = 0;
  let activeCodec = 0;
  let probeKey = '';
  let probeVersion = 0;
  let stalledSince = 0;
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
    activeCodec = 0;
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

  async function negotiateVideo(id, w, h) {
    const key = [id, w, h].join(':');
    if (!webCodecsAvailable || probeKey === key) return;
    probeKey = key;
    const version = ++probeVersion;
    const supported = await supportsVideo(id, w, h);
    if (version !== probeVersion || ws?.readyState !== WebSocket.OPEN) return;
    const next = supported ? id : 0;
    if (next === extraCodec) return;
    extraCodec = next;
    sendViewerCaps();
  }

  function rejectVideo(id, error) {
    console.warn(videoNames[id], error);
    resetDecoder();
    stalledSince = 0;
    ++probeVersion;
    extraCodec = 0;
    if (id === 1) webCodecsAvailable = false;
    if (ws?.readyState === WebSocket.OPEN) sendViewerCaps();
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

  function configureVideo(w, h, codec, id) {
    resetDecoder();
    configuredKey = `${w}x${h}:${codec}`;
    activeCodec = id;
    const active = new VideoDecoder({
      output: (frame) => {
        if (decoder === active) {
          stalledSince = 0;
          queueVideoFrame(frame, frame.displayWidth, frame.displayHeight, videoNames[id]);
        } else {
          frame.close();
        }
      },
      error: (error) => {
        if (decoder === active) rejectVideo(id, error);
      }
    });
    decoder = active;
    decoder.configure(decoderConfig(codec, w, h));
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

    if (codec === 1 || codec === 4 || codec === 5) {
      if (!webCodecsAvailable || (codec !== 1 && codec !== extraCodec)) return;
      if (codec !== 1) {
        // Some decoders accept configure() but never yield a frame.
        if (!stalledSince) stalledSince = performance.now();
        else if (performance.now() - stalledSince > 2500) {
          rejectVideo(codec, 'Decoder stalled');
          return;
        }
      } else stalledSince = 0;
      const isKey = (flags & 1) !== 0;
      if (isKey) {
        const profile = codecFromKey(codec, payload);
        if (!profile) {
          resetDecoder();
          requestKeyframe();
          return;
        }
        try {
          if (decoder?.state !== 'configured' || configuredKey !== `${w}x${h}:${profile}` || decoder.decodeQueueSize > 3) {
            configureVideo(w, h, profile, codec);
          }
        } catch (error) {
          rejectVideo(codec, error);
          return;
        }
        waitingForKeyframe = false;
      } else if (waitingForKeyframe || !decoder || activeCodec !== codec || decoder.decodeQueueSize > 3) {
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
        rejectVideo(codec, error);
      }
    } else if (codec === 2) {
      if (decoder) resetDecoder();
      stalledSince = 0;
      if (jpegBusy) return;
      jpegBusy = true;
      const sourceSocket = ws;
      createImageBitmap(new Blob([payload], { type: 'image/jpeg' }))
        .then(bmp => {
          if (ws === sourceSocket && ws.readyState === WebSocket.OPEN && !decoder) {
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

  let lastOrientation = null;
  function sendSensorEnuQuat(qEnu, sampleTime) {
    if (!qEnu || !Array.from(qEnu).every(Number.isFinite)) return;
    lastOrientation = qEnu;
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
  smoothGradients.addEventListener('change', saveViewerPreferences);
  panelSize.addEventListener('change', () => {
    if (!panelSize.value || !panelSize.validity.valid) panelSize.value = '6.67';
    saveViewerPreferences();
  });
  flipView.addEventListener('change', saveViewerPreferences);
  canvas.style.transform = flipView.checked ? 'rotate(180deg)' : '';

  function onDeviceOrientation(ev) {
    if (![ev.alpha, ev.beta, ev.gamma].every(Number.isFinite)) return;
    sendSensorEnuQuat(eulerToEnuQuat(ev.alpha, ev.beta, ev.gamma), ev.timeStamp);
  }

  const handPacket = new ArrayBuffer(92);
  const handView = new DataView(handPacket);
  handView.setUint8(0, 0x11);

  function describeHand(hand, left) {
    if (!hand) return null;
    const buttons = [[2, tr('gatillo')], [4, tr('agarre')], [8, left ? 'X' : 'A'], [16, left ? 'Y' : 'B'],
      [32, 'joystick'], [64, tr('clic del joystick')], [128, tr('Menú')], [256, tr('Sistema')], [512, tr('reposapulgar')]];
    const pressed = buttons.filter(([flag]) => hand.flags & flag).map(([, name]) => name);
    return (left ? tr('Izquierda') : tr('Derecha')) + ' · ' + (pressed.join(' + ') || tr('visible'));
  }

  let lastHandPacket = -Infinity;
  let resumeHands = false;
  let handLinkTimer = null;
  const trial = new HandTrial();
  let sensorStats = "", lastStatsQuery = -Infinity;
  const palmToggle = document.getElementById("palmMotion");
  document.getElementById("palmMotionLabel").hidden = location.origin !== "https://visor.auravr.invalid";
  const fastToggle = document.getElementById("fastPalm");
  document.getElementById("fastPalmLabel").hidden = document.getElementById("palmMotionLabel").hidden;
  let selectedShareRate = fastToggle.value;
  fastToggle.onchange = async () => {
    fastToggle.disabled = true;
    try {
      const response = await fetch("/palm-motion?rate=" + fastToggle.value, {cache:"no-store"});
      if (!response.ok) throw Error();
      selectedShareRate = fastToggle.value;
      trial.resetMetrics();
    } catch { fastToggle.value = selectedShareRate; }
    finally { fastToggle.disabled = false; }
  };
  const reportButton = document.getElementById("copyHandReport");
  if (window.AuraHandReport) reportButton.textContent = tr("Guardar informe de manos");
  reportButton.onclick = async () => {
    const report = [document.getElementById("handTrialStats").textContent,
      tr("Búsqueda por brazos ") + (armAssist.checked ? tr("activada") : tr("apagada")) + " · " + document.getElementById("armStatus").textContent,
      "OpenCV " + (palmToggle.checked ? tr("activado") : tr("apagado")) + tr(" · cámara compartida solicitada ") + fastToggle.value + " FPS",
      ...trial.records].join("\n");
    if (window.AuraHandReport) { window.AuraHandReport.postMessage(report); return; }
    try { await navigator.clipboard.writeText(report); trialHint.textContent = tr("Informe copiado."); }
    catch { document.getElementById("handTrialHint").textContent = report; }
  };
  palmToggle.onchange = async () => {
    palmToggle.disabled = true;
    try {
      const response = await fetch("/palm-motion?enable=" + Number(palmToggle.checked), {cache:"no-store"});
      if (!response.ok) throw Error();
      handCamera.palmMotion = palmToggle.checked;
      trial.resetMetrics();
    } catch { palmToggle.checked = handCamera.palmMotion === true; }
    finally { palmToggle.disabled = false; }
  };
  const trialPanel = document.getElementById('handTrial');
  const trialHint = document.getElementById('handTrialHint');
  let delivery = null;
  for (const kind of ['regreso', 'profundidad']) {
    document.getElementById('handTrial-' + kind).addEventListener('click', () => {
      const side = document.getElementById('handTrialSide').selectedIndex;
      trialHint.textContent = trial.start(kind, side, performance.now());
    });
  }
  function sendCameraHands(hands, capturedAt, heartbeat = false, coastingHands, nativeReceivedAt, detectionOnly = false) {
    const native = Number.isFinite(nativeReceivedAt);
    if (hands && !heartbeat) {
      const now = performance.now();
      trial.observe(hands, now, now - (native ? nativeReceivedAt : capturedAt));
    }
    if (detectionOnly) {
      const sides = hands.map((hand, index) => hand && (index ? tr('derecha') : tr('izquierda'))).filter(Boolean);
      handStatus.textContent = (sides.length ? tr('Detectada: ') + sides.join(' / ') : tr('Buscando manos')) +
        tr(' · esperando posición del visor.');
      return;
    }
    const age = hands ? performance.now() - (native ? nativeReceivedAt : capturedAt) : 0;
    if (!ws || ws.readyState !== WebSocket.OPEN ||
        (hands && (!cameraControllersAllowed || age > 320 || ws.bufferedAmount > 1024))) return;
    handView.setUint8(1, native ? (hands ? 2 : 3) : (hands ? 1 : 0));
    handView.setUint16(2, native ? 0 : Math.max(0, Math.round(age)), true);
    handView.setFloat64(84, capturedAt, true);
    for (let i = 0; i < 2; i++) {
      const offset = 4 + i * 40;
      const hand = hands?.[i] ?? (cameraOpticalPosition ? coastingHands?.[i] : null);
      handView.setUint32(offset, hand?.flags ?? 0, true);
      if (!hand) continue;
      const values = [...hand.position, ...hand.rotation, ...hand.stick];
      values.forEach((value, field) => handView.setFloat32(offset + 4 + field * 4, value, true));
    }
    ws.send(handPacket);
    lastHandPacket = performance.now();
    if (hands && !heartbeat) {
      const label = hands[0] && hands[1] ? tr('Manos') + ' · 2/2' : hands[0] ? tr('Manos · Izq.') : hands[1] ? tr('Manos · Der.') : tr('Manos') + ' · 0/2';
      if (btnHudHands.textContent !== label) btnHudHands.textContent = label;
      const status = hands.map((hand, index) => describeHand(hand, index === 0)).filter(Boolean).join('  /  ')
        || tr('Buscando las manos delante de la cámara…');
      if (handStatus.textContent !== status) handStatus.textContent = status;
    }
  }

  function updateHandsButtons(state = 'active', message) {
    if (message) handStatus.textContent = message;
    const active = state !== 'idle' && handCamera.handsEnabled;
    const allowed = cameraControllersAllowed && (!handCamera.useNative || vioHandsAvailable);
    btnHandControls.disabled = !allowed;
    btnHudHands.hidden = !allowed;
    btnHandControls.textContent = active ? tr('Desactivar mandos por cámara') : tr('Activar mandos por cámara');
    btnHudHands.textContent = active && state === 'loading' ? tr('Cargando manos…') : tr('Manos');
    for (const button of [btnHandControls, btnHudHands]) button.setAttribute('aria-pressed', String(active));
  }

  const handCamera = new AuraHandCamera(sendCameraHands, (state, message) => {
    updateHandsButtons(state, message);
    syncVioHands();
  }, (devices, message) => {
    const mode = handLens.value;
    while (handLens.options.length > 2) handLens.remove(2);
    devices.forEach((d, i) => handLens.add(new Option(tr('Manual · ') + (d.label || tr('Cámara ') + (i + 1)), 'device:' + d.deviceId)));
    if (mode.startsWith('device:') && !devices.some(d => 'device:' + d.deviceId === mode))
      handLens.add(new Option(tr('Lente guardada (no disponible)'), mode));
    handLens.value = mode;
    lensStatus.textContent = message;
  }, () => trial.frame(performance.now()));
  handCamera.handsEnabled = false;
  handCamera.swapHands = swapHands.checked;
  const gripOption = document.getElementById("threeFingerGrip");
  handCamera.threeFingerGrip = gripOption.checked;
  gripOption.onchange = () => { handCamera.threeFingerGrip = gripOption.checked; };
  handCamera.onRestart = () => { trial.restarts++; };
  const armAssist = document.getElementById("armAssist");
  handCamera.setArmAssist(armAssist.checked);
  handCamera.onArmStatus = message => { document.getElementById("armStatus").textContent = message; };
  armAssist.onchange = () => {
    handCamera.setArmAssist(armAssist.checked);
    handCamera.onArmStatus(armAssist.checked ? tr("Buscando codos y muñecas…") : "");
  };
  handCamera.lensMode = handLens.value;
  handCamera.wideFov = wideFov.valueAsNumber;
  wideFovLabel.hidden = handLens.value === 'standard';
  handLens.addEventListener('change', () => {
    handCamera.lensMode = handLens.value;
    wideFovLabel.hidden = handLens.value === 'standard';
    lensStatus.textContent = '';
    saveViewerPreferences();
    if (handCamera.active && !handCamera.useNative) {
      handCamera.stop();
      void handCamera.start();
    }
  });
  wideFov.addEventListener('change', () => {
    if (!wideFov.value || !wideFov.validity.valid) wideFov.value = '120';
    handCamera.wideFov = wideFov.valueAsNumber;
    saveViewerPreferences();
  });

  function syncVioHands() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const enabled = handCamera.useNative && handCamera.active && handCamera.handsEnabled &&
      cameraControllersAllowed && vioHandsAvailable && !document.hidden;
    if (vioSubscription === enabled) return;
    ws.send(JSON.stringify({ type: 'vio-hands', enabled, detectionFrames: true }));
    vioSubscription = enabled;
  }

  function updateVioStatus(status) {
    const previousNative = handCamera.useNative;
    const previousHandsAvailable = vioHandsAvailable;
    const messages = {
      idle: tr('Iniciar seguimiento') + ' · AuraVR Android',
      initializing: tr('Preparando la cámara y los sensores…'),
      tracking: tr('Seguimiento posicional 6DoF activo.'),
      lost: tr('Posición perdida · seguimiento rotacional si el giroscopio está disponible.')
    };
    if (!Object.hasOwn(messages, status.state)) return;
    if (typeof status.hands === 'boolean') {
      hasVioHandsStatus = true;
      vioHandsAvailable = status.hands;
    }
    vioState = status.state;
    const disabledText = status.supported === false
      ? tr('Posición 6DoF disponible en modo SteamVR.') : tr('6DoF desactivado en AuraVR para Windows.');
    const diagnostics = [status.enabled === false ? disabledText : messages[vioState]];
    if (status.transport === 'wifi') diagnostics.push('Wi‑Fi');
    if (status.transport === 'usb') diagnostics.push('USB');
    if (Number.isFinite(status.cameraFps)) diagnostics.push(status.cameraFps.toFixed(1) + tr(' FPS de cámara'));
    if (Number.isFinite(status.frameAgeMs)) diagnostics.push(Math.round(status.frameAgeMs) + tr(' ms de antigüedad'));
    if (Number.isFinite(status.features)) diagnostics.push(Math.round(status.features) + tr(' puntos visuales'));
    const description = diagnostics.join(' · ');
    if (vioStatus.textContent !== description) vioStatus.textContent = description;

    const native = vioState !== 'idle';
    const handsChanged = native && previousHandsAvailable !== vioHandsAvailable;
    if (native === previousNative && !handsChanged) return;
    if (native && !previousNative && handCamera.handsEnabled) nativeHandsRequested = true;
    const keepHands = native && nativeHandsRequested && vioHandsAvailable && cameraControllersAllowed;
    if (handCamera.active) handCamera.stop();
    handCamera.useNative = native;
    trial.setMode(native ? 'AuraVR Android' : tr('cámara del visor'));
    handCamera.handsEnabled = keepHands;
    resumeHands = keepHands && document.hidden;
    handLensControls.hidden = native;
    lensStatus.textContent = native && vioHandsAvailable ? tr('Cámara compartida con AuraVR para Android.') : '';
    if (keepHands && cameraControllersAllowed && !document.hidden) void handCamera.start();
    else {
      let message = tr('Activa los mandos por cámara para empezar.');
      if (!cameraControllersAllowed) message = tr('Activa Permitir mandos por cámara en AuraVR para Windows.');
      else if (native && !vioHandsAvailable) message = status.transport === 'wifi'
        ? tr('Escanea el QR de conexión de la PC en el teléfono con AuraVR VIO para usar la cámara compartida.')
        : tr('Abre el visor desde la misma conexión que AuraVR VIO para usar la cámara compartida.');
      updateHandsButtons('idle', message);
      syncVioHands();
    }
  }

  function pauseHandCamera(message) {
    if (handCamera.active) {
      resumeHands = true;
      handCamera.stop(message);
    }
  }

  function resumeHandCamera() {
    if (resumeHands && !document.hidden && cameraControllersAllowed && (!handCamera.useNative || vioHandsAvailable) &&
        (handCamera.useNative || trackingMode.value !== 'off')) {
      resumeHands = false;
      void handCamera.start();
    }
  }

  function allowCameraControllers(allowed, linkLost = false) {
    if (linkLost) {
      if (handCamera.active && handLinkTimer === null) {
        // A brief WebSocket reconnect should not reopen the camera and reload both models.
        handLinkTimer = setTimeout(() => {
          handLinkTimer = null;
          pauseHandCamera(tr('Esperando la conexión con la PC…'));
        }, 4200);
      }
    } else {
      clearTimeout(handLinkTimer);
      handLinkTimer = null;
      if (!allowed) {
        nativeHandsRequested = false;
        handCamera.handsEnabled = false;
        updateHandsButtons('idle');
        if (cameraControllersAllowed || handCamera.active)
          handCamera.stop(tr('Activa Permitir mandos por cámara en AuraVR para Windows.'));
      } else if (!cameraControllersAllowed && !handCamera.active) {
        handStatus.textContent = tr('Activa la cámara trasera para usar las manos como mandos.');
      }
    }
    cameraControllersAllowed = allowed;
    btnHandControls.disabled = !allowed || (handCamera.useNative && !vioHandsAvailable);
    btnHudHands.hidden = btnHandControls.disabled;
    if (allowed) resumeHandCamera();
    syncVioHands();
  }

  function toggleCameraHands() {
    resumeHands = false;
    if (handCamera.handsEnabled && handCamera.active) {
      nativeHandsRequested = false;
      handCamera.handsEnabled = false;
      handCamera.stop(tr('Mandos por cámara desactivados.'));
    }
    else if (cameraControllersAllowed && (handCamera.useNative ? vioHandsAvailable : trackingMode.value !== 'off')) {
      if (handCamera.useNative) nativeHandsRequested = true;
      handCamera.handsEnabled = true;
      updateHandsButtons();
      if (!handCamera.active) void handCamera.start();
    }
    else if (cameraControllersAllowed) {
      handStatus.textContent = tr('Activa el seguimiento de cabeza para ubicar los mandos en SteamVR.');
      overlay.classList.remove('hidden');
    }
  }

  btnHandControls.addEventListener('click', toggleCameraHands);
  btnHudHands.addEventListener('click', () => {
    if (!handCamera.active) {
      btnHandControls.closest('details').open = true;
      overlay.classList.remove('hidden');
    }
    toggleCameraHands();
  });
  swapHands.addEventListener('change', () => {
    handCamera.swapHands = swapHands.checked;
    saveViewerPreferences();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseHandCamera(tr('Seguimiento en pausa.'));
    else resumeHandCamera();
  });
  trackingMode.addEventListener('change', () => {
    if (trackingMode.value === 'off' && !handCamera.useNative) {
      resumeHands = false;
      lastOrientation = null;
      if (handCamera.active) handCamera.stop();
    }
  });

  // --- WebSocket Connection ---
  function sendViewerCaps() {
    ws.send(JSON.stringify({ type: 'caps', webcodecs: webCodecsAvailable,
      codecs: extraCodec ? [extraCodec] : [], vioKey: vioPairing?.key }));
  }

  function connectWebSocket() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/ws`;
    const appBridge = embeddedViewer && window.AuraVRStream;
    setupStatus.textContent = appBridge ? tr('Conectando con la PC vinculada…') : `${tr('Conectando a')} ${url}...`;
    ws = appBridge ? new AndroidViewerSocket(appBridge) : new WebSocket(url);
    ws.binaryType = 'arraybuffer';

    ws.onopen = () => {
      lastFrameAt = 0;
      extraCodec = 0;
      stalledSince = 0;
      probeKey = '';
      ++probeVersion;
      webCodecsAvailable = typeof VideoDecoder !== 'undefined' && typeof EncodedVideoChunk !== 'undefined';
      setupStatus.textContent = tr('Conectado. Esperando video de la PC.');
      sendViewerCaps();
      if (sensorActive && lastOrientation) sendSensorEnuQuat(lastOrientation, performance.now());
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'lens') {
            negotiateVideo(msg.preferredCodec, msg.width, msg.height);
            timestampedPose = msg.timestampedPose === true;
            cameraOpticalPosition = msg.cameraOpticalPosition === true;
            vioAvailable = msg.spatialVio === true;
            if (!hasVioHandsStatus) vioHandsAvailable = msg.spatialVioHands === true;
            updateVioPairingControls(false);
            if (!vioAvailable) {
              updateVioStatus({ state: 'idle', enabled: false, supported: msg.spatialVioSupported === true });
            }
            allowCameraControllers(msg.cameraControllers === true);
            lens.k1 = msg.k1;
            lens.k2 = msg.k2;
            lens.scale = msg.scale;
            lens.ipdMm = msg.ipdMm;
            lens.vOffset = msg.vOffset;
            lens.chroma = msg.chroma;
            lens.screenToLensMm = msg.screenToLensMm || 0;
            lens.trayToLensMm = msg.trayToLensMm || 0;
            lens.projectionFov = msg.projectionFov || 100;
            lens.lensFov = msg.lensFov || 100;
            panelSizeLabel.hidden = !lens.screenToLensMm;
            lens.width = msg.width;
            lens.height = msg.height;
            if (Number.isFinite(msg.sharpness) && pcSharpness !== msg.sharpness) {
              pcSharpness = msg.sharpness;
              if (followPcSharpness.checked) updateSharpness();
            }
          } else if (msg.type === 'vio' && (vioAvailable || msg.enabled === true)) {
            updateVioStatus(msg);
          } else if (msg.type === 'pong') {
            delivery = msg.handDelivery || null;
            pingMs = Math.round(performance.now() - msg.t);
          }
        } catch {}
        return;
      }

      const buf = ev.data;
      if (buf.byteLength < 6) return;
      const pktType = new DataView(buf).getUint8(0);
      if (videoNames[pktType]) {
        handleVideoPacket(buf);
      } else if (pktType === 3) {
        handleAudioPacket(buf);
      } else if (pktType === 0x14 && buf.byteLength > 20 && handCamera.useNative) {
        const frame = new DataView(buf);
        handCamera.queueNativeFrame(new Uint8Array(buf, 20), frame.getFloat64(8, true), frame.getFloat32(16, true), frame.getUint8(1) === 1);
      }
    };

    ws.onclose = () => {
      delivery = null;
      ++probeVersion;
      resetDecoder();
      timestampedPose = false;
      cameraOpticalPosition = false;
      hasVioHandsStatus = false;
      vioSubscription = false;
      vioStatus.textContent = tr('Se perdió la conexión con AuraVR para Windows.');
      allowCameraControllers(false, true);
      if (videoPresentation !== null) cancelAnimationFrame(videoPresentation);
      videoPresentation = null;
      pendingVideo?.frame.close();
      pendingVideo = null;
      lastFrameAt = 0;
      pingMs = 0;
      setupStatus.textContent = tr('Desconectado. Reintentando...');
      setTimeout(connectWebSocket, 1500);
    };
  }

  function sendRecenter() {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'recenter' }));
    }
  }

  async function requestImmersive() {
    if (!embeddedViewer) {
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
    }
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
      setupStatus.textContent = tr('Este navegador necesita WebGL 2 para mostrar el visor.');
      return;
    }
    try {
      initGl();
    } catch (error) {
      console.error('WebGL:', error);
      setupStatus.textContent = tr('El navegador no pudo iniciar el visor WebGL.');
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
    const wasMeasuring = !!trial.pending;
    trial.tick(now);
    if (trialPanel.open) {
      if (!document.getElementById("palmMotionLabel").hidden && handCamera.useNative && now - lastStatsQuery > 1500) {
        lastStatsQuery = now;
        fetch("/palm-motion?stats=1", {cache:"no-store"}).then(r => r.json()).then(value => {
          sensorStats = value ? tr(" · sensor ") + value[0].toFixed(0) + " FPS" + (value[2] ? tr(" · rango hasta ") + value[2] + " FPS" : "") +
            (value[1] > 0 ? tr(" · exposición ") + value[1].toFixed(1) + " ms" : "") : "";
        }).catch(() => { sensorStats = ""; });
      }
      const sides = [tr('ninguna'), tr('izquierda'), tr('derecha'), tr('ambas')];
      const mask = now - trial.resultTime < 800 ? Number(trial.visible[0]) + 2 * Number(trial.visible[1]) : 0;
      const frameState = now - trial.frameTime < 800 ? tr('recibiendo') : tr('sin imagen reciente');
      const published = delivery ? sides[delivery.mask] + ' · ' + delivery.count + tr(' envíos · driver ') +
        (delivery.driverActive ? tr('activo') : tr('inactivo')) : tr('sin confirmación');
      document.getElementById('handTrialStats').textContent = trial.mode + ' · ' + frameState + ' (' + trial.frames +
        tr(' imágenes) · MediaPipe: ') + sides[mask] + ' (' + trial.results + tr(' resultados) · Enviado al driver: ') + published +
        tr(' · FPS recibidos/procesados ') + (Math.max(0,trial.frames-1)*1000/Math.max(1,now-(trial.firstFrame ?? now)) || 0).toFixed(1) +
        '/' + (Math.max(0,trial.results-1)*1000/Math.max(1,now-(trial.firstResult ?? now)) || 0).toFixed(1) +
        tr(' · pausa máxima ') + Math.round(trial.maxInterval) + tr(' ms · pausa entre resultados ') + Math.round(trial.maxResultGap) + tr(' ms · reinicios ') + trial.restarts + tr(' · procesamiento p95 ') + trial.processingP95() + ' ms · ' + tr('Izq.') + '/' + tr('Der.') + ' ' + trial.confirmed.join('/') +
        (handCamera.useNative ? sensorStats : '');
      document.getElementById('handTrialLog').textContent = trial.records.join('\n');
      if (!trial.pending && (wasMeasuring || trialHint.dataset.records !== String(trial.records.length)))
        trialHint.textContent = '';
      trialHint.dataset.records = String(trial.records.length);
    }
    const dt = (now - lastFpsTick) / 1000;
    if (dt >= 1.0) {
      currentFps = Math.round(rxFrames / dt);
      rxFrames = 0;
      lastFpsTick = now;
      const connected = ws?.readyState === WebSocket.OPEN;
      const receiving = connected && lastFrameAt > 0 && now - lastFrameAt < 2500;
      const tracking = connected && handCamera.useNative
        ? (vioState === 'tracking' ? ' · 6DoF' : vioState === 'lost' ? tr(' · Posición perdida') : tr(' · Inicializando VIO'))
        : sensorReceived || trackingMode.value === 'off' ? '' : tr(' · Sin giroscopio');
      hudStats.textContent = receiving
        ? `${decodedWidth}×${decodedHeight} · ${decodedCodec} · ${currentFps} FPS · ${pingMs} ms${tracking}`
        : connected ? tr('Esperando video de la PC') : tr('Reconectando con la PC');
      if (connected) {
        setupStatus.textContent = !window.isSecureContext
          ? tr('Para usar el giroscopio y los códecs de video, abre el enlace HTTPS de la PC o usa localhost por USB ADB.')
          : receiving ? hudStats.textContent : tr('Conectado. Esperando video de la PC.');
      }
    }
    if (ws && ws.readyState === WebSocket.OPEN) {
      if (!handCamera.useNative && cameraControllersAllowed && handCamera.handsEnabled && handCamera.active && now - lastHandPacket > 650 &&
          (handCamera.session.stream || handCamera.session.recovering || handCamera.session.failures))
        sendCameraHands([null, null], now, true);
      ws.send(JSON.stringify({ type: 'ping', t: performance.now(), handStats: trialPanel.open }));
    }
  }, 1000);
})();
