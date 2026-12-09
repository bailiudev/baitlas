import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const lewis='/lewis_and_clark_expedition/';
const bigBend='/big_bend/';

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
    await expect.poll(()=>logo.evaluate(img=>img.complete&&img.naturalWidth>0)).toBe(true);
    const assets=await page.evaluate(async()=>{
      const links=[...document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"],link[rel="manifest"]')];
      return Promise.all(links.map(async link=>({type:link.rel,status:(await fetch(link.href)).status})));
    });
    expect(assets).toHaveLength(4);
    expect(assets.every(asset=>asset.status===200)).toBe(true);
    await page.getByRole('button',{name:'Turn lights off'}).click();
    await expect(logo).toHaveAttribute('src',/\/logo-dark\.svg\?v=/);
    await expect.poll(()=>logo.evaluate(img=>img.complete&&img.naturalWidth>0)).toBe(true);
    await page.getByRole('button',{name:'Turn lights on'}).click();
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
  await expect(page.locator('.map-label-button:visible').first()).toBeVisible();
}

function pixelsPerMeter(page){
  return page.locator('.leaflet-control-scale-line').evaluate(line=>{
    const [amount,unit]=line.textContent.trim().split(' ');
    return line.getBoundingClientRect().width/(Number(amount)*(unit==='km'?1000:1));
  });
}

async function tapChapterGeometry(page,id){
  const anchor=page.locator(`[data-chapter-anchor="${id}"]`);
  await expect(anchor).toBeVisible();
  const point=await anchor.boundingBox();
  const x=point.x+point.width/2,y=point.y+point.height/2;
  if(test.info().project.name==='mobile')await page.touchscreen.tap(x,y);
  else await page.mouse.click(x,y);
}

