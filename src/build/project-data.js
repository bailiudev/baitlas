import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {yaml,markdown} from './content-utils.js';
import {coordinate} from './validate.js';
import {applyHikingColors} from './hiking-colors.js';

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

export async function compileLine(dir,item){
  const {id,preset,day,priority,scope,style,inactive,source,path:track}=resolve(lineStyles,item);
  if(preset!=='expedition'&&(!Number.isSafeInteger(day)||day<1))throw Error('Invalid trip day for '+id);
  if(source&&(!['recorded','inferred','schematic'].includes(source.type)||
     (source.url&&!/^https:\/\//.test(source.url))))throw Error('Invalid line source for '+id);
  let coordinates=track;
  if(typeof track==='string'){
    if(!/^tracks\/[\w-]+\.geojson$/.test(track))throw Error('Invalid track path: '+track);
    const data=await json(path.join(dir,track));
    const geometry=data.type==='Feature'?data.geometry:data;
    if(geometry?.type!=='LineString')throw Error('Expected LineString for '+id);
    coordinates=geometry.coordinates;
  }
  if(!Array.isArray(coordinates)||coordinates.length<2)throw Error('Invalid route '+id);
  coordinates.forEach(coordinate);
  if(!Number.isFinite(style.width)||style.width<=0||!['solid','dashed','dotted','dash-dot'].includes(style.pattern)||
     ![style.opacity,inactive.opacity].every(v=>Number.isFinite(v)&&v>=0&&v<=1)||
     ![0,1,2].includes(inactive.priority)||style.arrow?.type!=='none')throw Error('Invalid line style for '+id);
  if(style.outline){
    if(!Number.isFinite(style.outline.width)||style.outline.width<0)throw Error('Invalid outline for '+id);
    style.outline={...style.outline,color:color(style.outline.color)};
  }
  const properties={id,kind:'route',mode:preset,day,priority,scope,style,inactive,source,
    description:source?.description,approximate:source?.type==='inferred'||source?.type==='schematic'};
  if(style.color!=='day')properties.color=color(style.color);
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
  if((p.line||['trail','chapter','photo','poi','drive-label'].includes(p.preset))&&!line)throw Error('Unknown line for '+p.id);
  if(p.preset==='day-label'){
    const {day,color}=line?.properties??{};
    if(!Number.isSafeInteger(day)||day<1||!color||p.scope!=='overview'||p.action||p.icon||
       !Array.isArray(p.offset)||p.offset.length!==2||!p.offset.every(Number.isFinite)||
       !Number.isInteger(p.tolerance)||p.tolerance<0||p.tolerance>96)
      throw Error('Invalid day label '+p.id);
    p.day=day;
    p.label={full:'Day '+day,color};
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
  if(p.icon&&!['camera','trail','architecture','road','mountain','valley','plain','dot','diamond','triangle','square'].includes(p.icon.symbol))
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

export async function readProject(dir){
  const load=name=>read(path.join(dir,name+'.yaml'));
  const [{view,chapters,subpages,sources,...project},{terrain,...base},pointFile,lineFile,content,regions]=await Promise.all([
    load('project'),load('base/config'),load('points'),load('lines'),load('cards'),json(path.join(dir,'base/regions.geojson'))]);
  if(!Array.isArray(pointFile.points)||!Array.isArray(lineFile.lines)||regions.type!=='FeatureCollection')throw Error('Invalid map data in '+dir);
  if(!object(content.cards)||typeof content.notes!=='string'||Object.keys(content).some(k=>!['cards','notes','events','days'].includes(k)))throw Error('Invalid cards.yaml in '+dir);
  const map={...base,...view};
  if(subpages&&chapters)throw Error('Choose chapters or subpages');
  if(subpages)map.subpages=true;
  const pages=subpages??chapters??[];
  if(!Array.isArray(pages)||pages.some(p=>!Array.isArray(p.lines)||!p.lines.length))throw Error('Each page needs a lines list');
  const cards=Object.create(null);
  for(const [id,text] of Object.entries(content.cards)){
    if(!/^[a-z0-9_-]+$/.test(id)||typeof text!=='string'||!text.trim())throw Error('Invalid card '+id);
    cards[id]=markdown(text,project.id);
  }
  const routes=await Promise.all(lineFile.lines.map(item=>compileLine(dir,item)));
  const areas=regions.features.map(f=>({...f,properties:{...f.properties,kind:'region'}}));
  const colors=map.basemap==='atlas'?applyHikingColors([...routes,...areas],palette):null;
  const lines=new Map(routes.map(f=>[f.properties.id,f]));
  const scopes=new Set(['all','overview',...pages.map(c=>c.id)]);
  for(const {properties:r} of routes){
    if(![r.scope].flat().every(s=>scopes.has(s)))throw Error('Unknown line scope for '+r.id);
  }
  const points=pointFile.points.map(p=>compilePoint(p,lines));
  if(colors){
    if(points.some(p=>!p.action&&p.preset!=='day-label'))throw Error('Move geographic labels to base/places.yaml');
    const {places}=await load('base/places');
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
    if(preset==='day-label'){
      if(!colors||dayLabels.some(item=>item.day===p.day))throw Error('Invalid or duplicate day label '+id);
      dayLabels.push({id,position,priority,scope,line,zoom,label,day:p.day,offset:p.offset,tolerance:p.tolerance});
      continue;
    }
    if(action?.type==='subpage'||action?.type==='chapter'){
      if(action.type!==(subpages?'subpage':'chapter')||!pages.some(c=>c.id===action.target&&c.lines.includes(line))||anchors.has(action.target))throw Error('Invalid chapter target for '+id);
      anchors.set(action.target,p);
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
    if(action.type==='card'&&action.target!==undefined&&action.target!==id)throw Error('Card must match point ID for '+id);
    const title=p.title??label?.full;
    if(!title||!['card','subpage'].includes(action.type))throw Error('Invalid marker '+id);
    const properties={...common,kind:'marker',title,category:p.category,period:p.period,source:p.source,location_note:p.location_note,icon,connector,label};
    if(preset==='photo')properties.trail=line;
    else if(line)properties.route=line;
    if(preset==='trail')properties.category='Trail';
    if(preset==='photo'||preset==='poi'){
      const image=cards[id]?.match(/<img[^>]*src="[^"]*\/(images\/[^"]+)"/)?.[1];
      if(!image||!icon?.symbol)throw Error('Missing photo or icon for '+id);
      if(p.capturedAt!==undefined){
        if(typeof p.capturedAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(p.capturedAt)||!Number.isFinite(Date.parse(p.capturedAt)))
          throw Error('Invalid photo timestamp for '+id);
        properties.capturedAt=p.capturedAt;
      }
      Object.assign(properties,{photo:true,image,thumbnail:image.replace('images/','images/thumb_'),
        category:preset==='photo'?'Trail photograph':icon.symbol[0].toUpperCase()+icon.symbol.slice(1)});
    }
    features.push({type:'Feature',properties,geometry});
  }
  if(pages.length)map.chapters=pages.map(page=>{
    const p=anchors.get(page.id);
    if(!p?.label?.full||!page.lines.every(id=>lines.has(id)))throw Error('Missing chapter label or line for '+page.id);
    const {id,storyTitle,summary,date,source}=page;
    if(page.regions?.some(region=>!areas.some(f=>f.properties.id===region)))throw Error('Unknown region in '+id);
    if(subpages&&!date)throw Error('Missing hike date for '+id);
    if(date&&(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))throw Error('Invalid date for '+id);
    return {id,summary,title:p.label.full,anchor:p.position,priority:p.priority,
      ...(storyTitle&&{storyTitle}),...(date&&{date}),...(source&&{source}),
      period:date?new Date(date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):p.label.subtitle,
      ...(subpages&&p.label.subtitle&&{trailStats:p.label.subtitle}),
      features:[...page.lines,...(page.regions??[])],places:subpages?[p.id]:page.places};
  });
  const days=[];
  if(content.days!==undefined){
    if(!subpages||!object(content.days))throw Error('Invalid day stories in '+dir);
    for(const [id,story] of Object.entries(content.days)){
      const badge=dayLabels.find(point=>'day'+point.day===id);
      if(!badge||pages.some(page=>page.id===id)||typeof story?.title!=='string'||!story.title.trim()||
         typeof story.notes!=='string'||!story.notes.trim())throw Error('Invalid day story '+id);
      badge.target=id;
      badge.title=story.title;
      days.push({id,title:story.title,notes:markdown(story.notes,project.id)});
    }
  }
  const sharedRoad={gap:lineStyles.shared.gap,gapColor:color(lineStyles.shared.gapColor)};
  return {project,map,terrain,labels,dayLabels,days,colors,sharedRoad,features:[...features,...routes,...areas],cards,
    notes:markdown(content.notes,project.id),sources:{sources},timeline:{events:content.events??[]}};
}
