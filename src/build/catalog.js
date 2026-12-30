import sharp from 'sharp';
import {coordinate} from './validate.js';

export function validateDirectory(config, projects) {
  const byId=new Map(projects.map(p=>[p.id,p]));
  const checkIds=(ids,label)=>{
    if(!Array.isArray(ids))throw new Error(`${label} must list project IDs`);
    const seen=new Set();
    for(const id of ids){
      if(!byId.has(id))throw new Error(`${label} has unknown project: ${id}`);
      if(seen.has(id))throw new Error(`${label} repeats project: ${id}`);
      seen.add(id);
    }
  };
  for(const project of projects)if(project.home)coordinate(project.home.anchor);
  if(!Array.isArray(config.collections))throw new Error('Collections must be a list');
  const keys=new Set();
  for(const collection of config.collections){
    if(!/^[a-z0-9-]+$/.test(collection.id)||!collection.title?.trim()||keys.has(collection.id))throw new Error(`Invalid collection: ${collection.id}`);
    keys.add(collection.id);checkIds(collection.projects,`Collection ${collection.id}`);
  }
  return config;
}

// Reuse the shaded, unlabeled overview. Match the map's Mercator projection
// so the park boundary and river stay aligned with the terrain at any size.
export async function atlasThumbnail(map,features,base,overview){
  const [west,south,east,north]=map.atlas.bounds;
  const merc=lat=>Math.asinh(Math.tan(lat*Math.PI/180));
  const x=lon=>(lon-west)/(east-west);
  const y=lat=>(merc(north)-merc(lat))/(merc(north)-merc(south));
  const [[left,bottom],[right,top]]=map.bounds;
  const side=Math.min(1,Math.max(x(right)-x(left),y(bottom)-y(top))/.82);
  const start=center=>Math.max(0,Math.min(1-side,center-side/2))*1000;
  const view=[start((x(left)+x(right))/2),start((y(top)+y(bottom))/2),side*1000,side*1000];
  const xy=([lon,lat])=>Math.round(x(lon)*1000)+','+Math.round(y(lat)*1000);
  const outlines=features.filter(f=>f.properties.kind==='region').map(f=>
    `<polygon points="${f.geometry.coordinates[0].map(xy).join(' ')}"/>`);
  const rivers=base.filter(f=>f.properties.kind==='river').map(f=>
    `<polyline points="${f.geometry.coordinates.map(xy).join(' ')}"/>`);
  const terrain=await sharp(overview).resize(300,300,{fit:'fill'}).webp({quality:90}).toBuffer();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.join(' ')}" fill="none">
    <image width="1000" height="1000" href="data:image/webp;base64,${terrain.toString('base64')}"/>
    <g stroke="#b8aa8a" stroke-width="4">${outlines.join('')}</g>
    <g stroke="#86abb5" stroke-width="8" stroke-linejoin="round">${rivers.join('')}</g>
  </svg>`;
}
