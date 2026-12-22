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

export function createCard(container,onClose) {
  container.addEventListener('click',e=>{
    if(e.target.closest('[data-close-card]'))onClose();
  });
  container.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}});
  return {hide(){container.hidden=true;},show(feature,html,event,period) {
    const when=event?dateLabel(event.date):period;
    container.innerHTML=`<div class="card-topline"><h2>${h(feature.properties.title)}</h2><button type="button" class="close-button" data-close-card aria-label="Close place card">×</button></div>
      ${when?`<p class="place-period">${h(when)}</p>`:''}
      <div class="prose card-body">${placeBody(html,event)}</div>`;
    container.hidden=false;
  }};
}
