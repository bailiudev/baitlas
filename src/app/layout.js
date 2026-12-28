import {sharedAnchor} from './hiking-route.js';

export const trailRadius=2;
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
function nearbySegments(p,routes,radius=48){
  const segments=[];
  for(const [id,path] of routes)for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i];
    if(Math.min(a.x,b.x)>p.x+radius||Math.max(a.x,b.x)<p.x-radius||
       Math.min(a.y,b.y)>p.y+radius||Math.max(a.y,b.y)<p.y-radius)continue;
    segments.push([a,b,id]);
  }
  return segments;
}

const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const inside=(r,a)=>r.left>=a.left&&r.right<=a.right&&r.top>=a.top&&r.bottom<=a.bottom;
const overlaps=(a,b,gap)=>a.left<b.right+gap&&a.right+gap>b.left&&a.top<b.bottom+gap&&a.bottom+gap>b.top;
const square=({x,y},r)=>({left:x-r,right:x+r,top:y-r,bottom:y+r});
const padding=[6,0];
const directions=[4,-4,0,8,2,-2,6,-6,3,-3,5,-5,1,-1,7,-7].map(i=>
  [Math.cos(i*Math.PI/8),Math.sin(i*Math.PI/8)]);

// Intermediate bearings provide a second chance in a crowded cluster.
const fineDirections=directions.map(([x,y])=>Math.atan2(y,x)+Math.PI/16)
  .map(angle=>[Math.cos(angle),Math.sin(angle)]);

const photoDirections=[...directions,...fineDirections];

function intersects(r,a,b){
  if(Math.min(a.x,b.x)>r.right||Math.max(a.x,b.x)<r.left||
     Math.min(a.y,b.y)>r.bottom||Math.max(a.y,b.y)<r.top)return false;
  const dx=b.x-a.x,dy=b.y-a.y;
  return Math.abs(dx*(r.top+r.bottom-2*a.y)-dy*(r.left+r.right-2*a.x))<=
    Math.abs(dx)*(r.bottom-r.top)+Math.abs(dy)*(r.right-r.left);
}

// Distance along a unit ray to a segment, including hits at route vertices.
function rayHit(origin,dx,dy,a,b){
  const sx=b.x-a.x,sy=b.y-a.y,det=dx*sy-dy*sx;
  if(Math.abs(det)<1e-9)return -1;
  const x=a.x-origin.x,y=a.y-origin.y;
  const t=(x*dy-y*dx)/det;
  return t>=-1e-9&&t<=1+1e-9?(x*sy-y*sx)/det:-1;
}

function visualAnchor(point,lane,nearby,dx,dy,length,reach){
  if(lane){
    if(dx*lane.outward.x+dy*lane.outward.y<=1e-9)return;
    for(const other of lane.lanes){
      if(other.route.id===point.route)continue;
      for(let i=1;i<other.path.length;i++){
        const hit=rayHit(lane,dx,dy,other.path[i-1],other.path[i]);
        if(hit>=0&&hit<=length)return;
      }
    }
    return {...point,x:lane.x,y:lane.y};
  }
  if(!point.route)return point;
  // Move to the outermost local crossing, keeping the visible leader length.
  let shift=0;
  for(const [a,b,id] of nearby){
    if(id!==point.route)continue;
    const hit=rayHit(point,dx,dy,a,b);
    if(hit>shift&&hit<=reach)shift=hit;
  }
  return shift?{...point,x:point.x+shift*dx,y:point.y+shift*dy}:point;
}

// Reserve the whole touch target, but use the visible circle for route clearance.
// Keep the GPS endpoint fixed even when the trail doubles back around a photo.
function thumbnailPosition(point,{area,occupied,leaders,routes}){
  const {diameter,target}=point.thumbnail;
  const radius=diameter/2;
  const lengths=[18,26,36,48,62].map(gap=>radius+gap);
  // Fan photos out toward open space on either side of the fitted track.
  const offsetX=point.x-(area.left+area.right)/2;
  const offsetY=point.y-(area.top+area.bottom)/2;
  const outward=([x,y])=>x*offsetX/(area.right-area.left)+y*offsetY/(area.bottom-area.top);
  const angles=[...photoDirections].sort((a,b)=>outward(b)-outward(a));
  const nearby=nearbySegments(point,routes,lengths.at(-1)+radius+10);
  for(const crowded of [false,true]){
    for(const length of lengths)for(const [dx,dy] of angles){
      const p={x:point.x+length*dx,y:point.y+length*dy};
      const box=square(p,target/2);
      if(!inside(box,area)||occupied.some(r=>overlaps(box,r,crowded?0:3)||intersects(r,point,p)))continue;
      if(leaders.some(q=>intersects(box,q.base,q)||crosses(point,p,q.base,q)))continue;
      if(nearby.some(([a,b])=>clearance(p,a,b)<radius+(crowded?4:10)||
        (!crowded&&crosses(point,p,a,b)&&clearance(point,a,b)>5)))continue;
      return {...p,base:point,box};
    }
  }
}

