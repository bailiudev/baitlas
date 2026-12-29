import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {layoutPoints} from '../src/app/layout.js';
import {compileLine} from '../src/build/project-data.js';
import {driveSections,driveLanes,laneAxis,offsetLane,driveWidth,hikingRouteStyle,rankPhotoStops} from '../src/app/hiking-route.js';

const cycle=['#BF8172','#7291AA','#C2A052','#739A80'];

test('primary and secondary routes accept named or literal colors independently of day',()=>{
  for(const preset of ['route','secondary-route']){
    const line={id:'leg',preset,path:[[0,0],[1,1]]};
    for(const color of ['brick',cycle[0]])assert.equal(compileLine({...line,style:{color}}).properties.color,cycle[0]);
    assert.throws(()=>compileLine({...line,style:{color:'missing'}}),/Invalid color/);
  }
});

test('Big Bend distinguishes approach roads and exterior paper from the journey',async()=>{
  const base=new URL('../dist/resources/projects/202602_big_bend/',import.meta.url);
  const {map}=JSON.parse(await readFile(new URL('project.json',base)));
  assert.equal(map.atlas.colors.exteriorPaper,'#F0ECE2');
  assert.equal(map.atlas.colors.paper,'#F7F3E9');
  const lines=JSON.parse(await readFile(new URL('maps/basemap.geojson',base)));
  assert.equal(map.atlas.colors.riverWash,'#BCD2D8');
  assert.equal(map.atlas.colors.riverEdge,'#829FA9');
  assert.match(lines.riverWash.fill,/^M[0-9.L MZ-]+Z$/);
  assert.match(lines.riverWash.line,/^M[0-9.L -]+$/);
  assert.ok(lines.riverWash.width>0 && lines.riverWash.height>0);
  assert.ok(lines.features.some(f=>f.properties.kind==='river'));
  const kinds=new Set(lines.features.map(f=>f.properties.kind));
  for(const kind of ['approach','road','context'])assert.ok(kinds.has(kind),kind);
});

test('Big Bend uses wider solid hiking tracks with muted inactive layers',async()=>{
  const data=JSON.parse(await readFile(new URL('../dist/resources/projects/202602_big_bend/project.json',import.meta.url)));
  const routes=data.features.features.map(f=>f.properties).filter(p=>p.kind==='route');
  assert.deepEqual(Object.fromEntries(routes.map(p=>[p.id,p.color])),{
    emory:cycle[0],lost:cycle[0],santa:cycle[1],'drive-day1':cycle[0],'drive-day2':cycle[1]
  });
  for(const route of routes){
    const style=hikingRouteStyle(route,false);
    assert.deepEqual(style,{color:route.color,weight:route.mode==='secondary-route'?2.6:3.5,opacity:1,dashArray:null});
    assert.equal(data.map.atlas.colors.routeCasing,'#FFFFFF');
    assert.deepEqual(hikingRouteStyle(route,false,data.map.atlas.colors.routeCasing),
      {...style,color:'#FFFFFF',weight:route.mode==='secondary-route'?4:4.9});
    assert.deepEqual(hikingRouteStyle(route,true),{...style,opacity:route.mode==='secondary-route'?0.22:0.26});
  }
});

test('Big Bend has 15 roadside stops, 29 hiking photos and two closed drives with parallel lanes',async()=>{
  const data=JSON.parse(await readFile(new URL('../dist/resources/projects/202602_big_bend/project.json',import.meta.url)));
  const features=data.features.features;
  const photos=features.filter(f=>f.properties.photo);
  assert.equal(photos.length,44);
  assert.equal(photos.filter(f=>!f.properties.trail).length,15);
  const paths=features.filter(f=>f.properties.mode==='secondary-route').map(f=>f.geometry.coordinates);
  for(const path of paths)assert.deepEqual(path,[...path].reverse());
  const sections=driveSections(features.filter(f=>f.properties.mode==='secondary-route'));
  const shared=sections.filter(s=>s.routes.length===2);
  assert.ok(shared.length>0);
  assert.ok(sections.some(s=>s.routes.length===1));
  for(const {routes} of sections){
    const lanes=driveLanes(routes,.7);
    const casing={weight:driveWidth(routes,.7)+2*routes[0].style.outline.width};
    assert.ok(Math.abs(casing.weight-(routes.length===2?7.3:4))<1e-9);
    assert.deepEqual(lanes.map(l=>Number(l.offset.toFixed(3))),routes.length===2?[-1.65,1.65]:[0]);
  }
});

