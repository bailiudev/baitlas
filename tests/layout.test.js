import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutPoints} from '../src/app/layout.js';

const area={left:0,top:0,right:200,bottom:150};
const full={text:'Full',width:100,height:34};
const title={text:'Title',width:100,height:18};
const short={text:'Short',width:46,height:18};
const trail={id:'trail',priority:0,x:55,y:55,icon:true,variants:[full,title,short]};
const stop={id:'stop',priority:1,x:55,y:55,icon:true};
const name={id:'name',priority:2,fixed:[{box:{left:0,top:0,right:190,bottom:140}}]};

test('identical geometry is independent of input order and intervening layouts',()=>{
  const points=[name,stop,trail];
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
  const point={...trail,icon:false,x:10,y:12};
  const fit=(right,bottom)=>layoutPoints({area:{...area,right,bottom},points:[point]}).get('trail');
  assert.equal(fit(130,55).variant,full);
  assert.equal(fit(115,36).variant,full);
  assert.equal(fit(115,28).variant,title);
  assert.equal(fit(75,28).variant,short);
  assert.ok(fit(40,28).anchor);
  assert.equal(fit(40,28).box,undefined);
});

test('fixed geographic names can shorten without moving or displacing primary symbols',()=>{
  const compact={text:'Short',box:{left:120,top:20,right:158,bottom:40}};
  const geo={...name,fixed:[...name.fixed,compact]};
  const result=layoutPoints({area,points:[geo,stop]});
  assert.deepEqual(result.get('name'),compact);
});

test('nearby anchored places can keep independent labels when their dots coincide',()=>{
  const points=['a','b'].map(id=>({id,x:90,y:65,variants:[title]}));
  const result=layoutPoints({area,points});
  assert.ok(result.get('b').anchor.hidden);
  assert.ok(result.get('a').box.bottom<=result.get('b').box.top);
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
