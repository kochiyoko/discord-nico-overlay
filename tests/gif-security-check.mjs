import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createApp } from '../server.mjs';
import { browserPath } from '../src/bridge.mjs';
import { normalizeMessage } from '../src/rpc.mjs';
import { GIF_LIMITS } from '../public/gif.mjs';
import { adminHeaders, adminState } from './client.mjs';
const dir=await mkdtemp(join(tmpdir(),'nico-gif-security-'));
const app=await createApp({port:0,configPath:join(dir,'config.json'),bridgeFactory:()=>({disconnect:async()=>{}})});
const browser=await chromium.launch({executablePath:browserPath(),headless:true,chromiumSandbox:true});
const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
let forbiddenRequests=0,burstRequests=0;
try{
  const context=await browser.newContext({viewport:{width:1350,height:759}});
  await context.route('https://untrusted.invalid/**',r=>{forbiddenRequests++;return r.abort();});
  await context.route('https://cdn.discordapp.com/attachments/**',async r=>{
    const u=r.request().url();let body=gif;
    if(u.endsWith('/redirect.gif'))return r.fulfill({status:302,headers:{'Access-Control-Allow-Origin':'*',Location:'https://untrusted.invalid/attack.gif'}});
    if(u.endsWith('/header-large.gif'))body=Buffer.concat([gif,Buffer.alloc(GIF_LIMITS.bytes)]);
    if(u.endsWith('/dimensions.gif')){body=Buffer.from(gif);body[6]=0;body[7]=32;}
    if(u.endsWith('/svg.gif'))body=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="globalThis.__xss=1"/>');
    if(u.includes('/hold-')){burstRequests++;await new Promise(r=>setTimeout(r,400));}
    return r.fulfill({status:200,contentType:'image/gif',headers:{'Access-Control-Allow-Origin':'*'},body});
  });
  const page=await context.newPage();await page.goto(app.overlayUrl);await page.waitForTimeout(200);
  const emit=id=>app.ingest({type:'comment',message:normalizeMessage({id,content:`https://cdn.discordapp.com/attachments/123/456/${id}.gif`,author:{id:'synthetic'}})});
  for(const id of ['header-large','dimensions','svg','redirect'])emit(id);
  await page.waitForTimeout(350);
  for(const id of ['header-large','dimensions','svg','redirect'])assert.equal(await page.locator(`[data-id="${id}"] .media-loaded`).count(),0);
  assert.equal(forbiddenRequests,0);assert.equal(await page.evaluate(()=>globalThis.__xss),undefined);
  // Verify streamed bytes are bounded even if the server omits Content-Length.
  await page.evaluate(limit=>{
    const original=globalThis.fetch;globalThis.__cancelled=false;
    globalThis.fetch=(url,options)=>String(url).endsWith('/stream-large.gif')?Promise.resolve(new Response(new ReadableStream({start(c){c.enqueue(new Uint8Array(limit+1));},cancel(){globalThis.__cancelled=true;}}),{headers:{'Content-Type':'image/gif'}})):original(url,options);
  },GIF_LIMITS.bytes);
  emit('stream-large');await page.waitForFunction(()=>globalThis.__cancelled);
  assert.equal(await page.locator('[data-id="stream-large"] .media-loaded').count(),0);
  const s=await adminState(app),clear=()=>fetch(app.base+'/api/clear',{method:'POST',headers:{...adminHeaders(app),'Content-Type':'application/json','X-Overlay-Token':s.csrf},body:'{}'});
  await clear();await page.waitForTimeout(50);
  for(let i=0;i<20;i++)emit('hold-'+i);
  await page.waitForTimeout(150);assert.ok(burstRequests<=GIF_LIMITS.loading);
  await page.waitForTimeout(500);assert.ok(await page.locator('.gif-token.media-loaded').count()<=GIF_LIMITS.visible);
  await clear();await page.waitForTimeout(50);emit('normal');await page.locator('[data-id="normal"] .media-loaded').waitFor();
  console.log('GIF security checks passed: declared/streamed byte limits, pixel limits, SVG and redirect rejection, concurrent loading/display limits, cancellation and budget recovery.');
}finally{await browser.close();await app.close();await rm(dir,{recursive:true,force:true});}
