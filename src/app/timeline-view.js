import {escapeHTML as h,dateLabel} from './project-loader.js';

export function renderKeyDates(events,onSelect) {
  if(!events.length)return null;
  const details=document.createElement('details');
  details.className='key-dates';
  details.innerHTML=`<summary>Key dates</summary><ol>${events.map(event=>`<li><button type="button" data-event="${h(event.id)}"><time datetime="${h(event.date)}">${h(dateLabel(event.date))}</time><span>${h(event.title)}</span></button></li>`).join('')}</ol>`;
  details.addEventListener('click',event=>{
    const button=event.target.closest('[data-event]');
    if(button)onSelect(button.dataset.event);
  });
  return details;
}
