import test from 'node:test';
import assert from 'node:assert/strict';
import { HandSearch } from '../src/AuraVR.Server/wwwroot/hand-search.mjs';
import { HandTrial } from '../src/AuraVR.Server/wwwroot/hand-trial.mjs';

test('experimental crops work on either isolated palm and yield to full-frame discovery', () => {
  const search = new HandSearch(() => {});
  search.detector = {};
  search.lastFullFrame = 100;
  const hand = {bounds:{w:.07,h:.08}, seenAt:129,vx:0,vy:0};
  for (const tracks of [[hand,{}],[{},hand]]) {
    assert.ok(search.useTrackedCrops(tracks,145,1.5,true));
    assert.equal(search.useTrackedCrops(tracks,145,1.5,false),false);
    assert.equal(search.useTrackedCrops(tracks,205,1.5,true),false);
  }
});

test('counts confirmed hands independently and resets sampling between capture modes', () => {
  const t = new HandTrial();
  for (const time of [10,45,111]) t.frame(time);
  t.observe([{},null],21);
  t.observe([{},{}],65);
  assert.deepEqual(t.confirmed,[2,1]);
  assert.equal(t.maxInterval,66);
  t.resetMetrics();
  assert.deepEqual(t.confirmed,[0,0]);
  assert.equal(t.firstFrame,null);
});
