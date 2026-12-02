import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../server.mjs';
import { browserPath } from '../src/bridge.mjs';
import { normalizeMessage } from '../src/rpc.mjs';
import { overlayUrl } from './client.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j6S8AAAAASUVORK5CYII=','base64');
const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
const lottie={v:'5.7.4',fr:30,ip:0,op:60,w:128,h:128,nm:'test fixture',ddd:0,assets:[],
  layers:[{ddd:0,ind:1,ty:4,nm:'Circle',sr:1,ks:{o:{a:0,k:100},r:{a:0,k:0},p:{a:0,k:[64,64,0]},a:{a:0,k:[0,0,0]},s:{a:0,k:[100,100,100]}},ao:0,
    shapes:[{ty:'el',p:{a:0,k:[0,0]},s:{a:0,k:[70,70]},nm:'Ellipse',d:1},{ty:'fl',c:{a:0,k:[.9,.2,.5,1]},o:{a:0,k:100},r:1,nm:'Fill'}],ip:0,op:60,st:0,bm:0}]};
const dir=await mkdtemp(join(tmpdir(),'nico-media-test-'));
const app=await createApp({port:0,configPath:join(dir,'settings.json'),bridgeFactory:()=>({disconnect:async()=>{}})});
const browser=await chromium.launch({executablePath:browserPath(),headless:true,chromiumSandbox:true});
const errors=[],requests=[];
try{
  const context=await browser.newContext({viewport:{width:1350,height:759}});
  await context.route('https://cdn.discordapp.com/**',async route=>{
    const url=route.request().url();requests.push(url);
    if(url.includes('323456789012345678'))return route.fulfill({status:404,body:''});
    if(url.endsWith('.json'))return route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(lottie)});
    return route.fulfill({status:200,contentType:'image/png',body:png});
  });
  await context.route('https://media.discordapp.net/**',route=>{requests.push(route.request().url());return route.fulfill({status:200,contentType:'image/gif',body:gif});});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(overlayUrl(app,'debug=1'));
  await page.waitForFunction(()=>typeof window.lottie?.loadAnimation==='function');
  await page.waitForTimeout(300);
  const emit=(id,content,extra={})=>app.ingest({type:'comment',message:normalizeMessage({id,content,author:{id:'test'},...extra})});
  emit('standard','🙂 👍🏽 👨‍👩‍👧‍👦 🇯🇵 1️⃣ ❤️',{content_parsed:[{type:'unicodeEmoji',name:'slight_smile'}]});
  await page.locator('[data-id="standard"]').waitFor();
  assert.equal(await page.locator('[data-id="standard"]').innerText(),'🙂 👍🏽 👨‍👩‍👧‍👦 🇯🇵 1️⃣ ❤️');
  const standardX=await page.locator('[data-id="standard"]').evaluate(n=>new DOMMatrixReadOnly(getComputedStyle(n).transform).m41);
  await page.waitForTimeout(150);
  assert.ok(await page.locator('[data-id="standard"]').evaluate((n,x)=>new DOMMatrixReadOnly(getComputedStyle(n).transform).m41<x,standardX));
  emit('mixed','[ue yellow big] 😊 <:hello:123456789012345678> <a:dance:223456789012345678>');
  await page.waitForFunction(()=>document.querySelectorAll('[data-id="mixed"] .media-loaded').length===2);
  const mixed=page.locator('[data-id="mixed"]');
  assert.ok((await mixed.innerText()).includes('😊'));
  assert.equal(await mixed.evaluate(n=>getComputedStyle(n).color),'rgb(255, 255, 0)');
  assert.ok(requests.some(u=>u.includes('223456789012345678')&&u.includes('animated=true')));
  const before=await mixed.evaluate(n=>({w:n.offsetWidth,h:n.offsetHeight}));
  await page.waitForTimeout(120);assert.deepEqual(await mixed.evaluate(n=>({w:n.offsetWidth,h:n.offsetHeight})),before);
  emit('sticker-png','',{sticker_items:[{id:'423456789012345678',name:'PNG fixture',format_type:1}]});
  emit('sticker-apng','',{sticker_items:[{id:'523456789012345678',name:'APNG fixture',format_type:2}]});
  emit('sticker-gif','',{sticker_items:[{id:'623456789012345678',name:'GIF fixture',format_type:4}]});
  emit('sticker-lottie','',{sticker_items:[{id:'723456789012345678',name:'Lottie fixture',format_type:3}]});
  for(const id of ['sticker-png','sticker-apng','sticker-gif','sticker-lottie'])await page.locator(`[data-id="${id}"] .media-loaded`).waitFor();
  const canvas=page.locator('[data-id="sticker-lottie"] canvas');
  assert.equal(await canvas.count(),1);
  assert.ok(await canvas.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0)),'Lottie canvas has visible pixels');
  emit('failed','<:deleted:323456789012345678>');
  await page.locator('[data-id="failed"] .media-fallback').waitFor();
  await page.waitForTimeout(100);
  assert.equal(await page.locator('[data-id="failed"] img').count(),0);
  assert.equal(await page.locator('[data-id="failed"]').getAttribute('class'),'comment gothic');
  const nRequests=requests.length;
  emit('spoiler','||<:secret:823456789012345678>||');
  await page.locator('[data-id="spoiler"]').waitFor();
  assert.equal(await page.locator('[data-id="spoiler"] img').count(),0);
  assert.ok(!requests.some(u=>u.includes('823456789012345678')));
  await mkdir('test-results',{recursive:true});await page.screenshot({path:'test-results/media-overlay.png',omitBackground:true});
  for(const id of ['standard','mixed','sticker-png','sticker-apng','sticker-gif','sticker-lottie','failed','spoiler'])app.ingest({type:'delete',id});
  await page.locator('.comment').waitFor({state:'detached'});
  if(await page.evaluate(()=>typeof lottie.getRegisteredAnimations==='function')){
    assert.equal(await page.evaluate(()=>lottie.getRegisteredAnimations().length),0,'removed animations are destroyed');
  }
  assert.deepEqual(errors,[]);
  console.log('Media browser checks passed: Unicode/custom/animated emoji, sticker-only PNG/APNG/GIF/Lottie, fixed geometry, failure fallback, spoilers, cleanup.');
}finally{await browser.close();await app.close();await rm(dir,{recursive:true,force:true});}
