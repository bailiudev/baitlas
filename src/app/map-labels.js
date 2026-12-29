import {layoutPoints,trailRadius} from './layout.js';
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
      const {button,title,period,point,trail,id,coordinates:[lon,lat]}=entry;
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
      points.push({id,x,y,trail,variants,route:point?.route,priority:point?.priority??entry.priority});
    }
    const level=map.getZoom();
    for(const {point,node} of days){
      const {id,position:[lon,lat],priority,zoom,offset,tolerance,line}=point;
      if(level<(zoom?.min??0)||level>(zoom?.max??Infinity))continue;
      const {x,y}=map.latLngToContainerPoint([lat,lon]);
      points.push({id,x,y,priority,route:line,offset,tolerance,
        badge:{side:point.preferredSide,extended:point.focus,width:node.offsetWidth,height:node.offsetHeight}});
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
      // A marker can still be between CSS transforms on zoomend. Measure
      // the text relative to its icon and project the final geographic anchor.
      let originX=-origin.left,originY=-origin.top;
      if(node.dataset.lat!==undefined){
        const center=map.latLngToContainerPoint([Number(node.dataset.lat),Number(node.dataset.lon)]);
        const icon=node.parentElement.getBoundingClientRect();
        originX=center.x-icon.left-icon.width/2;
        originY=center.y-icon.top-icon.height/2;
      }
      let summit;
      const fixed=[];
      for(const text of short?[full,short]:[null]){
        if(text)node.textContent=text;
        const r=(node.querySelector('text')||node).getBoundingClientRect();
        if(!r.width)continue;
        const x=r.left+originX+r.width/2,y=r.top+originY+r.height/2;
        const w=r.width/2,h=r.height/2;
        // Only the name moves. Reserve both the ink and the geographic anchor.
        if(node.previousElementSibling?.matches('.triangle'))summit={x,y};
        const pad=summit?9:6;
        const offsets=locator?[[0,-h-pad],[w+pad,0],[-w-pad,0],[0,h+pad]]:[[0,0]];
        if(summit)for(const dx of [-w-pad,w+pad])offsets.push([dx,-h-pad],[dx,h+pad]);
        for(const [dx,dy] of offsets){
          const box={gap,left:x+dx-w,top:y+dy-h,right:x+dx+w,bottom:y+dy+h};
          const caption=summit?{...box}:undefined;
          if(locator){
            box.left=Math.min(box.left,x-4);
            box.right=Math.max(box.right,x+4);
            box.top=Math.min(box.top,y-4);
            box.bottom=Math.max(box.bottom,y+4);
          }
          fixed.push({text,dx,dy,box,caption});
        }
      }
      points.push({id:'geo:'+id,territory:node.parentElement.classList.contains('territory'),priority:Number(priority),rank:Number(node.dataset.rank||0),fixed,summit,
        tolerance:locator?0:Number(node.dataset.tolerance||0),
        direction:direction===undefined?undefined:Number(direction)});
    }
    const layout=layoutPoints({points,routes,roads,area,
      leader:parseFloat(getComputedStyle(pane).getPropertyValue('--map-leader'))||16});
    view.renderPhotos(layout);
    for(const {point,node,leader} of days){
      const {box,end}=layout.get(point.id)??{};
      if(leader){
        leader.style.visibility=end?'':'hidden';
        if(end){
          leader.firstChild.setAttribute('d',`M${end.base.x} ${end.base.y} L${end.x} ${end.y}`);
          leader.lastChild.setAttribute('cx',end.base.x);
          leader.lastChild.setAttribute('cy',end.base.y);
        }
      }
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
    for(const {id,button,line,dot,trail,hit} of entries){
      const {anchor,box,variant,end}=layout.get(id)||{};
      button.style.visibility=box?'':'hidden';
      line.style.visibility=box?'':'hidden';
      if(hit)hit.style.visibility=line.style.visibility;
      dot.style.visibility=anchor&&!anchor.hidden?'':'hidden';
      if(!anchor)continue;
      const {x,y}=anchor;
      if(trail)dot.setAttribute('transform',`translate(${x} ${y})`);
      else{
        dot.setAttribute('cx',x);
        dot.setAttribute('cy',y);
      }
      if(!box)continue;
      line.setAttribute('x1',x);
      line.setAttribute('y1',y);
      line.setAttribute('x2',end?.x??clamp(x,box.left,box.right));
      line.setAttribute('y2',end?.y??clamp(y,box.top,box.bottom));
      if(trail){
        hit.setAttribute('points',`${x},${y} ${end.x},${end.y}`);
        button.classList.toggle('trail-left',box.right<=x);
      }
      const name=button.querySelector('strong');
      if(name.textContent!==variant.text)name.textContent=variant.text;
      const subtitle=button.querySelector('span');
      if(subtitle)subtitle.hidden=!variant.detail;
      button.style.left=box.left+'px';
      button.style.top=box.top+'px';
    }
  }

  let highlighted;
  function highlight(entry,active){
    if(!entry||(active?highlighted===entry:highlighted!==entry))return;
    highlighted?.button.classList.remove('highlighted');
    highlighted?.line?.classList.remove('highlighted');
    highlighted=active?entry:null;
    highlighted?.button.classList.add('highlighted');
    highlighted?.line?.classList.add('highlighted');
    view.highlightRoutes(highlighted?.features??[]);
  }
  function clearHover(){
    highlight(highlighted,false);
  }
  function bindHighlight(entry,targets){
    for(const target of targets){
      // Restoring a page under the pointer can fire pointerenter without movement.
      target.addEventListener('pointermove',event=>highlight(entry,event.pointerType!=='touch'));
      target.addEventListener('pointerdown',()=>highlight(entry,true));
      target.addEventListener('pointerleave',()=>highlight(entry,false));
      target.addEventListener('pointercancel',()=>highlight(entry,false));
    }
    entry.button.addEventListener('focus',()=>highlight(entry,true));
    entry.button.addEventListener('blur',()=>highlight(entry,false));
  }
  function trackHover({id,active}){
    highlight(entries.find(entry=>entry.trail&&entry.id===id)??days.find(day=>day.point.target===id),active);
  }
  map.on('trailhover',trackHover);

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
    clearHover,
    set(items,dayLabels=[]) {
      clearHover();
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
        if(point.number){
          const number=document.createElement('span');
          number.className='stage-number';
          number.textContent=point.number;
          node.append(number);
        }
        node.append(point.label.full);
        if(point.focus&&point.period){
          const period=document.createElement('small');
          period.textContent=point.period;
          node.append(period);
        }
        let leader;
        if(point.focus){
          leader=document.createElementNS(svgNS,'g');
          leader.classList.add('badge-leader');
          leader.style.color=point.label.color;
          leader.style.visibility='hidden';
          leader.append(document.createElementNS(svgNS,'path'),document.createElementNS(svgNS,'circle'));
          leaders.append(leader);
        }
        const entry={point,node,leader,button:node,line:leader,features:point.features};
        bindHighlight(entry,[node]);
        container.append(node);
        return entry;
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
        const trail = !!item.point?.subpage;
        if(trail){
          button.classList.add('trail-label');
          button.style.setProperty('--trail-color',item.point.label.color);
          button.style.fontSize=item.point.label.size?item.point.label.size+'px':'var(--map-title)';
        }
        const dot = document.createElementNS(svgNS, trail ? 'g' : 'circle');
        if (!trail) dot.setAttribute('r', kind === 'place' ? '3.5' : '2.5');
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
        const entry={...item,button,line,dot,trail};
        if(trail){
          line.classList.add('map-leader','trail-leader');
          const hit=document.createElementNS(svgNS,'polyline');
          hit.classList.add('leader-hit');
          line.before(hit);
          entry.hit=hit;
          const {connector}=item.point;
          if(connector){
            line.style.setProperty('--leader-color',connector.color);
            line.style.setProperty('--leader-width',connector.width+'px');
          }else if(connector===false){
            hit.style.display=line.style.display='none';
          }
          // Keep the track endpoint tappable without painting a dot.
          dot.classList.add('trail-anchor');
          dot.innerHTML=`<rect x="-${trailRadius}" y="-${trailRadius}" width="${2*trailRadius}" height="${2*trailRadius}" fill="transparent"/>`;
          for(const target of [dot,hit])target.addEventListener('click',()=>button.click());
          bindHighlight(entry,[button,dot,hit]);
        }
        return entry;
      });
      select(selected);
    },
    select,
    place: schedule,
    missingBadges(){
      if(!days.length)return 0;
      place();
      return days.filter(({node})=>node.style.visibility==='hidden').length;
    },
    focus(kind, id) {
      place();
      entries.find(entry => entry.kind === kind && entry.id === id)?.button.focus({preventScroll: true});
    },
    destroy() {
      map.off('trailhover',trackHover);
      cancelAnimationFrame(frame);
      document.fonts.removeEventListener('loadingdone',schedule);
      map.off('move zoom resize zoomend moveend', schedule);
    }
  };
}
