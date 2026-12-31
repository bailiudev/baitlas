import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const lewis='/lewis_and_clark_expedition/';
const bigBend='/202602_big_bend/';

test('stale HTML refreshes to the current deployment',async({page})=>{
  const html=await readFile(new URL('../dist/about/index.html',import.meta.url),'utf8');
  const version=html.match(/name="baitlas-build" content="([^"]+)"/)[1];
  await page.route('**/about/',route=>route.fulfill({contentType:'text/html',body:html.replaceAll(version,'old-build')}),{times:1});
  await page.goto('/about/#section-one');
  await expect(page).toHaveURL(new RegExp(`/about/\\?_v=${version}#section-one$`));
  await expect(page.locator('meta[name="baitlas-build"]')).toHaveAttribute('content',version);
  await expect(page.locator('.about-page h1')).toBeVisible();
});

test('brand assets resolve on root and nested pages',async({page})=>{
  for(const route of ['/',lewis]){
    await page.goto(route);
    const logo=page.locator('.site-header .brand img');
    await expect(logo).toHaveAttribute('alt','BAItlas');
    await expect(logo).toHaveAttribute('src',/resources\/icons\/logo-light\.svg\?v=/);
    await expect.poll(()=>logo.evaluate(img=>img.complete&&img.naturalWidth>0)).toBe(true);
    const assets=await page.evaluate(async()=>{
      const links=[...document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"],link[rel="manifest"]')];
      const manifestLink=document.querySelector('link[rel="manifest"]').href;
      const manifest=await (await fetch(manifestLink)).json();
      const assets=[...links.map(link=>link.href),...manifest.icons.map(icon=>new URL(icon.src,manifestLink).href)];
      return Promise.all(assets.map(async url=>({path:new URL(url).pathname,status:(await fetch(url)).status})));
    });
    expect(assets).toHaveLength(6);
    expect(assets.every(asset=>asset.path.startsWith('/resources/icons/')&&asset.status===200)).toBe(true);
    await expect(page.locator('.theme-toggle')).toHaveCount(0);
  }
});

test('logo and About text keep identical bounds across page types',async({page},info)=>{
  const sizes=info.project.name==='mobile'?[[390,844],[740,375]]:[[1440,900],[765,900]];
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});
    let reference;
    for(const route of [lewis,'/','/about/']){
      await page.goto(route);
      const geometry=await page.locator('.site-header').evaluate(async header=>{
        const logo=header.querySelector('.brand img');
        await logo.decode();
        const link=header.querySelector('.nav-link');
        const text=document.createRange();
        text.selectNodeContents(link);
        const bounds=node=>node.getBoundingClientRect().toJSON();
        return {logo:bounds(logo),link:bounds(link),text:bounds(text),font:getComputedStyle(link).fontSize};
      });
      reference??=geometry;
      expect(geometry,`${route} at ${width}×${height}`).toEqual(reference);
    }
  }
});

test('phone wordmark scales without crowding navigation',async({page},testInfo)=>{
  for(const route of ['/',lewis]){
    const widths=[];
    for(const [width,height] of [[320,568],[390,844],[667,375]]){
      await page.setViewportSize({width,height});
      await page.goto(route);
      if(route===lewis)await expect(page.locator('.project-canvas')).toBeVisible();
      const layout=await page.evaluate(()=>{
        const logo=document.querySelector('.site-header .brand img').getBoundingClientRect();
        const nav=document.querySelector('.site-header nav').getBoundingClientRect();
        return {logoWidth:logo.width,logoRight:logo.right,navLeft:nav.left,scrollWidth:document.documentElement.scrollWidth};
      });
      expect(layout.logoRight+8).toBeLessThanOrEqual(layout.navLeft);
      expect(layout.scrollWidth).toBeLessThanOrEqual(width);
      widths.push(layout.logoWidth);
      if(width===320)await page.screenshot({path:testInfo.outputPath(`${route==='/'?'home':'project'}-320.png`)});
    }
    expect(widths[1]).toBeGreaterThan(widths[0]);
  }
});

async function openCanvas(page,url=lewis){
  await page.goto(url);
  await expect(page.locator('.project-canvas')).toBeVisible();
  await expect(page.locator(url===lewis?'.page-label:is(.badge,.numbered):visible':'.page-label.route:visible').first()).toBeVisible();
}

// Both relief levels cover the same projected extent, independent of UI controls.
function reliefWidth(page){
  return page.locator('.leaflet-atlas-relief-pane img[src*="overview.webp"],.leaflet-atlas-relief-pane img[src*="detail.webp"]').last().evaluate(img=>img.getBoundingClientRect().width);
}

async function tapChapterGeometry(page,id){
  const anchor=page.locator(`[data-page-anchor="${id}"]`);
  await expect(anchor).toBeVisible();
  const point=await anchor.boundingBox();
  const x=point.x+point.width/2,y=point.y+point.height/2;
  if(test.info().project.name==='mobile')await page.touchscreen.tap(x,y);
  else await page.mouse.click(x,y);
}

test('project navigation floats over map and canvas surfaces stay translucent',async({page})=>{
  for(const [url,title] of [[lewis,'Lewis and Clark Expedition'],[bigBend,'Big Bend National Park (2026.02)']]){
    await openCanvas(page,url);
    await expect(page.locator('.note-title')).toHaveText(title);
    await expect(page.locator('.canvas-header')).toHaveCount(0);
    await expect(page.locator('.layer-menu,.canvas-legend,.map-disclaimer')).toHaveCount(0);
    await expect(page.locator('.leaflet-control-zoom > button:first-child')).toHaveAttribute('id','reset-map');
    await expect(page.locator('#reset-map svg')).toBeVisible();
    await expect(page.locator('.leaflet-control-zoom > a')).toHaveCount(2);
    const widths=await page.locator('.leaflet-control-zoom > *').evaluateAll(elements=>elements.map(el=>el.getBoundingClientRect().width));
    expect(Math.max(...widths)-Math.min(...widths)).toBeLessThan(2);
    if(url===lewis)await expect(page.locator('.leaflet-control-attribution')).toHaveCount(0);
    else {
      await expect(page.locator('.leaflet-control-attribution,.leaflet-control-scale')).toHaveCount(0);
      await expect(page.getByRole('button',{name:'Map credits',exact:true})).toBeVisible();
      await expect(page.locator('img[src*="maps/atlas/"]').first()).toBeVisible();
      await expect(page.locator('.map-labels .trail-anchor')).toHaveCount(3);
      await expect(page.locator('.map-labels .page-label.route span')).toHaveText([
        '16.7 mi · 3,241 ft','5.1 mi · 1,132 ft','2.5 mi · 427 ft'
      ]);
    }
    const styles=await page.evaluate(()=>{
      const alpha=selector=>{
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=1;
        const context=canvas.getContext('2d');
        context.fillStyle=getComputedStyle(document.querySelector(selector)).backgroundColor;
        context.fillRect(0,0,1,1);
        return context.getImageData(0,0,1,1).data[3]/255;
      };
      const label=document.querySelector('.page-label.route')?'.page-label.route':'.page-label:is(.badge,.numbered)';
      const labelStyle=getComputedStyle(document.querySelector(label));
      return {header:alpha('.site-header'),label:alpha(label),button:alpha('#reset-map'),note:alpha('.notes-section'),pointer:getComputedStyle(document.querySelector('.site-header')).pointerEvents,labelBlur:labelStyle.backdropFilter};
    });
    expect(styles.header).toBe(0);
    expect(styles.pointer).toBe('none');
    expect(styles.labelBlur).toBe('none');
    for(const name of ['label','button','note'])expect(styles[name]).toBeCloseTo(name==='label'?(url===bigBend?0:1):.6,2);
  }
  await page.getByRole('link',{name:'BAItlas home'}).click();
  await expect(page.locator('.directory-page')).toBeVisible();
});

test('Home opens the project directory and the shared navigation links to Home and About',async({page})=>{
  await page.goto('/');
  await expect(page.locator('.directory-section h2')).toHaveText(['History',"Bai's Journey: National Parks"]);
  await expect(page.locator('.directory-card')).toHaveCount(2);
  await expect(page.getByRole('navigation',{name:'Main navigation'}).getByRole('link')).toHaveText(['About']);
  await expect(page.locator('.directory-heading')).toHaveCount(0);
  await expect(page.locator('.site-footer')).toBeHidden();
  await page.locator('.directory-card[href="lewis_and_clark_expedition/"]').click();
  await expect(page).toHaveURL(lewis);
  await expect(page.locator('.note-title')).toHaveText('Lewis and Clark Expedition');
  await page.getByRole('link',{name:'BAItlas home'}).click();
  await expect(page).toHaveURL('/');
  await page.locator('.directory-card[href="202602_big_bend/"]').click();
  await expect(page).toHaveURL(bigBend);
  await expect(page.locator('.note-title')).toHaveText('Big Bend National Park (2026.02)');
  const logo=page.locator('.brand img');
  const projectWidth=await logo.evaluate(img=>img.getBoundingClientRect().width);
  await page.getByRole('link',{name:'About',exact:true}).click();
  await expect(page.locator('.about-page h1')).toContainText('Bai Liu');
  await expect(page.locator('.about-photo')).toBeVisible();
  await expect(page.locator('.about-sections h2')).toHaveText(['Background','On the Trail','How I Think & Live']);
  await expect(page.locator('footer')).toHaveCount(0);
  expect(await logo.evaluate(img=>img.getBoundingClientRect().width)).toBe(projectWidth);
  await page.getByRole('link',{name:'BAItlas home'}).click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('.directory-card')).toHaveCount(2);
  expect(await logo.evaluate(img=>img.getBoundingClientRect().width)).toBe(projectWidth);
});

test('legacy home links reach the new project routes while retired paths return 404',async({page,request})=>{
  await page.goto('/?page=read&project=lewis_and_clark_expedition#event=leave-clatsop');
  await expect(page).toHaveURL(`${lewis}#event=leave-clatsop`);
  await page.goto('/#lewis_and_clark_expedition/leave-clatsop');
  await expect(page).toHaveURL(`${lewis}#event=leave-clatsop`);
  await page.goto(bigBend+'#chapter=emory_peak');
  await expect(page).toHaveURL(bigBend+'emory_peak/');
  await expect(page.locator('.trail-profile')).toBeVisible();
  await page.goto('/?page=hike');
  await expect(page).toHaveURL('/');
  await expect(page.locator('.directory-card')).toHaveCount(2);
  for(const route of ['/big_bend/','/content/','/read/','/hike/',`/read${lewis}`,`/hike${bigBend}`]){
    expect((await request.get(route)).status()).toBe(404);
  }
});

