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
    for (const {button, line, dot, coordinates} of ordered) {
      const [lon, lat] = coordinates;
      const {x, y} = map.latLngToContainerPoint([lat, lon]);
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
      ].map(candidateBox);
      let box;
      if(visible&&width<=right-left&&height<=bottom-top) {
        box=candidates.find(fits);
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
      if (!box) continue;
      occupied.push(box);
      button.style.left = box.left + 'px';
      button.style.top = box.top + 'px';
      line.setAttribute('x1', x);
      line.setAttribute('y1', y);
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
        return {...item, button, line, dot};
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
