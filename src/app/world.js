// Plate carrée with overlapping Pacific margins. The seam follows the
// Bering Strait, then passes west of the Aleutians before returning to 180°.
export const world={west:-189,north:85,width:382,height:143};

export function worldOffset([lon,lat]){
  const seam=lat>=65?191:lat>=62?191-(65-lat)*1.1:
    lat>=55?187.7-(62-lat)*2.95:lat>=50?167:lat>=46?167+(50-lat)*3.25:180;
  return lon<seam-360?360:lon>seam?-360:0;
}

export function worldPosition([lon,lat],offset=worldOffset([lon,lat])){
  return [(lon+offset-world.west)/world.width,(world.north-lat)/world.height];
}
