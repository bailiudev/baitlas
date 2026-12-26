// Optional offline asset generation. Unzip Natural Earth's HYP_50M_SR_W.zip
// https://naturalearth.s3.amazonaws.com/50m_raster/HYP_50M_SR_W.zip
// node src/build/world.js /path/to/HYP_50M_SR_W.tif
import sharp from 'sharp';
import {read} from 'shapefile';
import {worldPosition,worldWidth} from '../app/world.js';

const width=2880,height=1320;
const land=await read('data/shared/maps/ne_10m_land.shp');
const rings=land.features.flatMap(({geometry:g})=>g.type==='Polygon'?g.coordinates:g.coordinates.flat());
const paths=rings.map(ring=>{
  let last='',path='';
  for(const point of ring){
    const [x,y]=worldPosition(point);
    const next=Math.round(x*width)+','+Math.round(y*height);
    if(next!==last)path+=(last?' L':'M')+next;
    last=next;
  }
  return path+'Z';
});
const mask=await sharp(Buffer.from(`<svg width="${width}" height="${height}"><path fill-rule="evenodd" d="${paths.join('')}"/></svg>`)).ensureAlpha().extractChannel(3).raw().toBuffer();
const relief=sharp(process.argv[2]).resize(3600,1800).removeAlpha();
const pixels=await relief.clone().raw().toBuffer();
const smooth=await relief.blur(3).raw().toBuffer();
const rgba=Buffer.alloc(width*height*4);
const sage=[192,210,173],grass=[239,230,191],sand=[237,214,165],clay=[230,193,173];
const ice=[194,215,223],snow=[255,253,245];
// Quantize the source climate/elevation tints, retaining local relief contrast.
function tint(r,g,b,lat){
  if(b>g+5)return ice;
  if(g-r>21)return sage;
  if(r-g>16)return clay;
  if(r-g>5)return sand;
  if(r>182&&g>180&&b>175)return clay;
  if(lat>59)return ice;
  return grass;
}
for(let y=0;y<height;y++){
  const lat=85-145*(y+.5)/height;
  for(let x=0;x<width;x++){
    const k=y*width+x;
    if(!mask[k])continue;
    const lon=((x+.5)/width-.5)*360/worldWidth(lat);
    const i=3*(Math.floor((90-lat)*10)*3600+Math.floor((lon+180)*10));
    const r=smooth[i],g=smooth[i+1],b=smooth[i+2];
    const base=tint(r,g,b,lat);
    const white=Math.min(1,Math.max(0,(Math.min(r,g,b)-198+Math.max(0,pixels[i+1]-g)*1.6)/21));
    const light=(pixels[i+1]-g)*.94;
    for(let c=0;c<3;c++)rgba[4*k+c]=Math.max(0,Math.min(255,base[c]*(1-white)+snow[c]*white+light));
    rgba[4*k+3]=mask[k];
  }
}
await sharp(rgba,{raw:{width,height,channels:4}}).webp({quality:90}).toFile('data/shared/maps/world.webp');
