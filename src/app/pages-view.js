import {worldPosition} from './world.js';
import {escapeHTML as h,versionedAsset} from './project-loader.js';

export const projectURL=project=>project.url||`${encodeURIComponent(project.id)}/`;
export const inCollection=(project,collection)=>project.category.toLowerCase()===collection;

function worldMap(projects){
  const points=projects.filter(p=>p.home?.anchor).map(p=>{
    const [x,y]=worldPosition(p.home.anchor);
    const name=h(p.home.title||p.title);
    return `<a class="world-point" href="${h(projectURL(p))}" aria-label="${name}" title="${name}"
      style="left:${100*x}%;top:${100*y}%"></a>`;
  });
  return points.length?`<nav class="world-map" aria-label="Projects by location">
    <img src="${h(versionedAsset('resources/world.webp'))}" alt="" width="2880" height="1320">
    ${points.join('')}
  </nav>`:'';
}

function card(project){
  const meta=project.home?.subtitle??[project.region,project.period].filter(Boolean).join(' · ');
  const image=(src,cls)=>src?`<img class="${cls}" src="${h(versionedAsset(src))}" alt="" loading="lazy">`:'';
  return `<li class="directory-item">
    <a class="directory-card" href="${h(projectURL(project))}" data-project-id="${h(project.id)}">
      <span class="directory-image">
        ${image(project.cover,'directory-cover')}
        ${image(project.thumbnail,'directory-inset')}
      </span>
      <span class="directory-card-title">${h(project.home?.title||project.title)}</span>
      ${meta?`<span class="directory-card-meta">${h(meta)}</span>`:''}
    </a>
  </li>`;
}
function row(collection,projects){
  const id=`row-${collection.id}`;
  return `<section class="directory-section" aria-labelledby="${h(id)}"><div class="directory-row-head"><h2 id="${h(id)}">${h(collection.title)}</h2></div><ul class="directory-row" aria-label="${h(collection.title)} projects">${projects.map(card).join('')}</ul></section>`;
}
export function renderCollection(container,catalog,config={}) {
  const byId=new Map(catalog.map(p=>[p.id,p]));
  let collections=Array.isArray(config.collections)?config.collections:[];
  if(!collections.length)collections=[{id:'all',title:'All projects',projects:catalog.map(p=>p.id)}];
  const rows=collections.map(collection=>({collection,projects:[...new Set(collection.projects||[])].map(id=>byId.get(id)).filter(Boolean)})).filter(item=>item.projects.length);
  container.innerHTML=`<div class="directory-page">${worldMap(catalog)}${rows.map(({collection,projects})=>row(collection,projects)).join('')||'<p class="directory-empty">Projects are on their way.</p>'}</div>`;
  for(const image of container.querySelectorAll('.directory-image img')){
    image.addEventListener('error',()=>{image.hidden=true;});
    if(image.complete&&!image.naturalWidth)image.hidden=true;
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
