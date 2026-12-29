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
function fitRoutes(map,features){
  const points=features.flatMap(f=>f.geometry.type==='Point'?[f.geometry.coordinates]:f.geometry.coordinates);
  map.bounds=[Math.min,Math.max].map(limit=>[0,1].map(axis=>limit(...points.map(p=>p[axis]))));
}

export async function loadProject(id) {
  if(!/^[a-z0-9_-]+$/.test(id)) throw new Error('Invalid project identifier');
  const base=`resources/projects/${id}/`;
  const [content,basemap]=await Promise.all([
    fetchData(base+'project.json'),fetchData(base+'maps/basemap.geojson')
  ]);
  const {map}=content;
  if(map.subpages){
    const slug=location.pathname.replace(/index\.html$/,'').split('/').filter(Boolean).at(-1);
    const dayLabels=map.atlas?.dayLabels??[];
    const badge=dayLabels.find(label=>label.target===slug);
    const trail=badge?.focus?{...badge,id:slug}:map.chapters?.find(c=>c.id===slug);
    content.trail=trail;
    const day=badge?.focus?undefined:badge;
    content.day=day;
    const page=trail?.id??day?.target??'overview';
    const visible=p=>p.scope==='related-subpage'?trail?.features.includes(p.trail??p.route):
      !p.scope||p.scope==='all'||[p.scope].flat().some(id=>id===page||(day&&id==='overview'));
    if(map.atlas){
      map.atlas.labels=map.atlas.labels.filter(visible);
      map.atlas.dayLabels=day?[]:map.atlas.dayLabels?.filter(visible);
    }
    content.features.features=content.features.features.filter(f=>visible(f.properties));
    if(day){
      // A day is an overview of just its own routes and roadside stops.
      const routes=content.features.features.filter(({properties:p})=>p.kind==='route'&&day.features.includes(p.id));
      const ids=new Set(routes.map(f=>f.properties.id));
      map.chapters=(map.chapters??[]).filter(c=>c.features.some(id=>ids.has(id)));
      content.features.features=content.features.features.filter(({properties:p})=>
        p.kind==='route'?ids.has(p.id):!p.route||ids.has(p.route));
      content.notes=content.cards[day.card];
      map.storyTitle=day.title;
      content.project.title=day.title;
      fitRoutes(map,routes);
    }else if(trail){
      content.parentDay=dayLabels.find(label=>!label.focus&&label.features.some(id=>trail.features.includes(id)));
      content.notes=content.cards[trail.card];
      content.project.title=trail.title;
      const focus=content.features.features.filter(({properties:p})=>
        trail.features.includes(p.id)||trail.features.includes(p.trail??p.route));
      // Context tracks should not enlarge the selected trail's initial bounds.
      const context=content.features.features.filter(({properties:p})=>
        map.atlas && p.kind==='route' && !trail.features.includes(p.id));
      const otherPhotos=content.features.features.filter(f=>f.properties.photo&&!focus.includes(f));
      content.features.features=[...context,...focus,...otherPhotos];
      fitRoutes(map,focus);
      delete map.chapters;
    }
  }
  return {...content,basemap};
}
export function dateLabel(date) {
  return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
}
