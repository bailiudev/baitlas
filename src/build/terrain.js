import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';
import {parseDocument} from 'htmlparser2';
import render from 'dom-serializer';
import sharp from 'sharp';
import {coordinate} from './validate.js';

const overlaysInOrder=['facets','contours'];
const tags=new Set(['svg','g','path','rect']);
function checkDrawing(node,file){
  if(node.type==='text'&&!node.data.trim())return;
  if(!tags.has(node.name)||Object.entries(node.attribs).some(([key,value])=>
    /^(on|style|.*href)/i.test(key)||/url\s*\(/i.test(value)))throw Error('Invalid terrain drawing in '+file);
  for(const child of node.children)checkDrawing(child,file);
}

function drawing(viewBox,nodes){
  const box=viewBox?.trim().split(/\s+/).map(Number);
  if(box?.length!==4||!box.every(Number.isFinite)||box[2]<=0||box[3]<=0)throw Error('Invalid terrain viewport');
  const body=render(nodes,{xmlMode:true});
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" preserveAspectRatio="none">${body}</svg>\n`);
}

function parts(node){
  const {viewBox}=node.attribs;
  const layers={base:[]};
  for(const child of node.children){
    const key=child.attribs?.class;
    if(!key)layers.base.push(child);
    else if(overlaysInOrder.includes(key)&&!layers[key])layers[key]=drawing(viewBox,child);
    else throw Error('Invalid terrain layer '+key);
  }
  layers.base=drawing(viewBox,layers.base);
  return layers;
}

// SVG sheets occupy a standard XYZ cell. Backgrounds can be cropped within
// the cell. A sparse sheet contains one nested viewport per occupied child.
export async function buildTerrain(dir){
  const assets=new Map(), levels=new Map(), atlas={};
  const files=(await readdir(dir)).filter(f=>f!=='geography.geojson'&&f!=='map.yaml').sort();
  for(const file of files){
    const match=/^(0|[1-9]\d*)-(0|[1-9]\d*)-(0|[1-9]\d*)\.svg$/.exec(file);
    if(!match)throw Error('Unexpected map file '+file);
    const [z,x,y]=match.slice(1).map(Number);
    const fail=()=>{throw Error('Invalid terrain sheet '+file);};
    if(z>22||x>=2**z||y>=2**z)fail();
    const doc=parseDocument(await readFile(path.join(dir,file),'utf8'),{xmlMode:true});
    for(const child of doc.children)checkDrawing(child,file);
    if(doc.children.filter(n=>n.name).length!==1)fail();
    const root=doc.children.find(n=>n.name);
    if(root.name!=='svg')fail();
    const attrs=root.attribs,role=attrs['data-layer'];
    if(role){
      const key=role==='core'?'bounds':'region';
      if(!['region','core'].includes(role)||atlas[key])fail();
      const limits=attrs['data-bounds']?.trim().split(/\s+/).map(Number);
      if(limits?.length!==4)fail();
      const [w,s,e,n]=limits;
      coordinate([w,s]);coordinate([e,n]);
      const lon=u=>360*u/2**z-180;
      const lat=v=>Math.atan(Math.sinh(Math.PI*(1-2*v/2**z)))*180/Math.PI;
      if(w>=e||s>=n||w<lon(x)-1e-8||e>lon(x+1)+1e-8||n>lat(y)+1e-8||s<lat(y+1)-1e-8)fail();
      atlas[key]=[w,s,e,n];
      const {base,contours,facets}=parts(root);
      if(facets)fail();
      const image=sharp(base);
      const name=role==='core'?'overview':'region';
      if(attrs['data-detail-zoom']){
        atlas.detailZoom=Number(attrs['data-detail-zoom']);
        if(role!=='core'||!Number.isFinite(atlas.detailZoom))fail();
        assets.set('detail.webp',await image.clone().webp({quality:98}).toBuffer());
        image.resize(1220);
      }
      if(contours){
        if(role!=='core')fail();
        assets.set('contours-detail.webp',await sharp(contours).webp({lossless:true}).toBuffer());
        atlas.contours=true;
      }
      assets.set(name+'.webp',await image.webp(attrs['data-quality']?
        {quality:Number(attrs['data-quality'])}:{lossless:true}).toBuffer());
      continue;
    }
    const box=attrs.viewBox?.trim().split(/\s+/).map(Number);
    if(box?.length!==4)fail();
    const [left,top,size,height]=box;
    const zoom=z+Math.log2(size),minZoom=Number(attrs['data-min-zoom']);
    if(left!==0||top!==0||size!==height||size<1||!Number.isInteger(zoom)||zoom>22||!Number.isFinite(minZoom))fail();
    const fade=attrs['data-fade']==='true';
    const tiles=root.children.filter(n=>n.name);
    if(!tiles.length)fail();
    for(const tile of tiles){
      const i=Number(tile.attribs.x),j=Number(tile.attribs.y);
      if(tile.name!=='svg'||tile.attribs.width!=='1'||tile.attribs.height!=='1'||
         ![i,j].every(v=>Number.isInteger(v)&&v>=0&&v<size))fail();
      const tx=x*size+i,ty=y*size+j;
      const prefix=`tiles/${zoom}-${tx}-${ty}`;
      if(assets.has(prefix+'.webp'))fail();
      const {base,...vectors}=parts(tile);
      const overlays=overlaysInOrder.filter(key=>vectors[key]);
      if(!levels.has(zoom))levels.set(zoom,{zoom,minZoom,fade,overlays,tiles:[]});
      const level=levels.get(zoom);
      if(minZoom!==level.minZoom||fade!==level.fade||String(overlays)!==String(level.overlays))fail();
      level.tiles.push([tx,ty]);
      assets.set(prefix+'.webp',await sharp(base).webp({lossless:true,effort:2}).toBuffer());
      for(const key of overlays)assets.set(prefix+'-'+key+'.svg',vectors[key]);
    }
  }
  if(!atlas.bounds||!atlas.region)throw Error('Missing atlas backgrounds in '+dir);
  atlas.levels=[...levels.values()].sort((a,b)=>a.zoom-b.zoom);
  return {atlas,assets};
}
