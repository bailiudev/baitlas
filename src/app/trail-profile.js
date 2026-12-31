import {t,language,elevation} from './i18n.js';
import L from 'leaflet';
import {escapeHTML as h} from './escape.js';
import './trail-profile.css';

const pad=n=>String(n).padStart(2,'0');
function clock(seconds){
  const minutes=Math.floor(seconds/60);
  return `${pad(Math.floor(minutes/60))}:${pad(minutes%60)}`;
}

function summary(chart,start,end){
  chart.querySelector('time span').textContent=` ${clock(start)}~${clock(end)}`;
  const [length,gain]=chart.dataset.stats.split(' · ');
  const elapsed=Math.round((end-start)/60);
  const value=s=>h(s).replace(/ (mi|ft|公里|米)$/,' <small>$1</small>');
  const stat=(label,icon,number)=>`<span title="${label}"><svg viewBox="0 0 24 24" role="img" aria-label="${label}">${icon}</svg><b>${number}</b></span>`;
  return `<div class="profile-stats">
    ${stat(t('distance'),'<circle cx="5" cy="18" r="2.4"/><circle cx="19" cy="6" r="2.4"/><path d="M7.4 18H16a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h8.6"/>',value(length))}
    ${stat(t('gain'),'<path d="M2 19 9 6l4 7 3-5 6 11H2Z M6.8 10.2 9 12l2.1-1.9"/>',value(gain))}
    ${stat(t('elapsed'),'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',`${Math.floor(elapsed/60)}<small>${t('hours')}</small> ${pad(elapsed%60)}<small>${t('minutes')}</small>`)}
  </div>`;
}

// Prefer a position close to the cursor that leaves the elevation line visible.
function placeTip(tip,plot,x,y,points){
  const w=tip.offsetWidth,h=tip.offsetHeight,width=plot.clientWidth,height=plot.clientHeight;
  const clamp=(v,max)=>Math.max(0,Math.min(max,v));
  const px=x*width,py=y*height;
  let best=Infinity;
  for(const dx of [12,-w-12,-w/2]){
    const left=clamp(px+dx,width-w);
    for(const dy of [-h/2,-h-12,12,-height,height]){
      const top=clamp(py+dy,height-h);
      let score=Math.hypot(left+w/2-px,top+h/2-py);
      if(px>left-8&&px<left+w+8&&py>top-8&&py<top+h+8)score+=10000;
      for(const [a,b] of points){
        if(a*width>left-4&&a*width<left+w+4&&b*height>top-5&&b*height<top+h+5)score+=30;
      }
      if(score<best){
        best=score;
        tip.style.left=left+'px';
        tip.style.top=top+'px';
      }
    }
  }
}