test('homepage rows stay usable across viewport sizes',async({page},testInfo)=>{
  await page.goto('/');
  await expect(page.locator('.directory-card')).toHaveCount(2);
  await expect(page.locator('.directory-card').first()).toBeVisible();
  const viewport=page.viewportSize();
  await page.screenshot({path:testInfo.outputPath('home-light.png')});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
});

test('empty catalog keeps homepage navigation usable',async({page})=>{
  await page.route('**/resources/projects.json*',route=>route.fulfill({contentType:'application/json',body:'[]'}));
  await page.goto('/');
  await expect(page.locator('.directory-empty')).toBeVisible();
  await expect(page.getByRole('link',{name:'About',exact:true})).toBeVisible();
});

test('expedition badges open focused stages from the illustrated overview',async({page})=>{
  await openCanvas(page);
  const badges=page.locator('.page-label:is(.badge,.numbered)');
  await expect(badges).toHaveCount(9);
  await expect(badges.locator('.stage-number')).toHaveText(['1','2','3','4','5','6','7','8','9']);
  await expect(page.locator('.trip-note img')).toHaveCount(3);
  await expect(page.locator('.page-label:is(.badge,.numbered):visible')).toHaveCount(9);
  const offsets=await badges.evaluateAll(labels=>labels.map(label=>{
    const badge=label.getBoundingClientRect(),number=label.querySelector('.stage-number').getBoundingClientRect();
    return Math.abs(number.top+number.height/2-badge.top-badge.height/2);
  }));
  expect(Math.max(...offsets)).toBeLessThan(0.5);
  await expect(page.locator('.trip-note nav')).toHaveCount(0);
  const badge=page.locator('.page-label:is(.badge,.numbered):visible').first();
  expect(await badge.evaluate(el=>parseFloat(getComputedStyle(el.querySelector('small')).fontSize)<parseFloat(getComputedStyle(el).fontSize))).toBe(true);
  const href=await badge.getAttribute('href');
  await badge.click();
  await expect(page).toHaveURL(href);
  await expect(page.locator('.map-marker').first()).toBeVisible();
  await expect(page.locator('.project-note .page-period')).toBeVisible();
  await page.locator('.story-overview').click();
  await expect(page).toHaveURL(lewis);
  await page.locator('a.page-label:is(.badge,.numbered)[href$="/mandan/"]').click();
  await expect(page.locator('.note-title')).toHaveText('Fort Mandan');
  await expect(page.locator('.note-title')).toHaveAttribute('data-stage','3');
  await page.locator('.map-marker:has(.event-count)').first().click();
  const popup=page.locator('.marker-popup');
  await expect(popup).toBeVisible();
  const source=popup.locator('.photo-credit a[href*="commons.wikimedia.org"]');
  await expect(source).toBeHidden();
  // Measure the credit toggle after the preview has taken its final height.
  await popup.locator('.photo-open img').evaluate(image=>image.decode());
  const box=await popup.boundingBox();
  await popup.locator('.photo-credit summary').click();
  await expect(source).toBeVisible();
  expect(await popup.boundingBox()).toEqual(box);
  const creditUrl=await source.getAttribute('href');
  await page.keyboard.press('Escape');
  await expect(source).toBeHidden();
  await expect(popup).toBeVisible();
  await popup.locator('.photo-open').click();
  const viewer=page.locator('.photo-view');
  await viewer.locator('.photo-credit summary').click();
  await expect(viewer.locator('.photo-credit a').first()).toHaveAttribute('href',creditUrl);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  const title=await popup.locator('h2').innerText();
  await popup.locator('.marker-navigation button').nth(1).click();
  await expect(popup.locator('h2')).not.toHaveText(title);
  await expect(source).toBeHidden();
  await popup.locator('.photo-credit summary').click();
  await expect(source).toBeVisible();
  await expect(source).not.toHaveAttribute('href',creditUrl);
  await page.getByRole('button',{name:'Close marker'}).click();
  await expect(popup).toBeHidden();
});

test('mobile story defaults to one-third and the map refits to the available space',async({page},testInfo)=>{
  test.skip(testInfo.project.name!=='mobile','The three sheet sizes apply to the mobile layout');
  await openCanvas(page);
  const canvas=page.locator('.project-canvas');
  const sheet=page.locator('#map-notes');
  const heightRatio=async()=>(await sheet.boundingBox()).height/page.viewportSize().height;
  const opacity=()=>sheet.evaluate(el=>{
    const paint=document.createElement('canvas').getContext('2d');
    paint.fillStyle=getComputedStyle(el).backgroundColor;
    paint.fillRect(0,0,1,1);
    return paint.getImageData(0,0,1,1).data[3]/255;
  });
  await expect(canvas).toHaveAttribute('data-note','default');
  expect(await heightRatio()).toBeCloseTo(1/3,2);
  expect(await opacity()).toBeCloseTo(.6,2);
  await page.setViewportSize({width:667,height:375});
  await expect.poll(heightRatio).toBeCloseTo(1/3,2);
  await expect(page.locator('.page-label:is(.badge,.numbered):visible').first()).toBeVisible();
  const increase=page.locator('.note-expand');
  const decrease=page.locator('.note-collapse');
  await page.setViewportSize({width:390,height:844});
  await openCanvas(page,bigBend);
  await page.getByRole('link',{name:/Emory Peak Loop/}).tap();
  expect(await heightRatio()).toBeCloseTo(1/3,2);
  await expect(page.locator('.trip-note')).toContainText('Our first hike of the day was');
  const defaultScale=await reliefWidth(page);
  await decrease.tap();
  await expect.poll(()=>reliefWidth(page)).toBeGreaterThan(defaultScale*1.15);
  await increase.tap();
  await expect.poll(()=>reliefWidth(page)).toBeCloseTo(defaultScale,3);
});

test('Big Bend fits the entire park on load and reset',async({page},testInfo)=>{
  const {map,pages}=JSON.parse(await readFile(new URL('../dist/resources/projects/202602_big_bend/project.json',import.meta.url)));
  const [west,south,east,north]=map.terrain.bounds;
  const [[left,bottom],[right,top]]=pages['202602_big_bend'].bounds;
  const mercator=lat=>Math.asinh(Math.tan(lat*Math.PI/180));
  const x=lon=>(lon-west)/(east-west);
  const y=lat=>(mercator(north)-mercator(lat))/(mercator(north)-mercator(south));
  const relief=page.locator('img[src*="atlas/overview.webp"]');
  async function parkFits(){
    const image=await relief.boundingBox();
    const panel=await page.locator('#map-notes').boundingBox();
    const header=await page.locator('.site-header').boundingBox();
    const {width,height}=page.viewportSize();
    const side=await page.locator('.project-canvas').getAttribute('data-layout')==='side';
    return image.x+x(left)*image.width>=0 && image.x+x(right)*image.width<=(side?panel.x:width)
      && image.y+y(top)*image.height>=header.y+header.height && image.y+y(bottom)*image.height<=(side?height:panel.y);
  }
  await openCanvas(page,bigBend);
  await expect.poll(parkFits).toBe(true);
  await page.locator('.leaflet-control-zoom-in').click();
  await expect.poll(parkFits).toBe(false);
  await page.locator('#reset-map').click();
  await expect.poll(parkFits).toBe(true);
  if(testInfo.project.name==='mobile'){
    await page.setViewportSize({width:568,height:320});
    await expect.poll(parkFits).toBe(true);
  }
});

test('Big Bend fades in contours with zoom and clears them on reset',async({page},info)=>{
  test.skip(info.project.name!=='desktop','Fixed desktop zoom steps');
  await page.setViewportSize({width:1440,height:960});
  await openCanvas(page,bigBend);
  const contours=page.locator('.atlas-contours');
  await expect(contours).toHaveCount(0);
  const zoomIn=page.locator('.leaflet-control-zoom-in');
  await zoomIn.click();
  await expect(page.locator('.atlas-core[src*="detail.webp"]')).toBeVisible();
  await expect(contours).toHaveCount(0);
  for(const opacity of [.275,.85,1]){
    await zoomIn.click();
    await expect.poll(()=>contours.first().evaluate(img=>Number(getComputedStyle(img).opacity))).toBeCloseTo(opacity,3);
  }
  await page.locator('#reset-map').click();
  await expect(contours).toHaveCount(0);
});

test('Big Bend keeps context in the overview and loads trail relief on demand',async({page})=>{
  await openCanvas(page,bigBend);
  const wash=page.locator('.leaflet-atlas-river-pane svg');
  await expect(wash).toBeVisible();
  await expect(wash.locator('path').first()).toHaveAttribute('fill','#BCD2D8');
  const tiles=page.locator('.atlas-tile');
  await expect(tiles).toHaveCount(0);
  await expect(page.locator('.atlas-label.village [data-id="terlingua-label"]')).toContainText('Terlingua');
  for(const chapter of ['emory_peak','lost_mine','santa_elena_canyon']){
    await tapChapterGeometry(page,chapter);
    await expect(page).toHaveURL(bigBend+chapter+'/');
    await page.reload();
    await expect(page.locator('.trip-note img')).toHaveCount({emory_peak:5,lost_mine:1,santa_elena_canyon:2}[chapter]);
    await expect(tiles.first()).toBeVisible();
    const count=await tiles.count();
    expect(count).toBeLessThan(20);
    const terrain=page.locator('.leaflet-atlas-tiles-pane img');
    await expect(terrain).toHaveCount(count*3);
    await expect.poll(()=>terrain.evaluateAll(images=>images.every(img=>
      img.naturalWidth && getComputedStyle(img).visibility==='visible'
    ))).toBe(true);
    for(let i=0;i<count;i++){
      const box=await tiles.nth(i).boundingBox();
      expect(await page.locator('.atlas-facets').nth(i).boundingBox()).toEqual(box);
      expect(await page.locator('.leaflet-atlas-tiles-pane .atlas-contours').nth(i).boundingBox()).toEqual(box);
    }
    await expect(wash).toHaveCount(0);
    await expect(page.locator('.map-marker').first()).toBeVisible();
    await expect(page.locator('.photo-marker,.photo-gallery')).toHaveCount(0);
    await expect(page.locator('[data-close-card]')).toBeHidden();
    await page.getByRole('link',{name:'Back to overview'}).click();
    await expect(page).toHaveURL(bigBend);
    await expect(tiles).toHaveCount(0);
    await expect(wash).toBeVisible();
  }
});

