import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {escapeHTML as h} from './project-loader.js';
import {projectURL} from './pages-view.js';

const point=coordinate=>[coordinate[1],coordinate[0]];
const shiftCoordinates=(coordinates,offset)=>typeof coordinates[0]==='number'?[coordinates[0]+offset,...coordinates.slice(1)]:coordinates.map(part=>shiftCoordinates(part,offset));

export function renderHome(container,catalog,basemap) {
  document.body.classList.add('home-page');
  container.innerHTML='<section class="home-map-shell" aria-label="World map of projects"><div id="home-map" role="region" tabindex="0" aria-label="World map with project links"></div></section>';
  const mapElement=container.querySelector('#home-map');
  const map=L.map(mapElement,{crs:L.CRS.Simple,zoomControl:false,attributionControl:false,preferCanvas:true,zoomSnap:0,dragging:false,scrollWheelZoom:false,doubleClickZoom:false,touchZoom:false,boxZoom:false,keyboard:false});
  const baseLayers=[];
  if(basemap?.features?.length){
    const renderer=L.canvas({padding:.5});
    for(const offset of [-360,0,360]){
      const world=offset?{type:'FeatureCollection',features:basemap.features.map(feature=>({...feature,geometry:{...feature.geometry,coordinates:shiftCoordinates(feature.geometry.coordinates,offset)}}))}:basemap;
      baseLayers.push(L.geoJSON(world,{filter:f=>['land','lakes'].includes(f.properties?.kind),style:f=>baseStyle(f.properties.kind),interactive:false,renderer}).addTo(map));
    }
  }
  function baseStyle(kind){
    const dark=document.documentElement.dataset.theme==='dark';
    if(kind==='land')return {color:dark?'#45615c':'#b9c2ad',weight:.65,fillColor:dark?'#263e3d':'#f1f0e4',fillOpacity:1};
    return {color:dark?'#42656d':'#acc9cd',weight:.5,fillColor:dark?'#274b55':'#c7dcdf',fillOpacity:1};
  }
  function theme(){
    mapElement.style.background=document.documentElement.dataset.theme==='dark'?'#172e34':'#dce8e6';
    for(const layer of baseLayers)layer.setStyle(f=>baseStyle(f.properties.kind));
  }
  theme();
  const themeObserver=new MutationObserver(theme);
  themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});

  const markers=[];
  for(const project of catalog.filter(p=>p?.home?.anchor?.length===2)){
    const marker=L.marker(point(project.home.anchor),{title:project.title,keyboard:true,icon:L.divIcon({className:'home-project-marker',html:'<span aria-hidden="true"></span>',iconSize:[24,24],iconAnchor:[12,12]})}).addTo(map);
    marker.bindTooltip(`<a href="${h(projectURL(project))}" class="home-project-link"><span class="home-project-kicker">${h(project.region||'PROJECT')}</span><strong>${h(project.title)}</strong><span class="home-project-open">View project ↗</span></a>`,{permanent:true,interactive:true,direction:project.home.anchor[1]>36?'top':'bottom',offset:project.home.anchor[1]>36?[0,-13]:[0,13],className:'home-project-tooltip'});
    marker.on('click',()=>{location.href=new URL(projectURL(project),document.baseURI).href;});
    markers.push({marker,anchor:project.home.anchor});
  }

  let frame=0,lastFrame=0,fractionalPixels=0,destroyed=false;
  function placeMarkers(){
    const center=map.getCenter().lng;
    for(const {marker,anchor} of markers){
      const longitude=anchor[0]+360*Math.round((center-anchor[0])/360);
      if(marker.getLatLng().lng!==longitude)marker.setLatLng([anchor[1],longitude]);
    }
  }
  map.on('move',placeMarkers);
  function sizeWorld(){
    map.invalidateSize({pan:false});
    const zoom=Math.log2(map.getSize().y/180);
    const previous=map.getZoom();
    map.setMinZoom(zoom);
    map.setMaxZoom(zoom);
    const visibleDegrees=map.getSize().x/map.options.crs.scale(zoom);
    const limit=Math.max(0,180-visibleDegrees/2);
    const center=Number.isFinite(previous)?map.getCenter().lng:Math.max(-limit,-105);
    map.setView([0,center],zoom,{animate:false});
    placeMarkers();
  }
  sizeWorld();
  function animate(now){
    if(destroyed)return;
    if(lastFrame&&!document.hidden){
      fractionalPixels+=Math.min(now-lastFrame,100)*.048;
      const pixels=Math.floor(fractionalPixels);
      if(pixels){
        fractionalPixels-=pixels;
        map.panBy([pixels,0],{animate:false,noMoveStart:true});
        const center=map.getCenter();
        if(center.lng>=180)map.setView([0,center.lng-360],map.getZoom(),{animate:false});
      }
    }
    lastFrame=now;
    frame=requestAnimationFrame(animate);
  }
  frame=requestAnimationFrame(animate);
  const observer=new ResizeObserver(sizeWorld);
  observer.observe(mapElement);
  const cleanup=()=>{if(destroyed)return;destroyed=true;cancelAnimationFrame(frame);observer.disconnect();themeObserver.disconnect();map.remove();};
  addEventListener('pagehide',cleanup,{once:true});
  return {destroy:cleanup};
}
