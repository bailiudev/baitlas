import {readdir} from 'node:fs/promises';
import path from 'node:path';

// Translate page ownership into the flat lists consumed by the map compiler.
// Only filenames from this directory may be referenced, never arbitrary paths.
export async function readPages(dir,load){
  const root=path.basename(dir);
  const files=new Set((await readdir(dir)).filter(f=>f.endsWith('.yaml')).map(f=>f.slice(0,-5)));
  if(!files.has(root)&&files.has('project')){
    // Older chapter/timeline projects still use the four-file format.
    return Promise.all(['project','points','lines','cards'].map(load));
  }
  const cards=Object.create(null),subpages=[],anchors=[],markers=[],routes=[];
  function addCard(id,card){
    if(Object.hasOwn(cards,id))throw Error('Duplicate page or point card '+id);
    cards[id]=card;
  }

  function addPoint({body,photo,alt,credit,...point},own,page){
    if(own.length===1)point.line??=own[0];
    if(!own.includes(point.line))throw Error('Missing or unknown line for '+point.id+' in '+page);
    if(point.action?.target!==undefined){
      if([body,photo,alt,credit].some(v=>v!==undefined))
        throw Error('Reused card cannot have inline content: '+point.id);
    }else{
      const hasImage=['photo','poi'].includes(point.preset)||alt!==undefined||credit!==undefined;
      if(hasImage&&photo===undefined)photo=point.id;
      addCard(point.id,{body,photo,alt:alt??point.title,credit});
    }
    markers.push(point);
  }

  async function visit(id,depth){
    if(typeof id!=='string'||!/^[a-z0-9_-]+$/.test(id)||!files.delete(id))
      throw Error('Missing or repeated page '+id);
    const {pages=[],points=[],lines=[],body,label,...meta}=await load(id);
    if(![pages,points,lines].every(Array.isArray)||typeof body!=='string'||'id' in meta)
      throw Error('Invalid page '+id+'.yaml');
    const own=lines.map(line=>line.id);
    const routeIds=[...own];
    if(!depth&&label!==undefined)throw Error('Overview cannot have an entry label: '+id);
    if(depth){
      const fields=['title','period','date','storyTitle','summary','source','aliases'];
      const unknown=Object.keys(meta).find(key=>!fields.includes(key));
      if(unknown)throw Error('Unknown field '+unknown+' in '+id+'.yaml');
      if(!['badge','subpage'].includes(label?.preset)||!meta.title||!body.trim())
        throw Error('Page needs title, label and body: '+id);
      const {preset,text=meta.title,short,subtitle,side,line=own[0],...style}=label;
      const group=pages.length>0;
      if(group&&preset!=='badge')throw Error('Group needs a badge: '+id);
      const focus=preset==='badge'&&!group;
      if(side!==undefined&&!focus)throw Error('Only a focused badge accepts side: '+id);
      if(focus)style.tolerance??=96;
      anchors.push({...style,id:id+'_label',preset,line,label:{full:text,short,subtitle},action:{target:id}});
      subpages.push({...meta,id,lines:routeIds,preferredSide:side,focus});
      addCard(id,body);
    }
    // A group frames its own lines plus its descendants, while its points
    // and label keep their own local line references.
    for(const child of pages){
      routeIds.push(...await visit(child,depth+1));
    }
    for(const point of points)addPoint(point,own,id);
    routes.push({depth,lines});
    return depth?routeIds:{...meta,id,subpages,notes:body};
  }

  const {notes,...project}=await visit(root,0);
  if(files.size)throw Error('Unreferenced page '+[...files].join(', '));
  // Detail tracks precede group routes. Keep author order within each level.
  const lines=routes.sort((a,b)=>b.depth-a.depth).flatMap(page=>page.lines);
  return [project,{points:[...anchors,...markers]},{lines},{notes,cards}];
}
