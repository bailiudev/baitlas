const version=document.querySelector('meta[name="baitlas-build"]')?.content;
export function versionedAsset(path) {
  const url=new URL(path,document.baseURI);
  if(version) url.searchParams.set('v',version);
  return url.href;
}
export async function fetchData(path) {
  const response=await fetch(versionedAsset(path));
  if(!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
  return response.json();
}
export async function loadProject(id) {
  if(!/^[a-z0-9_-]+$/.test(id)) throw new Error('Invalid project identifier');
  const base=`resources/projects/${id}/`;
  const [content,basemap]=await Promise.all([
    fetchData(base+'project.json'),fetchData(base+'maps/basemap.geojson')
  ]);
  const {pages}=content;
  const pageId=document.body.dataset.pageId;
  if(!Object.hasOwn(pages,pageId))throw Error('Unknown project page');

  const chapter=new URLSearchParams(location.hash.slice(1)).get('chapter');
  if(chapter&&chapter!==id&&Object.hasOwn(pages,chapter))return {redirect:id+'/'+chapter+'/'};
  return {languages:pages[pageId].languages,resolve(language){
    const {zh,...base}=content;
    const localized=zh?structuredClone(base):base;
    if(language==='zh')for(const [path,value] of zh){
      let node=localized;
      for(const key of path.slice(0,-1))node=node[key];
      node[path.at(-1)]=value;
    }
    return projectData(id,pageId,localized,basemap);
  }};
}

function projectData(id,pageId,{map,pages,markers,lines},basemap){
  const page=pages[pageId];
  const scope=page.parent?pageId:'overview';
  map.places=map.places.filter(p=>!p.scope||[p.scope].flat().some(s=>s==='all'||s===scope));

  const target=key=>key&&Object.hasOwn(pages,key)?{id:key,...pages[key]}:undefined;
  const line=key=>({...lines[key],id:key,link:target(lines[key].link)});
  for(const region of map.regions)region.properties.link=target(region.properties.link);
  const stops=Object.fromEntries(page.markers.map(key=>{
    const marker=markers[key];
    return [key,{...marker,id:key,body:markers[marker.card??key].body}];
  }));
  return {projectId:id,map,basemap,page:{
    ...page,id:pageId,parent:target(page.parent),profile:lines[page.profile],
    markers:stops,labels:page.labels.map(target),
    lines:page.lines.map(line),contextLines:page.contextLines.map(line)
  }};
}
