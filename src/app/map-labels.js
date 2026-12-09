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
  let selected = null;
  let frame = 0;

  function place() {
    const {left, right, top, bottom, obstacles} = getArea();
    const occupied = [...obstacles];
    const ordered = [...entries].sort((a, b) => Number(b.id === selected) - Number(a.id === selected));
    for (const {id, button, line, dot, coordinates} of ordered) {
      const [lon, lat] = coordinates;
      const {x, y} = map.latLngToContainerPoint([lat, lon]);
      const width = button.offsetWidth;
      const height = button.offsetHeight;
      const visible = x >= left && x <= right && y >= top && y <= bottom;
      const candidates = [
        [x - width / 2, y - height - 9],
        [x - width / 2, y + 9],
        [x + 10, y - height / 2],
        [x - width - 10, y - height / 2],
        [x + 9, y - height - 9],
        [x - width - 9, y + 9]
      ].map(([cx, cy]) => {
        const labelLeft = clamp(cx, left, right - width);
        const labelTop = clamp(cy, top, bottom - height);
        return {left: labelLeft, top: labelTop, right: labelLeft + width, bottom: labelTop + height};
      });
      const box = visible && width <= right - left && height <= bottom - top &&
        (candidates.find(candidate => !occupied.some(other => overlaps(candidate, other))) ||
          (id === selected && candidates[0]));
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

  function select(id) {
    selected = id;
    for (const entry of entries) {
      if (entry.kind === 'place') entry.button.setAttribute('aria-pressed', String(entry.id === id));
      entry.dot.classList.toggle('selected', entry.id === selected);
    }
    schedule();
  }

  map.on('move zoom resize', schedule);
  return {
    set(items) {
      leaders.replaceChildren();
      container.replaceChildren(leaders);
      entries = items.map(item => {
        const {id, title, period, kind} = item;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'map-label-button';
        button.dataset[kind] = id;
        button.innerHTML = `<strong>${h(title)}</strong>${period ? `<span>${h(period)}</span>` : ''}`;
        button.addEventListener('click', () => onSelect(kind, id));
        container.append(button);
        const line = document.createElementNS(svgNS, 'line');
        const dot = document.createElementNS(svgNS, 'circle');
        dot.setAttribute('r', kind === 'place' ? '3.5' : '2.5');
        if (kind === 'chapter') dot.dataset.chapterAnchor = id;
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
