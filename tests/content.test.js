import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {coordinate,validateRegions,validateSchema} from '../src/build/validate.js';
import {fileURLToPath} from 'node:url';
import {readProject,compilePlace,compileLabel,compileMarker,compileLine,alongLine} from '../src/build/project-data.js';
import {markdown,yaml} from '../src/build/content-utils.js';
import {validateDirectory} from '../src/build/catalog.js';
const root=new URL('../',import.meta.url);
const json=async p=>JSON.parse(await readFile(new URL(p,root),'utf8'));
const expedition=readProject(fileURLToPath(new URL('data/projects/lewis_and_clark_expedition/',root)));
async function fixture(){
 const {project,map:{places,regions,legend,colors,...map},pages}=structuredClone(await expedition);
 return [project,{...map,bounds:pages[project.id].bounds}];
}
test('all expedition stages have dated badges, route colors and credited marker photos',async()=>{
 const {pages,lines,markers}=await expedition;
 const badges=pages.lewis_and_clark_expedition.labels.map(id=>pages[id]);
 assert.equal(badges.length,9);
 const {pigments}=await json('data/shared/colors/hiking.json');
 const counts={};
 for(const {label} of badges)counts[label.color]=(counts[label.color]??0)+1;
 assert.deepEqual(counts,{[pigments.brick]:3,[pigments.slate]:2,[pigments.evergreen]:2,[pigments.lightOchre]:2});
 assert.equal(new Set(Object.values(lines).map(r=>r.color)).size,4);
 assert.equal(new Set(['marias','ordway','yellowstone'].map(id=>lines[id].color)).size,1);
 assert.equal(Object.keys(markers).length,87);
 for(const p of Object.values(markers)){
  assert.ok(p.period&&!p.thumbnail&&p.display==='icon');
  const [figure,body]=p.body.split('</figure>');
  assert.match(figure,/<details class="photo-credit">[\s\S]*href="https:\/\/commons\.wikimedia\.org/);
  assert.ok(body&&!body.includes('commons.wikimedia.org'));
 }
 for(const id of pages.lewis_and_clark_expedition.labels){
  const {label,lines}=pages[id];
  assert.ok(label.preset==='numbered'&&label.subtitle&&label.number);
  assert.ok(Object.values(markers).some(m=>lines.includes(m.line)));
  await readFile(new URL('dist/lewis_and_clark_expedition/'+id+'/index.html',root));
 }
});
test('rejects invalid coordinates and unclosed regions',()=>{
 for(const pair of [[200,45],[-90,null]])assert.throws(()=>coordinate(pair),/Invalid coordinate/);
 const region={properties:{id:'area'},
   geometry:{type:'Polygon',coordinates:[[[-101,44],[-100,44],[-100,45],[-101,45]]]}};
 assert.throws(()=>validateRegions([region]),/Unclosed region/);
});
test('both collections compile inline paths and aligned profile samples',async()=>{
 for(const id of ['lewis_and_clark_expedition','202602_big_bend']){
  const dir=fileURLToPath(new URL('data/projects/'+id,root));
  const files=(await readdir(dir)).filter(n=>n.endsWith('.yaml'));
  const pages=await Promise.all(files.map(async name=>yaml(await readFile(path.join(dir,name),'utf8'))));
  assert.deepEqual(files.sort(),[id,...pages.flatMap(p=>p.pages??[])].map(slug=>slug+'.yaml').sort());
  assert.ok(pages.every(p=>!Object.hasOwn(p,'id')&&(p.info.body.en??p.info.body).trim()));
  const {lines,markers,map,pages:compiled}=await readProject(dir);
  const labels=map.places;
  assert.ok(compiled[id].info.body.length&&map.sources.length);
  assert.ok(labels.every(label=>[1,2,3].includes(label.priority)));
  if(id==='202602_big_bend'){
    assert.deepEqual(labels.filter(l=>l.priority===1).map(l=>l.kind).sort(),['park','river','territory','territory']);
    assert.ok(labels.filter(l=>l.priority===1).every(l=>!l.min&&l.tolerance>=80));
    const local=labels.filter(l=>l.priority===3);
    assert.ok(local.length>200&&local.every(l=>l.min>=11&&l.id.startsWith('gnis-')));
    for(const name of ['Ward Mountain','Kit Mountain','Carousel Mountain','Tule Mountain','Elephant Tusk']){
      const peaks=local.filter(l=>l.kind==='peak'&&l.text===name);
      assert.equal(peaks.length,1,name);
      assert.ok(peaks[0].elevationFt>2000&&peaks[0].elevationFt<8000);
    }
    for(const title of ['Sam Nail Ranch','Sotol Vista','Tuff Canyon']){
      assert.ok(labels.some(label=>label.text===title));
      assert.ok(Object.values(markers).some(m=>m.title===title));
    }
  }
  assert.equal(Object.keys(lines).length,id==='202602_big_bend'?5:11);
  for(const source of pages.flatMap(p=>p.lines??[])){
    assert.deepEqual(lines[source.id].path,source.path);
    if(source.profile)assert.equal(source.profile.length,source.path.length);
  }
 }
});
test('marker presets merge nested overrides without changing shared defaults',()=>{
 const line={color:'#abcdef',path:[[0,0],[1,0],[4,0]]};
 const lines=new Map([['drive',line]]);
 const point={id:'poi',title:'View',body:'A view.',position:{fraction:0.5},line:'drive',icon:'mountain'};
 const original=compileMarker(point,lines);
 assert.equal(original.priority,1);
 assert.equal(original.icon.color,'#abcdef');
 assert.equal(original.icon.symbol,'mountain');
 assert.deepEqual(original.position,[2,0]);
 const changed=compileMarker({...point,priority:0,icon:{symbol:'road',size:20},connector:false},lines);
 assert.equal(changed.icon.size,20);
 assert.equal(changed.icon.color,'#abcdef');
 assert.equal(changed.connector,false);
 assert.deepEqual(compileMarker(point,lines),original);
 assert.throws(()=>compileMarker({...point,line:'missing'},lines),/Unknown line/);
 assert.throws(()=>compileLine({id:'missing',preset:'missing'}),/Unknown preset/);
 assert.throws(()=>compileMarker({...point,priority:3},lines),/Invalid priority/);
 assert.throws(()=>alongLine([[0,0],[1,1]],2),/fraction/);
});
test('removes executable Markdown',()=>{
 const html=markdown('# A\n<script>alert(1)</script>\n<a href="javascript:alert(1)">bad</a>\n![Photo](images/test.jpg)','sample');
 assert.ok(!html.includes('<script'));assert.ok(!html.includes('javascript:'));assert.ok(html.includes('resources/projects/sample/images/test.jpg'));
 assert.throws(()=>markdown('![Photo](images/../private.jpg)','sample'),/Image must be inside/);
 assert.throws(()=>markdown('![Photo](images/not-an-image.txt)','sample'),/Image must be inside/);
});
test('expedition relief preserves historic washes and blank margins across scales',async()=>{
 const {default:sharp}=await import('sharp');
 const {pigments}=await json('data/shared/colors/hiking.json');
 const {map:{terrain}}=await json('dist/resources/projects/lewis_and_clark_expedition/project.json');
 const mercator=lat=>Math.asinh(Math.tan(lat*Math.PI/180));
 for(const [file,[west,south,east,north]] of [['region',terrain.region],['overview',terrain.bounds]]){
  const url=new URL('dist/resources/projects/lewis_and_clark_expedition/maps/atlas/'+file+'.webp',root);
  const {data,info}=await sharp(fileURLToPath(url)).raw().toBuffer({resolveWithObject:true});
  function check(lon,lat,name){
   const x=Math.floor(info.width*(lon-west)/(east-west));
   const y=Math.floor(info.height*(mercator(north)-mercator(lat))/(mercator(north)-mercator(south)));
   const offset=(y*info.width+x)*info.channels;
   const expected=Buffer.from(pigments[name].slice(1),'hex');
   // Relief shifts the ground color slightly on slopes.
   assert.ok(expected.every((v,i)=>Math.abs(data[offset+i]-v)<=5),file+' '+name+' at '+[lon,lat]);
  }
  check(-120,45,'powderBlue');check(-115,35,'paleSage');
  check(-99,40,'wheat');check(-84,36,'salmon');
  check(-127,39,'linen');check(-87,44,'mist');
  check(-108,49.5,'wheat');check(-97,48,'linen');
  if(file==='region'){
   check(-82,28,'paleSage');check(-105,29,'linen');
  }
 }
});
test('basemap is generated only in dist and local photo remains in images',async()=>{
 const base=await json('dist/resources/projects/lewis_and_clark_expedition/maps/basemap.geojson');
 assert.deepEqual([...new Set(base.features.map(f=>f.properties.kind))].sort(),['homeland','regionalRiver']);
 await assert.rejects(readFile(new URL('data/projects/lewis_and_clark_expedition/base/basemap.geojson',root)),/ENOENT/);
 assert.ok((await readFile(new URL('data/projects/lewis_and_clark_expedition/images/pacific_08.jpg',root))).length>1000);
});
test('page stories and marker bodies compile independently',async()=>{
 const {pages,markers}=await expedition;
 const stage=yaml(await readFile(new URL('data/projects/lewis_and_clark_expedition/pacific.yaml',root),'utf8'));
 assert.equal(pages.pacific.info.body,markdown(stage.info.body,'lewis_and_clark_expedition'));
 const point=stage.markers.find(p=>p.id==='pacific_08');
 assert.equal(point.photo,undefined);
 assert.ok(point.alt&&point.credit&&point.body);
 assert.match(markers[point.id].body,/images\/pacific_08\.jpg/);
});

test('all pages resolve labels, markers and paths through a single runtime schema',async()=>{
 for(const id of ['lewis_and_clark_expedition','202602_big_bend']){
  const {map,pages,lines,markers}=await json('dist/resources/projects/'+id+'/project.json');
  assert.equal(Object.keys(pages).length,id==='202602_big_bend'?6:10);
  assert.equal(pages[id].parent,undefined);
  assert.equal(pages[id].label,undefined);
  for(const [key,page] of Object.entries(pages)){
   if(key!==id){
    assert.ok(pages[page.parent]);
    coordinate(page.label.position);
    assert.ok(page.lines.includes(page.label.line));
   }
   assert.ok(page.title&&!page.body);
   page.bounds.forEach(coordinate);
   for(const child of page.labels)assert.ok(pages[child].label);
   for(const marker of page.markers)assert.ok(markers[marker].body);
   for(const line of [...page.lines,...page.contextLines])assert.ok(lines[line].path.length>=2);
  }
  assert.ok(!map.chapters&&!map.atlas&&!map.pages);
 }
});
test('map sources stay with the map and narrative links stay in the rendered cards',async()=>{
 const [project,map]=await fixture();
 const compiled=await json('dist/resources/projects/lewis_and_clark_expedition/project.json');
 assert.deepEqual(Object.keys(compiled).sort(),['lines','map','markers','pages']);
 assert.equal(project.map,undefined);
 assert.equal(project.sources,undefined);
 assert.equal(map.caption,undefined);
 assert.equal(map.source,undefined);
 assert.equal(map.sources.length,5);
 assert.equal(map.style,undefined);
 assert.deepEqual(compiled.map.sources,map.sources);
 assert.equal(compiled.map.note,map.note);
 const story=slug=>readFile(new URL('dist/'+slug+'/index.html',root),'utf8');
 assert.match(await story('lewis_and_clark_expedition'),/href="https:\/\/www.archives.gov\/education\/lessons\/lewis-clark"/);
 assert.match(compiled.markers.preparation_07.body,/departure-day.htm"/);
 assert.match(compiled.markers.continental_divide_09.body,/journal-entries-weippe-prairie.htm"/);
 const bend=await json('dist/resources/projects/202602_big_bend/project.json');
 assert.equal(bend.sources,undefined);
 assert.equal(bend.map.sources.filter(s=>s.layer).length,8);
 assert.match(await story('202602_big_bend'),/stargazing.htm"/);
 for(const id of ['emory_peak','lost_mine'])assert.match(await story('202602_big_bend/'+id),/mountain_hikes.htm"/);
 assert.match(await story('202602_big_bend/santa_elena_canyon'),/river_hikes.htm"/);
});

test('rejects invalid home anchors and malformed map sources',async()=>{
 const outside=await fixture();outside[0].home.anchor=[0,0];
 assert.throws(()=>validateSchema(...outside),/Home anchor outside view bounds/);
 for(const sources of [[],[{url:'http://example.com',title:'Example'}],[{url:'https://example.com',title:'Example',mapCredit:{}}]]){
   const args=await fixture();
   args[1].sources=sources;
   assert.throws(()=>validateSchema(...args),/lewis_and_clark_expedition\/map\/map\.yaml/);
 }
});
test('each project has exactly one Read or Hike category',async()=>{
 const [project,map]=await fixture();
 assert.equal(project.category,'Read');
 assert.equal(project.collections,undefined);
 for(const invalid of [{...project,collections:['Read','Hike']},{...project,category:'Travel'},{...project,category:undefined}]) {
  assert.throws(()=>validateSchema(invalid,map),/lewis_and_clark_expedition\.yaml/);
 }
});
test('directory configuration keeps the requested project rows',async()=>{
 const config=yaml(await readFile(new URL('data/pages/directory.yaml',root),'utf8'));
 const catalog=await json('dist/resources/projects.json');
 assert.doesNotThrow(()=>validateDirectory(config,catalog));
 assert.deepEqual(config.collections.map(row=>[row.title,...row.projects]),[['History','lewis_and_clark_expedition'],["Bai's Journey: National Parks",'202602_big_bend']]);
 assert.throws(()=>validateDirectory({...config,collections:[{id:'missing',title:'Missing',projects:['missing']}]},catalog),/unknown project/);
 assert.throws(()=>validateDirectory({...config,collections:[{id:'all',title:'All',projects:[catalog[0].id,catalog[0].id]}]},catalog),/repeats project/);
 const invalid=await fixture();
 invalid[0].home.anchor=[200,30];
 assert.throws(()=>validateSchema(...invalid),/Invalid coordinate/);
});
test('About is embedded in its page from sanitized Markdown with its portrait',async()=>{
 const source=await readFile(new URL('data/pages/about.md',root),'utf8');
 const result=await readFile(new URL('dist/about/index.html',root),'utf8');
 const blocks=source.split(/(?=^## )/m);
 assert.equal(blocks.length,5);
 assert.match(result,/href="https:\/\/www\.instagram\.com\/bailiubailiu\/"/);
 assert.match(result,/href="https:\/\/github\.com\/bailiudev\/baitlas"/);
 for(const block of blocks) assert.ok(result.includes(markdown(block)));
 assert.match(result,/<h1>I’m <strong>Bai Liu<\/strong>/);
 assert.match(result,/src="resources\/about\.webp/);
 assert.doesNotMatch(result,/<footer/);
 await readFile(new URL('dist/resources/about.webp',root));
 assert.ok(!markdown('<script>alert(1)</script>\n[bad](javascript:alert(1))').includes('javascript:'));
 assert.throws(()=>markdown('![Photo](images/photo.jpg)'),/project directory/);
});
test('dist contains every runtime asset without source-directory paths',async()=>{
 const html=await readFile(new URL('dist/index.html',root),'utf8');
 const {version}=await json('dist/resources/version.json');
 assert.match(version,/^[0-9a-f-]{36}$/);
 assert.ok(html.includes(`<meta name="baitlas-build" content="${version}"`));
 assert.ok(html.includes(`resources/app.js?v=${version}`));
 assert.ok(html.includes(`resources/app.css?v=${version}`));
 const aboutHtml=await readFile(new URL('dist/about/index.html',root),'utf8');
 assert.ok(aboutHtml.includes('<base href="../"'));
 assert.ok(aboutHtml.includes('data-page="about"'));
 assert.ok(aboutHtml.includes(`<meta name="baitlas-build" content="${version}"`));
 const icons=['favicon.ico','favicon.svg','apple-touch-icon.png','icon-192.png','icon-512.png','icon.svg','logo-light.svg','site.webmanifest'];
 const catalog=await json('dist/resources/projects.json');
 assert.deepEqual((await readdir(new URL('dist/',root))).sort(),['about','index.html','resources',...catalog.map(project=>project.id)].sort());
 for(const asset of icons){
  assert.deepEqual(await readFile(new URL(`dist/resources/icons/${asset}`,root)),await readFile(new URL(`data/shared/icons/${asset}`,root)));
 }
 assert.deepEqual((await json('dist/resources/icons/site.webmanifest')).icons.map(icon=>icon.purpose),['any','any']);
 await readFile(new URL('dist/resources/app.js',root));
 await readFile(new URL('dist/resources/app.css',root));
 await readFile(new URL('dist/resources/LEAFLET-LICENSE.txt',root));
 const directory=await json('dist/resources/directory.json');
 assert.deepEqual(directory.collections.map(row=>row.projects),[['lewis_and_clark_expedition'],['202602_big_bend']]);
 for(const {id,...metadata} of catalog){
  assert.equal(metadata.collections,undefined);
  assert.equal(metadata.homeFeatures,undefined);
  assert.ok(metadata.home.anchor.length===2);
  assert.equal(metadata.url,`${id}/`);
  const pageHtml=await readFile(new URL(`dist/${id}/index.html`,root),'utf8');
  assert.ok(pageHtml.includes('<base href="../"'));
  assert.ok(pageHtml.includes(`data-page="project" data-project="${id}"`));
  assert.ok(pageHtml.includes(`<meta name="baitlas-build" content="${version}"`));
  const base=`dist/resources/projects/${id}/`;
  assert.deepEqual((await readdir(new URL(base,root))).sort(),['images','maps','project.json','thumbnail.svg']);
  const {map,pages,markers}=await json(base+'project.json');
  const inset=await readFile(new URL(base+'thumbnail.svg',root),'utf8');
  assert.doesNotMatch(inset,/<text|<circle/);
  assert.match(inset,/data:image\/webp;base64,/);
  assert.equal(map.subpages,undefined);
  assert.equal(map.basemap,undefined);
  assert.ok(pages[id]);
  assert.doesNotMatch(pageHtml,/class="(?:chapter-events|chapter-note|story-place|notes-toc|key-dates)/);
  const bodies=Object.values(markers).map(m=>m.body??'');
  for(const key of Object.keys(pages)){
   const file=key===id?id:id+'/'+key;
   const html=await readFile(new URL('dist/'+file+'/index.html',root),'utf8');
   bodies.push(html.split('class="project-note trip-note prose">')[1].split('</section>')[0]);
  }
  for(const asset of [`resources/projects/${id}/maps/basemap.geojson`,...bodies.flatMap(html=>[...html.matchAll(/src="([^"]+)"/g)].map(match=>match[1]))]){
   assert.ok(asset.startsWith(`resources/projects/${id}/maps/`)||asset.startsWith(`resources/projects/${id}/images/`),`Unexpected runtime asset path: ${asset}`);
   await readFile(new URL(`dist/${asset}`,root));
  }
 }
});

test('line presets require inline paths and merge explicit styles without a day',async()=>{
 const line={id:'walk',preset:'route',path:[[1,2],[3,4]],style:{width:5,pattern:'dotted'}};
 const route=compileLine(line);
 assert.equal(route.style.width,5);
 assert.equal(route.style.outline.width,.7);
 assert.equal(route.style.pattern,'dotted');
 assert.equal(route.context.opacity,.26);
 assert.deepEqual(compileLine({...line,context:{opacity:.18}}).context,{priority:2,opacity:.18});
 assert.throws(()=>compileLine({...line,path:'tracks/../outside.geojson'}),/Invalid route/);
 assert.throws(()=>compileLine({...line,path:[[1,2],[200,0]]}),/Invalid coordinate/);
 assert.throws(()=>compileLine({...line,day:0}),/Unknown field day/);
 assert.throws(()=>compileLine({...line,style:{width:-1}}),/Invalid line style/);
});

test('badge uses explicit text, track position and resolved palette color',()=>{
  const lines=new Map([['track',{color:'#BF8172',path:[[0,0],[4,0]]}]]);
  const raw={preset:'badge',text:'Day 5',line:'track',position:{fraction:.25}};
  const compile=label=>compileLabel('day5',{label,info:{},lines:['track']},lines);
  const p=compile(raw);
  assert.deepEqual(p.position,[1,0]);
  assert.equal(p.text,'Day 5');
  assert.equal(p.color,'#BF8172');
  assert.equal(p.priority,0);
  assert.deepEqual(p.offset,[0,-24]);
  assert.equal(p.tolerance,48);
  for(const bad of [{line:'other'},{offset:[3]},{tolerance:-1},{tolerance:99}]){
    assert.throws(()=>compile({...raw,...bad}));
  }
});

test('geographic presets preserve locators and validate river curvature',()=>{
  const compile=props=>compilePlace({id:'sample',geometry:{type:'Point',coordinates:[0,0]},
    properties:{kind:'peak',name:'Summit',...props}});
  assert.equal(compile({}).priority,2);
  assert.equal(compile({priority:3}).priority,3);
  assert.equal(compile({priority:2}).icon.symbol,'triangle');
  assert.throws(()=>compile({priority:4}),/Invalid/);
  assert.throws(()=>compile({kind:'river',label:{curve:9}}),/Invalid river curve/);
});

test('atlas rejects invalid movement and incomplete river variants',()=>{
  const compile=props=>compilePlace({id:'bend',geometry:{type:'Point',coordinates:[0,0]},
    properties:{kind:'river',name:'River',...props}});
  assert.throws(()=>compile({tolerance:-1}),/Invalid label tolerance/);
  const label={curve:1,compact:{rotation:0,curve:1,belowZoom:9}};
  assert.throws(()=>compile({label}),/Invalid compact river/);
});

test('day stories publish in document order with local previews and matching map links',async()=>{
  const {pages}=await json('dist/resources/projects/202602_big_bend/project.json');
  assert.deepEqual(pages['202602_big_bend'].labels.filter(id=>pages[id].label.preset==='badge'),['day1','day2']);
  const stories=[
    ['',['day2_07','day2_03','santa_elena_canyon_06']],
    ['day1/',['day1_01','day1_05','emory_peak_03','emory_peak_06','emory_peak_07','emory_peak_11','emory_peak_15','lost_mine_04','day1_06','day1_07']],
    ['day2/',['day2_01','day2_02','day2_12','santa_elena_canyon_05','santa_elena_canyon_08','day2_09']]
  ];
  for(const [folder,expected] of stories){
    const html=await readFile(new URL('dist/202602_big_bend/'+folder+'index.html',root),'utf8');
    const images=[...html.matchAll(/<img src="[^"]*\/previews\/(\w+)\.jpg-\d+\.webp/g)];
    assert.deepEqual(images.map(m=>m[1]),[...expected,...expected]);
    assert.match(html,/<div class="project-note trip-note prose"><p>[^<]+<\/p>/);
    assert.doesNotMatch(html,/\[day\w+\]|Caption:|<p>Markers/);
  }
});

test('atlas place features share one schema and preserve scope and elevation',()=>{
  const place={id:'peak',geometry:{type:'Point',coordinates:[-103,29]},
    properties:{kind:'peak',name:'Summit',elevationFt:7825,priority:3,scope:'day1'}};
  const p=compilePlace(place);
  assert.equal(p.priority,3);
  assert.equal(p.elevationFt,7825);
  assert.equal(p.scope,'day1');
  assert.equal(p.text,'Summit');
  for(const priority of [0,4])assert.throws(()=>compilePlace({...place,properties:{...place.properties,priority}}),/Invalid/);
});

test('both projects build atlas names and XYZ layers from the same map sources',async()=>{
 for(const [id,count] of [['202602_big_bend',321],['lewis_and_clark_expedition',37]]){
  const dir='data/projects/'+id+'/';
  const project=yaml(await readFile(new URL(dir+id+'.yaml',root),'utf8'));
  const config=yaml(await readFile(new URL(dir+'map/map.yaml',root),'utf8'));
  assert.equal(project.map,undefined);
  assert.equal(project.home.bounds,undefined);
  assert.equal(!!config.preparation,id==='202602_big_bend');
  const {map,pages}=await readProject(fileURLToPath(new URL(dir,root)));
  assert.deepEqual(pages[id].bounds,project.view.bounds??config.extent);
  assert.deepEqual(map.zoom,config.zoom);
  assert.equal(map.preparation,undefined);
  const files=await readdir(new URL(dir+'map/',root));
  assert.ok(files.every(f=>f==='map.yaml'||f==='geography.geojson'||/^\d+-\d+-\d+\.svg$/.test(f)));
  const geography=await json(dir+'map/geography.geojson');
  assert.equal(geography.preparation,undefined);
  const places=geography.features.filter(f=>f.geometry.type==='Point');
  assert.equal(places.length,count);
  const {map:runtime}=await json('dist/resources/projects/'+id+'/project.json');
  assert.deepEqual(runtime.places.map(l=>l.id),places.map(p=>p.id));
  assert.ok(runtime.terrain.levels.length);
  const tiles=await readdir(new URL('dist/resources/projects/'+id+'/maps/atlas/tiles/',root));
  const expected=runtime.terrain.levels.flatMap(({zoom,tiles,overlays})=>tiles.flatMap(([x,y])=>{
    const stem=[zoom,x,y].join('-');
    return [stem+'.webp',...overlays.map(layer=>stem+'-'+layer+'.svg')];
  }));
  assert.deepEqual(tiles.sort(),expected.sort());
 }
});

test('close-up tiles cover the park with matching bases, facets and contours',async()=>{
 const dir='dist/resources/projects/202602_big_bend/';
 const {map}=await json(dir+'project.json');
 const [{zoom,tiles,overlays}]=map.terrain.levels;
 assert.deepEqual(overlays,['facets','contours']);
 const regions=await json('data/projects/202602_big_bend/map/geography.geojson');
 const park=regions.features.find(f=>f.properties.id==='big-bend-national-park');
 const cells=new Set(tiles.map(pair=>pair.join('-')));
 for(const [lon,lat] of park.geometry.coordinates[0]){
   const x=Math.floor((lon+180)/360*2**zoom);
   const y=Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*2**(zoom-1));
   assert.ok(cells.has(x+'-'+y));
 }
 const {default:sharp}=await import('sharp');
 for(const [x,y] of tiles){
  const prefix=dir+`maps/atlas/tiles/${zoom}-${x}-${y}`;
  const {width,height}=await sharp(fileURLToPath(new URL(prefix+'.webp',root))).metadata();
  const facets=await readFile(new URL(prefix+'-facets.svg',root),'utf8');
  const viewBox=`viewBox="8 8 ${width} ${height}"`;
  assert.ok(facets.includes(viewBox));
  assert.equal(facets.match(/<g fill=/g).length,4);
  const svg=await readFile(new URL(prefix+'-contours.svg',root),'utf8');
  assert.ok(svg.includes(viewBox));
  const paths=svg.match(/<path [^>]*>/g)??[];
  assert.ok(paths.every(p=>p.includes('vector-effect="non-scaling-stroke"')));
 }
});

test('Page trees support inherited routes, shared cards and historical marker dates',async t=>{
  const parent=await mkdtemp(path.join(tmpdir(),'baitlas-pages-'));
  t.after(()=>rm(parent,{recursive:true,force:true}));
  const dir=path.join(parent,'fixture');
  await mkdir(path.join(dir,'map'),{recursive:true});
  const put=(name,value)=>writeFile(path.join(dir,name),JSON.stringify(value));
  const overview={title:'Journey',subtitle:'',description:'',period:'1806',category:'Read',
    info:{body:'Overview'},pages:['north']};
  await put('fixture.yaml',overview);
  await put('map/map.yaml',{extent:[[-104,28],[-102,30]],zoom:{min:7,max:16}});
  await put('map/geography.geojson',{type:'FeatureCollection',features:[]});
  const period='July 3–28, 1806';
  const north={title:'North',info:{period,body:'Northern route'},pages:['south'],
    label:{preset:'route',position:{fraction:0.5}},
    lines:[{id:'river',preset:'route',path:[[-103.4,29.2],[-103.3,29.3]]}],
    markers:[
      {id:'camp',position:{fraction:0},icon:'village',title:'Village',period,action:{target:'visit'}},
      {id:'visit',position:{fraction:1},icon:'village',title:'Visit',photo:'river_01',alt:'River & bank',body:'A **visit**.'}
    ]};
  await put('north.yaml',north);
  await put('south.yaml',{title:'South',info:{body:'Southern route'},
    label:{preset:'route',position:{fraction:0.2}},
    lines:[{id:'ridge',preset:'route',style:{pattern:'dashed'},path:[[-103.3,29.3],[-103.2,29.4]]}],
    markers:[{id:'note',position:{fraction:1},icon:'journal',title:'Journal',body:'Text only.'}]});
  const {project,...result}=await readProject(dir);
  await put('fixture.yaml',{...overview,category:'Hike'});
  const hike=await readProject(dir);
  assert.deepEqual(hike,{...result,project:{...project,category:'Hike'}});
  assert.equal(result.pages.north.label.subtitle,period);
  assert.deepEqual(result.pages.north.lines,['ridge','river']);
  const {camp,visit,note}=result.markers;
  assert.equal(camp.icon.symbol,'village');
  assert.equal(camp.card,'visit');
  assert.equal(camp.period,period);
  assert.match(visit.body,/River &amp; bank/);
  assert.match(visit.body,/<strong>visit<\/strong>/);
  assert.equal(camp.body,undefined);
  assert.match(visit.body,/images\/river_01.jpg/);
  assert.equal(note.thumbnail,undefined);
  for(const [patch,error] of [[{line:'missing'},/Unknown label line/],[{position:[0,0]},/anchor outside overview/]]){
    await put('north.yaml',{...north,label:{...north.label,...patch}});
    await assert.rejects(readProject(dir),error);
  }
  north.markers[0].action.target='missing';
  await put('north.yaml',north);
  await assert.rejects(readProject(dir),/Missing card/);
  north.markers[0].action.target='visit';
  north.markers[1].photo='../outside';
  await put('north.yaml',north);
  await assert.rejects(readProject(dir),/Invalid card photo/);
  north.markers[1].photo='river_01';
  north.info.date='1806-02-31';
  await put('north.yaml',north);
  await assert.rejects(readProject(dir),/Invalid date/);
  delete north.info.date;
  north.lines[0].profile=[[0,5,100]];
  await put('north.yaml',north);
  await assert.rejects(readProject(dir),/Invalid elevation profile/);
});

test('the overview and day pages share trail links without repeating track geometry',async()=>{
 const dir=fileURLToPath(new URL('data/projects/202602_big_bend/',root));
 const {pages,markers}=await readProject(dir);
 const ids=pages['202602_big_bend'].labels;
 assert.deepEqual(ids.filter(id=>pages[id].label.preset==='badge').map(id=>[id,pages[id].lines]),[
   ['day1',['emory','lost','drive-day1']],['day2',['santa','drive-day2']]
 ]);
 assert.deepEqual(ids.filter(id=>pages[id].label.preset==='route'),['emory_peak','lost_mine','santa_elena_canyon']);
 const marker=markers.emory_peak_01;
 assert.equal(marker.line,'emory');
 assert.match(marker.body,/emory_peak_01\.jpg" alt="Emory Peak · 01"/);
});

test('page files enforce tree ownership and resolve inline and reused cards',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'baitlas-tree-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const {readPages}=await import('../src/build/page-files.js');
 const rootId='project_tree';
 const projectDir=path.join(dir,rootId);
 await mkdir(projectDir);
 const data={[rootId]:{info:{body:'Overview'},pages:['page']},page:{
   title:'Trail',info:{body:'Walk'},label:{preset:'route',position:[0,0]},lines:[{id:'a'}]
 }};
 for(const id of Object.keys(data))await writeFile(path.join(projectDir,id+'.yaml'),'');
 data['map/map']={extent:[[0,0],[1,1]],zoom:{min:1,max:12}};
 const read=()=>readPages(projectDir,id=>structuredClone(data[id]));
 for(const pages of [['absent'],['page','page'],['../page'],[rootId]]){
   data[rootId].pages=pages;
   await assert.rejects(read(),/Missing or repeated page/);
 }
 data[rootId].pages=[];
 await assert.rejects(read(),/Unreferenced page/);
 data[rootId].pages=['page'];
 data.page.lines.push({id:'b'});
 data.page.markers=[{id:'camp',preset:'marker',body:'Camp'}];
 await assert.rejects(read(),/unknown line/);
 data.page.markers[0].line='b';
 data.page.markers.push(
   {id:'photo',display:'thumbnail',line:'a',title:'View',photo:'custom'},
   {id:'reuse',preset:'marker',line:'b',action:{target:'camp'}}
 );
 data[rootId].view={extent:[[0,0],[1,1]]};
 await assert.rejects(read(),/Unknown field extent/);
 data[rootId].view={bounds:[[0,0],[0.5,0.5]]};
 data['map/map'].bounds=[[0,0],[1,1]];
 await assert.rejects(read(),/Unknown field bounds/);
 delete data['map/map'].bounds;
 const {markers,pages}=await read();
 assert.deepEqual(pages[rootId].bounds,data[rootId].view.bounds);
 const [camp,photo,reuse]=markers;
 assert.equal(camp.body,'Camp');
 assert.equal(photo.photo,'custom');
 assert.equal(photo.title,'View');
 assert.equal(reuse.body,undefined);
 assert.equal(reuse.action.target,'camp');
 assert.throws(()=>compileMarker({...reuse,body:'Conflicting content'}),/Reused card/);
});

test('page defaults and overrides resolve visibility independently of context',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'baitlas-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const tree=path.join(dir,'overview_test');
 await mkdir(tree);
 const {readPages}=await import('../src/build/page-files.js');
 const page=(id,extra={})=>({title:id,info:{body:id},label:{preset:'badge'},lines:[{id}],...extra});
 const data={
   overview_test:{info:{body:'root'},pages:['a','b'],defaults:{page:{contextLines:'project'},marker:{visibleOnAncestors:false}}},
   a:page('a',{pages:['c','d'],defaults:{marker:{visibleOnAncestors:true}}}),
   b:page('b',{markers:[{id:'private'},{id:'public',visibleOnAncestors:true}]}),
   c:page('c',{contextLines:'parent',markers:[{id:'shared'},{id:'local',visibleOnAncestors:false}]}),
   d:page('d',{label:{preset:'route',visibleOnAncestors:false},lines:[{id:'d',visibleOnAncestors:false}]})
 };
 for(const id of Object.keys(data))await writeFile(path.join(tree,id+'.yaml'),'');
 data['map/map']={extent:[[0,0],[1,1]],zoom:{min:1,max:12}};
 const read=async()=>(await readPages(tree,id=>structuredClone(data[id]))).pages;
 const views=await read();
 assert.deepEqual(views.overview_test.lines,['a','c','b']);
 assert.deepEqual(views.overview_test.contextLines,[]);
 assert.deepEqual(views.overview_test.markers,['shared','public']);
 assert.deepEqual(views.overview_test.labels,['a','c','b']);
 assert.deepEqual(views.a.contextLines,['b']);
 assert.deepEqual(views.a.labels,['c']);
 assert.deepEqual(views.a.markers,['shared']);
 assert.deepEqual(views.c.contextLines,['a']);
 assert.deepEqual(views.c.markers,['shared','local']);
 assert.deepEqual(views.d.lines,['d']);
 assert.deepEqual(views.d.contextLines,['a','c','b']);
 data.a.contextLines='none';
 assert.deepEqual((await read()).a.contextLines,[]);
 data.a.contextLines=true;
 await assert.rejects(read(),/Invalid contextLines/);
 delete data.a.contextLines;
 data.a.defaults.marker.visibleOnAncestors='true';
 await assert.rejects(read(),/Invalid visibleOnAncestors/);
});

test('published page maps keep navigation, foreground and background separate',async()=>{
 const get=async id=>(await json('dist/resources/projects/'+id+'/project.json')).pages;
 const big=await get('202602_big_bend');
 assert.equal(big['202602_big_bend'].markers.length,16);
 assert.deepEqual(big.day1.lines,['emory','lost','drive-day1']);
 assert.deepEqual(big.day1.contextLines,[]);
 assert.deepEqual(big.day1.labels,['emory_peak','lost_mine']);
 assert.equal(big.emory_peak.parent,'day1');
 assert.equal(big.emory_peak.markers.length,17);
 assert.deepEqual(big.emory_peak.lines,['emory']);
 assert.equal(big.emory_peak.contextLines.length,4);
 const expedition=await get('lewis_and_clark_expedition');
 assert.deepEqual(expedition.lewis_and_clark_expedition.markers,[]);
 assert.equal(expedition.preparation.contextLines.length,10);
 assert.equal(expedition.divided_return.lines.length,3);
 assert.equal(expedition.divided_return.markers.length,20);
});

test('terrain compilation derives browser XYZ and rejects duplicate or misplaced drawings',async t=>{
  const {buildTerrain}=await import('../src/build/terrain.js');
  const dir=await mkdtemp(path.join(tmpdir(),'baitlas-terrain-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const put=(id,body)=>writeFile(path.join(dir,id+'.svg'),body);
  const rect='<rect width="4" height="4" fill="#ffeedd"/>';
  const background=(role,bounds)=>`<svg viewBox="0 0 4 4" data-layer="${role}" data-bounds="${bounds}">${rect}</svg>`;
  await put('0-0-0',background('region','-120 -10 10 60'));
  await put('1-0-0',background('core','-120 30 -70 50'));
  const tile=`<svg x="2" y="1" width="1" height="1" viewBox="0 0 4 4">${rect}</svg>`;
  const sheet=children=>`<svg viewBox="0 0 4 4" data-min-zoom="6">${children}</svg>`;
  await put('5-7-9',sheet(tile));
  const {atlas,assets}=await buildTerrain(dir);
  assert.deepEqual(atlas.levels,[{zoom:7,minZoom:6,fade:false,overlays:[],tiles:[[30,37]]}]);
  assert.ok(assets.has('tiles/7-30-37.webp'));
  await put('5-7-9',sheet(tile+tile));
  await assert.rejects(buildTerrain(dir),/Invalid terrain sheet/);
  await put('5-7-9',sheet(tile.replace(rect,'<image href="outside.webp"/>')));
  await assert.rejects(buildTerrain(dir),/Invalid terrain drawing/);
  await put('5-7-9',sheet(tile));
  await put('1-0-0',background('core','10 30 20 50'));
  await assert.rejects(buildTerrain(dir),/Invalid terrain sheet/);
});

test('Big Bend languages share all photos, point IDs and route geometry',async()=>{
  const dir=fileURLToPath(new URL('data/projects/202602_big_bend/',root));
  const en=await readProject(dir),zh=await readProject(dir,'zh');
  const ids=new Set(Object.keys(en.markers));
  assert.equal(ids.size,46);
  assert.deepEqual(Object.keys(zh.markers),[...ids]);
  for(const [id,line] of Object.entries(en.lines))assert.deepEqual(line.path,zh.lines[id].path);
  assert.deepEqual(en.map.places.map(p=>p.id),zh.map.places.map(p=>p.id));
  assert.ok(zh.map.places.every(p=>/\p{Script=Han}/u.test(p.text)));
  const photos=body=>[...body.matchAll(/images\/(\w+)\.jpg/g)].map(m=>m[1]);
  for(const [id,page] of Object.entries(en.pages)){
    assert.deepEqual(page.languages,['en','zh']);
    const translated=zh.pages[id].info.body;
    assert.match(translated,/\p{Script=Han}/u);
    assert.deepEqual(photos(page.info.body),photos(translated));
    for(const name of photos(translated))ids.add(name);
  }
  assert.equal(ids.size,49);
  assert.ok(ids.has(en.project.home.photo));
  const files=await readdir(path.join(dir,'images'));
  assert.deepEqual(files.filter(f=>f.endsWith('.jpg')).sort(),
    [...ids].flatMap(id=>[id+'.jpg','thumb_'+id+'.jpg']).sort());
});
