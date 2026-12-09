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
  await expect(page.locator('.leaflet-marker-pane .place-marker').first()).toBeVisible();
}

test('project navigation floats over map and canvas surfaces stay translucent',async({page})=>{
  for(const [url,title] of [[lewis,'Lewis & Clark Expedition'],[bigBend,'Big Bend']]){
    await openCanvas(page,url);
    await expect(page.locator('.canvas-header')).toHaveText(title);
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
        const color=getComputedStyle(document.querySelector(selector)).backgroundColor;
        return Number(color.match(/rgba?\([^)]*,\s*([\d.]+)\)$/)?.[1]??1);
      };
      const titleStyle=getComputedStyle(document.querySelector('.canvas-header'));
      const cardStyle=getComputedStyle(document.querySelector('.info-card'));
      return {header:alpha('.site-header'),title:alpha('.canvas-header'),card:alpha('.info-card'),timeline:alpha('.timeline-panel'),button:alpha('#reset-map'),note:alpha('.notes-section'),pointer:getComputedStyle(document.querySelector('.site-header')).pointerEvents,titleBorder:titleStyle.borderTopWidth,titleShadow:titleStyle.boxShadow,cardBlur:cardStyle.backdropFilter};
    });
    expect(styles.header).toBe(0);
    expect(styles.pointer).toBe('none');
    expect(styles.title).toBe(0);
    expect(styles.titleBorder).toBe('0px');
    expect(styles.titleShadow).toBe('none');
    expect(styles.cardBlur).toBe('none');
    for(const name of ['card','timeline','button','note'])expect(styles[name]).toBeCloseTo(.6,2);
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
  await openCanvas(page);
  await page.locator('[data-event="great-falls"]').click();
  await page.getByRole('button',{name:'Turn lights off'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(page.locator('[data-event="great-falls"]')).toHaveAttribute('aria-pressed','true');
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

test('overview, timeline focus, two rows and clear selection',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await openCanvas(page);
  await expect(page.locator('.timeline-event')).toHaveCount(11);
  await expect(page.locator('.timeline-event.selected')).toHaveCount(0);
  expect(await page.locator('.timeline-event').first().evaluate(button=>{
    const date=button.querySelector('.event-date').getBoundingClientRect();
    const year=button.querySelector('small').getBoundingClientRect();
    return Math.abs(date.top-year.top)<8;
  })).toBe(true);
  await expect(page.locator('.info-card:not([hidden])').first()).toBeVisible();
  expect(await page.evaluate(()=>{
    const map=document.querySelector('#map').getBoundingClientRect();
    const note=document.querySelector('#map-notes').getBoundingClientRect();
    const timeline=document.querySelector('.timeline-panel').getBoundingClientRect();
    return Math.abs(map.width-innerWidth)<1&&Math.abs(map.height-innerHeight)<1&&timeline.bottom<=map.bottom&&(innerWidth<768||note.left>map.left);
  })).toBe(true);
  await page.locator('[data-event="great-falls"]').click();
  await expect(page.locator('[data-event="great-falls"]')).toHaveAttribute('aria-pressed','true');
  await expect(page).toHaveURL(/#event=great-falls$/);
  await expect(page.locator('.place-marker.selected')).toHaveCount(1);
  await page.locator('[data-event="great-falls"]').click();
  await expect(page.locator('.timeline-event.selected')).toHaveCount(0);
  await page.locator('[data-event="st-louis"]').press('Enter');
  await expect(page.locator('[data-event="st-louis"]')).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Fit complete project map and clear selected moment'}).click();
  await expect(page.locator('.timeline-event.selected')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('cards expand in map without changing story and markers remain actionable',async({page},testInfo)=>{
  await openCanvas(page);
  const storyText=await page.locator('.notes-copy').textContent();
  await page.screenshot({path:testInfo.outputPath('before-card.png')});
  await page.locator('.place-marker[title="Great Falls"]').click();
  await expect(page.locator('.info-card[data-card="great-falls"] .info-detail')).toBeVisible();
  await expect(page.locator('.info-card[data-card="great-falls"] .card-body h1')).toHaveText('Great Falls');
  expect(await page.evaluate(()=>{
    const marker=document.querySelector('.place-marker[title="Great Falls"]').getBoundingClientRect();
    const card=document.querySelector('.info-card[data-card="great-falls"]').getBoundingClientRect();
    return marker.left<card.right&&marker.right>card.left&&marker.top<card.bottom&&marker.bottom>card.top;
  })).toBe(false);
  await page.screenshot({path:testInfo.outputPath('expanded-card.png')});
  expect(await page.locator('.notes-copy').textContent()).toBe(storyText);
  await page.getByRole('button',{name:'Collapse Great Falls'}).click();
  await expect(page.locator('.info-card[data-card="great-falls"]')).not.toHaveClass(/expanded/);
  await expect(page.locator('.info-card[data-card="great-falls"] .info-detail')).toBeHidden();
  await expect(page.locator('.info-card[data-card="great-falls"] .info-compact span')).not.toBeEmpty();
  await expect(page.locator('.place-marker[title="Great Falls"]')).toBeVisible();
});

test('story reading position, selection and card survive resize',async({page},testInfo)=>{
  await page.setViewportSize({width:390,height:844});await openCanvas(page);
  await expect(page.locator('.story-peek')).toContainText('The story');
  await expect(page.locator('.story-peek strong')).not.toBeEmpty();
  await expect(page.locator('.story-peek .peek-excerpt')).not.toBeEmpty();
  await page.locator('.story-peek').click();
  await expect(page.locator('.project-canvas')).toHaveAttribute('data-note','half');
  await page.screenshot({path:testInfo.outputPath('half-story.png')});
  await page.locator('.note-content').evaluate(el=>el.scrollTop=200);
  const scroll=await page.locator('.note-content').evaluate(el=>el.scrollTop);
  await page.locator('.note-collapse').click();
  await page.locator('[data-event="great-falls"]').click();
  await page.locator('.place-marker[title="Great Falls"]').click();
  await page.setViewportSize({width:844,height:390});
  await expect(page.locator('.project-canvas')).toHaveAttribute('data-layout','side');
  await expect(page.locator('#map-notes')).toBeVisible();
  await expect(page.locator('[data-event="great-falls"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.info-card[data-card="great-falls"]')).toHaveClass(/expanded/);
  expect(await page.locator('.note-content').evaluate(el=>el.scrollTop)).toBe(scroll);
});

test('Big Bend shares renderer, routes, photos, and story',async({page})=>{
  await openCanvas(page,bigBend);
  await expect(page.locator('.timeline-event')).toHaveCount(3);
  await expect(page.locator('.place-marker')).toHaveCount(3);
  await expect(page.locator('.photo-cluster').first()).toBeVisible();
  await expect(page.locator('.canvas-legend')).toHaveCount(0);
  if(test.info().project.name==='mobile')await page.locator('.story-peek').click();
  await expect(page.locator('.notes-copy img').first()).toBeAttached();
  if(test.info().project.name==='mobile')await page.locator('.note-collapse').click();
  await page.locator('.photo-cluster').first().click();
  await expect(page.locator('#place-card.photo-gallery')).toBeVisible();
  await page.getByRole('button',{name:'Next photo'}).click();
  await expect(page.locator('.gallery-position')).toHaveText(/2 of/);
  await page.locator('[data-event="santa-elena"]').click();
  await expect(page.locator('.timeline-event.selected')).toHaveCount(1);
});

test('empty timeline is safe and project stays readable',async({page})=>{
  await page.route(/\/resources\/projects\/lewis_and_clark_expedition\/project\.json(?:\?.*)?$/,async route=>{
    const response=await route.fetch();const data=await response.json();data.timeline=[];
    await route.fulfill({response,json:data});
  });
  await openCanvas(page);
  await expect(page.locator('.timeline-empty')).toContainText('No dated moments');
  await expect(page.locator('.notes-copy')).toBeAttached();
});

test('representative screenshots and layout bounds',async({page},testInfo)=>{
  for(const [name,width,height] of [['desktop',1440,900],['tablet',1024,768],['portrait',390,844],['small-portrait',320,568],['landscape',844,390],['small-landscape',667,375]]){
    await page.setViewportSize({width,height});await openCanvas(page);
    await page.screenshot({path:testInfo.outputPath(`${name}.png`),fullPage:false});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    const result=await page.evaluate(()=>{
      const r=document.querySelector('.timeline-panel').getBoundingClientRect();
      return {bottom:r.bottom,height:innerHeight,layout:document.querySelector('.project-canvas').dataset.layout};
    });
    expect(result.bottom).toBeLessThanOrEqual(height+1);
    if(width===667)expect(result.layout).toBe('stack');
  }
});

test('card collision keeps visible cards clear of overlays; active card remains reachable',async({page})=>{
  await page.setViewportSize({width:390,height:844});await openCanvas(page);
  await page.waitForTimeout(200);
  const placement=await page.evaluate(()=>{
    const cards=[...document.querySelectorAll('.info-card:not([hidden])')].map(el=>el.getBoundingClientRect());
    const header=document.querySelector('.canvas-header').getBoundingClientRect();
    const preview=document.querySelector('.story-peek').getBoundingClientRect();
    const overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
    return {count:cards.length,collides:cards.some((a,i)=>cards.slice(i+1).some(b=>overlap(a,b))||overlap(a,header)||overlap(a,preview)),inBounds:cards.every(r=>r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight)};
  });
  expect(placement.count).toBeGreaterThan(0);
  expect(placement.collides).toBe(false);
  expect(placement.inBounds).toBe(true);
  await page.locator('.place-marker[title="Great Falls"]').click();
  await expect(page.locator('.info-card[data-card="great-falls"] .info-detail')).toBeVisible();
  const box=await page.locator('.info-card[data-card="great-falls"]').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(391);
});

test('deep links and reduced motion keep focus and story available',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await openCanvas(page,`${lewis}#event=leave-clatsop`);
  await expect(page.locator('[data-event="leave-clatsop"]')).toHaveAttribute('aria-pressed','true');
  await page.goto(`${lewis}#section-4-how-to-read-this-map`);
  await expect(page.locator('#map-notes')).toBeVisible();
  await expect(page.locator('#section-4-how-to-read-this-map')).toBeAttached();
  if(test.info().project.name==='mobile')await expect(page.locator('.project-canvas')).toHaveAttribute('data-note','full');
});

test('map dragging preserves selected moment and story; mobile timeline and sheet accept touch',async({page})=>{
  await openCanvas(page);
  const story=await page.locator('.notes-copy').textContent();
  await page.locator('[data-event="great-falls"]').click();
  await page.waitForTimeout(450);
  const before=await page.locator('.place-marker[title="Great Falls"]').boundingBox();
  const start=test.info().project.name==='mobile'?{x:100,y:235}:{x:400,y:230};
  await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(start.x+65,start.y+35,{steps:8});await page.mouse.up();
  const after=await page.locator('.place-marker[title="Great Falls"]').boundingBox();
  expect(Math.abs(after.x-before.x)+Math.abs(after.y-before.y)).toBeGreaterThan(15);
  await expect(page.locator('[data-event="great-falls"]')).toHaveAttribute('aria-pressed','true');
  expect(await page.locator('.notes-copy').textContent()).toBe(story);
  if(test.info().project.name==='mobile'){
    await page.locator('[data-event="st-louis"]').tap();
    await expect(page.locator('[data-event="st-louis"]')).toHaveAttribute('aria-pressed','true');
    await expect.poll(()=>page.locator('[data-event="st-louis"]').evaluate(button=>{
      const r=button.getBoundingClientRect(),v=button.closest('.timeline-scroll').getBoundingClientRect();
      return r.left>=v.left-1&&r.right<=v.right+1;
    })).toBe(true);
    await page.locator('.story-peek').evaluate(el=>{
      const start=new Touch({identifier:1,target:el,clientX:150,clientY:720});
      const end=new Touch({identifier:1,target:el,clientX:150,clientY:620});
      el.dispatchEvent(new TouchEvent('touchstart',{touches:[start],changedTouches:[start],bubbles:true}));
      el.dispatchEvent(new TouchEvent('touchend',{touches:[],changedTouches:[end],bubbles:true}));
    });
    await expect(page.locator('.project-canvas')).toHaveAttribute('data-note','half');
  }
});
