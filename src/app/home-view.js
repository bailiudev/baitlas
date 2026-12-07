import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {escapeHTML as h} from './project-loader.js';
import {projectURL} from './pages-view.js';

const point=coordinate=>[coordinate[1],coordinate[0]];
const worldBounds=L.latLngBounds([[-90,-180],[90,180]]);

export function renderHome(container,catalog,basemap) {
  document.body.classList.add('home-page');
  container.innerHTML='<section class="home-map-shell" aria-label="World map of projects"><div id="home-map" role="region" tabindex="0" aria-label="World map with project links"></div></section>';
  const mapElement=container.querySelector('#home-map');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const map=L.map(mapElement,{crs:L.CRS.Simple,zoomControl:false,attributionControl:false,preferCanvas:true,zoomSnap:0,scrollWheelZoom:false,doubleClickZoom:false,touchZoom:false,boxZoom:false,keyboard:false,maxBounds:worldBounds,maxBoundsViscosity:1});
  let baseLayer;
  if(basemap?.features?.length){
    baseLayer=L.geoJSON(basemap,{filter:f=>['land','lakes'].includes(f.properties?.kind),style:f=>baseStyle(f.properties.kind),interactive:false,renderer:L.canvas({padding:.5})}).addTo(map);
  }
  function baseStyle(kind){
    const dark=document.documentElement.dataset.theme==='dark';
    if(kind==='land')return {color:dark?'#45615c':'#b9c2ad',weight:.65,fillColor:dark?'#263e3d':'#f1f0e4',fillOpacity:1};
    return {color:dark?'#42656d':'#acc9cd',weight:.5,fillColor:dark?'#274b55':'#c7dcdf',fillOpacity:1};
  }
  function theme(){
    mapElement.style.background=document.documentElement.dataset.theme==='dark'?'#172e34':'#dce8e6';
    baseLayer?.setStyle(f=>baseStyle(f.properties.kind));
  }
  theme();
  const themeObserver=new MutationObserver(theme);
  themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});

  for(const project of catalog.filter(p=>p?.home?.anchor?.length===2)){
    const marker=L.marker(point(project.home.anchor),{title:project.title,keyboard:true,icon:L.divIcon({className:'home-project-marker',html:'<span aria-hidden="true"></span>',iconSize:[24,24],iconAnchor:[12,12]})}).addTo(map);
    marker.bindTooltip(`<a href="${h(projectURL(project))}" class="home-project-link"><span class="home-project-kicker">${h(project.region||'PROJECT')}</span><strong>${h(project.title)}</strong><span class="home-project-open">View project ↗</span></a>`,{permanent:true,interactive:true,direction:project.home.anchor[1]>36?'top':'bottom',offset:project.home.anchor[1]>36?[0,-13]:[0,13],className:'home-project-tooltip'});
    marker.on('click',()=>{location.href=new URL(projectURL(project),document.baseURI).href;});
  }

  let direction=1,timer=null,userPaused=false,destroyed=false;
  const canMove=()=>!reduced.matches&&!userPaused&&!document.hidden;
  function horizontalRange(){
    const visibleDegrees=map.getSize().x/map.options.crs.scale(map.getZoom());
    const limit=Math.max(0,180-visibleDegrees/2);
    return [-limit,limit];
  }
  function move(){
    clearTimeout(timer);
    if(!canMove())return;
    const [west,east]=horizontalRange();
    if(east-west<1)return;
    const target=direction>0?east:west;
    const distance=Math.abs(map.project([0,target]).x-map.project(map.getCenter()).x);
    if(distance<2){direction*=-1;timer=setTimeout(move,1200);return;}
    map.panTo([0,target],{animate:true,duration:Math.max(6,distance/30),easeLinearity:1});
  }
  function sizeWorld(){
    map.invalidateSize({pan:false});
    const zoom=Math.log2(map.getSize().y/180);
    const previous=map.getZoom();
    map.setMinZoom(zoom);
    map.setMaxZoom(zoom);
    const visibleDegrees=map.getSize().x/map.options.crs.scale(zoom);
    const limit=Math.max(0,180-visibleDegrees/2);
    const center=previous===zoom?map.getCenter().lng:Math.max(-limit,-105);
    map.setView([0,Math.max(-limit,Math.min(limit,center))],zoom,{animate:false});
  }
  sizeWorld();
  map.on('moveend',()=>{clearTimeout(timer);if(canMove())timer=setTimeout(()=>{direction*=-1;move();},1200);});
  timer=setTimeout(move,1800);
  const manual=()=>{userPaused=true;clearTimeout(timer);map.stop();};
  mapElement.addEventListener('pointerdown',manual);
  mapElement.addEventListener('wheel',manual,{passive:true});
  mapElement.addEventListener('keydown',manual);
  const visibility=()=>{if(document.hidden){clearTimeout(timer);map.stop();}else if(canMove())timer=setTimeout(move,1200);};
  document.addEventListener('visibilitychange',visibility);
  const observer=new ResizeObserver(()=>{clearTimeout(timer);map.stop();sizeWorld();clearTimeout(timer);if(canMove())timer=setTimeout(move,1200);});
  observer.observe(mapElement);
  const cleanup=()=>{if(destroyed)return;destroyed=true;clearTimeout(timer);observer.disconnect();themeObserver.disconnect();document.removeEventListener('visibilitychange',visibility);map.remove();};
  addEventListener('pagehide',cleanup,{once:true});
  return {destroy:cleanup};
}
