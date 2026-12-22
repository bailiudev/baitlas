import {dateLabel,escapeHTML as h} from './project-loader.js';
import {createMap} from './map-view.js';
import {createMapLabels} from './map-labels.js';
import {createCard} from './card-view.js';
import {chapterEntries,createChapterEvents} from './chapter-events.js';
import {renderNotes} from './notes-view.js';
import {renderKeyDates} from './timeline-view.js';

export function renderProject(container,data) {
  const {project,sources,features,timeline,cards,notes}=data;
  const chapters=new Map((data.map.chapters||[]).map(chapter=>[chapter.id,chapter]));
  const byId=new Map(features.features.filter(f=>f.properties.kind==='marker').map(f=>[f.properties.id,f]));
  const areaColors=new Map(features.features.filter(f=>['route','region'].includes(f.properties.kind)).map(f=>[f.properties.id,f.properties.color]));
  const events=new Map(timeline.map(event=>[event.id,event]));
  const firstEventByPlace=new Map();
  for(const event of timeline) if(!firstEventByPlace.has(event.marker)) firstEventByPlace.set(event.marker,event);
  const overviewPath=location.pathname+location.search;

  document.body.classList.add('project-page');
  container.innerHTML=`<section class="project-canvas" aria-label="${h(project.title)} project canvas">
    <div id="map" class="canvas-map" role="region" tabindex="0" aria-label="Interactive map of ${h(project.title)}"></div>
    <div class="canvas-header"><div class="project-heading"><h1>${h(project.title)}</h1></div></div>
    <button id="reset-map" class="leaflet-control-overview" type="button" aria-label="Fit complete project map" title="Fit map"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 4H4v5m11-5h5v5m0 6v5h-5M4 15v5h5"/></svg></button>
    <div class="map-labels" role="group" aria-label="Map chapters"></div>
    <section id="map-notes" class="notes-section" aria-label="The story">
      <div class="note-toolbar">
        <span class="note-title">The story</span>
        <a class="story-overview" href="${h(overviewPath)}" hidden><span aria-hidden="true">←</span> Back to overview</a>
        <div>
          <button type="button" class="note-expand" aria-controls="story-content" aria-label="Expand story">+</button>
          <button type="button" class="note-collapse" aria-controls="story-content" aria-label="Hide story">−</button>
        </div>
      </div>
      <div id="story-content" class="note-content">
        <article class="chapter-note prose" hidden><p class="chapter-period"></p><h2></h2><p class="chapter-summary"></p></article>
        <div class="chapter-events" hidden></div>
        <section class="story-place" aria-label="Selected place" tabindex="-1" hidden></section>
        <div class="project-note"></div>
      </div>
    </section>
    <span class="map-selection-status" role="status"></span>
  </section>`;
  const root=container.querySelector('.project-canvas');
  const element=root.querySelector('#map');
  const labelLayer=root.querySelector('.map-labels');
  const notePanel=root.querySelector('#map-notes');
  const noteContent=root.querySelector('.note-content');
  const placePanel=root.querySelector('.story-place');
  const chapterNote=root.querySelector('.chapter-note');
  const projectNote=root.querySelector('.project-note');
  const overviewLink=root.querySelector('.story-overview');
  const noteTitle=root.querySelector('.note-title');
  const reset=root.querySelector('#reset-map');
  const expand=root.querySelector('.note-expand');
  const collapse=root.querySelector('.note-collapse');
  const status=root.querySelector('.map-selection-status');
  const trip=data.map.subpages;
  const parentURL=new URL(project.id+'/',document.baseURI);
  if(trip){
    projectNote.classList.add('trip-note','prose');
    projectNote.innerHTML=notes;
    if(data.trail){
      overviewLink.href=parentURL;
    }else{
      const drives=features.features.filter(f=>f.properties.mode==='drive');
      projectNote.insertAdjacentHTML('afterbegin',`<nav class="trip-days" aria-label="Driving routes">${drives.map(({properties:p})=>{
        const stops=[...chapters.values()].filter(c=>features.features.some(f=>c.features.includes(f.properties.id)&&f.properties.day===p.day));
        return `<div><strong style="border-color:${h(p.color)}">Day ${p.day}</strong><span>${h(p.origin)} → ${stops.map(c=>`<a href="${h(project.id)}/${h(c.id)}/">${h(c.title)}</a>`).join(' → ')} → ${h(p.origin)}</span></div>`;
      }).join('')}<small>${h(data.map.disclaimer)}</small></nav>`);
    }
  }
  const notesView=trip?null:renderNotes(projectNote,notes,sources,project.category,Object.values(cards));
  const keyDates=renderKeyDates(timeline,selectEvent);
  if(keyDates) projectNote.querySelector('.notes-copy').after(keyDates);

  let chapter=null;
  let entries=[];
  const chapterSelections=new Map();
  let overviewSelection=[];
  let activeEvent=null;
  let shownCard={ids:[],event:null};
  let sheetMode='default';
  let layoutMode='';
  let cameraMode='fit';

  const stack=createChapterEvents(root.querySelector('.chapter-events'),byId,cards,id=>toggleEntries([id]));
  const card=createCard(placePanel,()=>{
    const keepFocusInNote=layoutMode==='stack';
    const previous=shownCard.ids[0];
    const isPhoto=byId.get(previous)?.properties.photo;
    if(chapter) {
      if(layoutMode==='side') {
        for(const [id] of photoSelections()) chapterSelections.delete(id);
      } else chapterSelections.delete(previous);
    } else {
      overviewSelection=[];
      activeEvent=null;
    }
    updateSelection();
    if(!trip&&!chapter&&chapters.size) {
      cameraMode='fit';
      showLabels();
    }
    writeLocation(true);
    refreshMap();
    if(keepFocusInNote) {
      const nextControl=shownCard.ids.length?placePanel.querySelector('.close-button'):collapse;
      nextControl.focus({preventScroll:true});
    }
    else if(!chapter&&chapters.size) reset.focus({preventScroll:true});
    else if(isPhoto) element.focus({preventScroll:true});
    else labels.focus('place',previous);
  });
  const map=createMap(element,data,{
    onChapter:selectChapter,
    onPhotos:showPhotos
  });
  const labels=createMapLabels(labelLayer,map.map,focusRect,(kind,id)=>{
    if(kind==='chapter') selectChapter(id);
    else selectPlace(id);
  });
  root.querySelector('.leaflet-control-zoom').prepend(reset);

  function focusRect(){
    const bounds=root.getBoundingClientRect();
    const title=root.querySelector('.canvas-header').getBoundingClientRect();
    const header=document.querySelector('.site-header').getBoundingClientRect();
    const panel=notePanel.getBoundingClientRect();
    const inset=side=>parseFloat(getComputedStyle(root).getPropertyValue('--safe-'+side))||0;
    const top=Math.max(header.bottom,title.bottom)-bounds.top+8;
    const right=layoutMode==='side'&&sheetMode!=='hidden'?panel.left-bounds.left-12:bounds.width-Math.max(12,inset('right'));
    const bottom=layoutMode==='stack'?panel.top-bounds.top-10:bounds.height-Math.max(22,inset('bottom'));
    const controls=[root.querySelector('.leaflet-control-zoom')];
    if(layoutMode==='side'&&sheetMode==='hidden') controls.push(notePanel);
    if(trip) controls.push(...root.querySelectorAll('.drive-dot'));
    const obstacles=controls.map(el=>{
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
    else if(cameraMode==='place'&&shownCard.ids.length) map.focusPlace(shownCard.ids[0]);
    else map.updateBounds();
    if(shownCard.ids.length) map.ensureVisible(shownCard.ids[0],focusRect());
    labels.place();
  }

  function updateNote(){
    const hidden=sheetMode==='hidden';
    const full=layoutMode==='stack'&&sheetMode==='full';
    root.dataset.layout=layoutMode;
    root.dataset.note=sheetMode;
    noteContent.hidden=hidden;
    element.inert=full;
    labelLayer.inert=full;
    expand.hidden=full||(layoutMode==='side'&&!hidden);
    expand.setAttribute('aria-label',hidden?'Show story':'Expand story');
    collapse.hidden=hidden;
    collapse.setAttribute('aria-label',full?'Restore default story height':'Hide story');
  }

  function setSheet(next){
    sheetMode=next;
    updateNote();
    refreshMap();
  }

  function layout(){
    const width=root.clientWidth,height=root.clientHeight;
    const phoneLandscape=height<=500&&matchMedia('(pointer: coarse)').matches;
    const nextLayout=width>=768&&!phoneLandscape?'side':'stack';
    if(layoutMode!==nextLayout){
      layoutMode=nextLayout;
      stack.render(layoutMode==='side'?entries:[]);
      updateSelection();
    }
    root.style.setProperty('--story-header-offset',`${document.querySelector('.site-header').getBoundingClientRect().bottom}px`);
    map.map.invalidateSize({pan:false});
    updateNote();
    refreshMap();
  }

  function showLabels(){
    const placeIds=chapter?.places || (chapters.size?[]:[...byId.keys()].filter(id=>!byId.get(id).properties.photo));
    const items=chapter||!chapters.size?[]:[...chapters.values()].map((item,i)=>({
      ...item,number:data.map.atlas&&!item.regionalPhotos?i+1:null,kind:'chapter',coordinates:item.anchor,color:areaColors.get(item.features[0])
    }));
    const visiblePlaces=new Set(placeIds);
    const selected=byId.get(overviewSelection[0]);
    if(selected&&!selected.properties.photo) visiblePlaces.add(selected.properties.id);
    for(const id of visiblePlaces){
      const {properties:p,geometry}=byId.get(id);
      const event=firstEventByPlace.get(id);
      const color=areaColors.get(chapter?.features[0]||p.route);
      items.push({kind:'place',id,title:p.title,period:p.period||(event?dateLabel(event.date):''),coordinates:geometry.coordinates,color});
    }
    if(data.map.atlas){
      labelLayer.classList.toggle('atlas-chapters',!chapter);
      for(const role of ['paper','ink'])labelLayer.style.setProperty('--atlas-'+role,data.map.atlas.colors[role]);
    }
    labels.set(items);
    labelLayer.setAttribute('aria-label',chapter?'Places in '+chapter.title:chapters.size?'Map chapters':'Map places');
  }

  function photoSelections(){
    return [...chapterSelections].filter(([id])=>byId.get(id).properties.photo);
  }

  function rememberSelection(ids,selectedEntries=[]){
    // Map insertion order is the order in which markers were selected.
    chapterSelections.delete(ids[0]);
    chapterSelections.set(ids[0],{ids,entries:selectedEntries});
  }

  function renderCard(ids,event){
    if(ids.length>1) card.showGallery(ids.map(id=>byId.get(id)),project.id);
    else if(ids.length) {
      const feature=byId.get(ids[0]);
      const p=feature.properties;
      const first=firstEventByPlace.get(p.id);
      card.show(feature,cards[p.id],event,p.period||(first?dateLabel(first.date):''));
    } else card.hide();
  }

  function updateSelection(reopen=false){
    const mobileChapter=!!chapter&&layoutMode==='stack';
    const selections=[...chapterSelections.values()];
    const photos=photoSelections();
    const current=mobileChapter?selections.at(-1):photos.at(-1)?.[1];
    const ids=chapter?current?.ids||[]:overviewSelection;
    const singleEntry=current?.entries.length===1?current.entries[0]:null;
    const relatedEvent=singleEntry&&entries.some(entry=>entry.place===singleEntry.place&&entry!==singleEntry)?singleEntry.event:null;
    const event=chapter?relatedEvent:activeEvent;
    if(reopen||event!==shownCard.event||ids.length!==shownCard.ids.length||ids.some((id,index)=>id!==shownCard.ids[index])){
      shownCard={ids,event};
      renderCard(ids,event);
      if(mobileChapter) {
        noteContent.scrollTop=0;
        status.textContent=ids.length>1?'Photo gallery':byId.get(ids[0])?.properties.title||chapter.title;
      }
    }
    chapterNote.hidden=!chapter||(mobileChapter&&ids.length>0);
    stack.setOpen(new Set(selections.flatMap(selection=>selection.entries.map(entry=>entry.id))));
    labels.select([...chapterSelections.keys(),...overviewSelection]);
    const highlighted=mobileChapter?photos.flatMap(([,photo])=>photo.ids):ids.slice(0,1);
    map.highlightPhotos(highlighted);
    if(trip) projectNote.hidden=ids.length>0;
    overviewLink.hidden=trip?!data.trail:!chapter&&!ids.length;
    noteTitle.hidden=!overviewLink.hidden;
  }

  function restoreChapterSelections(params){
    for(const [kind,id] of params){
      if(kind==='event'){
        const entry=entries.find(item=>item.id===id);
        if(!entry)continue;
        const previous=chapterSelections.get(entry.place)?.entries||[];
        if(!previous.includes(entry)) rememberSelection([entry.place],[...previous,entry]);
      } else if(kind==='place'){
        if(byId.get(id)?.properties.photo) rememberSelection([id]);
        else {
          const matching=entries.filter(entry=>entry.place===id);
          if(matching.length) rememberSelection([id],matching);
        }
      } else if(kind==='photos'){
        const ids=[...new Set(id.split(','))].filter(photoId=>byId.get(photoId)?.properties.photo);
        if(ids.length) rememberSelection(ids);
      }
    }
  }

  function applyView(next,params=new URLSearchParams(),event=null){
    chapter=next;
    entries=chapterEntries(chapter,timeline);
    chapterSelections.clear();
    if(chapter) restoreChapterSelections(params);
    const place=params.get('place');
    overviewSelection=!chapter&&byId.has(place)?[place]:[];
    activeEvent=event;
    cameraMode=overviewSelection.length?'place':'fit';
    map.setChapter(chapter);
    chapterNote.querySelector('h2').textContent=chapter?.title||'';
    chapterNote.querySelector('.chapter-period').textContent=chapter?.period||'';
    chapterNote.querySelector('.chapter-summary').textContent=chapter?.summary||'';
    projectNote.hidden=!!chapter;
    stack.render(layoutMode==='side'?entries:[]);
    updateSelection();
    showLabels();
    noteContent.scrollTop=0;
    status.textContent=chapter?.title||'Project overview';
    reset.setAttribute('aria-label',chapter?'Return to project overview':'Fit complete project map');
    reset.title=chapter?'Return to overview':'Fit map';
    updateNote();
    refreshMap();
  }

  function writeLocation(replace=false){
    const params=new URLSearchParams();
    if(chapter){
      params.set('chapter',chapter.id);
      for(const {ids,entries:selectedEntries} of chapterSelections.values()){
        if(selectedEntries.length) {
          for(const entry of selectedEntries) params.append(entry.event?'event':'place',entry.event?.id||entry.place);
        } else if(ids.length===1) params.append('place',ids[0]);
        else if(layoutMode==='stack') params.append('photos',ids.join(','));
      }
    }
    if(activeEvent) params.set('event',activeEvent.id);
    else if(overviewSelection.length===1) params.append('place',overviewSelection[0]);
    const fragment=params.toString();
    const hash=fragment?'#'+fragment:'';
    if(hash!==location.hash) history[replace?'replaceState':'pushState'](null,'',overviewPath+hash);
  }

  function selectChapter(id){
    const next=chapters.get(id);
    if(!next)return;
    if(trip){location.assign(new URL(id+'/',parentURL));return;}
    applyView(next);
    writeLocation();
    overviewLink.focus({preventScroll:true});
  }

  function toggleEntries(ids){
    const matching=entries.filter(entry=>ids.includes(entry.id));
    const {place}=matching[0];
    const previous=chapterSelections.get(place)?.entries||[];
    const open=matching.every(entry=>!previous.includes(entry));
    const next=open?[...previous,...matching]:previous.filter(entry=>!matching.includes(entry));
    if(next.length) rememberSelection([place],next);
    else chapterSelections.delete(place);
    updateSelection();
    writeLocation(true);
    return open;
  }

  function selectPlace(id){
    if(chapter) {
      const ids=entries.filter(entry=>entry.place===id).map(entry=>entry.id);
      if(!ids.length)return;
      const open=toggleEntries(ids);
      if(layoutMode==='side'){
        if(open&&sheetMode!=='hidden') stack.reveal(ids[0]);
        status.textContent=`${byId.get(id).properties.title} ${open?'expanded':'collapsed'}`;
      }
      return;
    }
    overviewSelection=[id];
    activeEvent=null;
    updateSelection(true);
    refreshMap();
    if(!trip)writeLocation();
    if(sheetMode!=='hidden') placePanel.scrollIntoView({block:'nearest'});
  }

  function showPhotos(ids){
    cameraMode='free';
    if(trip){
      if(sheetMode==='hidden')setSheet('default');
      noteContent.scrollTop=0;
    }
    if(chapter){
      const mobile=layoutMode==='stack';
      const matches=photoSelections().filter(([,photo])=>!mobile||photo.ids.some(id=>ids.includes(id)));
      for(const [id] of matches)chapterSelections.delete(id);
      if(!mobile||!matches.length)rememberSelection(ids);
    } else {
      overviewSelection=ids;
      activeEvent=null;
    }
    updateSelection(!chapter||layoutMode==='side');
    refreshMap();
    if(!trip)writeLocation();
    if(sheetMode!=='hidden') placePanel.scrollIntoView({block:'nearest'});
  }

  function selectEvent(id,{write=true}={}){
    const event=events.get(id);
    if(!event)return false;
    const next=[...chapters.values()].find(item=>item.places.includes(event.marker)&&(!event.route||item.features.includes(event.route)));
    if(next) applyView(next,new URLSearchParams({event:id}));
    else applyView(null,new URLSearchParams({place:event.marker}),event);
    if(write) {
      writeLocation();
      if(next&&layoutMode==='side') stack.reveal(id);
      else if(sheetMode!=='hidden') placePanel.focus({preventScroll:true});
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

  function revealLinkedNote() {
    const hash=location.hash.slice(1);
    if(sheetMode!=='hidden'&&(hash.startsWith('section-')||hash.startsWith('reference-'))) {
      requestAnimationFrame(()=>notePanel.querySelector(`#${CSS.escape(hash)}`)?.scrollIntoView({block:'start',behavior:'instant'}));
    }
  }

  function readLocation(){
    const hash=location.hash.slice(1);
    if(hash==='map-notes'||hash.startsWith('section-')||hash.startsWith('reference-')){
      applyView(null);
      revealLinkedNote();
      return;
    }
    const params=new URLSearchParams(hash);
    const next=chapters.get(params.get('chapter'));
    if(next) applyView(next,params);
    else if(!selectEvent(params.get('event'),{write:false})) applyView(null,params);
  }

  expand.onclick=()=>{
    setSheet(sheetMode==='hidden'?'default':'full');
    if(expand.hidden) collapse.focus({preventScroll:true});
    revealLinkedNote();
  };
  collapse.onclick=()=>{
    setSheet(layoutMode==='stack'&&sheetMode==='full'?'default':'hidden');
    if(collapse.hidden) expand.focus({preventScroll:true});
  };
  reset.onclick=()=>{
    if(chapter) overview();
    else {cameraMode='fit';refreshMap();}
  };
  overviewLink.onclick=event=>{
    if(data.trail)return;
    if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    overview();
  };
  map.map.on('dragstart',()=>{cameraMode='free';});
  element.addEventListener('wheel',()=>{cameraMode='free';},{passive:true});
  element.addEventListener('pointerdown',()=>{cameraMode='free';});
  const resize=new ResizeObserver(layout);
  resize.observe(root);
  layout();
  readLocation();
  window.addEventListener('hashchange',readLocation);
  return {destroy(){
    window.removeEventListener('hashchange',readLocation);
    resize.disconnect();
    labels.destroy();
    notesView?.destroy();
    map.destroy();
    document.body.classList.remove('project-page');
  }};
}
