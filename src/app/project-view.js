import {track} from './analytics.js';
import {createProfile} from './trail-profile.js';
import {mapMetrics,panelLayout,panelWidthFor} from './responsive.js';
import responsive from '../../data/shared/layout/responsive.yaml';
import typography from '../../data/shared/layout/typography.yaml';
import {createAtlasFooter} from './atlas-footer.js';
import {dateLabel} from './project-loader.js';
import {createMap} from './map-view.js';
import {createMapLabels} from './map-labels.js';
import {createMarkerPopup} from './marker-popup.js';
import {createCard} from './card-view.js';
import {chapterEntries,createChapterEvents} from './chapter-events.js';
import {renderNotes} from './notes-view.js';
import {renderKeyDates} from './timeline-view.js';

export function renderProject(container,data) {
  const {project,sources,features,timeline,cards}=data;
  const chapters=new Map((data.map.chapters||[]).map(chapter=>[chapter.id,chapter]));
  const byId=new Map(features.features.filter(f=>f.properties.kind==='marker').map(f=>[f.properties.id,f]));
  const areaColors=new Map(features.features.filter(f=>['route','region'].includes(f.properties.kind)).map(f=>[f.properties.id,f.properties.color]));
  const events=new Map(timeline.map(event=>[event.id,event]));
  const firstEventByPlace=new Map();
  for(const event of timeline) if(!firstEventByPlace.has(event.marker)) firstEventByPlace.set(event.marker,event);
  const overviewPath=location.pathname+location.search;

  const root=container.querySelector('.project-canvas');
  const controls=responsive.controls;
  for(const [key,value] of Object.entries(controls))root.style.setProperty('--controls-'+key,value+'px');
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
  const defaultTitle=noteTitle.textContent;
  const parentURL=new URL(project.id+'/',document.baseURI);
  const subpage=data.page?.parent;
  root.addEventListener('click',event=>{
    const link=event.target.closest('a.day-label');
    if(link)track('chapter_select',{chapter_id:link.pathname.split('/').filter(Boolean).at(-1)});
  });
  overviewLink.href=subpage?parentURL:overviewPath;
  if(data.parent&&document.referrer){
    const referrer=new URL(document.referrer);
    const parentPageURL=new URL(data.page.parent+'/',parentURL);
    if(referrer.origin===parentPageURL.origin&&referrer.pathname===parentPageURL.pathname){
      overviewLink.href=parentPageURL;
      overviewLink.title='Back to '+(data.parent.label?.full??data.parent.title);
      overviewLink.setAttribute('aria-label',overviewLink.title);
    }
  }
  const notesView=trip?null:renderNotes(projectNote,sources,Object.values(cards));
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
  const card=trip?null:createCard(notePanel,()=>{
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
    if(!chapter&&chapters.size) {
      cameraMode='fit';
      showLabels();
    }
    writeLocation(true);
    refreshMap();
    if(keepFocusInNote) {
      const nextControl=shownCard.ids.length?card.close:collapse;
      nextControl.focus({preventScroll:true});
    }
    else if(!chapter&&chapters.size) reset.focus({preventScroll:true});
    else if(isPhoto) element.focus({preventScroll:true});
    else labels.focus('place',previous);
  });
  const map=createMap(element,data,{
    onChapter:selectChapter,
    onPhoto:showPhoto
  });
  const popup=trip?createMarkerPopup(root,map,byId,cards):null;
  const chart=projectNote.querySelector('.trail-profile');
  const profile=chart&&createProfile(chart,map.map,features.features.find(f=>f.properties.id===data.page.profile));
  const footer=createAtlasFooter(root,data,refreshMap);
  let footerSpace=0;
  const labels=createMapLabels(labelLayer,map.map,focusRect,(kind,id)=>{
    if(kind==='chapter') selectChapter(id);
    else selectPlace(id);
  },map);
  root.querySelector('.leaflet-control-zoom').prepend(reset);

  function focusRect(reserve=footerSpace){
    const bounds=root.getBoundingClientRect();
    const header=document.querySelector('.site-header').getBoundingClientRect();
    const panel=notePanel.getBoundingClientRect();
    const inset=side=>parseFloat(getComputedStyle(root).getPropertyValue('--safe-'+side))||0;
    const top=header.bottom-bounds.top+8;
    const right=layoutMode==='side'&&sheetMode!=='hidden'?panel.left-bounds.left-12:bounds.width-Math.max(12,inset('right'));
    const bottom=layoutMode==='stack'?panel.top-bounds.top-10:bounds.height-Math.max(22,inset('bottom'));
    const overlays=[root.querySelector('.leaflet-control-zoom')];
    if(layoutMode==='side'&&sheetMode==='hidden') overlays.push(notePanel);
    overlays.push(...root.querySelectorAll('.terrain-item,.legend-open,.credits-toggle,.leaflet-control-attribution,.leaflet-control-scale'));
    const obstacles=overlays.filter(el=>el.getClientRects().length).map(el=>{
      const box=el.getBoundingClientRect();
      return {left:box.left-bounds.left,top:box.top-bounds.top,right:box.right-bounds.left,bottom:box.bottom-bounds.top};
    });
    return {left:Math.max(12,inset('left')),right,top,bottom:bottom-reserve,unreservedBottom:bottom,obstacles};
  }

  function refreshMap(){
    if(layoutMode==='stack'&&sheetMode==='full')return;
    const area=focusRect(0),width=root.clientWidth,height=root.clientHeight;
    // Anchor controls to the visible panel independently of camera padding.
    const canvas=root.getBoundingClientRect(),panel=notePanel.getBoundingClientRect();
    const beside=layoutMode==='side'&&sheetMode!=='hidden';
    const stacked=layoutMode==='stack';
    root.style.setProperty('--panel-right-space', (beside?canvas.right-panel.left:0)+'px');
    root.style.setProperty('--panel-bottom-space',(stacked?canvas.bottom-panel.top:0)+'px');
    root.classList.toggle('compact-controls',stacked&&area.bottom-area.top<3*controls.buttonSize+44);
    root.style.setProperty('--control-bottom',`${Math.max(12,height-area.bottom)}px`);
    footerSpace=footer ? Math.max(0,footer.layout(area.bottom-area.top)-14) : 0;
    const inset=data.map.framing==='routes'&&!subpage?0:12;
    map.setPadding({
      left:area.left+inset,top:area.top+14,right:width-area.right+inset,bottom:height-area.bottom+12+footerSpace
    });
    if(cameraMode==='fit') map.fit(labels.missingBadges);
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
    if(hidden)profile?.clear();
    if(full)popup?.close();
    noteContent.hidden=hidden;
    footer?.hide(full);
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
    if(!width||!height)return;
    const metrics=mapMetrics(width,height,responsive.shortEdge,typography);
    if(trip){
      const {shortEdge,labels,routes}=responsive.hiking;
      Object.assign(metrics,mapMetrics(width,height,shortEdge,labels));
      map.setRouteMetrics(mapMetrics(width,height,shortEdge,routes));
    }
    for(const [key,value] of Object.entries(metrics))root.style.setProperty('--map-'+key,value+'px');
    root.style.setProperty('--symbol-scale',metrics.marker/14);
    const panel=responsive.panel;
    root.style.setProperty('--panel-width',panelWidthFor(width,panel)+'px');
    root.style.setProperty('--sheet-height',panel.sheetFraction*100+'%');
    const nextLayout=panelLayout(width,height,data.map.bounds,panel);
    if(layoutMode!==nextLayout){
      if(nextLayout==='side'&&sheetMode==='full')sheetMode='default';
      layoutMode=nextLayout;
      stack.render(layoutMode==='side'?entries:[]);
      updateSelection();
    }
    map.map.invalidateSize({pan:false});
    updateNote();
    refreshMap();
  }

  function showLabels(){
    const placeIds=chapter?.places || (chapters.size?[]:[...byId.keys()].filter(id=>!byId.get(id).properties.photo));
    const items=chapter||!chapters.size?[]:[...chapters.values()].map(item=>({
      ...item,point:trip?byId.get(item.places[0])?.properties:null,
      title:trip?byId.get(item.places[0])?.properties.label.full??item.title:item.title,
      period:trip?(item.trailStats??item.period):item.period,kind:'chapter',coordinates:item.anchor,color:areaColors.get(item.features[0])
    }));
    const visiblePlaces=new Set(placeIds);
    const selected=byId.get(overviewSelection[0]);
    if(selected&&!selected.properties.photo) visiblePlaces.add(selected.properties.id);
    for(const id of visiblePlaces){
      const {properties:p,geometry}=byId.get(id);
      const event=firstEventByPlace.get(id);
      const color=areaColors.get(chapter?.features[0]||p.route);
      items.push({kind:'place',id,priority:p.priority,title:p.title,period:p.period||(event?dateLabel(event.date):''),coordinates:geometry.coordinates,color});
    }
    if(data.map.atlas){
      labelLayer.classList.toggle('atlas-chapters',!chapter);
      for(const role of ['paper','ink','routeCasing','interactiveLabel','interactiveHover'])root.style.setProperty('--atlas-'+role,data.map.atlas.colors[role]);
    }
    labels.set(items,chapter?[]:data.map.atlas?.dayLabels);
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
    if(ids.length) {
      const feature=byId.get(ids[0]);
      const p=feature.properties;
      const first=firstEventByPlace.get(p.id);
      card.show({feature,html:cards[p.id],event,period:p.period||(first?dateLabel(first.date):'')});
    } else card.hide();
  }

  function updateSelection(reopen=false){
    if(trip){
      overviewLink.hidden=!subpage;
      noteTitle.textContent=defaultTitle;
      return;
    }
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
        status.textContent=byId.get(ids[0])?.properties.title||chapter.title;
      }
    }
    chapterNote.hidden=!chapter||(mobileChapter&&ids.length>0);
    stack.setOpen(new Set(selections.flatMap(selection=>selection.entries.map(entry=>entry.id))));
    labels.select([...chapterSelections.keys(),...overviewSelection]);
    const highlighted=mobileChapter?photos.flatMap(([,photo])=>photo.ids):ids.slice(0,1);
    map.highlightPhotos(highlighted);
    if(ids.length)profile?.clear();
    overviewLink.hidden=!chapter&&!ids.length;
    noteTitle.textContent=project.title;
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
      }
    }
    if(activeEvent) params.set('event',activeEvent.id);
    else if(overviewSelection.length===1) params.append('place',overviewSelection[0]);
    const fragment=params.toString();
    const hash=fragment?'#'+fragment:'';
    if(hash!==location.hash) history[replace?'replaceState':'pushState'](null,'',overviewPath+hash);
  }

  function selectChapter(id){
    const next=data.entries?.get(id)??chapters.get(id);
    if(!next)return;
    track('chapter_select',{chapter_id:id});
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
    if(open)track('place_open',{place_id:place,chapter_id:chapter.id});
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
    if(overviewSelection[0]!==id)track('place_open',{place_id:id});
    overviewSelection=[id];
    activeEvent=null;
    updateSelection(true);
    refreshMap();
    if(!trip)writeLocation();
    if(sheetMode!=='hidden') placePanel.scrollIntoView({block:'nearest'});
  }

  function showPhoto(id){
    if(popup){
      if(popup.toggle(id))track('place_open',{place_id:id,chapter_id:subpage?data.page.id:undefined});
      return;
    }
    if(chapter?!chapterSelections.has(id):overviewSelection[0]!==id){
      track('place_open',{place_id:id,chapter_id:chapter?.id});
    }
    cameraMode='free';
    if(chapter){
      const selected=chapterSelections.has(id);
      for(const [key] of photoSelections())chapterSelections.delete(key);
      if(!selected)rememberSelection([id]);
    } else {
      overviewSelection=overviewSelection[0]===id?[]:[id];
      activeEvent=null;
    }
    updateSelection();
    refreshMap();
    writeLocation();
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
    if(!chapter&&!subpage&&!overviewSelection.length)track('note_open');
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
    if(subpage)return;
    if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    overview();
  };
  map.map.on('dragstart',()=>{cameraMode='free';});
  element.addEventListener('wheel',()=>{cameraMode='free';},{passive:true});
  element.addEventListener('pointerdown',event=>{
    if(!popup||!event.target.closest('.drive-dot'))cameraMode='free';
  });
  // History navigation can restore :hover without any pointer movement.
  function enableHover(event){
    root.classList.toggle('pointer-hover',event.pointerType!=='touch');
  }
  function clearHover(){
    root.classList.remove('pointer-hover');
    labels.clearHover();
  }
  function restoreMap(event){
    if(!event.persisted)return;
    clearHover();
    popup?.close();
  }
  root.addEventListener('pointermove',enableHover);
  root.addEventListener('pointerdown',enableHover);
  window.addEventListener('pagehide',clearHover);
  window.addEventListener('pageshow',restoreMap);
  const resize=new ResizeObserver(layout);
  resize.observe(root);
  const initialScroll=noteContent.scrollTop;
  layout();
  readLocation();
  if(!location.hash)noteContent.scrollTop=initialScroll;
  root.removeAttribute('data-pending');
  window.addEventListener('hashchange',readLocation);
  return {destroy(){
    window.removeEventListener('hashchange',readLocation);
    root.removeEventListener('pointermove',enableHover);
    root.removeEventListener('pointerdown',enableHover);
    window.removeEventListener('pagehide',clearHover);
    window.removeEventListener('pageshow',restoreMap);
    resize.disconnect();
    popup?.destroy();
    profile?.destroy();
    footer?.destroy();
    labels.destroy();
    notesView?.destroy();
    map.destroy();
    document.body.classList.remove('project-page');
  }};
}
