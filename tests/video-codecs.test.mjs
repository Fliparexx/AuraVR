import test from 'node:test';
import assert from 'node:assert/strict';
import { videoNames, codecFromKey, decoderConfig, supportsVideo } from '../src/AuraVR.Server/wwwroot/video-codecs.mjs';

const bytes = hex => Uint8Array.from(Buffer.from(hex.replaceAll(' ', ''), 'hex'));

test('the video protocol keeps PCM separate and reads AVC and HEVC SPS profiles', () => {
  assert.equal(videoNames[3], undefined);
  assert.equal(codecFromKey(1, bytes('00000001 67 64002a')), 'avc1.64002a');
  // HEVC Main, high tier, constraint bytes and emulation prevention.
  const sps = bytes('000001 4001ff 00000001 420101 21 4000000300 9000000300000300 78');
  assert.equal(codecFromKey(4, sps), 'hvc1.1.2.H120.90');
  assert.equal(codecFromKey(4, sps.slice(0, -1)), null);
  assert.equal(codecFromKey(4, bytes('00000001 2601ff')), null);
});

test('read the first AV1 operating point with temporal delimiter and optional extension', () => {
  assert.equal(codecFromKey(5, bytes('1200 0e00 0b 000000054cffb3c02fd004')), 'av01.0.00M.08');
  assert.equal(codecFromKey(5, bytes('0a 05 0000004400')), 'av01.0.08H.08');
  for (const invalid of ['444b4946', '0a8101', '0a0100', '0a808080808080', '1200', '0a04 04000000'])
    assert.equal(codecFromKey(5, bytes(invalid)), null);
});

test('query the actual viewer, prefer hardware, and fall back on unsupported codecs', async () => {
  const calls = [];
  const api = { async isConfigSupported(c) {
    calls.push(c);
    return { supported: c.codec.startsWith('hvc1.') };
  }};
  assert.equal(await supportsVideo(4, 2712, 1220, api), true);
  assert.equal(await supportsVideo(5, 2712, 1220, api), false);
  assert.deepEqual(calls[0], decoderConfig('hvc1.1.6.L120.B0', 2712, 1220));
  assert.equal(calls[1].hardwareAcceleration, 'prefer-hardware');
  assert.equal(calls[1].optimizeForLatency, true);
  assert.equal(await supportsVideo(4, 1280, 720, {}), false);
  assert.equal(await supportsVideo(5, 1280, 720, {isConfigSupported() { throw Error(); }}), false);
});
