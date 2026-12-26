import test from 'node:test';
import assert from 'node:assert/strict';
import {world,worldPosition} from '../src/app/world.js';

test('world tiles span both poles and join at the antimeridian',()=>{
  assert.equal(world.width/world.height,2);
  assert.deepEqual(worldPosition([-180,90]),[0,0]);
  assert.deepEqual(worldPosition([180,-90]),[1,1]);
  assert.deepEqual(worldPosition([0,0]),[.5,.5]);
  for(const lat of [52,66]){
    const delta=1+worldPosition([-179,lat])[0]-worldPosition([179,lat])[0];
    assert.ok(Math.abs(delta*world.width-2)<1e-10);
  }
});