// Local names yield to photos, and font metrics can change which ones fit.
async function checkLocalLabelClearance(page,{requireVisible=false}={}){
  const labels=page.locator('.atlas-label.village span:visible,.atlas-label.town span:visible,.atlas-label span[data-priority="3"]:visible');
  if(requireVisible)await expect(labels.first()).toBeVisible();
  await expect.poll(()=>labels.evaluateAll(nodes=>{
    const boxes=[...document.querySelectorAll('.map-marker')].map(dot=>dot.getBoundingClientRect());
    return nodes.filter(node=>{
      const a=node.getBoundingClientRect();
      return boxes.some(b=>a.right>b.left&&a.left<b.right&&a.bottom>b.top&&a.top<b.bottom);
    }).map(node=>node.dataset.id);
  })).toEqual([]);
}

test('Big Bend zoom keeps photo markers separated and restores the overview',async({page},testInfo)=>{
  await openCanvas(page,bigBend);
  const dots=page.locator('.map-marker');
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const names=()=>dots.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')).sort());
  const overview=await names();
  const geometry=()=>page.locator('.map-marker,.trail-anchor,.page-label.route,.page-label:is(.badge,.numbered),.atlas-label span').evaluateAll(nodes=>
    nodes.filter(n=>getComputedStyle(n).visibility==='visible').map(n=>{
      const {x,y,width,height}=n.getBoundingClientRect();
      return [n.getAttribute('aria-label')||n.innerText||n.dataset.pageAnchor,x,y,width,height];
    }).sort());
  if(testInfo.project.name==='desktop'){
    await expect(page.locator('.atlas-label .triangle')).toHaveCount(0);
    await expect(page.locator('[data-id="christmas-mountains-label"]')).toHaveJSProperty('textContent','CHRISTMAS\nMOUNTAINS');
    const village=page.locator('.atlas-label [data-id="terlingua-label"]');
    await expect(village).toHaveAttribute('data-priority','2');
    await expect(village).toHaveCSS('font-family',/Source Serif 4/);
    await checkLocalLabelClearance(page);
  }
  await page.evaluate(()=>document.fonts.ready);
  const original=await geometry();
  const layout=()=>dots.evaluateAll(nodes=>{
    const boxes=nodes.map(n=>n.getBoundingClientRect());
    const lines=nodes.flatMap(n=>[...n.querySelectorAll('line')]);
    return {
      gap:Math.min(...boxes.flatMap((a,i)=>boxes.slice(i+1).map(b=>Math.hypot(a.x-b.x,a.y-b.y)))),
      lengths:lines.map(line=>line.getTotalLength())
    };
  });
  const before=await layout();
  if(testInfo.project.name==='desktop')expect(overview.length).toBe(16);
  else expect(overview.length).toBe(9); // Larger labels leave nine clear stops at 390 × 844.
  expect(before.gap).toBeGreaterThan(23);
  expect(before.lengths).toHaveLength(overview.length);
  expect(Math.min(...before.lengths)).toBeGreaterThan(15.99);
  const trails=page.locator('.trail-leader');
  await expect(trails).toHaveCount(3);
  for(const length of await trails.evaluateAll(lines=>lines.map(l=>l.getTotalLength()))){
    expect(length).toBeGreaterThan(15.99);
    expect(length).toBeLessThanOrEqual(64.01);
  }
  expect(Math.max(...before.lengths)).toBeLessThanOrEqual(24.01);
  const scale=await reliefWidth(page);
  await page.locator('.leaflet-control-zoom-in').click();
  await expect.poll(()=>reliefWidth(page)).toBeGreaterThan(scale*1.5);
  await expect(page.locator('.leaflet-zoom-anim')).toHaveCount(0);
  // Seven western anchors leave the desktop viewport at this zoom.
  if(testInfo.project.name==='desktop'){
    await expect(dots).toHaveCount(9);
    await expect(page.locator('.atlas-label.peak .triangle').first()).toHaveCSS('color','rgb(131, 121, 105)');
    const summit=page.locator('.atlas-label.peak span[data-priority="3"]').filter({hasText:'Emory Peak'});
    const loop=page.locator('.page-label.route[data-page-id="emory_peak"]');
    await expect(summit).toBeVisible();
    await expect(summit.locator('small')).toHaveText(/^[\d,]+ ft$/);
    await expect(loop).toBeVisible();
    const a=await summit.boundingBox(),b=await loop.boundingBox();
    expect(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y).toBe(true);
    await checkLocalLabelClearance(page,{requireVisible:true});
    const ranch=page.locator('[data-id="sam-nail-ranch-label"]');
    await expect(ranch).toHaveAttribute('data-priority','2');
    expect(await ranch.evaluate(n=>getComputedStyle(n).visibility===getComputedStyle(n.previousElementSibling).visibility)).toBe(true);
  }
  else await expect.poll(()=>dots.count()).toBeGreaterThan(overview.length);
  expect(await dots.evaluateAll(nodes=>nodes.every(n=>{
    const r=n.getBoundingClientRect();
    return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;
  }))).toBe(true);
  const after=await layout();
  expect(after.gap).toBeGreaterThan(23);
  expect(after.lengths).toHaveLength(await dots.count());
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await expect(page.locator('.leaflet-pan-anim')).toHaveCount(0);
  expect(errors).toEqual([]);
  await page.screenshot({path:testInfo.outputPath('zoomed.png')});
  await page.locator('#reset-map').click();
  await expect.poll(names).toEqual(overview);
  await expect.poll(geometry).toEqual(original);
  await page.getByRole('button',{name:'Map credits',exact:true}).click();
  await expect(page.locator('#map-credits')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(geometry).toEqual(original);
});

test('only trail pages use responsive photo targets, including after rotation and zoom',async({page,isMobile})=>{
  for(const slug of ['','day1/','day2/']){
    await openCanvas(page,bigBend+slug);
    await expect(page.locator('.map-marker').first()).toBeVisible();
    await expect(page.locator('.map-marker img')).toHaveCount(0);
  }
  await page.goto(bigBend+'emory_peak/');
  const dots=page.locator('.map-marker');
  const first=dots.first(),photo=first.locator('img');
  const check=async diameter=>{
    await expect.poll(()=>dots.evaluateAll((nodes,d)=>{
      const boxes=nodes.map(n=>n.getBoundingClientRect());
      return boxes.length>0&&nodes.every((node,i)=>{
        const img=node.querySelector('img'),a=boxes[i];
        return img?.naturalWidth>0&&img.src.includes('/images/thumb_')&&
          Math.abs(img.getBoundingClientRect().width-d)<.05&&node.offsetWidth===44&&node.offsetHeight===44&&
          boxes.slice(i+1).every(b=>a.left>=b.right||a.right<=b.left||a.top>=b.bottom||a.bottom<=b.top);
      });
    },diameter)).toBe(true);
  };
  await page.setViewportSize({width:390,height:844});
  await check(32);
  await expect(photo).toHaveCSS('border-radius','50%');
  await expect(photo).toHaveCSS('border-top-width','2px');
  if(!isMobile){
    await first.hover();
    await expect(photo).toHaveCSS('border-top-color','rgb(53, 75, 64)');
    await page.mouse.move(0,0);
  }
  const title=(await first.getAttribute('aria-label')).slice(5);
  if(isMobile)await first.tap({position:{x:3,y:22}});
  else await first.click();
  await expect(page.locator('.marker-popup h2')).toHaveText(title);
  await expect(first).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Close marker'}).click();
  await page.mouse.move(0,0);
  await page.setViewportSize({width:844,height:390});
  await expect.poll(()=>page.locator('#map').evaluate(el=>el.clientWidth)).toBe(844);
  await check(32);
  await page.setViewportSize({width:768,height:1024});
  await check(34);
  const before=await reliefWidth(page);
  await page.locator('.leaflet-control-zoom-in').click();
  await expect.poll(()=>reliefWidth(page)).toBeGreaterThan(before*1.5);
  await check(34);
  await page.locator('#reset-map').click();
  await page.setViewportSize({width:1440,height:1100});
  await check(38);
});

test('Big Bend marker popups preserve the story on overview and trail pages',async({page},testInfo)=>{
  await openCanvas(page,bigBend);
  await expect(page.locator('.page-label.route')).toHaveCount(3);
  await expect(page.getByRole('link',{name:/Emory Peak Loop/})).toHaveAttribute('href',/\/202602_big_bend\/emory_peak\/$/);
  const dots=page.locator('.map-marker');
  const initial=await dots.count();
  expect(initial).toBeGreaterThan(0);
  expect(initial).toBeLessThanOrEqual(16);
  await expect(dots.locator('svg [fill-rule="evenodd"]')).toHaveCount(initial);
  await expect(page.locator('.trail-anchor circle,.map-marker circle')).toHaveCount(0);
  const glyph=dots.first().locator('path[fill-rule="evenodd"]');
  await expect(glyph).toHaveCSS('fill',/rgb\(191, 129, 114\)|rgb\(114, 145, 170\)/);
  await expect(glyph).toHaveCSS('stroke','rgb(255, 255, 255)');
  await expect(dots.first().locator('svg')).toHaveCSS('width','16px');
  const leader=dots.locator('line').first();
  await expect(leader).toHaveCSS('stroke-width','1px');
  await expect(leader).toHaveCSS('opacity','1');
  await expect(page.locator('.map-marker[title]')).toHaveCount(0);
  const colors=await dots.locator('svg').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('color').toLowerCase()));
  expect(colors).toEqual(expect.arrayContaining(['#bf8172','#7291aa']));
  await expect(page.locator('.trip-note img').first()).toHaveAttribute('src',/day2_07/);
  const checkLayout=async()=>{
    const bar=await page.locator('.note-toolbar').boundingBox();
    const content=await page.locator('.note-content').boundingBox();
    expect(bar.y+bar.height).toBeLessThanOrEqual(content.y+1);
    expect(content.width).toBeCloseTo(bar.width,0);
  };
  await checkLayout();
  await page.screenshot({path:testInfo.outputPath('bend.png')});
  const title=page.locator('.note-title');
  await expect(title).toHaveText('Big Bend National Park (2026.02)');
  await expect(page.locator('.trip-days')).toHaveCount(0);
  await expect(page.locator('.note-toolbar')).toHaveCSS('border-bottom-width','0px');
  await page.locator('.note-collapse').click();
  if(testInfo.project.name==='desktop'){
    const panel=await page.locator('#map-notes').boundingBox();
    const controls=await page.locator('.leaflet-control-zoom').boundingBox();
    expect(panel.x+panel.width).toBeLessThan(controls.x);
  }
  await page.screenshot({path:testInfo.outputPath('collapsed.png')});
  await page.locator('.note-expand').click();
  const entrance=page.getByRole('button',{name:'Open Maverick Junction'});
  if(testInfo.project.name==='mobile')await entrance.tap();
  else await entrance.click();
  await expect(page.locator('.leaflet-tooltip:visible')).toHaveCount(0);
  const popup=page.locator('.marker-popup');
  const close=popup.getByRole('button',{name:'Close marker'});
  await expect(popup.locator('h2')).toHaveText('Maverick Junction');
  await expect(popup.locator('.photo-open img')).toHaveAttribute('src',/day1_01/);
  await expect(popup).toContainText('entrance sign');
  await expect(page.locator('.trip-note')).toBeVisible();
  await expect(title).toHaveText('Big Bend National Park (2026.02)');
  await expect(page).toHaveURL(bigBend);
  await close.click();
  await page.locator('[data-page-id="emory_peak"]').first().click();
  await expect(title).toHaveText('Emory Peak via South Rim Trail and Boot Springs Trail');
  await expect(close).toBeHidden();
  for(const index of [0,1]){
    const dot=dots.nth(index);
    await dot.evaluate(el=>el.click());
    await expect(popup.locator('h2')).toHaveText((await dot.getAttribute('aria-label')).slice(5));
    await expect(popup.locator('.photo-open img')).toHaveAttribute('alt',await popup.locator('h2').innerText());
    await expect(page.locator('.map-marker.selected')).toHaveCount(1);
    await expect(page.locator('.trip-note')).toBeVisible();
  }
  await checkLayout();
  await page.screenshot({path:testInfo.outputPath('trail.png')});
  await expect(close).toBeVisible();
  await close.click();
  await expect(close).toBeHidden();
  await expect(title).toHaveText('Emory Peak via South Rim Trail and Boot Springs Trail');
  await expect(page).toHaveURL(bigBend+'emory_peak/');
  await dots.nth(1).click();
  await dots.nth(1).click();
  await expect(title).toHaveText('Emory Peak via South Rim Trail and Boot Springs Trail');
  await expect(page.locator('.map-marker.selected')).toHaveCount(0);
  await expect(page.locator('.trip-note')).toBeVisible();
});

