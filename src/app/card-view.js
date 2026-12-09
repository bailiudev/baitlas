import {escapeHTML as h,dateLabel,versionedAsset} from './project-loader.js';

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
  let gallery=null,index=0;
  container.addEventListener('click',e=>{
    if(e.target.closest('[data-close-card]')){close();return;}
    const step=e.target.closest('[data-gallery-step]');
    const item=e.target.closest('[data-gallery-index]');
    if(step)showGalleryIndex(index+Number(step.dataset.galleryStep));
    if(item)showGalleryIndex(Number(item.dataset.galleryIndex));
  });
  container.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();close();}});
  function hide(){container.hidden=true;gallery=null;}
  function close(){hide();onClose();}
  function showGalleryIndex(next){
    if(!gallery)return;
    index=(next+gallery.length)%gallery.length;
    const item=gallery[index],image=container.querySelector('.gallery-main');
    image.src=item.image;image.alt=item.title;
    container.querySelector('.gallery-caption').textContent=item.title;
    container.querySelector('.gallery-position').textContent=`${index+1} of ${gallery.length}`;
    container.querySelectorAll('[data-gallery-index]').forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
    const thumbs=container.querySelector('.gallery-thumbs');
    const thumb=thumbs.querySelector(`[data-gallery-index="${index}"]`).getBoundingClientRect();
    const row=thumbs.getBoundingClientRect();
    thumbs.scrollLeft+=Math.min(0,thumb.left-row.left)+Math.max(0,thumb.right-row.right);
  }
  return {hide,close,show(feature,html,event,period) {
    gallery=null;
    container.classList.toggle('photo-card',!!feature.properties.photo);
    container.classList.remove('photo-gallery');
    const when=event?dateLabel(event.date):period;
    container.innerHTML=`<div class="card-topline"><h2>${h(feature.properties.title)}</h2><button type="button" class="close-button" data-close-card aria-label="Close place card">×</button></div>
      ${when?`<p class="place-period">${h(when)}</p>`:''}
      <div class="prose card-body">${placeBody(html,event)}</div>`;
    container.hidden=false;
  },showGallery(features,projectId){
    gallery=features.map(({properties:p})=>({title:p.title,image:versionedAsset(`resources/projects/${projectId}/${p.image}`),thumbnail:versionedAsset(`resources/projects/${projectId}/${p.thumbnail}`)}));
    index=0;
    container.classList.add('photo-card','photo-gallery');
    container.innerHTML=`<div class="card-topline"><h2>Photo gallery</h2><button type="button" class="close-button" data-close-card aria-label="Close photo gallery">×</button></div><img class="gallery-main" src="${gallery[0].image}" alt="${h(gallery[0].title)}"><div class="gallery-controls"><button data-gallery-step="-1" aria-label="Previous photo">←</button><span class="gallery-position" aria-live="polite">1 of ${gallery.length}</span><button data-gallery-step="1" aria-label="Next photo">→</button></div><p class="gallery-caption">${h(gallery[0].title)}</p><div class="gallery-thumbs">${gallery.map((item,i)=>`<button data-gallery-index="${i}" aria-label="Show photo ${i+1} of ${gallery.length}" aria-pressed="${i===0}"><img src="${item.thumbnail}" alt=""></button>`).join('')}</div>`;
    container.hidden=false;
  }};
}
