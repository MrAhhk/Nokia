// Local static-build acceptance. Every bundled choice must load and Apply.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const catalog = require('../src/features/customization/themeCatalog.json');
const output = path.resolve(__dirname, '../docs/themes');
const origin = process.env.THEME_PREVIEW_ORIGIN || 'http://127.0.0.1:4210';
const key = 'nokia-launcher.miniscreen-theme.v1';
(async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{localStorage.setItem('nokia-launcher.onboarding',JSON.stringify({completed:true}));localStorage.setItem('nokia-launcher-system-tone-setup.v1','skipped');});
  const open=async()=>{
   await page.evaluate(()=>window.dispatchEvent(new Event('nokia-home-request')));
   await page.locator('.lcd-home').waitFor();
   await page.locator('.lcd-home .lcd-softkeys button').last().click();
   await page.getByTestId('settings-item-customization').click();
   await page.getByTestId('open-miniscreen-theme').click();
  };
  const ready=async id=>page.waitForFunction(id=>{
   const frame=document.querySelector('.nokia-launcher');return frame?.dataset.miniscreenTheme===id&&frame.dataset.themeReady==='true';
  },id);
  await page.goto(origin);await open();
  let group;
  for(const item of catalog){
   if(group!==item.group){await page.locator(`[data-theme-group="${item.group}"]`).click();group=item.group;}
   await page.locator(`[data-wallpaper-id="${item.id}"]`).click();await ready(item.id);
   await page.getByTestId('theme-apply').click();
   await page.waitForFunction(()=>document.querySelector('.theme-feedback')?.textContent==='Applied');
   assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).wallpaperId,key),item.id);
  }
  for(const item of catalog.filter(x=>x.group==='lcd')){
   await page.locator('[data-theme-group="lcd"]').click();
   await page.locator(`[data-wallpaper-id="${item.id}"]`).click();await ready(item.id);
   await page.getByTestId('theme-apply').click();
   await page.waitForFunction(()=>document.querySelector('.theme-feedback')?.textContent==='Applied');
   await page.reload();await ready(item.id);
   const style=await page.locator('.nokia-launcher__screen').evaluate(el=>{
    const s=getComputedStyle(el);return {ink:s.getPropertyValue('--theme-ink').trim(),panel:s.getPropertyValue('--theme-panel').trim(),scrim:s.getPropertyValue('--theme-scrim').trim()};
   });
   assert.equal(style.ink,item.foreground);assert.equal(style.panel,item.lcdColor);assert.equal(style.scrim,'rgba(0,0,0,0)');
   await page.screenshot({path:path.join(output,'screenshots',`${item.id}-home.png`)});
   await open();
  }
  await page.locator('[data-theme-group="nature"]').click();
  const committed=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).wallpaperId,key);
  // Rapid previews and Back must retain the last committed choice.
  await page.evaluate(ids=>{for(const id of ids)document.querySelector(`[data-wallpaper-id="${id}"]`).click();},catalog.filter(x=>x.group==='nature').slice(-10).map(x=>x.id));
  await page.evaluate(()=>window.dispatchEvent(new Event('nokia-back-request')));await ready(committed);
  await page.setViewportSize({width:390,height:640});await open();
  const tabs=await page.locator('.theme-tabs').evaluate(el=>({scroll:el.scrollWidth,width:el.clientWidth,buttons:[...el.querySelectorAll('button')].map(x=>({label:x.textContent,width:x.getBoundingClientRect().width}))}));
  assert.ok(tabs.scroll<=tabs.width+1);assert.equal(tabs.buttons.length,5);
  await page.screenshot({path:path.join(output,'screenshots','expanded-compact-picker.png')});
  assert.deepEqual(errors,[]);
  const report={choices:catalog.length,lcd:catalog.filter(x=>x.group==='lcd').length,nokia:catalog.filter(x=>x.group==='nokia').length,nature:catalog.filter(x=>x.group==='nature').length,appliedEveryChoice:true,lcdPersistedAfterReload:true,rapidPreviewCanceled:true,pageErrors:errors,compactTabs:tabs};
  fs.writeFileSync(path.join(output,'expansion-browser-results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