test('Emory Peak Loop refits as the available map height changes',async({page})=>{

  await page.setViewportSize({width:1037,height:620});
  await openCanvas(page,bigBend);
  await page.getByRole('link',{name:/Emory Peak Loop/}).click();
  await expect(page.locator('.atlas-tile').first()).toBeVisible();
  const smallScale=await reliefWidth(page);

  await page.setViewportSize({width:1037,height:1160});
  await expect.poll(()=>reliefWidth(page)).toBeGreaterThan(smallScale*1.6);

  await page.setViewportSize({width:1037,height:620});
  await expect.poll(()=>reliefWidth(page)).toBeCloseTo(smallScale,3);
  await expect(page.locator('.trip-note')).toBeVisible();
});

test('expedition overview labels clear the story and one another after resize',async({page})=>{
  await openCanvas(page);
  for(const [width,height] of [[320,568],[568,320],[390,844],[844,390],[768,1024],[1440,1000]]){
    await page.setViewportSize({width,height});
    await expect.poll(()=>page.locator('.page-label:is(.badge,.numbered):visible,#map-notes').evaluateAll(nodes=>{
      const boxes=nodes.map(n=>n.getBoundingClientRect());
      return boxes.length===10&&boxes.every((a,i)=>boxes.slice(i+1).every(b=>
        a.bottom<=b.top||a.top>=b.bottom||a.right<=b.left||a.left>=b.right));
    })).toBe(true);
  }
});

test('route framing reserves the story panel and respects manual zoom until reset',async({page})=>{
  await openCanvas(page);
  await expect(page.locator('.page-label:is(.badge,.numbered):visible')).toHaveCount(9);
  await expect.poll(()=>page.evaluate(()=>{
    const rect=el=>el.getBoundingClientRect();
    const panel=rect(document.querySelector('#map-notes'));
    const width=document.querySelector('.project-canvas').dataset.layout==='side'?panel.left:innerWidth;
    const map=rect(document.querySelector('.atlas-core'));
    const project=lon=>map.left+(lon+129.375)*map.width/59.0625;
    const coast=project(-124.7),east=project(-75.15);
    const pins=document.querySelectorAll('.badge-leader circle');
    return coast>=0&&coast<width*.06&&east<width&&east>width*.9&&
      [...document.querySelectorAll('.page-label:is(.badge,.numbered)')].every((el,i)=>{
        const box=rect(el),anchor=rect(pins[i]);
        return i<6?box.bottom<anchor.top:box.top>anchor.bottom;
      });
  })).toBe(true);
  const initial=await reliefWidth(page);
  await page.locator('.leaflet-control-zoom-in').click();
  await expect.poll(()=>reliefWidth(page)).toBeGreaterThan(initial*1.95);
  await page.locator('.note-collapse').click();
  await expect(page.locator('.project-canvas')).toHaveAttribute('data-note','hidden');
  await expect.poll(()=>reliefWidth(page)).toBeGreaterThan(initial*1.95);
  await page.locator('#reset-map').click();
  await expect.poll(()=>reliefWidth(page)).toBeLessThan(initial*1.8);
  await expect(page.locator('.page-label:is(.badge,.numbered):visible')).toHaveCount(9);
});

test('atlas footer fits the map, keeps swatches outlined and opens source credits',async({page},testInfo)=>{
  await openCanvas(page,bigBend);
  const key=page.locator('#terrain-key');
  const toggle=page.getByRole('button',{name:'Map credits',exact:true});
  const credits=page.locator('#map-credits');
  const mobile=testInfo.project.name==='mobile';
  if(mobile){
    await expect(key).toBeHidden();
    await page.getByRole('button',{name:'Legend',exact:true}).click();
  }
  await expect(key).toBeVisible();
  await expect(key.locator('.terrain-item')).toHaveCount(5);
  await expect(key.locator('i').first()).toHaveCSS('border-top-color','rgb(255, 255, 255)');
  await expect(key).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  async function expectLegend(rowCount){
    await expect(key).toBeVisible();
    await expect.poll(()=>key.locator('.terrain-item').evaluateAll(items=>
      new Set(items.map(el=>el.offsetTop)).size)).toBe(rowCount);
    expect(await key.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();
    const bounds=await key.boundingBox();
    expect(bounds.x+bounds.width).toBeLessThanOrEqual((await toggle.boundingBox()).x);
  }
  await expectLegend(mobile?2:1);
  if(mobile){
    await page.getByRole('button',{name:'Collapse legend'}).click();
    await expect(key).toBeHidden();
  }else{
    // Wait for the responsive story to move before measuring the footer.
    const canvas=page.locator('.project-canvas');
    await page.setViewportSize({width:880,height:900});
    await expect(canvas).toHaveAttribute('data-layout','stack');
    await expectLegend(1);
    await page.setViewportSize({width:800,height:600});
    await expect(canvas).toHaveAttribute('data-layout','side');
    await expectLegend(2);
  }
  await toggle.click();
  await expect(credits).toBeVisible();
  for(const property of ['background-color','border-top','border-radius','box-shadow']){
    const value=await page.locator('#map-notes').evaluate((el,key)=>getComputedStyle(el).getPropertyValue(key),property);
    await expect(credits).toHaveCSS(property,value);
  }
  await expect(credits.locator('h2')).toHaveText(['Data sources','Copyright']);
  await expect(credits.locator('dt')).toHaveText(['Park boundary','Trails','Roads','River','Place names','Relief']);
  await expect(credits.locator('dd').last().locator('a')).toHaveText(['USGS 3DEP','Copernicus DEM GLO-30','Copernicus DEM GLO-90']);
  await expect(credits.locator('small')).toHaveCount(2);
  await expect(credits).toContainText('produced using Copernicus WorldDEM-90');
  await expect(credits).toContainText('produced using Copernicus WorldDEM-30');
  await expect(credits.locator('a')).toHaveCount(8);
  await page.keyboard.press('Escape');
  await expect(credits).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await page.getByRole('button',{name:'Close map credits'}).click();
  await expect(credits).toBeHidden();
  await page.goto(bigBend+'lost_mine/');
  await toggle.click();
  await expect(credits).toContainText('National Park Service');
});

test('map credits overlay the same labels and story photos keep their own credits',async({page,isMobile})=>{
  await openCanvas(page);
  await page.evaluate(()=>document.fonts.ready);
  const geometry=()=>page.locator('.page-label:is(.badge,.numbered):visible,.atlas-label span:visible,.atlas-core').evaluateAll(nodes=>
    nodes.map(node=>node.getBoundingClientRect().toJSON()));
  const original=await geometry();
  await page.locator('.credits-toggle').click();
  const credits=page.locator('#map-credits');
  await expect(credits).toBeVisible();
  await expect(credits).toContainText('Golbez');
  await expect(credits.getByRole('link',{name:'CC BY 2.5'})).toBeVisible();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(await geometry()).toEqual(original);
  await page.keyboard.press('Escape');
  await expect(credits).toBeHidden();
  expect(await geometry()).toEqual(original);
  if(isMobile)await page.locator('.note-expand').click();
  const photos=page.locator('.trip-note .story-photo');
  await expect(photos).toHaveCount(3);
  const authors=['Bob Wick','Roger Peterson','United States Coast Guard'];
  for(const [i,author] of authors.entries()){
    const photo=photos.nth(i);
    const toggle=photo.locator('summary');
    const credit=photo.locator('.photo-credit div');
    await expect(credit).toBeHidden();
    await toggle.scrollIntoViewIfNeeded();
    const before=await photo.boundingBox();
    await toggle.click();
    await expect(credit).toBeVisible();
    await expect(credit).toContainText(author);
    await expect(credit).toContainText('Public domain');
    await expect(credit.locator('a')).toHaveAttribute('href',/^https:\/\/commons\.wikimedia\.org\//);
    expect(await photo.boundingBox()).toEqual(before);
    await page.keyboard.press('Escape');
    await expect(credit).toBeHidden();
  }
  await photos.last().locator('.photo-open').click();
  const dialog=page.getByRole('dialog');
  await dialog.locator('summary').click();
  await expect(dialog.locator('.photo-credit div')).toContainText(authors[2]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.photo-credit div')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('Read projects can opt into credits without a terrain legend or notices',async({page})=>{
  await page.route('**/lewis_and_clark_expedition/project.json*',async route=>{
    const response=await route.fetch();
    const json=await response.json();
    json.map.sources=[{layer:'Route',title:'Archives',url:'https://www.archives.gov/'}];
    await route.fulfill({response,json});
  });
  await openCanvas(page);
  await page.getByRole('button',{name:'Map credits',exact:true}).click();
  const credits=page.locator('#map-credits');
  await expect(credits.getByRole('link',{name:'Archives'})).toBeVisible();
  await expect(credits.locator('h2')).toHaveText(['Data sources']);
  await expect(page.locator('.legend-open')).toHaveCount(0);
  await page.getByRole('button',{name:'Close map credits'}).click();
  await expect(credits).toBeHidden();
});

test('regional terrain covers the viewport through story, reset, rotation and zoom changes',async({page},testInfo)=>{
  const mobile=testInfo.project.name==='mobile';
  const sizes=mobile?[[390,844],[844,390],[320,660],[568,320],[360,840],[430,932]]
    :[[768,1024],[1024,768],[1440,900],[1920,1080],[2560,1080]];
  const covered=async()=>{
    await expect(page.locator('.leaflet-zoom-anim,.leaflet-pan-anim')).toHaveCount(0);
    await expect.poll(()=>page.evaluate(()=>{
      const images=[...document.querySelectorAll('.atlas-region,.atlas-core')];
      return images.some(img=>{
        const r=img.getBoundingClientRect();
        const margin=img.classList.contains('atlas-core')?.062:0;
        return img.naturalWidth>0 && r.left+margin*r.width<=1 && r.top+margin*r.height<=1 &&
          r.right-margin*r.width>=innerWidth-1 && r.bottom-margin*r.height>=innerHeight-1;
      });
    })).toBe(true);
  };
  await openCanvas(page,bigBend);
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});
    await page.locator('#reset-map').click();
    await covered();
    await page.locator('.note-collapse').click();
    await covered();
    await page.locator('#reset-map').click();
    await covered();
    await page.locator('.note-expand').click();
  }
  const zoomOut=page.locator('.leaflet-control-zoom-out');
  for(let i=0;i<8 && await zoomOut.getAttribute('aria-disabled')!=='true';i++){
    await zoomOut.click();
    await covered();
  }
  await expect(zoomOut).toHaveAttribute('aria-disabled','true');
  await page.mouse.move(120,160);
  await page.mouse.down();
  await page.mouse.move(350,400,{steps:10});
  await page.mouse.up();
  await covered();
  await page.locator('#reset-map').click();
  await covered();
});

