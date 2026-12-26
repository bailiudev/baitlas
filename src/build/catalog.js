import {simplify} from '@turf/simplify';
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

// Fit geographic features into a square without stretching the park or route.
export function mapThumbnail(map,features,base=[],washes=[]) {
  const [[west,south],[east,north]]=map.bounds;
  const aspect=Math.cos((north+south)*Math.PI/360);
  const scale=88/Math.max((east-west)*aspect,north-south);
  const xy=([lon,lat])=>[(50+(lon-(east+west)/2)*scale*aspect).toFixed(1),
    (50-(lat-(north+south)/2)*scale).toFixed(1)].join(',');
  const safe=color=>/^#[a-f0-9]{6}$/i.test(color)?color:'#385e59';
  function shape({geometry}){
    const rings=geometry.type==='MultiPolygon'?geometry.coordinates.flat():geometry.coordinates;
    // Simplify as lines so tiny islands can collapse without preserving a polygon.
    return rings.map(ring=>{
      const line=simplify({type:'LineString',coordinates:ring},{tolerance:.45/scale});
      return line.coordinates.length<4?'':'M'+line.coordinates.map(xy).join(' ')+'Z';
    }).join('');
  }
  const regions=features.filter(f=>f.properties.kind==='region');
  let layers;
  if(map.atlas && regions.length){
    const colors=map.atlas.colors;
    const park=regions.map(shape).join('');
    layers=`<clipPath id="park"><path d="${park}"/></clipPath>
      <path d="${park}" fill="${safe(colors.plain)}" stroke="#b6a787"/>
      <g clip-path="url(#park)">${washes.map(f=>`<path d="${shape(f)}" fill="${safe(colors[f.properties.role])}"/>`).join('')}</g>`;
  }else{
    const land=base.filter(f=>f.properties.kind==='land').map(shape).join('');
    const routes=features.filter(f=>f.properties.kind==='route');
    layers=(land?`<rect width="100" height="100" fill="#bcd2d8"/><path d="${land}" fill="#e6dfbe" fill-rule="evenodd"/>`:'')
      +regions.map(f=>`<path d="${shape(f)}" fill="${safe(f.properties.color)}" opacity=".4"/>`).join('')
      +routes.map(f=>`<polyline points="${f.geometry.coordinates.map(xy).join(' ')}" fill="none" stroke="${safe(f.properties.color)}" stroke-width="3" stroke-linejoin="round"/>`).join('');
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#f7f5ee"/>${layers}</svg>`;
}