test('shared drives group reversed and repeated segments away from the start',()=>{
  const drive=(color,xs)=>({properties:{id:color,color},geometry:{coordinates:xs.map(x=>[x,0])}});
  const sections=driveSections([drive('red',[0,1,2,3,2,1,0]),drive('blue',[4,3,2,1,5])]);
  const common=sections.filter(s=>s.routes.length===2);
  assert.equal(common.length,1);
  assert.deepEqual(common[0].path,[[1,0],[2,0],[3,0]]);
  assert.deepEqual(common[0].routes.map(r=>r.color),['red','blue']);
});

test('one to four driving colors retain full width and 0.7 px white gaps and borders',()=>{
  for(let n=1;n<=4;n++){
    const routes=cycle.slice(0,n).map(color=>({color,mode:'drive',style:{width:2.6,outline:{width:.7}}}));
    const casing={weight:driveWidth(routes,.7)+1.4};
    let edge=-casing.weight/2;
    for(const {route,offset} of driveLanes(routes,.7)){
      const {weight}=hikingRouteStyle(route,false);
      assert.equal(weight,2.6);
      assert.ok(Math.abs(offset-weight/2-edge-.7)<1e-9);
      edge=offset+weight/2;
    }
    assert.ok(Math.abs(casing.weight/2-edge-.7)<1e-9);
  }
});

test('photo stops retain GPS positions, reserve trail anchors and group inseparable photos',()=>{
  const points=[0,1,140,70,200].map((x,id)=>({x,y:0,id}));
  const stops=rankPhotoStops(points,[{x:250,y:0}]);
  assert.deepEqual(stops.map(s=>s.x),[0,140,70,200]);
  assert.deepEqual(stops.map(s=>s.gap),[250,110,70,50]);
  assert.deepEqual(stops[0].ids,[0,1]);
  for(const stop of stops)assert.equal(stop.x,points[stop.id].x);
});

function placePhotoStops(stops,anchors,routes,obstacles=[]){
  const area={left:-250,right:250,top:-100,bottom:100,obstacles};
  const points=[...anchors,...stops].map((p,rank)=>({...p,rank,id:String(rank),icon:true,priority:Number(rank>=anchors.length)}));
  return [...layoutPoints({area,points,routes}).values()].map(({anchor})=>({
    x:anchor.x,y:anchor.y,base:[...anchors,...stops][anchor.base.rank]
  }));
}

test('short leaders keep GPS anchors, clear both sides of a road and persist at higher zoom',()=>{
  const route=new Map([['road',[{x:-100,y:0},{x:100,y:0}]]]);
  const stops=[0,15,18].map(x=>({x,y:0,route:'road'}));
  const placed=placePhotoStops(stops,[],route);
  assert.equal(placed.length,3);
  assert.ok(placed.every(p=>Math.abs(p.y)>=10));
  assert.ok(placed[1].y*placed[2].y<0);
  for(const p of placed){
    assert.equal(p.base.y,0);
    assert.ok(Math.hypot(p.x-p.base.x,p.y-p.base.y)<=24);
  }
  const spread=placePhotoStops(stops.map(p=>({...p,x:p.x*10})),[],route);
  assert.equal(spread.length,3);
  assert.ok(spread.every(p=>Math.hypot(p.x-p.base.x,p.y-p.base.y)>=15.99));
  assert.equal(placePhotoStops(stops,[],route,
    [{left:-50,right:50,top:-50,bottom:50}]).length,0);
});

test('trail symbols get priority and share clearance with photo leaders at a junction',()=>{
  const roads=new Map([
    ['east',[{x:-60,y:0},{x:60,y:0}]],
    ['north',[{x:0,y:-60},{x:0,y:60}]]
  ]);
  const trails=[{x:0,y:0},{x:4,y:2}];
  const stops=[{x:20,y:0},{x:-24,y:0},{x:0,y:-20}];
  const placed=placePhotoStops(stops,trails,roads);
  assert.deepEqual(placed.slice(0,2).map(p=>p.base),trails);
  assert.ok(placed.length>2);
  for(const [i,p] of placed.entries()){
    assert.ok(Math.min(Math.abs(p.x),Math.abs(p.y))>=10);
    for(const q of placed.slice(i+1))assert.ok(Math.hypot(p.x-q.x,p.y-q.y)>=25);
  }
  assert.deepEqual(placePhotoStops(stops,trails,roads),placed);
});

