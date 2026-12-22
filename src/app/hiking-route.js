export function hikingRouteStyle(route,muted){
  const inactiveOpacity=route.mode==='drive' ? 0.22 : 0.26;
  return {color:route.color,weight:3.6,opacity:muted ? inactiveOpacity : 1,dashArray:null};
}

// Each drive follows the same road home. Draw that road once, splitting the
// common approach into two lanes in screen space so zoom never changes the gap.
export function driveLanes(paths,spacing){
  const [a,b]=paths;
  let fork=0;
  while(fork<Math.min(a.length,b.length)&&a[fork].x===b[fork].x&&a[fork].y===b[fork].y) fork++;
  return paths.map((path,lane)=>path.map((point,i)=>{
    if(i>=fork||fork<2)return point;
    const prev=path[Math.max(0,i-1)],next=path[Math.min(fork-1,i+1)];
    const x=next.x-prev.x,y=next.y-prev.y;
    const scale=(lane-.5)*spacing/(Math.hypot(x,y)||1);
    return {x:point.x-y*scale,y:point.y+x*scale};
  }));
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

// Use the nearest point on the recorded/estimated route to orient the leader.
// Ignore remote segments: a photo taken off the road must keep its own location.
function nearestSegment(point,paths){
  let best=Infinity,foot;
  for(const path of paths)for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],dx=b.x-a.x,dy=b.y-a.y;
    if(!dx&&!dy)continue;
    const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy)));
    const x=a.x+t*dx,y=a.y+t*dy;
    const d=(x-point.x)**2+(y-point.y)**2;
    if(d<best){
      best=d;
      foot={x,y,angle:Math.atan2(dx,-dy),distance:Math.sqrt(d)};
    }
  }
  return foot;
}

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function crosses(a,b,c,d){
  const side=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
  return side(a,b,c)*side(a,b,d)<0 && side(c,d,a)*side(c,d,b)<0;
}

// All coordinates are projected pixels at the current zoom. Leave well-spaced
// stops alone, then try short normals on both sides before angled offsets.
export function placePhotoStops(stops,anchors,routes,gap,obstacles=[]){
  const placed=[];
  const paths=[...routes.values()];
  for(const stop of stops){
    const fits=p=>anchors.every(a=>distance(a,p)>=26) &&
      obstacles.every(r=>p.x<r.left-10||p.x>r.right+10||p.y<r.top-10||p.y>r.bottom+10) &&
      placed.every(other=>distance(other,p)>=gap);
    if(fits(stop)){
      placed.push({...stop,base:stop});
      continue;
    }
    const near=nearestSegment(stop,[routes.get(stop.route)||[]]);
    const base=near?.distance<=6?near:stop;
    if(anchors.some(a=>distance(a,base)<8))continue;
    let choice;
    for(const length of [16,20,24]){
      for(const turn of [0,Math.PI/6,-Math.PI/6,Math.PI/3,-Math.PI/3]){
        for(const sign of [1,-1]){
          const angle=(near?.angle??0)+turn;
          const p={x:base.x+sign*length*Math.cos(angle),y:base.y+sign*length*Math.sin(angle)};
          if(!fits(p)||placed.some(other=>crosses(base,p,other.base,other)))continue;
          // A leader starting under a neighbouring disk needs a clear exit.
          if(placed.some(other=>distance(other,base)<8&&distance(other,p)<gap+2))continue;
          if((nearestSegment(p,paths)?.distance??Infinity)<10)continue;
          choice={...stop,...p,base};
          break;
        }
        if(choice)break;
      }
      if(choice)break;
    }
    if(choice)placed.push(choice);
  }
  return placed;
}