test('Big Bend keeps primary names and hit areas clear on compact screens',async({page},testInfo)=>{
  test.skip(testInfo.project.name!=='mobile','Compact mobile layouts');
  await openCanvas(page,bigBend);
  for(const [width,height] of [[320,568],[360,800],[430,932],[667,375],[844,390]]){
    await page.setViewportSize({width,height});
    await expect.poll(()=>page.evaluate(()=>{
      const visible=selector=>[...document.querySelectorAll(selector)].filter(el=>
        el.getClientRects().length&&getComputedStyle(el).visibility==='visible');
      const buttons=visible('.page-label.route');
      if(buttons.length!==3||visible('.trail-anchor').length!==3)return false;
      if(visible('.page-label:is(.badge,.numbered)').length!==2)return false;
      const boxes=visible('.page-label.route,.trail-anchor,.map-marker,.page-label:is(.badge,.numbered),.atlas-label span').map(el=>el.getBoundingClientRect());
      const controls=visible('#map-notes,.leaflet-control-zoom,.legend-open,.terrain-item,.credits-toggle').map(el=>el.getBoundingClientRect());
      return boxes.every((a,i)=>a.left>=0&&a.top>=0&&a.right<=innerWidth&&a.bottom<=innerHeight&&
        [...boxes.slice(i+1),...controls].every(b=>a.right<=b.left||a.bottom<=b.top||a.left>=b.right||a.top>=b.bottom));
    })).toBe(true);
  }
});

test('a compact trail keeps its link and restores stats when space returns',async({page})=>{
  await page.setViewportSize({width:320,height:568});
  await openCanvas(page,bigBend);
  const trail=page.locator('.page-label.route[data-page-id="lost_mine"]');
  await expect(trail).toBeVisible();
  await expect(trail.locator('span')).toBeHidden();
  await page.setViewportSize({width:820,height:1180});
  await expect(trail.locator('span')).toBeVisible();
  await expect(trail.locator('span')).toHaveText('5.1 mi · 1,132 ft');
  await page.setViewportSize({width:320,height:568});
  await expect(trail.locator('span')).toBeHidden();
  await trail.click();
  await expect(page).toHaveURL(new RegExp(bigBend+'lost_mine/'));
});

test('the story and preview work before the map, originals require activation',async({page})=>{
  const requests=[];
  page.on('request',request=>requests.push(new URL(request.url()).pathname));
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route('**/basemap.geojson*',async route=>{await gate;await route.continue();});
  await page.goto(bigBend,{waitUntil:'commit'});
  const cover=page.locator('.trip-note img').first();
  await expect(cover).toBeVisible();
  await expect.poll(()=>cover.evaluate(img=>img.complete&&img.naturalWidth>0)).toBe(true);
  await expect(page.locator('.trip-note')).toContainText('national parks');
  await expect(page.locator('.leaflet-container')).toHaveCount(0);
  expect(requests.filter(url=>url.endsWith('.jpg')||url.endsWith('/projects.json'))).toEqual([]);
  expect(requests.filter(url=>url.includes('/previews/')).length).toBeGreaterThanOrEqual(1);
  await page.waitForFunction(()=>document.readyState!=='loading');
  await cover.click();
  const viewer=page.getByRole('dialog');
  await expect(viewer).toBeVisible();
  await expect(viewer.locator('img')).toHaveAttribute('src',/day2_07\.jpg\?v=/);
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  release();
  await expect(page.locator('.map-marker').first()).toBeVisible();
  await page.locator('.map-marker').first().evaluate(el=>el.click());
  await expect(page.locator('.trip-photo img').first()).toHaveAttribute('src',/\.webp\?v=/);
  expect(requests.filter(url=>url.endsWith('.jpg'))).toHaveLength(1);
});