export function createProfile(chart,map,route){
  const samples=JSON.parse(chart.dataset.samples);
  const coords=route.path;
  const [total,,end]=samples.at(-1);
  const vertical=language==='zh'?1:.3048;
  const horizontal=language==='zh'?1000:1609.344;
  const elevations=samples.map(p=>p[1]/vertical);
  const min=Math.min(...elevations),max=Math.max(...elevations);
  const step=[50,100,200,500,1000].find(n=>max-min<=6*n)||2000;
  const low=Math.floor(min/step)*step,high=Math.max(low+step,Math.ceil(max/step)*step);
  const y=z=>(high-z/vertical)/(high-low);
  const points=samples.map(([d,z])=>[d/total,y(z)]);
  const path=points.map(([x,y])=>(1000*x).toFixed(2)+','+(100*y).toFixed(2)).join(' ');
  const distance=total/horizontal;
  const interval=[.5,1,2,4,5,10].find(n=>distance<=5.5*n)||20;
  let grid='';
  for(let v=low;v<=high;v+=step){
    grid+=`<div class="profile-level" style="top:${100*(high-v)/(high-low)}%"><span>${v.toLocaleString('en-US')}${v===high?' '+t('heightUnit'):''}</span></div>`;
  }
  for(let v=0;v<=distance;v+=interval){
    grid+=`<div class="profile-mile" style="left:${100*v/distance}%"><span>${v}${v===0?' '+t('distanceUnit'):''}</span></div>`;
  }
  chart.style.setProperty('--trail',route.color);
  chart.insertAdjacentHTML('beforeend',summary(chart,samples[0][2],end)+`
    <div class="profile-plot" tabindex="0" role="slider" aria-label="${t('along')}" aria-valuemin="0" aria-valuemax="${total}">
      ${grid}
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        <polygon points="0,100 ${path} 1000,100" fill="var(--trail)" opacity=".24"/>
        <polyline points="${path}" fill="none" stroke="var(--curve)" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      </svg>
      <div class="profile-guide"><i></i></div>
      <div class="profile-tip" aria-hidden="true" hidden>${t('dist')}<b></b>${t('elev')}<b></b>${t('grade')}<b></b>${t('time')}<b></b></div>
    </div>`);
  const plot=chart.querySelector('.profile-plot');
  const guide=plot.querySelector('.profile-guide');
  const tip=plot.querySelector('.profile-tip');
  const values=tip.querySelectorAll('b');
  const marker=L.marker([coords[0][1],coords[0][0]],{interactive:false,keyboard:false,zIndexOffset:2000,
    icon:L.divIcon({className:'profile-marker',iconSize:[16,16]})}).addTo(map);
  marker.getElement().style.background=route.color;

  function sample(d){
    let i=1;
    while(i<samples.length-1&&samples[i][0]<d)i++;
    const [start,z,t]=samples[i-1];
    const fraction=(d-start)/(samples[i][0]-start);
    const mix=(a,b)=>a+(b-a)*fraction;
    return {height:mix(z,samples[i][1]),time:mix(t,samples[i][2]),
      point:[1,0].map(k=>mix(coords[i-1][k],coords[i][k]))};
  }

  let pinned=false,drag=null,current=0;
  function show(d,active=true){
    current=Math.min(total,Math.max(0,d));
    const {height,time,point}=sample(current);
    // Estimate grade across 100 m to avoid point-to-point GPS noise.
    const a=Math.max(0,current-50),b=Math.min(total,current+50);
    const grade=Math.round(100*(sample(b).height-sample(a).height)/(b-a));
    const readings=[(current/horizontal).toFixed(1)+' '+t('distanceUnit'),elevation(height),`${grade>0?'+':''}${grade}%`,clock(time)];
    plot.setAttribute('aria-valuenow',current);
    plot.setAttribute('aria-valuetext',`${readings[0]} · ${readings[1]} · ${t('grade')} ${readings[2]} · ${t('time')} ${readings[3]}`);
    guide.style.left=current/total*100+'%';
    guide.firstElementChild.style.top=y(height)*100+'%';
    marker.setLatLng(point);
    tip.hidden=!active;
    if(active){
      values.forEach((v,i)=>v.textContent=readings[i]);
      placeTip(tip,plot,current/total,y(height),points);
    }
  }
  function clear(){
    pinned=false;
    drag=null;
    show(0,false);
  }
  clear();
  const resize=new ResizeObserver(()=>{if(!tip.hidden)show(current);});
  resize.observe(plot);
  function seek(event){
    const box=plot.getBoundingClientRect();
    show(total*(event.clientX-box.left)/box.width);
  }
  plot.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    plot.setPointerCapture(e.pointerId);
    drag={x:e.clientX,release:pinned&&Math.abs(current/total*plot.clientWidth-e.clientX+plot.getBoundingClientRect().left)<12};
    seek(e);
  };
  plot.onpointermove=e=>{
    if(!e.isPrimary)return;
    if(drag&&Math.abs(e.clientX-drag.x)>4)drag.release=false;
    if(drag||(!pinned&&e.pointerType==='mouse'))seek(e);
  };
  plot.onpointerup=e=>{
    if(!drag||!e.isPrimary)return;
    if(drag.release)return clear();
    seek(e);
    pinned=true;
    drag=null;
  };
  plot.onpointercancel=clear;
  plot.onpointerleave=()=>{if(!pinned&&!drag)clear();};
  plot.onkeydown=e=>{
    const next={ArrowRight:current+50,ArrowUp:current+50,ArrowLeft:current-50,ArrowDown:current-50,Home:0,End:total}[e.key];
    if(next===undefined)return;
    e.preventDefault();
    pinned=true;
    show(next);
  };
  plot.onblur=clear;
  const escape=e=>{if(e.key==='Escape')clear();};
  document.addEventListener('keydown',escape);
  return {clear,dispose(){
    resize.disconnect();
    document.removeEventListener('keydown',escape);
  }};
}
