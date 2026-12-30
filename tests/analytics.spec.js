import {test,expect} from '@playwright/test';

test('local previews skip Analytics',async({page})=>{
  await page.goto('/about/');
  await expect(page).toHaveTitle('About · Baitlas');
  expect(await page.evaluate(()=>window.dataLayer)).toBeUndefined();
  await expect(page.locator('script[src*="googletagmanager"]')).toHaveCount(0);
});

test('production queues a single config and explicit interactions even if GA is blocked',async({page,baseURL})=>{
  const tags=[];
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='baitlas.com'){
      const response=await route.fetch({url:baseURL+url.pathname+url.search});
      return route.fulfill({response});
    }
    if(url.hostname==='www.googletagmanager.com')tags.push(url.href);
    return route.abort();
  });
  await page.goto('https://baitlas.com/lewis_and_clark_expedition/');
  await page.locator('.note-collapse').click();
  await page.locator('.note-expand').click();
  // An ordinary link opens a new document, so observe the click before navigation.
  const link=page.locator('a.page-label:is(.badge,.numbered)[href$="/up_missouri/"]');
  await link.evaluate(el=>el.addEventListener('click',event=>event.preventDefault(),{once:true}));
  await link.click();
  expect(tags).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-4EYYB4PNC5']);
  const commands=()=>page.evaluate(()=>window.dataLayer.map(args=>[...args]));
  const names=async()=>(await commands()).map(([type,name])=>type==='js'?type:name);
  expect(await names()).toEqual(['js','G-4EYYB4PNC5','note_open','chapter_select']);
  expect((await commands()).at(-1)[2].chapter_id).toBe('up_missouri');
  await link.click();
  await page.locator('.map-marker').first().click();
  await expect(page.locator('.marker-popup')).toBeVisible();
  await page.getByRole('button',{name:'Close marker'}).click();
  expect(await names()).toEqual(['js','G-4EYYB4PNC5','place_open']);
  expect((await commands()).at(-1)[2]).toEqual({
    project_id:'lewis_and_clark_expedition',chapter_id:'up_missouri',place_id:expect.stringMatching(/^up_missouri_/)
  });
});