test('a failed original keeps the preview and the article scroll position',async({page})=>{
  await page.route('**/*.jpg?*',route=>route.abort());
  await openCanvas(page,bigBend);
  const cover=page.locator('.trip-note img').first();
  const preview=await cover.evaluate(img=>img.currentSrc);
  const failed=page.waitForEvent('requestfailed',req=>req.url().includes('.jpg?'));
  await cover.click();
  await failed;
  const dialog=page.getByRole('dialog');
  await expect(dialog.locator('img')).toHaveAttribute('src',preview);
  await expect.poll(()=>dialog.locator('img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  const content=page.locator('.note-content');
  const position=await content.evaluate(el=>el.scrollTop);
  await dialog.getByRole('button',{name:'Close photo'}).click();
  await expect(dialog).toHaveCount(0);
  expect(await content.evaluate(el=>el.scrollTop)).toBe(position);
});

test('selecting and clearing a roadside photo leaves every icon and leader in place',async({page})=>{
  await openCanvas(page,bigBend);
  const dots=page.locator('.map-marker');
  const geometry=()=>page.locator('.map-marker,.trail-anchor,.trail-leader,.map-marker line,.page-label.route')
    .evaluateAll(nodes=>nodes.map(n=>{
      const {x,y,width,height}=n.getBoundingClientRect();
      return [n.getAttribute('aria-label'),x,y,width,height];
    }));
  // Inter can replace the fallback after the chapter labels first become visible.
  await page.evaluate(()=>document.fonts.ready);
  const before=await geometry();
  const count=await dots.count();
  expect(count).toBeGreaterThan(0);
  for(let i=0;i<count;i++){
    const dot=dots.nth(i);
    for(const pressed of ['true','false']){
      await dot.click();
      await expect(dot).toHaveAttribute('aria-pressed',pressed);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      expect(await geometry()).toEqual(before);
    }
  }
});

test('hiking map loads local typefaces and separates geographic and trip labels',async({page})=>{
  await openCanvas(page,bigBend);
  const geographic=page.locator('.atlas-label span:visible').first();
  const title=page.locator('.map-labels .page-label.route strong').first();
  const stats=page.locator('.map-labels .page-label.route span').first();
  await expect(geographic).toHaveCSS('font-family',/Source Serif 4/);
  await expect(geographic).toHaveCSS('color','rgb(131, 121, 105)');
  for(const label of [title,stats]){
    await expect(label).toHaveCSS('font-family',/^Inter/);
  }
  await expect(title).toHaveCSS('color','rgb(191, 129, 114)');
  await expect(stats).toHaveCSS('color','rgb(191, 129, 114)');
  await expect(title).toHaveCSS('font-weight','600');
  await expect(stats).toHaveCSS('font-weight','400');
  const loaded=await page.evaluate(async()=>{
    await document.fonts.ready;
    return [...document.fonts].filter(face=>face.status==='loaded')
      .map(face=>face.family.replaceAll('"','')+' '+face.weight);
  });
  expect(loaded).toEqual(expect.arrayContaining(['Source Serif 4 400','Inter 600','Inter 400']));
});

test('hiking Back clears trail and marker highlights until the next interaction',async({page,isMobile})=>{
  await openCanvas(page,bigBend);
  const trail=page.locator('.page-label.route[data-page-id="lost_mine"]');
  const marker=page.locator('.map-marker[aria-label="Open Maverick Junction"]');
  const day='rgb(191, 129, 114)',ink='rgb(53, 75, 64)';
  const activate=target=>isMobile?target.tap():target.click();
  await activate(marker);
  await expect(marker).toHaveAttribute('aria-pressed','true');
  await activate(trail);
  await expect(page).toHaveURL(bigBend+'lost_mine/');
  await page.goBack();
  await expect(page).toHaveURL(bigBend);
  await expect(trail.locator('strong')).toHaveCSS('color',day);
  await expect(page.locator('.trail-leader').nth(1)).toHaveCSS('stroke',day);
  await expect(marker.locator('path')).toHaveCSS('fill',day);
  if(!isMobile){
    await trail.hover();
    await expect(trail.locator('strong')).toHaveCSS('color',day);
    await expect(trail.locator('strong')).toHaveCSS('-webkit-text-stroke-width','4px');
    await page.mouse.move(0,0);
  }
  await activate(marker);
  await expect(marker.locator('path')).toHaveCSS('fill',ink);
  // Exercise a cached return even when the test browser disables bfcache.
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await expect(marker).toHaveAttribute('aria-pressed','false');
  await expect(marker.locator('line')).toHaveCSS('stroke',day);
  await expect(page.locator('.trip-note')).toBeVisible();
});

test('trail labels keep route colors while markers use hover ink without changing geometry',async({page})=>{
  await openCanvas(page,bigBend);
  const trail=page.locator('.page-label.route[data-page-id="lost_mine"]');
  const marker=page.locator('.map-marker[aria-label="Open Maverick Junction"]');
  const line=page.locator('.trail-leader').nth(1);
  const ink='rgb(53, 75, 64)',day='rgb(191, 129, 114)';
  await expect(trail.locator('strong')).toHaveCSS('-webkit-text-stroke-width','2px');
  await expect(trail.locator('span')).toHaveCSS('-webkit-text-stroke-width','1.5px');
  await expect(trail.locator('strong')).toHaveCSS('-webkit-text-stroke-color','rgb(255, 255, 255)');
  await expect(page.locator('.page-label.route[data-page-id="santa_elena_canyon"] strong')).toHaveCSS('color','rgb(114, 145, 170)');
  const before=await trail.boundingBox();
  for(const target of [trail,page.locator('.map-labels .leader-hit').nth(1)]){
    await target.hover();
    await expect(trail.locator('strong')).toHaveCSS('color',day);
    await expect(trail.locator('strong')).toHaveCSS('-webkit-text-stroke-width','4px');
    await expect(trail.locator('span')).toHaveCSS('color',day);
    await expect(trail).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(line).toHaveCSS('stroke',day);
    await expect(line).toHaveCSS('stroke-width','2px');
    expect(await trail.boundingBox()).toEqual(before);
    await page.mouse.move(0,0);
    await expect(line).toHaveCSS('stroke-width','1px');
  }
  // Axis-aligned SVG leaders have a zero-width or zero-height bounding box.
  // Move over the actual stroke, beyond the icon, even in those layouts.
  for(const target of [marker,marker.locator('.leader-hit')]){
    if(target===marker)await marker.hover();
    else{
      const {x,y}=await target.evaluate(line=>{
        const point=line.getPointAtLength(line.getTotalLength()*0.75);
        return new DOMPoint(point.x,point.y).matrixTransform(line.getScreenCTM()).toJSON();
      });
      await page.mouse.move(x,y);
    }
    await expect(marker.locator('path')).toHaveCSS('fill',ink);
    await expect(marker.locator('line')).toHaveCSS('stroke',ink);
    await expect(marker.locator('line')).toHaveCSS('stroke-width','1px');
    await expect(trail.locator('strong')).toHaveCSS('color',day);
    await page.mouse.move(0,0);
    await expect(marker.locator('line')).toHaveCSS('stroke',day);
  }
});

test('day labels use route colors, follow the overview and leave trail pages clear',async({page})=>{
  await openCanvas(page,bigBend);
  const labels=page.locator('.page-label:is(.badge,.numbered):visible');
  await expect(labels).toHaveText(['Day 1','Day 2']);
  await expect(labels.first()).toHaveCSS('background-color','rgb(191, 129, 114)');
  await expect(labels.last()).toHaveCSS('background-color','rgb(114, 145, 170)');
  await labels.first().hover();
  await expect(labels.first()).toHaveCSS('background-color','rgb(191, 129, 114)');
  await expect(labels.first()).toHaveCSS('box-shadow',/1.5px/);
  await page.mouse.down();
  await expect(labels.first()).toHaveCSS('background-color','rgb(191, 129, 114)');
  await expect(labels.first()).toHaveCSS('box-shadow',/1.5px/);
  await page.mouse.move(1,1);
  await page.mouse.up();
  await expect(labels.first()).toHaveCSS('box-shadow','none');
  await expect(labels.first()).toHaveCSS('background-color','rgb(191, 129, 114)');
  for(const [name,value] of Object.entries({
    color:'rgb(255, 255, 255)','font-weight':'600','line-height':'15px',
    'border-top':'1px solid rgb(255, 255, 255)','pointer-events':'auto'
  }))await expect(labels.first()).toHaveCSS(name,value);
  await page.locator('.note-collapse').click();
  await expect(labels).toHaveCount(2);
  await page.locator('[data-page-id="emory_peak"]').click();
  await expect(page.locator('.note-title')).toHaveText('Emory Peak via South Rim Trail and Boot Springs Trail');
  await expect(page.locator('.page-label:is(.badge,.numbered)')).toHaveCount(0);
});

test('atlas typography follows the canvas short edge through rotation and sheet changes',async({page})=>{
  await openCanvas(page,bigBend);
  const root=page.locator('.project-canvas');
  const sizes=()=>page.evaluate(()=>['.atlas-label.territory span','.atlas-label.range span','.atlas-label.village span',
    '.map-labels strong','.map-labels .page-label.route span','.page-label:is(.badge,.numbered)','.atlas-footer'].map(selector=>{
      const el=document.querySelector(selector);
      return el?Number.parseFloat(getComputedStyle(el).fontSize).toFixed(2):null;
    }));
  for(const [width,height,mode] of [[768,1024,'stack'],[1024,768,'side'],[1440,1100,'side']]){
    await page.setViewportSize({width,height});
    await expect(root).toHaveAttribute('data-layout',mode);
    const t=Math.min(1,(Math.min(width,height)-360)/720);
    const large=width===1440;
    const [title,stats,day]=large?[16,13,13]:[14,11.5,12];
    await expect.poll(sizes).toEqual([14+4*t,12+3*t,10+2*t,title,stats,day,11+t].map(n=>n.toFixed(2)));
    const badge=page.locator('.page-label:is(.badge,.numbered)').first();
    await expect(badge).toHaveCSS('padding',large?'3px 7px':'2.5px 6px');
    await expect(badge).toHaveCSS('border-radius',large?'7px':'6px');
    await expect(page.locator('.atlas-label.territory span').first()).toHaveCSS('text-transform','uppercase');
    await expect.poll(()=>page.locator('.atlas-label .locator').evaluateAll(nodes=>nodes.length>0&&nodes.every(n=>
      getComputedStyle(n).visibility===getComputedStyle(n.nextElementSibling).visibility))).toBe(true);
  }
  const river=page.locator('.atlas-label.river textPath');
  await expect(river).toBeVisible();
  await expect(river).toHaveText('RIO GRANDE');
  const before=await sizes();
  await page.locator('.note-collapse').click();
  await expect(root).toHaveAttribute('data-note','hidden');
  await expect.poll(sizes).toEqual(before);
});

test('overview keeps the four major geographic names on desktop and portrait phones',async({page},testInfo)=>{
  await openCanvas(page,bigBend);
  const sizes=testInfo.project.name==='mobile'?[[360,800],[390,844],[430,932]]:[[1440,1100],[1920,1080]];
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});
    await expect(page.locator('.atlas-label span[data-priority="1"]:visible')).toHaveCount(4);
    await expect(page.locator('.atlas-label.river textPath')).toBeVisible();
    if(width===1920)await checkLocalLabelClearance(page,{requireVisible:true});
  }
});

for(const [project,url] of [['Hike',bigBend],['Read',lewis]]){
  test(project+' controls follow the visible map through rotation and story changes',async({page},testInfo)=>{
    await openCanvas(page,url);
    const canvas=page.locator('.project-canvas');
    async function check(width,height,hidden=false){
      await expect(canvas).toHaveAttribute('data-note',hidden?'hidden':'default');
      await expect.poll(()=>canvas.evaluate((root,{width,height})=>{
        const rect=selector=>document.querySelector(selector).getBoundingClientRect();
        const zoom=rect('.leaflet-control-zoom'),story=rect('#map-notes');
        const side=root.dataset.layout==='side',shown=root.dataset.note!=='hidden';
        const top=side&&shown?story.top:rect('.site-header').bottom+8;
        const right=side&&shown?story.left:width;
        if(root.clientWidth!==width||root.clientHeight!==height)return false;
        if(zoom.top!==top||right-zoom.right!==16||zoom.width!==40)return false;
        if(side&&!shown&&story.right>zoom.left)return false;
        if(document.querySelector('.atlas-footer')){
          const credit=rect('.credits-toggle span');
          if(rect('.credits-toggle').bottom>(side?height:story.top))return false;
          if(rect('.atlas-footer').left!==16||credit.x+credit.width/2!==zoom.x+zoom.width/2)return false;
          if((side?height:story.top)-credit.bottom!==12)return false;
        }
        return true;
      },{width,height})).toBe(true);
    }
    const sizes=testInfo.project.name==='mobile'?[[390,844],[844,390],[568,320]]:[[1440,1100],[768,1024],[1024,768]];
    for(const [width,height] of sizes){
      await page.setViewportSize({width,height});
      await check(width,height);
      await page.locator('.note-collapse').click();
      await check(width,height,true);
      await page.locator('.note-expand').click();
      await check(width,height);
    }
  });
}

test('day links fit the daily journey and connect only its hikes',async({page},testInfo)=>{
  await openCanvas(page,bigBend);
  const fullWidth=await reliefWidth(page);
  const images=page.locator('.trip-note img');
  await expect(images).toHaveCount(3);
  await expect(images.nth(1)).toHaveAttribute('src',/day2_03/);
  await expect(images.last()).toHaveAttribute('src',/santa_elena_canyon_06/);
  for(const [day,title,trails,count,caption] of [
    [1,'Basin in the Middle',['emory_peak','lost_mine'],10,'A textbook example of a basin'],
    [2,'Canyon in the South',['santa_elena_canyon'],6,'That neat notch in the distance']
  ]){
    const url=bigBend+'day'+day+'/';
    const label=page.getByRole('link',{name:'Day '+day,exact:true});
    if(testInfo.project.name==='mobile')await label.tap();
    else await label.click();
    await expect(page).toHaveURL(url);
    await page.reload();
    await expect(page.locator('.note-title')).toHaveText('Day '+day+': '+title);
    await expect(images).toHaveCount(count);
    await expect(page.locator('.trip-note')).toContainText(caption);
    await expect(page.locator('.page-label:is(.badge,.numbered)')).toHaveCount(0);
    await expect(page.locator('.trail-anchor')).toHaveCount(trails.length);
    await expect.poll(()=>reliefWidth(page)).toBeGreaterThan(fullWidth);
    const fitted=await reliefWidth(page);
    await page.screenshot({path:testInfo.outputPath('day'+day+'.png')});
    await page.locator('.leaflet-control-zoom-in').click();
    await expect.poll(()=>reliefWidth(page)).toBeGreaterThan(fitted);
    await page.locator('#reset-map').click();
    await expect.poll(()=>reliefWidth(page)).toBeCloseTo(fitted,0);
    const dots=page.locator('.map-marker');
    await expect(dots.first()).toBeVisible();
    await dots.first().click();
    await expect(page.locator('.marker-popup .photo-open img').first()).toHaveAttribute('src',new RegExp('day'+day+'_'));
    await page.getByRole('button',{name:'Close marker'}).click();
    await expect(page.locator('.note-title')).toHaveText('Day '+day+': '+title);
    for(const trail of trails){
      await tapChapterGeometry(page,trail);
      await expect(page).toHaveURL(bigBend+trail+'/');
      await page.getByRole('link',{name:'Back to Day '+day}).click();
      await expect(page).toHaveURL(url);
    }
    await page.getByRole('link',{name:'Back to overview'}).click();
    await expect(page).toHaveURL(bigBend);
  }
});

