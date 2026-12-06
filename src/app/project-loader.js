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
  const basemap=await fetchData(map.basemap);
  return {...content,basemap};
}
export function dateLabel(date) {
  return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
}
