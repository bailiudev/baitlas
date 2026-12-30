import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutPoints} from '../src/app/layout.js';

const area={left:0,top:0,right:200,bottom:150};
const full={text:'Full',width:100,height:34};
const title={text:'Title',width:100,height:18};
const short={text:'Short',width:46,height:18};
const trail={id:'trail',priority:0,x:55,y:55,kind:'routeLabel',variants:[full,title,short]};
const stop={id:'stop',priority:1,x:55,y:55,kind:'marker'};
const name={id:'name',priority:2,kind:'place',fixed:[{box:{left:0,top:0,right:190,bottom:140}}]};

test('identical geometry is independent of input order and intervening layouts',()=>{
  const points=[name,{...stop,x:105,y:115},trail];
  const before=layoutPoints({area,points});
  assert.equal(before.get('trail').variant,full);
  assert.ok(before.has('stop'));
  assert.ok(!before.has('name'));
  layoutPoints({area:{...area,right:70},points:[{...stop,active:true},trail]});
  assert.deepEqual([...layoutPoints({area,points:points.toReversed()})],[...before]);
});

test('selection preserves priority, and controls and screen edges remain hard limits',()=>{
  const small={left:40,right:70,top:40,bottom:84};
  const layout=(active,obstacles=[])=>layoutPoints({area:{...small,obstacles},points:[{...stop,active},trail]});
  assert.deepEqual([...layout(false).keys()],['trail']);
  assert.deepEqual([...layout(true).keys()],['trail']);
  assert.equal(layout(true,[small]).size,0);
  assert.equal(layoutPoints({area,points:[{...trail,x:-1}]}).size,0);
});

test('try soft space, then hard space, then simpler text or the symbol alone',()=>{
  const point={...trail,x:10,y:12};
  const fit=(right,bottom)=>layoutPoints({area:{...area,right,bottom},points:[point]}).get('trail');
  assert.equal(fit(130,55).variant,full);
  assert.equal(fit(130,36).variant,full);
  assert.equal(fit(130,28).variant,title);
  assert.equal(fit(75,28).variant,short);
  assert.ok(fit(40,28).anchor);
  assert.equal(fit(40,28).box,undefined);
});

test('fixed geographic names can shorten without moving or displacing primary symbols',()=>{
  const compact={text:'Short',box:{left:120,top:20,right:158,bottom:40}};
  const geo={...name,kind:'place',fixed:[...name.fixed,compact]};
  const result=layoutPoints({area,points:[geo,stop]});
  assert.deepEqual(result.get('name'),compact);
});

test('nearby anchored places can keep independent labels when their dots coincide',()=>{
  const points=['a','b'].map(id=>({id,x:90,y:65,kind:'routeLabel',variants:[title]}));
  const result=layoutPoints({area,points});
  assert.ok(result.get('b').anchor.hidden);
  const a=result.get('a').box,b=result.get('b').box;
  assert.ok(a.bottom<=b.top||b.bottom<=a.top||a.right<=b.left||b.right<=a.left);
});

test('a leader exits at the last local crossing of its own loop and preserves the GPS point',()=>{
  const point={...stop,route:'loop'};
  const routes=new Map([
    ['loop',[{x:30,y:58},{x:80,y:58},{x:80,y:64},{x:30,y:64},{x:30,y:58}]],
    ['other',[{x:30,y:65},{x:80,y:65}]]
  ]);
  const {anchor}=layoutPoints({area,points:[point],routes}).get(point.id);
  assert.equal(point.y,55);
  assert.equal(anchor.base.y,64);
  assert.equal(anchor.y,80);
  const far=new Map([['loop',[{x:0,y:67},{x:200,y:67}]]]);
  const alternate=layoutPoints({area,points:[point],routes:far}).get(point.id).anchor;
  assert.equal(alternate.base.y,55);
  assert.ok(alternate.y<67);
});

test('day labels stay within their offset tolerance and yield to routes and reserved boxes',()=>{
  const routes=new Map([['drive',[{x:0,y:80},{x:200,y:80}]]]);
  const point={id:'day',x:100,y:80,route:'drive',kind:'badge',badge:{width:40,height:20},offset:[0,-24],tolerance:30};
  const fit=(options={},obstacles=[])=>layoutPoints({area:{...area,obstacles},routes,
    points:[{...point,...options}]}).get('day')?.box;
  const preferred=fit();
  assert.deepEqual(preferred,{left:80,right:120,top:46,bottom:66});
  // A full-height obstruction would push the badge too far from its line.
  assert.equal(fit({},[preferred]),undefined);
  const obstacle={...preferred,top:59};
  const shifted=fit({},[obstacle]);
  assert.ok(shifted.bottom<obstacle.top);
  assert.ok(Math.hypot(shifted.top-preferred.top,shifted.left-preferred.left)<=30);
  assert.equal(fit({tolerance:0},[preferred]),undefined);
  assert.equal(fit({offset:[0,0],tolerance:0}),undefined);
  assert.equal(fit({route:'absent'}),undefined);
  assert.equal(fit({x:-1}),undefined);
  assert.deepEqual(fit(),preferred);
});

