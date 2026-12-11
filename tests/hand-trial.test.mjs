import test from 'node:test';
import assert from 'node:assert/strict';
import { HandTrial } from '../src/AuraVR.Server/wwwroot/hand-trial.mjs';

test('registra diez regresos y diez mediciones de profundidad por mano en ambos modos', () => {
  for (const mode of ['cámara del visor', 'cámara de OpenVINS']) {
    const trial = new HandTrial();
    trial.setMode(mode);
    let t = 100;
    for (let cycle = 0; cycle < 10; cycle++) {
      for (const side of [0, 1]) {
        const hands = [null, null];
        hands[1 - side] = { position: [0, 0, -0.5] };
        trial.frame(t);
        trial.observe(hands, t);
        trial.start('regreso', side, t);
        trial.observe(hands, t += 67);
        assert.ok(trial.pending);
        hands[side] = { position: [0, 0, -0.32] };
        trial.observe(hands, t += 67);
        assert.match(trial.records.at(-1), /134 ms/);
        trial.start('profundidad', side, t);
        for (const z of [-0.32, -0.30, -0.31]) {
          hands[side].position[2] = z;
          trial.observe(hands, t += 500);
        }
        trial.tick(t += 500);
        assert.match(trial.records.at(-1), /2.0 cm/);
      }
    }
    assert.equal(trial.records.length, 40);
  }
});
