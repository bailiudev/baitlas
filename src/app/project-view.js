import {escapeHTML as h} from './project-loader.js';
import {createMap} from './map-view.js';
import {createTimeline} from './timeline-view.js';
import {createCard,createCards} from './card-view.js';
import {renderNotes} from './notes-view.js';

export function renderProject(container,data,collection='read',initialEvent) {
  const {project,sources,map:config,features,timeline,cards,notes}=data;
  document.body.classList.add('project-page');
  const markerFeatures=features.features.filter(f=>f.properties.kind==='marker');
  const hasRegions=features.features.some(f=>f.properties.kind==='region');
  const noteSource=document.createElement('div');noteSource.innerHTML=notes;
  const narrativeTitle=noteSource.querySelector('h1,h2')?.textContent?.trim()||project.title;
  const lead=noteSource.querySelector('p')?.textContent?.trim()||project.description||project.subtitle;
  const routeFeatures=features.features.filter(f=>f.properties.kind==='route').sort((a,b)=>(a.properties.legend_order??Infinity)-(b.properties.legend_order??Infinity));
  container.innerHTML=`<section class="project-canvas" aria-label="${h(project.title)} project canvas">
    <div id="map" class="canvas-map" role="region" tabindex="0" aria-label="Interactive map of ${h(project.title)}"></div>
    <div class="canvas-header"><a class="back-link" href="${collection}/">← All ${collection==='hike'?'routes':'stories'}</a><div class="project-heading"><h1>${h(project.title)}</h1><span>${h(project.period||'')}<span class="subtitle-separator"> · </span>${h(project.subtitle||'')}</span></div></div>
    <div class="canvas-controls"><button id="reset-map" type="button" aria-label="Fit complete project map and clear selected moment">Fit / Overview</button><details class="layer-menu"><summary>Map layers</summary><div class="layer-controls" aria-label="Map layers"><label><input type="checkbox" data-layer="routes" checked> Routes</label><label><input type="checkbox" data-layer="markers" checked> Places</label>${collection==='hike'?'<label><input type="checkbox" data-layer="photos" checked> Photos</label>':''}${hasRegions?'<label><input type="checkbox" data-layer="regions" checked> Regions</label>':''}</div></details></div>
    <div id="info-cards" class="info-cards" aria-label="Map information cards"></div>
    <aside id="place-card" class="place-card" aria-label="Photo details" hidden></aside>
    <div class="canvas-legend" aria-label="Route legend">${routeFeatures.map(({properties:p})=>`<span><i style="--swatch:${h(p.color)}"${p.mode==='drive'?' class="drive-legend"':''}></i>${h(p.legend_label||p.title)}</span>`).join('')}</div>
    <button class="story-peek" type="button" aria-label="Open The story: ${h(narrativeTitle)}"><span class="peek-label">The story <b aria-hidden="true">⌃</b></span><strong>${h(narrativeTitle)}</strong><span class="peek-excerpt">${h(lead)}</span></button>
    <section id="map-notes" class="notes-section" aria-label="The story"><div class="note-toolbar"><span>The story</span><div><button type="button" class="note-expand" aria-label="Expand story to full reading">Expand</button><button type="button" class="note-collapse" aria-label="Collapse story">${'×'}</button></div></div><div class="note-content"></div></section>
    <button class="story-reopen" type="button">The story <span aria-hidden="true">↗</span></button>
    <div class="timeline-panel" aria-label="Project timeline"><div class="timeline-scroll"><ol id="timeline" class="timeline"></ol></div></div>
    <p class="map-disclaimer">${h(config.disclaimer||'')}</p>
  </section>`;
  const root=container.querySelector('.project-canvas');
  const notePanel=root.querySelector('#map-notes');
  const peek=root.querySelector('.story-peek');
  const timelinePanel=root.querySelector('.timeline-panel');
  const byId=new Map(markerFeatures.map(f=>[f.properties.id,f]));
  let selectedMomentId=null;
  let cameraMode='overview';
  let noteCollapsed=false;
  let sheetMode='peek';
  let layoutMode='';
  let currentPhotos=null;
  const photoCard=createCard(root.querySelector('#place-card'));
  let cardsView;
  const map=createMap(root.querySelector('#map'),data,selection=>{
    const ids=Array.isArray(selection)?selection:[selection];
    const photos=ids.map(id=>byId.get(id));
    if(photos.length&&photos.every(f=>f?.properties.photo)){
      currentPhotos=ids;map.highlight(ids[0]);
      if(photos.length>1)photoCard.showGallery(photos,project.id);
      else photoCard.show(photos[0],cards[ids[0]]);
    } else if(byId.has(selection)){
      photoCard.close();currentPhotos=null;map.highlight(selection);cardsView.open(selection);
    }
  });
  map.map.on('zoomend',()=>{if(currentPhotos?.some(id=>!map.photoVisible(id))){currentPhotos=null;photoCard.close();}});
  const timelineView=createTimeline(root.querySelector('#timeline'),timeline,selectMoment);
  const notesView=renderNotes(root.querySelector('.note-content'),notes,sources,collection);
  function focusRect(){
    const r=root.getBoundingClientRect();
    const header=document.querySelector('.site-header').getBoundingClientRect();
    const title=root.querySelector('.canvas-header').getBoundingClientRect();
    const timeline=timelinePanel.getBoundingClientRect();
    const side=layoutMode==='side'&&!noteCollapsed;
    const note=notePanel.getBoundingClientRect();
    const preview=peek.getBoundingClientRect();
    return {left:Math.max(24,parseFloat(getComputedStyle(root).getPropertyValue('--safe-left'))||24),top:Math.max(header.bottom,title.bottom)-r.top+18,right:(side?note.left-r.left-16:r.width-25),bottom:(layoutMode==='stack'&&sheetMode==='peek'&&!noteCollapsed?preview.top-r.top-12:timeline.top-r.top-12)};
  }
  function updatePadding(){
    const area=focusRect(),w=root.clientWidth,h=root.clientHeight;
    map.setPadding({left:Math.max(12,area.left),top:Math.max(12,area.top),right:Math.max(12,w-area.right),bottom:Math.max(12,h-area.bottom)});
    root.style.setProperty('--control-right',`${Math.max(12,w-area.right)}px`);
    root.style.setProperty('--control-bottom',`${Math.max(12,h-area.bottom)}px`);
    cardsView?.place();
  }
  function updateNote(){
    root.dataset.layout=layoutMode;
    root.dataset.note=noteCollapsed?'collapsed':sheetMode;
    root.querySelector('.note-expand').hidden=layoutMode==='side'||sheetMode==='full';
    root.querySelector('.note-expand').textContent=sheetMode==='half'?'Full reading':'Expand';
    root.querySelector('.note-collapse').setAttribute('aria-label',layoutMode==='side'?'Collapse The story':'Return to story preview');
    updatePadding();
    if(cameraMode==='overview'&&!selectedMomentId)map.fit();
    else if(cameraMode==='focus'&&selectedMomentId){
      const event=timeline.find(e=>e.id===selectedMomentId);
      if(event)map.ensureVisible(event.marker,focusRect());
    }
  }
  function layout(){
    const w=root.clientWidth,h=root.clientHeight;
    const next=w>=760&&((w>h&&h<=500)||w>=768)?'side':'stack';
    if(next!==layoutMode){layoutMode=next;if(next==='stack'&&sheetMode!=='full'&&sheetMode!=='half')sheetMode='peek';}
    map.map.invalidateSize({pan:false});
    updateNote();
  }
  function selectMoment(id){
    if(selectedMomentId===id){overview();return;}
    const event=timeline.find(e=>e.id===id);if(!event)return;
    selectedMomentId=id;cameraMode='focus';currentPhotos=null;photoCard.close();
    timelineView.select(id);map.focus(event.marker,event.route);
    history.replaceState(null,'',`${location.pathname}${location.search}#event=${encodeURIComponent(id)}`);
  }
  function overview(){
    selectedMomentId=null;cameraMode='overview';currentPhotos=null;photoCard.close();
    timelineView.select(null);map.highlight(null);map.fit();
    history.replaceState(null,'',`${location.pathname}${location.search}`);
  }
  function setSheet(next){sheetMode=next;noteCollapsed=false;updateNote();}
  peek.onclick=()=>setSheet('half');
  root.querySelector('.story-reopen').onclick=()=>{noteCollapsed=false;sheetMode='peek';updateNote();};
  root.querySelector('.note-expand').onclick=()=>setSheet(sheetMode==='half'?'full':'half');
  root.querySelector('.note-collapse').onclick=()=>{if(layoutMode==='side'){noteCollapsed=true;}else sheetMode='peek';updateNote();};
  root.querySelector('#reset-map').onclick=overview;
  root.querySelectorAll('[data-layer]').forEach(input=>input.addEventListener('change',()=>{map.toggle(input.dataset.layer,input.checked);if(input.dataset.layer==='photos'&&!input.checked&&currentPhotos){currentPhotos=null;photoCard.close();}}));
  map.map.on('dragstart',()=>{cameraMode='free';});
  root.querySelector('#map').addEventListener('wheel',()=>{cameraMode='free';},{passive:true});
  let touchY=null;
  for(const target of [peek,notePanel]){
    target.addEventListener('touchstart',e=>{touchY=e.touches[0]?.clientY??null;},{passive:true});
    target.addEventListener('touchend',e=>{
      if(layoutMode!=='stack'||touchY===null)return;
      const delta=touchY-(e.changedTouches[0]?.clientY??touchY);touchY=null;
      if(delta>55)setSheet(sheetMode==='peek'?'half':'full');
      else if(delta< -55)setSheet('peek');
    },{passive:true});
  }
  cardsView=createCards(root.querySelector('#info-cards'),markerFeatures,cards,map.map,focusRect);
  const resize=new ResizeObserver(layout);resize.observe(root);
  layout();
  if(initialEvent)selectMoment(initialEvent);
  function openNoteAt(hash){
    noteCollapsed=false;if(layoutMode==='stack')sheetMode='full';updateNote();
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(hash!=='map-notes')notePanel.querySelector(`#${CSS.escape(hash)}`)?.scrollIntoView({block:'start',behavior:'instant'});
    }));
  }
  const onHashChange=()=>{
    const hash=decodeURIComponent(location.hash.slice(1));
    if(hash.startsWith('event='))selectMoment(hash.slice(6));
    else if(hash==='map-notes'||hash.startsWith('section-')||hash.startsWith('reference-'))openNoteAt(hash);
  };
  window.addEventListener('hashchange',onHashChange);
  return {openNoteAt,destroy(){window.removeEventListener('hashchange',onHashChange);resize.disconnect();cardsView.destroy();notesView.destroy();map.destroy();document.body.classList.remove('project-page');}};
}
