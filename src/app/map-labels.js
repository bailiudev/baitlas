import {tripSymbol} from './trip-symbol.js';
import {escapeHTML as h} from './project-loader.js';

const svgNS = 'http://www.w3.org/2000/svg';
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const overlaps = (a, b) => a.left < b.right + 5 && a.right + 5 > b.left &&
  a.top < b.bottom + 5 && a.bottom + 5 > b.top;

export function createMapLabels(container, map, getArea, onSelect, onPlaced, trailOffsets) {
  const leaders = document.createElementNS(svgNS, 'svg');
  leaders.setAttribute('aria-hidden', 'true');
  container.append(leaders);
  let entries = [];
  let selected = new Set();
  let frame = 0;

  function place() {
    const {left, right, top, bottom, obstacles} = getArea();
    const occupied = [...obstacles];
    const ordered = [...entries].sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id))||(a.priority??0)-(b.priority??0));
    const anchors=ordered.filter(entry=>entry.badge).map(entry=>{
      const [lon,lat]=entry.coordinates;
      const {x,y}=map.latLngToContainerPoint([lat,lon]);
      const {dx,dy}=trailOffsets.get(entry.id);
      return {x:x+dx,y:y+dy,entry,base:{x,y}};
    });
    for(const {x,y,base} of anchors){
      occupied.push({left:x-10,right:x+10,top:y-10,bottom:y+10});
      occupied.push({left:Math.min(x,base.x),right:Math.max(x,base.x),top:Math.min(y,base.y),bottom:Math.max(y,base.y)});
    }
    for (const {button, line, dot, badge, coordinates, title, point:marker} of ordered) {
      const [lon, lat] = coordinates;
      const point=map.latLngToContainerPoint([lat, lon]);
      const anchor=badge && anchors.find(a=>a.entry.dot===dot);
      const {x,y}=anchor||point;
      // Try the full label again whenever the viewport changes.
      const subtitle=button.querySelector('span');
      const name=button.querySelector('strong');
      if(name.textContent!==title)name.textContent=title;
      if(subtitle)subtitle.hidden=false;
      let width = button.offsetWidth;
      let height = button.offsetHeight;
      const visible = x >= left && x <= right && y >= top && y <= bottom;
      const candidateBox=([cx, cy])=>{
        const labelLeft=clamp(cx,left,right-width);
        const labelTop=clamp(cy,top,bottom-height);
        return {left:labelLeft,top:labelTop,right:labelLeft+width,bottom:labelTop+height};
      };
      const fits=candidate=>!occupied.some(other=>overlaps(candidate,other));
      const candidates = [
        [x - width / 2, y - height - 9],
        [x - width / 2, y + 9],
        [x + 10, y - height / 2],
        [x - width - 10, y - height / 2],
        [x + 9, y - height - 9],
        [x - width - 9, y + 9]
      ];
      if(badge){
        const nearest=anchors.filter(a=>a!==anchor).sort((a,b)=>
          Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];
        const side=nearest && nearest.x>x && nearest.x-x<150 ? -1 : 1;
        const offset=side<0?-width-16:16;
        candidates.unshift([x+offset,y-height/2],[x+offset,y-height-10],[x+offset,y+10]);
        if(nearest&&Math.hypot(nearest.base.x-point.x,nearest.base.y-point.y)<65){
          // Keep neighboring trail names in the same order as their icons.
          // Start beyond both leaders so the text clears the route cluster.
          const edge=Math.max(x,point.x,nearest.x,nearest.base.x)+16;
          const cy=nearest.y<y?y+6:y-height-6;
          candidates.unshift([edge,cy],[edge,nearest.y<y?y:y-height],
            [x+16,cy],[x+30,cy],[x+42,cy]);
        }
      }
      const boxes=candidates.map(candidateBox);
      let box;
      if(visible&&width<=right-left&&height<=bottom-top) {
        box=boxes.find(fits);
        if(!box) {
          const gap=6;
          const around=occupied.flatMap(other=>[
            [other.left-width-gap,y-height/2],
            [other.right+gap,y-height/2],
            [x-width/2,other.top-height-gap],
            [x-width/2,other.bottom+gap]
          ]).map(candidateBox);
          // A corner placement can keep trail names close to a dense cluster.
          if(badge)for(const rect of occupied){
            for(const cx of [rect.left-width-gap,rect.right+gap]){
              for(const cy of [y-height-gap,y+gap])around.push(candidateBox([cx,cy]));
            }
          }
          const distance=rect=>Math.hypot(x-clamp(x,rect.left,rect.right),y-clamp(y,rect.top,rect.bottom));
          box=around.filter(fits).sort((a,b)=>distance(a)-distance(b))[0];
        }
      }
      if(!box&&visible&&marker){
        // Keep the icon and its true anchor when a full title cannot fit.
        if(subtitle)subtitle.hidden=true;
        for(const text of [title,marker.label.short].filter(Boolean)){
          name.textContent=text;
          width=button.offsetWidth;
          height=button.offsetHeight;
          if(width>right-left||height>bottom-top)continue;
          box=[[x+16,y-height/2],[x-width-16,y-height/2],[x-width/2,y-height-16],[x-width/2,y+16]].map(candidateBox).find(fits);
          if(box)break;
        }
      }
      button.style.visibility = box ? '' : 'hidden';
      line.style.visibility = (badge ? visible : box) ? '' : 'hidden';
      dot.style.visibility = visible ? '' : 'hidden';
      if(badge){
        dot.setAttribute('transform',`translate(${x} ${y})`);
        line.setAttribute('x1',point.x);
        line.setAttribute('y1',point.y);
        line.setAttribute('x2',x);
        line.setAttribute('y2',y);
      }
      else {
        dot.setAttribute('cx', x);
        dot.setAttribute('cy', y);
      }
      if (!box) continue;
      occupied.push(box);
      button.style.left = box.left + 'px';
      button.style.top = box.top + 'px';
      if(badge)continue;
      line.setAttribute('x1', point.x);
      line.setAttribute('y1', point.y);
      line.setAttribute('x2', clamp(x, box.left, box.right));
      line.setAttribute('y2', clamp(y, box.top, box.bottom));
    }
    onPlaced?.();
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

  map.on('move zoom resize', schedule);
  return {
    set(items) {
      leaders.replaceChildren();
      container.replaceChildren(leaders);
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
          button.style.fontSize=item.point.label.size+'px';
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
      map.off('move zoom resize', schedule);
    }
  };
}
