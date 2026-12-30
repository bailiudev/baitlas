import {coordinate} from './validate.js';
import {readFile} from 'node:fs/promises';
import path from 'node:path';

// Only cartographic lines go to the Leaflet line renderer. Places and
// project regions retain their own visibility and collision behavior.
export async function readGeography(dir){
  const data=JSON.parse(await readFile(path.join(dir,'map/geography.geojson'),'utf8'));
  if(data.type!=='FeatureCollection'||!Array.isArray(data.features))throw Error('Invalid geography in '+dir);
  const places=[],regions=[],features=[];
  const ids=new Set();
  for(const f of data.features){
    if(f.type!=='Feature'||!f.geometry||!f.properties)throw Error('Invalid geography feature');
    const {type,coordinates}=f.geometry;
    const {kind,regional,...properties}=f.properties;
    if(type==='Point'){
      if(!/^[a-z0-9_-]+$/.test(f.id??'')||ids.has(f.id))throw Error('Invalid or duplicate place '+f.id);
      ids.add(f.id);
      places.push(f);
    }else if(type==='Polygon'&&kind==='region')regions.push(f);
    else if(type==='Polygon'&&kind==='wash')continue; // Input to offline relief preparation.
    else{
      if(!['river','regionalRiver','homeland','trail','road','approach','context'].includes(kind))throw Error('Invalid atlas layer '+kind);
      const lines=type==='LineString'?[coordinates]:type==='MultiLineString'?coordinates:[];
      if(!lines.length||lines.some(line=>line.length<2))throw Error('Invalid atlas line');
      for(const line of lines)line.forEach(coordinate);
      features.push({...f,properties:{kind,...properties}});
    }
  }
  return {places,regions,basemap:{type:'FeatureCollection',features,riverWash:data.riverWash}};
}

export const serializeBasemap=basemap=>JSON.stringify(basemap,(_,value)=>typeof value==='number'?Math.round(value*100000)/100000:value);
