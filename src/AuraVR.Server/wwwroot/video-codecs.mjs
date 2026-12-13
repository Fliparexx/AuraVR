// Packet 3 is PCM. Keep H.264 and JPEG compatible with older servers and APKs.
export const videoNames = { 1: 'H.264', 2: 'JPEG', 4: 'HEVC (H.265)', 5: 'AV1' };

export function decoderConfig(codec, w, h) {
  return { codec, codedWidth: w, codedHeight: h, hardwareAcceleration: 'prefer-hardware', optimizeForLatency: true };
}

// Probe once per requested codec and size, then configure from the real keyframe.
// Different WebViews may expose different codecs even on the same phone.
export async function supportsVideo(id, w, h, api = globalThis.VideoDecoder) {
  const codec = id === 4 ? 'hvc1.1.6.L120.B0' : id === 5 ? 'av01.0.08M.08' : null;
  if (!codec || !api?.isConfigSupported) return false;
  try {
    return (await api.isConfigSupported(decoderConfig(codec, w, h))).supported === true;
  } catch { return false; }
}

const hex = n => n.toString(16).padStart(2, '0');

function hevcProfile(data, start) {
  // SPS: skip NAL header and sps_video_parameter_set_id / sublayer fields.
  // Undo emulation prevention before reading general_profile_tier_level.
  const bytes = [];
  for (let i = start + 3; i < data.length && bytes.length < 12; ++i) {
    if (data[i] === 3 && data[i-1] === 0 && data[i-2] === 0) continue;
    bytes.push(data[i]);
  }
  if (bytes.length !== 12) return null;
  const profile = ['', 'A', 'B', 'C'][bytes[0] >> 6] + (bytes[0] & 31);
  let compatibility = 0;
  for (let i = 0; i < 32; ++i)
    compatibility += ((bytes[1 + (i >> 3)] >> (7 - (i & 7))) & 1) * 2 ** i;
  const tier = bytes[0] & 32 ? 'H' : 'L';
  const constraints = bytes.slice(5, 11);
  while (constraints.length && !constraints.at(-1)) constraints.pop();
  return ['hvc1', profile, compatibility.toString(16), tier + bytes[11], ...constraints.map(hex)].join('.');
}

function av1Profile(data) {
  let pos = 0;
  while (pos < data.length) {
    const h = data[pos++];
    if ((h & 0x83) !== 2) return null;
    if (h & 4) ++pos;
    let size = 0;
    for (let shift = 0; ; shift += 7) {
      if (shift > 28 || pos >= data.length) return null;
      const b = data[pos++];
      size += (b & 127) * 2 ** shift;
      if (!(b & 128)) break;
    }
    if (size > data.length - pos) return null;
    if (((h >> 3) & 15) === 1) {
      // First operating point of an 8-bit NV12 sequence, per AV1 section 5.5.
      let bit = pos * 8;
      const end = bit + size * 8;
      function read(n) {
        if (bit + n > end) throw new RangeError();
        let value = 0;
        while (n--) {
          value = value * 2 + ((data[bit >> 3] >> (7 - (bit & 7))) & 1);
          ++bit;
        }
        return value;
      }
      try {
        const profile = read(3);
        if (read(2) !== 0) return null;
        if (read(1)) {
          bit += 64;
          if (read(1)) {
            let zeros = 0;
            while (!read(1)) if (++zeros > 31) return null;
            bit += zeros;
          }
          if (read(1)) bit += 47;
        }
        bit += 18; // initial_display_delay_present, operating_points_cnt_minus_1, operating_point_idc
        const level = read(5);
        const tier = level > 7 && read(1) ? 'H' : 'M';
        return 'av01.' + profile + '.' + String(level).padStart(2, '0') + tier + '.08';
      } catch { return null; }
    }
    pos += size;
  }
  return null;
}

export function codecFromKey(id, data) {
  if (id === 5) return av1Profile(data);
  if (id !== 1 && id !== 4) return null;
  for (let i = 0; i + 6 < data.length; ++i) {
    if (data[i] || data[i + 1] || data[i + 2] !== 1) continue;
    const nal = i + 3;
    if (id === 1 && (data[nal] & 31) === 7)
      return 'avc1.' + Array.from(data.subarray(nal + 1, nal + 4), hex).join('');
    if (id === 4 && ((data[nal] >> 1) & 63) === 33) return hevcProfile(data, nal);
  }
  return null;
}
