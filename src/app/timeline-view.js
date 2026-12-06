import {escapeHTML as h,dateLabel} from './project-loader.js';

export function createTimeline(container,events,onSelect) {
  container.innerHTML=events.length?events.map(event=>{
    const full=dateLabel(event.date);
    const short=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(`${event.date}T00:00:00Z`));
    return `<li><button class="timeline-event" data-event="${h(event.id)}" aria-label="${h(full)}: ${h(event.title)}" title="${h(full)} · ${h(event.title)}" aria-pressed="false"><span class="timeline-dot" aria-hidden="true"></span><span class="event-date">${h(short)}<small>${h(event.date.slice(0,4))}</small></span></button></li>`;
  }).join(''):'<li class="timeline-empty">No dated moments</li>';
  container.addEventListener('click',event=>{const button=event.target.closest('[data-event]');if(button)onSelect(button.dataset.event);});
  return {select(id) {
    for(const button of container.querySelectorAll('[data-event]')) {
      const active=button.dataset.event===id;
      button.classList.toggle('selected',active);
      button.setAttribute('aria-pressed',String(active));
      if(active)button.scrollIntoView({block:'nearest',inline:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    }
  }};
}
