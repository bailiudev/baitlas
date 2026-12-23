const patterns={solid:null,dashed:'7 5',dotted:'1 4','dash-dot':'7 4 1 4'};

export function hikingRouteStyle(route,muted,casingColor){
  const {style,inactive}=route;
  const border=casingColor && style.outline ? style.outline.width : 0;
  return {color:casingColor||route.color,weight:style.width+2*border,
    opacity:muted?inactive.opacity:style.opacity,dashArray:patterns[style.pattern]};
}

// Group identical road segments in either direction, including return trips.
// A change in the set of travel days starts a new stretch of road.
export function driveSections(drives){
  const edges=new Map();
  for(const {geometry,properties} of drives){
    const path=geometry.coordinates;
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i];
      const start=a.join(','),end=b.join(',');
      if(start===end)continue;
      const key=start<end?start+';'+end:end+';'+start;
      if(!edges.has(key))edges.set(key,{a,b,days:new Map()});
      edges.get(key).days.set(properties.day,properties);
    }
  }
  const sections=[];
  for(const {a,b,days} of edges.values()){
    const last=sections.at(-1);
    const routes=[...days.values()].sort((a,b)=>a.day-b.day);
    const key=routes.map(r=>r.id).join(',');
    if(last && last.key===key && last.path.at(-1)===a) last.path.push(b);
    else sections.push({key,path:[a,b],routes});
  }
  return sections;
}

export function driveWidth(routes,gap){
  return routes.reduce((sum,r)=>sum+r.style.width,0)+(routes.length-1)*gap;
}

export function driveLanes(routes,gap){
  const total=driveWidth(routes,gap);
  let left=-total/2;
  return routes.map(route=>{
    const offset=left+route.style.width/2;
    left+=route.style.width+gap;
    return {route,offset};
  });
}

// Work in maximum-zoom pixels. Farthest-first insertion gives each photo a
// stable priority across zoom levels, even when a short leader is needed.
export function rankPhotoStops(photos, anchors, minGap=30){
  const pending=[...photos].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(({id,x,y})=>({id,x,y,ids:[id],gap:Infinity}));
  const stops=[];
  function measure(point){
    for(const photo of pending){
      photo.gap=Math.min(photo.gap,Math.hypot(point.x-photo.x,point.y-photo.y));
    }
  }
  anchors.forEach(measure);
  while(pending.length){
    const next=pending.reduce((a,b)=>a.gap>=b.gap?a:b);
    pending.splice(pending.indexOf(next),1);
    stops.push(next);
    measure(next);
    // Only group photos that cannot separate even at maximum zoom.
    for(let i=0;i<pending.length;){
      const p=pending[i];
      if(Math.hypot(p.x-next.x,p.y-next.y)<minGap){
        next.ids.push(p.id);
        pending.splice(i,1);
      }else i++;
    }
  }
  return stops;
}
