import {t} from './i18n.js';
export function enablePhotos(container){
  document.addEventListener('pointerdown',event=>{
    for(const panel of document.querySelectorAll('.photo-credit[open]')){
      if(!panel.contains(event.target))panel.open=false;
    }
  });
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    const panel=document.querySelector('.photo-credit[open]');
    if(!panel)return;
    event.preventDefault();
    event.stopPropagation();
    panel.open=false;
    panel.querySelector('summary').focus({preventScroll:true});
  });
  container.addEventListener('click',event=>{
    const trigger=event.target.closest('.photo-open');
    if(!trigger)return;
    const thumb=trigger.querySelector('img');
    const dialog=document.createElement('dialog');
    dialog.className='photo-view';
    const ratio=Number(thumb.getAttribute('width'))/Number(thumb.getAttribute('height'));
    dialog.style.setProperty('--photo-ratio',ratio);
    dialog.setAttribute('aria-label',thumb.alt||t('photo'));
    dialog.innerHTML=`<button type="button" aria-label="${t('closePhoto')}" autofocus>×</button>`;
    const preview=new Image();
    preview.src=thumb.currentSrc||thumb.src;
    preview.alt=thumb.alt;
    const credit=trigger.closest('.story-photo')?.querySelector('.photo-credit');
    if(credit){
      const frame=document.createElement('div');
      frame.className='story-photo';
      credit.open=false;
      const copy=credit.cloneNode(true);
      frame.append(preview,copy);
      dialog.append(frame);
    }else dialog.append(preview);
    document.body.append(dialog);
    dialog.querySelector('button').onclick=()=>dialog.close();
    dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
    dialog.onclose=()=>dialog.remove();
    dialog.showModal();

    // Only explicit activation may request the full-size file.
    const original=new Image();
    original.alt=thumb.alt;
    original.src=trigger.dataset.original;
    original.decode().then(()=>{
      if(dialog.open)preview.replaceWith(original);
    }).catch(()=>{ /* Keep the preview when the original is unavailable. */ });
  });
}