test('shared lanes preserve source order and separate IDs even with the same pigment',()=>{
  const drives=[5,1].map(day=>({properties:{id:'day-'+day,color:cycle[0]},
    geometry:{coordinates:[[1,2],[3,4]]}}));
  assert.deepEqual(driveSections(drives)[0].routes.map(r=>r.id),['day-5','day-1']);
});

test('shared road leaders start on their own lane and never switch sides to escape an obstacle',()=>{
  const path=[{x:0,y:60},{x:200,y:60}];
  const drives=['one','five'].map(id=>({id,color:cycle[0],style:{width:3}}));
  const lanes=driveLanes(drives,1).map(l=>({...l,path:offsetLane(path,l.offset)}));
  const roads=[{path,lanes}];
  const area={left:0,top:0,right:200,bottom:120};
  const points=drives.map(({id})=>({id,route:id,x:100,y:60,icon:true,priority:1}));
  const routes=new Map(drives.map(({id})=>[id,path]));
  const result=layoutPoints({area,points,roads,routes});
  const top=result.get('one').anchor,bottom=result.get('five').anchor;
  assert.equal(top.base.y,58);
  assert.equal(bottom.base.y,62);
  assert.ok(top.y<58&&bottom.y>62);
  const obstacles=[{...area,bottom:57}];
  assert.deepEqual([...layoutPoints({area:{...area,obstacles},points,roads,routes}).keys()],['five']);
});

test('leader anchors follow the drawn lane through a turn and stop at the fork',()=>{
  const path=[{x:20,y:40},{x:100,y:40},{x:100,y:120}];
  const routes=['a','b'].map(id=>({id,style:{width:3}}));
  const lanes=driveLanes(routes,1).map(l=>({...l,path:offsetLane(path,l.offset)}));
  const roads=[{path,lanes},{path:[path[2],{x:100,y:150}],lanes:[lanes[0]]}];
  const point={id:'turn',route:'a',icon:true,x:100,y:80};
  const area={left:0,top:0,right:200,bottom:180};
  const {anchor}=layoutPoints({area,points:[point],roads}).get('turn');
  assert.equal(anchor.base.x,(lanes[0].path[1].x+lanes[0].path[2].x)/2);
  assert.ok(anchor.x>anchor.base.x);
  const single=layoutPoints({area,points:[{...point,y:135}],roads}).get('turn');
  assert.equal(single.anchor.base.x,100);
  assert.equal(single.anchor.base.y,135);
});

test('trail thumbnails clear tracks, control boxes and each other without moving GPS anchors',()=>{
  const area={left:0,top:0,right:340,bottom:280,obstacles:[{left:160,top:0,right:235,bottom:120}]};
  const routes=new Map([['trail',[{x:150,y:0},{x:150,y:280}]]]);
  const points=[70,100,120,156,210].map((y,i)=>({
    id:String(i),route:'trail',x:150,y,icon:true,photo:true,thumbnail:{diameter:38,target:44}
  }));
  const layout=layoutPoints({points,area,routes});
  assert.ok(layout.size>=4);
  const boxes=[...area.obstacles];
  for(const [id,{anchor}] of layout){
    const {base,box,x}=anchor;
    assert.equal(base,points[Number(id)]);
    assert.ok(Math.abs(x-150)>=23);
    assert.equal(box.right-box.left,44);
    for(const b of boxes)assert.ok(box.left>=b.right||box.right<=b.left||box.top>=b.bottom||box.bottom<=b.top);
    boxes.push(box);
  }
});

