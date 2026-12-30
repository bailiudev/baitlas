export {escapeHTML} from './escape.js';
const version=document.querySelector('meta[name="baitlas-build"]')?.content;
export function versionedAsset(path) {
  const url=new URL(path,document.baseURI);
  if(version) url.searchParams.set('v',version);
  return url.href;
}
export async function fetchData(path, asText=false) {
  const response=await fetch(versionedAsset(path));
  if(!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
  return asText?response.text():response.json();
}
export async function loadProject(id) {
  if(!/^[a-z0-9_-]+$/.test(id)) throw new Error('Invalid project identifier');
  const base=`resources/projects/${id}/`;
  const [content,basemap]=await Promise.all([
    fetchData(base+'project.json'),fetchData(base+'maps/basemap.geojson')
  ]);
  const {map,pages,markers,lines}=content;
  const pageId=document.body.dataset.pageId;
  if(!Object.hasOwn(pages,pageId))throw Error('Unknown project page');
  const page=pages[pageId];
  const scope=page.parent?pageId:'overview';
  map.places=map.places.filter(p=>[p.scope].flat().some(s=>s==='all'||s===scope));
  const labels=page.labels.map(id=>({id,...pages[id]}));
  // Preserve drawing order within each layer, including overlapping road casings.
  function select(items,ids){
    const visible=new Set(ids);
    return Object.keys(items).filter(id=>visible.has(id)).map(id=>({id,...items[id]}));
  }
  const visibleLines=[...select(lines,page.contextLines),...select(lines,page.lines)];
  const visibleMarkers=select(markers,page.markers);
  return {...content,projectId:id,pageId,page,labels,visibleLines,visibleMarkers,basemap};
}
