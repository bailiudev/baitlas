import {readdir} from 'node:fs/promises';
import path from 'node:path';

const contexts=['none','parent','project'];
function checkFields(value,fields,where){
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
  if(!files.has(root)&&files.has('project')){
    const [{view,...project},{points},{lines},content,base]=await Promise.all(
      ['project','points','lines','cards','base/config'].map(load));
    return {project,map:{...base,...view},points,lines,content};
  }
  const cards=Object.create(null),subpages=[],anchors=[],markers=[],routes=[];
  const views=Object.create(null);
  function addCard(id,card){
    if(Object.hasOwn(cards,id))throw Error('Duplicate page or point card '+id);
    cards[id]=card;
  }

  function addMarker({body,photo,alt,credit,display='icon',...point},own,page){
    if('source' in point)throw Error('Use Markdown links in marker body for '+point.id);
    if(own.length===1)point.line??=own[0];
    if(!own.includes(point.line))throw Error('Missing or unknown line for '+point.id+' in '+page);
    if(!['thumbnail','icon'].includes(display))throw Error('Invalid marker display for '+point.id);
    point.preset='marker';
    // Visibility comes from the page tree, independently of the icon preset.
    point.scope='all';
    point.display=display;
    if(point.action?.target!==undefined){
      if([body,photo,alt,credit].some(v=>v!==undefined))
        throw Error('Reused card cannot have inline content: '+point.id);
    }else{
      if(display==='thumbnail'||point.capturedAt||alt!==undefined||credit!==undefined)photo??=point.id;
      addCard(point.id,{body,photo,alt:alt??point.title,credit});
    }
    markers.push(point);
  }

  async function visit(id,ancestors,inherited){
    if(typeof id!=='string'||!/^[a-z0-9_-]+$/.test(id)||!files.delete(id))
      throw Error('Missing or repeated page '+id);
    const {pages=[],markers:points=[],lines=[],info,label,defaults={},contextLines,...meta}=await load(id);
    const depth=ancestors.length;
    const settings=pageDefaults(inherited,defaults,id);
    const mode=contextLines===undefined?settings.page:contextLines;
    if(!contexts.includes(mode))throw Error('Invalid contextLines in '+id);
    checkFields(info,['body','title','date','period','summary','profile'],id+' info');
    if(![pages,points,lines].every(Array.isArray)||typeof info.body!=='string'||'id' in meta)
      throw Error('Invalid page '+id+'.yaml');
    const own=lines.map(line=>line.id);
    if(info.profile!==undefined&&!lines.some(l=>l.id===info.profile&&l.profile))throw Error('Unknown profile in '+id);
    const view=views[id]={id,parent:ancestors.at(-1)?.id,active:own.slice(),context:[],markers:points.map(p=>p.id),
      labels:[],profile:info.profile,detail:depth>0&&!pages.length};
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
      const {preset,text=meta.title,short,subtitle,side,line=own[0],...style}=label;
      const focus=preset==='numbered';
      if(side!==undefined&&!focus)throw Error('Only a numbered badge accepts side: '+id);
      if(focus)style.tolerance??=96;
      if(visible(label,'label'))for(const ancestor of ancestors)ancestor.labels.push(id);
      anchors.push({...style,id:id+'_label',preset:preset==='route'?'subpage':'badge',line,label:{full:text,short,subtitle},action:{target:id}});
      const {body,title,...details}=info;
      subpages.push({...meta,...details,storyTitle:title,id,lines:view.active,preferredSide:side,focus});
      addCard(id,body);
    }
    for(const line of lines){
      for(const key of ['link','parallel'])if(line[key]!==undefined&&typeof line[key]!=='boolean')throw Error('Invalid '+key+' in '+id);
      if(line.link)line.link=id;
      if(visible(line,'line'))for(const ancestor of ancestors)ancestor.active.push(line.id);
    }
    for(const point of points)if(visible(point,'marker'))for(const ancestor of ancestors)ancestor.markers.push(point.id);
    routes.push({depth,lines,view,ancestors,mode});
    for(const child of pages)await visit(child,[...ancestors,view],settings);
    for(const point of points)addMarker(point,own,id);
    if(!depth)return {...meta,id,subpages,notes:info.body,storyTitle:info.title};
  }

  const {notes,view={},storyTitle,...project}=await visit(root,[],{page:'none',marker:true,line:true,label:true});
  if(files.size)throw Error('Unreferenced page '+[...files].join(', '));
  // Never reintroduce a hidden descendant as background. Parent context
  // includes only the parent's active lines, never its own background.
  for(const {view,mode,ancestors} of routes){
    if(mode==='none')continue;
    const parent=ancestors.at(-1);
    for(const owner of routes){
      if(owner.view===view||owner.ancestors.includes(view))continue;
      for(const {id} of owner.lines)if(mode==='project'||parent?.active.includes(id))view.context.push(id);
    }
  }
  const lines=routes.sort((a,b)=>b.depth-a.depth).flatMap(page=>page.lines);
  checkFields(view,['bounds','framing','photoMinZoom','selectedZoom','routeNote'],root+' view');
  const config=await load('map/map');
  checkFields(config,['extent','zoom','note','sources','regionNote','legend','preparation'],'map/map.yaml');
  checkFields(config.zoom,['min','max'],'map/map.yaml zoom');
  const {preparation,...settings}=config;
  const {selectedZoom,...framing}=view;
  const map={basemap:'atlas',...settings,bounds:settings.extent,...framing};
  if(selectedZoom!==undefined)map.zoom.selected=selectedZoom;
  if(storyTitle)map.storyTitle=storyTitle;
  return {project,map,points:[...anchors,...markers],lines,content:{notes,cards},views};
}
