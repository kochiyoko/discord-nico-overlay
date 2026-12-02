import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../server.mjs';
import { applicationPort, dataDirectory, assertRuntime } from '../src/runtime.mjs';
import { adminState, adminHeaders, eventsUrl } from './client.mjs';

test('ランチャー用の保存先とポートは明示した値を使い、不正なポートを拒否する',()=>{
  assert.equal(applicationPort({}),4173);
  assert.equal(applicationPort({PORT:'43173'}),43173);
  for(const PORT of ['0','-1','65536','abc'])assert.throws(()=>applicationPort({PORT}));
  assert.equal(dataDirectory({NICO_DATA_DIR:'test-settings'}),'test-settings');
  assert.ok(dataDirectory({LOCALAPPDATA:'user-data'}).endsWith(join('user-data','DiscordNicoOverlay')));
  for(const version of ['24.22.1','24.22.3','22.23.5','25.9.0'])assert.throws(()=>assertRuntime(version));
  for(const version of ['24.23.0','24.24.0','26.13.1','26.14.0'])assert.doesNotThrow(()=>assertRuntime(version));
});

test('アプリ識別・GIF設定保存・保護された終了操作とSSE終了',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'nico-lifecycle-'));let requested=0,app;
  app=await createApp({port:0,configPath:join(dir,'config.json'),bridgeFactory:()=>({disconnect:async()=>{}}),
    onShutdown:async()=>{requested++;await app.close();}});
  try{
    const health=await(await fetch(app.base+'/api/health')).json();assert.equal(health.app,'discord-nico-overlay');
    const s=await adminState(app);
    const post=(path,data,token=s.csrf)=>fetch(app.base+path,{method:'POST',headers:{...adminHeaders(app),'Content-Type':'application/json','X-Overlay-Token':token},body:JSON.stringify(data)});
    assert.equal((await post('/api/shutdown',{},'wrong')).status,403);assert.equal(requested,0);
    assert.equal((await post('/api/config',{...s.config,showGifs:false})).status,200);
    assert.equal((await adminState(app)).config.showGifs,false);
    const response=await fetch(eventsUrl(app)),reader=response.body.getReader();await reader.read();
    assert.equal((await post('/api/shutdown',{})).status,200);
    while(!(await reader.read()).done){}
    assert.equal(requested,1);
    await app.close();
    await assert.rejects(fetch(app.base+'/api/health'));
  }finally{await app.close();await rm(dir,{recursive:true,force:true});}
});
