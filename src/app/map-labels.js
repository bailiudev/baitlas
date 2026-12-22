import {escapeHTML as h} from './project-loader.js';

const svgNS = 'http://www.w3.org/2000/svg';
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const overlaps = (a, b) => a.left < b.right + 5 && a.right + 5 > b.left &&
  a.top < b.bottom + 5 && a.bottom + 5 > b.top;

export function createMapLabels(container, map, getArea, onSelect) {
  const leaders = document.createElementNS(svgNS, 'svg');
  leaders.setAttribute('aria-hidden', 'true');
  container.append(leaders);
  let entries = [];
  let selected = new Set();
  let frame = 0;

  function place() {
    const {left, right, top, bottom, obstacles} = getArea();
    const occupied = [...obstacles];
    const ordered = [...entries].sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)));
    const anchors=ordered.filter(entry=>entry.numeral).map(entry=>{
      const [lon,lat]=entry.coordinates;
      return {...map.latLngToContainerPoint([lat,lon]),entry};
    });
    // Keep the true GPS point while separating closely spaced numbered badges.
    for(let i=0;i<anchors.length;i++)for(const b of anchors.slice(i+1)){
      const a=anchors[i];
      const distance=Math.hypot(a.x-b.x,a.y-b.y);
      if(distance>=23)continue;
      const shift=(23-distance)/2;
      const angle=Math.atan2(b.y-a.y,b.x-a.x);
      a.x-=Math.cos(angle)*shift;
      a.y-=Math.sin(angle)*shift;
      b.x+=Math.cos(angle)*shift;
      b.y+=Math.sin(angle)*shift;
    }
    for(const {x,y} of anchors)occupied.push({left:x-10,right:x+10,top:y-10,bottom:y+10});
    for (const {button, line, dot, numeral, coordinates} of ordered) {
      const [lon, lat] = coordinates;
      const point=map.latLngToContainerPoint([lat, lon]);
      const anchor=numeral && anchors.find(a=>a.entry.dot===dot);
      const {x,y}=anchor||point;
      const width = button.offsetWidth;
      const height = button.offsetHeight;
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
      if(numeral){
        const nearest=anchors.filter(a=>a!==anchor).sort((a,b)=>
          Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];
        const side=nearest && nearest.x>x && nearest.x-x<150 ? -1 : 1;
        const offset=side<0?-width-16:16;
        candidates.unshift([x+offset,y-height/2],[x+offset,y-height-10],[x+offset,y+10]);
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
          const distance=rect=>Math.hypot(x-clamp(x,rect.left,rect.right),y-clamp(y,rect.top,rect.bottom));
          box=around.filter(fits).sort((a,b)=>distance(a)-distance(b))[0];
        }
      }
      button.style.visibility = box ? '' : 'hidden';
      line.style.visibility = box ? '' : 'hidden';
      dot.style.visibility = visible ? '' : 'hidden';
      dot.setAttribute('cx', x);
      dot.setAttribute('cy', y);
      if(numeral){
        numeral.setAttribute('x',x);
        numeral.setAttribute('y',y);
        numeral.style.visibility=dot.style.visibility;
      }
      if (!box) continue;
      occupied.push(box);
      button.style.left = box.left + 'px';
      button.style.top = box.top + 'px';
      line.setAttribute('x1', point.x);
      line.setAttribute('y1', point.y);
      line.setAttribute('x2', clamp(x, box.left, box.right));
      line.setAttribute('y2', clamp(y, box.top, box.bottom));
    }
  }

  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(place);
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
        const dot = document.createElementNS(svgNS, 'circle');
        dot.setAttribute('r', kind === 'place' ? '3.5' : '2.5');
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
        let numeral;
        if(item.number){
          dot.setAttribute('r',10);
          dot.addEventListener('click',()=>onSelect(kind,id));
          dot.style.pointerEvents='auto';
          dot.style.cursor='pointer';
          numeral=document.createElementNS(svgNS,'text');
          numeral.textContent=item.number;
          numeral.setAttribute('aria-hidden','true');
          leaders.append(numeral);
        }
        return {...item, button, line, dot, numeral};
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
