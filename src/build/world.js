// Optional offline asset generation. Unzip Natural Earth's HYP_50M_SR_W.zip
// https://naturalearth.s3.amazonaws.com/50m_raster/HYP_50M_SR_W.zip
// https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_glaciated_areas.zip
// node src/build/world.js HYP_50M_SR_W.tif ne_10m_glaciated_areas.shp
import sharp from 'sharp';
import {read} from 'shapefile';
import {world,worldPosition,worldOffset} from '../app/world.js';

const density=10,width=world.width*density,height=world.height*density;
const svg=body=>Buffer.from(`<svg width="${width}" height="${height}">${body}</svg>`);
async function paths(layer,rank=Infinity){
  const {features}=await read(layer);
  const paths=[];
  for(const {geometry,properties} of features){
    if(!geometry||properties.scalerank>rank)continue;
    const lines=geometry.type==='LineString'?[geometry.coordinates]:
      geometry.type==='MultiPolygon'?geometry.coordinates.flat():geometry.coordinates;
    for(const line of lines){
      // Move whole rings together so a polygon never spans the seam.
      const offset=worldOffset(line[0]);
      let last='',path='';
      for(const point of line){
        const [x,y]=worldPosition(point,offset);
        const next=Math.round(x*width)+','+Math.round(y*height);
        if(next!==last)path+=(last?' L':'M')+next;
        last=next;
      }
      paths.push(path);
    }
  }
  return paths.join('');
}
const land=await paths('data/shared/maps/ne_10m_land.shp');
const lakes=await paths('data/shared/maps/ne_10m_lakes.shp',2);
const rivers=await paths('data/shared/maps/ne_10m_rivers_lake_centerlines.shp',2);
const glaciers=await paths(process.argv[3]);
const mask=await sharp(svg(`<path fill-rule="evenodd" d="${land}"/>`)).ensureAlpha().extractChannel(3).raw().toBuffer();
const smooth=await sharp(process.argv[2]).resize(360*density,180*density).blur(6).removeAlpha().raw().toBuffer();
const rgba=Buffer.alloc(width*height*4);

// Group the source relief tints into flat bands. The green/red difference
// separates humid lowlands from dry terrain. Ice uses a dedicated overlay.
function tint(r,g,b,lat,lon){
  const dry=r-g;
  if(lat>60&&lon< -15&&lon> -74&&b>g+4)return 0xfffefa;
  if(lat>52&&lat+Math.min(8,(b-g+6)*.68)+3*Math.sin(lon*.12)>65&&dry<6)return 0xc8cdb4;
  if(dry< -23)return 0xb9cb96;
  if(dry< -12)return 0xc5d3a5;
  if(dry>24)return 0xceaa8b;
  if(dry>14||Math.min(r,g,b)>178)return 0xe9b99f;
  return dry>6?0xefcd8e:0xf2e7aa;
}
for(let y=0;y<height;y++){
  const lat=world.north-(y+.5)/density;
  const row=(90-world.north)*density+y;
  for(let x=0;x<width;x++){
    const k=y*width+x;
    if(!mask[k])continue;
    const col=(x+(world.west+540)*density)%(360*density);
    const i=3*(row*360*density+col);
    const color=tint(smooth[i],smooth[i+1],smooth[i+2],lat,(col+.5)/density-180);
    rgba.writeUInt32BE(color*256+mask[k],4*k);
  }
}
const overlay=svg(`<path d="${glaciers}" fill="#fffefa" stroke="#fffefa" stroke-width="4" fill-rule="evenodd"/>
  <path d="${land}" fill="none" stroke="#9aa99d" stroke-opacity=".48" stroke-width="1.4"/>
  <path d="${lakes}" fill="#94b8c3" fill-rule="evenodd"/>
  <path d="${rivers}" fill="none" stroke="#88a9af" stroke-width="2.1"/>`);
await sharp(rgba,{raw:{width,height,channels:4}}).composite([{input:overlay}])
  .webp({lossless:true}).toFile('data/shared/maps/world.webp');
