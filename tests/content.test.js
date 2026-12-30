import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {validateContent} from '../src/build/validate.js';
import {fileURLToPath} from 'node:url';
import {readProject,compilePlace,compilePoint,compileLine,alongLine} from '../src/build/project-data.js';
import {markdown,yaml} from '../src/build/content-utils.js';
import {prepareBasemap} from '../src/build/build-map.js';
import {validateDirectory,mapThumbnail} from '../src/build/catalog.js';
const root=new URL('../',import.meta.url);
const json=async p=>JSON.parse(await readFile(new URL(p,root),'utf8'));
const expedition=readProject(fileURLToPath(new URL('data/projects/lewis_and_clark_expedition/',root)));
async function fixture(){
 const {project,map,timeline,features,cards,dayLabels}=structuredClone(await expedition);
 return [project,map,timeline,features,cards,dayLabels];
}
// Small synthetic fixtures still exercise the optional timeline and region schemas.
async function annotated(){
 const args=await fixture();
 const [,map,timeline,features]=args;
 delete map.subpages;
 map.chapters=['preparation','portage'].map(id=>({id,title:id,anchor:[-100,44],features:[id],places:[]}));
 timeline.events=[{id:'test',date:'1804-05-14',title:'Departure',marker:'preparation_01',summary:'',source:'https://www.nps.gov/'}];
 features.push({type:'Feature',properties:{id:'caption',kind:'label',text:'River',style:'river'},geometry:{type:'Point',coordinates:[-100,44]}},
  {type:'Feature',properties:{id:'area',kind:'region',color:'#abcdef'},geometry:{type:'Polygon',coordinates:[[[-101,44],[-100,44],[-101,45],[-101,44]]]}});
 return args;
}
test('all expedition stages have dated badges, route colors and credited marker photos',async()=>{
 const args=await fixture();validateContent(...args);
 const [,,,features,cards,badges]=args;
 assert.equal(badges.length,9);
 const {pigments}=await json('data/shared/colors/hiking.json');
 const counts={};
 for(const {label} of badges)counts[label.color]=(counts[label.color]??0)+1;
 assert.deepEqual(counts,{[pigments.brick]:3,[pigments.slate]:2,[pigments.evergreen]:2,[pigments.lightOchre]:2});
 const routes=features.filter(f=>f.properties.kind==='route');
 assert.equal(new Set(routes.map(r=>r.properties.color)).size,4);
 assert.equal(new Set(routes.filter(r=>['marias','ordway','yellowstone'].includes(r.properties.id)).map(r=>r.properties.color)).size,1);
 const markers=features.filter(f=>f.properties.kind==='marker');
 assert.equal(markers.length,87);
 for(const {properties:p} of markers){
  assert.ok(p.period&&p.image&&p.symbolOnly);
  const [figure,body]=cards[p.card].split('</figure>');
  assert.match(figure,/<details class="photo-credit">[\s\S]*href="https:\/\/commons\.wikimedia\.org/);
  assert.ok(body&&!body.includes('commons.wikimedia.org'));
 }
 for(const badge of badges){
  assert.ok(badge.focus&&badge.period&&cards[badge.card]);
  assert.ok(markers.some(f=>badge.features.includes(f.properties.route)));
  await readFile(new URL('dist/lewis_and_clark_expedition/'+badge.target+'/index.html',root));
 }
});
test('rejects a broken event-to-marker link',async()=>{const a=await annotated();a[2].events[0].marker='missing';assert.throws(()=>validateContent(...a),/Missing marker/);});
test('rejects impossible dates',async()=>{const a=await annotated();a[2].events[0].date='1804-02-31';assert.throws(()=>validateContent(...a),/Invalid date/);});
test('rejects invalid and empty coordinates',async()=>{const a=await annotated();a[3][0].geometry.coordinates=[200,45];assert.throws(()=>validateContent(...a),/Invalid coordinate/);const b=await annotated();b[3][0].geometry.coordinates=[-90.1,null];assert.throws(()=>validateContent(...b),/Invalid coordinate/);});
test('rejects missing cards and unclosed regions',async()=>{const a=await annotated();a[4]={};assert.throws(()=>validateContent(...a),/Missing card/);const b=await annotated();b[3].find(f=>f.properties.kind==='region').geometry.coordinates[0].pop();assert.throws(()=>validateContent(...b),/Unclosed region/);});
test('both collections compile inline paths and aligned profile samples',async()=>{
 for(const id of ['lewis_and_clark_expedition','202602_big_bend']){
  const dir=fileURLToPath(new URL('data/projects/'+id,root));
  const files=(await readdir(dir)).filter(n=>n.endsWith('.yaml'));
  const pages=await Promise.all(files.map(async name=>yaml(await readFile(path.join(dir,name),'utf8'))));
  assert.deepEqual(files.sort(),[id,...pages.flatMap(p=>p.pages??[])].map(slug=>slug+'.yaml').sort());
  assert.ok(pages.every(p=>!Object.hasOwn(p,'id')&&p.info.body.trim()));
  const {features,labels,map,notes,timeline}=await readProject(dir);
  assert.ok(notes.length&&map.sources.length);
  if(id==='202602_big_bend')assert.equal(map.chapters.length,3);
  assert.equal(timeline.events.length,map.subpages?0:11);
  if(!map.subpages)assert.equal(labels.length,0);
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
      assert.ok(features.some(f=>f.properties.photo&&f.properties.title===title));
    }
  }
  const routes=features.filter(f=>f.properties.kind==='route');
  assert.equal(routes.length,id==='202602_big_bend'?5:11);
  const authored=pages.flatMap(p=>p.lines??[]);
  for(const route of routes){
    const source=authored.find(line=>line.id===route.properties.id);
    assert.deepEqual(route.geometry,{type:'LineString',coordinates:source.path});
    if(source.profile)assert.equal(source.profile.length,source.path.length);
  }
 }
});
test('point presets merge nested overrides without changing shared defaults',()=>{
 const line={properties:{color:'#abcdef'},geometry:{coordinates:[[0,0],[1,0],[4,0]]}};
 const lines=new Map([['drive',line]]);
 const point={id:'poi',preset:'poi',position:{fraction:0.5},line:'drive',icon:'mountain'};
 const original=compilePoint(point,lines);
 assert.equal(original.priority,1);
 assert.equal(original.icon.color,'#abcdef');
 assert.equal(original.icon.symbol,'mountain');
 assert.deepEqual(original.position,[2,0]);
 const changed=compilePoint({...point,priority:0,icon:{symbol:'road',size:20},connector:false},lines);
 assert.equal(changed.icon.size,20);
 assert.equal(changed.icon.color,'#abcdef');
 assert.equal(changed.connector,false);
 assert.deepEqual(compilePoint(point,lines),original);
 assert.throws(()=>compilePoint({...point,line:'missing'},lines),/Unknown line/);
 assert.throws(()=>compilePoint({...point,preset:'missing'},lines),/Unknown preset/);
 assert.throws(()=>compilePoint({...point,priority:3},lines),/Invalid priority/);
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
 const {map:{atlas:terrain}}=await json('dist/resources/projects/lewis_and_clark_expedition/project.json');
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
test('custom basemaps in base load without accessing paths outside that folder',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'baitlas-map-'));
 try {
  await mkdir(path.join(dir,'base'));
  const custom={type:'FeatureCollection',features:[{type:'Feature',properties:{kind:'land'},geometry:{type:'Polygon',coordinates:[[[-1,0],[1,0],[1,1],[-1,0]]]}}]};
  await writeFile(path.join(dir,'base/custom.geojson'),JSON.stringify(custom));
  assert.deepEqual(await prepareBasemap(dir,{basemap:'base/custom.geojson'}),custom);
  await assert.rejects(prepareBasemap(dir,{basemap:'base/../private.geojson'}),/Invalid custom basemap path/);
  custom.features[0].properties.kind='unknown';
  await writeFile(path.join(dir,'base/custom.geojson'),JSON.stringify(custom));
  await assert.rejects(prepareBasemap(dir,{basemap:'base/custom.geojson'}),/Basemap features need/);
 } finally {await rm(dir,{recursive:true,force:true});}
});
test('page and marker bodies compile into the shared card index',async()=>{
 const {cards}=await expedition;
 const stage=yaml(await readFile(new URL('data/projects/lewis_and_clark_expedition/pacific.yaml',root),'utf8'));
 assert.equal(cards.pacific,markdown(stage.info.body,'lewis_and_clark_expedition'));
 const point=stage.markers.find(p=>p.id==='pacific_08');
 assert.equal(point.photo,undefined);
 assert.ok(point.alt&&point.credit&&point.body);
 assert.match(cards[point.id],/images\/pacific_08\.jpg/);
 const a=await fixture();a[4].unused='<p>Unused</p>';
 assert.throws(()=>validateContent(...a),/Card has no marker/);
});

