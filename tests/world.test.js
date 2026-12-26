import test from 'node:test';
import assert from 'node:assert/strict';
import {world,worldPosition} from '../src/app/world.js';

test('the Pacific seam keeps Aleutian islands west and Chukotka east on the map',()=>{
  for(const point of [[173,53],[-179,52],[-168,66]]){
    const [x]=worldPosition(point);
    assert.ok(x>0&&x<.1);
  }
  for(const point of [[179,66],[-179,66],[-170,66]]){
    const [x]=worldPosition(point);
    assert.ok(x>.9&&x<1);
  }
  for(const lat of [52,66]){
    const delta=worldPosition([-179,lat])[0]-worldPosition([179,lat])[0];
    assert.ok(Math.abs(delta*world.width-2)<1e-10);
  }
});
