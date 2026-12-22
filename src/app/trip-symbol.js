// Paper-colored pictograms on a 16-unit ink disk.
const shapes = {
  Trail: 'M11 4a1.25 1.25 0 1 1-2.5 0A1.25 1.25 0 0 1 11 4Z M4 8l2.5-2.8 2.4.3 1.4 2 2 .6-.4 1.3-2.5-.7-1-1.2-.6 2 2 1.2.8 2.8-1.6.3-.7-2.1-1.7-.9-2.2 2.5-1.2-1 2.7-3.2.5-2-1.5 1.7Z',
  Architecture: 'M4.5 7 8 4l3.5 3v4H9V8.8H7V11H4.5Z',
  Mountain: 'M3 10.5 6.7 5l2.1 3.2L10.5 6l2.5 4.5Z',
  Road: 'M3.2 12 7 4h.6L6 12Zm6.8 0L8.4 4H9l3.8 8Z',
  Valley: 'M3 5h3l2 5 2-5h3l-2 6H5Z',
  Plain: 'M4.5 8.8a3.5 3.5 0 0 1 7 0ZM3 10h10v1.4H3Z',
  Photo: 'M3 5.6h2.5L6.5 4h3l1 1.6H13v6H3Z M10 8.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z'
};

export function tripSymbol(category) {
  const shape=Object.hasOwn(shapes,category)?shapes[category]:shapes.Photo;
  const paper='var(--atlas-paper, #f7f3e9)';
  return `<path fill="currentColor" stroke="${paper}" stroke-width="1" d="M.5 8a7.5 7.5 0 1 0 15 0 7.5 7.5 0 1 0-15 0Z"/>
    <path fill="${paper}" fill-rule="evenodd" d="${shape}"/>`;
}
