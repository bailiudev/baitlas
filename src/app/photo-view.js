export function enablePhotos(container){
  container.addEventListener('click',event=>{
    const trigger=event.target.closest('.photo-open');
    if(!trigger)return;
    const thumb=trigger.querySelector('img');
    const dialog=document.createElement('dialog');
    dialog.className='photo-view';
    const ratio=Number(thumb.getAttribute('width'))/Number(thumb.getAttribute('height'));
    dialog.style.setProperty('--photo-ratio',ratio);
    dialog.setAttribute('aria-label',thumb.alt||'Photo');
    dialog.innerHTML='<button type="button" aria-label="Close photo" autofocus>×</button>';
    const preview=new Image();
    preview.src=thumb.currentSrc||thumb.src;
    preview.alt=thumb.alt;
    dialog.append(preview);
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