test('a P0 day label keeps its position when a lower priority photo competes for the only space',()=>{
  const routes=new Map([['drive',[{x:0,y:80},{x:200,y:80}]]]);
  const day={id:'day',priority:0,x:100,y:80,route:'drive',kind:'badge',badge:{width:40,height:20},offset:[0,-19],tolerance:0};
  const photo={id:'photo',priority:1,x:100,y:80,route:'drive',kind:'marker'};
  const compact={...area,bottom:90,left:79,right:121};
  const fit=points=>layoutPoints({area:compact,points,routes});
  assert.ok(fit([photo]).has('photo'));
  assert.ok(fit([day]).has('day'));
  assert.deepEqual([...fit([photo,day])],[...fit([day])]);
});

test('geographic labels yield to less flexible peers and respect shared whitespace',()=>{
  const box={left:65,right:95,top:60,bottom:70,gap:12};
  const river={id:'a',priority:1,tolerance:60,direction:0,kind:'place',fixed:[{box}]};
  const fixed={id:'z',priority:1,kind:'place',fixed:[{box}]};
  const result=layoutPoints({area,points:[river,fixed]});
  assert.equal(result.get('z').box,box);
  assert.equal(result.get('a').dy,0);
  assert.equal(result.get('a').dx,56);
  assert.ok(!layoutPoints({area,points:[fixed,{...river,tolerance:52}]}).has('a'));
});

test('a flexible name leaves a same-priority photo and its leader in place',()=>{
  const before=layoutPoints({area,points:[stop]}).get(stop);
  const flexible={...name,priority:1,tolerance:80};
  const after=layoutPoints({area,points:[flexible,stop]});
  assert.deepEqual(after.get(stop),before);
  assert.ok(!after.has(name.id));
});

test('river names can use unused footer space while clearing the legend',()=>{
  const river={id:'river',kind:'place',fixed:[{box:{left:40,right:100,top:115,bottom:130}}],direction:0,tolerance:0};
  const frame={...area,bottom:110,unreservedBottom:150};
  assert.ok(layoutPoints({area:frame,points:[river]}).has('river'));
  frame.obstacles=[{left:70,right:140,top:120,bottom:148}];
  assert.ok(!layoutPoints({area:frame,points:[river]}).has('river'));
});

test('trail leaders follow the selected text box and restore detail when space returns',()=>{
  const point={id:'walk',x:10,y:15,kind:'routeLabel',variants:[full,title,short]};
  const fit=bottom=>layoutPoints({area:{...area,bottom},points:[point]}).get(point.id);
  const compact=fit(30);
  assert.equal(compact.variant,title);
  assert.equal(compact.end.base,compact.anchor);
  assert.equal(compact.end.x,compact.box.left);
  assert.equal(compact.end.y,(compact.box.top+compact.box.bottom)/2);
  assert.equal(fit(100).variant,full);
});

test('trail labels avoid tracks and leaders avoid intervening controls',()=>{
  const point={id:'walk',x:35,y:68,kind:'routeLabel',variants:[full,title]};
  const routes=new Map([['section',[{x:50,y:64},{x:200,y:64}]]]);
  const obstacle={left:40,right:51,top:48,bottom:90};
  const {box,end}=layoutPoints({area:{...area,obstacles:[obstacle]},points:[point],routes}).get(point.id);
  assert.ok(box.top>64||box.bottom<64);
  assert.equal(end.x,point.x);
});

test('generated peaks yield to curated places and higher peaks win within P3',()=>{
  const fixed=[{box:{left:60,right:100,top:60,bottom:80}}];
  const low={id:'a',priority:3,rank:-3000,kind:'place',fixed};
  const high={id:'b',priority:3,rank:-7000,kind:'place',fixed};
  const manual={id:'c',priority:2,kind:'place',fixed};
  assert.deepEqual([...layoutPoints({area,points:[low,high]}).keys()],['b']);
  assert.deepEqual([...layoutPoints({area,points:[low,high,manual]}).keys()],['c']);
});

test('focused badge leaders retain their route anchor and avoid intervening boxes',()=>{
  const routes=new Map([['return',[{x:0,y:120},{x:200,y:120}]]]);
  const badge={id:'return_label',x:100,y:120,route:'return',kind:'badge',badge:{width:80,height:24,extended:true},offset:[0,-88],tolerance:0};
  const obstacles=[{left:96,right:104,top:70,bottom:80}];
  const {box,end}=layoutPoints({area:{...area,obstacles},routes,points:[badge]}).get(badge.id);
  assert.equal(end.base,badge);
  assert.equal(end.y,box.bottom);
  assert.ok(Math.abs(end.x-badge.x)>10);
});
