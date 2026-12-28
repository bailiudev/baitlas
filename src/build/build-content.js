import {preparePhotos} from './photo-previews.js';
import {projectPage} from './project-page.js';
import {readProject} from './project-data.js';
import {readFile,writeFile,readdir,mkdir,access,copyFile,cp,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {yaml,markdown} from './content-utils.js';
import {validateContent} from './validate.js';
import {prepareBasemap,serializeBasemap} from './build-map.js';
import {validateDirectory,mapThumbnail,atlasThumbnail} from './catalog.js';
const root=fileURLToPath(new URL('../../',import.meta.url));
const projectsDir=path.join(root,'data/projects');
const dist=path.join(root,'dist');
const projectAssets=path.join(dist,'resources/projects');
const sitePages=['about'];
const legacyDirs=['read','hike','brand','content'];
const legacyRootIcons=['apple-touch-icon.png','favicon.ico','favicon.svg','icon-192.png','icon-512.png','icon.svg','logo-light.svg','site.webmanifest'];
const projectIdPattern=/^[a-z0-9_-]+$/;
const reservedProjectIds=new Set([...sitePages,...legacyDirs,'resources']);
const read=p=>readFile(p,'utf8');
const [aboutBody,aboutContact]=(await read(path.join(root,'data/pages/about.md'))).split(/(?=^## Contact$)/m);
const [aboutIntro,...aboutSections]=aboutBody.split(/(?=^## )/m);
const shell=await read(path.join(root,'src/app/page-template.html'));
const directory=yaml(await read(path.join(root,'data/pages/directory.yaml')));
const version=randomUUID();
const loading='<p class="loading" role="status">Opening the atlas…</p>';
async function writePage(relative,page,item,trail) {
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
    if(item.map.atlas){
      const level=trail?'detail':'overview';
      hints.push(`<link rel="preload" as="image" href="${basePath}maps/atlas/${level}.webp?v=${version}">`);
    }
    html=html.replace('<body ', '<body class="project-page" ')
      .replace('</head>',hints.join('\n  ')+'\n</head>')
      .replace(loading,()=>projectPage(item,trail));
  }
  const destination=path.join(dist,relative);
  await mkdir(path.dirname(destination),{recursive:true});
  await writeFile(destination,html);
}
const output=[];
for(const entry of (await readdir(projectsDir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
  if(!entry.isDirectory()) continue;
  const id=entry.name, dir=path.join(projectsDir,id);
  const {project,map,sources,timeline,features,cards,notes,colors,terrain,labels,dayLabels,days,sharedRoad}=await readProject(dir);
  if(project.id!==id || !projectIdPattern.test(id)) throw new Error(`Project ID must match its folder: ${id}`);
  if(reservedProjectIds.has(id)) throw new Error(`Project ID conflicts with a site path: ${id}`);
  validateContent(project,map,timeline,features,cards,sources);
  const basemap=await prepareBasemap(dir,map);
  const runtimeAssets=new Set();
  if(project.home?.photo){
    const photo='images/'+project.home.photo+'.jpg';
    await access(path.join(dir,photo));
    runtimeAssets.add(photo);
  }
  if(map.basemap==='atlas'){
    const {bounds,elevationSources,legend=[]}=terrain;
    for(const {role,label,symbol} of legend){
      if(!Object.hasOwn(colors,role)||typeof label!=='string'||!label.trim()||
         (symbol!==undefined && symbol!=='river'))throw new Error('Invalid atlas legend for '+id);
    }
    const region=JSON.parse(await read(path.join(dir,'base/atlas/region.json')));
    basemap.features.push(...region.features);
    const grid=elevationSources?.length
      ?JSON.parse(await read(path.join(dir,'base/atlas/tiles/grid.json'))):null;
    map.atlas={colors,sharedRoad,bounds,region:region.bounds,labels,dayLabels,legend,grid};
    const layers=['region.webp','overview.webp','detail.webp','contours-detail.webp',
      ...Array.from({length:grid?grid.rows*grid.cols:0},(_,i)=>{
        const tile=`tiles/${i%grid.cols}-${Math.floor(i/grid.cols)}`;
        return [tile+'.webp',tile+'-facets.svg',tile+'-contours.svg'];
      }).flat()];
    for(const layer of layers){
      await access(path.join(dir,'base/atlas',layer));
      runtimeAssets.add('maps/atlas/'+layer);
    }
  }
  for(const f of features)if(f.properties.photo)runtimeAssets.add(f.properties.thumbnail);
  map.basemap=`resources/projects/${id}/maps/basemap.geojson`;
  for(const html of [...Object.values(cards),notes,...days.map(day=>day.notes)]) for(const m of html.matchAll(/src="([^"]+)"/g)) {
    const prefix=`resources/projects/${id}/`;
    if(!m[1].startsWith(prefix))throw new Error(`Invalid image path: ${m[1]}`);
    const relative=m[1].slice(prefix.length);
    await access(path.join(dir,relative));
    runtimeAssets.add(relative);
  }
  timeline.events.sort((a,b)=>a.date.localeCompare(b.date));
  output.push({id,project,sources:sources.sources,map,basemap,timeline:timeline.events,features:{type:'FeatureCollection',features},cards,notes,days,runtimeAssets,dir});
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
  await Promise.all([...legacyDirs,...sitePages,...previousPages].map(name=>rm(path.join(dist,name),{recursive:true,force:true})));
  await Promise.all(legacyRootIcons.map(name=>rm(path.join(dist,name),{force:true})));
  await rm(projectAssets,{recursive:true,force:true});
  await rm(path.join(dist,'resources/projects.json'),{force:true});
  await rm(path.join(dist,'resources/home-basemap.geojson'),{force:true});
  await rm(path.join(dist,'about.html'),{force:true});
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
  const payload={project:item.project,sources:item.sources,map:item.map,features:item.features,timeline:item.timeline,cards:item.cards,notes:item.notes};
  await writeFile(path.join(dest,'project.json'),JSON.stringify(payload,null,2)+'\n');
  const thumbnail=item.map.atlas
    ? await atlasThumbnail(item.map,item.features.features,item.basemap.features,path.join(item.dir,'base/atlas/overview.webp'))
    : mapThumbnail(item.map,item.features.features,item.basemap.features);
  await writeFile(path.join(dest,'thumbnail.svg'),thumbnail);
  await mkdir(path.join(dest,'maps'),{recursive:true});
  await writeFile(path.join(dest,'maps/basemap.geojson'),serializeBasemap(item.basemap));
  for(const relative of item.runtimeAssets) {
    const target=path.join(dest,relative);
    await mkdir(path.dirname(target),{recursive:true});
    await copyFile(path.join(item.dir,relative.replace(/^maps\//,'base/')),target);
  }
  await writePage(`${item.id}/index.html`,'project',item);
  if(item.map.subpages) for(const chapter of item.map.chapters){
    const route=chapter.features[0];
    const file=path.join(item.dir,'tracks',route+'.profile.json');
    const profile=await read(file).catch(error=>{
      if(error.code!=='ENOENT')throw error;
    });
    const samples=profile&&JSON.parse(profile);
    if(samples){
      const line=item.features.features.find(f=>f.properties.id===route);
      if(samples.length!==line.geometry.coordinates.length||samples.length<2||
        samples.some(([d,z,t],i)=>!Number.isFinite(d)||!Number.isFinite(z)||!Number.isInteger(t)||t<0||t>=86400||
          (i?d<=samples[i-1][0]||t<samples[i-1][2]:d!==0)))
        throw Error('Invalid elevation profile '+file);
    }
    await writePage(`${item.id}/${chapter.id}/index.html`,'project',item,{...chapter,profile:samples});
  }
  for(const day of item.days){
    await writePage(`${item.id}/${day.id}/index.html`,'project',{...item,notes:day.notes,map:{...item.map,storyTitle:day.title}});
  }
  console.log(`Built ${item.id}: ${item.timeline.length} events, ${item.features.features.length} features, ${Object.keys(item.cards).length} cards`);
}
const catalog=published.map(({project:p,cover})=>({id:p.id,title:p.title,description:p.description,period:p.period,category:p.category,region:p.region,featured:p.featured,published:p.published,home:p.home,cover,url:`${p.id}/`,thumbnail:`resources/projects/${p.id}/thumbnail.svg`}));
await writeFile(path.join(dist,'resources/projects.json'),JSON.stringify(catalog,null,2)+'\n');
await writeFile(path.join(dist,'resources/directory.json'),JSON.stringify(directory,null,2)+'\n');
