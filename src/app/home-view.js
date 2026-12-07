import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {escapeHTML as h} from './project-loader.js';
import {projectURL} from './pages-view.js';
const point=coordinate=>[coordinate[1],coordinate[0]];
const valid=p=>p?.home?.anchor?.length===2&&p?.home?.bounds?.length===2;

export function renderHome(container,catalog,config,basemap) {
  document.body.classList.add('home-page');
  container.innerHTML='<section class="home-map-shell" aria-label="Project map tour"><div id="home-map" role="region" tabindex="0" aria-label="Interactive map of featured projects"></div><div class="home-tour-bar"><span class="home-tour-caption">FROM THE ATLAS</span><button id="tour-toggle" type="button" aria-label="Pause map tour">Pause <span aria-hidden="true">Ⅱ</span></button></div><div class="home-map-credit">Map data: <a href="https://www.naturalearthdata.com/">Natural Earth</a></div></section>';
  const mapElement=container.querySelector('#home-map');
  const button=container.querySelector('#tour-toggle');
  if(!basemap)container.querySelector('.home-map-credit').hidden=true;
  const byId=new Map(catalog.filter(valid).map(p=>[p.id,p]));
  const tour=[...new Set(config?.tour||[])].map(id=>byId.get(id)).filter(Boolean);
  const available=[...byId.values()];
  const markers=new Map();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const map=L.map(mapElement,{zoomControl:false,attributionControl:false,preferCanvas:true,scrollWheelZoom:true,minZoom:2,maxZoom:13,zoomSnap:.25,worldCopyJump:false});
  L.control.zoom({position:'bottomright'}).addTo(map);
  let baseLayer;
  if(basemap?.features?.length){baseLayer=L.geoJSON(basemap,{filter:f=>['land','lakes','rivers'].includes(f.properties?.kind),style:f=>baseStyle(f.properties.kind),interactive:false,renderer:L.canvas({padding:.5})}).addTo(map);}
  const featureLayer=L.layerGroup().addTo(map);
  let playing=!reduced.matches&&tour.length>1;
  let active=null,index=0,timer=null,destroyed=false;
  function baseStyle(kind){
    const dark=document.documentElement.dataset.theme==='dark';
    if(kind==='land')return {color:dark?'#45615c':'#b9c2ad',weight:.8,fillColor:dark?'#263e3d':'#f1f0e4',fillOpacity:1};
    if(kind==='lakes')return {color:dark?'#42656d':'#acc9cd',weight:.5,fillColor:dark?'#274b55':'#c7dcdf',fillOpacity:1};
    return {color:dark?'#477078':'#9ebfc5',weight:.85,opacity:.8};
  }
  function theme(){
    const dark=document.documentElement.dataset.theme==='dark';
    mapElement.style.background=dark?'#172e34':'#dce8e6';
    baseLayer?.setStyle(f=>baseStyle(f.properties.kind));
  }
  theme();
  const themeObserver=new MutationObserver(theme);themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  function updateButton(){button.innerHTML=playing?'Pause <span aria-hidden="true">Ⅱ</span>':'Play <span aria-hidden="true">▶</span>';button.setAttribute('aria-label',playing?'Pause map tour':'Play map tour');button.setAttribute('aria-pressed',String(playing));}
  function pause(){playing=false;clearTimeout(timer);map.stop();updateButton();}
  function schedule(){clearTimeout(timer);if(playing&&!document.hidden&&tour.length>1)timer=setTimeout(next,9000);}
  function drawFeatures(project){
    featureLayer.clearLayers();
    if(!project?.homeFeatures)return;
    L.geoJSON({type:'FeatureCollection',features:project.homeFeatures},{style:f=>({color:f.properties.color||'#a35d3d',weight:f.geometry.type==='Polygon'?1.2:3,opacity:.9,fillOpacity:.12}),interactive:false}).addTo(featureLayer);
  }
  function activate(project,animate){
    if(!project)return;
    clearTimeout(timer);
    active=project;
    for(const [id,marker] of markers){
      const element=marker.getElement();
      element?.classList.toggle('is-active',id===project.id);
      marker.closeTooltip();
    }
    drawFeatures(project);
    const activeMarker=markers.get(project.id);
    map.once('moveend',()=>{if(active===project){activeMarker?.openTooltip();schedule();}});
    const bounds=L.latLngBounds(project.home.bounds.map(point));
    const opts={paddingTopLeft:[Math.max(20,mapElement.clientWidth<700?20:90),Math.max(75,mapElement.clientWidth<700?95:110)],paddingBottomRight:[Math.max(20,mapElement.clientWidth<700?20:90),Math.max(100,mapElement.clientWidth<700?140:100)],maxZoom:project.home.maxZoom||10,animate};
    if(animate)map.flyToBounds(bounds,{...opts,duration:3,easeLinearity:.25});else map.fitBounds(bounds,opts);
    if(!animate)requestAnimationFrame(()=>{if(active===project){activeMarker?.openTooltip();schedule();}});
  }
  function next(){if(!playing)return;index=(index+1)%tour.length;activate(tour[index],true);}
  for(const project of available){
    const marker=L.marker(point(project.home.anchor),{title:project.title,keyboard:true,icon:L.divIcon({className:'home-project-marker',html:'<span aria-hidden="true"></span>',iconSize:[24,24],iconAnchor:[12,12]})}).addTo(map);
    marker.bindTooltip(`<a href="${h(projectURL(project))}" class="home-project-link"><span class="home-project-kicker">${h(project.region||'PROJECT')}</span><strong>${h(project.title)}</strong><span class="home-project-open">View project ↗</span></a>`,{permanent:false,interactive:true,direction:'top',offset:[0,-13],className:'home-project-tooltip'});
    marker.on('click',()=>{pause();activate(project,false);});
    marker.on('mouseover',()=>{if(project!==active)marker.openTooltip();});
    marker.on('mouseout',()=>{if(project!==active)marker.closeTooltip();});
    markers.set(project.id,marker);
  }
  const first=tour[0]||available[0];
  if(tour.length<2)button.hidden=true;
  if(first)activate(first,false);
  else {map.setView([37,-100],3);container.querySelector('.home-tour-caption').textContent='Explore projects in Content';button.hidden=true;}
  updateButton();
  button.onclick=()=>{if(playing)pause();else{playing=tour.length>1;updateButton();if(playing)next();}};
  const manual=e=>{if(e.target.closest?.('.home-project-tooltip a,.home-tour-bar'))return;pause();};
  mapElement.addEventListener('pointerdown',manual);
  mapElement.addEventListener('wheel',manual,{passive:true});
  mapElement.addEventListener('keydown',manual);
  const visibility=()=>{if(document.hidden)pause();};document.addEventListener('visibilitychange',visibility);
  const observer=new ResizeObserver(()=>map.invalidateSize({pan:false}));observer.observe(mapElement);
  const cleanup=()=>{if(destroyed)return;destroyed=true;clearTimeout(timer);observer.disconnect();themeObserver.disconnect();document.removeEventListener('visibilitychange',visibility);map.remove();};
  addEventListener('pagehide',cleanup,{once:true});
  return {pause,destroy:cleanup};
}
