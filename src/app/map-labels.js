import {layoutPoints} from './layout.js';
import {tripSymbol} from './trip-symbol.js';
import {escapeHTML as h} from './project-loader.js';

const svgNS = 'http://www.w3.org/2000/svg';
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
export function createMapLabels(container, map, getArea, onSelect, view) {
  const leaders = document.createElementNS(svgNS, 'svg');
  leaders.setAttribute('aria-hidden', 'true');
  container.append(leaders);
  let entries = [],days = [];
  let selected = new Set();
  let frame = 0;

  function place() {
    const area=getArea();
    const {points,routes,roads}=view.layoutInput();
    for(const entry of entries){
      const {button,title,period,point,badge,id,coordinates:[lon,lat]}=entry;
      const name=button.querySelector('strong'),subtitle=button.querySelector('span');
      const variants=[];
      function measure(text,detail){
        if(name.textContent!==text)name.textContent=text;
        if(subtitle)subtitle.hidden=!detail;
        variants.push({text,detail,width:button.offsetWidth,height:button.offsetHeight});
      }
      measure(title,!!period);
      if(period)measure(title,false);
      if(point?.label?.short&&point.label.short!==title)measure(point.label.short,false);
      const {x,y}=map.latLngToContainerPoint([lat,lon]);
      points.push({id,x,y,icon:badge,variants,route:point?.route,priority:point?.priority??entry.priority});
    }
    const level=map.getZoom();
    for(const {point,node} of days){
      const {id,position:[lon,lat],priority,zoom,offset,tolerance,line}=point;
      if(level<(zoom?.min??0)||level>(zoom?.max??Infinity))continue;
      const {x,y}=map.latLngToContainerPoint([lat,lon]);
      points.push({id,x,y,priority,route:line,offset,tolerance,
        badge:{width:node.offsetWidth,height:node.offsetHeight}});
    }
    const pane=map.getContainer(),origin=pane.getBoundingClientRect();
    const names=pane.querySelectorAll('.atlas-label span,.geographic-label span');
    // Reset previous offsets together before measuring geographic anchors.
    for(const node of names)if(node.style.translate)node.style.translate='';
    for(const node of names){
      const {id,full,short,priority}=node.dataset;
      const {direction}=node.dataset;
      const style=getComputedStyle(node);
      const gap=parseFloat(style.getPropertyValue('--label-gap'))*parseFloat(style.fontSize)||0;
      const locator=node.previousElementSibling?.matches('.locator');
      const fixed=[];
      for(const text of short?[full,short]:[null]){
        if(text)node.textContent=text;
        const r=(node.querySelector('text')||node).getBoundingClientRect();
        if(!r.width)continue;
        const x=r.left-origin.left+r.width/2,y=r.top-origin.top+r.height/2;
        const w=r.width/2,h=r.height/2;
        // Only the name moves. Reserve both the ink and the geographic anchor.
        const offsets=locator?[[0,-h-6],[w+6,0],[-w-6,0],[0,h+6]]:[[0,0]];
        for(const [dx,dy] of offsets){
          const box={gap,left:x+dx-w,top:y+dy-h,right:x+dx+w,bottom:y+dy+h};
          if(locator){
            box.left=Math.min(box.left,x-4);
            box.right=Math.max(box.right,x+4);
            box.top=Math.min(box.top,y-4);
            box.bottom=Math.max(box.bottom,y+4);
          }
          fixed.push({text,dx,dy,box});
        }
      }
      points.push({id:'geo:'+id,priority:Number(priority),fixed,
        tolerance:locator?0:Number(node.dataset.tolerance||0),
        direction:direction===undefined?undefined:Number(direction)});
    }
    const layout=layoutPoints({points,routes,roads,area,
      leader:parseFloat(getComputedStyle(pane).getPropertyValue('--map-leader'))||16});
    view.renderPhotos(layout);
    for(const {point,node} of days){
      const box=layout.get(point.id)?.box;
      node.style.visibility=box?'':'hidden';
      if(box){
        node.style.left=box.left+'px';
        node.style.top=box.top+'px';
      }
    }
    for(const node of names){
      const placed=layout.get('geo:'+node.dataset.id);
      node.style.visibility=placed?'':'hidden';
      if(node.previousElementSibling?.matches('.locator'))node.previousElementSibling.style.visibility=node.style.visibility;
      if(placed?.dx||placed?.dy)node.style.translate=`${placed.dx}px ${placed.dy}px`;
      if(placed?.text)node.textContent=placed.text;
    }
    for(const {id,button,line,dot,badge} of entries){
      const {anchor,box,variant}=layout.get(id)||{};
      button.style.visibility=box?'':'hidden';
      line.style.visibility=(badge?anchor:box)?'':'hidden';
      dot.style.visibility=anchor&&!anchor.hidden?'':'hidden';
      if(!anchor)continue;
      const {x,y,base}=anchor;
      if(badge)dot.setAttribute('transform',`translate(${x} ${y})`);
      else{
        dot.setAttribute('cx',x);
        dot.setAttribute('cy',y);
      }
      if(badge||box){
        line.setAttribute('x1',base?.x??x);
        line.setAttribute('y1',base?.y??y);
        line.setAttribute('x2',badge?x:clamp(x,box.left,box.right));
        line.setAttribute('y2',badge?y:clamp(y,box.top,box.bottom));
      }
      if(!box)continue;
      const name=button.querySelector('strong');
      if(name.textContent!==variant.text)name.textContent=variant.text;
      const subtitle=button.querySelector('span');
      if(subtitle)subtitle.hidden=!variant.detail;
      button.style.left=box.left+'px';
      button.style.top=box.top+'px';
    }
  }

  function schedule() {
    if(frame)return;
    frame = requestAnimationFrame(()=>{
      frame=0;
      place();
    });
  }

  function select(ids) {
    selected = new Set(ids);
    for (const entry of entries) {
      if (entry.kind === 'place') entry.button.setAttribute('aria-pressed', String(selected.has(entry.id)));
      entry.dot.classList.toggle('selected', selected.has(entry.id));
    }
    schedule();
  }

  document.fonts.addEventListener('loadingdone',schedule);
  map.on('move zoom resize zoomend moveend', schedule);
  return {
    set(items,dayLabels=[]) {
      leaders.replaceChildren();
      container.replaceChildren(leaders);
      days=dayLabels.map(point=>{
        const node=document.createElement(point.target?'a':'span');
        if(point.target){
          node.href=new URL(document.body.dataset.project+'/'+point.target+'/',document.baseURI);
          node.title=point.title;
        }
        node.className='day-label';
        node.style.visibility='hidden';
        node.style.setProperty('--day-color',point.label.color);
        node.textContent=point.label.full;
        container.append(node);
        return {point,node};
      });
      entries = items.map(item => {
        const {id, title, period, kind, color} = item;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'map-label-button';
        button.style.visibility='hidden';
        button.dataset[kind] = id;
        button.innerHTML = `<strong>${h(title)}</strong>${period ? `<span>${h(period)}</span>` : ''}`;
        button.addEventListener('click', () => onSelect(kind, id));
        container.append(button);
        const line = document.createElementNS(svgNS, 'line');
        const badge = !!item.point?.icon;
        if(badge){
          button.style.color=item.point.label.color;
          button.style.fontSize=item.point.label.size?item.point.label.size+'px':'var(--map-title)';
        }
        const dot = document.createElementNS(svgNS, badge ? 'g' : 'circle');
        if (!badge) dot.setAttribute('r', kind === 'place' ? '3.5' : '2.5');
        if (kind === 'chapter') dot.dataset.chapterAnchor = id;
        else {
          dot.classList.add('place-anchor');
          dot.addEventListener('click', () => onSelect(kind, id));
        }
        if (color) {
          const rgb = color.slice(1).match(/../g).map(value => parseInt(value, 16)).join(',');
          for (const node of [button, line, dot]) node.style.setProperty('--marker-rgb', rgb);
        }
        leaders.append(line, dot);
        if(badge){
          line.classList.add('trail-leader');
          const {icon,connector}=item.point;
          dot.style.setProperty('--icon-color',icon.color);
          if(!connector)line.style.display='none';
          else {
            line.style.stroke=connector.color;
            line.style.strokeWidth=connector.width;
          }
          dot.classList.add('trail-badge');
          dot.innerHTML=`<rect x="-11" y="-11" width="22" height="22" fill="transparent"/><g transform="translate(-8 -8)">${tripSymbol(item.point.icon.symbol,item.point.icon.size)}</g>`;
          dot.addEventListener('click',()=>onSelect(kind,id));
        }
        return {...item, button, line, dot, badge};
      });
      select(selected);
    },
    select,
    place: schedule,
    focus(kind, id) {
      place();
      entries.find(entry => entry.kind === kind && entry.id === id)?.button.focus({preventScroll: true});
    },
    destroy() {
      cancelAnimationFrame(frame);
      document.fonts.removeEventListener('loadingdone',schedule);
      map.off('move zoom resize zoomend moveend', schedule);
    }
  };
}
