import L from 'leaflet';
import {escapeHTML,versionedAsset} from './project-loader.js';
import {mapMetrics} from './responsive.js';
import responsive from '../../data/shared/layout/responsive.yaml';

// A quadratic baseline in em units follows the general bend without making
// letter spacing depend on the map zoom or every small turn of the river.
function labelMarkup(label,index){
  const {text,curve}=label;
  if(curve===undefined)return escapeHTML(text).replaceAll('\n','<br>');
  const id='river-name-'+index;
  return `<svg width="12em" height="2em" viewBox="0 0 120 20">
    <defs><path id="${id}" d="M0 ${13-curve*10} Q60 ${13+curve*10} 120 ${13-curve*10}"/></defs>
    <text text-anchor="middle"><textPath href="#${id}" startOffset="50%">${escapeHTML(text)}</textPath></text>
  </svg>`;
}

function riverOverlay(map, wash, bounds, colors){
  const pane=map.createPane('atlas-river');
  pane.style.zIndex='205';
  pane.style.pointerEvents='none';
  const svg=L.SVG.create('svg');
  svg.setAttribute('viewBox',`0 0 ${wash.width} ${wash.height}`);
  svg.setAttribute('preserveAspectRatio','none');
  for(const key of ['fill','line']){
    const path=L.SVG.create('path');
    path.setAttribute('d',wash[key]);
    path.setAttribute('fill',key==='fill'?colors.riverWash:'none');
    if(key==='line'){
      path.setAttribute('stroke',colors.riverEdge);
      path.setAttribute('stroke-width','2.65');
      path.setAttribute('stroke-linejoin','round');
      path.setAttribute('stroke-linecap','round');
    }
    svg.append(path);
  }
  return L.svgOverlay(svg,bounds,{pane:'atlas-river',interactive:false});
}

