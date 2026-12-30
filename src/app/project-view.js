import {track} from './analytics.js';
import {createProfile} from './trail-profile.js';
import {mapMetrics,panelLayout,panelWidthFor} from './responsive.js';
import responsive from '../../data/shared/layout/responsive.yaml';
import typography from '../../data/shared/layout/typography.yaml';
import {createAtlasFooter} from './atlas-footer.js';
import {createMap} from './map-view.js';
import {createMapLabels} from './map-labels.js';
import {createMarkerPopup} from './marker-popup.js';

export function renderProject(container,data) {
  const {project,features,cards}=data;
  const byId=new Map(features.features.filter(f=>f.properties.kind==='marker').map(f=>[f.properties.id,f]));
  const areaColors=new Map(features.features.filter(f=>['route','region'].includes(f.properties.kind)).map(f=>[f.properties.id,f.properties.color]));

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
  const parentURL=new URL(project.id+'/',document.baseURI);
  const subpage=data.page.parent;
  root.addEventListener('click',event=>{
    const link=event.target.closest('a.day-label');
    if(link)track('chapter_select',{chapter_id:link.pathname.split('/').filter(Boolean).at(-1)});
  });
  overviewLink.hidden=!subpage;
  if(data.parent&&document.referrer){
    const referrer=new URL(document.referrer);
    const parentPageURL=new URL(data.page.parent+'/',parentURL);
    if(referrer.origin===parentPageURL.origin&&referrer.pathname===parentPageURL.pathname){
      overviewLink.href=parentPageURL;
      overviewLink.title='Back to '+(data.parent.label?.full??data.parent.title);
      overviewLink.setAttribute('aria-label',overviewLink.title);
    }
  }
  let sheetMode='default';
  let layoutMode='';
  let cameraMode='fit';

  function openPage(id){
    track('chapter_select',{chapter_id:id});
    location.assign(new URL(id+'/',parentURL));
  }
  const map=createMap(element,data,{
    onPage:openPage,
    onPhoto(id){
      if(popup.toggle(id))track('place_open',{place_id:id,chapter_id:subpage?data.page.id:undefined});
    }
  });
  const popup=createMarkerPopup(root,map,byId,cards);
  const chart=projectNote.querySelector('.trail-profile');
  const profile=chart&&createProfile(chart,map.map,features.features.find(f=>f.properties.id===data.page.profile));
  const footer=createAtlasFooter(root,data,refreshMap);
  let footerSpace=0;
  const labels=createMapLabels(labelLayer,map.map,focusRect,openPage,map);
  labelLayer.classList.add('atlas-chapters');
  for(const role of ['paper','ink','routeCasing','interactiveLabel','interactiveHover']){
    root.style.setProperty('--atlas-'+role,data.map.atlas.colors[role]);
  }
  const trails=data.map.chapters.map(item=>{
    const point=byId.get(item.places[0]).properties;
    return {...item,point,title:point.label.full,period:item.trailStats??item.period,
      coordinates:item.anchor,color:areaColors.get(item.features[0])};
  });
  labels.set(trails,data.map.atlas.dayLabels);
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
    const inset=data.map.framing==='routes'&&!subpage?0:12;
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
    const {shortEdge,labels:labelMetrics,routes}=responsive.hiking;
    Object.assign(metrics,mapMetrics(width,height,shortEdge,labelMetrics));
    map.setRouteMetrics(mapMetrics(width,height,shortEdge,routes));
    for(const [key,value] of Object.entries(metrics))root.style.setProperty('--map-'+key,value+'px');
    root.style.setProperty('--symbol-scale',metrics.marker/14);
    const panel=responsive.panel;
    root.style.setProperty('--panel-width',panelWidthFor(width,panel)+'px');
    root.style.setProperty('--sheet-height',panel.sheetFraction*100+'%');
    layoutMode=panelLayout(width,height,data.map.bounds,panel);
    if(layoutMode==='side'&&sheetMode==='full')sheetMode='default';
    map.map.invalidateSize({pan:false});
    updateNote();
    refreshMap();
  }

  expand.onclick=()=>{
    if(!subpage)track('note_open');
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
    if(!event.target.closest('.drive-dot'))cameraMode='free';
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
  root.removeAttribute('data-pending');
  return {destroy(){
    root.removeEventListener('pointermove',enableHover);
    root.removeEventListener('pointerdown',enableHover);
    window.removeEventListener('pagehide',clearHover);
    window.removeEventListener('pageshow',restoreMap);
    resize.disconnect();
    popup.destroy();
    profile?.destroy();
    footer?.destroy();
    labels.destroy();
    map.destroy();
    document.body.classList.remove('project-page');
  }};
}
