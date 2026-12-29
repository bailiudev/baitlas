import Ajv from 'ajv';
import {readFileSync} from 'node:fs';
const ajv = new Ajv({allErrors:true});
const schema = name => JSON.parse(readFileSync(new URL(`./schemas/${name}.schema.json`, import.meta.url)));
const projectSchema = ajv.compile(schema('project'));
const sourcesSchema = ajv.compile(schema('sources'));
const mapSchema = ajv.compile(schema('map'));
const timelineSchema = ajv.compile(schema('timeline'));
export function validateSchema(project, map, timeline, sources) {
  for (const [name, check, value] of [[project.id+'.yaml',projectSchema,project],[project.id+'.yaml sources',sourcesSchema,sources],[project.id+'.yaml map',mapSchema,map],['cards.yaml events',timelineSchema,timeline]]) {
    if (!check(value)) throw new Error(`${name}: ${ajv.errorsText(check.errors)}`);
  }
  for (const key of ['bounds','extent']) {
    map[key].forEach(coordinate);
    const [sw,ne]=map[key];
    if(sw[0]>=ne[0] || sw[1]>=ne[1]) throw new Error(`Invalid map ${key}`);
  }
  if(map.zoom && (map.zoom.min>map.zoom.max || map.zoom.selected<map.zoom.min || map.zoom.selected>map.zoom.max)) throw new Error('Invalid map zoom');
}
export function coordinate(c) {
  if (!Array.isArray(c) || c.length!==2 || !c.every(Number.isFinite) || Math.abs(c[0])>180 || Math.abs(c[1])>90) throw new Error(`Invalid coordinate: ${JSON.stringify(c)}`);
}
export function validateContent(project, map, timeline, features, cards, sources, badges=[]) {
  validateSchema(project,map,timeline,sources);
  if(project.published){const date=new Date(`${project.published}T00:00:00Z`);if(Number.isNaN(date.valueOf())||date.toISOString().slice(0,10)!==project.published)throw new Error(`Invalid published date: ${project.published}`);}
  if(project.home){
    coordinate(project.home.anchor);
    project.home.bounds.forEach(coordinate);
    const [sw,ne]=project.home.bounds;
    if(sw[0]>=ne[0]||sw[1]>=ne[1]||project.home.anchor[0]<sw[0]||project.home.anchor[0]>ne[0]||project.home.anchor[1]<sw[1]||project.home.anchor[1]>ne[1])throw new Error(`Invalid home bounds for ${project.id}`);
  }
  const ids=new Set();
  const usedCards=new Set(badges.map(b=>b.card));
  const anchors=new Set(map.subpages?map.chapters?.map(c=>c.places[0]):[]);
  for (const f of features) {
    if(f.type!=='Feature' || !f.properties || !/^[a-z0-9_-]+$/.test(f.properties.id)) throw new Error('Invalid feature identity');
    const {id,kind}=f.properties;
    if(ids.has(id)) throw new Error(`Duplicate feature: ${id}`); ids.add(id);
    if(!['marker','route','region','label'].includes(kind)) throw new Error(`Invalid feature kind: ${kind}`);
    const g=f.geometry;
    if(kind==='marker' || kind==='label') {
      if(g?.type!=='Point') throw new Error(`${kind} ${id} must be a Point`);
      coordinate(g.coordinates);
      if(kind==='marker'&&!anchors.has(id)){
        const card=f.properties.card??id;
        if(!Object.hasOwn(cards,card))throw new Error(`Missing card for ${id}`);
        usedCards.add(card);
      }
      if(kind==='marker' && f.properties.period!==undefined && (typeof f.properties.period!=='string'||!f.properties.period.trim())) throw new Error(`Invalid place period for ${id}`);
      if(kind==='marker' && f.properties.photo && (!f.properties.symbolOnly||f.properties.image) && !/^images\/[a-zA-Z0-9_.-]+\.jpe?g$/.test(f.properties.image||'')) throw new Error(`Invalid photo image for ${id}`);
      if(kind==='marker' && f.properties.photo && !f.properties.symbolOnly && !/^images\/thumb_[a-zA-Z0-9_.-]+\.jpe?g$/.test(f.properties.thumbnail||'')) throw new Error(`Invalid photo thumbnail for ${id}`);
      if(kind==='label' && (typeof f.properties.text!=='string' || !f.properties.text.trim() || !['ocean','mountain','river'].includes(f.properties.style))) throw new Error(`Invalid label: ${id}`);
    } else {
      if(!/^#[0-9a-f]{6}$/i.test(f.properties.color)) throw new Error(`Invalid color for ${id}`);
      if(kind==='route') {
        if(g.type!=='LineString' || g.coordinates.length<2) throw new Error(`Invalid route ${id}`);
        g.coordinates.forEach(coordinate);
      } else {
        if(g.type!=='Polygon' || !g.coordinates.length) throw new Error(`Invalid region ${id}`);
        for(const ring of g.coordinates) {
          if(ring.length<4 || JSON.stringify(ring[0])!==JSON.stringify(ring.at(-1))) throw new Error(`Unclosed region ${id}`);
          ring.forEach(coordinate);
        }
      }
    }
  }
  const markers=new Set(features.filter(f=>f.properties.kind==='marker').map(f=>f.properties.id));
  const routes=new Set(features.filter(f=>f.properties.kind==='route').map(f=>f.properties.id));
  const areas=new Set(features.filter(f=>f.properties.kind==='region'||f.properties.kind==='route').map(f=>f.properties.id));
  const places=new Set(features.filter(f=>f.properties.kind==='marker'&&!f.properties.photo).map(f=>f.properties.id));
  const chapterIds=new Set(), chapterFeatures=new Set();
  for(const chapter of map.chapters||[]) {
    if(chapterIds.has(chapter.id)) throw new Error(`Duplicate chapter: ${chapter.id}`);
    chapterIds.add(chapter.id);
    if(map.subpages){
      if(!cards[chapter.card])throw Error('Missing page card '+chapter.id);
      usedCards.add(chapter.card);
    }
    coordinate(chapter.anchor);
    const [[west,south],[east,north]]=map.bounds;
    if(chapter.anchor[0]<west||chapter.anchor[0]>east||chapter.anchor[1]<south||chapter.anchor[1]>north) throw new Error(`Chapter anchor outside overview: ${chapter.id}`);
    for(const id of chapter.features) {
      if(!areas.has(id)) throw new Error(`Unknown route or region ${id} in chapter ${chapter.id}`);
      if(!map.subpages&&chapterFeatures.has(id)) throw new Error(`Route or region ${id} belongs to more than one chapter`);
      chapterFeatures.add(id);
    }
    for(const id of chapter.places) if(!places.has(id)) throw new Error(`Unknown place ${id} in chapter ${chapter.id}`);
  }
  for(const id of Object.keys(cards))if(!usedCards.has(id))throw new Error(`Card has no marker or page: ${id}`);
  const eventIds=new Set();
  for(const e of timeline.events) {
    if(eventIds.has(e.id)) throw new Error(`Duplicate event: ${e.id}`); eventIds.add(e.id);
    const date=new Date(`${e.date}T00:00:00Z`);
    if(Number.isNaN(date.valueOf()) || date.toISOString().slice(0,10)!==e.date) throw new Error(`Invalid date: ${e.date}`);
    if(!markers.has(e.marker)) throw new Error(`Missing marker ${e.marker} for ${e.id}`);
    if(e.route && !routes.has(e.route)) throw new Error(`Missing route ${e.route} for ${e.id}`);
  }
}
