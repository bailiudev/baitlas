// M3 pictograms share the route ink and a narrow, opaque paper edge.
const shapes = {
  Village: 'M-7 0L-3-4 1 0H0V5H-6V0ZM1-1L4-4 7-1H6V4H2V-1Z',
  Falls: 'M-7-5H2Q6-5 6-1V5H4V-1Q4-3 2-3H-7ZM-7-2H0Q3-2 3 1V6H1V1Q1 0 0 0H-7ZM-7 1H-2Q0 1 0 3V5H-2V3H-7Z',
  Fort: 'M-6-5H-3V-2H-1.5V-5H1.5V-2H3V-5H6V5H1.5V1H-1.5V5H-6Z',
  Camp: 'M-6 5L-1-3 -2.5-5 0-4 2.5-5 1-3 6 5ZM-2 4H2L0 0Z',
  Journal: 'M-6-5Q-3-6 0-4Q3-6 6-5V5Q3 4 0 6Q-3 4-6 5ZM-.5-3H.5V4H-.5Z',
  Confluence: 'M-6-4L-4-6 0-1 4-6 6-4 1.4 1V6H-1.4V1Z',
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
