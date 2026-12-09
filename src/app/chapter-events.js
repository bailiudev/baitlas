import {dateLabel,escapeHTML as h} from './project-loader.js';
import {placeBody} from './card-view.js';

export function chapterEntries(chapter,timeline) {
  if(!chapter)return [];
  const entries=timeline.filter(event=>chapter.places.includes(event.marker)&&
    (!event.route||chapter.features.includes(event.route)))
    .map(event=>({id:event.id,place:event.marker,event}));
  const datedPlaces=new Set(entries.map(entry=>entry.place));
  for(const place of chapter.places) {
    if(!datedPlaces.has(place)) entries.push({id:`place:${place}`,place});
  }
  return entries;
}

export function createChapterEvents(container,byId,cards,onToggle) {
  let items=new Map();
  container.addEventListener('click',event=>{
    const summary=event.target.closest('summary');
    if(!summary)return;
    event.preventDefault();
    onToggle(summary.parentElement.dataset.entry);
  });

  return {
    render(entries) {
      items=new Map();
      container.replaceChildren();
      container.hidden=entries.length===0;
      for(const {id,place,event} of entries) {
        const {title,period}=byId.get(place).properties;
        const entry=document.createElement('details');
        entry.className='chapter-event';
        entry.dataset.entry=id;
        const date=event?`<time datetime="${h(event.date)}">${h(dateLabel(event.date))}</time>`:h(period);
        entry.innerHTML=`<summary>
          <span><strong>${h(event?.title||title)}</strong>
            <span class="chapter-event-meta">${date}${event&&title!==event.title?` · ${h(title)}`:''}</span>
          </span>
        </summary><div class="chapter-event-body prose">${placeBody(cards[place],event)}</div>`;
        items.set(id,entry);
        container.append(entry);
      }
    },
    setOpen(expanded){
      for(const [id,entry] of items)entry.open=expanded.has(id);
    },
    reveal(id){
      const summary=items.get(id)?.querySelector('summary');
      if(summary?.getClientRects().length)summary.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  };
}