test('compact marker popups leave their trigger clear and the hidden story closed',async({page})=>{
  await page.setViewportSize({width:320,height:568});
  await openCanvas(page,bigBend);
  const popup=page.locator('.marker-popup');
  const dots=page.locator('.map-marker');
  await expect(dots.first()).toBeVisible();
  for(const dot of await dots.all()){
    await dot.click();
    await expect(popup).toBeVisible();
    const m=await dot.boundingBox(),p=await popup.boundingBox();
    expect(p.y>=m.y+m.height||p.y+p.height<=m.y||p.x>=m.x+m.width||p.x+p.width<=m.x).toBe(true);
    await dot.click();
    await expect(popup).toBeHidden();
  }
  await page.locator('.note-collapse').click();
  await dots.first().click();
  await expect(popup).toBeVisible();
  await expect(page.locator('.note-content')).toBeHidden();
  await page.locator('#map').click({position:{x:5,y:90}});
  await expect(popup).toBeHidden();
  await expect(page.locator('.note-content')).toBeHidden();
});

test('individually placed photos without extras open without paging',async({page,isMobile})=>{
  await page.goto(bigBend+'emory_peak/');
  const popup=page.locator('.marker-popup');
  for(const number of ['10','11']){
    const dot=page.getByRole('button',{name:'Open Emory Peak · '+number,exact:true});
    if(isMobile)await dot.tap();
    else await dot.click();
    await expect(popup).toBeVisible();
    await expect(popup.locator('.marker-navigation')).toBeHidden();
    await expect(popup.locator('.photo-open img')).toHaveAttribute('src',new RegExp('emory_peak_'+number));
    await popup.getByRole('button',{name:'Close marker'}).click();
  }
});

test('Emory Peak exposes every hidden photo once through nearby thumbnails',async({page,isMobile})=>{
  await page.goto(bigBend+'emory_peak/');
  const dots=page.locator('.trail-thumbnail'),popup=page.locator('.marker-popup');
  await expect(dots.first()).toBeVisible();
  const seen=await dots.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label').slice(5)));
  const grouped=dots.filter({has:page.locator('.photo-count')});
  await expect(grouped.first()).toBeVisible();
  for(const dot of await grouped.all()){
    const extra=Number(await dot.locator('.photo-count').innerText());
    const title=(await dot.getAttribute('aria-label')).slice(5);
    if(isMobile)await dot.tap();
    else await dot.click();
    await expect(popup.locator('h2')).toHaveText(title);
    const choices=popup.locator('.marker-navigation button');
    await expect(choices).toHaveCount(extra+1);
    await expect(choices.first()).toHaveAttribute('aria-pressed','true');
    for(let i=extra;i>0;i--){
      // Photo dimensions can move the floating panel. Finish rendering
      // the preceding preview before targeting the next thumbnail.
      await popup.locator('.photo-open img').evaluate(image=>image.decode());
      const name=await choices.nth(i).getAttribute('aria-label');
      const choice=popup.locator('.marker-navigation').getByRole('button',{name,exact:true});
      if(isMobile)await choice.tap();
      else await choice.click();
      await expect(choice).toHaveAttribute('aria-pressed','true');
      await expect(popup.locator('h2')).toHaveText(name);
      await expect(popup.locator('.photo-open img')).toHaveAttribute('alt',name);
      seen.push(name);
    }
    await choices.first().click();
    await expect(popup.locator('h2')).toHaveText(title);
    await choices.first().press('End');
    await expect(choices.last()).toBeFocused();
    await choices.last().press('Enter');
    await expect(choices.last()).toHaveAttribute('aria-pressed','true');
    await popup.getByRole('button',{name:'Close marker'}).click();
  }
  expect(seen.sort()).toEqual(Array.from({length:17},(_,i)=>'Emory Peak · '+String(i+1).padStart(2,'0')));
});

test('photo overlays keep the story height and scroll position across screen sizes',async({page,isMobile})=>{
  const panel=page.locator('#map-notes'),popup=page.locator('.marker-popup');
  const dot=page.locator('.map-marker[aria-label="Open Maverick Junction"]');
  for(const [width,height] of [[1440,960],[820,1180],[390,844]]){
    await page.setViewportSize({width,height});
    await openCanvas(page,bigBend);
    await expect(dot).toBeVisible();
    const content=panel.locator('.note-content');
    const scroll=await content.evaluate(el=>{el.scrollTop=110;return el.scrollTop;});
    expect(scroll).toBeGreaterThan(0);
    const before=await panel.boundingBox();
    if(width===390)expect(before.height).toBeCloseTo(height/3,0);
    if(isMobile)await dot.tap();
    else await dot.click();
    await expect(popup.locator('time')).toHaveText('2026.02.21 07:08');
    await expect(popup.locator('time')).toHaveAttribute('datetime','2026-02-21T07:08:13.923-06:00');
    const box=await popup.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x+box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y+box.height).toBeLessThanOrEqual(height);
    expect(await panel.boundingBox()).toEqual(before);
    await popup.locator('.photo-open').click();
    await expect(page.locator('.photo-view')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.photo-view')).toHaveCount(0);
    await expect(popup).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popup).toBeHidden();
    expect(await content.evaluate(el=>el.scrollTop)).toBe(scroll);
  }
  await page.goto(bigBend+'emory_peak/');
  await expect(panel.locator('.profile-plot')).toBeVisible();
  await page.locator('.map-marker').first().click();
  await expect(popup).toBeVisible();
  await expect(panel.locator('.note-title')).toHaveText('Emory Peak via South Rim Trail and Boot Springs Trail');
  await page.getByRole('button',{name:'Close marker'}).click();
  for(const [width,height] of [[320,568],[667,375],[390,844]]){
    await page.setViewportSize({width,height});
    await expect.poll(()=>panel.evaluate(el=>el.clientWidth)).toBe(width-20);
    await expect(panel.locator('.profile-plot')).toBeVisible();
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  }
});

test('trail elevation follows distance on the map and returns to the start',async({page,isMobile})=>{
  const plot=page.locator('.profile-plot');
  const marker=page.locator('.profile-marker');
  const tip=page.locator('.profile-tip');
  for(const [slug,range,duration,startTime,endTime] of [
    ['emory_peak','2026.02.21 07:58~14:58','7h 00m','07:58','14:58'],
    ['lost_mine','2026.02.21 15:51~17:58','2h 07m','15:51','17:58'],
    ['santa_elena_canyon','2026.02.22 12:56~14:06','1h 10m','12:56','14:06']
  ]){
    await page.goto(bigBend+slug+'/');
    await expect(plot).toBeVisible();
    await expect(page.locator('.note-content .trail-profile time')).toHaveText(range);
    await expect(page.locator('.profile-stats')).toHaveCSS('margin-top','12px');
    await expect(page.locator('.trail-profile')).toHaveCSS('border-bottom-width','0px');
    await expect(page.locator('.profile-stats b').last()).toHaveText(duration);
    await expect(marker).toBeInViewport();
    await expect(tip).toBeHidden();
    await expect(page.locator('.leaflet-zoom-anim,.leaflet-pan-anim')).toHaveCount(0);
    const origin=await marker.boundingBox();
    const summary=await page.locator('.profile-stats').textContent();
    const {x,y,width}=await plot.boundingBox();
    const start=x+width*.2,end=x+width*.55;
    if(isMobile)await page.touchscreen.tap(start,y+40);
    else await page.mouse.move(start,y+40);
    await expect(marker).toBeInViewport();
    const first=await marker.boundingBox();
    if(isMobile){
      const session=await page.context().newCDPSession(page);
      for(const [type,px] of [['touchStart',start],['touchMove',end],['touchEnd',null]]){
        await session.send('Input.dispatchTouchEvent',{type,touchPoints:px?[{x:px,y:y+40}]:[]});
      }
      await session.detach();
    }else{
      await page.mouse.click(end,y+40);
      await page.mouse.move(10,10);
    }
    await expect(marker).toBeInViewport();
    expect(await marker.boundingBox()).not.toEqual(first);
    await expect(plot).toHaveAttribute('aria-valuetext',/mi · [\d,]+ ft · Grade [+-]?\d+%/);
    await expect(tip).toBeVisible();
    await expect(tip.locator('b').last()).toHaveText(/^[0-9]{2}:[0-9]{2}$/);
    if(isMobile)await page.touchscreen.tap(end,y+40);
    else await page.keyboard.press('Escape');
    await expect(tip).toBeHidden();
    expect(await marker.boundingBox()).toEqual(origin);
    await expect(page.locator('.profile-stats')).toHaveText(summary);
    await plot.press('End');
    await expect(tip.locator('b').last()).toHaveText(endTime);
    await plot.press('Home');
    await expect(tip.locator('b').last()).toHaveText(startTime);
  }
  for(const slug of ['','day1/','day2/']){
    await page.goto(bigBend+slug);
    await expect(page.locator('.project-canvas:not([data-pending])')).toBeVisible();
    await expect(plot).toHaveCount(0);
  }
});