function iconPosition(point,space,reach=10){
  const {area,occupied,leaders,routes,roads}=space;
  if(point.thumbnail)return thumbnailPosition(point,space);
  const lane=sharedAnchor(point,roads);
  const nearby=nearbySegments(lane??point,routes,reach+38);
  const lengths=[...new Set([space.leader,16,20,24])];
  for(const gap of padding){
    const angles=point.photo&&!gap?photoDirections:directions;
    for(const length of lengths)for(const [dx,dy] of angles){
      const base=visualAnchor(point,lane,nearby,dx,dy,length,reach);
      if(!base||!inside(square(base,0),area))continue;
      const p={x:base.x+length*dx,y:base.y+length*dy};
      const box=square(p,11);
      if(!inside(box,area)||occupied.some(r=>overlaps(box,r,gap||r.margin||0)||intersects(r,base,p)))continue;
      if(leaders.some(q=>(!q.trail&&distance(p,q)<25)||clearance(p,q.base,q)<8||(!q.trail&&clearance(q,base,p)<8)||
        (gap&&crosses(base,p,q.base,q))))continue;
      if(nearby.some(([a,b,id])=>{
        if(clearance(p,a,b)<(gap?13:10))return true;
        if(id===point.route){
          const hit=rayHit(base,dx,dy,a,b);
          return hit>1e-6&&hit<=length;
        }
        return gap&&crosses(base,p,a,b)&&clearance(base,a,b)>3;
      }))continue;
      return {...p,base,box};
    }
  }
  // At intermediate zooms the summit may be enclosed by its own loop.
  // Retry from the loop edge for trail links only, leaving photo anchors fixed.
  if(!point.photo&&point.route&&!lane&&reach===10)return iconPosition(point,space,32);
}

// A trail label owns its entire leader, from the mapped point to the
// nearest side of the text. Try all directions before dropping the stats.
function trailPosition(point,anchor,{area,occupied,leaders,routes,leader}){
  const {x,y}=anchor;
  const nearby=nearbySegments(anchor,routes,64);
  // Fan out adjacent trails on opposite sides of their shared latitude.
  const peer=occupied.find(r=>r!==anchor.box&&r.trail&&overlaps(r,square(anchor,point.variants[0].height),0));
  const away=peer?Math.sign(y-(peer.top+peer.bottom)/2):0;
  for(const variant of point.variants){
    const {width:w,height:h}=variant;
    if(w>area.right-area.left||h>area.bottom-area.top)continue;
    for(const gap of padding){
      const d=gap?leader*1.65:leader;
      const sides=dy=>[[x+d,y+dy-h/2],[x-d-w,y+dy-h/2]];
      const positions=away?sides(away*(h/2+6)):[];
      positions.push(...sides(0),[x-w/2,y+d],[x-w/2,y-d-h]);
      for(const dy of [h/2+5,-h/2-5,h,-h])positions.push(...sides(dy));
      for(const dx of [-w*.25,-w*.75])positions.push([x+dx,y+d],[x+dx,y-d-h]);
      for(const [cx,cy] of positions){
        const left=clamp(cx,area.left,area.right-w),top=clamp(cy,area.top,area.bottom-h);
        const box={left,top,right:left+w,bottom:top+h};
        const side=x<=left||x>=box.right;
        const end={base:anchor,trail:true,x:side?clamp(x,left,box.right):x,
          y:side?top+h/2:clamp(y,top,box.bottom)};
        if(distance(anchor,end)<(gap?leader:9)||distance(anchor,end)>64)continue;
        if(occupied.some(r=>overlaps(box,r,gap)||r!==anchor.box&&!(r.trail&&inside(square(anchor,0),r))&&intersects(r,anchor,end)))continue;
        if(leaders.some(q=>intersects(box,q.base,q)||crosses(anchor,end,q.base,q)))continue;
        if(hitsRoute(box,routes))continue;
        if(gap&&nearby.some(([a,b,id])=>id!==point.route&&crosses(anchor,end,a,b)&&clearance(anchor,a,b)>3))continue;
        return {box,variant,end};
      }
    }
  }
}

