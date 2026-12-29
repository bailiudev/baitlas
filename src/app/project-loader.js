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
  const {map}=content;
  if(map.pages){
    const page=map.pages[document.body.dataset.pageId];
    if(!page)throw Error('Unknown project page');
    content.page=page;
    const badges=map.atlas?.dayLabels??[];
    const entries=new Map([...badges,...(map.chapters??[])].map(p=>[p.target??p.id,p]));
    if(page.parent){
      content.project.title=entries.get(page.id).title;
      content.parent=entries.get(page.parent);
      map.bounds=page.bounds;
    }
    content.entries=entries;
    const visible=new Set(page.labels);
    if(map.atlas){
      map.atlas.dayLabels=badges.filter(p=>visible.has(p.target));
      const scope=page.parent?page.id:'overview';
      map.atlas.labels=map.atlas.labels.filter(p=>[p.scope].flat().some(s=>s==='all'||s===scope));
    }
    map.chapters=map.chapters?.filter(p=>visible.has(p.id));
    const ids=new Set([...page.active,...page.context,...page.markers]);
    content.features.features=content.features.features.filter(({properties:p})=>{
      if(p.kind==='region')return !page.detail;
      return p.subpage?visible.has(p.subpage):ids.has(p.id);
    });
    // Context casings must also be painted below active tracks at crossings.
    const background=f=>page.context.includes(f.properties.id);
    if(page.context.length)content.features.features.sort((a,b)=>background(b)-background(a));
  }
  return {...content,basemap};
}
export function dateLabel(date) {
  return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
}
