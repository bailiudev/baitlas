import {escapeHTML as h} from './project-loader.js';
import {createMap} from './map-view.js';
import {createTimeline} from './timeline-view.js';
import {createCard} from './card-view.js';
import {renderNotes} from './notes-view.js';
export function renderProject(container,data,collection='read',initialEvent) {
  const {project,sources,map:mapConfig,features,timeline,cards,notes}=data;
  const hike=collection==='hike';
  const layout=mapConfig.layout;
  const atlasStyle=layout?` style="--atlas-max-width:${layout.maxWidth}px;--map-aspect:${layout.aspectRatio}"`:"";
  const hasRegions=features.features.some(f=>f.properties.kind==='region');
  container.innerHTML=`<a class="back-link" href="${collection}/">← All ${collection==='hike'?'routes':'stories'}</a><section class="project-heading"><div><p class="eyebrow"><span class="tiny-line"></span> ${h(collection.toUpperCase())} COLLECTION</p><h1>${h(project.title)}</h1><p class="project-subtitle">${h(project.subtitle)}</p></div><div class="project-meta"><span class="period">${h(project.period)}</span><span>${hike?`${timeline.length} trails <span class="meta-dot">·</span> ${mapConfig.photoCount||features.features.filter(f=>f.properties.photo).length} photos`:`${timeline.length} moments <span class="meta-dot">·</span> ${features.features.filter(f=>f.properties.kind==='marker').length} places`}</span></div></section>
  <section class="atlas${layout?' atlas--sized':''}"${atlasStyle} aria-label="Interactive ${hike?'hike':'expedition'} atlas"><div class="map-column"><div class="map-toolbar"><div><span class="live-dot"></span><span>${hike?'EXPLORE THE HIKES':'EXPLORE THE JOURNEY'}</span></div><button id="reset-map" class="text-button">↖ ${hike?'Full park':'Full expedition'}</button></div><div class="map-frame"><div id="map" tabindex="0" role="region" aria-label="${hike?'Hike':'Expedition'} map. Use plus and minus to zoom, arrow keys to pan, or choose a timeline event."></div><div class="map-caption"><span>${h(mapConfig.caption||project.title)}</span><small>${h(mapConfig.period||project.period)}</small></div><div class="compass" aria-hidden="true">N<span>↑</span></div><aside id="place-card" class="place-card" aria-label="Place details" aria-live="polite" hidden></aside></div><div class="map-bottom"><div class="legend" aria-label="Route legend">${features.features.filter(f=>f.properties.kind==='route').sort((a,b)=>(a.properties.legend_order??Infinity)-(b.properties.legend_order??Infinity)).map(({properties:p})=>`<span><i style="--swatch:${h(p.color)}"${p.mode==='drive'?' class="drive-legend"':''}></i>${h(p.legend_label||p.title)}</span>`).join('')}</div><div class="layer-controls" aria-label="Map layers"><label><input type="checkbox" data-layer="routes" checked> Routes</label><label><input type="checkbox" data-layer="markers" checked> Places</label>${hike?'<label><input type="checkbox" data-layer="photos" checked> Photos</label>':''}${hasRegions?`<label><input type="checkbox" data-layer="regions"${mapConfig.regionDefaultVisible?' checked':''}> Park region</label>`:''}</div></div><p class="map-disclaimer">${h(mapConfig.disclaimer||'')} <a href="${h(location.pathname+location.search)}#map-notes" id="map-notes-link">About this map ↗</a></p></div>
  </section><section class="timeline-panel" aria-label="${hike?'Hike':'Expedition'} timeline"><div class="timeline-header"><div><p class="eyebrow">${hike?'FOLLOW THE TRAILS':'FOLLOW THE STORY'}</p><h2>${hike?'The recorded hikes.':'The journey, moment by moment.'}</h2><p class="timeline-hint">${hike?'Select a trail to see its full route. Zoom in for photos.':'Select a moment to locate it on the map.'}</p></div><span class="event-count">${String(timeline.length).padStart(2,'0')}</span></div><div class="timeline-scroll"><ol id="timeline" class="timeline"></ol></div><div class="timeline-navigation"><span id="event-progress" aria-live="polite">${hike?'Choose a trail to begin':'Choose a moment to begin'}</span><button class="text-button" id="view-selected-map" hidden>View on map ↑</button><div><button id="previous-event" aria-label="Previous event" disabled>←</button><button id="next-event" aria-label="Next event">→</button></div></div></section>
  <section id="map-notes" class="notes-section" aria-label="${hike?'Hike':'Expedition'} notes"></section>`;
  let selected=-1;
  const card=createCard(container.querySelector('#place-card'));
  const byId=new Map(features.features.filter(f=>f.properties.kind==='marker').map(f=>[f.properties.id,f]));
  let currentPhotos=null;
  const map=createMap(container.querySelector('#map'),data,selection=>{
    const ids=Array.isArray(selection)?selection:[selection];
    const photos=ids.map(id=>byId.get(id));
    if(photos.every(feature=>feature?.properties.photo)){
      currentPhotos=ids;map.select(ids[0],false);
      if(photos.length>1)card.showGallery(photos,project.id);
      else card.show(photos[0],cards[ids[0]]);
    } else select(timeline.find(e=>e.marker===selection)?.id);
  });
  map.map.on('zoomend',()=>{if(currentPhotos?.some(id=>!map.photoVisible(id))){currentPhotos=null;card.close();}});
  const timelineView=createTimeline(container.querySelector('#timeline'),timeline,select);
  function select(id) {
    const index=timeline.findIndex(e=>e.id===id);if(index<0)return;
    selected=index;currentPhotos=null;const event=timeline[index],feature=byId.get(event.marker);
    map.select(event.marker,!event.route);if(event.route)map.focusRoute(event.route);timelineView.select(event.id);card.show(feature,cards[feature.properties.id],event);
    container.querySelector('#event-progress').textContent=`${hike?'Trail':'Moment'} ${index+1} of ${timeline.length}`;
    container.querySelector('#previous-event').disabled=index===0;
    container.querySelector('#next-event').disabled=index===timeline.length-1;
    container.querySelector('#view-selected-map').hidden=false;
    history.replaceState(null,'',`${location.pathname}${location.search}#event=${encodeURIComponent(event.id)}`);
  }
  container.querySelector('#view-selected-map').onclick=()=>container.querySelector('.map-frame').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});
  container.querySelector('#previous-event').onclick=()=>select(timeline[Math.max(0,selected-1)].id);
  container.querySelector('#next-event').onclick=()=>select(timeline[Math.min(timeline.length-1,selected+1)].id);
  container.querySelector('#reset-map').onclick=()=>{currentPhotos=null;map.fit();card.close();};
  container.querySelectorAll('[data-layer]').forEach(input=>input.addEventListener('change',()=>{map.toggle(input.dataset.layer,input.checked);if(input.dataset.layer==='photos'&&!input.checked&&currentPhotos){currentPhotos=null;card.close();}}));
  container.querySelector('#map-notes-link').onclick=e=>{e.preventDefault();history.replaceState(null,'',e.currentTarget.href);container.querySelector('#map-notes').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});};
  const notesView=renderNotes(container.querySelector('#map-notes'),notes,sources,collection);
  if(initialEvent)select(initialEvent);
  return {destroy(){map.destroy();notesView.destroy();}};
}
