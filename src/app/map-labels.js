import {layoutPoints,trailRadius} from './layout.js';
import {escapeHTML as h} from './escape.js';

const svgNS = 'http://www.w3.org/2000/svg';
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
export function createMapLabels(container, view, pages, getArea, onSelect, pageURL) {
  const {map}=view;
  const leaders = document.createElementNS(svgNS, 'svg');
  leaders.setAttribute('aria-hidden', 'true');
  container.append(leaders);
  const entries=new Map();
  const badges=[],routeLabels=[];
  let frame = 0;

  function place() {
    const area=getArea();
    const {points,routes,sections}=view.layoutInput();
    for(const entry of routeLabels){
      const {link,page:{id,label:point}}=entry;
      const {text:title,subtitle:period,position:[lon,lat]}=point;
      const name=link.querySelector('strong'),subtitle=link.querySelector('span');
      const variants=[];
      function measure(text,detail){
        if(name.textContent!==text)name.textContent=text;
        if(subtitle)subtitle.hidden=!detail;
        variants.push({text,detail,width:link.offsetWidth,height:link.offsetHeight});
      }
      measure(title,!!period);
      if(period)measure(title,false);
      if(point.short&&point.short!==title)measure(point.short,false);
      const {x,y}=map.latLngToContainerPoint([lat,lon]);
      points.push({id:'page:'+id,x,y,kind:'routeLabel',variants,route:point.line,priority:point.priority});
    }
    const level=map.getZoom();
    for(const {page:{id,label:point},link:node} of badges){
      const {position:[lon,lat],priority,zoom,offset,tolerance,line}=point;
      if(level<(zoom?.min??0)||level>(zoom?.max??Infinity))continue;
      const {x,y}=map.latLngToContainerPoint([lat,lon]);
      points.push({id:'page:'+id,kind:'badge',x,y,priority,route:line,offset,tolerance,
        badge:{side:point.side,extended:point.preset==='numbered',width:node.offsetWidth,height:node.offsetHeight}});
    }
    const pane=map.getContainer(),origin=pane.getBoundingClientRect();
    const names=pane.querySelectorAll('.atlas-label span');
    // Reset previous offsets together before measuring geographic anchors.
    for(const node of names)if(node.style.translate)node.style.translate='';
    for(const node of names){
      const {id,full,short,priority,direction}=node.dataset;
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
      points.push({id:'geo:'+id,kind:'place',territory:node.parentElement.classList.contains('territory'),priority:Number(priority),rank:Number(node.dataset.rank||0),fixed,summit,
        tolerance:locator?0:Number(node.dataset.tolerance||0),
        direction:direction===undefined?undefined:Number(direction)});
    }
    const layout=layoutPoints({points,routes,sections,area,
      leader:parseFloat(getComputedStyle(pane).getPropertyValue('--map-leader'))||16});
    view.renderMarkers(layout);
    for(const {page:{id},link:node,line:leader} of badges){
      const {box,end}=layout.get('page:'+id)??{};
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
    for(const {page:{id},link,line,dot,hit} of routeLabels){
      const {anchor,box,variant,end}=layout.get('page:'+id)||{};
      link.style.visibility=box?'':'hidden';
      line.style.visibility=box?'':'hidden';
      hit.style.visibility=line.style.visibility;
      dot.style.visibility=anchor&&!anchor.hidden?'':'hidden';
      if(!anchor)continue;
      const {x,y}=anchor;
      dot.setAttribute('transform',`translate(${x} ${y})`);
      if(!box)continue;
      line.setAttribute('x1',x);
      line.setAttribute('y1',y);
      line.setAttribute('x2',end?.x??clamp(x,box.left,box.right));
      line.setAttribute('y2',end?.y??clamp(y,box.top,box.bottom));
      hit.setAttribute('points',`${x},${y} ${end.x},${end.y}`);
      link.classList.toggle('trail-left',box.right<=x);
      const name=link.querySelector('strong');
      if(name.textContent!==variant.text)name.textContent=variant.text;
      const subtitle=link.querySelector('span');
      if(subtitle)subtitle.hidden=!variant.detail;
      link.style.left=box.left+'px';
      link.style.top=box.top+'px';
    }
  }

  let highlighted;
  function highlight(entry,active){
    if(!entry||(active?highlighted===entry:highlighted!==entry))return;
    highlighted?.link.classList.remove('highlighted');
    highlighted?.line?.classList.remove('highlighted');
    highlighted=active?entry:null;
    highlighted?.link.classList.add('highlighted');
    highlighted?.line?.classList.add('highlighted');
    view.highlightRoutes(highlighted?.page.lines??[]);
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
    entry.link.addEventListener('focus',()=>highlight(entry,true));
    entry.link.addEventListener('blur',()=>highlight(entry,false));
  }
  function trackHover({id,active}){
    highlight(entries.get(id),active);
  }
  map.on('linehover',trackHover);

  function schedule() {
    if(frame)return;
    frame = requestAnimationFrame(()=>{
      frame=0;
      place();
    });
  }

  document.fonts.addEventListener('loadingdone',schedule);
  map.on('unload',()=>{
    document.fonts.removeEventListener('loadingdone',schedule);
    cancelAnimationFrame(frame);
  });
  map.on('move zoom resize zoomend moveend', schedule);
  for(const page of pages){
    const link=document.createElement('a');
    link.href=pageURL(page.id);
    link.dataset.pageId=page.id;
    link.className='page-label '+page.label.preset;
    link.style.visibility='hidden';
    link.style.setProperty('--label-color',page.label.color);
    link.addEventListener('click',()=>onSelect(page.id));
    const route=page.label.preset==='route';
    const entry=route?routeLabel(page,link):badge(page,link);
    entries.set(page.id,entry);
    (route?routeLabels:badges).push(entry);
    bindHighlight(entry,route?[link,entry.dot,entry.hit]:[link]);
    container.append(link);
  }
  schedule();
  return {
    clearHover,
    place: schedule,
    missingBadges(){
      if(!badges.length)return 0;
      place();
      return badges.filter(({link})=>link.style.visibility==='hidden').length;
    }
  };

  function badge(page,node){
    const point=page.label;
    node.title=page.title;
    if(point.number){
      const number=document.createElement('span');
      number.className='stage-number';
      number.textContent=point.number;
      node.append(number);
    }
    node.append(point.text);
    if(point.preset==='numbered'&&point.subtitle){
      const period=document.createElement('small');
      period.textContent=point.subtitle;
      node.append(period);
    }
    let leader;
    if(point.preset==='numbered'){
      leader=document.createElementNS(svgNS,'g');
      leader.classList.add('badge-leader');
      leader.style.color=point.color;
      leader.style.visibility='hidden';
      leader.append(document.createElementNS(svgNS,'path'),document.createElementNS(svgNS,'circle'));
      leaders.append(leader);
    }
    return {page,link:node,line:leader};
  }

  function routeLabel(page,link){
    const {id,label:{text:title,subtitle:period,size,connector}}=page;
    link.innerHTML = `<strong>${h(title)}</strong>${period ? `<span>${h(period)}</span>` : ''}`;
    const line = document.createElementNS(svgNS, 'line');
    link.style.fontSize=size?size+'px':'var(--map-title)';
    const dot=document.createElementNS(svgNS,'g');
    dot.dataset.pageAnchor=id;
    leaders.append(line, dot);
    line.classList.add('map-leader','trail-leader');
    const hit=document.createElementNS(svgNS,'polyline');
    hit.classList.add('leader-hit');
    line.before(hit);
    if(connector){
      line.style.setProperty('--leader-color',connector.color);
      line.style.setProperty('--leader-width',connector.width+'px');
    }else if(connector===false){
      hit.style.display=line.style.display='none';
    }
    // Keep the track endpoint tappable without painting a dot.
    dot.classList.add('trail-anchor');
    dot.innerHTML=`<rect x="-${trailRadius}" y="-${trailRadius}" width="${2*trailRadius}" height="${2*trailRadius}" fill="transparent"/>`;
    for(const target of [dot,hit])target.addEventListener('click',()=>link.click());
    return {page,link,line,dot,hit};
  }
}
