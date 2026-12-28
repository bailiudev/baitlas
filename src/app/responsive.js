const clamp=(n,[min,max])=>Math.max(min,Math.min(max,n));

// A scale may use two endpoints or additional intermediate reference sizes.
export function mapMetrics(width,height,stops,ranges){
  const edge=clamp(Math.min(width,height),[stops[0],stops.at(-1)]);
  const i=stops.findIndex((stop,index)=>index>0&&edge<=stop);
  const t=(edge-stops[i-1])/(stops[i]-stops[i-1]);
  return Object.fromEntries(Object.entries(ranges).map(([key,values])=>{
    const lo=values[i-1],hi=values[i];
    return [key,lo+(hi-lo)*t];
  }));
}

export function panelWidthFor(width,panel){
  return clamp(width*panel.fraction,panel.width);
}

// Compare the two overview scales in projected space. Always use the original
// project extent so selecting a trail or hiding the panel cannot flip the layout.
export function panelLayout(width,height,[[west,south],[east,north]],panel){
  const panelWidth=panelWidthFor(width,panel);
  if(width-panelWidth<panel.minMapWidth)return 'stack';
  // A full-width sheet becomes hard to read on wide landscape windows.
  if(width>=height && width>2*panel.width[1])return 'side';
  const mercator=lat=>Math.asinh(Math.tan(clamp(lat,[-85,85])*Math.PI/180));
  const dx=Math.abs(east-west)*Math.PI/180,dy=Math.abs(mercator(north)-mercator(south));
  const fit=(w,h)=>Math.min((w-48)/dx,(h-104)/dy);
  return fit(width-panelWidth,height)>=fit(width,height*(1-panel.sheetFraction))?'side':'stack';
}

// Interpolate across short edges so rotating the viewport preserves the photo size.
export function trailThumbnail(width,height){
  const edge=Math.min(width,height);
  const diameter=30+2*clamp((edge-320)/70,[0,1])
    +2*clamp((edge-390)/378,[0,1])+4*clamp((edge-768)/312,[0,1]);
  return {diameter,target:44};
}

// Measure proximity in maximum-zoom pixels so the same photos stay together.
// Each trail and viewport has its own fitted zoom. Before fit, or if the
// entire trail already fits at maximum zoom, use the ordinary placement.
export function thumbnailFan(level,fit,max,{clusterRadius,maxLeader}){
  if(!(fit<max&&level>fit))return null;
  const progress=Math.min(1,(level-fit)/(max-fit));
  return {progress,clusterRadius:clusterRadius*2**(level-max),limit:62+(maxLeader-62)*progress};
}
