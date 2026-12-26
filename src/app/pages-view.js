import {world,worldPosition} from './world.js';
import {escapeHTML as h,versionedAsset} from './project-loader.js';

export const projectURL=project=>project.url||`${encodeURIComponent(project.id)}/`;
export const inCollection=(project,collection)=>project.category.toLowerCase()===collection;

function worldMap(projects){
  const points=projects.filter(p=>p.home?.anchor).map(p=>{
    const [x,y]=worldPosition(p.home.anchor);
    const name=h(p.home.title||p.title);
    return `<a class="world-point" data-anchor-id="${h(p.id)}" href="${h(projectURL(p))}" aria-label="${name}" title="${name}"
      style="left:${100*x}%;top:${100*y}%"></a>`;
  });
  return points.length?`<nav class="world-map" aria-label="Projects by location">
    <img src="${h(versionedAsset('resources/world.webp'))}" alt="" width="${world.width*10}" height="${world.height*10}">
    ${points.join('')}
  </nav>`:'';
}

// Reserve the first row and the next heading, including wrapped captions.
// Only change width: the map image always uses its intrinsic aspect ratio.
function fitWorldMap(container){
  const map=container.querySelector('.world-map');
  const [first,second]=container.querySelectorAll('.directory-section');
  if(!map||!first)return;
  const end=second?.querySelector('.directory-row-head')??first;
  function fit(){
    const reserved=end.getBoundingClientRect().bottom+scrollY-map.getBoundingClientRect().height;
    const height=Math.max(90,innerHeight-reserved-11);
    map.style.maxWidth=height*world.width/world.height+'px';
  }
  fit();
  const observer=new ResizeObserver(fit);
  observer.observe(first);
  observer.observe(end);
  addEventListener('resize',fit);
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
  fitWorldMap(container);
  const points=new Map([...container.querySelectorAll('.world-point')].map(point=>[point.dataset.anchorId,point]));
  let hovered,focused;
  function highlight(){
    const current=hovered??focused;
    for(const [id,point] of points)point.classList.toggle('highlighted',id===current);
  }
  for(const link of container.querySelectorAll('.directory-card')){
    link.addEventListener('pointerenter',()=>{hovered=link.dataset.projectId;highlight();});
    link.addEventListener('pointerleave',()=>{hovered=undefined;highlight();});
    link.addEventListener('focus',()=>{focused=link.dataset.projectId;highlight();});
    link.addEventListener('blur',()=>{focused=undefined;highlight();});
  }
  for(const image of container.querySelectorAll('.directory-image img')){
    image.addEventListener('error',()=>{image.hidden=true;});
    if(image.complete&&!image.naturalWidth)image.hidden=true;
  }
  const y=Number(sessionStorage.getItem('baitlas-content-y'));if(Number.isFinite(y))requestAnimationFrame(()=>scrollTo(0,y));
  addEventListener('pagehide',()=>sessionStorage.setItem('baitlas-content-y',String(scrollY)),{once:true});
}
