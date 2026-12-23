import {tripSymbol} from './trip-symbol.js';
import {hikingRouteStyle,driveSections,driveLanes,rankPhotoStops,placePhotoStops} from './hiking-route.js';
import L from 'leaflet';
import {addAtlas} from './atlas.js';
import 'leaflet/dist/leaflet.css';
import {escapeHTML as h} from './project-loader.js';
const latLng=c=>[c[1],c[0]];
// Leaflet normally rounds projected points to whole pixels. Keep fractional
// coordinates so the narrow white gaps stay aligned at every zoom level.
const RoadLine=L.Polyline.extend({
  _projectLatlngs(points,rings,bounds){
    const origin=this._map.getPixelOrigin();
    const line=points.map(p=>this._map.project(p).subtract(origin));
    const ring=line.map((point,i)=>{
      const prev=line[Math.max(0,i-1)],next=line[Math.min(line.length-1,i+1)];
      const dx=next.x-prev.x,dy=next.y-prev.y;
      const scale=this.options.offset/(Math.hypot(dx,dy)||1);
      const p=L.point(point.x-dy*scale,point.y+dx*scale);
      bounds.extend(p);
      return p;
    });
    rings.push(ring);
  }
});

export function createMap(element,data,{onChapter,onPhoto}) {
  const {features,basemap}=data;
  const config=data.map;
  const style=config.style;
  const atlas=config.atlas;
  const zoom=config.zoom||{min:3,max:9,selected:6};
  const extent=L.latLngBounds(config.extent.map(latLng));
  const region=atlas?.region;
  const coverage=region && L.latLngBounds([region[1],region[0]],[region[3],region[2]]);
  const map=L.map(element,{zoomControl:false,attributionControl:!!(config.attribution||config.tileLayer),preferCanvas:true,minZoom:zoom.min,maxZoom:zoom.max,zoomSnap:0.25,maxBounds:extent,maxBoundsViscosity:coverage||config.tileLayer?1:0.8,scrollWheelZoom:!!config.photoMinZoom});
  if(atlas){
    element.style.setProperty('--atlas-exterior',atlas.colors.exteriorPaper);
    element.style.setProperty('--atlas-routeCasing',atlas.colors.routeCasing);
  }
  element.style.background=atlas ? 'var(--atlas-exterior)' : style.ocean;
  L.control.zoom({position:'topright'}).addTo(map);
  if(!atlas)L.control.scale({position:'bottomleft',imperial:false,maxWidth:100}).addTo(map);
  map.attributionControl?.setPrefix(false);
  const attribution=config.attribution;
  if(attribution)map.attributionControl.addAttribution(`<a href="${h(attribution.url)}">${h(attribution.title)}</a>${attribution.note?` · ${h(attribution.note)}`:''}`);
  const basePane=map.createPane('project-basemap');
  basePane.style.zIndex='199';
  const baseRenderer=L.canvas({padding:0.5,pane:'project-basemap'});
  if(atlas) addAtlas(map,data,baseRenderer);
  else for(const kind of ['land','lakes','rivers']) L.geoJSON(basemap,{filter:f=>f.properties.kind===kind,style:style[kind],interactive:false,renderer:baseRenderer}).addTo(map);
  if(config.tileLayer) {
    const credit=config.tileLayer.attribution;
    L.tileLayer(config.tileLayer.url,{maxZoom:zoom.max,attribution:`&copy; <a href="${h(credit.url)}">${h(credit.title)}</a>`}).addTo(map);
  }
  const graticule=L.layerGroup().addTo(map);
  const [[west,south],[east,north]]=config.extent;
  if(!atlas) for(let lon=Math.ceil(west/5)*5;lon<=east;lon+=5)L.polyline([[south,lon],[north,lon]],{color:'#607976',weight:0.5,opacity:0.16,interactive:false}).addTo(graticule);
  if(!atlas) for(let lat=Math.ceil(south/5)*5;lat<=north;lat+=5)L.polyline([[lat,west],[lat,east]],{color:'#607976',weight:0.5,opacity:0.16,interactive:false}).addTo(graticule);
  const chapterByFeature=new Map((config.chapters||[]).flatMap(chapter=>chapter.features.map(id=>[id,chapter])));
  const featureById=new Map(features.features.map(feature=>[feature.properties.id,feature]));
  let chapter=null;
  const areaStyle=({properties:p},casingColor,laneCount)=>{
    const owner=chapterByFeature.get(p.id);
    const muted=data.trail ? !data.trail.features.includes(p.id)
      : chapter ? owner!==chapter : owner?.regionalPhotos&&p.kind==='region';
    if(atlas){
      if(p.kind==='region')return {color:p.color,weight:1,opacity:.37,fill:true,fillOpacity:0};
      return hikingRouteStyle(p,muted,casingColor,laneCount);
    }
    if(p.kind==='region')return {color:p.color,fillColor:p.color,weight:1.3,opacity:muted?0.26:0.65,fillOpacity:muted?0.06:0.12};
    return {color:p.color,weight:p.mode==='drive'?2:3.5,opacity:muted?0.25:0.93,dashArray:p.mode==='drive'?'6 6':config.tileLayer?null:'7 5'};
  };
  const areas=L.layerGroup().addTo(map);
  const isDrive=f=>atlas && config.subpages && f.properties.mode==='drive' && f.geometry.type==='LineString';
  const roads=driveSections(features.features.filter(isDrive));
  const areaRenderer=L.canvas({tolerance:7});
  const renderAreas=()=>{
    areas.clearLayers();
    // Keep the selected trail above any overlapping approach roads.
    const active=f=>chapterByFeature.get(f.properties.id)===chapter;
    const ordered=atlas&&chapter
      ? [...features.features.filter(f=>!active(f)),...features.features.filter(active)]
      : features;
    const roadLine=(path,style,offset=0)=>new RoadLine(path.map(latLng),{
      ...style,offset,renderer:areaRenderer,interactive:false,smoothFactor:0
    }).addTo(areas);
    // One white casing supplies both outer borders and the gaps between days.
    for(const {path,routes} of roads){
      roadLine(path,areaStyle({properties:routes[0]},atlas.colors.routeCasing,routes.length));
    }
    if(atlas) L.geoJSON(features,{
      filter:f=>!isDrive(f)&&f.properties.kind==='route',renderer:areaRenderer,interactive:false,
      style:f=>areaStyle(f,atlas.colors.routeCasing)
    }).addTo(areas);
    for(const {path,routes} of roads){
      for(const {route,offset} of driveLanes(routes)){
        roadLine(path,areaStyle({properties:route}),offset);
      }
    }
    for(const kind of ['region','route']) L.geoJSON(ordered,{
      filter:f=>!isDrive(f)&&f.properties.kind===kind,
      // The river wash covers the coincident park boundary, below trip tracks.
      renderer:kind==='region' && basemap.riverWash ? baseRenderer : areaRenderer,
      style:areaStyle,
      onEachFeature(feature,layer){
        const p=feature.properties;
        const owner=chapterByFeature.get(p.id);
        if(owner&&!chapter){
          const caveat=kind==='region'?config.regionNote:atlas&&p.mode==='drive'?p.description:config.routeNote;
          layer.bindTooltip(`${h(owner.title)}<br><small>${h(owner.trailStats||owner.period)}${caveat?` · ${h(caveat)}`:''}</small>`,{sticky:true});
          layer.on('click',()=>onChapter(owner.id));
        }else{
          layer.options.interactive=false;
        }
      }
    }).addTo(areas);
  };
  renderAreas();
  const photoLayer=L.layerGroup(),photoMarkers=new Map();
  const photoFeatures=features.features.filter(f=>f.properties.kind==='marker'&&f.properties.photo);
  let selectedPhotos=[];
  function updatePhotoSelection(){
    const activeMarkers=new Set(selectedPhotos.map(id=>photoMarkers.get(id)));
    for(const marker of photoMarkers.values()){
      const element=marker.getElement();
      if(!element)continue;
      const active=activeMarkers.has(marker);
      element.classList.toggle('selected',active);
      element.setAttribute('aria-label',marker.options.alt);
      element.setAttribute('aria-pressed',String(active));
    }
  }
  function photoIcon(p,dx,dy){
    const color=featureById.get(p.trail||p.route)?.properties.color||'#594b38';
    const leader=dx||dy
      ? `<line x1="8" y1="8" x2="${8+dx}" y2="${8+dy}" stroke="${h(color)}" stroke-width="1" stroke-linecap="round"/>`
      : '';
    return L.divIcon({
      className:'drive-dot',iconSize:[22,22],iconAnchor:[11,11],
      html:`<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" color="${h(color)}">${leader}${tripSymbol(p.category)}</svg>`
    });
  }
  const photoMinZoom=config.photoMinZoom??14;
  const projectMax=coords=>map.project(latLng(coords),zoom.max);
  const trails=(config.chapters||[]).filter(c=>c.trailStats);
  const anchors=trails.map(c=>projectMax(c.anchor));
  const trailOffsets=new Map();
  const stops=rankPhotoStops(
    photoFeatures.map(f=>({id:f.properties.id,...projectMax(f.geometry.coordinates)})),
    anchors
  );
  const photoGroups=new Map(stops.map(stop=>[stop.id,stop.ids]));
  const routes=new Map(features.features.filter(f=>f.properties.kind==='route'&&(photoFeatures.length||anchors.length))
    .map(f=>[f.properties.id,f.geometry.coordinates.map(projectMax)]));
  const updatePhotos=()=>{
    const remaining=new Set(photoMarkers.keys());
    const level=map.getZoom();
    const scale=map.getZoomScale(level,zoom.max);
    const scaled=({x,y})=>({x:x*scale,y:y*scale});
    const candidates=stops.filter(stop=>{
      const p=featureById.get(stop.id).properties;
      if(config.subpages)return true;
      if(config.chapters && (p.trail?!chapter?.features.includes(p.trail):!chapter?.regionalPhotos))return false;
      return !p.trail||level>=photoMinZoom;
    }).map(stop=>{
      const p=featureById.get(stop.id).properties;
      return {id:stop.id,route:p.trail||p.route,...scaled(stop)};
    });
    const screenRoutes=new Map([...routes].map(([id,path])=>[id,path.map(scaled)]));
    const gap=map.getSize().x<600?25:29;
    const obstacles=(atlas?.labels||[]).filter(l=>l.kind==='town'&&level>=(l.min??0)&&level<=(l.max??18))
      .map(l=>{
        const {x,y}=map.project(latLng(l.point));
        const halfWidth=l.text.length*3+6;
        return {left:x-halfWidth,right:x+halfWidth,top:y-10,bottom:y+10};
      });
    const primary=chapter?[]:anchors.map(scaled);
    const arrange=points=>{
      const positions=placePhotoStops(points,primary,screenRoutes,gap,obstacles);
      trailOffsets.clear();
      primary.forEach((base,i)=>{
        const {x,y}=positions[i];
        trailOffsets.set(trails[i].id,{dx:x-base.x,dy:y-base.y});
      });
      return positions.slice(primary.length);
    };
    let layout=arrange(candidates);
    const selected=candidates.find(p=>selectedPhotos.includes(p.id));
    if(selected&&!layout.some(p=>p.id===selected.id)){
      layout=arrange([selected,...candidates.filter(p=>p!==selected)]);
    }
    for(const {id,x,y,base} of layout){
      const p=featureById.get(id).properties;
      remaining.delete(id);
      const location=map.unproject([x,y],level);
      const icon=photoIcon(p,base.x-x,base.y-y);
      const existing=photoMarkers.get(id);
      if(existing){
        existing.setLatLng(location).setIcon(icon);
        continue;
      }
      const marker=L.marker(location,{alt:`Open ${p.title}`,keyboard:true,icon}).addTo(photoLayer);
      marker.on('click',()=>onPhoto(p.id));
      photoMarkers.set(p.id,marker);
    }
    for(const id of remaining){
      photoLayer.removeLayer(photoMarkers.get(id));
      photoMarkers.delete(id);
    }
    photoLayer.addTo(map);
    updatePhotoSelection();
  };
  map.on('zoomend resize',updatePhotos);
  const labelLayer=L.layerGroup().addTo(map);
  for(const feature of features.features.filter(f=>f.properties.kind==='label')) {
    const {text,style}=feature.properties;
    L.marker(latLng(feature.geometry.coordinates),{interactive:false,keyboard:false,icon:L.divIcon({className:`geographic-label ${style}`,html:h(text).replace(/\n/g,'<br>'),iconSize:[160,30],iconAnchor:[80,15]})}).addTo(labelLayer);
  }
  let padding={top:90,right:35,bottom:90,left:35};
  const fitOptions=()=>({paddingTopLeft:[padding.left,padding.top],paddingBottomRight:[padding.right,padding.bottom],animate:false});
  function updateBounds() {
    if(coverage){
      map.setMaxBounds(coverage);
      return;
    }
    // The viewport includes the area under the story panel. Keep the exposed map within the extent.
    const level=map.getZoom();
    const northWest=map.project(extent.getNorthWest(),level).subtract([padding.left,padding.top]);
    const southEast=map.project(extent.getSouthEast(),level).add([padding.right,padding.bottom]);
    map.setMaxBounds(L.latLngBounds(map.unproject(northWest,level),map.unproject(southEast,level)));
  }
  // Leaflet ignores a new view while an animated zoom is in progress.
  let zooming=false,pendingFit=null;
  map.on('zoomstart',()=>{zooming=true;});
  map.on('zoomend',()=>{
    zooming=false;
    if(pendingFit){
      const fit=pendingFit;
      pendingFit=null;
      map.once('moveend',fit);
    }
  });
  function fitBounds(bounds,maxZoom=zoom.max) {
    if(zooming){
      pendingFit=()=>fitBounds(bounds,maxZoom);
      return;
    }
    const {x,y}=map.getSize();
    if(x<=padding.left+padding.right||y<=padding.top+padding.bottom)return;
    // The old zoom's bounds would constrain the new center before the fit can take effect.
    map.setMaxBounds([]);
    map.stop();
    map.fitBounds(bounds,{...fitOptions(),maxZoom});
    updateBounds();
  }
  const chapterBounds=()=>{
    if(!chapter)return L.latLngBounds(config.bounds.map(latLng));
    const bounds=L.latLngBounds([]);
    for(const id of [...chapter.features,...chapter.places]){
      const {geometry}=featureById.get(id);
      const coords=geometry.type==='Point'?[geometry.coordinates]:geometry.type==='Polygon'?geometry.coordinates.flat():geometry.coordinates;
      for(const coord of coords) bounds.extend(latLng(coord));
    }
    return bounds;
  };
  function pointFor(id) {
    const photo=photoMarkers.get(id);
    return photo?.getLatLng() || latLng(featureById.get(id).geometry.coordinates);
  }
  map.setView(L.latLngBounds(config.bounds.map(latLng)).getCenter(),zoom.min,{animate:false});
  updatePhotos();
  map.on('zoomend',updateBounds);
  const observer=new ResizeObserver(()=>{map.invalidateSize({pan:false});});observer.observe(element);
  return {
    map,trailOffsets,fit(){fitBounds(chapterBounds());},updateBounds,
    setChapter(next){
      if(chapter===next)return;
      chapter=next;
      renderAreas();
      updatePhotos();
    },
    setPadding(next){
      padding=next;
      if(!coverage)return;
      // Leaflet clamps getBoundsZoom to the previous minimum. Compute from
      // projected pixels so rotating back can lower the minimum again.
      const size=map.getSize();
      const span=map.project(coverage.getSouthEast(),0).subtract(map.project(coverage.getNorthWest(),0));
      const scale=Math.max((size.x+4)/span.x,(size.y+4)/span.y);
      const step=map.options.zoomSnap;
      map.setMinZoom(Math.max(zoom.min,Math.ceil(Math.log2(scale)/step)*step));
    },
    photoGroup(id){return photoGroups.get(id)||[id];},
    highlightPhotos(ids){
      selectedPhotos=ids;
      updatePhotoSelection();
    },
    focusPlace(id){
      const point=pointFor(id);
      fitBounds(L.latLngBounds(point,point),zoom.selected);
    },
    ensureVisible(id,area){
      const point=map.latLngToContainerPoint(pointFor(id));
      const margin=12;
      const dx=point.x<area.left+margin?point.x-area.left-margin:point.x>area.right-margin?point.x-area.right+margin:0;
      const dy=point.y<area.top+margin?point.y-area.top-margin:point.y>area.bottom-margin?point.y-area.bottom+margin:0;
      if(dx||dy){map.stop();map.panBy([dx,dy],{animate:false});}
    },
    destroy(){observer.disconnect();map.remove();}
  };
}
