import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {yaml} from '../src/build/content-utils.js';
import {mapMetrics,panelLayout,routeFrame,trailThumbnail,thumbnailFan} from '../src/app/responsive.js';

const settings=async name=>yaml(await readFile(new URL('../data/shared/layout/'+name+'.yaml',import.meta.url),'utf8'));
const {shortEdge,panel,hiking,regional}=await settings('responsive');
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

test('trail thumbnails interpolate by short edge without shrinking the hit target',()=>{
  for(const [edge,diameter] of [[280,30],[320,30],[355,31],[390,32],[579,33],[768,34],[924,36],[1080,38],[1200,38]]){
    assert.deepEqual(trailThumbnail(edge,1440),{diameter,target:44});
    assert.deepEqual(trailThumbnail(1440,edge),trailThumbnail(edge,1440));
  }
});

test('regional river and homeland strokes use the shorter canvas edge',()=>{
  const widths=(w,h)=>mapMetrics(w,h,regional.shortEdge,regional.linework);
  for(const [edge,river,homeland] of [[320,.3,.3],[390,.3,.3],[579,.725,.55],[768,1.15,.8],[1080,1.4,1.1],[1440,1.4,1.1]]){
    const values=widths(edge,1600);
    assert.ok(Math.abs(values.river-river)<1e-8);
    assert.ok(Math.abs(values.homeland-homeland)<1e-8);
    assert.deepEqual(values,widths(1600,edge));
  }
});

test('hiking labels and strokes use the same three reference sizes',()=>{
  const {shortEdge:stops,labels,routes}=hiking;
  assert.deepEqual(stops,[360,768,1080]);
  for(const values of Object.values({...labels,...routes})){
    assert.equal(values.length,stops.length);
    assert.ok(values.every(value=>Number.isFinite(value)&&value>0));
  }
  for(const [edge,hike,drive,gap,title,marker,leader] of [
    [320,3,2.2,0.6,12,14,16],[564,3.25,2.4,0.65,13,15,18],
    [768,3.5,2.6,0.7,14,16,20],[924,3.625,2.8,0.75,15,17,22],
    [1080,3.75,3,0.8,16,18,24],[1440,3.75,3,0.8,16,18,24]
  ]){
    const metrics=mapMetrics(edge,1920,stops,{...labels,...routes});
    assert.deepEqual(metrics,mapMetrics(1920,edge,stops,{...labels,...routes}));
    for(const [key,value] of Object.entries({hike,drive,gap,outline:gap,title,marker,leader})){
      assert.ok(Math.abs(metrics[key]-value)<1e-8,key+' at '+edge);
    }
  }
});

test('trail fans interpolate between each fitted zoom and the project maximum',()=>{
  const settings=hiking.photoFan;
  for(const [fit,max] of [[13.25,16],[10,18]]){
    for(const level of [fit-1,fit])assert.equal(thumbnailFan(level,fit,max,settings),null);
    const mid=(fit+max)/2;
    assert.deepEqual(thumbnailFan(mid,fit,max,settings),{progress:.5,clusterRadius:30*2**(mid-max),limit:89});
    assert.deepEqual(thumbnailFan(max,fit,max,settings),{progress:1,clusterRadius:30,limit:116});
  }
  assert.equal(thumbnailFan(16,16,16,settings),null);
  assert.equal(thumbnailFan(16,undefined,16,settings),null);
});

test('route framing keeps every edge inside the viewport even when the context is off center',()=>{
  const context={getCenter:()=>({x:70,y:60})};
  for(const [x,y] of [[45,10],[10,45]]){
    const route={getCenter:()=>({x:35,y:41}),getSize:()=>({x,y})};
    for(const [width,height] of [[300,260],[390,460],[960,820],[1800,720]]){
      const {center,zoom}=routeFrame(route,context,width,height);
      const scale=2**zoom;
      assert.ok((Math.abs(center.x-35)+x/2)*scale<width/2);
      assert.ok((Math.abs(center.y-41)+y/2)*scale<height/2);
      if(x>y&&width<=960)assert.ok(x*scale>=width*.94);
    }
  }
});
