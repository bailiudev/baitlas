import {escapeHTML as h,dateLabel} from './project-loader.js';

export function placeBody(html,event) {
  const body=document.createElement('div');
  body.innerHTML=html;
  body.querySelector('h1')?.remove();
  for(const paragraph of body.querySelectorAll('p')) {
    const link=paragraph.querySelector('a');
    if(link && paragraph.childElementCount===1 && paragraph.textContent.trim()===link.textContent.trim()) paragraph.remove();
  }
  for(const link of body.querySelectorAll('a')) link.replaceWith(...link.childNodes);
  if(event&&body.querySelector('p')?.textContent.trim()!==event.summary) {
    const summary=document.createElement('p');
    summary.textContent=event.summary;
    body.prepend(summary);
  }
  return body.innerHTML;
}

// All selected places use one close control and selection lifecycle. Photo
// stories use the panel title, while reading cards have an inline heading.
export function createCard(panel,onClose){
  const container=panel.querySelector('.story-place');
  const close=panel.querySelector('[data-close-card]');
  const toolbar=close.parentElement;
  close.onclick=onClose;
  panel.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!close.hidden){
      event.stopPropagation();
      onClose();
    }
  });
  function hide(){
    container.hidden=true;
    close.hidden=true;
    toolbar.prepend(close);
  }
  function show({feature,html,event,period}){
    if(feature){
      const when=event?dateLabel(event.date):period;
      container.innerHTML=`<div class="card-topline"><h2>${h(feature.properties.title)}</h2></div>
        ${when?`<p class="place-period">${h(when)}</p>`:''}
        <div class="prose card-body">${placeBody(html,event)}</div>`;
      container.querySelector('.card-topline').append(close);
    }else{
      container.innerHTML=html;
      toolbar.prepend(close);
    }
    container.hidden=false;
    close.hidden=false;
  }
  return {show,hide,close};
}

// A leading image may be wrapped by Markdown and a full-size photo button.
// Ignore hidden stories and stop at the first meaningful text or image.
function leadingImage(content){
  const walker=document.createTreeWalker(content,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
    acceptNode(node){
      if(node.hidden)return NodeFilter.FILTER_REJECT;
      if(node.nodeName==='IMG'||(node.nodeType===Node.TEXT_NODE&&node.textContent.trim()))return NodeFilter.FILTER_ACCEPT;
      return NodeFilter.FILTER_SKIP;
    }
  });
  const first=walker.nextNode();
  return first?.nodeName==='IMG'?first:null;
}

export function fitStoryPhoto(panel,content,height,settings){
  const image=leadingImage(content);
  const previous=panel.querySelector('.sheet-cover');
  if(previous!==image)previous?.classList.remove('sheet-cover');
  if(!image){
    panel.style.removeProperty('--cover-height');
    return;
  }
  image.classList.add('sheet-cover');
  // Measure relative to the start of the article even after it has scrolled.
  const rect=image.getBoundingClientRect();
  const inset=rect.top-panel.getBoundingClientRect().top+content.scrollTop+12;
  const available=Math.min(height*settings.photoFraction,height-settings.minMapHeight);
  const limit=Math.max(height*settings.sheetFraction,available);
  const ratio=Number(image.getAttribute('height'))/Number(image.getAttribute('width'));
  const natural=ratio>0?rect.width*ratio:rect.height;
  // A portrait fits inside the same 4:3 frame as a landscape. This keeps
  // the map usable when switching between photos of different orientations.
  const photoHeight=Math.max(1,Math.min(natural,rect.width*settings.photoFrameRatio,limit-inset));
  panel.style.setProperty('--photo-height',photoHeight+'px');
  panel.style.setProperty('--cover-height',Math.ceil(inset+photoHeight)+'px');
}
