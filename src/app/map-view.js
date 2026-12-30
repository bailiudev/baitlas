import {tripSymbol} from './trip-symbol.js';
import {hikingRouteStyle,driveSections,driveLanes,driveWidth,laneAxis,offsetLane,rankPhotoStops} from './hiking-route.js';
import L from 'leaflet';
import {addAtlas} from './atlas.js';
import 'leaflet/dist/leaflet.css';
import {routeFrame,trailThumbnail,thumbnailFan} from './responsive.js';
import responsive from '../../data/shared/layout/responsive.yaml';
import {escapeHTML as h,versionedAsset} from './project-loader.js';
const latLng=c=>[c[1],c[0]];
// Leaflet normally rounds projected points to whole pixels. Keep fractional
// coordinates so the narrow white gaps stay aligned at every zoom level.
const RoadLine=L.Polyline.extend({
  _projectLatlngs(points,rings,bounds){
    const origin=this._map.getPixelOrigin();
    const line=points.map(p=>this._map.project(p).subtract(origin));
    const ring=offsetLane(this.options.simplify?L.LineUtil.simplify(line,.65):line,this.options.offset,this.options.axis).map(({x,y})=>{
      const p=L.point(x,y);
      bounds.extend(p);
      return p;
    });
    rings.push(ring);
  }
});