test('coincident trail photos fan out independently and only hide when space runs out',()=>{
  const photos=['c','b','a'].map(id=>({id,x:150,y:150}));
  const stops=rankPhotoStops(photos,[],0);
  assert.deepEqual(stops.map(stop=>stop.ids),[['a'],['b'],['c']]);
  const points=stops.map((stop,rank)=>({...stop,rank,icon:true,photo:true,thumbnail:{diameter:38,target:44}}));
  const area={left:0,top:0,right:300,bottom:300,obstacles:[]};
  const routes=new Map([['trail',[{x:150,y:0},{x:150,y:300}]]]);
  const place=right=>layoutPoints({area:{...area,left:140,top:125,bottom:175,right},points,routes});
  assert.deepEqual([...place(220).keys()],['a']);
  const layout=layoutPoints({area,points,routes});
  assert.equal(layout.size,3);
  for(const [id,{anchor}] of layout){
    assert.equal(anchor.base.id,id);
    assert.deepEqual([anchor.base.x,anchor.base.y],[150,150]);
  }
});

test('trail fans recover nearby photos without moving distant stops or GPS anchors',()=>{
  const area={left:0,top:0,right:600,bottom:400};
  const routes=new Map([['trail',[{x:0,y:0},{x:400,y:400}]]]);
  const points=[0,1,2,3,4,5].map(i=>({
    id:String(i),x:i===5?500:200,y:200,icon:true,photo:true,thumbnail:{diameter:32,target:44}
  }));
  const original=layoutPoints({area,routes,points});
  const zoomed=points.map(p=>({...p,thumbnail:{...p.thumbnail,progress:1,clusterRadius:30,limit:116}}));
  const layout=layoutPoints({area,routes,points:zoomed});
  assert.equal(layout.size,6);
  assert.ok(layout.size>original.size);
  assert.deepEqual(layout.get('5').anchor.box,original.get('5').anchor.box);
  const placed=[];
  for(const [id,{anchor}] of layout){
    assert.equal(anchor.base,zoomed[Number(id)]);
    assert.ok(Math.hypot(anchor.x-anchor.base.x,anchor.y-anchor.base.y)<=132.001);
    for(const q of placed)assert.ok(Math.max(Math.abs(q.x-anchor.x),Math.abs(q.y-anchor.y))>=44);
    placed.push(anchor);
  }
});

test('a longer leader is used only when the ordinary radius cannot fit the group',()=>{
  const area={left:0,top:0,right:400,bottom:46};
  const routes=new Map([['bend',[{x:259,y:0},{x:259,y:46}]]]);
  const place=limit=>layoutPoints({area,routes,points:['a','b'].map(id=>({
    id,x:200,y:23,icon:true,photo:true,thumbnail:{diameter:38,target:44,progress:1,clusterRadius:30,limit}
  }))});
  assert.equal(place(62).size,1);
  const full=place(116);
  assert.equal(full.size,2);
  assert.ok([...full.values()].some(({anchor})=>anchor.x>281&&anchor.x<=335));
});

test('only unplaced in-view photos join the closest visible GPS anchor',()=>{
  const area={left:0,top:0,right:340,bottom:46,obstacles:[{left:280,right:340,top:0,bottom:46}]};
  const points=[10,260,11,259,-1,301].map((x,rank)=>({
    id:String(rank),rank,x,y:23,icon:true,photo:true,thumbnail:{diameter:32,target:44}
  }));
  const layout=layoutPoints({area,points});
  assert.deepEqual([...layout.keys()],['0','1']);
  assert.deepEqual(layout.get('0').hiddenPhotos,['2']);
  assert.deepEqual(layout.get('1').hiddenPhotos,['3']);
  const expanded=layoutPoints({area:{...area,bottom:260},points:points.slice(0,4).map(p=>({...p,y:130}))});
  for(const id of ['0','1','2','3'])assert.equal(expanded.get(id).hiddenPhotos,undefined);
});

test('north and south lanes keep their screen order through hairpins and reversed paths',()=>{
  for(const delta of [{x:100,y:0},{x:-30,y:-110},{x:0,y:200}]){
    const axis=laneAxis(delta);
    assert.deepEqual(axis,laneAxis({x:-delta.x,y:-delta.y}));
    for(const scale of [1,4,32]){
      const line=[0,4,1,5].map((x,i)=>({x:x*scale,y:i*scale}));
      const above=offsetLane(line,-2,axis);
      const below=offsetLane([...line].reverse(),2,axis).reverse();
      for(const [i,p] of above.entries()){
        assert.ok(p.y<line[i].y&&line[i].y<below[i].y);
        assert.ok(Math.abs(Math.hypot(p.x-below[i].x,p.y-below[i].y)-4)<1e-8);
      }
    }
  }
});
