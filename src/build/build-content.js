import {translations} from './localize.js';
import {buildTerrain} from './terrain.js';
import {preparePhotos} from './photo-previews.js';
import {projectPage} from './project-page.js';
import {readProject} from './project-data.js';
import {readFile,writeFile,readdir,mkdir,access,copyFile,cp,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {yaml,markdown} from './content-utils.js';
import {serializeBasemap} from './build-map.js';
import {validateDirectory,atlasThumbnail} from './catalog.js';
const root=fileURLToPath(new URL('../../',import.meta.url));
const projectsDir=path.join(root,'data/projects');
const dist=path.join(root,'dist');
const projectAssets=path.join(dist,'resources/projects');
const sitePages=['about'];
const projectIdPattern=/^[a-z0-9_-]+$/;
const reservedProjectIds=new Set([...sitePages,'read','hike','brand','content','resources']);
const read=p=>readFile(p,'utf8');
const [aboutBody,aboutContact]=(await read(path.join(root,'data/pages/about.md'))).split(/(?=^## Contact$)/m);
const [aboutIntro,...aboutSections]=aboutBody.split(/(?=^## )/m);
const shell=await read(path.join(root,'src/app/page-template.html'));
const directory=yaml(await read(path.join(root,'data/pages/directory.yaml')));
const version=randomUUID();
const loading='<p class="loading" role="status">Opening the atlas…</p>';
async function writePage(relative,page,item,pageId) {
  const project=item?.id??'';
  const depth=relative.split('/').length-1;
  const base='../'.repeat(depth)||'./';
  let html=shell.replaceAll('__VERSION__',version).replace('__BASE__',base).replace('__PAGE__',page).replace('__PROJECT__',project);
  if(page==='about'){
    html=html.replace(loading,()=>`<article class="about-page">
      <img class="about-photo" src="resources/about.webp?v=${version}" width="1600" height="1200" alt="Bai Liu beside a trail map at Santa Elena Canyon">
      <div class="about-bio">
        <div class="about-intro">${markdown(aboutIntro)}</div>
        <div class="about-sections">${aboutSections.map(section=>`<section>${markdown(section)}</section>`).join('')}</div>
      </div>
      <section class="about-contact">${markdown(aboutContact)}</section>
    </article>`);
  }
  if(item){
    const basePath=`resources/projects/${project}/`;
    const hints=['project.json','maps/basemap.geojson'].map(file=>
      `<link rel="preload" as="fetch" crossorigin href="${basePath}${file}?v=${version}">`);
    const level=item.pages[pageId].label?.preset==='route'&&item.map.terrain.detailZoom!==undefined?'detail':'overview';
    hints.push(`<link rel="preload" as="image" href="${basePath}maps/atlas/${level}.webp?v=${version}">`);
    html=html.replace('<body ', `<body class="project-page" data-page-id="${pageId}" `)
      .replace('</head>',hints.join('\n  ')+'\n</head>')
      .replace(loading,()=>{
        const english=projectPage(item.project,item.pages[pageId]);
        if(!item.pages[pageId].languages.includes('zh'))return english;
        const chinese=projectPage(item.zh.project,item.zh.pages[pageId]);
        return english+'<template id="zh-page">'+chinese+'</template>';
      });
  }
  const destination=path.join(dist,relative);
  await mkdir(path.dirname(destination),{recursive:true});
  await writeFile(destination,html);
}
const output=[];
for(const entry of (await readdir(projectsDir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
  if(!entry.isDirectory()) continue;
  const id=entry.name, dir=path.join(projectsDir,id);
  const item=await readProject(dir);
  const {project,map,markers,pages}=item;
  if(pages[id].languages.includes('zh'))item.zh=await readProject(dir,'zh');
  if(project.id!==id || !projectIdPattern.test(id)) throw new Error(`Project ID must match its folder: ${id}`);
  if(reservedProjectIds.has(id)) throw new Error(`Project ID conflicts with a site path: ${id}`);
  const runtimeAssets=new Set();
  if(project.home?.photo){
    const photo='images/'+project.home.photo+'.jpg';
    await access(path.join(dir,photo));
    runtimeAssets.add(photo);
  }
  const {atlas,assets:artwork}=await buildTerrain(path.join(dir,'map'));
  map.terrain=atlas;
  for(const marker of Object.values(markers))if(marker.thumbnail)runtimeAssets.add(marker.thumbnail);
  const bodies=[item,item.zh].filter(Boolean).flatMap(data=>[
    ...Object.values(data.markers),...Object.values(data.pages).map(page=>page.info)
  ]);
  for(const {body=''} of bodies)for(const m of body.matchAll(/src="([^"]+)"/g)){
    const prefix=`resources/projects/${id}/`;
    if(!m[1].startsWith(prefix))throw new Error(`Invalid image path: ${m[1]}`);
    const relative=m[1].slice(prefix.length);
    await access(path.join(dir,relative));
    runtimeAssets.add(relative);
  }
  output.push({...item,id,bodies,runtimeAssets,artwork,dir});
}
const published=output.filter(item=>!item.project.draft);
validateDirectory(directory,published.map(item=>item.project));
// Validate every project before replacing output. A full build removes stale files;
// a content-only build preserves the existing browser bundle.
if(process.env.BAITLAS_FULL_BUILD==='1') await rm(dist,{recursive:true,force:true});
else {
  // Use the previous build's project assets to find pages for removed or unpublished projects.
  const previousProjects=await readdir(projectAssets,{withFileTypes:true}).catch(error=>{
    if(error.code==='ENOENT')return [];
    throw error;
  });
  const previousPages=previousProjects
    .filter(entry=>entry.isDirectory()&&projectIdPattern.test(entry.name)&&!reservedProjectIds.has(entry.name))
    .map(entry=>entry.name);
  await Promise.all([...sitePages,...previousPages].map(name=>rm(path.join(dist,name),{recursive:true,force:true})));
  await rm(projectAssets,{recursive:true,force:true});
}
await mkdir(path.join(dist,'resources'),{recursive:true});
await copyFile(path.join(root,'data/pages/about.webp'),path.join(dist,'resources/about.webp'));
await copyFile(path.join(root,'data/shared/maps/world.webp'),path.join(dist,'resources/world.webp'));
await cp(path.join(root,'data/shared/icons'),path.join(dist,'resources/icons'),{recursive:true});
await writeFile(path.join(dist,'resources/version.json'),JSON.stringify({version})+'\n');
await writePage('index.html','home');
await Promise.all(sitePages.map(page=>writePage(`${page}/index.html`,page)));
for(const item of published) {
  const dest=path.join(projectAssets,item.id);await mkdir(dest,{recursive:true});
  await preparePhotos(item,dest,version);
  const {map,markers,lines}=item;
  const pages=Object.fromEntries(Object.entries(item.pages).map(([id,{info,...page}])=>[id,page]));
  const content={map,pages,markers,lines};
  if(item.zh){
    const zhPages=Object.fromEntries(Object.entries(item.zh.pages).map(([id,{info,...page}])=>[id,page]));
    content.zh=translations(content,{map:item.zh.map,pages:zhPages,markers:item.zh.markers,lines:item.zh.lines});
  }
  await writeFile(path.join(dest,'project.json'),JSON.stringify(content)+'\n');
  const thumbnail=await atlasThumbnail(map,pages[item.id].bounds,item.basemap.features,item.artwork.get('overview.webp'));
  await writeFile(path.join(dest,'thumbnail.svg'),thumbnail);
  await mkdir(path.join(dest,'maps'),{recursive:true});
  await writeFile(path.join(dest,'maps/basemap.geojson'),serializeBasemap(item.basemap));
  const folder=path.join(dest,'maps/atlas');
  await mkdir(path.join(folder,'tiles'),{recursive:true});
  for(const [file,contents] of item.artwork)await writeFile(path.join(folder,file),contents);
  for(const relative of item.runtimeAssets) {
    const target=path.join(dest,relative);
    await mkdir(path.dirname(target),{recursive:true});
    await copyFile(path.join(item.dir,relative),target);
  }
  for(const id of Object.keys(pages)){
    const folder=id===item.id?item.id:item.id+'/'+id;
    await writePage(folder+'/index.html','project',item,id);
  }
  for(const [alias,target] of item.redirects){
    const dir=path.join(dist,item.id,alias);
    await mkdir(dir,{recursive:true});
    await writeFile(path.join(dir,'index.html'),`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=../${target}/"><a href="../${target}/">Continue to the new page</a>`);
  }
  console.log(`Built ${item.id}: ${Object.keys(pages).length} pages, ${Object.keys(markers).length} markers`);
}
const catalog=published.map(({project:p,cover})=>({id:p.id,title:p.title,period:p.period,region:p.region,home:p.home,cover,url:`${p.id}/`,thumbnail:`resources/projects/${p.id}/thumbnail.svg`}));
await writeFile(path.join(dist,'resources/projects.json'),JSON.stringify(catalog,null,2)+'\n');
await writeFile(path.join(dist,'resources/directory.json'),JSON.stringify(directory,null,2)+'\n');
