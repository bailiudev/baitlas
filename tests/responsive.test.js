import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {yaml} from '../src/build/content-utils.js';
import {mapMetrics,panelLayout} from '../src/app/responsive.js';

const settings=async name=>yaml(await readFile(new URL('../data/shared/layout/'+name+'.yaml',import.meta.url),'utf8'));
const {shortEdge,panel}=await settings('responsive');
const type=await settings('typography');

test('all map metrics clamp and interpolate independently of orientation',()=>{
  for(const [width,height,t] of [[320,568,0],[720,960,.5],[960,720,.5],[2560,1440,1]]){
    const values=mapMetrics(width,height,shortEdge,type);
    for(const [name,[lo,hi]] of Object.entries(type))assert.equal(values[name],lo+(hi-lo)*t);
    assert.ok(values.area>values.local);
  }
});

test('panel placement respects available space and projected aspect ratio',()=>{
  const park=[[-103.78,28.97],[-102.84,29.7]],wide=[[-125,37],[-89,50]];
  assert.equal(panelLayout(390,844,park,panel),'stack');
  assert.equal(panelLayout(768,1024,park,panel),'stack');
  assert.equal(panelLayout(1024,768,park,panel),'side');
  assert.equal(panelLayout(1024,768,wide,panel),'stack');
  assert.equal(panelLayout(1440,1100,wide,panel),'side');
});
