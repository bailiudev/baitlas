// M3 pictograms share the route ink and a narrow, opaque paper edge.
const shapes = {
  Trail: 'M-7 5L0-6.6 7 5ZM-2.5.7L-.5-.4 1.1 1 2.4.6 0-3.6Z',
  Architecture: 'M-6-.8L0-6 6-.8H4.8V5H1.4V1H-1.4V5H-4.8V-.8Z',
  Mountain: 'M-7 4.2L-1.9-4.8 1.1.4 3.6-3 7 4.2Z',
  Road: 'M-6 5L-2-5H-.55L-1.5 5ZM1.5 5L.55-5H2L6 5Z',
  Valley: 'M-6.5-4.5H-3L0 1.7 3-4.5H6.5L3 4.5H-3Z',
  Plain: 'M-5 1A5 5 0 0 1 5 1ZM-6.5 2.5H6.5V4.6H-6.5Z',
  Photo: 'M-6-3H-3L-2-5H2L3-3H6V5H-6ZM2.5.8a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0Z'
};

export function tripSymbol(symbol='trail',size=14) {
  const category=symbol[0].toUpperCase()+symbol.slice(1);
  const shape=Object.hasOwn(shapes,category)?shapes[category]:shapes.Photo;
  return `<path transform="translate(8 8) scale(${size/14})" fill="currentColor" fill-rule="evenodd" stroke="var(--atlas-routeCasing, white)" stroke-width="2.25" stroke-linejoin="round" paint-order="stroke fill" d="${shape}"/>`;
}
