import {t} from './i18n.js';
import {escapeHTML as h} from './escape.js';
import {closeIcon} from './toolbar-icon.js';
import './atlas-footer.css';

function creditPanel(credits,note){
  const layers=new Map();
  for(const {layer,url,title,label=title} of credits){
    if(!layers.has(layer))layers.set(layer,[]);
    layers.get(layer).push(`<a href="${h(url)}" title="${h(title)}" target="_blank" rel="noopener noreferrer">${h(label)}</a>`);
  }
  const notices=[...new Set(credits.map(s=>s.notice).filter(Boolean))];
  return `<button class="credits-toggle" aria-label="${t('credits')}" title="${t('credits')}" aria-controls="map-credits" aria-expanded="false"><span aria-hidden="true">i</span></button>
    <section id="map-credits" aria-label="${t('credits')}" hidden>
      <button aria-label="${t('closeCredits')}">${closeIcon}</button>
      <h2>${t('sources')}</h2>
      <div class="credits-body">
        ${note?`<p>${h(note)}</p>`:''}
        <dl>${[...layers].map(([layer,links])=>`<dt>${h(layer)}</dt><dd>${links.join('')}</dd>`).join('')}</dl>
        ${notices.length?`<h2>${t('copyright')}</h2>${notices.map(text=>`<small>${h(text)}</small>`).join('')}`:''}
      </div>
    </section>`;
}

export function createAtlasFooter(root,{map:{colors,legend=[],note,sources=[]}},refresh){
  const credits=sources.filter(source=>source.layer);
  if(!legend.length&&!credits.length)return;
  const swatch=({role})=>`<i style="background:${h(colors[role])}" aria-hidden="true"></i>`;
  const river=role=>`<svg aria-hidden="true" viewBox="0 0 24 12">
    <path d="M0 2 Q5 1 8 4 T16 5 T24 5 L24 9 Q21 7 16 10 T7 8 T0 7Z" fill="${h(colors[role])}"/>
    <path d="M0 7 Q4 5 7 8 T16 10 T24 9" fill="none" stroke="${h(colors.riverEdge)}" stroke-width="1.6"/>
  </svg>`;
  const footer=document.createElement('div');
  footer.className='atlas-footer';
  const legendMarkup=legend.length?`
    <button class="legend-open" aria-controls="terrain-key" aria-expanded="false">
      <span>${legend.filter(item=>!item.symbol).slice(-3).map(swatch).join('')}</span>${t('legend')}
    </button>
    <div id="terrain-key" role="group" aria-label="${t('mapLegend')}">
      ${legend.map(({role,label,symbol},index)=>`<span class="terrain-item">
        ${symbol==='river'?river(role):swatch({role})}${h(label)}
        ${index===legend.length-1?`<button class="legend-close" aria-label="${t('collapseLegend')}" aria-expanded="true"></button>`:''}
      </span>`).join('')}
    </div>`:'';
  footer.innerHTML=legendMarkup+(credits.length?creditPanel(credits,note):'');
  root.append(footer);
  const key=footer.querySelector('#terrain-key');
  const open=footer.querySelector('.legend-open');
  const close=footer.querySelector('.legend-close');
  const info=footer.querySelector('.credits-toggle');
  const panel=footer.querySelector('#map-credits');
  let expanded=false;
  function toggleLegend(show){
    expanded=show;
    refresh();
    (show?close:open)?.focus({preventScroll:true});
  }
  if(open)open.onclick=()=>toggleLegend(true);
  if(close)close.onclick=()=>toggleLegend(false);
  function showCredits(show,focus=true){
    if(!panel)return;
    panel.hidden=!show;
    info.setAttribute('aria-expanded',String(show));
    if(focus)(show?panel.querySelector('button'):info).focus({preventScroll:true});
  }
  if(info){
    info.onclick=()=>showCredits(panel.hidden);
    panel.querySelector('button').onclick=()=>showCredits(false);
  }
  function dismiss(event){
    if(panel&&!panel.hidden&&!panel.contains(event.target)&&!info.contains(event.target))showCredits(false,false);
  }
  function escape(event){
    if(event.key!=='Escape')return;
    if(panel&&!panel.hidden)showCredits(false);
    else if(expanded)toggleLegend(false);
  }
  document.addEventListener('pointerdown',dismiss);
  document.addEventListener('keydown',escape);

  return {
    dispose(){
      document.removeEventListener('pointerdown',dismiss);
      document.removeEventListener('keydown',escape);
    },
    layout(height){
      footer.style.setProperty('--footer-room',Math.max(60,height-56)+'px');
      // Measure the uncollapsed key after reserving the credits hit area.
      if(key){
        open.hidden=true;
        key.hidden=false;
        if(close)close.hidden=true;
        const rows=new Set([...key.children].map(item=>item.offsetTop)).size;
        const compact=rows>2 || (rows>1 && (footer.clientWidth<460 || height<340));
        if(!compact)expanded=false;
        open.hidden=!compact||expanded;
        key.hidden=compact&&!expanded;
        if(close)close.hidden=!expanded;
      }
      const size=footer.offsetHeight;
      footer.style.setProperty('--credits-room',Math.max(60,height-size)+'px');
      return size;
    },
    hide(hidden){
      footer.hidden=hidden;
      if(hidden)showCredits(false,false);
    }
  };
}
