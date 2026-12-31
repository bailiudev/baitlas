import {readdir} from 'node:fs/promises';
import path from 'node:path';

const contexts=['none','parent','project'];
export function checkFields(value,fields,where){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid '+where);
  for(const key of Object.keys(value))if(!fields.includes(key))throw Error('Unknown field '+key+' in '+where);
}

function pageDefaults(parent,defaults,id){
  checkFields(defaults,['page','marker','line','label'],id+' defaults');
  const result={...parent};
  for(const [kind,settings] of Object.entries(defaults)){
    const field=kind==='page'?'contextLines':'visibleOnAncestors';
    checkFields(settings,[field],id+' defaults.'+kind);
    const value=settings[field];
    if(kind==='page'?!contexts.includes(value):typeof value!=='boolean')throw Error('Invalid '+field+' in '+id);
    result[kind]=value;
  }
  return result;
}

// Only filenames in this directory can be referenced. The page tree determines
// membership once, before the map compiler resolves styles and geometry.
export async function readPages(dir,load){
  const root=path.basename(dir);
  const files=new Set((await readdir(dir)).filter(f=>f.endsWith('.yaml')).map(f=>f.slice(0,-5)));
  const pages=Object.create(null),markers=[],nodes=[],redirects=new Map();
  let stage=0;

  async function visit(id,ancestors,inherited,parent){
    if(typeof id!=='string'||!/^[a-z0-9_-]+$/.test(id)||!files.delete(id))
      throw Error('Missing or repeated page '+id);
    const {pages:children=[],markers:points=[],lines=[],info,label,defaults={},contextLines,languages=parent?pages[parent].languages:['en'],...meta}=await load(id);
    const depth=ancestors.length;
    if(!Array.isArray(languages)||languages[0]!=='en'||languages.some(lang=>!['en','zh'].includes(lang)||
      (parent&&!pages[parent].languages.includes(lang))))throw Error('Invalid languages for '+id);
    const settings=pageDefaults(inherited,defaults,id);
    const mode=contextLines===undefined?settings.page:contextLines;
    if(!contexts.includes(mode))throw Error('Invalid contextLines in '+id);
    checkFields(info,['body','title','date','period','summary','profile'],id+' info');
    if(![children,points,lines].every(Array.isArray)||typeof info.body!=='string'||'id' in meta)
      throw Error('Invalid page '+id+'.yaml');
    const own=lines.map(line=>line.id);
    if(info.profile!==undefined){
      info.samples=lines.find(l=>l.id===info.profile)?.profile;
      if(!info.samples)throw Error('Unknown profile in '+id);
    }
    if(id==='overview'||redirects.has(id))throw Error('Reserved or aliased page id '+id);
    const page=pages[id]={languages,title:meta.title,info,parent,lines:own.slice(),contextLines:[],
      markers:points.map(p=>p.id),labels:[],profile:info.profile,detail:depth>0&&!children.length};
    function visible(item,kind){
      const value=item.visibleOnAncestors;
      if(value!==undefined&&typeof value!=='boolean')throw Error('Invalid visibleOnAncestors in '+id);
      return value??settings[kind];
    }
    if(!depth&&label!==undefined)throw Error('Overview cannot have an entry label: '+id);
    if(depth){
      checkFields(meta,['title','aliases'],id);
      if(!['badge','numbered','route'].includes(label?.preset)||!meta.title||!info.body.trim())
        throw Error('Page needs title, label and body: '+id);
      const {preset,side,line=own[0]}=label;
      if(side!==undefined&&(preset!=='numbered'||!['north','south'].includes(side)))throw Error('Invalid label side: '+id);
      page.label={...label,line,number:preset==='numbered'?++stage:undefined};
      if(visible(label,'label'))for(const ancestor of ancestors)ancestor.labels.push(id);
      const {aliases=[]}=meta;
      if(!Array.isArray(aliases))throw Error('Invalid aliases for '+id);
      for(const alias of aliases){
        if(typeof alias!=='string'||!/^[a-z0-9_-]+$/.test(alias)||alias==='overview'||pages[alias]||redirects.has(alias))
          throw Error('Invalid subpage alias '+alias);
        redirects.set(alias,id);
      }
    }
    for(const line of lines){
      for(const key of ['link','parallel'])if(line[key]!==undefined&&typeof line[key]!=='boolean')throw Error('Invalid '+key+' in '+id);
      if(line.link)line.link=id;
      if(visible(line,'line'))for(const ancestor of ancestors)ancestor.lines.push(line.id);
    }
    for(const point of points)if(visible(point,'marker'))for(const ancestor of ancestors)ancestor.markers.push(point.id);
    nodes.push({depth,lines,page,ancestors,mode});
    for(const child of children)await visit(child,[...ancestors,page],settings,id);
    for(const point of points){
      if(own.length===1)point.line??=own[0];
      if(!own.includes(point.line))throw Error('Missing or unknown line for '+point.id+' in '+id);
      markers.push(point);
    }
    if(!depth)return {...meta,id};
  }

  const {view={},...project}=await visit(root,[],{page:'none',marker:true,line:true,label:true});
  if(files.size)throw Error('Unreferenced page '+[...files].join(', '));
  // Never reintroduce a hidden descendant as background. Parent context
  // includes only the parent's active lines, never its own background.
  for(const {page,mode,ancestors} of nodes){
    if(mode==='none')continue;
    const parent=ancestors.at(-1);
    for(const owner of nodes){
      if(owner.page===page||owner.ancestors.includes(page))continue;
      for(const {id} of owner.lines)if(mode==='project'||parent?.lines.includes(id))page.contextLines.push(id);
    }
  }
  const lines=nodes.sort((a,b)=>b.depth-a.depth).flatMap(page=>page.lines);
  checkFields(view,['bounds','framing','routeNote'],root+' view');
  const config=await load('map/map');
  checkFields(config,['extent','zoom','note','sources','regionNote','legend','preparation'],'map/map.yaml');
  checkFields(config.zoom,['min','max'],'map/map.yaml zoom');
  const {preparation,...settings}=config;
  const {bounds=settings.extent,...options}=view;
  pages[root].bounds=bounds;
  return {project,pages,markers,lines,redirects,map:{...settings,...options}};
}
