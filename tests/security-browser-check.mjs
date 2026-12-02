import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { createApp } from '../server.mjs';
import { browserPath } from '../src/bridge.mjs';
import { loadAccess, writeStartPage } from '../src/access.mjs';
import { adminState, adminKey, viewKey, overlayUrl } from './client.mjs';

const dir=await mkdtemp(join(tmpdir(),'nico-security-browser-'));
const app=await createApp({port:0,configPath:join(dir,'config.json'),bridgeFactory:()=>({disconnect:async()=>{}})});
const browser=await chromium.launch({executablePath:browserPath(),headless:true,chromiumSandbox:true});
let attacker;
try{
  const access=await loadAccess(join(dir,'auth'));
  const start=await writeStartPage(join(dir,'auth'),app.base,access);
  const context=await browser.newContext({viewport:{width:1440,height:1800}});
  const requests=[];context.on('request',r=>requests.push(r.url()));
  const page=await context.newPage();await page.goto(start);
  await page.waitForFunction(()=>document.querySelector('#obs-url')?.value.includes('#view='));
  assert.equal(new URL(page.url()).hash,'','起動後のアドレスから管理鍵を消す');
  const displayUrl=await page.locator('#obs-url').inputValue();assert.ok(displayUrl.includes(viewKey(app)));assert.ok(!displayUrl.includes(adminKey(app)));
  await page.locator('#auto').uncheck();await page.locator('#sample').click();
  const preview=page.frameLocator('#preview');await preview.locator('.comment').first().waitFor();
  const pause=await page.locator('#pause').boundingBox();
  const html=`<!doctype html><body><iframe src="${app.base}" style="position:absolute;left:${100-pause.x}px;top:${100-pause.y}px;width:1440px;height:1800px;border:0;opacity:.01"></iframe></body>`;
  attacker=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end(html);});await new Promise(r=>attacker.listen(0,'127.0.0.1',r));
  for(const url of [`http://127.0.0.1:${attacker.address().port}`,pathToFileURL(join(dir,'attack.html')).href]){
    if(url.startsWith('file:'))await writeFile(join(dir,'attack.html'),html);
    const p=await context.newPage(),errors=[];p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await p.goto(url);await p.waitForTimeout(250);
    await p.mouse.click(100+pause.width/2,100+pause.height/2);
    assert.equal((await adminState(app)).config.enabled,true,'偽ページのクリックで停止しない');
    assert.ok(errors.some(e=>/frame-ancestors|X-Frame-Options/i.test(e)),'埋め込みが応答ポリシーで拒否される');
    await p.close();
  }
  const overlay=await context.newPage();await overlay.goto(overlayUrl(app,'debug=1'));
  await overlay.waitForFunction(()=>document.querySelector('#diagnostic').textContent.includes('OVERLAY'));
  app.ingest({type:'comment',message:{id:'secured',text:'<img src=x onerror="globalThis.__xss=1">',name:'PRIVATE',userId:'PRIVATE',filterText:'PRIVATE'}});
  await overlay.locator('[data-id="secured"]').waitFor();
  assert.equal(await overlay.locator('#stage img').count(),0);assert.equal(await overlay.evaluate(()=>globalThis.__xss),undefined);
  const forbidden=await overlay.evaluate(async key=>(await fetch('/api/state',{headers:{Authorization:`Bearer ${key}`}})).status,viewKey(app));assert.equal(forbidden,401);
  assert.ok(!requests.some(url=>url.includes(adminKey(app))),'管理鍵をHTTP URLへ送らない');
  assert.equal(new URL(overlay.url()).hash,'');
  console.log('Security browser checks passed: private-file bootstrap, fragment removal, independent read-only viewer, preview, HTTP/file clickjacking blocked, chat XSS rejected, no administrative keys in request URLs.');
}finally{await browser.close();if(attacker)await new Promise(r=>attacker.close(r));await app.close();await rm(dir,{recursive:true,force:true});}