test('info cards share title typography and keep trail times in the body',async({page,isMobile})=>{
  const typography=selector=>page.locator(selector).first().evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.fontFamily,style.fontSize,style.fontWeight,style.lineHeight];
  });
  const title='.note-toolbar > .note-title';
  await openCanvas(page,bigBend);
  const standard=await typography(title);
  for(const path of ['day1/','lost_mine/']){
    await page.goto(bigBend+path);
    await expect(page.locator('.project-canvas:not([data-pending])')).toBeVisible();
    expect(await typography(title)).toEqual(standard);
  }
  const time=page.locator('.note-content .trail-profile time');
  await expect(time).toHaveText('2026.02.21 15:51~17:58');
  await expect(page.locator('.note-toolbar time')).toHaveCount(0);
  await page.locator('.note-collapse').click();
  await expect(time).toBeHidden();
  await page.locator('.note-expand').click();
  await page.locator('.map-marker').first().click();
  await expect(time).toBeVisible();
  expect(await typography('.marker-popup h2')).toEqual(standard);
  expect(await typography(title)).toEqual(standard);
  await page.getByRole('button',{name:'Close marker'}).click();
  await expect(time).toBeVisible();
  await page.goto(lewis+'portage/');
  await page.locator('.map-marker').first().click();
  await expect(page.locator('.marker-popup h2')).toBeVisible();
  expect(await typography(title)).toEqual(standard);
  expect(await typography('.marker-popup h2')).toEqual(standard);
});

test('decorative world markers and responsive cover insets leave cards clickable',async({page},testInfo)=>{
  await page.goto('/');
  const map=page.locator('.world-map');
  await expect(map).toHaveAttribute('aria-hidden','true');
  await expect(map).toHaveCSS('pointer-events','none');
  await expect(map.locator('a')).toHaveCount(0);
  await expect(map.locator('.world-tile').first().locator('.world-point')).toHaveCount(2);
  const card=page.locator('.directory-card[data-project-id="202602_big_bend"]');
  await expect(card.locator('.directory-card-title')).toHaveText('#20 Big Bend');
  await expect(card.locator('.directory-card-meta')).toHaveText('2026.02');
  await expect(card.locator('.directory-cover')).toHaveAttribute('src',/emory_peak_06/);
  await card.focus();
  await expect(card).toHaveCSS('outline-color','rgb(56, 94, 89)');
  const inset=card.locator('.directory-inset');
  await expect(inset).toBeVisible();
  await card.blur();
  await inset.hover({force:true});
  await expect(card).toHaveCSS('outline-style','solid');
  await expect(card).toHaveCSS('outline-offset','4px');
  expect(await card.evaluate(link=>{
    const row=link.closest('.directory-row').getBoundingClientRect();
    const box=link.getBoundingClientRect();
    return Math.min(box.left-row.left,box.top-row.top,row.right-box.right,row.bottom-box.bottom);
  })).toBeGreaterThanOrEqual(6);
  await expect.poll(()=>page.locator('.directory-image img,.world-map img').evaluateAll(images=>
    images.every(img=>img.naturalWidth>0))).toBe(true);
  expect((await inset.boundingBox()).width).toBeCloseTo(Math.max(36,Math.min(54,(await card.boundingBox()).width*.18)),1);
  await expect(inset).toHaveCSS('border-radius','6px');
  await expect(inset).toHaveCSS('border','2px solid rgb(247, 245, 238)');
  await page.screenshot({path:testInfo.outputPath('hover.png'),fullPage:true});
  await page.locator('.directory-card').first().hover();
  await page.mouse.move(0,0);
  await page.screenshot({path:testInfo.outputPath('directory.png'),fullPage:true});
  for(const [id,url] of [['202602_big_bend',bigBend],['lewis_and_clark_expedition',lewis]]){
    await page.locator(`.directory-card[href="${id}/"]`).click();
    await expect(page).toHaveURL(url);
    await page.goto('/');
  }
});

test('the map drifts at 10px/s and dates align across responsive rows',async({page})=>{
  await page.route('**/resources/directory.json*',route=>route.fulfill({json:{}}));
  await page.route('**/resources/projects.json*',async route=>{
    const [park,history]=await (await route.fetch()).json();
    const extra=Array.from({length:12},(_,i)=>({...park,id:'sample-'+i}));
    await route.fulfill({json:[history,park,...extra]});
  });
  await page.goto('/');
  const track=page.locator('.world-track');
  await expect(track).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  for(const [width,height,cardWidth] of [[390,844,160.91],[844,390,224.4],[768,1024,216.8],[1440,900,284],[3440,1440,340]]){
    await page.setViewportSize({width,height});
    await expect(track).toHaveCSS('animation-duration',height/5+'s');
    expect(await track.evaluate(el=>el.offsetWidth)).toBe(2*height);
    const row=page.locator('.directory-row');
    const boxes=await row.locator('.directory-card').evaluateAll(cards=>cards.map(card=>{
      const {left,width}=card.getBoundingClientRect();
      const title=card.querySelector('.directory-card-title');
      const lines=title.getBoundingClientRect().height/parseFloat(getComputedStyle(title).lineHeight);
      return {left,width,lines,date:card.querySelector('.directory-card-meta').getBoundingClientRect().top};
    }));
    expect(boxes[0].width).toBeCloseTo(cardWidth,1);
    expect(boxes[0].lines).toBeCloseTo(2,2);
    expect(boxes[0].date).toBe(boxes[1].date);
    if(width===390)expect((width-boxes[2].left)/boxes[2].width).toBeCloseTo(.2,3);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(track).toHaveCSS('animation-name','none');
});

test('Emory Peak keeps surviving photo buttons attached when a mobile group changes',async({page,isMobile})=>{
  test.skip(!isMobile,'Touch layout');
  await page.goto(bigBend+'emory_peak/');
  await page.getByRole('button',{name:'Open Emory Peak · 05',exact:true}).tap();
  const nav=page.locator('.marker-navigation');
  const choice=n=>nav.getByRole('button',{name:'Emory Peak · '+n,exact:true});
  await choice('06').tap();
  await expect(choice('06')).toHaveAttribute('aria-pressed','true');
  const target=await choice('16').elementHandle();
  const size=await nav.locator('button').count();
  await page.setViewportSize({width:390,height:640});
  await expect.poll(()=>nav.locator('button').count()).not.toBe(size);
  await expect(choice('06')).toHaveAttribute('aria-pressed','true');
  expect(await target.evaluate(button=>button.isConnected)).toBe(true);
  await target.tap();
  await expect(page.locator('.marker-popup h2')).toHaveText('Emory Peak · 16');
});

test('each expedition stage exposes all its events and loads local detail on zoom',async({page})=>{
  const {pages,markers}=JSON.parse(await readFile(new URL('../dist/resources/projects/lewis_and_clark_expedition/project.json',import.meta.url)));
  for(const id of pages.lewis_and_clark_expedition.labels){
    const stage=pages[id];
    await page.goto(lewis+id+'/');
    const events=Object.values(markers).filter(m=>stage.lines.includes(m.line));
    await expect(page.locator('.note-title')).toHaveText(stage.title);
    await expect.poll(()=>page.locator('.map-marker').evaluateAll(nodes=>
      nodes.reduce((sum,node)=>sum+Number(node.querySelector('.event-count')?.textContent??1),0)
    )).toBe(events.length);
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(lewis+'mandan/');
  await expect(page.locator('.map-marker').first()).toBeVisible();
  const zoom=page.locator('.leaflet-control-zoom-in');
  for(let i=0;i<3;i++){
    const width=await reliefWidth(page);
    await zoom.click();
    await expect.poll(()=>reliefWidth(page)).toBeGreaterThan(width*1.9);
    await expect(page.locator('.leaflet-zoom-anim')).toHaveCount(0);
  }
  await expect.poll(()=>page.locator('.atlas-tile').evaluateAll(images=>
    images.some(img=>img.naturalWidth===256&&img.src.includes('/tiles/9-'))
  )).toBe(true);
  await page.locator('#reset-map').click();
  await expect(page.locator('.atlas-tile')).toHaveCount(0);
});

test('one dated badge selects the three return routes and keeps old stage links usable',async({page,isMobile})=>{
  await openCanvas(page);
  const badge=page.locator('.page-label:is(.badge,.numbered)[href$="/divided_return/"]');
  await expect(badge).toBeVisible();
  await expect(badge.locator('small')).toHaveText('1806.07 ~ 1806.08');
  await expect(page.locator('.badge-leader')).toHaveCount(9);
  await expect.poll(async()=>await page.locator('.badge-leader circle:visible').count()).toBe(await page.locator('.page-label:is(.badge,.numbered):visible').count());
  if(!isMobile){
    await badge.hover();
    await expect(page.locator('.badge-leader.highlighted')).toHaveCount(1);
    await expect(badge).toHaveClass(/highlighted/);
    await expect(badge).toHaveCSS('box-shadow',/1.5px/);
  }
  await badge.click();
  await expect(page).toHaveURL(lewis+'divided_return/');
  for(const id of ['marias','yellowstone','ordway']){
    await page.goto(lewis+id+'/');
    await expect(page).toHaveURL(lewis+'divided_return/');
    await expect(page.locator('.note-title')).toHaveText('The Divided Return');
  }
});

test('Big Bend labels emphasize their routes and restore the other day on exit',async({page})=>{
  await openCanvas(page,bigBend);
  // Inspect actual Leaflet canvas strokes, including routes without a DOM path.
  await page.evaluate(()=>{
    const stroke=CanvasRenderingContext2D.prototype.stroke;
    window.routeInk={};
    CanvasRenderingContext2D.prototype.stroke=function(...args){
      window.routeInk[this.strokeStyle]={opacity:this.globalAlpha,width:this.lineWidth};
      return stroke.apply(this,args);
    };
  });
  const blue=()=>page.evaluate(()=>window.routeInk['#7291aa']?.opacity);
  const redWidth=()=>page.evaluate(()=>window.routeInk['#bf8172']?.width);
  const day=page.locator('.page-label:is(.badge,.numbered)').first();
  const trail=page.locator('[data-page-id="emory_peak"]');
  await day.hover();
  await expect(day).toHaveClass(/highlighted/);
  await expect.poll(blue).toBeCloseTo(.45);
  await page.mouse.move(0,0);
  await expect.poll(blue).toBe(1);
  const normal=await redWidth();
  await trail.focus();
  await expect.poll(blue).toBeCloseTo(.45);
  await expect.poll(redWidth).toBeGreaterThan(normal);
  expect(await page.evaluate(()=>window.routeInk['#354b40'])).toBeUndefined();
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await expect.poll(blue).toBe(1);
  await expect.poll(redWidth).toBe(normal);
  await expect(trail).not.toHaveClass(/highlighted/);
});

test('branch names stay on the Divided Return map',async({page})=>{
  await openCanvas(page);
  const names=page.locator('.atlas-label span').filter({hasText:/^(lewis|clark|ordway)$/i});
  await expect(names).toHaveCount(0);
  await page.goto(lewis+'divided_return/');
  await expect(names).toHaveCount(3);
});
