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
  await page.getByRole('button',{name:/Up the Missouri/}).click();
  const camp=page.locator('[data-place="camp-dubois"]');
  await camp.click();
  await expect(camp).toHaveAttribute('aria-pressed','true');
  await camp.click();
  await expect(camp).toHaveAttribute('aria-pressed','false');
  expect(tags).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-4EYYB4PNC5']);
  const commands=await page.evaluate(()=>window.dataLayer.map(args=>[...args]));
  expect(commands.map(([type,name])=>type==='js'?type:name)).toEqual([
    'js','G-4EYYB4PNC5','note_open','chapter_select','place_open'
  ]);
  expect(commands.at(-1)[2]).toEqual({
    project_id:'lewis_and_clark_expedition',chapter_id:'missouri',place_id:'camp-dubois'
  });
});
