import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../server.mjs';

test('ローカルHTTP/SSE: 認証・設定保存・NG・重複・停止・再接続の履歴非再送',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'nico-http-test-'));
  const app=await createApp({port:0,configPath:join(dir,'config.json'),bridgeFactory:()=>({disconnect:async()=>{},connect:async()=>{}})});
  const controller=new AbortController();
  try{
    const s=await(await fetch(app.base+'/api/state')).json();
    const post=(path,data,token=s.csrf)=>fetch(app.base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Overlay-Token':token},body:JSON.stringify(data)});
    assert.equal((await post('clear',{},'wrong')).status,403);
    assert.equal((await post('test-gif',{url:'https://evil.example/a.gif'})).status,400);
    assert.equal((await fetch(app.base+'/api/state',{headers:{Origin:'https://evil.example'}})).status,403);
    assert.equal((await fetch(app.base+'/.local/config.json')).status,404);
    const config={...s.config,blockedWords:['NG'],blockedUsers:['blocked']};
    assert.equal((await post('config',config)).status,200);
    const response=await fetch(app.base+'/events',{signal:controller.signal});const reader=response.body.getReader();
    const text=async()=>new TextDecoder().decode((await reader.read()).value);
    assert.ok((await text()).includes('"type":"config"'));
    const m={id:'a',text:'hello',userId:'normal',name:'test'};
    app.ingest({type:'comment',message:m});assert.ok((await text()).includes('hello'));
    app.ingest({type:'comment',message:m});app.ingest({type:'comment',message:{...m,id:'b',text:'NG禁止'}});
    app.ingest({type:'comment',message:{...m,id:'c',userId:'blocked'}});
    const after=await(await fetch(app.base+'/api/state')).json();assert.equal(after.received,3);assert.equal(after.filtered,2);
    await post('pause',{});assert.ok((await text()).includes('"enabled":false'));
    app.ingest({type:'comment',message:{...m,id:'d'}});
    assert.equal((await(await fetch(app.base+'/api/state')).json()).filtered,3);
    await post('clear',{});assert.ok((await text()).includes('"type":"clear"'));
    app.ingest({type:'delete',id:'a'});assert.ok((await text()).includes('"type":"delete"'));
    app.ingest({type:'enrich',message:{...m,id:'blocked-enrichment',userId:'blocked'}});
    assert.ok((await text()).includes('"type":"delete"'),'遅延したGIFでもNGを迂回できない');
    controller.abort();
    const retry=await fetch(app.base+'/events');const retryReader=retry.body.getReader();
    const initial=new TextDecoder().decode((await retryReader.read()).value);
    assert.ok(!initial.includes('hello'));await retryReader.cancel();
  }finally{controller.abort();await app.close();await rm(dir,{recursive:true,force:true});}
});
