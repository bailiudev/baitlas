// One complete plate carrée tile, repeated at the antimeridian.
export const world={width:360,height:180};

export function worldPosition([lon,lat]){
  return [(lon+180)/world.width,(90-lat)/world.height];
}
