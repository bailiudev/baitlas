import {escapeHTML as h,dateLabel} from './project-loader.js';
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
    gallery=features.map(({properties:p})=>({title:p.title,image:`resources/projects/${h(projectId)}/${h(p.image)}`,thumbnail:`resources/projects/${h(projectId)}/${h(p.thumbnail)}`}));
    index=0;
    container.classList.add('photo-card','photo-gallery');
    container.innerHTML=`<div class="card-topline"><span class="eyebrow">PHOTO GALLERY · ${gallery.length} PHOTOS</span><button class="close-button" data-close-card aria-label="Close photo gallery">×</button></div><img class="gallery-main" src="${gallery[0].image}" alt="${h(gallery[0].title)}"><div class="gallery-controls"><button data-gallery-step="-1" aria-label="Previous photo">←</button><span class="gallery-position" aria-live="polite">1 of ${gallery.length}</span><button data-gallery-step="1" aria-label="Next photo">→</button></div><p class="gallery-caption">${h(gallery[0].title)}</p><div class="gallery-thumbs">${gallery.map((item,i)=>`<button data-gallery-index="${i}" aria-label="Show photo ${i+1} of ${gallery.length}" aria-pressed="${i===0}"><img src="${item.thumbnail}" alt=""></button>`).join('')}</div>`;
    container.hidden=false;
  }};
}
