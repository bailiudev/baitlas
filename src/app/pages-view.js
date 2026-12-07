import {escapeHTML as h,versionedAsset} from './project-loader.js';

export const projectURL=project=>project.url||`${project.category.toLowerCase()}/${encodeURIComponent(project.id)}/`;
export const inCollection=(project,collection)=>project.category.toLowerCase()===collection;

function card(project){
  const meta=[project.region,project.period].filter(Boolean).join(' · ');
  return `<li class="directory-item"><a class="directory-card" href="${h(projectURL(project))}" data-project-id="${h(project.id)}"><span class="directory-image">${project.thumbnail?`<img src="${h(versionedAsset(project.thumbnail))}" alt="" width="640" height="360" loading="lazy">`:''}</span><span class="directory-card-title">${h(project.title)}</span>${meta?`<span class="directory-card-meta">${h(meta)}</span>`:''}</a></li>`;
}
function row(collection,projects){
  const id=`row-${collection.id}`;
  return `<section class="directory-section" aria-labelledby="${h(id)}"><div class="directory-row-head"><h2 id="${h(id)}">${h(collection.title)}</h2><div class="directory-arrows"><button type="button" data-row-step="-1" aria-label="Scroll ${h(collection.title)} left">←</button><button type="button" data-row-step="1" aria-label="Scroll ${h(collection.title)} right">→</button></div></div><ul class="directory-row" tabindex="0" aria-label="${h(collection.title)} projects">${projects.map(card).join('')}</ul></section>`;
}
export function renderCollection(container,catalog,config={}) {
  const byId=new Map(catalog.map(p=>[p.id,p]));
  let collections=Array.isArray(config.collections)?config.collections:[];
  if(!collections.length)collections=[{id:'all',title:'All projects',projects:catalog.map(p=>p.id)}];
  const rows=collections.map(collection=>({collection,projects:[...new Set(collection.projects||[])].map(id=>byId.get(id)).filter(Boolean)})).filter(item=>item.projects.length);
  const covered=new Set(rows.flatMap(row=>row.projects.map(p=>p.id)));
  const remaining=catalog.filter(p=>!covered.has(p.id));
  if(remaining.length)rows.push({collection:{id:'all-projects',title:'All projects'},projects:remaining});
  container.innerHTML=`<div class="directory-page"><header class="directory-heading"><p class="eyebrow">THE ATLAS</p><h1>Content</h1><p>Explore every project, anchored in place.</p></header>${rows.map(({collection,projects})=>row(collection,projects)).join('')||'<p class="directory-empty">Projects are on their way.</p>'}</div>`;
  for(const image of container.querySelectorAll('.directory-image img')){
    image.addEventListener('error',()=>{image.hidden=true;});
    if(image.complete&&!image.naturalWidth)image.hidden=true;
  }
  for(const section of container.querySelectorAll('.directory-section')){
    const track=section.querySelector('.directory-row');
    const buttons=[...section.querySelectorAll('[data-row-step]')];
    const update=()=>{const end=track.scrollWidth-track.clientWidth;buttons[0].disabled=track.scrollLeft<2;buttons[1].disabled=track.scrollLeft>=end-2||end<2;};
    buttons.forEach(button=>button.addEventListener('click',()=>track.scrollBy({left:Number(button.dataset.rowStep)*Math.max(track.clientWidth*.85,230),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})));
    track.addEventListener('scroll',update,{passive:true});
    new ResizeObserver(update).observe(track);
    update();
    const key=`baitlas-row-${section.querySelector('h2').id}`;
    const saved=Number(sessionStorage.getItem(key));if(Number.isFinite(saved))track.scrollLeft=saved;
    track.addEventListener('scroll',()=>sessionStorage.setItem(key,String(track.scrollLeft)),{passive:true});
    let touchX=null,moved=false;
    track.addEventListener('touchstart',e=>{touchX=e.touches[0]?.clientX;moved=false;},{passive:true});
    track.addEventListener('touchmove',e=>{if(touchX!==null&&Math.abs(e.touches[0].clientX-touchX)>8)moved=true;},{passive:true});
    track.addEventListener('click',e=>{if(moved){e.preventDefault();moved=false;}},true);
  }
  const y=Number(sessionStorage.getItem('baitlas-content-y'));if(Number.isFinite(y))requestAnimationFrame(()=>scrollTo(0,y));
  addEventListener('pagehide',()=>sessionStorage.setItem('baitlas-content-y',String(scrollY)),{once:true});
}
export function renderAbout(container) {
  const section=container.querySelector('.about-page');
  const title=section.querySelector('h1');
  const eyebrow=section.firstElementChild;
  if(eyebrow?.tagName==='P')eyebrow.classList.add('eyebrow');
  const body=document.createElement('div');body.className='about-copy prose';
  if(title)while(title.nextSibling)body.append(title.nextSibling);
  body.querySelector('p')?.classList.add('about-lead');
  body.querySelector('p:last-child > a:only-child')?.classList.add('underlined-link');
  section.append(body);
}
