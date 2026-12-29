import {readPages} from './page-files.js';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {yaml,markdown} from './content-utils.js';
import {coordinate} from './validate.js';
import {escapeHTML} from '../app/escape.js';

const read=async file=>yaml(await readFile(file,'utf8'));
const json=async file=>JSON.parse(await readFile(file,'utf8'));
const shared=name=>read(new URL('../../data/shared/layout/'+name+'.yaml',import.meta.url));
const [pointStyles,lineStyles,palette]=await Promise.all([shared('points'),shared('lines'),
  json(new URL('../../data/shared/colors/hiking.json',import.meta.url))]);
// Shared presets are immutable inputs. Merge only the fields explicitly overridden.
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function merge(a,b){
  if(!object(a)||!object(b))return b;
  return {...a,...Object.fromEntries(Object.entries(b).map(([key,value])=>[key,merge(a[key],value)]))};
}
function resolve(config,item){
  if(!Object.hasOwn(config.presets,item.preset))throw Error('Unknown preset for '+item.id);
  const value=structuredClone(merge(merge(config.defaults,config.presets[item.preset]),item));
  if(![0,1,2].includes(value.priority))throw Error('Invalid priority for '+item.id);
  return value;
}
function color(key,line){
  const value=key==='line'?line?.properties.color:palette.pigments[palette.roles[key]??key]??key;
  if(!/^#[\da-f]{6}$/i.test(value))throw Error('Invalid color '+key);
  return value;
}

export function compileLine(item){
  const {id,preset,priority,scope,style,context,source,path:coordinates}=resolve(lineStyles,item);
  if(item.day!==undefined)throw Error('Use style.color instead of day for '+id);
  if(source&&(!['recorded','inferred','schematic'].includes(source.type)||
     (source.url&&!/^https:\/\//.test(source.url))))throw Error('Invalid line source for '+id);
  if(!Array.isArray(coordinates)||coordinates.length<2)throw Error('Invalid route '+id);
  coordinates.forEach(coordinate);
  if(!Number.isFinite(style.width)||style.width<=0||!['solid','dashed','dotted','dash-dot'].includes(style.pattern)||
     ![style.opacity,context.opacity].every(v=>Number.isFinite(v)&&v>=0&&v<=1)||
     ![0,1,2].includes(context.priority)||style.arrow?.type!=='none')throw Error('Invalid line style for '+id);
  if(style.outline){
    if(!Number.isFinite(style.outline.width)||style.outline.width<0)throw Error('Invalid outline for '+id);
    style.outline={...style.outline,color:color(style.outline.color)};
  }
  const properties={id,kind:'route',mode:preset,priority,scope,style,context,source,link:item.link,parallel:item.parallel,
    description:source?.description,approximate:source?.type==='inferred'||source?.type==='schematic'};
  properties.color=color(style.color);
  return {type:'Feature',properties,geometry:{type:'LineString',coordinates}};
}

// Interpolate by distance along the track, independent of sampling density.
export function alongLine(coords,fraction){
  if(!coords||!Number.isFinite(fraction)||fraction<0||fraction>1)throw Error('Invalid line fraction');
  const rad=Math.PI/180;
  const lengths=coords.slice(1).map(([x,y],i)=>{
    const [a,b]=coords[i];
    return Math.asin(Math.sqrt(Math.min(1,Math.sin((y-b)*rad/2)**2+
      Math.cos(b*rad)*Math.cos(y*rad)*Math.sin((x-a)*rad/2)**2)));
  });
  let remaining=lengths.reduce((a,b)=>a+b,0)*fraction;
  for(const [i,length] of lengths.entries()){
    if(length&&remaining<=length)return coords[i].map((v,j)=>v+(coords[i+1][j]-v)*remaining/length);
    remaining-=length;
  }
  return coords.at(-1);
}

export function compilePoint(raw,lines){
  const item={...raw};
  if(typeof item.label==='string')item.label={full:item.label};
  if(typeof item.icon==='string')item.icon={symbol:item.icon};
  const p=resolve(pointStyles,item);
  const line=lines.get(p.line);
  if((p.line||['subpage','badge','chapter','marker','photo','poi','drive-label'].includes(p.preset))&&!line)throw Error('Unknown line for '+p.id);
  if(p.preset==='badge'){
    if(!p.label?.full||p.scope!=='overview'||p.action?.type!=='subpage'||!p.action.target||p.icon||
       !Array.isArray(p.offset)||p.offset.length!==2||!p.offset.every(Number.isFinite)||
       !Number.isInteger(p.tolerance)||p.tolerance<0||p.tolerance>96)throw Error('Invalid badge '+p.id);
    p.label.color??='line';
  }
  if(object(p.position))p.position=alongLine(line?.geometry.coordinates,p.position.fraction);
  coordinate(p.position);
  if(p.label && (typeof p.label.full!=='string'||!p.label.full.trim()||
     (p.label.rotation!==undefined&&!Number.isFinite(p.label.rotation))))throw Error('Invalid label for '+p.id);
  if(p.label?.curve!==undefined && (p.preset!=='river'||p.label.short||!Number.isFinite(p.label.curve)||Math.abs(p.label.curve)>2))
    throw Error('Invalid river curve for '+p.id);
  const compact=p.label?.compact;
  if(compact!==undefined&&(!object(compact)||p.preset!=='river'||p.label.curve===undefined||
     ![compact.belowZoom,compact.rotation,compact.curve,compact.direction].every(Number.isFinite)||
     Math.abs(compact.curve)>2))throw Error('Invalid compact river label for '+p.id);
  if(!p.action&&p.tolerance!==undefined&&(!Number.isInteger(p.tolerance)||p.tolerance<0||p.tolerance>256))
    throw Error('Invalid label tolerance for '+p.id);
  if(p.icon&&!['camera','village','camp','journal','fort','falls','confluence','trail','architecture','road','mountain','valley','plain','dot','diamond','triangle','square'].includes(p.icon.symbol))
    throw Error('Unknown icon for '+p.id);
  if(p.label?.short!==undefined&&(typeof p.label.short!=='string'||!p.label.short.trim()))throw Error('Invalid short label for '+p.id);
  if(p.connector?.enabled===false)p.connector=false;
  if(!p.label&&!p.icon?.symbol)throw Error('Missing icon or label for '+p.id);
  if(p.zoom&&(![p.zoom.min??0,p.zoom.max??18].every(Number.isFinite)||(p.zoom.min??0)>(p.zoom.max??18)))throw Error('Invalid zoom for '+p.id);
  for(const key of ['icon','label','connector']){
    const style=p[key];
    if(!style)continue;
    const size=style.size??style.width;
    if(size!==undefined&&(!Number.isFinite(size)||size<=0))throw Error('Invalid '+key+' size for '+p.id);
    if(style.color)p[key]={...style,color:color(style.color,line)};
  }
  return p;
}

const placeKey=text=>text.trim().replace(/\s+/g,' ').toLowerCase();

export function compilePlaces(places,collection){
  const lines=new Map();
  const manual=places.map(item=>{
    const point=compilePoint(item,lines);
    if(point.action||![1,2].includes(point.priority)||!point.label?.full)throw Error('Invalid manual place '+point.id);
    return point;
  });
  if(collection.type!=='FeatureCollection'||!Array.isArray(collection.features))throw Error('Invalid generated places');
  const generated=[];
  for(const {id,geometry,properties} of collection.features){
    const {name,preset,elevationFt}=properties;
    if(geometry.type!=='Point'||typeof name!=='string'||!['peak','terrain','landmark'].includes(preset)||
       (preset==='peak'?!Number.isInteger(elevationFt):elevationFt!==undefined))throw Error('Invalid generated place '+id);
    const position=geometry.coordinates;
    coordinate(position);
    // A range caption may be centered far from the gazetteer's anchor.
    // An explicit source ID also matches a renamed or translated label.
    if(manual.some(p=>{
      if(p.id===id)return true;
      if(![p.label.full,p.label.short].some(t=>t&&placeKey(t)===placeKey(name)))return false;
      const [x,y]=position,[lon,lat]=p.position;
      const km=111*Math.hypot((x-lon)*Math.cos(lat*Math.PI/180),y-lat);
      return km<=(p.preset==='range'?40:5);
    }))continue;
    const point=compilePoint({id,preset,position,label:name,zoom:{min:preset==='peak'?11:12}},lines);
    generated.push({...point,priority:3,elevationFt});
  }
  return [...manual,...generated];
}

function creditedPhoto(image,credit){
  return `<figure class="story-photo">${image}<details class="photo-credit">
      <summary aria-label="Photo credit"><span aria-hidden="true">i</span></summary>
      <div>${credit}</div>
    </details></figure>`;
}

export async function readProject(dir){
  const load=name=>read(path.join(dir,name+'.yaml'));
  const [files,regions]=await Promise.all([readPages(dir,load),json(path.join(dir,'base/regions.geojson'))]);
  const {project:{chapters,subpages,sources,...project},map:config,points:rawPoints,lines:rawLines,content,views}=files;
  if(!object(config)||!Array.isArray(rawPoints)||!Array.isArray(rawLines)||regions.type!=='FeatureCollection')throw Error('Invalid map data in '+dir);
  if(!object(content.cards)||typeof content.notes!=='string'||Object.keys(content).some(k=>!['cards','notes','events'].includes(k)))throw Error('Invalid cards in '+dir);
  const {terrain,places=[],...map}=config;
  if(map.basemap==='atlas'&&map.style){
    const {style}=map;
    style.ocean=color(style.ocean);
    for(const layer of [style.land,style.lakes,style.rivers]){
      if(layer?.color)layer.color=color(layer.color);
      if(layer?.fillColor)layer.fillColor=color(layer.fillColor);
    }
  }
  if(subpages&&chapters)throw Error('Choose chapters or subpages');
  if(subpages)map.subpages=true;
  const pages=subpages??chapters??[];
  if(!Array.isArray(pages)||pages.some(p=>!Array.isArray(p.lines)||!p.lines.length))throw Error('Each page needs a lines list');
  const pageIds=new Set();
  for(const page of pages){
    if(typeof page.id!=='string'||!/^[a-z0-9_-]+$/.test(page.id)||pageIds.has(page.id)||page.id==='overview')throw Error('Invalid or duplicate page '+page.id);
    if(new Set(page.lines).size!==page.lines.length)throw Error('Duplicate line on page '+page.id);
    for(const key of ['title','subtitle','period','date','card']){
      if(page[key]!==undefined&&(typeof page[key]!=='string'||!page[key].trim()))throw Error('Invalid '+key+' on page '+page.id);
    }
    pageIds.add(page.id);
  }
  const redirects=new Map();
  for(const {id,aliases=[]} of pages){
    if(!Array.isArray(aliases))throw Error('Invalid aliases for '+id);
    for(const alias of aliases){
      if(!subpages||typeof alias!=='string'||!/^[a-z0-9_-]+$/.test(alias)||alias==='overview'||pageIds.has(alias)||redirects.has(alias))
        throw Error('Invalid subpage alias '+alias);
      redirects.set(alias,id);
    }
  }
  const cards=Object.create(null),photos=new Map(),credits=new Map();
  for(const [id,entry] of Object.entries(content.cards)){
    const card=typeof entry==='string'?{body:entry}:entry;
    if(!/^[a-z0-9_-]+$/.test(id)||!object(card)||Object.keys(card).some(k=>!['body','photo','alt','credit'].includes(k))||
       (card.body!==undefined&&typeof card.body!=='string')||(!card.photo&&!card.body?.trim()))throw Error('Invalid card '+id);
    if(card.credit!==undefined&&(!card.photo||typeof card.credit!=='string'||!card.credit.trim()))throw Error('Invalid photo credit '+id);
    let html='';
    if(card.photo!==undefined){
      if(typeof card.photo!=='string'||!/^[a-zA-Z0-9_-]+$/.test(card.photo)||typeof card.alt!=='string'||!card.alt.trim())throw Error('Invalid card photo '+id);
      const image='images/'+card.photo+'.jpg';
      photos.set(id,image);
      const src='resources/projects/'+project.id+'/'+image;
      const img=`<img src="${src}" alt="${escapeHTML(card.alt)}" loading="lazy" />`;
      if(card.credit){
        const credit=markdown(card.credit);
        credits.set(src,credit);
        html=creditedPhoto(img,credit);
      }else html=`<p>${img}</p>\n`;
    }
    cards[id]=html+markdown(card.body??'',project.id);
  }
  const routes=rawLines.map(compileLine);
  const profiles=new Map();
  for(const {id,path,profile} of rawLines){
    if(profile===undefined)continue;
    if(!Array.isArray(profile)||profile.length!==path.length||profile.some((sample,i)=>{
      if(!Array.isArray(sample)||sample.length!==3)return true;
      const [d,z,t]=sample;
      return !Number.isFinite(d)||!Number.isFinite(z)||!Number.isInteger(t)||t<0||t>=86400||
        (i?d<=profile[i-1][0]||t<profile[i-1][2]:d!==0);
    }))throw Error('Invalid elevation profile '+id);
    profiles.set(id,profile);
  }
  const areas=regions.features.map(f=>({...f,properties:{...f.properties,kind:'region'}}));
  const colors=map.basemap==='atlas'?Object.fromEntries(Object.keys(palette.roles).map(key=>[key,color(key)])):null;
  if(colors)for(const area of areas)area.properties.color=colors.boundary;
  const lines=new Map(routes.map(f=>[f.properties.id,f]));
  const scopes=new Set(['all','overview',...pages.map(c=>c.id)]);
  for(const {properties:r} of routes){
    if(![r.scope].flat().every(s=>scopes.has(s)))throw Error('Unknown line scope for '+r.id);
  }
  const points=rawPoints.map(p=>compilePoint(p,lines));
  if(colors){
    if(points.some(p=>!p.action&&p.preset!=='badge'))throw Error('Move geographic labels to map.places');
    const generated=terrain?.gnis?await json(path.join(dir,'base/atlas/places.geojson')):{type:'FeatureCollection',features:[]};
    points.push(...compilePlaces(places,generated));
  }
  const ids=new Set([...lines.keys(),...areas.map(f=>f.properties.id)]);
  const labels=[],dayLabels=[],features=[],anchors=new Map();
  for(const p of points){
    const {id,position,preset,label,icon,priority,scope,line,connector,action,zoom}=p;
    if(![scope].flat().every(s=>scopes.has(s)||
        (s==='related-subpage'&&pages.some(c=>c.lines.includes(line)))))throw Error('Unknown scope for '+id);
    if(typeof id!=='string'||!/^[a-z0-9_-]+$/.test(id)||ids.has(id))throw Error('Invalid or duplicate point '+id);
    ids.add(id);
    if(action?.type==='subpage'||action?.type==='chapter'){
      if(action.type!==(subpages?'subpage':'chapter')||!pages.some(c=>c.id===action.target&&c.lines.includes(line))||anchors.has(action.target))throw Error('Invalid chapter target for '+id);
      anchors.set(action.target,p);
      if(preset==='badge'){
        if(!colors)throw Error('Badge requires atlas '+id);
        dayLabels.push({id,position,priority,scope,line,zoom,label,offset:p.offset,tolerance:p.tolerance,target:action.target});
        continue;
      }
      if(preset==='chapter')continue;
    }
    const geometry={type:'Point',coordinates:position};
    const common={id,priority,scope,zoom};
    if(!action){
      if(!label?.full)throw Error('Missing map label '+id);
      if(colors)labels.push({...common,point:position,text:label.full,elevationFt:p.elevationFt,short:label.short,kind:preset,angle:label.rotation,
        curve:label.curve,compact:label.compact,tolerance:p.tolerance,placement:p.placement,color:label.color,size:label.size,icon,...zoom});
      else features.push({type:'Feature',properties:{...common,kind:'label',text:label.full,style:preset},geometry});
      continue;
    }
    const card=action.type==='card'?(action.target??id):undefined;
    if(card!==undefined&&(typeof card!=='string'||!cards[card]))throw Error('Missing card for '+id);
    const title=p.title??label?.full;
    if(!title||!['card','subpage'].includes(action.type))throw Error('Invalid marker '+id);
    const properties={...common,kind:'marker',title,card,category:p.category,period:p.period,source:p.source,location_note:p.location_note,icon,connector,label};
    if(p.display==='thumbnail'||preset==='photo')properties.trail=line;
    else if(line)properties.route=line;
    if(preset==='subpage')properties.subpage=action.target;
    if(preset==='photo'||preset==='poi'||preset==='marker'){
      const image=photos.get(card);
      if((!image&&(p.display==='thumbnail'||preset!=='marker'))||!icon?.symbol)throw Error('Missing photo or icon for '+id);
      if(p.capturedAt!==undefined){
        if(typeof p.capturedAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(p.capturedAt)||!Number.isFinite(Date.parse(p.capturedAt)))
          throw Error('Invalid photo timestamp for '+id);
        properties.capturedAt=p.capturedAt;
      }
      const thumbnail=p.display==='thumbnail'||preset==='photo';
      properties.photo=true;
      properties.image=image;
      properties.display=thumbnail?'thumbnail':'icon';
      properties.category=thumbnail?'Trail photograph':icon.symbol[0].toUpperCase()+icon.symbol.slice(1);
      // Timestamped stops also use small previews in the grouped popup.
      if(image&&(thumbnail||p.capturedAt||preset==='poi'))properties.thumbnail=image.replace('images/','images/thumb_');
      else properties.symbolOnly=true;
    }
    features.push({type:'Feature',properties,geometry});
  }
  const detailPages=[];
  let stage=0;
  for(const page of pages){
    const p=anchors.get(page.id);
    if(!p?.label?.full||!page.lines.every(id=>lines.has(id)))throw Error('Missing page label or line for '+page.id);
    const {id,storyTitle,summary,date,source}=page;
    const card=subpages?(page.card??id):undefined;
    if(subpages&&!cards[card])throw Error('Missing page card '+card);
    if(page.regions?.some(region=>!areas.some(f=>f.properties.id===region)))throw Error('Unknown region in '+id);
    if(date&&(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))throw Error('Invalid date for '+id);
    const title=page.title??p.label.full;
    const period=page.period??(date?new Date(date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):p.label.subtitle);
    const subtitle=page.subtitle??p.label.subtitle;
    const profile=views?page.profile:profiles.has(page.lines[0]);
    if(subpages&&profile&&(!date||!subtitle?.includes(' · ')))throw Error('Profile needs date and distance · gain for '+id);
    if(p.preset==='badge'){
      const badge=dayLabels.find(b=>b.target===id);
      if(page.preferredSide!==undefined){
        if(!page.focus||!['north','south'].includes(page.preferredSide))throw Error('Invalid preferredSide for '+id);
        badge.preferredSide=page.preferredSide;
      }
      if(page.focus||map.numberedLabels)badge.number=++stage;
      Object.assign(badge,{title,storyTitle,card,period,date,trailStats:subtitle,features:page.lines,focus:page.focus===true});
      continue;
    }
    detailPages.push({id,title,anchor:p.position,priority:p.priority,
      ...(summary&&{summary}),...(storyTitle&&{storyTitle}),...(date&&{date}),...(source&&{source}),
      ...(period&&{period}),...(card&&{card}),
      ...(subpages&&subtitle&&{trailStats:subtitle}),
      features:[...page.lines,...(page.regions??[])],places:subpages?[p.id]:page.places});
  }
  if(detailPages.length)map.chapters=detailPages;
  // Context lines never expand the initial camera. On detail pages include
  // the actual stops as well, even when the historical route is approximate.
  if(views){
    const locations=new Map(features.map(f=>[f.properties.id,f.geometry.coordinates]));
    for(const view of Object.values(views)){
      if(!view.parent)continue;
      const coords=view.active.flatMap(id=>lines.get(id).geometry.coordinates);
      if(view.detail)for(const id of view.markers)coords.push(locations.get(id));
      view.bounds=[Math.min,Math.max].map(limit=>[0,1].map(axis=>coords.reduce((v,p)=>limit(v,p[axis]),coords[0][axis])));
    }
  }
  // Standalone story images share their event card's attribution.
  const notes=markdown(content.notes,project.id).replace(/<p>(<img src="([^"]+)"[^>]*>)<\/p>/g,(original,image,src)=>{
    const credit=credits.get(src);
    if(!credit)return original;
    return creditedPhoto(image,credit);
  });
  const sharedRoad={gap:lineStyles.shared.gap,gapColor:color(lineStyles.shared.gapColor)};
  return {project,map,views,terrain,redirects,labels,dayLabels,profiles,colors,sharedRoad,features:[...features,...routes,...areas],cards,
    notes,sources:{sources},timeline:{events:content.events??[]}};
}