test('project navigation floats over map and canvas surfaces stay translucent',async({page})=>{
  for(const [url,title] of [[lewis,'Lewis & Clark Expedition'],[bigBend,'Big Bend']]){
    await openCanvas(page,url);
    await expect(page.locator('.canvas-header h1')).toHaveText(title);
    await expect(page.locator('.canvas-header .back-link,.canvas-header .project-heading span')).toHaveCount(0);
    await expect(page.locator('.layer-menu,.canvas-legend,.map-disclaimer')).toHaveCount(0);
    await expect(page.locator('.leaflet-control-zoom > button:first-child')).toHaveAttribute('id','reset-map');
    await expect(page.locator('#reset-map svg')).toBeVisible();
    await expect(page.locator('.leaflet-control-zoom > a')).toHaveCount(2);
    const widths=await page.locator('.leaflet-control-zoom > *').evaluateAll(elements=>elements.map(el=>el.getBoundingClientRect().width));
    expect(Math.max(...widths)-Math.min(...widths)).toBeLessThan(2);
    if(url===lewis)await expect(page.locator('.leaflet-control-attribution')).toHaveCount(0);
    else await expect(page.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap contributors');
    const styles=await page.evaluate(()=>{
      const alpha=selector=>{
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=1;
        const context=canvas.getContext('2d');
        context.fillStyle=getComputedStyle(document.querySelector(selector)).backgroundColor;
        context.fillRect(0,0,1,1);
        return context.getImageData(0,0,1,1).data[3]/255;
      };
      const titleStyle=getComputedStyle(document.querySelector('.canvas-header'));
      const labelStyle=getComputedStyle(document.querySelector('.map-label-button'));
      return {header:alpha('.site-header'),title:alpha('.canvas-header'),label:alpha('.map-label-button'),button:alpha('#reset-map'),note:alpha('.notes-section'),pointer:getComputedStyle(document.querySelector('.site-header')).pointerEvents,titleBorder:titleStyle.borderTopWidth,titleShadow:titleStyle.boxShadow,labelBlur:labelStyle.backdropFilter};
    });
    expect(styles.header).toBe(0);
    expect(styles.pointer).toBe('none');
    expect(styles.title).toBe(0);
    expect(styles.titleBorder).toBe('0px');
    expect(styles.titleShadow).toBe('none');
    expect(styles.labelBlur).toBe('none');
    for(const name of ['label','button','note'])expect(styles[name]).toBeCloseTo(.6,2);
  }
  await page.getByRole('link',{name:'BAItlas home'}).click();
  await expect(page.locator('.home-map-shell')).toBeVisible();
});

test('Home and Content link to flat project routes and About opens separately',async({page})=>{
  await page.goto('/');
  await expect(page.locator('.home-map-shell')).toBeVisible();
  await expect(page.locator('.home-project-tooltip .home-project-link')).toHaveCount(2);
  await expect(page.locator('.home-project-link[href="lewis_and_clark_expedition/"]')).toHaveCount(1);
  await expect(page.locator('.home-project-link[href="big_bend/"]')).toHaveCount(1);
  await expect(page.locator('.leaflet-control-zoom,.home-map-credit,.home-tour-bar')).toHaveCount(0);
  expect(await page.locator('#home-map').evaluate(el=>el.getBoundingClientRect().height)).toBe(page.viewportSize().height);
  await page.getByRole('link',{name:'Content',exact:true}).click();
  await expect(page.locator('.directory-section h2')).toHaveText(['History',"Bai's Journey: National Parks"]);
  await expect(page.locator('.directory-card')).toHaveCount(2);
  await expect(page.locator('.directory-heading')).toHaveCount(0);
  await expect(page.locator('.site-footer')).toBeHidden();
  await page.locator('.directory-card[href="lewis_and_clark_expedition/"]').click();
  await expect(page).toHaveURL(lewis);
  await expect(page.locator('.project-heading h1')).toHaveText('Lewis & Clark Expedition');
  await page.getByRole('link',{name:'Content',exact:true}).click();
  await page.locator('.directory-card[href="big_bend/"]').click();
  await expect(page).toHaveURL(bigBend);
  await expect(page.locator('.project-heading h1')).toHaveText('Big Bend');
  await page.getByRole('link',{name:'About',exact:true}).click();
  await expect(page.locator('.about-page h1')).toBeVisible();
});

test('legacy home links reach the new project routes while retired paths return 404',async({page,request})=>{
  await page.goto('/?page=read&project=lewis_and_clark_expedition#event=leave-clatsop');
  await expect(page).toHaveURL(`${lewis}#event=leave-clatsop`);
  await page.goto('/#lewis_and_clark_expedition/leave-clatsop');
  await expect(page).toHaveURL(`${lewis}#event=leave-clatsop`);
  for(const route of ['/read/','/hike/',`/read${lewis}`,`/hike${bigBend}`]){
    expect((await request.get(route)).status()).toBe(404);
  }
});

test('home and Content stay usable across themes and viewport sizes',async({page},testInfo)=>{
  await page.goto('/');
  await expect(page.locator('.home-project-link')).toHaveCount(2);
  await expect(page.locator('.home-project-link').first()).toBeVisible();
  const viewport=page.viewportSize();
  await page.screenshot({path:testInfo.outputPath('home-light.png')});
  await page.getByRole('button',{name:'Turn lights off'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.screenshot({path:testInfo.outputPath('home-dark.png')});
  expect(await page.evaluate(()=>({scroll:document.documentElement.scrollHeight,view:innerHeight,width:document.documentElement.scrollWidth,inner:innerWidth}))).toMatchObject({view:viewport.height,inner:viewport.width});
  await page.getByRole('link',{name:'Content',exact:true}).click();
  await expect(page.locator('.directory-section')).toHaveCount(2);
  await expect(page.locator('.directory-card')).toHaveCount(2);
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.screenshot({path:testInfo.outputPath('content-dark.png')});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  await page.getByRole('button',{name:'Turn lights on'}).click();
  await page.screenshot({path:testInfo.outputPath('content-light.png')});
});

test('world map moves continuously after pointer interaction and with reduced motion enabled',async({page})=>{
  await page.goto('/');
  const pane=page.locator('.leaflet-map-pane');
  const position=()=>pane.evaluate(el=>new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);
  const before=await position();
  await expect.poll(position,{timeout:7000}).toBeLessThan(before-35);
  await page.locator('#home-map').dispatchEvent('pointerdown');
  const after=await position();
  await expect.poll(position,{timeout:7000}).toBeLessThan(after-35);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.reload();
  const reducedStart=await position();
  await expect.poll(position,{timeout:7000}).toBeLessThan(reducedStart-35);
});

test('project theme changes map colors without losing the selected moment',async({page},testInfo)=>{
  await openCanvas(page,`${lewis}#event=great-falls`);
  await page.getByRole('button',{name:'Turn lights off'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(page.locator('[data-place="great-falls"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#map')).toHaveCSS('background-color','rgb(23, 46, 52)');
  await page.screenshot({path:testInfo.outputPath('project-dark.png')});
  await page.getByRole('button',{name:'Turn lights on'}).click();
  await expect(page.locator('#map')).toHaveCSS('background-color','rgb(220, 232, 230)');
});

test('empty catalog and missing home map data keep navigation usable',async({page})=>{
  await page.route('**/resources/projects.json*',route=>route.fulfill({contentType:'application/json',body:'[]'}));
  await page.route('**/resources/home-basemap.geojson*',route=>route.abort());
  await page.goto('/');
  await expect(page.locator('.home-map-shell')).toBeVisible();
  await expect(page.locator('.home-project-marker')).toHaveCount(0);
  await page.getByRole('link',{name:'Content',exact:true}).click();
  await expect(page.locator('.directory-empty')).toBeVisible();
  await expect(page.getByRole('link',{name:'About',exact:true})).toBeVisible();
});

test('overview shows dated chapter labels and restores the full story',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await openCanvas(page);
  await expect(page.locator('.map-label-button')).toHaveCount(3);
  await expect(page.locator('.map-label-button').filter({hasText:'Up the Missouri'})).toContainText('May–Nov 1804');
  await expect(page.locator('.map-label-button[data-place],.timeline-panel')).toHaveCount(0);
  await tapChapterGeometry(page,'missouri');
  await expect(page).toHaveURL(/#chapter=missouri$/);
  await page.getByRole('link',{name:'Back to overview'}).click();
  await page.getByRole('button',{name:/Toward the divide/}).click();
  await expect(page).toHaveURL(/#chapter=upper-missouri$/);
  await expect(page.locator('.chapter-note h2')).toHaveText('Toward the divide');
  await expect(page.locator('.notes-copy,.references')).toHaveCount(2);
  await expect(page.locator('.notes-copy')).toBeHidden();
  await expect(page.locator('.references')).toBeHidden();
  await expect(page.locator('#reset-map')).toBeVisible();
  await expect(page.locator('.leaflet-control-zoom > a')).toHaveCount(2);
  await expect(page.locator('.canvas-header a,.canvas-header button')).toHaveCount(0);
  await expect(page.locator('.map-label-button')).toHaveCount(3);
  const greatFalls=page.locator('[data-place="great-falls"]');
  await expect(greatFalls).toContainText('Jun 13, 1805');
  await greatFalls.click();
  await expect(greatFalls).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Return to project overview'}).click();
  await expect(page).toHaveURL(lewis);
  await expect(page.getByRole('button',{name:'Fit complete project map'})).toBeVisible();
  await expect(greatFalls).toHaveCount(0);
  await expect(page.getByRole('button',{name:/Toward the divide/})).toBeFocused();
  await expect(page.getByRole('heading',{name:'References',exact:true})).toHaveCount(1);
  await expect(page.getByRole('heading',{name:'References',exact:true})).toBeVisible();
  const references=await page.locator('.references ol a').evaluateAll(links=>links.map(link=>link.href));
  expect(new Set(references).size).toBe(references.length);
  await page.getByText('Key dates',{exact:true}).click();
  await expect(page.locator('.key-dates time')).toHaveCount(11);
  await page.getByRole('button',{name:/Home to St. Louis/}).click();
  await expect(page).toHaveURL(/#event=st-louis$/);
  await expect(page.locator('.story-place h2')).toHaveText('St. Louis');
  await expect(page.locator('.story-place')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Missouri events stack under the intro and markers track independent expansions',async({page},testInfo)=>{
  test.skip(testInfo.project.name!=='desktop','The event stack is shown in the desktop layout');
  await openCanvas(page);
  await page.getByRole('button',{name:/Up the Missouri/}).click();
  const introduction=page.locator('.chapter-summary');
  const original=await introduction.textContent();
  const camp=page.locator('[data-place="camp-dubois"]');
  const floyd=page.locator('[data-place="floyd"]');
  const fort=page.locator('[data-place="fort-mandan"]');
  const entries=page.locator('.chapter-event');
  await expect(entries.locator('summary time')).toHaveText(['May 14, 1804','Aug 20, 1804','Nov 2, 1804']);
  await expect(page.locator('.chapter-events a')).toHaveCount(0);
  await expect(page.locator('.chapter-event[open]')).toHaveCount(0);
  await camp.click();
  await expect(page.locator('.chapter-event[data-entry="camp-dubois"]')).toHaveJSProperty('open',true);
  await expect(camp).toHaveAttribute('aria-pressed','true');
  await expect(camp).toHaveCSS('background-color','rgba(174, 103, 70, 0.6)');
  await expect(floyd).toHaveAttribute('aria-pressed','false');
  await page.locator('.chapter-event[data-entry="floyd"] summary').press('Enter');
  await expect(page.locator('.chapter-event[open]')).toHaveCount(2);
  await expect(floyd).toHaveAttribute('aria-pressed','true');
  await expect(fort).toHaveAttribute('aria-pressed','false');
  await expect(introduction).toHaveText(original);
  await page.screenshot({path:testInfo.outputPath('open-missouri-events.png')});
  await page.reload();
  await expect(page.locator('.chapter-event[open]')).toHaveCount(2);
  await camp.click();
  await expect(camp).toHaveAttribute('aria-pressed','false');
  await expect(floyd).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.chapter-event[data-entry="floyd"]')).toHaveJSProperty('open',true);
});

test('mobile markers replace the story and restore previous cards in selection order',async({page},testInfo)=>{
  test.skip(testInfo.project.name!=='mobile','The mobile layout shows one place card at a time');
  await openCanvas(page);
  await page.getByRole('button',{name:/Up the Missouri/}).tap();
  const note=page.locator('.note-content');
  const intro=note.locator('.chapter-note');
  const card=note.locator('.story-place');
  const fort=page.locator('[data-place="fort-mandan"]');
  const camp=page.locator('[data-place="camp-dubois"]');
  const floyd=page.locator('[data-place="floyd"]');
  await expect(intro).toBeVisible();
  await expect(note.locator('.chapter-event')).toHaveCount(0);
  await expect(card).toBeHidden();
  const original=await intro.textContent();
  const introHeading=await intro.locator('h2').boundingBox();
  const introText=await intro.locator('.chapter-summary').evaluate(el=>getComputedStyle(el).lineHeight);

  await fort.tap();
  await expect(card.getByRole('heading')).toHaveText('Fort Mandan');
  await expect(intro).toBeHidden();
  await expect(card).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(card).toHaveCSS('border-top-width','0px');
  await expect(card.locator('.card-body p').first()).toHaveCSS('line-height',introText);
  const close=card.getByRole('button',{name:'Close place card'});
  const decrease=page.getByRole('button',{name:'Hide story'});
  await expect(close).toHaveCSS('font-size','17px');
  await expect(close).toHaveCSS('font-weight','400');
  const closeBox=await close.boundingBox(),decreaseBox=await decrease.boundingBox();
  expect(closeBox.y).toBeGreaterThanOrEqual(decreaseBox.y+decreaseBox.height);
  expect(closeBox.x+closeBox.width/2).toBeCloseTo(decreaseBox.x+decreaseBox.width/2,0);
  const placeHeading=await card.locator('h2').boundingBox();
  const period=await card.locator('.place-period').boundingBox();
  expect(placeHeading.x).toBeCloseTo(introHeading.x,1);
  expect(period.y).toBeLessThan(placeHeading.y);
  await camp.tap();
  await expect(card.getByRole('heading')).toHaveText('Camp Dubois');
  await floyd.tap();
  await expect(card.getByRole('heading')).toHaveText('Sergeant Floyd');
  await expect(page.locator('.map-label-button[aria-pressed="true"]')).toHaveCount(3);

  await page.reload();
  await expect(card.getByRole('heading')).toHaveText('Sergeant Floyd');
  await camp.tap();
  await expect(camp).toHaveAttribute('aria-pressed','false');
  await expect(card.getByRole('heading')).toHaveText('Sergeant Floyd');
  await floyd.tap();
  await expect(card.getByRole('heading')).toHaveText('Fort Mandan');
  await expect(fort).toHaveAttribute('aria-pressed','true');
  await fort.tap();
  await expect(note.getByRole('heading',{name:'Up the Missouri'})).toBeVisible();
  await expect(intro).toHaveText(original);
  await expect(card).toBeHidden();
  await expect(page.locator('.map-label-button[aria-pressed="true"]')).toHaveCount(0);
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
  await expect(page.locator('.map-label-button:visible')).toHaveCount(3);
  await page.setViewportSize({width:390,height:844});
  await expect.poll(heightRatio).toBeCloseTo(1/3,2);
  await page.getByRole('button',{name:/Across to the Pacific/}).tap();
  const chapterHeight=(await sheet.boundingBox()).height;
  expect(await heightRatio()).toBeCloseTo(1/3,2);
  await expect(page.locator('.map-label-button:visible')).toHaveCount(4);
  const pin=page.getByRole('button',{name:/Fort Clatsop Dec 1805–Mar 1806/});
  const increase=page.locator('.note-expand');
  const decrease=page.locator('.note-collapse');
  await decrease.tap();
  await expect(canvas).toHaveAttribute('data-note','hidden');
  await pin.tap();
  await expect(canvas).toHaveAttribute('data-note','hidden');
  await expect(pin).toHaveAttribute('aria-pressed','true');
  await increase.tap();
  await expect(canvas).toHaveAttribute('data-note','default');
  await expect(page.locator('.story-place h2')).toHaveText('Fort Clatsop');
  await expect(page.locator('.story-place img')).toBeVisible();
  await expect(page.locator('.chapter-note')).toBeHidden();
  const pinBox=await pin.boundingBox(),sheetBox=await sheet.boundingBox();
  expect(sheetBox.height).toBeCloseTo(chapterHeight,1);
  expect(pinBox.y+pinBox.height).toBeLessThan(sheetBox.y);
  await page.screenshot({path:testInfo.outputPath('place-in-story.png')});
  await increase.tap();
  await expect(canvas).toHaveAttribute('data-note','full');
  expect((await sheet.boundingBox()).height).toBe(page.viewportSize().height);
  expect(await opacity()).toBeCloseTo(.9,2);
  await page.getByRole('button',{name:'Turn lights off'}).tap();
  expect(await opacity()).toBeCloseTo(.9,2);
  await page.getByRole('button',{name:'Turn lights on'}).tap();
  await decrease.tap();
  await expect(canvas).toHaveAttribute('data-note','default');
  expect(await opacity()).toBeCloseTo(.6,2);
  await expect(page.locator('.story-place h2')).toHaveText('Fort Clatsop');
  await page.setViewportSize({width:390,height:500});
  await expect.poll(heightRatio).toBeCloseTo(1/3,2);
  await expect(page.locator('.story-place h2')).toHaveText('Fort Clatsop');
  await increase.tap();
  await page.getByRole('button',{name:'Close place card'}).tap();
  await expect(page.locator('.chapter-note h2')).toBeVisible();
  await expect(page.locator('.story-place')).toBeHidden();

  await page.setViewportSize({width:390,height:844});
  await openCanvas(page,bigBend);
  await page.getByRole('button',{name:/Emory Peak loop/}).tap();
  expect(await heightRatio()).toBeCloseTo(1/3,2);
  await expect(page.getByRole('button',{name:/Emory Peak loop Feb 21/})).toBeVisible();
  const defaultScale=await pixelsPerMeter(page);
  await decrease.tap();
  await expect.poll(()=>pixelsPerMeter(page)).toBeGreaterThan(defaultScale*1.15);
  await increase.tap();
  await expect.poll(()=>pixelsPerMeter(page)).toBeCloseTo(defaultScale,3);
});

test('chapter, selected card and story sheet survive resizing',async({page},testInfo)=>{
  await page.setViewportSize({width:390,height:844});await openCanvas(page);
  await page.getByRole('button',{name:/Toward the divide/}).click();
  await page.getByRole('button',{name:/Great Falls Jun 13/}).click();
  await expect(page.locator('.project-canvas')).toHaveAttribute('data-note','default');
  await page.setViewportSize({width:844,height:390});
  await expect(page.locator('.project-canvas')).toHaveAttribute('data-layout',testInfo.project.name==='mobile'?'stack':'side');
  if(testInfo.project.name==='mobile')await expect(page.locator('.story-place h2')).toHaveText('Great Falls');
  else {
    await expect(page.locator('.chapter-event[open] summary')).toContainText('Great Falls');
    await expect(page.locator('.story-place')).toBeHidden();
  }
  await expect(page.locator('[data-place="great-falls"]')).toHaveAttribute('aria-pressed','true');
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('.project-canvas')).toHaveAttribute('data-layout','stack');
  await expect(page.locator('.story-place h2')).toHaveText('Great Falls');
  await expect(page.locator('.chapter-event')).toHaveCount(0);
});

test('Big Bend chapters retain named places and photo galleries',async({page})=>{
  if(test.info().project.name==='mobile')await page.setViewportSize({width:740,height:1250});
  await openCanvas(page,bigBend);
  await expect(page.locator('.map-label-button')).toHaveCount(4);
  await expect(page.locator('.photo-marker')).toHaveCount(0);
  await page.getByRole('button',{name:/Emory Peak loop/}).click();
  await expect(page.getByRole('button',{name:/Emory Peak loop Feb 21/})).toBeVisible();
  await page.getByRole('link',{name:'Back to overview'}).click();
  await tapChapterGeometry(page,'park');
  await expect(page.locator('.chapter-note h2')).toHaveText('Around the park');
  const gallery=page.locator('.photo-cluster').first();
  await gallery.click();
  await expect(page.locator('.story-place.photo-gallery')).toBeVisible();
  const firstImage=await page.locator('.gallery-main').getAttribute('src');
  await page.getByRole('button',{name:'Next photo'}).click();
  await expect(page.locator('.gallery-position')).toHaveText(/2 of/);
  if(test.info().project.name==='mobile'){
    await expect(page.locator('.project-canvas')).toHaveAttribute('data-note','default');
    await expect(page.locator('.chapter-note')).toBeHidden();
    const markers=page.locator('.photo-marker');
    const nextIndex=await markers.evaluateAll(elements=>elements.findIndex(marker=>{
      const box=marker.getBoundingClientRect();
      const hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
      return marker.getAttribute('aria-pressed')==='false'&&marker.contains(hit);
    }));
    expect(nextIndex).toBeGreaterThanOrEqual(0);
    const next=markers.nth(nextIndex);
    await next.click();
    await expect(page.locator('.photo-marker[aria-pressed="true"]')).toHaveCount(2);
    await expect(page.locator('.story-place img').first()).not.toHaveAttribute('src',firstImage);
    await next.click();
    await expect(page.locator('.gallery-main')).toHaveAttribute('src',firstImage);
    await gallery.click();
    await expect(page.locator('.story-place')).toBeHidden();
    await expect(page.locator('.chapter-note h2')).toBeVisible();
  } else {
    await expect(page.locator('.chapter-note h2')).toBeVisible();
    await expect(page.locator('.story-place')).toHaveCSS('border-top-width','1px');
    await expect(page.getByRole('button',{name:'Close photo gallery'})).toBeVisible();
  }
});

test('Emory Peak Loop refits as the available map height changes',async({page})=>{
  await page.route('https://tile.openstreetmap.org/**',route=>route.abort());
  await page.setViewportSize({width:1037,height:620});
  await openCanvas(page,bigBend);
  await page.getByRole('button',{name:/Emory Peak loop/}).click();
  const smallScale=await pixelsPerMeter(page);

  await page.setViewportSize({width:1037,height:1160});
  await expect.poll(()=>pixelsPerMeter(page)).toBeGreaterThan(smallScale*1.6);

  const place=page.getByRole('button',{name:/Emory Peak loop Feb 21/});
  await place.click();
  await page.setViewportSize({width:1037,height:620});
  await expect.poll(()=>pixelsPerMeter(page)).toBeCloseTo(smallScale,3);
  await expect(place).toHaveAttribute('aria-pressed','true');
});

test('an empty date list still leaves chapter maps and stories available',async({page})=>{
  await page.route(/\/resources\/projects\/lewis_and_clark_expedition\/project\.json(?:\?.*)?$/,async route=>{
    const response=await route.fetch();const data=await response.json();data.timeline=[];
    await route.fulfill({response,json:data});
  });
  await openCanvas(page);
  await expect(page.locator('.key-dates')).toHaveCount(0);
  await expect(page.locator('.notes-copy')).toBeAttached();
  await page.getByRole('button',{name:/Across to the Pacific/}).click();
  await expect(page.getByRole('button',{name:/Fort Clatsop Dec 1805/})).toBeVisible();
});

test('overview labels clear the floating story and each other at small viewport sizes',async({page},testInfo)=>{
  for(const [name,width,height] of [['desktop',1440,900],['tablet',1024,768],['portrait',390,844],['small-portrait',320,568],['landscape',844,390],['small-landscape',667,375]]){
    await page.setViewportSize({width,height});await openCanvas(page);
    await expect(page.locator('.map-label-button:visible')).toHaveCount(3);
    await page.screenshot({path:testInfo.outputPath(`${name}.png`)});
    expect(await page.evaluate(()=>{
      const labels=[...document.querySelectorAll('.map-label-button')].map(el=>el.getBoundingClientRect());
      const overlays=[...document.querySelectorAll('.canvas-header,#map-notes,.leaflet-control-zoom')].filter(el=>el.offsetHeight).map(el=>el.getBoundingClientRect());
      const overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
      return labels.every((label,i)=>label.left>=0&&label.right<=innerWidth&&label.top>=0&&label.bottom<=innerHeight&&
        ![...labels.slice(i+1),...overlays].some(other=>overlap(label,other)));
    })).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  }
});

test('event, chapter, and place links restore the right map and story',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await openCanvas(page,`${lewis}#event=leave-clatsop`);
  const mobile=test.info().project.name==='mobile';
  if(mobile){
    await expect(page.locator('.story-place h2')).toHaveText('Fort Clatsop');
    await expect(page.locator('.story-place')).toContainText('Mar 23, 1806');
  } else {
    await expect(page.locator('.chapter-note h2')).toHaveText('Across to the Pacific');
    await expect(page.locator('.chapter-event[open]')).toHaveCount(1);
    await expect(page.locator('.chapter-event[open]')).toContainText('Mar 23, 1806');
  }
  await expect(page.locator('[data-place="fort-clatsop"]')).toHaveAttribute('aria-pressed','true');
  await page.goto(`${lewis}#chapter=upper-missouri&place=great-falls`);
  await expect(page.locator(mobile?'.story-place h2':'.chapter-event[open] summary')).toContainText('Great Falls');
  await page.goto(`${lewis}#section-4-how-to-read-this-map`);
  await expect(page.locator('#map-notes')).toBeVisible();
  await expect(page.locator('#section-4-how-to-read-this-map')).toBeVisible();
  if(test.info().project.name==='mobile')await expect(page.locator('.project-canvas')).toHaveAttribute('data-note','default');
});

test('map dragging keeps chapter selection and swiping the story handle leaves its size alone',async({page})=>{
  await openCanvas(page);
  await page.getByRole('button',{name:/Toward the divide/}).click();
  const position=()=>page.locator('.leaflet-map-pane').evaluate(pane=>{
    const transform=new DOMMatrixReadOnly(getComputedStyle(pane).transform);
    return {x:transform.m41,y:transform.m42};
  });
  const before=await position();
  const start=test.info().project.name==='mobile'?{x:6,y:160}:{x:400,y:230};
  await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(start.x+65,start.y+35,{steps:8});await page.mouse.up();
  await expect.poll(async()=>{
    const after=await position();
    return Math.abs(after.x-before.x)+Math.abs(after.y-before.y);
  }).toBeGreaterThan(15);
  await expect(page.locator('.chapter-note h2')).toHaveText('Toward the divide');
  if(test.info().project.name==='mobile'){
    await page.locator('.note-toolbar').evaluate(el=>{
      const start=new Touch({identifier:1,target:el,clientX:150,clientY:765});
      const end=new Touch({identifier:1,target:el,clientX:150,clientY:660});
      el.dispatchEvent(new TouchEvent('touchstart',{touches:[start],changedTouches:[start],bubbles:true,cancelable:true}));
      el.dispatchEvent(new TouchEvent('touchend',{touches:[],changedTouches:[end],bubbles:true,cancelable:true}));
    });
    await expect(page.locator('.project-canvas')).toHaveAttribute('data-note','default');
  }
});
