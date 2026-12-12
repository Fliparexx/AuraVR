import assert from 'node:assert/strict';
import test from 'node:test';
import {forearmHints} from '../src/AuraVR.Server/wwwroot/arm-hints.mjs';

test('a visible elbow and wrist guide the crop beyond the wrist, independently on either arm', () => {
  const pose = [];
  pose[14] = {x:.15,y:.7,visibility:.9};
  pose[16] = {x:.3,y:.5,visibility:.9};
  const [hint] = forearmHints(pose, 1.5);
  assert.ok(hint.x > .3 && hint.y < .5);
  assert.deepEqual(Object.keys(hint).sort(), ['extent','x','y']);
  pose[13] = {x:.85,y:.7,visibility:.9};
  pose[15] = {x:.7,y:.5,visibility:.9};
  assert.equal(forearmHints(pose, 1.5).length,2);
  pose[15].visibility = .1;
  assert.deepEqual(forearmHints(pose, 1.5), [hint]);
  pose[14].visibility = .1;
  assert.deepEqual(forearmHints(pose, 1.5), []);
});

test('only a recent forearm direction and a visible nearby elbow can guide a hidden wrist', () => {
  const previous = [], points = [];
  points[13] = {x:.4,y:.7,visibility:1};
  points[15] = {x:.5,y:.5,visibility:1};
  assert.equal(forearmHints(points,1.5,100,previous).length,1);
  points[15].visibility = 0;
  points[13] = {x:.43,y:.68,visibility:1};
  assert.equal(forearmHints(points,1.5,400,previous).length,1);
  assert.deepEqual(forearmHints(points,1.5,600,previous),[]);
  points[13].x = .8;
  assert.deepEqual(forearmHints(points,1.5,405,previous),[]);
});

test('search spends a crop on a fresh forearm hint; empty crops never create a hand', async () => {
  const {HandSearch} = await import('../src/AuraVR.Server/wwwroot/hand-search.mjs');
  const search = new HandSearch();
  const empty = () => ({landmarks:[],worldLandmarks:[],handedness:[]});
  search.motion = null;
  search.detector = {detect:empty};
  const crops = [];
  const saved = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async (_,x,y,w,h) => {
    crops.push([x+w/2,y+h/2]);
    return {close(){}};
  };
  try {
    const result = empty();
    const frame = {width:640,height:480};
    const hint = {time:180,hints:[{x:.75,y:.25,extent:.3}]};
    await search.recover(result,frame,200,[],0,false,new Map(),hint);
    assert.deepEqual(crops[0],[480,120]);
    assert.deepEqual(result.landmarks,[]);
    crops.length=0;
    await search.recover(result,frame,550,[],0,false,new Map(),hint);
    assert.ok(!crops.some(([x,y])=>x===480 && y===120));
  } finally {
    if (saved) globalThis.createImageBitmap=saved;
    else delete globalThis.createImageBitmap;
  }
});

test('a crop of the same fingers cannot create another controller', async () => {
  const {nestedHand,handBounds} = await import('../src/AuraVR.Server/wwwroot/hand-search.mjs');
  const full = Array.from({length:21},(_,i)=>({x:.4+(i%4)*.013,y:.65-i*.009}));
  const crop = full.map(p=>({x:.41+(p.x-.4)*.5,y:.55+(p.y-.65)*.5}));
  const other = crop.map(p=>({...p,x:p.x-.25}));
  const reversed = crop.map(p=>({...p,y:1.06-p.y}));
  const overlaps = p=>nestedHand(full,p,handBounds(full),handBounds(p),960,720);
  assert.ok(overlaps(crop));
  assert.equal(overlaps(other),false);
  assert.equal(overlaps(reversed),false);
});
