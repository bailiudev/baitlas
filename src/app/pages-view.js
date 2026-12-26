import {world,worldPosition} from './world.js';
import {escapeHTML as h,versionedAsset} from './project-loader.js';

export const projectURL=project=>project.url||`${encodeURIComponent(project.id)}/`;
export const inCollection=(project,collection)=>project.category.toLowerCase()===collection;

function worldMap(projects){
  const points=projects.filter(p=>p.home?.anchor).map(p=>{
    const [x,y]=worldPosition(p.home.anchor);
    return `<span class="world-point" style="left:${100*x}%;top:${100*y}%"></span>`;
  });
  return `<div class="world-map" aria-hidden="true"><div class="world-track">
    <div class="world-tile">
      <img src="${h(versionedAsset('resources/world.webp'))}" alt="">
      ${points.join('')}
    </div>
  </div></div>`;
}

function fitWorldMap(map){
  const track=map.firstElementChild;
  const tile=track.firstElementChild;
  function fit(){
    const width=map.clientHeight*world.width/world.height;
    if(!width)return;
    track.style.width=width+'px';
    track.style.animationDuration=width/10+'s';
    // Allow for the initial offset and a full tile of leftward travel.
    const count=Math.ceil(map.clientWidth/width)+3;
    while(track.childElementCount<count)track.append(tile.cloneNode(true));
    while(track.childElementCount>count)track.lastElementChild.remove();
  }
  fit();
  new ResizeObserver(fit).observe(map);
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
  container.innerHTML=`${worldMap(catalog)}<div class="directory-page">${rows.map(({collection,projects})=>row(collection,projects)).join('')||'<p class="directory-empty">Projects are on their way.</p>'}</div>`;
  fitWorldMap(container.querySelector('.world-map'));
  for(const image of container.querySelectorAll('.directory-image img')){
    image.addEventListener('error',()=>{image.hidden=true;});
    if(image.complete&&!image.naturalWidth)image.hidden=true;
  }
  const y=Number(sessionStorage.getItem('baitlas-content-y'));if(Number.isFinite(y))requestAnimationFrame(()=>scrollTo(0,y));
  addEventListener('pagehide',()=>sessionStorage.setItem('baitlas-content-y',String(scrollY)),{once:true});
}
