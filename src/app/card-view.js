import {escapeHTML as h,dateLabel,versionedAsset} from './project-loader.js';
export function createCard(container) {
  let trigger=null;
  let gallery=null,index=0;
  container.addEventListener('click',e=>{
    if(e.target.closest('[data-close-card]')){close();return;}
    const step=e.target.closest('[data-gallery-step]');
    const item=e.target.closest('[data-gallery-index]');
    if(step)showGalleryIndex(index+Number(step.dataset.galleryStep));
    if(item)showGalleryIndex(Number(item.dataset.galleryIndex));
  });
  container.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();close();}});
  function close(){container.hidden=true;gallery=null;trigger?.focus({preventScroll:true});}
  function showGalleryIndex(next){
    if(!gallery)return;
    index=(next+gallery.length)%gallery.length;
    const item=gallery[index],image=container.querySelector('.gallery-main');
    image.src=item.image;image.alt=item.title;
    container.querySelector('.gallery-caption').textContent=item.title;
    container.querySelector('.gallery-position').textContent=`${index+1} of ${gallery.length}`;
    container.querySelectorAll('[data-gallery-index]').forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
    container.querySelector(`[data-gallery-index="${index}"]`)?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  return {close, show(feature,html,event) {
    gallery=null;
    trigger=document.activeElement;
    container.classList.toggle('photo-card',!!feature.properties.photo);
    container.classList.remove('photo-gallery');
    container.innerHTML=`<div class="card-topline"><span class="eyebrow">${h(event?dateLabel(event.date):feature.properties.category)}</span><button class="close-button" data-close-card aria-label="Close place card">×</button></div>${event?`<p class="card-event-title">${h(event.title)}</p><p class="card-event-summary">${h(event.summary)}</p>`:''}<div class="prose card-body">${html}</div>`;
    container.hidden=false;
    // Keep timeline keyboard focus in place; the card is a named, nonmodal region.
  },showGallery(features,projectId){
    trigger=document.activeElement;
    gallery=features.map(({properties:p})=>({title:p.title,image:versionedAsset(`resources/projects/${projectId}/${p.image}`),thumbnail:versionedAsset(`resources/projects/${projectId}/${p.thumbnail}`)}));
    index=0;
    container.classList.add('photo-card','photo-gallery');
    container.innerHTML=`<div class="card-topline"><span class="eyebrow">PHOTO GALLERY · ${gallery.length} PHOTOS</span><button class="close-button" data-close-card aria-label="Close photo gallery">×</button></div><img class="gallery-main" src="${gallery[0].image}" alt="${h(gallery[0].title)}"><div class="gallery-controls"><button data-gallery-step="-1" aria-label="Previous photo">←</button><span class="gallery-position" aria-live="polite">1 of ${gallery.length}</span><button data-gallery-step="1" aria-label="Next photo">→</button></div><p class="gallery-caption">${h(gallery[0].title)}</p><div class="gallery-thumbs">${gallery.map((item,i)=>`<button data-gallery-index="${i}" aria-label="Show photo ${i+1} of ${gallery.length}" aria-pressed="${i===0}"><img src="${item.thumbnail}" alt=""></button>`).join('')}</div>`;
    container.hidden=false;
  }};
}

