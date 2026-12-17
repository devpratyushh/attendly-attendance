import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const dist=fileURLToPath(new URL('../dist/',import.meta.url));
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  try {
    let target=resolve(dist,'.'+decodeURIComponent(path));
    if(!target.startsWith(dist))throw new Error('Invalid path');
    let content;
    try { content=await readFile(target); } catch { target=join(dist,'index.html');content=await readFile(target); }
    res.setHeader('Content-Type',types[extname(target)] || 'application/octet-stream');res.end(content);
  }catch {res.statusCode=404;res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
const directory=await mkdtemp(join(tmpdir(),'attendly-offline-'));
const launch=()=>chromium.launchPersistentContext(directory,{headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,viewport:{width:390,height:844}});
let context;
try {
context=await launch();
let pendingBiometrics = 2;
await context.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  const value=path==='/api/auth/me'?{id:900001,name:'Jordan Teacher',role:'teacher',managed_class_ids:[1]}:path==='/api/assignments'?[{id:1,class_id:1,subject_name:'Mathematics',subject_code:'MAT101',class_name:'Year 1'},{id:2,class_id:2,subject_name:'Physics',subject_code:'PHY101',class_name:'Year 2'}]:path==='/api/students'?[{id:1,name:'Demo Student',roll_no:'DEMO01',photos:[]}]:path==='/api/sessions'?[]:path==='/api/biometrics/pending'?{count:pendingBiometrics}:{};
  await route.fulfill({json:value});
});
let page=await context.newPage();
await page.goto(base+'/teacher/dashboard');
await page.getByRole('heading',{name:'Capture now. Sync later.'}).waitFor();
await page.waitForFunction(()=>document.body.textContent.includes('Available offline') && document.body.textContent.includes('2/2 classes saved'));
const manage = page.getByRole('button', { name: 'Manage · items need attention', exact: true });
await manage.click();
await page.getByRole('dialog').getByRole('button', { name: 'Biometrics · 2 photos awaiting approval', exact: true }).waitFor();
await page.keyboard.press('Escape');
pendingBiometrics = 0;
await page.evaluate(() => window.dispatchEvent(new Event('biometric-status-change')));
await page.getByRole('button', { name: 'Manage', exact: true }).waitFor();
const assets=await page.evaluate(async()=>{const keys=await caches.keys();const cache=await caches.open(keys.find(key=>key.startsWith('attendly-shell-')));return (await cache.keys()).map(r=>r.url);});
assert(assets.some(path=>path.includes('AdminView-')),'Unvisited lazy view is precached');
assert(!assets.some(path=>path.includes('/api/')),'No private API responses in shell');
const manifest=await page.evaluate(async()=>fetch('/manifest.json').then(response=>response.json()));
assert.equal(manifest.display,'standalone');
for(const size of [192,512]){
  const icon=manifest.icons.find(icon=>icon.sizes===`${size}x${size}` && icon.purpose==='any');
  assert(icon,`Install icon at ${size}px`);
  const response=await page.request.get(base+icon.src);
  assert.equal(response.status(),200);
  const png=await response.body();
  assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);
  assert(assets.includes(base+icon.src),'Install icon is available offline');
}
const protocol=await context.newCDPSession(page);
const appManifest=await protocol.send('Page.getAppManifest');
assert.deepEqual(appManifest.errors,[],'Browser accepts web app manifest');
const installability=await protocol.send('Page.getInstallabilityErrors');
assert.deepEqual(installability.installabilityErrors,[],'Browser installability checks pass');
// Exercise browser-controlled prompt integration without installing anything.
await page.evaluate(()=>{
  const event=new Event('beforeinstallprompt',{cancelable:true});
  event.prompt=async()=>{window.installPromptCalls=(window.installPromptCalls || 0)+1;};
  event.userChoice=Promise.resolve({outcome:'dismissed'});
  window.dispatchEvent(event);
});
await page.getByRole('button',{name:'Install Attendly',exact:true}).click();
assert.equal(await page.evaluate(()=>window.installPromptCalls),1);
await page.getByRole('button',{name:'Install Attendly',exact:true}).click();
await page.getByRole('dialog').getByRole('heading',{name:'Install Attendly',exact:true}).waitFor();
await page.getByRole('button',{name:'Got it',exact:true}).click();
await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
assert.equal(await page.getByRole('button',{name:'Install Attendly',exact:true}).count(),0);
const jobId=await page.evaluate(async()=>{
  const {store}=await import('/offline-core.js');
  const job=await store.newJob(900001,{assignmentId:2,periods:1,label:'Physics · Year 2'});
  const canvas=document.createElement('canvas');canvas.width=20;canvas.height=20;
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'));
  await store.saveFrame(900001,job.id,0,blob);await store.markReady(900001,job.id);return job.id;
});
await context.close();
context=await launch();await context.setOffline(true);page=await context.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto(base+'/teacher/attendance?assignment=2');
await page.getByRole('heading',{name:'Take attendance',exact:true}).first().waitFor();
await page.getByRole('button',{name:'Take Attendance',exact:true}).waitFor();
assert.equal(await page.locator('select').first().inputValue(),'2');
await page.getByText('Physics · Year 2',{exact:true}).waitFor();
assert(await page.getByText('You’re offline',{exact:true}).count());
assert(await page.locator('.teacher-bottom-nav').isVisible());
for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`No overflow at ${width}`);
}
await page.setViewportSize({width:390,height:844});
if(process.env.ATTENDLY_SCREENSHOT)await page.screenshot({path:process.env.ATTENDLY_SCREENSHOT,fullPage:true});
await page.reload();await page.getByRole('button',{name:'Take Attendance',exact:true}).waitFor();
await page.goto(base+'/teacher/attendance?assignment=2&job='+jobId);
await page.getByRole('heading',{name:'Capture saved on this device'}).waitFor();
assert.equal(errors.length,0,errors.join('\n'));
await page.goto(base+'/teacher/history');
await page.getByRole('heading',{name:'Session history',exact:true}).waitFor();
assert(!await page.getByRole('alert').count());
console.log('PASS: installable manifest and cached icons; install prompt, dismissal and installed state; full shell cache; private API excluded; browser restart offline; second-class capture; saved job recovery; reload; offline history; 320/390/768/1440 widths.');
await context.close();

} finally { await context?.close();server.close();await rm(directory,{recursive:true,force:true}); }
