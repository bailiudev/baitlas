import {closeIcon,toolbarIcon} from './toolbar-icon.js';

const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));

// Prefer a diagonal on wide maps and a vertical offset on narrow ones.
// The story and controls are soft obstacles. The marker must stay tappable.
export function popupPosition({x,y,clearance=16},width,height,bounds,obstacles){
  const {left,top,right,bottom}=bounds;
  const gap=clamp((right-left)*.06,28,56);
  const verticalGap=clamp((right-left)*.08,44,78);
  const above=y-height-verticalGap,below=y+verticalGap;
  const before=x-width-gap,after=x+gap;
  const vertical=x-width*.68;
  const choices=[
    [before,above],[after,above],[before,below],[after,below],
    [vertical,below],[vertical,above],
    [before,clamp(above,top,y-height/2)],[after,clamp(above,top,y-height/2)]
  ];
  let best;
  for(const [u,v] of choices){
    const l=clamp(u,left,right-width),t=clamp(v,top,bottom-height);
    const covers=l<x+clearance&&l+width>x-clearance&&t<y+clearance&&t+height>y-clearance;
    let score=Math.hypot(u-l,v-t)+(covers?1e6:0);
    for(const box of obstacles){
      const dx=Math.min(l+width,box.right)-Math.max(l,box.left);
      const dy=Math.min(t+height,box.bottom)-Math.max(t,box.top);
      if(dx>0&&dy>0)score+=Math.sqrt(dx*dy);
    }
    if(!best||score<best.score)best={left:l,top:t,score};
  }
  return best;
}

export function createMarkerPopup(root,view,byId,cards){
  const layer=document.createElement('div');
  layer.className='marker-overlay';
  layer.hidden=true;
  layer.innerHTML=`<section class="marker-popup" role="dialog" aria-labelledby="marker-heading">
    <header><h2 id="marker-heading"></h2><button type="button" aria-label="Close marker">${closeIcon}</button></header>
    <div class="marker-navigation">
      <button type="button" aria-label="Previous picture">${toolbarIcon('M13 4l-6 6 6 6')}</button>
      <span aria-live="polite"></span>
      <button type="button" aria-label="Next picture">${toolbarIcon('M7 4l6 6-6 6')}</button>
    </div>
    <div class="marker-body"><time></time><div class="trip-photo"></div></div>
  </section>`;
  root.append(layer);
  const popup=layer.firstElementChild;
  const heading=popup.querySelector('h2'),time=popup.querySelector('time');
  const body=popup.querySelector('.marker-body'),content=popup.querySelector('.trip-photo');
  const nav=popup.querySelector('.marker-navigation');
  const [dismiss,previous,next]=popup.querySelectorAll('button');
  const obstacles=[root.querySelector('#map-notes'),root.querySelector('.leaflet-control-zoom')];
  let active=null,group=[],index=0;

  function place(){
    if(!active)return;
    const marker=view.photoElement(active);
    if(!marker){close();return;}
    const rect=marker.getBoundingClientRect(),bounds=layer.getBoundingClientRect();
    const clearance=Math.max(rect.width/2,16);
    const point={x:rect.left+rect.width/2,y:rect.top+rect.height/2,clearance};
    // On a short, narrow screen, scroll the photo content instead of covering the trigger.
    const width=popup.offsetWidth;
    const beside=Math.max(point.x-bounds.left,bounds.right-point.x);
    const vertical=Math.max(point.y-bounds.top,bounds.bottom-point.y);
    popup.style.maxHeight=beside<width+clearance+2?Math.floor(vertical-clearance-2)+'px':'100%';
    const pos=popupPosition(point,width,popup.offsetHeight,bounds,
      obstacles.map(el=>el.getBoundingClientRect()));
    popup.style.left=Math.round(pos.left-bounds.left)+'px';
    popup.style.top=Math.round(pos.top-bounds.top)+'px';
  }
  function show(i){
    index=(i+group.length)%group.length;
    const id=group[index],{title,capturedAt}=byId.get(id).properties;
    heading.textContent=title;
    time.hidden=!capturedAt;
    if(capturedAt){
      // Keep the photographer's wall clock regardless of the viewer's time zone.
      time.dateTime=capturedAt;
      time.textContent=capturedAt.slice(0,16).replaceAll('-','.').replace('T',' ');
    }
    nav.hidden=group.length===1;
    nav.querySelector('span').textContent=(index+1)+' / '+group.length;
    content.innerHTML=cards[id];
    body.scrollTop=0;
    layer.hidden=false;
    place();
  }
  function close(){
    if(!active)return;
    const marker=view.photoElement(active);
    active=null;
    view.highlightPhotos([]);
    if(layer.contains(document.activeElement))marker?.focus({preventScroll:true});
    layer.hidden=true;
    content.replaceChildren();
  }
  function escape(event){
    if(event.key==='Escape'&&!document.querySelector('.photo-view[open]'))close();
  }
  dismiss.onclick=close;
  previous.onclick=()=>show(index-1);
  next.onclick=()=>show(index+1);
  const observer=new ResizeObserver(place);
  observer.observe(popup);
  observer.observe(layer);
  view.map.on('photosplaced',place);
  view.map.on('click',close);
  window.addEventListener('keydown',escape);
  return {
    toggle(id){
      if(active===id){close();return;}
      active=id;
      group=view.photoGroup(id);
      view.highlightPhotos([active]);
      show(0);
      dismiss.focus({preventScroll:true});
    },
    close,
    destroy(){
      observer.disconnect();
      view.map.off('photosplaced',place);
      view.map.off('click',close);
      window.removeEventListener('keydown',escape);
      layer.remove();
    }
  };
}
