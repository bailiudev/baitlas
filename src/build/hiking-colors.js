// A trip day may have multiple tracks, including both drives and hikes.
export function applyHikingColors(features,{roles,pigments,dayCycle}){
  const colors=Object.fromEntries(Object.entries(roles).map(([key,name])=>[key,pigments[name]]));
  if(dayCycle.length!==4 || new Set(dayCycle).size!==4 || dayCycle.some(name=>!pigments[name])){
    throw new Error('Expected four distinct hiking day pigments');
  }
  for(const {properties:p} of features){
    if(p.kind==='region') p.color=colors.boundary;
    if(p.kind!=='route') continue;
    if(!Number.isSafeInteger(p.day)||p.day<1) throw new Error('Invalid trip day for '+p.id);
    p.color??=pigments[dayCycle[(p.day-1)%dayCycle.length]];
  }
  return colors;
}