export function addAtlas(map,data,renderer){
  const {bounds:[west,south,east,north],colors,labels,grid}=data.map.atlas;
  const pane=map.createPane('atlas-relief');
  pane.style.zIndex='190';
  pane.style.pointerEvents='none';
  const [w,s,e,n]=data.map.atlas.region;
  const background=L.imageOverlay(versionedAsset(`resources/projects/${data.project.id}/maps/atlas/region.webp`),
    [[s,w],[n,e]],{pane:'atlas-relief',alt:'',className:'atlas-region'});
  // Avoid requesting regional relief on trail pages that fit inside the core.
  const core=L.latLngBounds([south,west],[north,east]).pad(-.065);
  function updateBackground(){
    if(!map.hasLayer(background)&&!core.contains(map.getBounds()))background.addTo(map).bringToBack();
  }
  // The initial setView is a placeholder until the story has been measured.
  // Coalesce it with the first fit before requesting an extra image.
  let frame;
  map.on('moveend',()=>{
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(updateBackground);
  });
  map.on('unload',()=>cancelAnimationFrame(frame));
  const tiles=map.createPane('atlas-tiles');
  tiles.style.zIndex='191';
  tiles.style.pointerEvents='none';
  const images={};
  function terrainLayer(file,bounds,className){
    return L.imageOverlay(
      versionedAsset(`resources/projects/${data.project.id}/maps/atlas/${file}`),
      bounds,{pane:file.startsWith('tiles/')?'atlas-tiles':'atlas-relief',alt:'',className});
  }
  const contours=terrainLayer('contours-detail.webp',[[south,west],[north,east]],'atlas-contours');
  const active=new Map();
  const cells=[];
  // Sparse Web Mercator tiles refine the overview only where data exists.
  const levels=data.map.atlas.tiles;
  if(levels)for(const [z,x,y] of levels){
    const corner=(x,y)=>map.unproject([x*256,y*256],z);
    cells.push({z,id:`tiles/${z}-${x}-${y}`,bounds:L.latLngBounds(corner(x,y),corner(x+1,y+1))});
  }
  let coverage;
  if(grid){
    const {bounds:[left,bottom,right,top],cols,rows}=grid;
    coverage=L.latLngBounds([bottom,left],[top,right]);
    // Interpolate in projected space so neighbours share exactly the same edges.
    const origin=map.project(coverage.getNorthWest(),0);
    const delta=map.project(coverage.getSouthEast(),0).subtract(origin);
    const corner=(x,y)=>map.unproject(origin.add([delta.x*x/cols,delta.y*y/rows]),0);
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
      const bounds=L.latLngBounds(corner(x,y),corner(x+1,y+1));
      const edges=[x===0,x===cols-1,y===0,y===rows-1];
      cells.push({bounds,id:`tiles/${x}-${y}`,edges});
    }
  }
  function loadTile({id,bounds,edges}){
    const layers=[
      terrainLayer(id+'.webp',bounds,'atlas-tile'),
      terrainLayer(id+'-facets.svg',bounds,'atlas-facets'),
      terrainLayer(id+'-contours.svg',bounds,'atlas-contours')
    ];
    // Leave the overview visible until the entire tile can be revealed together.
    let pending=layers.length;
    for(const layer of layers){
      layer.once('load',()=>{
        if(--pending===0)for(const item of layers)item.getElement().style.visibility='';
      }).addTo(map);
      const style=layer.getElement().style;
      style.visibility='hidden';
      if(edges.some(Boolean)){
        const [l,r,t,b]=edges.map(edge=>edge?'15%':'0%');
        style.maskImage=`linear-gradient(to right,transparent,black ${l},black calc(100% - ${r}),transparent),
          linear-gradient(to bottom,transparent,black ${t},black calc(100% - ${b}),transparent)`;
        style.maskComposite='intersect';
      }
    }
    active.set(id,layers);
    return layers;
  }
  function updateTerrain(){
    const zoom=map.getZoom();
    if(levels){
      const view=map.getBounds();
      for(const {id,bounds,z} of cells){
        if(zoom>=z-1&&bounds.overlaps(view)){
          if(!active.has(id))active.set(id,terrainLayer(id+'.webp',bounds,'atlas-tile').setZIndex(z).addTo(map));
        }else if(active.has(id)){
          active.get(id).remove();
          active.delete(id);
        }
      }
      return;
    }
    // Interpolate between half-zoom stops, including quarter steps and pinch zoom.
    const stops=[0,.15,.4,.7,1];
    const position=Math.max(0,Math.min(4,(zoom-11.5)*2));
    const i=Math.min(3,Math.floor(position));
    const opacity=stops[i]+(position-i)*(stops[i+1]-stops[i]);
    const view=map.getBounds();
    const covered=zoom>=12 && coverage?.pad(-.02).contains(view);
    if(opacity && !covered)contours.setOpacity(opacity).addTo(map).bringToFront();
    else contours.remove();
    for(const cell of cells){
      const layers=active.get(cell.id);
      if(zoom>=12 && cell.bounds.overlaps(view)){
        const [,,lines]=layers??loadTile(cell);
        lines.setOpacity(opacity);
      }else if(layers){
        for(const layer of layers)layer.remove();
        active.delete(cell.id);
      }
    }
  }
  map.on('moveend',updateTerrain);
  function relief(){
    const level=!levels&&map.getZoom()>=11?'detail':'overview';
    images[level]??=L.imageOverlay(versionedAsset(`resources/projects/${data.project.id}/maps/atlas/${level}.webp`),
      [[south,west],[north,east]],{pane:'atlas-relief',alt:'',className:'atlas-core'});
    images[level].addTo(map).bringToFront();
  }
  const linework={};
  for(const kind of ['road','trail','river','regionalRiver','context','approach']){
    linework[kind]=L.geoJSON(data.basemap,{
      renderer,interactive:false,filter:f=>f.properties.kind===kind
    }).addTo(map);
  }
  const homelands=L.geoJSON(data.basemap,{renderer,interactive:false,filter:f=>f.properties.kind==='homeland',
    style:{color:colors.boundary,dashArray:'3 5',opacity:.5,fill:false}}).addTo(map);
  const wash=data.basemap.riverWash;
  const river=wash && riverOverlay(map,wash,[[south,west],[north,east]],colors);
  const names=labels.map((label,index)=>{
    const {id,elevationFt,priority=2,point:[lon,lat],text,short,kind,angle=0,color,icon,tolerance=0,compact}=label;
    const locator=icon?`<i class="locator ${escapeHTML(icon.symbol)}" style="color:${color||colors.baseLabel}"></i>`:'';
    const height=elevationFt===undefined?'':`<small>${elevationFt.toLocaleString('en-US')} ft</small>`;
    const variant=short?`data-full="${escapeHTML(text)}" data-short="${escapeHTML(short)}"`:'';
    function nameIcon(rotation,curve,direction){
      const axis=kind==='river'?`data-direction="${direction??rotation}"`:'';
      return L.divIcon({className:'atlas-label '+kind+(label.size?' sized':''),iconSize:[170,32],
        html:`${locator}<span data-lat="${lat}" data-lon="${lon}" data-id="${escapeHTML(id??text)}" data-priority="${priority}" data-rank="${-(elevationFt??0)}" data-tolerance="${tolerance}"
          ${variant} ${axis} style="${label.size?`--label-size:${label.size}px;`:''}transform:rotate(${rotation}deg);color:${color||colors.baseLabel}">${labelMarkup({text,curve},index)}${height}</span>`});
    }
    const regular=nameIcon(angle,label.curve);
    const small=compact&&nameIcon(compact.rotation,compact.curve,compact.direction);
    const marker=L.marker([lat,lon],{interactive:false,keyboard:false,pane:'shadowPane',icon:regular});
    return {marker,regular,small};
  });
  function drawRegionalLinework(){
    const {x,y}=map.getSize();
    const {shortEdge,linework:widths}=responsive.regional;
    const weights=mapMetrics(x,y,shortEdge,widths);
    const detail=2.65*2**(map.getZoom()-10.5);
    const weight=Math.min(10,Math.max(weights.river,detail));
    linework.regionalRiver.setStyle({color:colors.riverEdge,weight,opacity:.95});
    homelands.setStyle({weight:weights.homeland});
  }
  function draw(){
    if(!data.page?.detail)relief();
    updateTerrain();
    const zoom=map.getZoom();
    linework.context.setStyle({color:colors.road,weight:zoom < 11 ? .65:1.3,opacity:zoom < 11 ? 0:.32});
    linework.road.setStyle({color:colors.road,weight:zoom < 11 ? .85:1.6,opacity:zoom < 11 ? .44:.65});
    linework.approach.setStyle({color:colors.road,weight:zoom < 11 ? .85:1.6,opacity:zoom < 11 ? .572:.65});
    linework.trail.setStyle({color:colors.trail,weight:1.4,opacity:zoom < 11 ? 0:.76,dashArray:'3 4'});
    // Crossfade to the detailed hydrography before the wash obscures trails.
    const overview=river ? Math.min(1,Math.max(0,12-zoom)) : 0;
    if(overview) river.setOpacity(overview).addTo(map);
    else river?.remove();
    drawRegionalLinework();
    linework.river.setStyle({color:river?colors.riverEdge:colors.river,
      weight:Math.min(10,Math.max(2.5,zoom-6)),opacity:.92*(1-overview)});
    drawNames();
  }
  function drawNames(){
    // Keep offscreen local names out of the DOM and collision measurements.
    const zoom=map.getZoom(),bounds=map.getBounds().pad(.25);
    names.forEach(({marker,regular,small},i)=>{
      const {min=0,max=18,compact}=labels[i];
      const icon=small&&zoom<compact.belowZoom?small:regular;
      if(marker.options.icon!==icon)marker.setIcon(icon);
      if(zoom>=min&&zoom<=max&&(labels[i].priority!==3||bounds.contains(marker.getLatLng())))marker.addTo(map);
      else marker.remove();
    });
  }
  // The placeholder zoom on trail pages would request an unused overview.
  if(data.page?.detail){
    let reliefFrame;
    function scheduleRelief(){
      cancelAnimationFrame(reliefFrame);
      reliefFrame=requestAnimationFrame(()=>{relief();updateTerrain();});
    }
    map.on('zoomend',scheduleRelief);
    map.whenReady(scheduleRelief);
    map.on('unload',()=>cancelAnimationFrame(reliefFrame));
  }
  map.on('moveend resize',drawNames);
  map.on('resize',drawRegionalLinework);
  map.on('zoomend',draw);
  map.whenReady(draw);
}
