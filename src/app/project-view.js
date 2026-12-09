import {dateLabel,escapeHTML as h} from './project-loader.js';
import {createMap} from './map-view.js';
import {createMapLabels} from './map-labels.js';
import {createCard} from './card-view.js';
import {renderNotes} from './notes-view.js';
import {renderKeyDates} from './timeline-view.js';

export function renderProject(container,data) {
  const {project,sources,features,timeline,cards,notes}=data;
  const chapters=new Map((data.map.chapters||[]).map(chapter=>[chapter.id,chapter]));
  const byId=new Map(features.features.filter(f=>f.properties.kind==='marker').map(f=>[f.properties.id,f]));
  const events=new Map(timeline.map(event=>[event.id,event]));
  const firstEventByPlace=new Map();
  for(const event of timeline) if(!firstEventByPlace.has(event.marker)) firstEventByPlace.set(event.marker,event);

  document.body.classList.add('project-page');
  container.innerHTML=`<section class="project-canvas" aria-label="${h(project.title)} project canvas">
    <div id="map" class="canvas-map" role="region" tabindex="0" aria-label="Interactive map of ${h(project.title)}"></div>
    <div class="canvas-header"><div class="project-heading"><h1>${h(project.title)}</h1></div>
      <button class="chapter-overview" type="button" hidden><span aria-hidden="true">←</span> Overview</button>
    </div>
    <button id="reset-map" class="leaflet-control-overview" type="button" aria-label="Fit complete project map" title="Fit map"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 4H4v5m11-5h5v5m0 6v5h-5M4 15v5h5"/></svg></button>
    <div class="map-labels" role="group" aria-label="Map chapters"></div>
    <button class="story-peek" type="button" aria-controls="map-notes" aria-expanded="false"><span class="peek-label">The story <b aria-hidden="true">⌃</b></span><strong></strong><span class="peek-excerpt"></span></button>
    <section id="map-notes" class="notes-section" aria-label="The story">
      <div class="note-toolbar"><span>The story</span><div><button type="button" class="note-expand">Full reading</button><button type="button" class="note-collapse" aria-label="Collapse story"><span aria-hidden="true">×</span></button></div></div>
      <div class="note-content">
        <section class="story-place" aria-label="Selected place" tabindex="-1" hidden></section>
        <article class="chapter-note prose" hidden><p class="chapter-period"></p><h2></h2><p class="chapter-summary"></p></article>
        <div class="project-note"></div>
      </div>
    </section>
    <button class="story-reopen" type="button" aria-controls="map-notes">The story <span aria-hidden="true">↗</span></button>
    <span class="map-selection-status" role="status"></span>
  </section>`;
  const root=container.querySelector('.project-canvas');
  const element=root.querySelector('#map');
  const notePanel=root.querySelector('#map-notes');
  const noteContent=root.querySelector('.note-content');
  const placePanel=root.querySelector('.story-place');
  const chapterNote=root.querySelector('.chapter-note');
  const peek=root.querySelector('.story-peek');
  const reopen=root.querySelector('.story-reopen');
  const overviewButton=root.querySelector('.chapter-overview');
  const reset=root.querySelector('#reset-map');
  const expand=root.querySelector('.note-expand');
  const collapse=root.querySelector('.note-collapse');
  const status=root.querySelector('.map-selection-status');
  const notesView=renderNotes(root.querySelector('.project-note'),notes,sources,project.category);
  const fullStory=root.querySelector('.notes-copy');
  const narrativeTitle=fullStory.querySelector('h1,h2')?.textContent?.trim()||project.title;
  const lead=fullStory.querySelector('p')?.textContent?.trim()||project.description||project.subtitle;
  const keyDates=renderKeyDates(timeline,selectEvent);
  if(keyDates) fullStory.after(keyDates);

  let chapter=null;
  let selection=[];
  let activeEvent=null;
  let sheetMode='peek';
  let noteCollapsed=false;
  let layoutMode='';
  let cameraMode='fit';

  const card=createCard(placePanel,()=>{
    const previous=selection[0];
    const isPhoto=byId.get(previous)?.properties.photo;
    showSelection([],null);
    if(!chapter&&chapters.size) {
      cameraMode='fit';
      showLabels();
    }
    writeLocation(true);
    refreshMap();
    if(!chapter&&chapters.size) reset.focus({preventScroll:true});
    else if(isPhoto) element.focus({preventScroll:true});
    else labels.focus('place',previous);
  });
  const map=createMap(element,data,{
    onChapter:selectChapter,
    onPhotos:ids=>selectPlace(ids)
  });
  const labels=createMapLabels(root.querySelector('.map-labels'),map.map,focusRect,(kind,id)=>{
    if(kind==='chapter') selectChapter(id);
    else selectPlace([id]);
  });
  root.querySelector('.leaflet-control-zoom').prepend(reset);

  function focusRect(){
    const bounds=root.getBoundingClientRect();
    const title=root.querySelector('.canvas-header').getBoundingClientRect();
    const header=document.querySelector('.site-header').getBoundingClientRect();
    const panel=notePanel.getBoundingClientRect();
    const preview=peek.getBoundingClientRect();
    const inset=side=>parseFloat(getComputedStyle(root).getPropertyValue('--safe-'+side))||0;
    const top=Math.max(header.bottom,title.bottom)-bounds.top+8;
    const right=layoutMode==='side'&&!noteCollapsed?panel.left-bounds.left-12:bounds.width-Math.max(12,inset('right'));
    let bottom=bounds.height-Math.max(22,inset('bottom'));
    if(layoutMode==='stack'&&sheetMode!=='full') bottom=(sheetMode==='peek'?preview.top:panel.top)-bounds.top-10;
    const obstacles=[root.querySelector('.leaflet-control-zoom'),reopen].filter(el=>el.offsetHeight).map(el=>{
      const box=el.getBoundingClientRect();
      return {left:box.left-bounds.left,top:box.top-bounds.top,right:box.right-bounds.left,bottom:box.bottom-bounds.top};
    });
    return {left:Math.max(12,inset('left')),right,top,bottom,obstacles};
  }

  function refreshMap(){
    if(layoutMode==='stack'&&sheetMode==='full')return;
    const area=focusRect(),width=root.clientWidth,height=root.clientHeight;
    map.setPadding({
      left:area.left+12,top:area.top+14,right:width-area.right+12,bottom:height-area.bottom+12
    });
    root.style.setProperty('--control-right',`${Math.max(10,width-area.right)}px`);
    root.style.setProperty('--control-bottom',`${Math.max(12,height-area.bottom)}px`);
    if(cameraMode==='fit') map.fit();
    else if(cameraMode==='place'&&selection.length) map.focusPlace(selection[0]);
    if(selection.length) map.ensureVisible(selection[0],focusRect());
    labels.place();
  }

  function updateNote(){
    root.dataset.layout=layoutMode;
    root.dataset.note=noteCollapsed&&layoutMode==='side'?'collapsed':sheetMode;
    expand.hidden=layoutMode==='side'||sheetMode==='full';
    collapse.setAttribute('aria-label',layoutMode==='side'?'Collapse The story':'Return to story preview');
    reopen.setAttribute('aria-expanded',String(!noteCollapsed));
  }

  function setSheet(next){
    sheetMode=next;
    noteCollapsed=false;
    updateNote();
    refreshMap();
  }

  function layout(){
    const width=root.clientWidth,height=root.clientHeight;
    const phoneLandscape=height<=500&&matchMedia('(pointer: coarse)').matches;
    layoutMode=width>=768&&!phoneLandscape?'side':'stack';
    map.map.invalidateSize({pan:false});
    updateNote();
    refreshMap();
  }

  function showLabels(){
    const placeIds=chapter?.places || (chapters.size?[]:[...byId.keys()].filter(id=>!byId.get(id).properties.photo));
    const items=chapter||!chapters.size?[]:[...chapters.values()].map(item=>({...item,kind:'chapter',coordinates:item.anchor}));
    const visiblePlaces=new Set(placeIds);
    const selected=byId.get(selection[0]);
    if(selected&&!selected.properties.photo) visiblePlaces.add(selected.properties.id);
    for(const id of visiblePlaces){
      const {properties:p,geometry}=byId.get(id);
      const event=firstEventByPlace.get(id);
      items.push({kind:'place',id,title:p.title,period:p.period||(event?dateLabel(event.date):''),coordinates:geometry.coordinates});
    }
    labels.set(items);
    root.querySelector('.map-labels').setAttribute('aria-label',chapter?'Places in '+chapter.title:'Map chapters');
  }

  function showSelection(ids,event){
    selection=ids;
    activeEvent=event;
    const feature=byId.get(ids[0]);
    const {properties:p} = feature||{};
    const placeTitle=ids.length>1?'Photo gallery':p?.title;
    if(ids.length>1) card.showGallery(ids.map(id=>byId.get(id)),project.id);
    else if(feature) {
      const first=firstEventByPlace.get(p.id);
      card.show(feature,cards[p.id],event,p.period||(first?dateLabel(first.date):''));
    }
    else card.hide();
    labels.select(ids[0]||null);
    map.highlightPhoto(p?.photo?p.id:null);
    const title=chapter?.title||narrativeTitle;
    peek.querySelector('strong').textContent=placeTitle||title;
    peek.querySelector('.peek-excerpt').textContent=placeTitle?title:chapter?.summary||lead;
    overviewButton.hidden=!chapter&&!selection.length;
    reset.hidden=!overviewButton.hidden;
    chapterNote.hidden=!chapter;
    chapterNote.querySelector('h2').textContent=chapter?.title||'';
    chapterNote.querySelector('.chapter-period').textContent=chapter?.period||'';
    chapterNote.querySelector('.chapter-summary').textContent=chapter?.summary||'';
    fullStory.hidden=!!chapter;
    if(keyDates) keyDates.hidden=!!chapter;
    noteContent.scrollTop=0;
    status.textContent=placeTitle||chapter?.title||'Project overview';
  }

  function applyView(next,ids=[],event=null){
    chapter=next;
    cameraMode=ids.length&&!next?'place':'fit';
    sheetMode=layoutMode==='stack'&&ids.length?'half':'peek';
    noteCollapsed=false;
    map.setChapter(chapter);
    showSelection(ids,event);
    showLabels();
    updateNote();
    refreshMap();
  }

  function writeLocation(replace=false){
    const params=new URLSearchParams();
    if(activeEvent) params.set('event',activeEvent.id);
    else {
      if(chapter) params.set('chapter',chapter.id);
      if(selection.length===1) params.set('place',selection[0]);
    }
    const fragment=params.toString();
    const hash=fragment?'#'+fragment:'';
    if(hash!==location.hash) history[replace?'replaceState':'pushState'](null,'',location.pathname+location.search+hash);
  }

  function selectChapter(id){
    const next=chapters.get(id);
    if(!next)return;
    applyView(next);
    writeLocation();
    overviewButton.focus({preventScroll:true});
  }

  function selectPlace(ids){
    if(ids.length===0||!ids.every(id=>byId.has(id)))return;
    const shouldRefit=layoutMode==='stack'&&sheetMode!=='half'&&!byId.get(ids[0]).properties.photo;
    showSelection(ids,null);
    if(layoutMode==='stack') sheetMode='half';
    noteCollapsed=false;
    if(!shouldRefit) cameraMode='free';
    updateNote();
    refreshMap();
    writeLocation();
  }

  function selectEvent(id,{write=true}={}){
    const event=events.get(id);
    if(!event)return false;
    const next=[...chapters.values()].find(item=>item.features.includes(event.route))
      || [...chapters.values()].find(item=>item.places.includes(event.marker));
    applyView(next||null,[event.marker],event);
    if(write){
      writeLocation();
      placePanel.focus({preventScroll:true});
    }
    return true;
  }

  function overview(){
    const previous=chapter;
    applyView(null);
    writeLocation();
    if(previous) labels.focus('chapter',previous.id);
    else reset.focus({preventScroll:true});
  }

  function openNoteAt(hash){
    setSheet(layoutMode==='stack'?'full':'peek');
    requestAnimationFrame(()=>{
      if(hash!=='map-notes') notePanel.querySelector(`#${CSS.escape(hash)}`)?.scrollIntoView({block:'start',behavior:'instant'});
    });
  }

  function readLocation(){
    const hash=location.hash.slice(1);
    if(hash==='map-notes'||hash.startsWith('section-')||hash.startsWith('reference-')){
      applyView(null);
      openNoteAt(hash);
      return;
    }
    const params=new URLSearchParams(hash);
    if(selectEvent(params.get('event'),{write:false}))return;
    const next=chapters.get(params.get('chapter'))||null;
    const id=params.get('place');
    applyView(next,byId.has(id)?[id]:[]);
  }

  peek.onclick=()=>{setSheet('half');expand.focus({preventScroll:true});};
  reopen.onclick=()=>{setSheet('peek');collapse.focus({preventScroll:true});};
  expand.onclick=()=>{setSheet('full');collapse.focus({preventScroll:true});};
  collapse.onclick=()=>{
    if(layoutMode==='stack') setSheet('peek');
    else {noteCollapsed=true;updateNote();refreshMap();}
    (layoutMode==='stack'?peek:reopen).focus({preventScroll:true});
  };
  reset.onclick=overview;
  overviewButton.onclick=overview;
  map.map.on('dragstart',()=>{cameraMode='free';});
  element.addEventListener('wheel',()=>{cameraMode='free';},{passive:true});
  element.addEventListener('pointerdown',()=>{cameraMode='free';});
  let touchY=null;
  for(const target of [peek,root.querySelector('.note-toolbar')]){
    target.addEventListener('touchstart',event=>{touchY=event.touches[0]?.clientY??null;},{passive:true});
    target.addEventListener('touchcancel',()=>{touchY=null;});
    target.addEventListener('touchend',event=>{
      if(layoutMode!=='stack'||touchY===null)return;
      const delta=touchY-(event.changedTouches[0]?.clientY??touchY);
      touchY=null;
      if(delta>55) {event.preventDefault();setSheet(sheetMode==='peek'?'half':'full');}
      else if(delta< -55) {event.preventDefault();setSheet('peek');}
    });
  }
  const resize=new ResizeObserver(layout);
  resize.observe(root);
  layout();
  readLocation();
  window.addEventListener('hashchange',readLocation);
  return {destroy(){
    window.removeEventListener('hashchange',readLocation);
    resize.disconnect();
    labels.destroy();
    notesView.destroy();
    map.destroy();
    document.body.classList.remove('project-page');
  }};
}
