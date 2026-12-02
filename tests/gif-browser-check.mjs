import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { createApp } from '../server.mjs';
import { browserPath } from '../src/bridge.mjs';
import { normalizeMessage } from '../src/rpc.mjs';
import { adminState, adminHeaders } from './client.mjs';

const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
const video=await readFile(new URL('./fixtures/gif-video.mp4',import.meta.url));
const dir=await mkdtemp(join(tmpdir(),'nico-gif-test-'));
const app=await createApp({port:0,configPath:join(dir,'settings.json'),bridgeFactory:()=>({disconnect:async()=>{}})});
const browser=await chromium.launch({executablePath:browserPath(),headless:true,chromiumSandbox:true});
const errors=[];
try{
  const context=await browser.newContext({viewport:{width:1350,height:759}});
  const requested=[];
  await context.route('https://cdn.discordapp.com/attachments/**',r=>{requested.push(r.request().url());return r.fulfill({status:200,contentType:'image/gif',headers:{'Access-Control-Allow-Origin':'*'},body:gif});});
  await context.route('https://media.tenor.com/**',r=>r.fulfill({status:200,contentType:'video/mp4',headers:{'Access-Control-Allow-Origin':'*'},body:video}));
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(app.overlayUrl);await page.waitForTimeout(300);
  const base={author:{id:'tester'}};
  app.ingest({type:'comment',message:normalizeMessage({...base,id:'upload',content:'',attachments:[{
    id:'file',filename:'test.gif',url:'https://cdn.discordapp.com/attachments/123456789012345678/223456789012345678/test.gif',width:300,height:150}]})});
  await page.locator('[data-id="upload"] .gif-token.media-loaded img').waitFor();
  const upload=page.locator('[data-id="upload"]');
  const size=await upload.locator('.gif-token').evaluate(n=>({w:n.offsetWidth,h:n.offsetHeight}));
  assert.ok(Math.abs(size.w/size.h-2)<.05,'GIFの縦横比を保つ');
  const x=await upload.evaluate(n=>new DOMMatrixReadOnly(getComputedStyle(n).transform).m41);
  await page.waitForTimeout(150);assert.ok(await upload.evaluate((n,x)=>new DOMMatrixReadOnly(getComputedStyle(n).transform).m41<x,x));
  const link='https://tenor.com/view/test-123';
  app.ingest({type:'comment',message:normalizeMessage({...base,id:'picker',content:link})});
  await page.locator('[data-id="picker"]').waitFor();
  app.ingest({type:'enrich',message:normalizeMessage({...base,id:'picker',content:link,embeds:[{
    type:'gifv',url:link,video:{url:'https://media.tenor.com/fixture/tenor.mp4',width:64,height:64}}]})});
  const movie=page.locator('[data-id="picker"] video');
  await page.locator('[data-id="picker"] .media-loaded').waitFor();
  assert.ok(await movie.evaluate(v=>v.muted&&v.defaultMuted&&v.loop&&v.autoplay&&!v.controls));
  const time=await movie.evaluate(v=>v.currentTime);await page.waitForTimeout(250);
  assert.ok(await movie.evaluate((v,t)=>v.currentTime!==t,time),'GIFピッカーの動画が再生されている');
  assert.ok(!(await page.locator('[data-id="picker"]').innerText()).includes('https://'));
  // 受信側にgifsがない旧形式でも、表示側で安全な直接GIF URLを拾う。
  app.ingest({type:'comment',message:{id:'legacy',text:'https://cdn.discordapp.com/attachments/123456789012345678/223456789012345678/test.gif',runs:[{type:'text',text:'https://'}, {type:'text',text:'cdn.discordapp.com/attachments/123456789012345678/223456789012345678/test.gif'}]}});
  await page.locator('[data-id="legacy"] .gif-token.media-loaded').waitFor();
  assert.ok(!(await page.locator('[data-id="legacy"]').innerText()).includes('https://'));
  // Discordの解析済みリンクがURLをファイル名へ短縮する場合。
  const labeledUrl='https://cdn.discordapp.com/attachments/123456789012345678/223456789012345678/test.gif?ex=123&hm=signature';
  for (const [id,content,content_parsed] of [
    ['filename',labeledUrl,[{type:'link',target:labeledUrl,content:'test.gif'}]],
    ['caption',`説明 ${labeledUrl}`,[{type:'text',content:'説明 '},{type:'link',target:labeledUrl,content:'test.gif'}]],
    ['markdown',`[test.gif](${labeledUrl})`,undefined],
  ]) {
    app.ingest({type:'comment',message:normalizeMessage({...base,id,content,content_parsed})});
    const n=page.locator(`[data-id="${id}"]`);
    await n.locator('.gif-token.media-loaded img').waitFor();
    assert.equal(await n.evaluate(n=>[...n.childNodes].filter(c=>c.nodeType===Node.TEXT_NODE).map(c=>c.textContent).join('')),id==='caption'?'説明 ':'');
    assert.ok((await n.locator('img').getAttribute('src')).startsWith('blob:'));
    assert.ok(requested.includes(labeledUrl),'署名を保持して画像を取得する');
    assert.ok(!(await n.innerText()).includes('.gif'),'ファイル名を表示しない');
  }
  app.ingest({type:'delete',id:'picker'});await movie.waitFor({state:'detached'});
  const s=await adminState(app);
  await fetch(app.base+'/api/config',{method:'POST',headers:{...adminHeaders(app),'Content-Type':'application/json','X-Overlay-Token':s.csrf},body:JSON.stringify({...s.config,delay:1})});
  app.ingest({type:'comment',message:normalizeMessage({...base,id:'pending',content:link})});
  app.ingest({type:'enrich',message:normalizeMessage({...base,id:'pending',content:link,embeds:[{type:'gifv',url:link,video:{url:'https://media.tenor.com/fixture/tenor.mp4'}}]})});
  await page.locator('[data-id="pending"] video').waitFor();
  await fetch(app.base+'/api/config',{method:'POST',headers:{...adminHeaders(app),'Content-Type':'application/json','X-Overlay-Token':s.csrf},body:JSON.stringify({...s.config,delay:0,showGifs:false})});
  app.ingest({type:'comment',message:normalizeMessage({...base,id:'gif-disabled',content:'説明 '+link,embeds:[{type:'gifv',url:link,video:{url:'https://media.tenor.com/fixture/tenor.mp4'}}]})});
  await page.locator('[data-id="gif-disabled"]').waitFor();
  assert.equal(await page.locator('[data-id="gif-disabled"]').innerText(),'説明 ');
  assert.equal(await page.locator('[data-id="gif-disabled"] .gif-token').count(),0);
  assert.deepEqual(errors,[]);
  console.log('GIF browser checks passed: GIF-only attachments, aspect ratio, movement, delayed embed enrichment, muted loop playback, queued updates, deletion.');
}finally{await browser.close();await app.close();await rm(dir,{recursive:true,force:true});}
