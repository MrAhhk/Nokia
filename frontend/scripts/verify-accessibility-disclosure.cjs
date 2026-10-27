const http = require('http'), fs = require('fs'), path = require('path');
const assert = require('assert/strict');
const { chromium } = require('C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const build=path.resolve(__dirname,'../build'), out=path.resolve(__dirname,'../../../docs/reports');
const server=http.createServer((req,res)=>{const p=path.join(build,decodeURIComponent(req.url.split('?')[0])); const f=fs.existsSync(p)&&fs.statSync(p).isFile()?p:path.join(build,'index.html');res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.webp':'image/webp','.woff2':'font/woff2'})[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);});
(async()=>{
 await new Promise(r=>server.listen(4198,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try {
 for(const height of [844,640]) {
  const page=await browser.newPage({viewport:{width:390,height}});
  await page.addInitScript(()=>{
   localStorage.setItem('nokia-launcher.onboarding',JSON.stringify({completed:true}));
   window.__accepted=0;
   window.Capacitor={isNativePlatform:()=>true,Plugins:{LauncherApps:{
    getBillingBootstrapPolicy:async()=>({enabled:false}),
    getInstalledApps:async()=>({apps:[]}),getDeviceStatus:async()=>({batteryLevel:80}),getContacts:async()=>({contacts:[]}),getConversations:async()=>({conversations:[]}),getNotificationConversations:async()=>({conversations:[]}),addListener:async()=>({remove(){}}),
    showAccessibilitySettings:async data=>{if(data?.acceptedDisclosureVersion)window.__accepted++;return {};}
   }}};
  });
  await page.goto('http://127.0.0.1:4198');await page.waitForLoadState('networkidle');
  const skipTone=page.locator('[data-tone-choice="skip"]');
  if(await skipTone.count()) await skipTone.click();
  await page.locator('.lcd-home').waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('nokia-accessibility-disclosure-request')));
  const notice=page.getByTestId('accessibility-home-notice');await notice.waitFor();
  const buttons=notice.locator('button');
  assert.equal(await buttons.nth(0).innerText(),'Agree');assert.equal(await buttons.nth(1).innerText(),'Decline');
  assert.equal(await page.evaluate(()=>window.__accepted),0);
  const geometry=await notice.evaluate(n=>{const r=n.getBoundingClientRect();return {height:r.height,insideLcd:r.top>=n.parentElement.getBoundingClientRect().top&&r.bottom<=n.parentElement.getBoundingClientRect().bottom,buttons:[...n.querySelectorAll('button')].map(b=>{const q=b.getBoundingClientRect();return {visible:q.top>=r.top&&q.bottom<=r.bottom,top:q.top,bottom:q.bottom}}),copy:n.querySelector('.accessibility-home-notice__copy').clientHeight};});
  assert(geometry.insideLcd);assert(geometry.buttons.every(b=>b.visible));
  await page.screenshot({path:path.join(out,`2026-10-18-accessibility-${height}.png`)});
  await notice.getByRole('button',{name:'Decline',exact:true}).click();await notice.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.__accepted),0);
  await page.evaluate(()=>window.dispatchEvent(new Event('nokia-accessibility-disclosure-request')));await notice.waitFor();
  await notice.getByRole('button',{name:'Agree',exact:true}).click();await notice.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.__accepted),1);
  console.log(JSON.stringify({height,geometry,declineAndAgree:true}));await page.close();
 }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
