import {localized} from './localize.js';
import {readGeography} from './build-map.js';
import {readPages,checkFields} from './page-files.js';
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
  const value=merge(merge(config.defaults,config.presets[item.preset]),item);
  if(![0,1,2].includes(value.priority))throw Error('Invalid priority for '+item.id);
  return value;
}
function color(key,line){
  const value=key==='line'?line?.color:palette.pigments[palette.roles[key]??key]??key;
  if(!/^#[\da-f]{6}$/i.test(value))throw Error('Invalid color '+key);
  return value;
}

export function compileLine(item){
  checkFields(item,['id','preset','priority','style','context','source','path','profile','link','parallel','visibleOnAncestors'],item.id);
  checkFields(item.style??{},['color','width','opacity','pattern','outline'],item.id+' style');
  const {id,preset,priority,style,context,source,path:coordinates}=resolve(lineStyles,item);
  if(source&&(!['recorded','inferred','schematic'].includes(source.type)||
     (source.url&&!/^https:\/\//.test(source.url))))throw Error('Invalid line source for '+id);
  if(!Array.isArray(coordinates)||coordinates.length<2)throw Error('Invalid route '+id);
  coordinates.forEach(coordinate);
  if(!Number.isFinite(style.width)||style.width<=0||!['solid','dashed','dotted','dash-dot'].includes(style.pattern)||
     ![style.opacity,context.opacity].every(v=>Number.isFinite(v)&&v>=0&&v<=1)||
     ![0,1,2].includes(context.priority))throw Error('Invalid line style for '+id);
  const {color:key,...stroke}=style;
  if(style.outline){
    if(!Number.isFinite(style.outline.width)||style.outline.width<0)throw Error('Invalid outline for '+id);
    stroke.outline={...style.outline,color:color(style.outline.color)};
  }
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

function positionOf({id,line,position},lines){
  const route=lines.get(line);
  if(!route)throw Error('Unknown line for '+id);
  const coords=object(position)?alongLine(route.path,position.fraction):position;
  coordinate(coords);
  return coords;
}

function checkZoom({id,zoom}){
  if(!zoom)return;
  const {min=0,max=18}=zoom;
  if(!Number.isFinite(min)||!Number.isFinite(max)||min>max)throw Error('Invalid zoom for '+id);
}

function checkText(text,id){
  if(typeof text!=='string'||!text.trim())throw Error('Invalid text for '+id);
}

function paint(style,line,id){
  if(!style)return style;
  if(style.enabled===false)return false;
  const size=style.size??style.width;
  if(size!==undefined&&(!Number.isFinite(size)||size<=0))throw Error('Invalid size for '+id);
  return style.color?{...style,color:color(style.color,line)}:style;
}

function symbol(icon,line,id){
  if(!icon)return;
  if(typeof icon==='string')icon={symbol:icon};
  if(!['camera','village','camp','journal','fort','falls','confluence','trail','architecture','road','mountain','valley','plain','dot','diamond','triangle','square'].includes(icon.symbol))throw Error('Unknown icon for '+id);
  return paint(icon,line,id);
}

export function compileLabel(id,page,lines){
  const {preset,text=page.title,short,subtitle=page.info.period,side,number,...style}=page.label;
  if(!page.lines.includes(style.line))throw Error('Unknown label line for '+id);
  checkText(text,id);
  if(short!==undefined)checkText(short,id);
  if(number)style.tolerance??=96;
  const label=resolve(pointStyles,{...style,id,preset:number?'badge':preset});
  const {priority,zoom,line,offset,tolerance,size}=label;
  checkZoom(label);
  if(size!==undefined&&(!Number.isFinite(size)||size<=0))throw Error('Invalid size for '+id);
  if(label.preset==='badge'&&(label.icon||!Array.isArray(offset)||offset.length!==2||!offset.every(Number.isFinite)||
      !Number.isInteger(tolerance)||tolerance<0||tolerance>96))throw Error('Invalid badge '+id);
  const route=lines.get(line);
  return {preset,text,short,subtitle,side,number,position:positionOf(label,lines),priority,zoom,line,
    connector:paint(label.connector,route,id),offset,tolerance,color:color(label.color,route),size};
}

export function compilePlace({id,properties,geometry}){
  const {kind,name,label,priority,elevationFt,...style}=properties;
  if(typeof name!=='string'||!name.trim()||geometry.type!=='Point'||
     (priority!==undefined&&![1,2,3].includes(priority))||
     (elevationFt!==undefined&&!Number.isInteger(elevationFt)))throw Error('Invalid place '+id);
  if(['marker','badge','route'].includes(kind)||style.action)throw Error('Invalid place preset '+kind);
  const point=geometry.coordinates;
  coordinate(point);
  const p=resolve(pointStyles,{...style,id,preset:kind,label:label??{}});
  checkZoom(p);
  const {short,rotation:angle,curve,compact,color,size}=paint(p.label,null,id);
  if(short!==undefined)checkText(short,id);
  if(angle!==undefined&&!Number.isFinite(angle))throw Error('Invalid rotation for '+id);
  if(curve!==undefined&&(kind!=='river'||short||!Number.isFinite(curve)||Math.abs(curve)>2))throw Error('Invalid river curve for '+id);
  if(compact!==undefined&&(!object(compact)||kind!=='river'||curve===undefined||
     ![compact.belowZoom,compact.rotation,compact.curve,compact.direction].every(Number.isFinite)||
     Math.abs(compact.curve)>2))throw Error('Invalid compact river label for '+p.id);
  if(p.tolerance!==undefined&&(!Number.isInteger(p.tolerance)||p.tolerance<0||p.tolerance>256))
    throw Error('Invalid label tolerance for '+p.id);
  return {id,priority:priority??p.priority,scope:p.scope==='all'?undefined:p.scope,point,text:name,elevationFt,
    short,kind,angle,curve,compact,tolerance:p.tolerance,color,size,icon:symbol(p.icon,null,id),...p.zoom};
}

function creditedPhoto(image,credit){
  return `<figure class="story-photo">${image}<details class="photo-credit">
      <summary aria-label="Photo credit"><span aria-hidden="true">i</span></summary>
      <div>${credit}</div>
    </details></figure>`;
}

function markerPhoto({id,display,capturedAt,alt,credit,photo}){
  return photo??((display==='thumbnail'||capturedAt||alt!==undefined||credit!==undefined)?id:undefined);
}

function compileMarkerBody(marker,photo,projectId,credits){
  const {id,body,alt=marker.title,credit}=marker;
  if((body!==undefined&&typeof body!=='string')||(!photo&&!body?.trim()))throw Error('Invalid card '+id);
  if(credit!==undefined&&(!photo||typeof credit!=='string'||!credit.trim()))throw Error('Invalid photo credit '+id);
  let html='';
  if(photo!==undefined){
    if(typeof photo!=='string'||!/^[a-zA-Z0-9_-]+$/.test(photo)||typeof alt!=='string'||!alt.trim())throw Error('Invalid card photo '+id);
    const src=`resources/projects/${projectId}/images/${photo}.jpg`;
    const img=`<img src="${src}" alt="${escapeHTML(alt)}" loading="lazy" />`;
    if(credit){
      credits.set(src,markdown(credit));
      html=creditedPhoto(img,credits.get(src));
    }else html=`<p>${img}</p>\n`;
  }
  return html+markdown(body??'',projectId);
}

export function compileMarker(raw,lines,{owners,projectId,credits}={}){
  const {id,line,title,display='icon',capturedAt,period,action}=raw;
  if('source' in raw)throw Error('Use Markdown links in marker body for '+id);
  if(action?.type!==undefined&&action.type!=='card')throw Error('Invalid marker action '+id);
  if(!['thumbnail','icon'].includes(display))throw Error('Invalid marker display for '+id);
  const card=action?.target;
  if(card!==undefined&&[raw.body,raw.photo,raw.alt,raw.credit].some(v=>v!==undefined))
    throw Error('Reused card cannot have inline content: '+id);
  const owner=card===undefined?raw:owners.get(card);
  if(!owner||owner.action?.target!==undefined)throw Error('Missing card for '+id);
  const photo=markerPhoto(owner);
  if(!photo&&display==='thumbnail')throw Error('Missing photo for '+id);
  const thumbnail=photo&&(display==='thumbnail'||capturedAt)?'images/thumb_'+photo+'.jpg':undefined;
  const body=card===undefined?compileMarkerBody(raw,photo,projectId,credits):undefined;
  const p=resolve(pointStyles,{...raw,preset:'marker',icon:typeof raw.icon==='string'?{symbol:raw.icon}:raw.icon});
  checkZoom(p);
  const {priority,zoom}=p;
  const route=lines.get(line);
  const position=positionOf(p,lines),icon=symbol(p.icon,route,id);
  if(!title||!icon?.symbol||!icon.color)throw Error('Invalid marker '+id);
  if(period!==undefined&&(typeof period!=='string'||!period.trim()))throw Error('Invalid place period for '+id);
  if(capturedAt!==undefined){
    if(typeof capturedAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(capturedAt)||!Number.isFinite(Date.parse(capturedAt)))
      throw Error('Invalid photo timestamp for '+id);
  }
  return {line,position,title,priority,zoom,icon,connector:paint(p.connector,route,id),display,capturedAt,period,card,thumbnail,body};
}

// Preserve drawing order at crossings and the tie order of nearby markers.
function ordered(ids,index){
  const visible=new Set(ids);
  return Object.keys(index).filter(id=>visible.has(id));
}

export async function readProject(dir,language='en'){
  const load=async name=>localized(await read(path.join(dir,name+'.yaml')),language);
  const {project,pages,map:config,markers:points,lines:rawLines,redirects}=await readPages(dir,load);
  const {legend=[],...map}=config;
  const {bounds}=pages[project.id];
  validateSchema(project,{...map,bounds});
  const {regions,places,basemap}=await readGeography(dir);
  localized(places,language);
  localized(regions,language);
  validateRegions(regions);
  const ids=new Set();
  for(const {id} of [...rawLines,...points,...places,...regions.map(f=>f.properties)]){
    if(typeof id!=='string'||!/^[a-z0-9_-]+$/.test(id)||ids.has(id))throw Error('Invalid or duplicate feature '+id);
    ids.add(id);
  }
  const lines=new Map(rawLines.map(line=>[line.id,compileLine(line)]));
  for(const {id,path,profile} of rawLines){
    if(profile===undefined)continue;
    if(!Array.isArray(profile)||profile.length!==path.length||profile.some((sample,i)=>{
      if(!Array.isArray(sample)||sample.length!==3)return true;
      const [d,z,t]=sample;
      return !Number.isFinite(d)||!Number.isFinite(z)||!Number.isInteger(t)||t<0||t>=86400||
        (i?d<=profile[i-1][0]||t<profile[i-1][2]:d!==0);
    }))throw Error('Invalid elevation profile '+id);
  }
  for(const {role,label,symbol} of legend){
    if(!Object.hasOwn(palette.roles,role)||typeof label!=='string'||!label.trim()||
       (symbol!==undefined&&symbol!=='river'))throw Error('Invalid atlas legend for '+project.id);
  }
  const roles=new Set(['baseLabel','interactiveHover','exteriorPaper','routeCasing','road','trail','river',
    'riverWash','riverEdge','boundary',...legend.map(item=>item.role)]);
  const colors=Object.fromEntries([...roles].map(key=>[key,color(key)]));
  for(const region of regions)region.properties.color=colors.boundary;
  const names=places.map(compilePlace);
  for(const {scope,id} of names){
    if(scope!==undefined&&![scope].flat().every(s=>s==='all'||s==='overview'||pages[s]))throw Error('Unknown scope for '+id);
  }
  const credits=new Map();
  const owners=new Map(points.map(p=>[p.id,p]));
  const markers=Object.fromEntries(points.map(p=>[p.id,compileMarker(p,lines,{owners,projectId:project.id,credits})]));
  const paths=Object.fromEntries(lines);
  for(const [id,page] of Object.entries(pages)){
    page.lines=ordered(page.lines,paths);
    page.contextLines=ordered(page.contextLines,paths);
    page.markers=ordered(page.markers,markers);
    const {info}=page,{date}=info;
    info.body=markdown(info.body,project.id);
    if(!page.parent)continue;
    for(const value of [page.title,info.title,info.period,date,page.label.subtitle,info.summary]){
      if(value!==undefined&&(typeof value!=='string'||!value.trim()))throw Error('Invalid page text for '+id);
    }
    if(date&&(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))throw Error('Invalid date for '+id);
    const {subtitle}=page.label;
    if(page.profile&&(!date||!subtitle?.includes(' · ')))throw Error('Profile needs date and distance · gain for '+id);
    info.period??=date?new Date(date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):subtitle;
    page.label=compileLabel(id,page,lines);
    if(page.label.position.some((v,i)=>v<bounds[0][i]||v>bounds[1][i]))throw Error('Page anchor outside overview: '+id);
    // Context lines never expand the initial camera.
    const coords=page.lines.flatMap(id=>lines.get(id).path);
    if(page.detail)for(const id of page.markers)coords.push(markers[id].position);
    page.bounds=[Math.min,Math.max].map(limit=>[0,1].map(axis=>coords.reduce((v,p)=>limit(v,p[axis]),coords[0][axis])));
  }
  // Standalone story images share their event card's attribution.
  const root=pages[project.id].info;
  root.body=root.body.replace(/<p>(<img src="([^"]+)"[^>]*>)<\/p>/g,(original,image,src)=>{
    const credit=credits.get(src);
    if(!credit)return original;
    return creditedPhoto(image,credit);
  });
  Object.assign(map,{legend,regions,places:names,colors});
  return {project,map,pages,markers,lines:paths,basemap,redirects};
}
