export function hikingRouteStyle(route,muted){
  const inactiveOpacity=route.mode==='drive' ? 0.22 : 0.26;
  return {color:route.color,weight:3.6,opacity:muted ? inactiveOpacity : 1,dashArray:null};
}
