const patterns={solid:null,dashed:'7 5',dotted:'1 4','dash-dot':'7 4 1 4'};

export function hikingRouteStyle(route,muted,casingColor){
  const {style,inactive}=route;
  const border=casingColor && style.outline ? style.outline.width : 0;
  return {color:casingColor||route.color,weight:style.width+2*border,
    opacity:muted?inactive.opacity:style.opacity,dashArray:patterns[style.pattern]};
}

// Group identical road segments in either direction, including return trips.
// A change in the set of route IDs starts a new stretch of road.
export function driveSections(drives){
  const edges=new Map();
  for(const {geometry,properties} of drives){
    const path=geometry.coordinates;
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i];
      const start=a.join(','),end=b.join(',');
      if(start===end)continue;
      const key=start<end?start+';'+end:end+';'+start;
      if(!edges.has(key))edges.set(key,{a,b,lines:new Map()});
      edges.get(key).lines.set(properties.id,properties);
    }
  }
  const sections=[];
  for(const {a,b,lines} of edges.values()){
    const last=sections.at(-1);
    const routes=[...lines.values()];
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

// Positive offsets always point down, with an east/west component for
// diagonal and nearly vertical journeys. Reversing a path preserves its axis.
export function laneAxis({x,y}){
  const slope=x?Math.max(-2,Math.min(2,y/x)):2;
  const length=Math.hypot(slope,1);
  return {x:-slope/length,y:1/length};
}

// Use the same vertex normals for the painted road and its leader anchors.
export function offsetLane(line,offset,axis){
  if(axis)return line.map(p=>({x:p.x+axis.x*offset,y:p.y+axis.y*offset}));
  return line.map((point,i)=>{
    const prev=line[Math.max(0,i-1)],next=line[Math.min(line.length-1,i+1)];
    const dx=next.x-prev.x,dy=next.y-prev.y;
    const scale=offset/(Math.hypot(dx,dy)||1);
    return {x:point.x-dy*scale,y:point.y+dx*scale};
  });
}

// Match the nearest section of this route, including unshared sections at forks.
// Interpolate along the rendered lane so a bend uses the same offset as the map.
export function sharedAnchor(point,roads){
  let best=Infinity,anchor;
  for(const {path,lanes} of roads){
    const lane=lanes.find(l=>l.route.id===point.route);
    if(!lane)continue;
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i],dx=b.x-a.x,dy=b.y-a.y;
      const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy||1)));
      const x=a.x+t*dx,y=a.y+t*dy;
      const d=Math.hypot(x-point.x,y-point.y);
      if(d>=best)continue;
      best=d;
      anchor=undefined;
      if(lanes.length<2)continue;
      const u=lane.path[i-1],v=lane.path[i];
      const px=u.x+t*(v.x-u.x),py=u.y+t*(v.y-u.y);
      // At a bend the interpolated displacement also has a tangential
      // component. Use the local road normal to choose the outward side.
      const side=Math.sign(lane.offset);
      anchor={x:px,y:py,outward:{x:-dy*side,y:dx*side},lanes};
    }
  }
  return anchor;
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
    // A zero gap keeps even exact duplicates as individual candidates.
    if(minGap===0)continue;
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
