import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {escapeHTML as h} from './project-loader.js';
const latLng=c=>[c[1],c[0]];
export function createMap(element,data,onMarker) {
  const {features,basemap}=data;
  const config=data.map;
  const style=config.style;
  const zoom=config.zoom||{min:3,max:9,selected:6};
  const map=L.map(element,{zoomControl:false,attributionControl:true,preferCanvas:true,minZoom:zoom.min,maxZoom:zoom.max,zoomSnap:0.25,maxBounds:config.extent.map(latLng),maxBoundsViscosity:config.tileLayer?1:0.8,scrollWheelZoom:false});
  element.style.background=style.ocean;
  L.control.zoom({position:'topright'}).addTo(map);
  L.control.scale({position:'bottomleft',imperial:false,maxWidth:100}).addTo(map);
  map.attributionControl.setPrefix(false);
  const attribution=config.attribution;
  if(attribution)map.attributionControl.addAttribution(`<a href="${h(attribution.url)}">${h(attribution.title)}</a>${attribution.note?` · ${h(attribution.note)}`:''}`);
  if(config.tileLayer) {
    const credit=config.tileLayer.attribution;
    L.tileLayer(config.tileLayer.url,{maxZoom:zoom.max,attribution:`&copy; <a href="${h(credit.url)}">${h(credit.title)}</a>`}).addTo(map);
  } else {
    const baseRenderer=L.canvas({padding:0.5});
    for(const kind of ['land','lakes','rivers']) L.geoJSON(basemap,{filter:f=>f.properties.kind===kind,style:style[kind],interactive:false,renderer:baseRenderer}).addTo(map);
  }
  const graticule=L.layerGroup().addTo(map);
  const [[west,south],[east,north]]=config.extent;
  for(let lon=Math.ceil(west/5)*5;lon<=east;lon+=5)L.polyline([[south,lon],[north,lon]],{color:'#607976',weight:0.5,opacity:0.16,interactive:false}).addTo(graticule);
  for(let lat=Math.ceil(south/5)*5;lat<=north;lat+=5)L.polyline([[lat,west],[lat,east]],{color:'#607976',weight:0.5,opacity:0.16,interactive:false}).addTo(graticule);
  const regionLayer=L.geoJSON(features,{filter:f=>f.properties.kind==='region',style:f=>({color:f.properties.color,fillColor:f.properties.color,weight:1.5,opacity:0.8,fillOpacity:0.2}),onEachFeature:(f,l)=>l.bindTooltip(`${h(f.properties.title)}${config.regionNote?`<br><small>${h(config.regionNote)}</small>`:''}`) });
  if(config.regionDefaultVisible)regionLayer.addTo(map);
  const routeFeatures=features.features.filter(f=>f.properties.kind==='route');
  const routeLayer=L.geoJSON(features,{filter:f=>f.properties.kind==='route',style:f=>({color:f.properties.color,weight:f.properties.mode==='drive'?2.5:config.tileLayer?4:3.5,opacity:f.properties.mode==='drive'?0.9:0.95,dashArray:f.properties.mode==='drive'?'6 6':config.tileLayer?null:'7 5'}),onEachFeature:(f,l)=>l.bindTooltip(`${h(f.properties.title)}<br><small>${h(f.properties.mode==='drive'?'Estimated from photo stops and NPS roads':config.routeNote||'')}</small>`)}).addTo(map);
  const markerLayer=L.layerGroup().addTo(map), markers=new Map();
  features.features.filter(f=>f.properties.kind==='marker'&&!f.properties.photo).forEach((feature,index)=>{
    const p=feature.properties;
    const marker=L.marker(latLng(feature.geometry.coordinates),{title:p.title,alt:`Open ${p.title}`,keyboard:true,icon:L.divIcon({className:'place-marker',html:`<span>${String(index+1).padStart(2,'0')}</span>`,iconSize:[28,28],iconAnchor:config.markerAnchors?.[p.id]||[14,14]})}).addTo(markerLayer);
    marker.getElement()?.setAttribute('aria-label', `Open ${p.title}`);
    marker.bindTooltip(h(p.title),{direction:'top',offset:[0,-16]});
    marker.on('click',()=>onMarker(p.id)); markers.set(p.id,marker);
  });
  const photoLayer=L.layerGroup(),photoMarkers=new Map();
  const photoFeatures=features.features.filter(f=>f.properties.kind==='marker'&&f.properties.photo);
  const groups=new Map();
  for(const feature of photoFeatures){const [lon,lat]=feature.geometry.coordinates;const key=`${Math.round(lon*3000)},${Math.round(lat*3000)}`;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(feature);}
  for(const group of groups.values())group.forEach((feature,index)=>{
    const p=feature.properties,angle=2*Math.PI*index/group.length;
    const offset=group.length===1?18:27+(group.length>8?8:0);
    const dx=Math.cos(angle)*offset,dy=Math.sin(angle)*offset;
    const src=`resources/projects/${h(data.project.id)}/${h(p.thumbnail)}`;
    const marker=L.marker(latLng(feature.geometry.coordinates),{title:p.title,alt:`Open ${p.title}`,keyboard:true,icon:L.divIcon({className:'photo-marker',html:`<img src="${src}" alt="">`,iconSize:[34,34],iconAnchor:[17-dx,17-dy]})}).addTo(photoLayer);
    marker.bindTooltip(h(p.title),{direction:'top',offset:[0,-17]});
    marker.on('click',()=>onMarker(p.id));photoMarkers.set(p.id,marker);
  });
  let photosEnabled=true;
  const photoMinZoom=config.photoMinZoom??14;
  const updatePhotos=()=>{if(photosEnabled&&map.getZoom()>=photoMinZoom)photoLayer.addTo(map);else map.removeLayer(photoLayer);};
  map.on('zoomend',updatePhotos);
  const labelLayer=L.layerGroup().addTo(map);
  for(const feature of features.features.filter(f=>f.properties.kind==='label')) {
    const {text,style}=feature.properties;
    L.marker(latLng(feature.geometry.coordinates),{interactive:false,keyboard:false,icon:L.divIcon({className:`geographic-label ${style}`,html:h(text).replace(/\n/g,'<br>'),iconSize:[160,30],iconAnchor:[80,15]})}).addTo(labelLayer);
  }
  const fit=()=>map.fitBounds(config.bounds.map(latLng),{padding:[28,35],animate:false});
  fit();
  updatePhotos();
  const observer=new ResizeObserver(()=>{map.invalidateSize({pan:false});});observer.observe(element);
  return {
    map,fit,
    select(id,focus=true){
      markers.forEach((marker,key)=>marker.getElement()?.classList.toggle('selected',key===id));
      photoMarkers.forEach((marker,key)=>marker.getElement()?.classList.toggle('selected',key===id));
      const target=markers.get(id)||photoMarkers.get(id);
      if(target) {if(focus)map.setView(target.getLatLng(),Math.max(map.getZoom(),zoom.selected),{animate:!matchMedia('(prefers-reduced-motion: reduce)').matches});target.setZIndexOffset(1000);}
    },
    focusRoute(id){const feature=routeFeatures.find(f=>f.properties.id===id);if(feature)map.fitBounds(L.latLngBounds(feature.geometry.coordinates.map(latLng)),{padding:[45,55],maxZoom:zoom.selected,animate:false});},
    photoVisible(){return photosEnabled&&map.getZoom()>=photoMinZoom;},
    toggle(name,visible){if(name==='photos'){photosEnabled=visible;updatePhotos();return;}const layer={routes:routeLayer,regions:regionLayer,markers:markerLayer}[name];if(layer)visible?map.addLayer(layer):map.removeLayer(layer);},
    destroy(){observer.disconnect();map.remove();}
  };
}
