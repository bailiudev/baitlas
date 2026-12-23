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
  const pending=photos.map(({id,x,y})=>({id,x,y,ids:[id],gap:Infinity}));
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

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function crosses(a,b,c,d){
  const side=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
  return side(a,b,c)*side(a,b,d)<0 && side(c,d,a)*side(c,d,b)<0;
}

function clearance(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(a.x+t*dx-p.x,a.y+t*dy-p.y);
}

// Work in projected pixels. Only segments within leader length + symbol
// clearance can affect a candidate, even on a very long GPS track.
function nearbySegments(p,routes){
  const segments=[];
  for(const path of routes.values())for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i];
    if(Math.min(a.x,b.x)>p.x+38||Math.max(a.x,b.x)<p.x-38||
       Math.min(a.y,b.y)>p.y+38||Math.max(a.y,b.y)<p.y-38)continue;
    segments.push([a,b]);
  }
  return segments;
}

// Lay out trailheads first, then photos in stable priority order. Never move
// the GPS end of a leader. Crowded secondary stops can reappear on zoom.
export function placePhotoStops(stops,anchors,routes,gap,obstacles=[]){
  const placed=[];
  const points=[...anchors,...stops];
  const preferredLength=gap<29?16:19;
  for(const [index,base] of points.entries()){
    const primary=index<anchors.length;
    const segments=nearbySegments(base,routes);
    const nearby=points.slice(index+1).filter(q=>distance(base,q)<40);
    let best,score=Infinity;
    for(const length of [19,16,24])for(let i=0;i<16;i++){
      const angle=i*Math.PI/8;
      const p={x:base.x+length*Math.cos(angle),y:base.y+length*Math.sin(angle)};
      const blocked=obstacles.some(r=>p.x>r.left-10&&p.x<r.right+10&&p.y>r.top-10&&p.y<r.bottom+10);
      const collision=placed.some(q=>distance(p,q)<gap||clearance(p,q.base,q)<8||clearance(q,base,p)<8);
      if(!primary&&(blocked||collision))continue;
      let separation=14,intersection=false;
      for(const [a,b] of segments){
        separation=Math.min(separation,clearance(p,a,b));
        if(crosses(base,p,a,b)&&clearance(base,a,b)>3)intersection=true;
      }
      if(!primary&&separation<10)continue;
      const crossing=placed.some(q=>crosses(base,p,q.base,q));
      // Leave exits for nearby stops that have yet to be placed.
      const crowding=nearby.filter(q=>distance(p,q)<15).length;
      const cost=crowding*6+(i%2)*2+Number(collision)*1000+Number(blocked)*200+Number(intersection)*30+
        Number(crossing)*60+Math.max(0,11-separation)*10+(14-separation)+Math.abs(preferredLength-length);
      if(cost<score){
        score=cost;
        best={...base,...p,base};
      }
    }
    if(best)placed.push(best);
  }
  return placed;
}
