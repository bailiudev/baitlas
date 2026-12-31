import {t} from './i18n.js';
import {track} from './analytics.js';
import {createProfile} from './trail-profile.js';
import {mapMetrics,panelLayout,panelWidthFor} from './responsive.js';
import responsive from '../../data/shared/layout/responsive.yaml';
import {createAtlasFooter} from './atlas-footer.js';
import {createMap} from './map-view.js';
import {createMapLabels} from './map-labels.js';
import {createMarkerPopup} from './marker-popup.js';

export function renderProject(container,data,state) {
  const {projectId,page}=data;

  const root=container.querySelector('.project-canvas');
  const controls=responsive.controls;
  for(const [key,value] of Object.entries(controls))root.style.setProperty('--controls-'+key,value+'px');
  const element=root.querySelector('#map');
  const labelLayer=root.querySelector('.map-labels');
  const notePanel=root.querySelector('#map-notes');
  const noteContent=root.querySelector('.note-content');
  const projectNote=root.querySelector('.project-note');
  const overviewLink=root.querySelector('.story-overview');
  const reset=root.querySelector('#reset-map');
  const expand=root.querySelector('.note-expand');
  const collapse=root.querySelector('.note-collapse');
  const parentURL=new URL(projectId+'/',document.baseURI);
  const {parent}=page;
  const query=new URL(location.href).searchParams.get('lang');
  function pageURL(id){
    const url=new URL(id?id+'/':'./',parentURL);
    if(query==='zh'||query==='en')url.searchParams.set('lang',query);
    return url;
  }
  overviewLink.href=pageURL();
  root.setAttribute('aria-label',page.title+' · '+t('canvas'));
  element.setAttribute('aria-label',t('map')+' · '+page.title);
  labelLayer.setAttribute('aria-label',t('pages'));
  reset.setAttribute('aria-label',t('fit'));
  reset.title=t('fitTitle');
  overviewLink.title=t('overview');
  overviewLink.setAttribute('aria-label',overviewLink.title);
  overviewLink.hidden=!parent;
  if(parent?.label&&document.referrer){
    const referrer=new URL(document.referrer);
    const parentPageURL=pageURL(parent.id);
    if(referrer.origin===parentPageURL.origin&&referrer.pathname===parentPageURL.pathname){
      overviewLink.href=parentPageURL;
      overviewLink.title=t('back')+' '+parent.label.text;
      overviewLink.setAttribute('aria-label',overviewLink.title);
    }
  }
  let sheetMode=state?.sheetMode??'default';
  let layoutMode='';
  let cameraMode='fit';

  const select=id=>track('chapter_select',{chapter_id:id});
  const map=createMap(element,data,{
    onPage(id){select(id);location.assign(pageURL(id));},
    onMarker(id){
      if(popup.toggle(id))track('place_open',{place_id:id,chapter_id:parent?page.id:undefined});
    }
  });
  const popup=createMarkerPopup(root,map,page.markers);
  const chart=projectNote.querySelector('.trail-profile');
  const profile=chart&&createProfile(chart,map.map,page.profile);
  const footer=createAtlasFooter(root,data,refreshMap);
  let footerSpace=0;
  const labels=createMapLabels(labelLayer,map,page.labels,focusRect,select,pageURL);
  for(const role of ['routeCasing','interactiveHover']){
    root.style.setProperty('--atlas-'+role,data.map.colors[role]);
  }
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
    overlays.push(...root.querySelectorAll('.terrain-item,.legend-open,.credits-toggle'));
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
    const inset=data.map.framing==='routes'&&!parent?0:12;
    map.setPadding({
      left:area.left+inset,top:area.top+14,right:width-area.right+inset,bottom:height-area.bottom+12+footerSpace
    });
    if(cameraMode==='fit') map.fit(labels.missingBadges);
    else map.updateBounds();
    labels.place();
  }

  function updateNote(){
    const hidden=sheetMode==='hidden';
    const full=layoutMode==='stack'&&sheetMode==='full';
    root.dataset.layout=layoutMode;
    root.dataset.note=sheetMode;
    if(hidden)profile?.clear();
    if(full)popup.close();
    noteContent.hidden=hidden;
    footer?.hide(full);
    element.inert=full;
    labelLayer.inert=full;
    expand.hidden=full||(layoutMode==='side'&&!hidden);
    expand.setAttribute('aria-label',hidden?t('show'):t('expand'));
    collapse.hidden=hidden;
    collapse.setAttribute('aria-label',full?t('restore'):t('hide'));
  }

  function setSheet(next){
    sheetMode=next;
    updateNote();
    refreshMap();
  }

  function layout(){
    const width=root.clientWidth,height=root.clientHeight;
    if(!width||!height)return;
    const {geography,content}=responsive;
    const metrics=mapMetrics(width,height,geography.shortEdge,geography.labels);
    Object.assign(metrics,mapMetrics(width,height,content.shortEdge,content.labels));
    map.setRouteMetrics(mapMetrics(width,height,content.shortEdge,content.lines));
    for(const [key,value] of Object.entries(metrics))root.style.setProperty('--map-'+key,value+'px');
    root.style.setProperty('--symbol-scale',metrics.marker/14);
    const panel=responsive.panel;
    root.style.setProperty('--panel-width',panelWidthFor(width,panel)+'px');
    root.style.setProperty('--sheet-height',panel.sheetFraction*100+'%');
    layoutMode=panelLayout(width,height,page.bounds,panel);
    if(layoutMode==='side'&&sheetMode==='full')sheetMode='default';
    map.map.invalidateSize({pan:false});
    updateNote();
    refreshMap();
  }

  expand.onclick=()=>{
    if(!parent)track('note_open');
    setSheet(sheetMode==='hidden'?'default':'full');
    if(expand.hidden) collapse.focus({preventScroll:true});
  };
  collapse.onclick=()=>{
    setSheet(layoutMode==='stack'&&sheetMode==='full'?'default':'hidden');
    if(collapse.hidden) expand.focus({preventScroll:true});
  };
  reset.onclick=()=>{cameraMode='fit';refreshMap();};
  map.map.on('dragstart',()=>{cameraMode='free';});
  element.addEventListener('wheel',()=>{cameraMode='free';},{passive:true});
  element.addEventListener('pointerdown',event=>{
    if(!event.target.closest('.map-marker'))cameraMode='free';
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
    popup.close();
  }
  root.addEventListener('pointermove',enableHover);
  root.addEventListener('pointerdown',enableHover);
  window.addEventListener('pagehide',clearHover);
  window.addEventListener('pageshow',restoreMap);
  const resize=new ResizeObserver(layout);
  resize.observe(root);
  layout();
  let restoreFrame;
  if(state){
    // The translated labels may fit differently. Keep the reader's exact
    // view until the next explicit reset.
    cameraMode='free';
    map.map.setView(state.center,state.zoom,{animate:false});
    labels.place();
    noteContent.scrollTop=state.progress*Math.max(0,noteContent.scrollHeight-noteContent.clientHeight);
    if(state.marker)restoreFrame=requestAnimationFrame(()=>popup.restore(state.marker));
  }
  root.removeAttribute('data-pending');
  return ()=>{
    const snapshot={sheetMode,center:map.map.getCenter(),zoom:map.map.getZoom(),
      marker:popup.current(),progress:noteContent.scrollTop/Math.max(1,noteContent.scrollHeight-noteContent.clientHeight)};
    cancelAnimationFrame(restoreFrame);
    resize.disconnect();
    window.removeEventListener('pagehide',clearHover);
    window.removeEventListener('pageshow',restoreMap);
    popup.dispose();
    profile?.dispose();
    footer?.dispose();
    map.dispose();
    return snapshot;
  };
}