function labelPosition(point,anchor,space){
  if(point.trail)return trailPosition(point,anchor,space);
  const {x,y}=anchor;
  const {area,occupied,leaders,routes}=space;
  const offset=point.icon?17:10;
  for(const variant of point.variants||[]){
    const {width:w,height:h}=variant;
    if(w>area.right-area.left||h>area.bottom-area.top)continue;
    const positions=point.icon?[
      [x+offset,y-h/2],[x-w-offset,y-h/2],[x+offset,y-h-6],[x+offset,y+6],
      [x-w-offset,y-h-6],[x-w-offset,y+6],[x-w/2,y-h-offset],[x-w/2,y+offset]
    ]:[
      [x-w/2,y-h-offset],[x-w/2,y+offset],[x+offset,y-h/2],[x-w-offset,y-h/2],
      [x+offset,y-h-offset],[x-w-offset,y+offset],[x-w-offset,y-h-offset],[x+offset,y+offset]
    ];
    // For packed anchors, try the nearest free edges of adjacent boxes.
    for(const r of occupied){
      if(!overlaps(r,square(anchor,40),0))continue;
      positions.push([r.left-w-6,y-h/2],[r.right+6,y-h/2],[x-w/2,r.top-h-6],[x-w/2,r.bottom+6]);
    }
    // When the preferred gap cannot fit against an edge, try the
    // symbol's actual hit box before dropping any label content.
    if(point.icon)positions.push([x-w/2,anchor.box.bottom+1],[x-w/2,anchor.box.top-h-1],
      [anchor.box.right+1,y-h/2],[anchor.box.left-w-1,y-h/2]);
    for(const gap of padding)for(const [cx,cy] of positions){
      const left=clamp(cx,area.left,area.right-w),top=clamp(cy,area.top,area.bottom-h);
      const box={left,top,right:left+w,bottom:top+h};
      if(occupied.some(r=>overlaps(box,r,gap))||leaders.some(q=>intersects(box,q.base,q)))continue;
      if(point.icon&&Math.hypot(x-clamp(x,box.left,box.right),y-clamp(y,box.top,box.bottom))>28)continue;
      if(gap&&hitsRoute(box,routes))continue;
      return {box,variant};
    }
  }
}

// Cache only relative displacements, never a previous frame's placements.
const grids=new Map();
function offsetsWithin(tolerance){
  if(grids.has(tolerance))return grids.get(tolerance);
  const offsets=[];
  const limit=2*Math.floor(tolerance/2);
  for(let x=-limit;x<=limit;x+=2)for(let y=-limit;y<=limit;y+=2){
    const d=x*x+y*y;
    if(d<=tolerance*tolerance)offsets.push({x,y,d});
  }
  offsets.sort((a,b)=>a.d-b.d);
  grids.set(tolerance,offsets);
  return offsets;
}

// Day badges have no leader. Search from the authored offset and keep a
// visible segment of the associated line within 32 px of the badge.
function badgePosition(point,{area,occupied,leaders,routes}){
  const {width,height}=point.badge;
  const center={x:point.x+point.offset[0],y:point.y+point.offset[1]};
  const nearby=nearbySegments(center,routes,point.tolerance+Math.max(width,height)/2+32);
  const own=nearby.filter(([a,b,id])=>id===point.route&&intersects(area,a,b));
  if(!own.length)return;
  const offsets=offsetsWithin(point.tolerance);
  for(const gap of [3,1])for(const offset of offsets){
    const left=center.x+offset.x-width/2,top=center.y+offset.y-height/2;
    const box={left,top,right:left+width,bottom:top+height};
    if(!inside(box,area)||occupied.some(b=>overlaps(box,b,gap)))continue;
    const expand=n=>({left:left-n,top:top-n,right:box.right+n,bottom:box.bottom+n});
    const padded=expand(gap+2);
    if(leaders.some(q=>intersects(padded,q.base,q))||nearby.some(([a,b])=>intersects(padded,a,b)))continue;
    const reach=expand(32);
    if(own.some(([a,b])=>intersects(reach,a,b)))return box;
  }
}

function hitsRoute(box,routes){
  for(const path of routes.values())for(let i=1;i<path.length;i++){
    if(intersects(box,path[i-1],path[i]))return true;
  }
  return false;
}

const tier=p=>p.priority??0;
const order=(a,b)=>tier(a)-tier(b)||(a.tolerance??0)-(b.tolerance??0)||
  (a.rank??0)-(b.rank??0)||(a.id<b.id?-1:a.id>b.id?1:0);

