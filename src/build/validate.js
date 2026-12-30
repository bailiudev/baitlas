import Ajv from 'ajv';
import {readFileSync} from 'node:fs';
const ajv = new Ajv({allErrors:true});
const schema = name => JSON.parse(readFileSync(new URL(`./schemas/${name}.schema.json`, import.meta.url)));
const projectSchema = ajv.compile(schema('project'));
const mapSchema = ajv.compile(schema('map'));
export function validateSchema(project, map) {
  for (const [name, check, value] of [[project.id+'.yaml',projectSchema,project],[project.id+'/map/map.yaml',mapSchema,map]]) {
    if (!check(value)) throw new Error(`${name}: ${ajv.errorsText(check.errors)}`);
  }
  for (const key of ['bounds','extent']) {
    map[key].forEach(coordinate);
    const [sw,ne]=map[key];
    if(sw[0]>=ne[0] || sw[1]>=ne[1]) throw new Error(`Invalid map ${key}`);
  }
  if(map.zoom.min>map.zoom.max) throw new Error('Invalid map zoom');
  if(project.published){const date=new Date(`${project.published}T00:00:00Z`);if(Number.isNaN(date.valueOf())||date.toISOString().slice(0,10)!==project.published)throw new Error(`Invalid published date: ${project.published}`);}
  if(project.home){
    coordinate(project.home.anchor);
    const [[west,south],[east,north]]=map.bounds;
    const [lng,lat]=project.home.anchor;
    if(lng<west||lng>east||lat<south||lat>north)throw new Error(`Home anchor outside view bounds for ${project.id}`);
  }
}
export function coordinate(c) {
  if (!Array.isArray(c) || c.length!==2 || !c.every(Number.isFinite) || Math.abs(c[0])>180 || Math.abs(c[1])>90) throw new Error(`Invalid coordinate: ${JSON.stringify(c)}`);
}
export function validateRegions(regions){
  for(const {geometry:g,properties:{id}} of regions){
    if(g.type!=='Polygon' || !g.coordinates.length) throw new Error(`Invalid region ${id}`);
    for(const ring of g.coordinates) {
      if(ring.length<4 || JSON.stringify(ring[0])!==JSON.stringify(ring.at(-1))) throw new Error(`Unclosed region ${id}`);
      ring.forEach(coordinate);
    }
  }
}
