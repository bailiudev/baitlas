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
  checkIds(config.tour,'Home tour');
  for(const id of config.tour){
    const home=byId.get(id).home;
    if(!home)throw new Error(`Home tour project lacks focus metadata: ${id}`);
    coordinate(home.anchor);
  }
  if(!Array.isArray(config.collections))throw new Error('Collections must be a list');
  const keys=new Set();
  for(const collection of config.collections){
    if(!/^[a-z0-9-]+$/.test(collection.id)||!collection.title?.trim()||keys.has(collection.id))throw new Error(`Invalid collection: ${collection.id}`);
    keys.add(collection.id);checkIds(collection.projects,`Collection ${collection.id}`);
  }
  return config;
}

// A static preview of actual authored routes, regions and markers, projected into each project's map bounds.
export function mapThumbnail(map,features) {
  const [sw,ne]=map.bounds;
  const width=640,height=360,pad=24;
  const px=([lon,lat])=>[pad+(lon-sw[0])/(ne[0]-sw[0])*(width-2*pad),height-pad-(lat-sw[1])/(ne[1]-sw[1])*(height-2*pad)];
  const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const xy=c=>px(c).map(n=>n.toFixed(2)).join(',');
  const grid=[];
  for(let i=1;i<6;i++)grid.push(`<path d="M ${i*width/6} 0 V ${height} M 0 ${i*height/6} H ${width}"/>`);
  const regions=features.filter(f=>f.properties.kind==='region').map(f=>`<polygon points="${f.geometry.coordinates[0].map(xy).join(' ')}" fill="${safe(f.properties.color)}" fill-opacity=".12" stroke="${safe(f.properties.color)}" stroke-opacity=".52" stroke-width="1.5"/>`).join('');
  const routes=features.filter(f=>f.properties.kind==='route').map(f=>`<polyline points="${f.geometry.coordinates.map(xy).join(' ')}" fill="none" stroke="${safe(f.properties.color)}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`).join('');
  const markers=features.filter(f=>f.properties.kind==='marker'&&!f.properties.photo).map(f=>`<circle cx="${px(f.geometry.coordinates)[0].toFixed(2)}" cy="${px(f.geometry.coordinates)[1].toFixed(2)}" r="4" fill="#344e40" stroke="#fff" stroke-width="2"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img"><rect width="640" height="360" fill="#e6eee9"/><g stroke="#a9bcb4" stroke-opacity=".46" stroke-width=".7">${grid.join('')}</g><g>${regions}${routes}${markers}</g></svg>`;
}

export function homeFeatures(features) {
  const sample=points=>{const step=Math.max(1,Math.ceil(points.length/180));const reduced=points.filter((_,i)=>i%step===0);if(reduced.at(-1)!==points.at(-1))reduced.push(points.at(-1));return reduced;};
  return features.filter(f=>['route','region'].includes(f.properties.kind)).map(f=>({type:'Feature',properties:{color:f.properties.color},geometry:{type:f.geometry.type,coordinates:f.geometry.type==='LineString'?sample(f.geometry.coordinates):f.geometry.coordinates.map(sample)}}));
}
