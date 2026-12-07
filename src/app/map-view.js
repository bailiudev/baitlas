import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {escapeHTML as h,versionedAsset} from './project-loader.js';
const latLng=c=>[c[1],c[0]];
export function createMap(element,data,onMarker) {
  const {features,basemap}=data;
  const config=data.map;
  const style=config.style;
  const dark=()=>document.documentElement.dataset.theme==='dark';
  const basemapStyle=kind=>{
    if(!dark())return style[kind];
    if(kind==='land')return {...style.land,color:'#45615c',fillColor:'#263e3d'};
    if(kind==='lakes')return {...style.lakes,color:'#42656d',fillColor:'#274b55'};
    return {...style.rivers,color:'#477078'};
  };
  const zoom=config.zoom||{min:3,max:9,selected:6};
  const map=L.map(element,{zoomControl:false,attributionControl:!!(config.attribution||config.tileLayer),preferCanvas:true,minZoom:zoom.min,maxZoom:zoom.max,zoomSnap:0.25,maxBounds:config.extent.map(latLng),maxBoundsViscosity:config.tileLayer?1:0.8,scrollWheelZoom:!!config.photoMinZoom});
  element.style.background=dark()?'#172e34':style.ocean;
  L.control.zoom({position:'topright'}).addTo(map);
  L.control.scale({position:'bottomleft',imperial:false,maxWidth:100}).addTo(map);
  map.attributionControl?.setPrefix(false);
  const attribution=config.attribution;
  if(attribution)map.attributionControl.addAttribution(`<a href="${h(attribution.url)}">${h(attribution.title)}</a>${attribution.note?` · ${h(attribution.note)}`:''}`);
  const baseLayers=[];
  if(config.tileLayer) {
    const credit=config.tileLayer.attribution;
    L.tileLayer(config.tileLayer.url,{maxZoom:zoom.max,attribution:`&copy; <a href="${h(credit.url)}">${h(credit.title)}</a>`}).addTo(map);
  } else {
    const baseRenderer=L.canvas({padding:0.5});
    for(const kind of ['land','lakes','rivers']) baseLayers.push(L.geoJSON(basemap,{filter:f=>f.properties.kind===kind,style:basemapStyle(kind),interactive:false,renderer:baseRenderer}).addTo(map));
  }
  const themeObserver=new MutationObserver(()=>{
    element.style.background=dark()?'#172e34':style.ocean;
    ['land','lakes','rivers'].forEach((kind,i)=>baseLayers[i]?.setStyle(basemapStyle(kind)));
  });
  themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  const graticule=L.layerGroup().addTo(map);
  const [[west,south],[east,north]]=config.extent;
  for(let lon=Math.ceil(west/5)*5;lon<=east;lon+=5)L.polyline([[south,lon],[north,lon]],{color:'#607976',weight:0.5,opacity:0.16,interactive:false}).addTo(graticule);
  for(let lat=Math.ceil(south/5)*5;lat<=north;lat+=5)L.polyline([[lat,west],[lat,east]],{color:'#607976',weight:0.5,opacity:0.16,interactive:false}).addTo(graticule);
  const regionLayer=L.geoJSON(features,{filter:f=>f.properties.kind==='region',style:f=>({color:f.properties.color,fillColor:f.properties.color,weight:1.5,opacity:0.8,fillOpacity:0.2}),onEachFeature:(f,l)=>l.bindTooltip(`${h(f.properties.title)}${config.regionNote?`<br><small>${h(config.regionNote)}</small>`:''}`) });
  regionLayer.addTo(map);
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
  const photoById=new Map(photoFeatures.map(f=>[f.properties.id,f]));
  let selectedPhoto=null;
  const photoIcon=(group)=>{
    const p=group[0].properties;
    const src=versionedAsset(`resources/projects/${data.project.id}/${p.thumbnail}`);
    const count=group.length;
    const type=group.some(f=>f.properties.trail)?' photo-marker--trail':group.every(f=>f.properties.outsidePark)?' photo-marker--outside':'';
    return L.divIcon({className:`photo-marker${count>1?' photo-cluster':''}${type}`,html:`<img src="${src}" alt=""><span class="photo-badge" data-photo-count="${count}" aria-hidden="true">${count>1?count:'📷'}</span>`,iconSize:[34,34],iconAnchor:[17,17]});
  };
  let photosEnabled=true;
  const photoMinZoom=config.photoMinZoom??14;
  const updatePhotos=()=>{
    photoLayer.clearLayers();photoMarkers.clear();
    if(!photosEnabled){map.removeLayer(photoLayer);return;}
    const visible=photoFeatures.filter(f=>!f.properties.trail||map.getZoom()>=photoMinZoom);
    const points=visible.map(f=>map.project(latLng(f.geometry.coordinates),map.getZoom()));
    const groupOf=visible.map((_,i)=>i);
    const find=i=>groupOf[i]===i?i:(groupOf[i]=find(groupOf[i]));
    for(let i=0;i<visible.length;i++)for(let j=i+1;j<visible.length;j++)if(points[i].distanceTo(points[j])<44)groupOf[find(j)]=find(i);
    const groups=new Map();
    for(let i=0;i<visible.length;i++){const key=find(i);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(i);}
    for(const indexes of groups.values()){
      const group=indexes.map(i=>visible[i]);
      const center=indexes.reduce((sum,i)=>sum.add(points[i]),L.point(0,0)).divideBy(indexes.length);
      const location=map.unproject(center,map.getZoom());
      const first=(group.find(f=>f.properties.trail)||group[0]).properties;
      const title=group.length>1?`Open gallery of ${group.length} photos near ${first.title.split(' · ')[0]}`:`Open ${first.title}`;
      const marker=L.marker(location,{title,alt:title,keyboard:true,icon:photoIcon(group)}).addTo(photoLayer);
      marker.bindTooltip(h(title),{direction:'top',offset:[0,-17]});
      marker.on('click',()=>onMarker(group.map(f=>f.properties.id)));
      for(const feature of group)photoMarkers.set(feature.properties.id,marker);
      marker.getElement()?.classList.toggle('selected',group.some(f=>f.properties.id===selectedPhoto));
    }
    photoLayer.addTo(map);
    for(const marker of new Set(photoMarkers.values()))marker.getElement()?.classList.toggle('selected',photoMarkers.get(selectedPhoto)===marker);
  };
  map.on('zoomend',updatePhotos);
  const labelLayer=L.layerGroup().addTo(map);
  for(const feature of features.features.filter(f=>f.properties.kind==='label')) {
    const {text,style}=feature.properties;
    L.marker(latLng(feature.geometry.coordinates),{interactive:false,keyboard:false,icon:L.divIcon({className:`geographic-label ${style}`,html:h(text).replace(/\n/g,'<br>'),iconSize:[160,30],iconAnchor:[80,15]})}).addTo(labelLayer);
  }
  let padding={top:90,right:35,bottom:90,left:35};
  const fitOptions=()=>({paddingTopLeft:[padding.left,padding.top],paddingBottomRight:[padding.right,padding.bottom],animate:false});
  const fit=()=>{map.stop();map.fitBounds(config.bounds.map(latLng),fitOptions());};
  map.setView(L.latLngBounds(config.bounds.map(latLng)).getCenter(),zoom.min,{animate:false});
  updatePhotos();
  const observer=new ResizeObserver(()=>{map.invalidateSize({pan:false});});observer.observe(element);
  return {
    map,fit,
    setPadding(next){padding=next;},
    highlight(id){
      selectedPhoto=photoMarkers.has(id)?id:null;
      markers.forEach((marker,key)=>marker.getElement()?.classList.toggle('selected',key===id));
      for(const marker of new Set(photoMarkers.values()))marker.getElement()?.classList.toggle('selected',photoMarkers.get(id)===marker);
    },
    focus(id,routeId){
      map.stop();
      const feature=routeFeatures.find(f=>f.properties.id===routeId);
      if(feature)map.fitBounds(L.latLngBounds(feature.geometry.coordinates.map(latLng)),{...fitOptions(),maxZoom:zoom.selected,animate:!matchMedia('(prefers-reduced-motion: reduce)').matches});
      else {
        const marker=markers.get(id)||photoMarkers.get(id);
        if(marker){
          const point=marker.getLatLng();
          map.fitBounds(L.latLngBounds(point,point),{...fitOptions(),maxZoom:zoom.selected,animate:!matchMedia('(prefers-reduced-motion: reduce)').matches});
          marker.setZIndexOffset(1000);
        }
      }
      this.highlight(id);
    },
    ensureVisible(id,area){
      const target=markers.get(id)||photoMarkers.get(id);
      if(!target)return;
      const point=map.latLngToContainerPoint(target.getLatLng());
      const margin=25;
      const dx=point.x<area.left+margin?point.x-area.left-margin:point.x>area.right-margin?point.x-area.right+margin:0;
      const dy=point.y<area.top+margin?point.y-area.top-margin:point.y>area.bottom-margin?point.y-area.bottom+margin:0;
      if(dx||dy){map.stop();map.panBy([dx,dy],{animate:false});}
    },
    select(id,focus=true){
      selectedPhoto=photoMarkers.has(id)?id:null;
      markers.forEach((marker,key)=>marker.getElement()?.classList.toggle('selected',key===id));
      for(const marker of new Set(photoMarkers.values()))marker.getElement()?.classList.toggle('selected',photoMarkers.get(id)===marker);
      const target=markers.get(id)||photoMarkers.get(id);
      if(target) {if(focus)map.setView(target.getLatLng(),Math.max(map.getZoom(),zoom.selected),{animate:!matchMedia('(prefers-reduced-motion: reduce)').matches});target.setZIndexOffset(1000);}
    },
    focusRoute(id){const feature=routeFeatures.find(f=>f.properties.id===id);if(feature)map.fitBounds(L.latLngBounds(feature.geometry.coordinates.map(latLng)),{padding:[45,55],maxZoom:zoom.selected,animate:false});},
    photoVisible(id){return photosEnabled&&(!photoById.get(id)?.properties.trail||map.getZoom()>=photoMinZoom);},
    toggle(name,visible){if(name==='photos'){photosEnabled=visible;updatePhotos();return;}const layer={routes:routeLayer,regions:regionLayer,markers:markerLayer}[name];if(layer)visible?map.addLayer(layer):map.removeLayer(layer);},
    destroy(){observer.disconnect();themeObserver.disconnect();map.remove();}
  };
}
