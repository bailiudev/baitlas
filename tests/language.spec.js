import {test,expect} from '@playwright/test';
const base='/202602_big_bend/';
test('language follows Big Bend pages and keeps English-only navigation available',async({page},testInfo)=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.stack));
  const button=page.locator('#language');
  await page.goto(base);
  await expect(button).toBeEnabled();
  await expect(button).toHaveText('中文');
  await page.locator('.map-marker[aria-label="Open Maverick Junction"]').click();
  await button.click();
  await expect(page.locator('html')).toHaveAttribute('lang','zh-CN');
  await expect(page.locator('#marker-heading')).toHaveText('马弗里克路口');
  await expect(page.locator('.note-title')).toHaveText('大弯曲国家公园 (2026.02)');
  await expect(page.locator('.atlas-label').filter({hasText:'得克萨斯州'}).first()).toBeAttached();
  await expect(page.locator('.site-header nav a')).toHaveText('关于');
  await expect(page.locator('.project-note')).toContainText('去年三月以来');
  await button.click();
  await expect(page.locator('#marker-heading')).toHaveText('Maverick Junction');
  await button.click();
  await page.goto('/about/');
  await expect(button).toBeDisabled();
  await page.goto('/');
  await expect(button).toBeDisabled();
  await page.goto('/lewis_and_clark_expedition/');
  await expect(button).toBeDisabled();
  for(const slug of ['day1','day2','emory_peak','lost_mine','santa_elena_canyon']){
    await page.goto(base+slug+'/');
    await expect(button).toHaveText('EN');
    await expect(page.locator('.project-note')).toContainText(/[一-龥]/);
    if(slug==='emory_peak')await expect(page.locator('.profile-stats')).toContainText('26.9 公里');
  }
  await page.goto(base+'?lang=en');
  await expect(button).toHaveText('中文');
  await page.goto(base+'?lang=zh');
  await expect(button).toHaveText('EN');
  await expect(page.locator('.note-title')).toHaveText('大弯曲国家公园 (2026.02)');
  await page.screenshot({path:testInfo.outputPath('big-bend-zh.png')});
  expect(errors).toEqual([]);
});

test('zoom, position and collapsed panel survive a language change',async({page})=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.stack));
  await page.goto(base+'?lang=zh');
  const button=page.locator('#language');
  await expect(button).toHaveText('EN');
  await expect(page.locator('[data-page-id="day1"].page-label')).toHaveAttribute('href',/day1\/\?lang=zh$/);
  await page.locator('.note-collapse').click();
  const bounds=()=>page.locator('.atlas-core:visible').last().boundingBox();
  const fitted=await bounds();
  await page.locator('.leaflet-control-zoom-in').click();
  await expect.poll(async()=>(await bounds()).width).toBeGreaterThan(fitted.width*1.5);
  await expect(page.locator('.leaflet-zoom-anim')).toHaveCount(0);
  const before=await bounds();
  await button.click();
  await expect(page.locator('.project-canvas')).toHaveAttribute('data-note','hidden');
  await expect(page.locator('.atlas-core').last()).toBeVisible();
  await expect.poll(async()=>{
    const after=await bounds();
    return Math.max(...['x','y','width','height'].map(key=>Math.abs(after[key]-before[key])));
  }).toBeLessThan(2);
  await page.reload();
  await expect(button).toHaveText('中文');
  expect(errors).toEqual([]);
});
