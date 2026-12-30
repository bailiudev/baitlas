import {readGeography} from './build-map.js';
import {readPages} from './page-files.js';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {yaml,markdown} from './content-utils.js';
import {coordinate,validateRegions,validateSchema} from './validate.js';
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
  const value=key==='line'?line?.color:palette.pigments[palette.roles[key]??key]??key;
  if(!/^#[\da-f]{6}$/i.test(value))throw Error('Invalid color '+key);
  return value;
}

export function compileLine(item){
  const {id,preset,priority,style,context,source,path:coordinates}=resolve(lineStyles,item);
  if(item.day!==undefined)throw Error('Use style.color instead of day for '+id);
  if(source&&(!['recorded','inferred','schematic'].includes(source.type)||
     (source.url&&!/^https:\/\//.test(source.url))))throw Error('Invalid line source for '+id);
  if(!Array.isArray(coordinates)||coordinates.length<2)throw Error('Invalid route '+id);
  coordinates.forEach(coordinate);
  if(!Number.isFinite(style.width)||style.width<=0||!['solid','dashed','dotted','dash-dot'].includes(style.pattern)||
     ![style.opacity,context.opacity].every(v=>Number.isFinite(v)&&v>=0&&v<=1)||
     ![0,1,2].includes(context.priority)||style.arrow!==undefined)throw Error('Invalid line style for '+id);
  if(style.outline){
    if(!Number.isFinite(style.outline.width)||style.outline.width<0)throw Error('Invalid outline for '+id);
    style.outline={...style.outline,color:color(style.outline.color)};
  }
  const {color:key,...stroke}=style;
  return {mode:preset,priority,style:stroke,context,link:item.link,parallel:item.parallel,
    description:source?.description,color:color(key),path:coordinates};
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
  if((p.line||['route','badge','marker'].includes(p.preset))&&!line)throw Error('Unknown line for '+p.id);
  if(p.preset==='badge'){
    if(!p.label?.full||p.icon||
       !Array.isArray(p.offset)||p.offset.length!==2||!p.offset.every(Number.isFinite)||
       !Number.isInteger(p.tolerance)||p.tolerance<0||p.tolerance>96)throw Error('Invalid badge '+p.id);
    p.label.color??='line';
  }
  if(object(p.position))p.position=alongLine(line?.path,p.position.fraction);
  coordinate(p.position);
  if(p.label && (typeof p.label.full!=='string'||!p.label.full.trim()||
     (p.label.rotation!==undefined&&!Number.isFinite(p.label.rotation))))throw Error('Invalid label for '+p.id);
  if(p.label?.curve!==undefined && (p.preset!=='river'||p.label.short||!Number.isFinite(p.label.curve)||Math.abs(p.label.curve)>2))
    throw Error('Invalid river curve for '+p.id);
  const compact=p.label?.compact;
  if(compact!==undefined&&(!object(compact)||p.preset!=='river'||p.label.curve===undefined||
     ![compact.belowZoom,compact.rotation,compact.curve,compact.direction].every(Number.isFinite)||
     Math.abs(compact.curve)>2))throw Error('Invalid compact river label for '+p.id);
  if(p.tolerance!==undefined&&(!Number.isInteger(p.tolerance)||p.tolerance<0||p.tolerance>256))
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

export function compilePlace({id,properties,geometry}){
  const {kind,name,label,priority,elevationFt,...style}=properties;
  if(typeof name!=='string'||!name.trim()||geometry.type!=='Point'||
     (priority!==undefined&&![1,2,3].includes(priority))||
     (elevationFt!==undefined&&!Number.isInteger(elevationFt)))throw Error('Invalid place '+id);
  const point=compilePoint({...style,id,preset:kind,position:geometry.coordinates,label:{...label,full:name}},new Map());
  if(point.action||point.priority===0)throw Error('Invalid place preset '+kind);
  return {...point,priority:priority??point.priority,elevationFt};
}

function creditedPhoto(image,credit){
  return `<figure class="story-photo">${image}<details class="photo-credit">
      <summary aria-label="Photo credit"><span aria-hidden="true">i</span></summary>
      <div>${credit}</div>
    </details></figure>`;
}

function compileLabel(id,page,story,lines){
  const {preset,text=page.title,short,subtitle,side,number,...style}=page.label;
  if(!page.lines.includes(style.line))throw Error('Unknown label line for '+id);
  if(number)style.tolerance??=96;
  const p=compilePoint({...style,id,preset:number?'badge':preset,label:{full:text,short}},lines);
  const {position,priority,zoom,line,connector,offset,tolerance,label:{color,size}}=p;
  return {preset,text,short,subtitle:subtitle??story.period,side,number,position,priority,zoom,line,connector,offset,tolerance,color,size};
}

function compileMarkers(points,lines,projectId,credits){
  const markers=Object.create(null);
  const photos=new Map();
  for(const card of points){
    const {id}=card;
    if(card.card!==undefined)continue;
    if((card.body!==undefined&&typeof card.body!=='string')||(!card.photo&&!card.body?.trim()))throw Error('Invalid card '+id);
    if(card.credit!==undefined&&(!card.photo||typeof card.credit!=='string'||!card.credit.trim()))throw Error('Invalid photo credit '+id);
    let html='';
    if(card.photo!==undefined){
      if(typeof card.photo!=='string'||!/^[a-zA-Z0-9_-]+$/.test(card.photo)||typeof card.alt!=='string'||!card.alt.trim())throw Error('Invalid card photo '+id);
      const image='images/'+card.photo+'.jpg';
      photos.set(id,image);
      const src='resources/projects/'+projectId+'/'+image;
      const img=`<img src="${src}" alt="${escapeHTML(card.alt)}" loading="lazy" />`;
      if(card.credit){
        const credit=markdown(card.credit);
        credits.set(src,credit);
        html=creditedPhoto(img,credit);
      }else html=`<p>${img}</p>\n`;
    }
    markers[id]={body:html+markdown(card.body??'',projectId)};
  }
  for(const point of points){
    const p=compilePoint({...point,preset:'marker'},lines);
    const {id,line,position,title,priority,zoom,icon,connector,display,capturedAt,period,card}=p;
    if(!title||!icon?.symbol)throw Error('Invalid marker '+id);
    if(period!==undefined&&(typeof period!=='string'||!period.trim()))throw Error('Invalid place period for '+id);
    if(card!==undefined&&(typeof card!=='string'||!markers[card]?.body))throw Error('Missing card for '+id);
    if(p.capturedAt!==undefined){
      if(typeof p.capturedAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(p.capturedAt)||!Number.isFinite(Date.parse(p.capturedAt)))
        throw Error('Invalid photo timestamp for '+id);
    }
    const image=photos.get(card??id);
    if(!image&&display==='thumbnail')throw Error('Missing photo for '+id);
    const thumbnail=image&&(display==='thumbnail'||capturedAt)?image.replace('images/','images/thumb_'):undefined;
    markers[id]={...markers[id],line,position,title,priority,zoom,icon,connector,display,capturedAt,period,card,thumbnail};
  }
  return markers;
}

export async function readProject(dir){
  const load=name=>read(path.join(dir,name+'.yaml'));
  const {project,pages,stories,map:config,markers:points,lines:rawLines,redirects}=await readPages(dir,load);
  const {legend=[],...map}=config;
  const {bounds}=pages[project.id];
  validateSchema(project,{...map,bounds});
  const {regions,places,basemap}=await readGeography(dir);
  validateRegions(regions);
  const ids=new Set();
  for(const {id} of [...rawLines,...points,...places,...regions.map(f=>f.properties)]){
    if(typeof id!=='string'||!/^[a-z0-9_-]+$/.test(id)||ids.has(id))throw Error('Invalid or duplicate feature '+id);
    ids.add(id);
  }
  const lines=new Map(rawLines.map(line=>[line.id,compileLine(line)]));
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
  const colors=Object.fromEntries(Object.keys(palette.roles).map(key=>[key,color(key)]));
  for(const region of regions)region.properties.color=colors.boundary;
  const names=places.map(compilePlace).map(p=>{
    const {id,priority,scope,position,label,preset,icon,zoom}=p;
    if(![scope].flat().every(s=>s==='all'||s==='overview'||pages[s]))throw Error('Unknown scope for '+id);
    return {id,priority,scope,point:position,text:label.full,elevationFt:p.elevationFt,short:label.short,kind:preset,angle:label.rotation,
      curve:label.curve,compact:label.compact,tolerance:p.tolerance,placement:p.placement,color:label.color,size:label.size,icon,...zoom};
  });
  const credits=new Map();
  const markers=compileMarkers(points,lines,project.id,credits);
  for(const [id,page] of Object.entries(pages)){
    const story=stories[id],{date}=story;
    story.body=markdown(story.body,project.id);
    if(!page.parent)continue;
    for(const value of [page.title,story.title,story.period,date,page.label.subtitle,story.summary]){
      if(value!==undefined&&(typeof value!=='string'||!value.trim()))throw Error('Invalid page text for '+id);
    }
    if(date&&(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))throw Error('Invalid date for '+id);
    const {subtitle}=page.label;
    if(page.profile&&(!date||!subtitle?.includes(' · ')))throw Error('Profile needs date and distance · gain for '+id);
    story.period??=date?new Date(date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):subtitle;
    page.label=compileLabel(id,page,story,lines);
    if(page.label.position.some((v,i)=>v<bounds[0][i]||v>bounds[1][i]))throw Error('Page anchor outside overview: '+id);
    // Context lines never expand the initial camera.
    const coords=page.lines.flatMap(id=>lines.get(id).path);
    if(page.detail)for(const id of page.markers)coords.push(markers[id].position);
    page.bounds=[Math.min,Math.max].map(limit=>[0,1].map(axis=>coords.reduce((v,p)=>limit(v,p[axis]),coords[0][axis])));
  }
  // Standalone story images share their event card's attribution.
  const root=stories[project.id];
  root.body=root.body.replace(/<p>(<img src="([^"]+)"[^>]*>)<\/p>/g,(original,image,src)=>{
    const credit=credits.get(src);
    if(!credit)return original;
    return creditedPhoto(image,credit);
  });
  Object.assign(map,{legend,regions,places:names,colors});
  return {project,map,pages,markers,lines:Object.fromEntries(lines),stories,basemap,redirects,profiles};
}