// Try the authored position first, then rings four pixels apart. A river
// follows its own axis. Stop at the first fit before trying alternate text.
const vector=angle=>[Math.cos(angle),Math.sin(angle)];
const bearings=Array.from({length:16},(_,i)=>vector((i-4)*Math.PI/8));
function geographicPosition({fixed,tolerance=0,direction},{area,occupied,leaders}){
  let directions=bearings;
  if(direction!==undefined){
    // Preserve subpixel alignment with the curved SVG baseline.
    const [x,y]=vector(direction*Math.PI/180).map(n=>Number(n.toFixed(3)));
    directions=[[x,y],[-x,-y]];
  }
  function fits(box){
    return inside(box,area)&&!occupied.some(r=>overlaps(r,box,r.gap&&box.gap?r.gap+box.gap:5))&&
      !leaders.some(q=>intersects(box,q.base,q));
  }
  for(const candidate of fixed){
    const {box}=candidate;
    if(fits(box))return candidate;
    for(let d=4;d<=tolerance;d+=4){
      for(const [x,y] of directions){
        const dx=direction===undefined?Math.round(d*x):d*x;
        const dy=direction===undefined?Math.round(d*y):d*y;
        const moved={gap:box.gap,left:box.left+dx,right:box.right+dx,top:box.top+dy,bottom:box.bottom+dy};
        if(fits(moved))return {...candidate,box:moved,dx,dy};
      }
    }
  }
}

// One pass per priority. Reserve peers' symbols before fitting their text.
// Every call starts with fixed UI only, never the previous frame's output.
export function layoutPoints({area,points,routes=new Map(),roads=[],leader=16}){
  const occupied=[...(area.obstacles||[])],leaders=[];
  const space={area,occupied,leaders,routes,roads,leader};
  const result=new Map();
  const sorted=[...points].sort(order);
  for(let i=0;i<sorted.length;){
    const start=i,badges=[];
    while(i<sorted.length&&tier(sorted[i])===tier(sorted[start])){
      const point=sorted[i++];
      if(point.fixed){
        // A river along the lower edge may fit in empty space next to the
        // legend. Actual footer items and controls remain obstacles.
        let name=geographicPosition(point,space);
        if(!name&&point.direction!==undefined&&area.unreservedBottom>area.bottom){
          name=geographicPosition(point,{...space,area:{...area,bottom:area.unreservedBottom}});
        }
        if(name){
          occupied.push(name.box);
          result.set(point.id,name);
        }
        continue;
      }
      if(!inside(square(point,0),area)||area.obstacles?.some(r=>inside(square(point,0),r)))continue;
      if(point.badge){
        badges.push(point);
        continue;
      }
      const anchor=point.icon?iconPosition(point,space):{x:point.x,y:point.y,box:square(point,4)};
      if(!anchor)continue;
      if(point.trail)anchor.box={...square(point,trailRadius),trail:true};
      // Nearby fixed GPS dots may share space. Keep their labels independent.
      if(!point.icon){
        if(!inside(anchor.box,area)||area.obstacles?.some(r=>overlaps(anchor.box,r,0)))continue;
        anchor.hidden=occupied.some(r=>overlaps(anchor.box,r,0));
      }
      if(point.icon)leaders.push(anchor);
      occupied.push(anchor.box);
      result.set(point.id,{anchor});
    }
    for(const point of sorted.slice(start,i)){
      const entry=result.get(point.id);
      if(!entry?.anchor)continue;
      const label=labelPosition(point,entry.anchor,space);
      if(label){
        Object.assign(entry,label);
        occupied.push(label.box);
        if(label.end)leaders.push(label.end);
      }
    }
    // Same-tier icons and names get first choice. Reserve badges before
    // lower-priority geographic text, without creating a phantom marker.
    if(!badges.length)continue;
    // Treat space for lower-priority photos as a preference only. If the
    // badge cannot fit, it takes precedence and photos adapt on their turn.
    const preview={...space,occupied:[...occupied],leaders:[...leaders]};
    for(const photo of sorted.slice(i)){
      if(!photo.photo||!inside(square(photo,0),area))continue;
      const candidate=iconPosition(photo,preview);
      if(candidate){
        preview.occupied.push(candidate.box);
        preview.leaders.push(candidate);
      }
    }
    for(const point of badges){
      const box=badgePosition(point,preview)??badgePosition(point,space);
      if(box){
        result.set(point.id,{box});
        occupied.push({...box,margin:0.6});
        preview.occupied.push(box);
      }
    }
  }
  return result;
}
