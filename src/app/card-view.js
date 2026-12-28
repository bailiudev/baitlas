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
    const when=event?dateLabel(event.date):period;
    container.innerHTML=`<div class="card-topline"><h2>${h(feature.properties.title)}</h2></div>
      ${when?`<p class="place-period">${h(when)}</p>`:''}
      <div class="prose card-body">${placeBody(html,event)}</div>`;
    container.querySelector('.card-topline').append(close);
    container.hidden=false;
    close.hidden=false;
  }
  return {show,hide,close};
}
