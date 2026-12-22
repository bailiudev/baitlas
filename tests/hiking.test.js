import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {applyHikingColors} from '../src/build/hiking-colors.js';
import {driveLanes,hikingRouteStyle} from '../src/app/hiking-route.js';

const palette=JSON.parse(await readFile(new URL('../data/shared/colors/hiking.json',import.meta.url)));
const cycle=['#8E5851','#455167','#91763A','#436150'];

test('hiking palette follows trip days independently of route order and mode',()=>{
  const features=[5,1,2,3,4,8,9,2].map((day,i)=>({properties:{day,kind:'route',mode:i%2?'drive':'hike'}}));
  applyHikingColors(features,palette);
  assert.deepEqual(features.map(f=>f.properties.color),[cycle[0],...cycle,cycle[3],cycle[0],cycle[1]]);
  for(const day of [0,-1,1.5,undefined]){
    assert.throws(()=>applyHikingColors([{properties:{kind:'route',day}}],palette),/Invalid trip day/);
  }
});

test('Big Bend distinguishes approach roads and exterior paper from the journey',async()=>{
  const base=new URL('../dist/resources/projects/202602_big_bend/',import.meta.url);
  const {map}=JSON.parse(await readFile(new URL('project.json',base)));
  assert.equal(map.atlas.colors.exteriorPaper,'#F0ECE2');
  assert.equal(map.atlas.colors.paper,'#F7F3E9');
  const lines=JSON.parse(await readFile(new URL('maps/basemap.geojson',base)));
  const kinds=new Set(lines.features.map(f=>f.properties.kind));
  for(const kind of ['approach','road','context'])assert.ok(kinds.has(kind),kind);
});

test('Big Bend uses solid equal-width tracks with muted inactive layers',async()=>{
  const data=JSON.parse(await readFile(new URL('../dist/resources/projects/202602_big_bend/project.json',import.meta.url)));
  const routes=data.features.features.map(f=>f.properties).filter(p=>p.kind==='route');
  assert.deepEqual(Object.fromEntries(routes.map(p=>[p.id,p.color])),{
    emory:cycle[0],lost:cycle[0],santa:cycle[1],'drive-day1':cycle[0],'drive-day2':cycle[1]
  });
  for(const route of routes){
    const style=hikingRouteStyle(route,false);
    assert.deepEqual(style,{color:route.color,weight:3.6,opacity:1,dashArray:null});
    assert.deepEqual(hikingRouteStyle(route,true),{...style,opacity:route.mode==='drive'?0.22:0.26});
  }
});

test('Big Bend has 15 roadside stops, 29 hiking photos and two closed drives with parallel lanes',async()=>{
  const data=JSON.parse(await readFile(new URL('../dist/resources/projects/202602_big_bend/project.json',import.meta.url)));
  const features=data.features.features;
  const photos=features.filter(f=>f.properties.photo);
  assert.equal(photos.length,44);
  assert.equal(photos.filter(f=>!f.properties.trail).length,15);
  const paths=features.filter(f=>f.properties.mode==='drive').map(f=>f.geometry.coordinates);
  for(const path of paths)assert.deepEqual(path,[...path].reverse());
  for(const zoom of [1,8,32]){
    const projected=paths.map(path=>path.slice(0,Math.ceil(path.length/2)).map(([x,y])=>({x:x*zoom,y:y*zoom})));
    const [left,right]=driveLanes(projected,3.6);
    assert.ok(Math.abs(Math.hypot(left[10].x-right[10].x,left[10].y-right[10].y)-3.6)<1e-9);
    assert.deepEqual(left.at(-1),projected[0].at(-1));
    assert.deepEqual(right.at(-1),projected[1].at(-1));
  }
});
