// Shared by the static relief renderer and the responsive project links.
// Taper longitudes towards the poles. Frame inhabited continents from 85°N to 60°S.
export function worldWidth(lat){
  return 1 - .32 * (lat / 90) ** 2;
}
export function worldPosition([lon,lat]){
  return [0.5 + lon * worldWidth(lat) / 360, (85 - lat) / 145];
}