test('map annotations validate coordinates, kinds, and marker references',async()=>{
 const a=await annotated();a[3].find(f=>f.properties.kind==='label').geometry.coordinates=[181,40];
 assert.throws(()=>validateContent(...a),/Invalid coordinate/);
 const b=await annotated();b[1].chapters[0].anchor=[0,0];
 assert.throws(()=>validateContent(...b),/Chapter anchor outside overview/);
 const c=await annotated();c[3].find(f=>f.properties.kind==='label').properties.style='invalid';
 assert.throws(()=>validateContent(...c),/Invalid label/);
 const d=await annotated();d[3]=d[3].filter(f=>f.properties.kind!=='label');delete d[1].attribution;
 assert.doesNotThrow(()=>validateContent(...d));
});
test('map sources stay with the map and narrative links stay in the rendered cards',async()=>{
 const [project,map]=await fixture();
 const compiled=await json('dist/resources/projects/lewis_and_clark_expedition/project.json');
 assert.deepEqual(Object.keys(compiled).sort(),['cards','features','map','notes','project','timeline']);
 assert.equal(project.map,undefined);
 assert.equal(project.sources,undefined);
 assert.equal(map.caption,undefined);
 assert.equal(map.basemap,'atlas');
 assert.equal(map.source,undefined);
 assert.equal(map.sources.length,5);
 assert.equal(map.style,undefined);
 assert.deepEqual(compiled.project,project);
 assert.equal(compiled.project.map,undefined);
 assert.equal(compiled.project.sources,undefined);
 assert.deepEqual(compiled.map.sources,map.sources);
 assert.equal(compiled.map.note,map.note);
 assert.match(compiled.notes,/href="https:\/\/www.archives.gov\/education\/lessons\/lewis-clark"/);
 assert.match(compiled.cards.preparation_07,/departure-day.htm"/);
 assert.match(compiled.cards.continental_divide_09,/journal-entries-weippe-prairie.htm"/);
 const bend=await json('dist/resources/projects/202602_big_bend/project.json');
 assert.equal(bend.sources,undefined);
 assert.equal(bend.map.sources.filter(s=>s.layer).length,8);
 assert.match(bend.notes,/stargazing.htm"/);
 for(const id of ['emory_peak','lost_mine'])assert.match(bend.cards[id],/mountain_hikes.htm"/);
 assert.match(bend.cards.santa_elena_canyon,/river_hikes.htm"/);
 assert.equal(compiled.map.basemap,'resources/projects/lewis_and_clark_expedition/maps/basemap.geojson');
 assert.deepEqual(compiled.map.style,map.style);
 assert.deepEqual(compiled.map.chapters,map.chapters);
});

test('rejects ambiguous chapters and missing map references',async()=>{
 const invalid=await annotated();
 invalid[1].chapters[0].places.push('unknown-place');
 assert.throws(()=>validateContent(...invalid),/Unknown place/);
 const duplicate=await annotated();
 duplicate[1].chapters[1].features.push(duplicate[1].chapters[0].features[0]);
 assert.throws(()=>validateContent(...duplicate),/belongs to more than one chapter/);
});
test('rejects invalid home anchors and malformed map sources',async()=>{
 const outside=await fixture();outside[0].home.anchor=[0,0];
 assert.throws(()=>validateContent(...outside),/Home anchor outside view bounds/);
 for(const sources of [[],[{url:'http://example.com',title:'Example'}],[{url:'https://example.com',title:'Example',mapCredit:{}}]]){
   const args=await fixture();
   args[1].sources=sources;
   assert.throws(()=>validateContent(...args),/lewis_and_clark_expedition\/map\/map\.yaml/);
 }
});
test('each project has exactly one Read or Hike category',async()=>{
 const [project,map,timeline,features,cards]=await fixture();
 assert.equal(project.category,'Read');
 assert.equal(project.collections,undefined);
 for(const invalid of [{...project,collections:['Read','Hike']},{...project,category:'Travel'},{...project,category:undefined}]) {
  assert.throws(()=>validateContent(invalid,map,timeline,features,cards),/lewis_and_clark_expedition\.yaml/);
 }
});
test('directory configuration keeps the requested project rows',async()=>{
 const config=yaml(await readFile(new URL('data/pages/directory.yaml',root),'utf8'));
 const catalog=await json('dist/resources/projects.json');
 assert.doesNotThrow(()=>validateDirectory(config,catalog));
 assert.deepEqual(config.collections.map(row=>[row.title,...row.projects]),[['History','lewis_and_clark_expedition'],["Bai's Journey: National Parks",'202602_big_bend']]);
 assert.throws(()=>validateDirectory({...config,collections:[{id:'missing',title:'Missing',projects:['missing']}]},catalog),/unknown project/);
 assert.throws(()=>validateDirectory({...config,collections:[{id:'all',title:'All',projects:[catalog[0].id,catalog[0].id]}]},catalog),/repeats project/);
 const invalid=structuredClone(catalog);invalid[0].home.anchor=[200,30];
 assert.throws(()=>validateDirectory(config,invalid),/Invalid coordinate/);
 const thumbnail=mapThumbnail({bounds:[[-2,-2],[2,2]]},[{properties:{kind:'route',color:'#a35d3d'},geometry:{type:'LineString',coordinates:[[-1,-1],[1,1]]}}]);
 assert.doesNotMatch(thumbnail,/polyline|#a35d3d/);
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
  const {map,cards,notes,features,timeline}=await json(base+'project.json');
  const inset=await readFile(new URL(base+'thumbnail.svg',root),'utf8');
  assert.doesNotMatch(inset,/<text|<circle/);
  if(map.atlas)assert.match(inset,/data:image\/webp;base64,/);
  assert.equal(features.type,'FeatureCollection');
  assert.equal(timeline.length,0);
  for(const asset of [map.basemap,...[...Object.values(cards),notes].flatMap(html=>[...html.matchAll(/src="([^"]+)"/g)].map(match=>match[1]))]){
   assert.ok(asset.startsWith(`resources/projects/${id}/maps/`)||asset.startsWith(`resources/projects/${id}/images/`),`Unexpected runtime asset path: ${asset}`);
   await readFile(new URL(`dist/${asset}`,root));
  }
 }
});

test('line presets require inline paths and merge explicit styles without a day',async()=>{
 const line={id:'walk',preset:'route',path:[[1,2],[3,4]],style:{width:5,pattern:'dotted'}};
 const route=compileLine(line);
 assert.equal(route.properties.style.width,5);
 assert.equal(route.properties.style.outline.width,.7);
 assert.equal(route.properties.style.pattern,'dotted');
 assert.equal(route.properties.context.opacity,.26);
 assert.deepEqual(compileLine({...line,context:{opacity:.18}}).properties.context,{priority:2,opacity:.18});
 assert.throws(()=>compileLine({...line,path:'tracks/../outside.geojson'}),/Invalid route/);
 assert.throws(()=>compileLine({...line,path:[[1,2],[200,0]]}),/Invalid coordinate/);
 assert.throws(()=>compileLine({...line,day:0}),/instead of day/);
 assert.throws(()=>compileLine({...line,style:{width:-1}}),/Invalid line style/);
});

test('badge uses explicit text, track position and resolved palette color',()=>{
  const lines=new Map([['track',{properties:{color:'#BF8172'},geometry:{coordinates:[[0,0],[4,0]]}}]]);
  const raw={id:'day-five',preset:'badge',label:'Day 5',action:{target:'day5'},line:'track',position:{fraction:.25}};
  const p=compilePoint(raw,lines);
  assert.deepEqual(p.position,[1,0]);
  assert.deepEqual(p.label,{full:'Day 5',color:'#BF8172'});
  assert.equal(p.scope,'overview');
  assert.equal(p.priority,0);
  assert.deepEqual(p.offset,[0,-24]);
  assert.equal(p.tolerance,48);
  for(const bad of [{line:'other'},{offset:[3]},{tolerance:-1},{tolerance:99},{scope:'all'}]){
    assert.throws(()=>compilePoint({...raw,...bad},lines));
  }
});

test('geographic presets preserve locators and validate river curvature',()=>{
  const point={id:'sample',position:[0,0],label:'Summit',preset:'peak'};
  const lines=new Map();
  assert.equal(compilePoint(point,lines).priority,2);
  assert.throws(()=>compilePoint({...point,priority:3},lines),/Invalid priority/);
  assert.equal(compilePoint({...point,priority:2},lines).icon.symbol,'triangle');
  assert.throws(()=>compilePoint({...point,priority:4},lines),/Invalid priority/);
  assert.throws(()=>compilePoint({...point,preset:'river',label:{full:'River',curve:9}},lines),/Invalid river curve/);
});

test('atlas rejects invalid movement and incomplete river variants',()=>{
  const point={id:'bend',position:[0,0],preset:'river',label:{full:'River',curve:1}};
  assert.throws(()=>compilePoint({...point,tolerance:-1},new Map()),/Invalid label tolerance/);
  const label={...point.label,compact:{rotation:0,curve:1,belowZoom:9}};
  assert.throws(()=>compilePoint({...point,label},new Map()),/Invalid compact river/);
});

test('day stories publish in document order with local previews and matching map links',async()=>{
  const {map}=await json('dist/resources/projects/202602_big_bend/project.json');
  assert.deepEqual(map.atlas.dayLabels.map(b=>b.target),['day1','day2']);
  const stories=[
    ['',['day2_afternoon_drive_01','day2_morning_drive_02','day2_elena_06']],
    ['day1/',['day1_morning_drive_01','day1_emory_07','day1_emory_06','day1_emory_11','day1_mine_04']],
    ['day2/',['day2_afternoon_drive_01']]
  ];
  for(const [folder,expected] of stories){
    const html=await readFile(new URL('dist/202602_big_bend/'+folder+'index.html',root),'utf8');
    const images=[...html.matchAll(/<img src="[^"]*\/previews\/(day\w+)\.jpg-\d+\.webp/g)];
    assert.deepEqual(images.map(m=>m[1]),expected);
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
  assert.equal(p.label.full,'Summit');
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
  const {map}=await readProject(fileURLToPath(new URL(dir,root)));
  assert.deepEqual(map.bounds,project.view.bounds??config.extent);
  assert.deepEqual(map.zoom,config.zoom);
  assert.equal(map.preparation,undefined);
  assert.equal(map.photoMinZoom,project.view.photoMinZoom);
  const files=await readdir(new URL(dir+'map/',root));
  assert.ok(files.every(f=>f==='map.yaml'||f==='geography.geojson'||/^\d+-\d+-\d+\.svg$/.test(f)));
  const geography=await json(dir+'map/geography.geojson');
  assert.equal(geography.preparation,undefined);
  const places=geography.features.filter(f=>f.geometry.type==='Point');
  assert.equal(places.length,count);
  const {map:{atlas}}=await json('dist/resources/projects/'+id+'/project.json');
  assert.deepEqual(atlas.labels.map(l=>l.id),places.map(p=>p.id));
  assert.ok(atlas.levels.length);
  const tiles=await readdir(new URL('dist/resources/projects/'+id+'/maps/atlas/tiles/',root));
  const expected=atlas.levels.flatMap(({zoom,tiles,overlays})=>tiles.flatMap(([x,y])=>{
    const stem=[zoom,x,y].join('-');
    return [stem+'.webp',...overlays.map(layer=>stem+'-'+layer+'.svg')];
  }));
  assert.deepEqual(tiles.sort(),expected.sort());
 }
});

test('close-up tiles cover the park with matching bases, facets and contours',async()=>{
 const dir='dist/resources/projects/202602_big_bend/';
 const {map}=await json(dir+'project.json');
 const [{zoom,tiles,overlays}]=map.atlas.levels;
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

test('atlas subpages support parallel journeys, shared geometry and historical marker cards',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'baitlas-pages-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await mkdir(path.join(dir,'base'));
  const put=(name,value)=>writeFile(path.join(dir,name),JSON.stringify(value));
  const source=fileURLToPath(new URL('data/projects/202602_big_bend/',root));
  const {pages,info,...project}=yaml(await readFile(path.join(source,'202602_big_bend.yaml'),'utf8'));
  await mkdir(path.join(dir,'map'));
  const {preparation,...config}=yaml(await readFile(path.join(source,'map/map.yaml'),'utf8'));
  await put('base/config.yaml',{...config,basemap:'atlas',bounds:config.extent});
  await put('map/geography.geojson',{type:'FeatureCollection',features:[]});
  project.id='fixture';
  const period='July 3–28, 1806';
  project.category='Read';
  project.subpages=[
    {id:'north',title:'North',period,lines:['river','ridge'],card:'intro'},
    {id:'south',period,lines:['river']}
  ];
  await put('project.yaml',project);
  const lines=[
    {id:'river',preset:'route',path:[[-103.4,29.2],[-103.3,29.3]]},
    {id:'ridge',preset:'route',style:{pattern:'dashed'},path:[[-103.3,29.3],[-103.2,29.4]]}
  ];
  await put('lines.yaml',{lines});
  await put('points.yaml',{points:[
    {id:'north-label',preset:'subpage',line:'ridge',position:{fraction:0.5},label:'North',action:{target:'north'}},
    {id:'south-label',preset:'subpage',line:'river',position:{fraction:0.2},label:'South',action:{target:'south'}},
    {id:'camp',preset:'marker',line:'river',position:{fraction:0},icon:'village',title:'Village',period,action:{target:'visit'}},
    {id:'note',preset:'marker',line:'ridge',position:{fraction:1},icon:'journal',title:'Journal',scope:['north']}
  ]});
  const cards={intro:'Northern route',south:'Southern route',visit:{photo:'river_01',alt:'River & bank',body:'A **visit**.'},note:{body:'Text only.'}};
  await put('cards.yaml',{notes:'Overview',cards});
  const result=await readProject(dir);
  validateContent(result.project,result.map,result.timeline,result.features,result.cards);
  assert.equal(result.map.chapters[0].period,period);
  assert.deepEqual(result.map.chapters[0].features,['river','ridge']);
  assert.equal(result.map.chapters[0].card,'intro');
  const camp=result.features.find(f=>f.properties.id==='camp').properties;
  assert.equal(camp.icon.symbol,'village');
  assert.equal(camp.scope,'related-subpage');
  assert.equal(camp.card,'visit');
  assert.equal(camp.image,'images/river_01.jpg');
  assert.equal(camp.period,period);
  assert.match(result.cards.visit,/River &amp; bank/);
  assert.match(result.cards.visit,/<strong>visit<\/strong>/);
  assert.equal(result.features.find(f=>f.properties.id==='note').properties.image,undefined);
  await put('cards.yaml',{notes:'Overview',cards:{...cards,visit:{photo:'../outside',alt:'Bad'}}});
  await assert.rejects(readProject(dir),/Invalid card photo/);
  await put('cards.yaml',{notes:'Overview',cards});
  lines[0].profile=[[0,5,100]];
  await put('lines.yaml',{lines});
  await assert.rejects(readProject(dir),/Invalid elevation profile/);
});

test('the overview and day pages share trail links without repeating track geometry',async()=>{
 const dir=fileURLToPath(new URL('data/projects/202602_big_bend/',root));
 const {map,dayLabels,features,cards}=await readProject(dir);
 assert.deepEqual(dayLabels.map(p=>[p.target,p.focus,p.features]),[
   ['day1',false,['drive-day1','emory','lost']],['day2',false,['drive-day2','santa']]
 ]);
 assert.deepEqual(map.chapters.map(p=>p.id),['emory_peak','lost_mine','santa_elena_canyon']);
 const marker=features.find(f=>f.properties.id==='day1_emory_01').properties;
 assert.equal(marker.trail,'emory');
 assert.match(cards[marker.card],/day1_emory_01\.jpg" alt="Emory Peak · 01"/);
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
 data[rootId].view={photoMinZoom:8,selectedZoom:10};
 data['map/map'].bounds=[[0,0],[1,1]];
 await assert.rejects(read(),/Unknown field bounds/);
 delete data['map/map'].bounds;
 const {points,content,map}=await read();
 assert.equal(map.zoom.selected,10);
 assert.equal(map.photoMinZoom,8);
 assert.equal(content.cards.camp.body,'Camp');
 assert.equal(content.cards.photo.photo,'custom');
 assert.equal(content.cards.photo.alt,'View');
 assert.equal(content.cards.reuse,undefined);
 assert.equal(points.at(-1).action.target,'camp');
 data.page.markers.at(-1).body='Conflicting content';
 await assert.rejects(read(),/Reused card/);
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
 const read=async()=>(await readPages(tree,id=>structuredClone(data[id]))).views;
 const views=await read();
 assert.deepEqual(views.overview_test.active,['a','c','b']);
 assert.deepEqual(views.overview_test.context,[]);
 assert.deepEqual(views.overview_test.markers,['shared','public']);
 assert.deepEqual(views.overview_test.labels,['a','c','b']);
 assert.deepEqual(views.a.context,['b']);
 assert.deepEqual(views.a.labels,['c']);
 assert.deepEqual(views.a.markers,['shared']);
 assert.deepEqual(views.c.context,['a']);
 assert.deepEqual(views.c.markers,['shared','local']);
 assert.deepEqual(views.d.active,['d']);
 assert.deepEqual(views.d.context,['a','c','b']);
 data.a.contextLines='none';
 assert.deepEqual((await read()).a.context,[]);
 data.a.contextLines=true;
 await assert.rejects(read(),/Invalid contextLines/);
 delete data.a.contextLines;
 data.a.defaults.marker.visibleOnAncestors='true';
 await assert.rejects(read(),/Invalid visibleOnAncestors/);
});

test('published page maps keep navigation, foreground and background separate',async()=>{
 const get=async id=>(await json('dist/resources/projects/'+id+'/project.json')).map.pages;
 const big=await get('202602_big_bend');
 assert.equal(big['202602_big_bend'].markers.length,15);
 assert.deepEqual(big.day1.active,['drive-day1','emory','lost']);
 assert.deepEqual(big.day1.context,[]);
 assert.deepEqual(big.day1.labels,['emory_peak','lost_mine']);
 assert.equal(big.emory_peak.parent,'day1');
 assert.equal(big.emory_peak.markers.length,17);
 assert.deepEqual(big.emory_peak.active,['emory']);
 assert.equal(big.emory_peak.context.length,4);
 const expedition=await get('lewis_and_clark_expedition');
 assert.deepEqual(expedition.lewis_and_clark_expedition.markers,[]);
 assert.equal(expedition.preparation.context.length,10);
 assert.equal(expedition.divided_return.active.length,3);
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
