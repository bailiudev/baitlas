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
