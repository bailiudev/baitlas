import {hikingRouteStyle,driveLanes} from './hiking-route.js';
import L from 'leaflet';
import {addAtlas} from './atlas.js';
import 'leaflet/dist/leaflet.css';
import {escapeHTML as h,versionedAsset} from './project-loader.js';
const latLng=c=>[c[1],c[0]];
export function createMap(element,data,{onChapter,onPhotos}) {
  const {features,basemap}=data;
  const config=data.map;
  const style=config.style;
  const atlas=config.atlas;
  const background=()=>atlas?.colors.paper || (dark()?'#172e34':style.ocean);
  const dark=()=>document.documentElement.dataset.theme==='dark';
  const basemapStyle=kind=>{
    if(!dark())return style[kind];
    if(kind==='land')return {...style.land,color:'#45615c',fillColor:'#263e3d'};
    if(kind==='lakes')return {...style.lakes,color:'#42656d',fillColor:'#274b55'};
    return {...style.rivers,color:'#477078'};
  };
  const zoom=config.zoom||{min:3,max:9,selected:6};
  const extent=L.latLngBounds(config.extent.map(latLng));
  const map=L.map(element,{zoomControl:false,attributionControl:!!(config.attribution||config.tileLayer),preferCanvas:true,minZoom:zoom.min,maxZoom:zoom.max,zoomSnap:0.25,maxBounds:extent,maxBoundsViscosity:config.tileLayer?1:0.8,scrollWheelZoom:!!config.photoMinZoom});
  element.style.background=background();
  L.control.zoom({position:'topright'}).addTo(map);
  L.control.scale({position:'bottomleft',imperial:false,maxWidth:100}).addTo(map);
  map.attributionControl?.setPrefix(false);
  const attribution=config.attribution;
  if(attribution)map.attributionControl.addAttribution(`<a href="${h(attribution.url)}">${h(attribution.title)}</a>${attribution.note?` · ${h(attribution.note)}`:''}`);
  const baseLayers=[];
  const basePane=map.createPane('project-basemap');
  basePane.style.zIndex='199';
  const baseRenderer=L.canvas({padding:0.5,pane:'project-basemap'});
  if(atlas) addAtlas(map,data,baseRenderer);
  else for(const kind of ['land','lakes','rivers']) baseLayers.push(L.geoJSON(basemap,{filter:f=>f.properties.kind===kind,style:basemapStyle(kind),interactive:false,renderer:baseRenderer}).addTo(map));
  if(config.tileLayer) {
    const credit=config.tileLayer.attribution;
    L.tileLayer(config.tileLayer.url,{maxZoom:zoom.max,attribution:`&copy; <a href="${h(credit.url)}">${h(credit.title)}</a>`}).addTo(map);
  }
  const themeObserver=new MutationObserver(()=>{
    element.style.background=background();
    ['land','lakes','rivers'].forEach((kind,i)=>baseLayers[i]?.setStyle(basemapStyle(kind)));
  });
  themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  const graticule=L.layerGroup().addTo(map);
  const [[west,south],[east,north]]=config.extent;
  if(!atlas) for(let lon=Math.ceil(west/5)*5;lon<=east;lon+=5)L.polyline([[south,lon],[north,lon]],{color:'#607976',weight:0.5,opacity:0.16,interactive:false}).addTo(graticule);
  if(!atlas) for(let lat=Math.ceil(south/5)*5;lat<=north;lat+=5)L.polyline([[lat,west],[lat,east]],{color:'#607976',weight:0.5,opacity:0.16,interactive:false}).addTo(graticule);
  const chapterByFeature=new Map((config.chapters||[]).flatMap(chapter=>chapter.features.map(id=>[id,chapter])));
  const featureById=new Map(features.features.map(feature=>[feature.properties.id,feature]));
  let chapter=null;
  const areaStyle=({properties:p})=>{
    const owner=chapterByFeature.get(p.id);
    const muted=chapter ? owner!==chapter : owner?.regionalPhotos&&p.kind==='region';
    if(atlas){
      if(p.kind==='region')return {color:p.color,weight:1,opacity:.37,fill:true,fillOpacity:0};
      return hikingRouteStyle(p,muted);
    }
    if(p.kind==='region')return {color:p.color,fillColor:p.color,weight:1.3,opacity:muted?0.26:0.65,fillOpacity:muted?0.06:0.12};
    return {color:p.color,weight:p.mode==='drive'?2:3.5,opacity:muted?0.25:0.93,dashArray:p.mode==='drive'?'6 6':config.tileLayer?null:'7 5'};
  };
  const areas=L.layerGroup().addTo(map);
  const drives=features.features.filter(f=>f.properties.mode==='drive');
  const splitDrives=config.subpages&&drives.length===2&&drives.every(({geometry:{coordinates:path}})=>
    path.every(([x,y],i)=>x===path.at(-1-i)[0]&&y===path.at(-1-i)[1]));
  if(splitDrives){
    const lines=drives.map(({properties:p})=>L.polyline([],{...hikingRouteStyle(p,false),interactive:false,smoothFactor:0}).addTo(map));
    const updateLanes=()=>{
      const paths=drives.map(({geometry:g})=>g.coordinates.slice(0,Math.ceil(g.coordinates.length/2)).map(c=>map.project(latLng(c))));
      driveLanes(paths,lines[0].options.weight).forEach((path,i)=>{
        lines[i].setLatLngs(path.map(p=>map.unproject([p.x,p.y])));
      });
    };
    map.on('zoomend',updateLanes);
  }
  const useArea=f=>!splitDrives||f.properties.mode!=='drive';
  const areaRenderer=L.canvas({tolerance:7});
  const renderAreas=()=>{
    areas.clearLayers();
    // Keep the selected trail above any overlapping approach roads.
    const active=f=>chapterByFeature.get(f.properties.id)===chapter;
    const ordered=atlas&&chapter
      ? [...features.features.filter(f=>!active(f)),...features.features.filter(active)]
      : features;
    if(atlas) L.geoJSON(features,{
      filter:f=>useArea(f)&&f.properties.kind==='route',renderer:areaRenderer,interactive:false,
      style:f=>({...areaStyle(f),color:atlas.colors.paper,weight:areaStyle(f).weight+2})
    }).addTo(areas);
    for(const kind of ['region','route']) L.geoJSON(ordered,{
      filter:f=>useArea(f)&&f.properties.kind===kind,
      renderer:areaRenderer,
      style:areaStyle,
      onEachFeature(feature,layer){
        const p=feature.properties;
        const owner=chapterByFeature.get(p.id);
        if(owner&&!chapter){
          const caveat=kind==='region'?config.regionNote:atlas&&p.mode==='drive'?p.description:config.routeNote;
          layer.bindTooltip(`${h(owner.title)}<br><small>${h(owner.period)}${caveat?` · ${h(caveat)}`:''}</small>`,{sticky:true});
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
    for(const marker of new Set(photoMarkers.values())){
      const element=marker.getElement();
      if(!element)continue;
      const active=activeMarkers.has(marker);
      element.classList.toggle('selected',active);
      element.setAttribute('aria-pressed',String(active));
    }
  }
  const dots=config.subpages&&!data.trail;
  const photoIcon=(group)=>{
    if(dots)return L.divIcon({className:'drive-dot',html:'<span></span>',iconSize:[22,22],iconAnchor:[11,11]});
    const p=group[0].properties;
    const src=versionedAsset(`resources/projects/${data.project.id}/${p.thumbnail}`);
    const count=group.length;
    const type=group.some(f=>f.properties.trail)?' photo-marker--trail':group.every(f=>f.properties.outsidePark)?' photo-marker--outside':'';
    return L.divIcon({className:`photo-marker${count>1?' photo-cluster':''}${type}`,html:`<img src="${src}" alt=""><span class="photo-badge" data-photo-count="${count}" aria-hidden="true">${count>1?count:'📷'}</span>`,iconSize:[34,34],iconAnchor:[17,17]});
  };
  const photoMinZoom=config.photoMinZoom??14;
  const updatePhotos=()=>{
    photoLayer.clearLayers();photoMarkers.clear();
    const visible=photoFeatures.filter(({properties:p})=>{
      if(config.subpages)return true;
      if(config.chapters && (p.trail?!chapter?.features.includes(p.trail):!chapter?.regionalPhotos))return false;
      return !p.trail||map.getZoom()>=photoMinZoom;
    });
    const points=visible.map(f=>map.project(latLng(f.geometry.coordinates),map.getZoom()));
    // Spread nearby stops only at low zoom. Their source coordinates stay intact.
    if(dots){
      const badges=config.chapters.map(c=>map.project(latLng(c.anchor)));
      for(const [i,p] of points.entries()){
        for(const q of [...badges,...points.slice(0,i)]){
          const d=p.distanceTo(q);
          if(d>=20)continue;
          const angle=Math.atan2(p.y-q.y,p.x-q.x);
          p.x=q.x+20*Math.cos(angle);
          p.y=q.y+20*Math.sin(angle);
        }
      }
    }
    const groupOf=visible.map((_,i)=>i);
    const find=i=>groupOf[i]===i?i:(groupOf[i]=find(groupOf[i]));
    for(let i=0;i<visible.length;i++)for(let j=i+1;j<visible.length;j++)if(!dots&&points[i].distanceTo(points[j])<44)groupOf[find(j)]=find(i);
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
      marker.on('click',()=>onPhotos(group.map(f=>f.properties.id)));
      for(const feature of group)photoMarkers.set(feature.properties.id,marker);
    }
    photoLayer.addTo(map);
    updatePhotoSelection();
  };
  map.on('zoomend',updatePhotos);
  const labelLayer=L.layerGroup().addTo(map);
  for(const feature of features.features.filter(f=>f.properties.kind==='label')) {
    const {text,style}=feature.properties;
    L.marker(latLng(feature.geometry.coordinates),{interactive:false,keyboard:false,icon:L.divIcon({className:`geographic-label ${style}`,html:h(text).replace(/\n/g,'<br>'),iconSize:[160,30],iconAnchor:[80,15]})}).addTo(labelLayer);
  }
  let padding={top:90,right:35,bottom:90,left:35};
  const fitOptions=()=>({paddingTopLeft:[padding.left,padding.top],paddingBottomRight:[padding.right,padding.bottom],animate:false});
  function updateBounds() {
    // The viewport includes the area under the story panel. Keep the exposed map within the extent.
    const level=map.getZoom();
    const northWest=map.project(extent.getNorthWest(),level).subtract([padding.left,padding.top]);
    const southEast=map.project(extent.getSouthEast(),level).add([padding.right,padding.bottom]);
    map.setMaxBounds(L.latLngBounds(map.unproject(northWest,level),map.unproject(southEast,level)));
  }
  function fitBounds(bounds,maxZoom=zoom.max) {
    const {x,y}=map.getSize();
    if(x<=padding.left+padding.right||y<=padding.top+padding.bottom)return;
    // The old zoom's bounds would constrain the new center before the fit can take effect.
    map.setMaxBounds([]);
    map.stop();
    map.fitBounds(bounds,{...fitOptions(),maxZoom});
    updateBounds();
  }
  const chapterBounds=()=>{
    if(dots)return L.latLngBounds(drives.flatMap(f=>f.geometry.coordinates.map(latLng))).pad(.09);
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
    map,fit(){fitBounds(chapterBounds());},updateBounds,
    setChapter(next){
      if(chapter===next)return;
      chapter=next;
      renderAreas();
      updatePhotos();
    },
    setPadding(next){padding=next;},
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
    destroy(){observer.disconnect();themeObserver.disconnect();map.remove();}
  };
}
