import {readFile,writeFile,readdir,mkdir,access,copyFile,cp,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {yaml,mapFeatures,markdown} from './content-utils.js';
import {validateContent} from './validate.js';
import {prepareBasemap,serializeBasemap} from './build-map.js';
import {validateDirectory,mapThumbnail,homeFeatures} from './catalog.js';
const root=fileURLToPath(new URL('../../',import.meta.url));
const projectsDir=path.join(root,'data/projects');
const dist=path.join(root,'dist');
const read=p=>readFile(p,'utf8');
const about=markdown(await read(path.join(root,'data/pages/about.md')));
const shell=await read(path.join(root,'src/app/page-template.html'));
const directory=yaml(await read(path.join(root,'data/pages/directory.yaml')));
const version=randomUUID();
const loading='<p class="loading" role="status">Opening the atlas…</p>';
async function writePage(relative,page,project='') {
  const depth=relative.split('/').length-1;
  const base='../'.repeat(depth)||'./';
  let html=shell.replaceAll('__VERSION__',version).replace('__BASE__',base).replace('__PAGE__',page).replace('__PROJECT__',project);
  if(page==='about') html=html.replace(loading,`<section class="about-page">${about}</section>`);
  const destination=path.join(dist,relative);
  await mkdir(path.dirname(destination),{recursive:true});
  await writeFile(destination,html);
}
const output=[];
for(const entry of (await readdir(projectsDir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
  if(!entry.isDirectory()) continue;
  const id=entry.name, dir=path.join(projectsDir,id);
  const project=yaml(await read(path.join(dir,'project.yaml')));
  if(project.id!==id || !/^[a-z0-9_-]+$/.test(id)) throw new Error(`Project ID must match its folder: ${id}`);
  const sources=yaml(await read(path.join(dir,'sources.yaml')));
  const map=yaml(await read(path.join(dir,'maps/config.yaml')));
  const timeline=yaml(await read(path.join(dir,'timeline.yaml')));
  const features=mapFeatures(...await Promise.all(['points','labels','routes','regions'].map(name=>read(path.join(dir,'maps',`${name}.yaml`)).then(yaml))));
  const cardSource=yaml(await read(path.join(dir,'cards.yaml')));
  if(!cardSource||typeof cardSource!=='object'||Array.isArray(cardSource)||Object.keys(cardSource).length!==1||!cardSource.cards||typeof cardSource.cards!=='object'||Array.isArray(cardSource.cards))throw new Error(`Invalid cards.yaml for ${id}`);
  const cards=Object.create(null);
  for(const [cardId,text] of Object.entries(cardSource.cards)) {
    if(!/^[a-z0-9_-]+$/.test(cardId)||typeof text!=='string'||!text.trim())throw new Error(`Invalid card ${cardId} in ${id}`);
    cards[cardId]=markdown(text,id);
  }
  const notes=markdown(await read(path.join(dir,'notes.md')),id);
  validateContent(project,map,timeline,features,cards,sources);
  const basemap=await prepareBasemap(dir,map);
  const runtimeAssets=new Set();
  for(const f of features)if(f.properties.photo)runtimeAssets.add(f.properties.thumbnail);
  map.basemap=`resources/projects/${id}/maps/basemap.geojson`;
  for(const html of [...Object.values(cards),notes]) for(const m of html.matchAll(/src="([^"]+)"/g)) {
    const prefix=`resources/projects/${id}/`;
    if(!m[1].startsWith(prefix))throw new Error(`Invalid image path: ${m[1]}`);
    const relative=m[1].slice(prefix.length);
    await access(path.join(dir,relative));
    runtimeAssets.add(relative);
  }
  timeline.events.sort((a,b)=>a.date.localeCompare(b.date));
  output.push({id,project,sources:sources.sources,map,basemap,timeline:timeline.events,features:{type:'FeatureCollection',features},cards,notes,runtimeAssets,dir});
}
const published=output.filter(item=>!item.project.draft);
validateDirectory(directory,published.map(item=>item.project));
// Validate every project before replacing output. A full build removes stale files;
// a content-only build preserves the existing browser bundle.
if(process.env.BAITLAS_FULL_BUILD==='1') await rm(dist,{recursive:true,force:true});
else {
  await Promise.all(['read','hike','content','about'].map(name=>rm(path.join(dist,name),{recursive:true,force:true})));
  await rm(path.join(dist,'resources/projects'),{recursive:true,force:true});
  await rm(path.join(dist,'resources/projects.json'),{force:true});
  await rm(path.join(dist,'about.html'),{force:true});
}
await mkdir(dist,{recursive:true});
await cp(path.join(root,'public'),dist,{recursive:true});
await mkdir(path.join(dist,'resources'),{recursive:true});
await writeFile(path.join(dist,'resources/version.json'),JSON.stringify({version})+'\n');
await writePage('index.html','home');
await Promise.all(['content','about'].map(page=>writePage(`${page}/index.html`,page)));
for(const legacy of ['read','hike']){
  await mkdir(path.join(dist,legacy),{recursive:true});
  await writeFile(path.join(dist,legacy,'index.html'),'<!doctype html><meta charset="utf-8"><title>Content · Baitlas</title><meta http-equiv="refresh" content="0; url=../content/"><a href="../content/">Go to Content</a>');
}
for(const item of published) {
  const dest=path.join(dist,'resources/projects',item.id);await mkdir(dest,{recursive:true});
  const payload={project:item.project,sources:item.sources,map:item.map,features:item.features,timeline:item.timeline,cards:item.cards,notes:item.notes};
  await writeFile(path.join(dest,'project.json'),JSON.stringify(payload,null,2)+'\n');
  await writeFile(path.join(dest,'thumbnail.svg'),mapThumbnail(item.map,item.features.features));
  await mkdir(path.join(dest,'maps'),{recursive:true});
  await writeFile(path.join(dest,'maps/basemap.geojson'),serializeBasemap(item.basemap));
  for(const relative of item.runtimeAssets) {
    const target=path.join(dest,relative);
    await mkdir(path.dirname(target),{recursive:true});
    await copyFile(path.join(item.dir,relative),target);
  }
  const page=item.project.category.toLowerCase();
  await writePage(`${page}/${item.id}/index.html`,page,item.id);
  console.log(`Built ${item.id}: ${item.timeline.length} events, ${item.features.features.length} features, ${Object.keys(item.cards).length} cards`);
}
const catalog=published.map(({project:p,features})=>({id:p.id,title:p.title,description:p.description,period:p.period,category:p.category,region:p.region,featured:p.featured,published:p.published,home:p.home,homeFeatures:p.home?homeFeatures(features.features):undefined,url:`${p.category.toLowerCase()}/${p.id}/`,thumbnail:`resources/projects/${p.id}/thumbnail.svg`}));
await writeFile(path.join(dist,'resources/projects.json'),JSON.stringify(catalog,null,2)+'\n');
await writeFile(path.join(dist,'resources/directory.json'),JSON.stringify(directory,null,2)+'\n');
const focusBounds=published.filter(item=>item.project.home).map(item=>item.project.home.bounds);
if(focusBounds.length){
  const coordinates=focusBounds.flat();
  const west=Math.min(...coordinates.map(c=>c[0])),east=Math.max(...coordinates.map(c=>c[0]));
  const south=Math.min(...coordinates.map(c=>c[1])),north=Math.max(...coordinates.map(c=>c[1]));
  const lonPad=Math.max(2,(east-west)*.12),latPad=Math.max(2,(north-south)*.12);
  const extent=[[Math.max(-180,west-lonPad),Math.max(-90,south-latPad)],[Math.min(180,east+lonPad),Math.min(90,north+latPad)]];
  const homeBase=await prepareBasemap(published[0].dir,{basemap:'natural-earth',extent});
  await writeFile(path.join(dist,'resources/home-basemap.geojson'),serializeBasemap(homeBase));
}