// Map anchored cards share the marker feature IDs and keep expansion separate from timeline selection.
export function createCards(layer,features,htmlById,map,getFocusRect) {
  const entries=new Map();
  const expanded=new Set();
  let activeId=null;
  let moveFrame=0;
  const overlaps=(a,b)=>a.left<b.right+7&&a.right+7>b.left&&a.top<b.bottom+7&&a.bottom+7>b.top;
  for(const feature of features.filter(f=>f.properties.kind==='marker'&&!f.properties.photo)) {
    const {id,title}=feature.properties;
    const source=htmlById[id]||'';
    const body=document.createElement('div');body.innerHTML=source;
    const summary=body.querySelector('p')?.textContent?.trim()||title;
    const node=document.createElement('section');
    node.className='info-card';node.dataset.card=id;node.setAttribute('aria-label',`${title} information`);
    node.innerHTML=`<button class="info-compact" type="button" aria-label="Expand ${h(title)}"><strong>${h(title)}</strong><span>${h(summary)}</span><b aria-hidden="true">↗</b></button><div class="info-detail" hidden><button class="info-collapse" type="button" aria-label="Collapse ${h(title)}">×</button><div class="prose card-body">${source}</div></div>`;
    node.querySelector('.info-compact').addEventListener('click',()=>open(id));
    node.querySelector('.info-collapse').addEventListener('click',()=>close(id));
    node.addEventListener('keydown',e=>{if(e.key==='Escape'&&expanded.has(id)){close(id);node.querySelector('.info-compact').focus();}});
    layer.append(node);entries.set(id,{feature,node,last:null});
  }
  function place(){
    const area=getFocusRect();
    const occupied=[];
    const ordered=[...entries].sort(([a],[b])=>(a===activeId?-1:b===activeId?1:0));
    const markers=[...entries].map(([key,{feature}])=>({key,point:map.latLngToContainerPoint([feature.geometry.coordinates[1],feature.geometry.coordinates[0]])}));
    for(const [id,entry] of ordered){
      const {feature,node}=entry;
      const point=map.latLngToContainerPoint([feature.geometry.coordinates[1],feature.geometry.coordinates[0]]);
      // A suppressed card has no layout box; measure it invisibly before collision tests.
      const wasHidden=node.hidden;
      if(wasHidden){node.hidden=false;node.style.visibility='hidden';}
      const width=node.offsetWidth,height=node.offsetHeight;
      if(wasHidden){node.hidden=true;node.style.visibility='';}
      const candidates=[[18,-height/2],[-width-18,-height/2],[-width/2,-height-18],[-width/2,18],[18,-height-18],[-width-18,18]];
      if(entry.last?.width===width&&entry.last?.height===height)candidates.unshift([entry.last.dx,entry.last.dy]);
      let result=null;
      for(const [dx,dy] of candidates){
        const box={left:point.x+dx,top:point.y+dy,right:point.x+dx+width,bottom:point.y+dy+height};
        if(box.left<area.left||box.right>area.right||box.top<area.top||box.bottom>area.bottom)continue;
        if(occupied.some(other=>overlaps(box,other)))continue;
        if(markers.some(m=>m.key!==id&&m.point.x>box.left-7&&m.point.x<box.right+7&&m.point.y>box.top-7&&m.point.y<box.bottom+7))continue;
        result={dx,dy,box};break;
      }
      if(!result&&id===activeId){
        const left=Math.max(area.left,Math.min(area.right-width,point.x-width/2));
        const top=point.y-height-20>=area.top?point.y-height-20:
          point.y+20+height<=area.bottom?point.y+20:
          Math.max(area.top,Math.min(area.bottom-height,point.y-height/2));
        result={dx:left-point.x,dy:top-point.y,box:{left,top,right:left+width,bottom:top+height}};
      }
      if(result){entry.last={dx:result.dx,dy:result.dy,width,height};node.style.left=`${result.box.left}px`;node.style.top=`${result.box.top}px`;node.hidden=false;occupied.push(result.box);}
      else node.hidden=true;
    }
  }
  function schedule(){cancelAnimationFrame(moveFrame);moveFrame=requestAnimationFrame(place);}
  function open(id){
    if(!entries.has(id))return;
    for(const other of [...expanded])if(other!==id)close(other,false);
    expanded.add(id);activeId=id;
    const {node}=entries.get(id);node.classList.add('expanded');node.querySelector('.info-compact').hidden=true;node.querySelector('.info-detail').hidden=false;
    place();
  }
  function close(id,update=true){
    if(!expanded.has(id))return;
    expanded.delete(id);if(activeId===id)activeId=null;
    const {node}=entries.get(id);node.classList.remove('expanded');node.querySelector('.info-detail').hidden=true;node.querySelector('.info-compact').hidden=false;
    if(update)place();
  }
  map.on('move zoom resize',schedule);
  schedule();
  return {open,close,place:schedule,get expandedIds(){return [...expanded];},destroy(){cancelAnimationFrame(moveFrame);map.off('move zoom resize',schedule);}};
}
