import {t} from './i18n.js';
import {closeIcon} from './toolbar-icon.js';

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

export function createMarkerPopup(root,view,markers){
  const layer=document.createElement('div');
  layer.className='marker-overlay';
  layer.hidden=true;
  layer.innerHTML=`<section class="marker-popup" role="dialog" aria-labelledby="marker-heading">
    <header><h2 id="marker-heading"></h2><button type="button" aria-label="${t('closeMarker')}">${closeIcon}</button></header>
    <div class="marker-navigation" role="group" aria-label="${t('choose')}" hidden></div>
    <div class="marker-body"><time></time><div class="trip-photo"></div></div>
  </section>`;
  root.append(layer);
  const popup=layer.firstElementChild;
  const heading=popup.querySelector('h2'),time=popup.querySelector('time');
  const body=popup.querySelector('.marker-body'),content=popup.querySelector('.trip-photo');
  const nav=popup.querySelector('.marker-navigation');
  const dismiss=popup.querySelector('header button');
  const obstacles=[root.querySelector('#map-notes'),root.querySelector('.leaflet-control-zoom')];
  let active=null,group=[],index=0;

  function place(){
    if(!active)return;
    const marker=view.markerElement(active);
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
  function refresh(){
    if(!active)return;
    // Keep reading the same picture if zooming gives it a separate marker
    // or if its nearest visible cover changes.
    const current=group[index],cover=view.markerCover(current);
    if(!cover){close();return;}
    if(cover!==active){
      active=cover;
      view.highlightMarkers([active]);
    }
    const ids=view.markerGroup(active);
    // Moving the map frequently repeats the same layout. Keep scroll and focus.
    if(group.length!==ids.length||group.some((id,i)=>id!==ids[i])){
      setGroup(ids);
      selectThumbnail(group.indexOf(current));
    }
    place();
  }
  function thumbnailButton(id){
    const photo=markers[id];
    const button=document.createElement('button');
    button.type='button';
    button.dataset.photo=id;
    button.setAttribute('aria-label',photo.title);
    if(photo.thumbnail){
      const image=document.createElement('img');
      image.alt='';
      image.draggable=false;
      image.src=view.thumbnailUrl(photo);
      button.append(image);
    }
    button.onclick=()=>show(group.indexOf(id));
    return button;
  }
  function setGroup(ids){
    group=ids;
    nav.hidden=ids.length<2;
    // Layout can regroup photos between pointer down and click. Keep each
    // surviving button connected, even when the cover or its index changes.
    const remaining=new Map();
    for(const button of [...nav.children]){
      const id=button.dataset.photo;
      if(!nav.hidden&&ids.includes(id))remaining.set(id,button);
      else{
        if(button===document.activeElement)dismiss.focus({preventScroll:true});
        button.remove();
      }
    }
    if(nav.hidden)return;
    ids.forEach((id,i)=>{
      const button=remaining.get(id)??thumbnailButton(id);
      if(!button.firstElementChild)button.textContent=String(i+1);
      const before=nav.children[i]??null;
      if(button===before)return;
      if(button.isConnected&&nav.moveBefore)nav.moveBefore(button,before);
      else nav.insertBefore(button,before);
    });
  }
  function selectThumbnail(i){
    index=i;
    if(nav.hidden)return;
    for(const button of nav.children)button.setAttribute('aria-pressed',String(button===nav.children[i]));
    const selected=nav.children[i].getBoundingClientRect(),strip=nav.getBoundingClientRect();
    if(selected.left<strip.left)nav.scrollLeft+=selected.left-strip.left;
    if(selected.right>strip.right)nav.scrollLeft+=selected.right-strip.right;
  }
  function show(i){
    layer.hidden=false;
    selectThumbnail(i);
    const id=group[index],{title,capturedAt,period}=markers[id];
    heading.textContent=title;
    time.hidden=!capturedAt&&!period;
    time.removeAttribute('datetime');
    time.textContent=period??'';
    if(capturedAt){
      // Keep the photographer's wall clock regardless of the viewer's time zone.
      time.dateTime=capturedAt;
      time.textContent=capturedAt.slice(0,16).replaceAll('-','.').replace('T',' ');
    }
    content.innerHTML=markers[id].body;
    body.scrollTop=0;
    place();
  }
  function close(){
    if(!active)return;
    const marker=view.markerElement(active);
    active=null;
    view.highlightMarkers([]);
    if(layer.contains(document.activeElement))marker?.focus({preventScroll:true});
    layer.hidden=true;
    content.replaceChildren();
    nav.replaceChildren();
  }
  function escape(event){
    if(event.key==='Escape'&&!document.querySelector('.photo-view[open]'))close();
  }
  dismiss.onclick=close;
  nav.onkeydown=event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const i=Array.from(nav.children).indexOf(event.target);
    const target={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:group.length-1}[event.key];
    nav.children[clamp(target,0,group.length-1)].focus();
  };
  const observer=new ResizeObserver(place);
  observer.observe(popup);
  observer.observe(layer);
  view.map.on('markersplaced',refresh);
  view.map.on('click',close);
  window.addEventListener('keydown',escape);
  return {
    current:()=>active&&group[index],
    restore(id){
      const cover=view.markerCover(id);
      if(!cover)return;
      active=cover;
      setGroup(view.markerGroup(cover));
      view.highlightMarkers([cover]);
      show(group.indexOf(id));
    },
    dispose(){
      observer.disconnect();
      window.removeEventListener('keydown',escape);
    },
    toggle(id){
      if(active===id){close();return false;}
      active=id;
      setGroup(view.markerGroup(id));
      nav.scrollLeft=0;
      view.highlightMarkers([active]);
      show(0);
      dismiss.focus({preventScroll:true});
      return true;
    },
    close
  };
}