export function createMap(element,data,{onPage,onPhoto}) {
  const {basemap}=data;
  const config=data.map;
  // Keep display widths local to this map. The original geometry is shared.
  const features={...data.features,features:data.features.features.map(f=>
    f.properties.kind==='route'?{...f,properties:{...f.properties,style:structuredClone(f.properties.style)}}:f
  )};
  const atlas=config.atlas;
  const fitRoutes=config.framing==='routes'&&!data.page.parent;
  const zoom=config.zoom;
  const extent=L.latLngBounds(config.extent.map(latLng));
  const [west,south,east,north]=atlas.region;
  const coverage=L.latLngBounds([south,west],[north,east]);
  const map=L.map(element,{zoomControl:false,attributionControl:false,preferCanvas:true,
    minZoom:zoom.min,maxZoom:zoom.max,zoomSnap:fitRoutes ? .01 : .25,
    maxBounds:extent,maxBoundsViscosity:1,scrollWheelZoom:true});
  element.style.setProperty('--atlas-exterior',atlas.colors.exteriorPaper);
  element.style.background='var(--atlas-exterior)';
  L.control.zoom({position:'topright'}).addTo(map);
  const basePane=map.createPane('project-basemap');
  basePane.style.zIndex='199';
  const baseRenderer=L.canvas({padding:0.5,pane:'project-basemap'});
  addAtlas(map,data,baseRenderer);
  const featureById=new Map(features.features.map(feature=>[feature.properties.id,feature]));
  const contextIds=new Set(data.page.context);
  const areaStyle=({properties:p},casingColor)=>{
    if(p.kind==='region')return {color:p.color,weight:1,opacity:.37,fill:true,fillOpacity:0};
    return hikingRouteStyle(p,contextIds.has(p.id),casingColor);
  };
  const areas=L.layerGroup().addTo(map);
  const parallel=new Set(features.features.filter(({properties:p})=>p.parallel&&p.mode==='route').map(f=>f.properties.id));
  const separate=parallel.size>0&&!data.page.detail;
  const isDrive=({properties:p})=>p.parallel&&(p.mode==='secondary-route'||separate);
  const projectMax=coords=>map.project(latLng(coords),zoom.max);
  const sides=new Map(atlas.dayLabels.filter(p=>p.preferredSide).flatMap(p=>p.features.map(id=>[id,p.preferredSide])));
  const roads=driveSections(features.features.filter(isDrive)).map(({path,routes})=>({
    path,routes,projected:path.map(projectMax)
  }));
  // Keep a single screen-space normal for a shared stage, independent of
  // local bends, line simplification and the order in which edges were read.
  for(const road of roads){
    if(road.routes.length<2||!road.routes.every(r=>sides.has(r.id)))continue;
    road.routes.sort((a,b)=>sides.get(a.id).localeCompare(sides.get(b.id)));
    const coords=featureById.get(road.routes[0].id).geometry.coordinates;
    const delta=projectMax(coords.at(-1)).subtract(projectMax(coords[0]));
    road.axis=laneAxis(delta);
  }
  const areaRenderer=L.canvas({tolerance:7});
  // Keep original styles for an exact restore after hover, focus or Back.
  let routeMetrics,highlighted=[];
  const strokes=[],lanesByRoute=[];
  const emphasis=L.layerGroup().addTo(map);
  function registerStroke(layer,ids,outline=false){
    const {color,weight,opacity}=layer.options;
    strokes.push({layer,ids,outline,color,weight,opacity});
  }
  function highlightRoutes(ids){
    highlighted=ids;
    emphasis.clearLayers();
    for(const {layer,ids:owners,outline,color,weight,opacity} of strokes){
      const active=owners.some(id=>ids.includes(id));
      layer.setStyle({
        color:active&&!outline?atlas.colors.interactiveHover:color,
        weight:active&&outline?weight+2*(routeMetrics.hoverOutline-routeMetrics.outline):weight,
        opacity:ids.length&&!active?Math.min(.45,opacity):opacity
      });
    }
    // Draw selected lanes last, including overlapping outbound and return tracks.
    const selected=lanesByRoute.filter(lane=>ids.includes(lane.route.id));
    for(const casing of [true,false])for(const {path,route,offset,axis} of selected){
      new RoadLine(path.map(latLng),{
        renderer:areaRenderer,interactive:false,simplify:separate,offset,axis,smoothFactor:0,
        color:casing?atlas.colors.routeCasing:route.color,weight:route.style.width+(casing?6:1)
      }).addTo(emphasis);
    }
  }
  function bindRoute(layer,p){
    const target=p.link;
    const owner=data.entries.get(target);
    if(!owner||target===data.page.id||contextIds.has(p.id)){
      layer.options.interactive=false;
      return;
    }
    layer.options.interactive=true;
    layer.on('mousemove',()=>map.fire('trailhover',{id:target,active:true}));
    layer.on('mouseout',()=>map.fire('trailhover',{id:target,active:false}));
    const caveat=p.kind==='region'?config.regionNote:p.mode==='secondary-route'?p.description:config.routeNote;
    const detail=[owner.trailStats||owner.period,caveat].filter(Boolean).join(' · ');
    layer.bindTooltip(`${h(owner.title)}<br><small>${h(detail)}</small>`,{sticky:true});
    layer.on('click',()=>onPage(target));
  }
  const renderAreas=()=>{
    lanesByRoute.length=0;
    emphasis.clearLayers();
    strokes.length=0;
    areas.clearLayers();
    // Keep the selected trail above any overlapping approach roads.
    const priority=f=>{
      const p=f.properties;
      if(p.kind!=='route')return 3;
      if(contextIds.size)return contextIds.has(p.id)?p.context.priority:-1;
      return p.priority;
    };
    // Draw higher priority tracks last. Preserve author order within each tier.
    const ordered=[...features.features].sort((a,b)=>priority(b)-priority(a));
    const roadLine=(path,style,offset=0)=>new RoadLine(path.map(latLng),{
      ...style,offset,simplify:separate,renderer:areaRenderer,interactive:false,smoothFactor:0
    }).addTo(areas);
    // One casing keeps the separators continuous even where parallel lanes bend.
    for(const {path,routes} of roads){
      const first=routes[0],outline=first.style.outline;
      if(!outline&&routes.length===1)continue;
      const {gap}=routeMetrics;
      const {gapColor}=atlas.sharedRoad;
      const color=routes.length>1?gapColor:outline.color;
      const weight=driveWidth(routes,gap)+2*(outline?.width??0);
      const casing=roadLine(path,{...areaStyle({properties:first},color),weight});
      registerStroke(casing,routes.map(r=>r.id),true);
    }
    L.geoJSON(features,{
      filter:f=>!isDrive(f)&&f.properties.kind==='route'&&f.properties.style.outline,renderer:areaRenderer,interactive:false,
      style:f=>areaStyle(f,f.properties.style.outline.color),
      onEachFeature:(f,layer)=>registerStroke(layer,[f.properties.id],true)
    }).addTo(areas);
    for(const {path,lanes,axis} of roads){
      for(const {route,offset} of lanes){
        const layer=roadLine(path,{...areaStyle({properties:route}),axis},offset);
        if(route.link)bindRoute(layer,route);
        registerStroke(layer,[route.id]);
        lanesByRoute.push({path,route,offset,axis});
      }
    }
    for(const kind of ['region','route']) L.geoJSON(ordered,{
      filter:f=>!isDrive(f)&&f.properties.kind===kind,
      // The river wash covers the coincident park boundary, below trip tracks.
      renderer:kind==='region' && basemap.riverWash ? baseRenderer : areaRenderer,
      style:areaStyle,
      onEachFeature(feature,layer){
        const p=feature.properties;
        if(kind==='route')registerStroke(layer,[p.id]);
        bindRoute(layer,p);
      }
    }).addTo(areas);
  };
  function setRouteMetrics(next){
    if(routeMetrics&&Object.keys(next).every(key=>next[key]===routeMetrics[key]))return;
    routeMetrics=next;
    for(const {properties:p} of features.features){
      if(p.kind!=='route'||!['secondary-route','route'].includes(p.mode))continue;
      if(data.page.detail&&parallel.has(p.id)&&data.page.active.includes(p.id)){
        p.style.width=next.hike+1;
        p.style.outline={color:atlas.colors.routeCasing,width:2.5};
        continue;
      }
      p.style.width=p.mode==='route'?next.hike:next.drive;
      if(p.style.outline)p.style.outline.width=next.outline;
    }
    // Painting and leader attachment must use exactly the same lane offsets.
    for(const road of roads)road.lanes=driveLanes(road.routes,next.gap);
    renderAreas();
    if(highlighted.length)highlightRoutes(highlighted);
  }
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
  const thumbnailUrl=p=>versionedAsset(`resources/projects/${data.project.id}/${p.thumbnail}`);
  function photoIcon(p,dx,dy,thumbnail,extra){
    const color=p.icon.color||featureById.get(p.trail||p.route)?.properties.color||'#594b38';
    const trim=thumbnail?(thumbnail.diameter/2)/Math.hypot(dx,dy):0;
    const leader=p.connector && (dx||dy)
      ? `<polyline class="leader-hit" points="8,8 ${8+dx},${8+dy}"/>
         <line class="map-leader" x1="${8+dx*trim}" y1="${8+dy*trim}" x2="${8+dx}" y2="${8+dy}" style="--leader-color:${h(p.connector.color||color)};--leader-width:${p.connector.width}px" stroke-linecap="round"/>`
      : '';
    if(thumbnail){
      const {diameter,target}=thumbnail;
      const src=thumbnailUrl(p);
      return L.divIcon({
        className:'drive-dot trail-thumbnail',iconSize:[target,target],iconAnchor:[target/2,target/2],
        html:`<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" color="${h(color)}">${leader}</svg>
          <img src="${h(src)}" alt="" draggable="false" style="width:${diameter}px;height:${diameter}px">
          ${extra?`<span class="photo-count" aria-hidden="true">+${extra}</span>`:''}`
      });
    }
    return L.divIcon({
      className:'drive-dot',iconSize:[22,22],iconAnchor:[11,11],
      html:`<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" color="${h(color)}">${leader}${tripSymbol(p.icon.symbol,p.icon.size)}</svg>${extra?`<b class="event-count" style="background:${h(color)}">${extra+1}</b>`:''}`
    });
  }
  const hasThumbnails=photoFeatures.some(f=>f.properties.display==='thumbnail');
  const anchors=config.chapters.map(c=>projectMax(c.anchor));
  const stops=rankPhotoStops(
    photoFeatures.map(f=>({id:f.properties.id,...projectMax(f.geometry.coordinates)})),
    anchors,
    // Trail thumbnails can fan out from the same GPS point. Let layout
    // decide which fit instead of merging nearby photos into a carousel.
    data.page.detail?0:undefined
  );
  const photoGroups=new Map(stops.map(stop=>[stop.id,stop.ids]));
  const routes=new Map(features.features.filter(f=>f.properties.kind==='route'&&(photoFeatures.length||anchors.length||atlas.dayLabels.length))
    .map(f=>[f.properties.id,f.geometry.coordinates.map(projectMax)]));
  let fittedZoom;
  function layoutInput(){
    const level=map.getZoom();
    const scale=map.getZoomScale(level,zoom.max);
    const origin=map.getPixelOrigin().subtract(map.layerPointToContainerPoint(L.point(0,0)));
    const scaled=({x,y})=>({x:x*scale-origin.x,y:y*scale-origin.y});
    const size=map.getSize();
    const thumbnail=hasThumbnails?trailThumbnail(size.x,size.y):null;
    if(thumbnail)Object.assign(thumbnail,thumbnailFan(level,fittedZoom,zoom.max,responsive.hiking.photoFan));
    const candidates=stops.filter(stop=>{
      const p=featureById.get(stop.id).properties;
      return level>=(p.zoom?.min??0)&&level<=(p.zoom?.max??Infinity);
    }).map((stop,rank)=>{
      const p=featureById.get(stop.id).properties;
      return {id:stop.id,priority:p.priority,route:p.route??p.trail,
        icon:true,photo:true,groupable:p.symbolOnly&&data.page.detail,rank,thumbnail:p.display==='thumbnail'?thumbnail:null,...scaled(stop)};
    });
    // Collision checks only need subpixel accuracy, even on continental tracks.
    const screenPath=path=>L.LineUtil.simplify(path.map(scaled),.6);
    const screenRoads=roads.map(road=>{
      const path=separate?screenPath(road.projected):road.projected.map(scaled);
      return {path,lanes:road.lanes.map(lane=>({...lane,path:offsetLane(path,lane.offset,road.axis)}))};
    });
    return {points:candidates,roads:screenRoads,routes:new Map([...routes].map(([id,path])=>[id,parallel.has(id)?screenPath(path):path.map(scaled)]))};
  }
  function renderPhotos(layout){
    photoLayer.addTo(map);
    const remaining=new Set(photoMarkers.keys());
    if(data.page.detail)photoGroups.clear();
    for(const [id,{anchor,hiddenPhotos=[]}] of layout){
      if(!anchor?.base?.photo)continue;
      const {x,y,base}=anchor;
      const p=featureById.get(id).properties;
      remaining.delete(id);
      const location=map.containerPointToLatLng([x,y]);
      if(hiddenPhotos.length){
        const time=id=>featureById.get(id).properties.capturedAt??'';
        const others=[...hiddenPhotos].sort((a,b)=>time(a).localeCompare(time(b))||a.localeCompare(b));
        photoGroups.set(id,[id,...others]);
      }
      const icon=photoIcon(p,base.x-x,base.y-y,base.thumbnail,hiddenPhotos.length);
      let marker=photoMarkers.get(id);
      if(marker){
        marker.setLatLng(location);
        if(marker.options.icon.options.html!==icon.options.html)marker.setIcon(icon);
      }else{
        marker=L.marker(location,{alt:`Open ${p.title}`,keyboard:true,icon}).addTo(photoLayer);
        marker.on('click',()=>onPhoto(p.id));
        photoMarkers.set(p.id,marker);
      }
      // Leaflet rounds marker positions. Restore the fraction for both the
      // hit box and the leader, which must meet a narrow, subpixel lane.
      const pixel=map.latLngToContainerPoint(location);
      const element=marker.getElement();
      if(hiddenPhotos.length)element.setAttribute('aria-description',(hiddenPhotos.length+1)+' photos');
      else element.removeAttribute('aria-description');
      element.style.translate=`${x-pixel.x}px ${y-pixel.y}px`;
    }
    for(const id of remaining){
      photoLayer.removeLayer(photoMarkers.get(id));
      photoMarkers.delete(id);
    }
    updatePhotoSelection();
    map.fire('photosplaced');
  }
  const journey=L.bounds([]);
  if(fitRoutes)for(const f of features.features){
    if(f.properties.kind==='route')for(const coord of f.geometry.coordinates)journey.extend(map.project(latLng(coord),0));
  }
  let padding={top:90,right:35,bottom:90,left:35};
  const fitOptions=()=>({paddingTopLeft:[padding.left,padding.top],paddingBottomRight:[padding.right,padding.bottom],animate:false});
  function updateBounds() {
    map.setMaxBounds(coverage);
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
  function fit(missingBadges) {
    if(zooming){
      pendingFit=()=>fit(missingBadges);
      return;
    }
    const {x,y}=map.getSize();
    if(x<=padding.left+padding.right||y<=padding.top+padding.bottom)return;
    // The old zoom's bounds would constrain the new center before the fit can take effect.
    map.setMaxBounds([]);
    map.stop();
    if(journey.isValid()){
      const context=L.bounds(map.project(bounds.getNorthWest(),0),map.project(bounds.getSouthEast(),0));
      const {left,right,top,bottom}=padding;
      const frame=routeFrame(journey,context,x-left-right,y-top-bottom);
      const show=(shift,delta)=>{
        const level=Math.min(zoom.max,Math.max(map.getMinZoom(),frame.zoom+delta));
        const offset=L.point((right-left)/2,(bottom-top)/2-shift);
        map.setView(map.unproject(frame.center.add(offset.divideBy(2**level)),0),level,{animate:false});
      };
      show(0,0);
      // Use measured badge boxes, including controls and the story panel.
      // Try vertical slack before sacrificing width. Never retry a user pan.
      let missing=missingBadges?.()??0;
      if(missing){
        const step=Math.min(24,(y-top-bottom)*.09);
        let best=[0,0];
        for(const candidate of [[step,0],[-step,0],[0,-.16],[step,-.16]]){
          show(...candidate);
          const count=missingBadges();
          if(count<missing){best=candidate;missing=count;}
          if(!missing)break;
        }
        if(missing)show(...best);
      }
    }else map.fitBounds(bounds,{...fitOptions(),maxZoom:zoom.max});
    fittedZoom=map.getZoom();
    updateBounds();
  }
  const bounds=L.latLngBounds(config.bounds.map(latLng));
  map.setView(bounds.getCenter(),zoom.min,{animate:false});
  map.on('zoomend',updateBounds);
  const observer=new ResizeObserver(()=>{map.invalidateSize({pan:false});});observer.observe(element);
  return {
    map,layoutInput,renderPhotos,highlightRoutes,setRouteMetrics,fit,updateBounds,
    setPadding(next){
      padding=next;
      // Leaflet clamps getBoundsZoom to the previous minimum. Compute from
      // projected pixels so rotating back can lower the minimum again.
      const size=map.getSize();
      const span=map.project(coverage.getSouthEast(),0).subtract(map.project(coverage.getNorthWest(),0));
      const scale=Math.max((size.x+4)/span.x,(size.y+4)/span.y);
      const step=map.options.zoomSnap;
      const minimum=Math.max(zoom.min,Math.ceil(Math.log2(scale)/step)*step);
      // setMinZoom otherwise queues an animated zoom on the next frame,
      // overwriting the fit calculated for the new viewport.
      if(fitRoutes&&map.getZoom()<minimum)map.setZoom(minimum,{animate:false});
      map.setMinZoom(minimum);
    },
    photoElement(id){return photoMarkers.get(id)?.getElement();},
    thumbnailUrl,
    photoGroup(id){return photoGroups.get(id)||[id];},
    photoCover(id){
      if(photoMarkers.has(id))return id;
      for(const [cover,ids] of photoGroups)if(ids.includes(id))return cover;
    },
    highlightPhotos(ids){
      selectedPhotos=ids;
      updatePhotoSelection();
    },
    destroy(){observer.disconnect();map.remove();}
  };
}
