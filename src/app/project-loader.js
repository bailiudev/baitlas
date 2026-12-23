export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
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
  const content=await fetchData(base+'project.json');
  // Image URLs in compiled Markdown also need a new URL on each deployment.
  const versionImages=html=>html.replace(/src="(resources\/projects\/[^"?]+)"/g,(_,src)=>`src="${versionedAsset(src)}"`);
  content.notes=versionImages(content.notes);
  content.cards=Object.fromEntries(Object.entries(content.cards).map(([key,html])=>[key,versionImages(html)]));
  const {map}=content;
  if(map.subpages){
    const slug=location.pathname.split('/').filter(Boolean).at(-1);
    const trail=map.chapters.find(c=>c.id===slug);
    content.trail=trail;
    const page=trail?.id??'overview';
    const visible=p=>p.scope==='related-subpage'?trail?.features.includes(p.trail):
      !p.scope||p.scope==='all'||[p.scope].flat().includes(page);
    if(map.atlas)map.atlas.labels=map.atlas.labels.filter(visible);
    content.features.features=content.features.features.filter(f=>visible(f.properties));
    if(trail){
      content.notes=content.cards[trail.places[0]];
      content.project.title=trail.title;
      const focus=content.features.features.filter(({properties:p})=>
        trail.features.includes(p.id)||trail.features.includes(p.trail));
      // Context tracks should not enlarge the selected trail's initial bounds.
      const context=content.features.features.filter(({properties:p})=>
        map.atlas && p.kind==='route' && !trail.features.includes(p.id));
      const otherPhotos=content.features.features.filter(f=>f.properties.photo&&!focus.includes(f));
      content.features.features=[...context,...focus,...otherPhotos];
      const points=focus.flatMap(f=>f.geometry.type==='Point'?[f.geometry.coordinates]:f.geometry.coordinates);
      map.bounds=[Math.min,Math.max].map(limit=>[0,1].map(axis=>limit(...points.map(p=>p[axis]))));
      delete map.chapters;
    }
  }
  const basemap=await fetchData(map.basemap);
  return {...content,basemap};
}
export function dateLabel(date) {
  return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
}
