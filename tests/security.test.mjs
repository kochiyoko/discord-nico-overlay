import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createApp } from '../server.mjs';
import { loadAccess, writeStartPage, healthProof, sameKey } from '../src/access.mjs';
import { adminState, adminHeaders, adminKey, viewKey, eventsUrl } from './client.mjs';

test('認証鍵は独立・永続・利用者専用で、破損時は認証なしへ戻らない',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'nico-access-test-')),auth=join(dir,'auth');
  try{
    const a=await loadAccess(auth),b=await loadAccess(auth);
    assert.equal(a.admin,b.admin);assert.equal(a.viewer,b.viewer);assert.notEqual(a.admin,a.viewer);
    assert.ok(sameKey(a.admin,b.admin));assert.ok(!sameKey('',a.admin));assert.ok(!sameKey(a.viewer,a.admin));
    assert.notEqual(healthProof(a.admin,'a'.repeat(64),'http://127.0.0.1:1'),healthProof(a.admin,'a'.repeat(64),'http://127.0.0.1:2'));
    const start=await writeStartPage(auth,'http://127.0.0.1:4173',a);
    assert.ok(start.startsWith('file:'));assert.ok(!start.includes(a.admin),'ブラウザー起動引数に管理鍵を入れない');
    assert.ok((await readFile(join(auth,'open.html'),'utf8')).includes('window.top===window.self'));
    if(process.platform==='win32'){
      const script=`$ErrorActionPreference='Stop';$user=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;$acl=[IO.Directory]::GetAccessControl($env:NICO_TEST_AUTH);$file=[IO.File]::GetAccessControl((Join-Path $env:NICO_TEST_AUTH 'keys.json'));@{protected=$acl.AreAccessRulesProtected;user=$user;directory=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])|ForEach-Object{$_.IdentityReference.Value});file=@($file.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])|ForEach-Object{$_.IdentityReference.Value})}|ConvertTo-Json -Compress`;
      const {stdout}=await promisify(execFile)(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,env:{...process.env,NICO_TEST_AUTH:auth}});
      const acl=JSON.parse(stdout);assert.equal(acl.protected,true);
      for(const list of [acl.directory,acl.file])assert.deepEqual([...list].sort(),[acl.user,'S-1-5-18'].sort());
    }else assert.equal((await stat(join(auth,'keys.json'))).mode&0o777,0o600);
    await writeFile(join(auth,'keys.json'),'{}');await assert.rejects(loadAccess(auth));
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('匿名アクセス・表示鍵による管理操作を拒否し、表示接続に私的な設定を配らない',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'nico-auth-http-'));
  const app=await createApp({port:0,configPath:join(dir,'config.json'),bridgeFactory:()=>({disconnect:async()=>{}})});
  const controller=new AbortController();
  try{
    for(const path of ['/api/state','/events','/api/render-report','/api/shutdown'])assert.equal((await fetch(app.base+path)).status,401);
    assert.equal((await fetch(app.base+'/api/state?access='+adminKey(app))).status,401,'URLクエリーで管理認証しない');
    for(let i=0;i<32;i++)assert.equal((await fetch(app.base+'/events')).status,401);
    const s=await adminState(app);assert.equal(s.viewers,0);
    const post=(path,data,key=adminKey(app),csrf=s.csrf)=>fetch(app.base+path,{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json','X-Overlay-Token':csrf},body:JSON.stringify(data)});
    assert.equal((await fetch(app.base+'/api/state',{headers:{Authorization:`Bearer ${viewKey(app)}`}})).status,401);
    for(const path of ['/api/config','/api/shutdown','/api/pause'])assert.equal((await post(path,{},viewKey(app))).status,401);
    assert.equal((await post('/api/clear',{},adminKey(app),'wrong')).status,403);
    assert.equal((await fetch(app.base+'/api/clear',{method:'POST',headers:{'Content-Type':'application/json','X-Overlay-Token':s.csrf},body:'{}'})).status,401);
    assert.ok(!JSON.stringify(s).includes(adminKey(app)));assert.ok(s.overlayUrl.includes(viewKey(app)));
    const privateConfig={...s.config,blockedWords:['AUDIT-PRIVATE-NG'],blockedUsers:['AUDIT-PRIVATE-USER'],streamkitUrl:'https://streamkit.discord.com/overlay/chat/123456789012345678/223456789012345678'};
    assert.equal((await post('/api/config',privateConfig)).status,200);
    assert.equal((await fetch(app.base+'/events?access='+adminKey(app))).status,401);
    const response=await fetch(eventsUrl(app),{signal:controller.signal}),reader=response.body.getReader();
    const first=new TextDecoder().decode((await reader.read()).value);
    for(const field of ['blockedWords','blockedUsers','streamkitUrl','csrf','AUDIT-PRIVATE','admin'])assert.ok(!first.includes(field),field);
    app.ingest({type:'comment',message:{id:'safe',text:'VISIBLE',name:'PRIVATE-NAME',userId:'PRIVATE-ID',filterText:'RAW-PRIVATE-FIELD'}});
    const message=new TextDecoder().decode((await reader.read()).value);
    assert.ok(message.includes('VISIBLE'));assert.ok(!message.includes('PRIVATE'));
    const health=await(await fetch(app.base+'/api/health?challenge='+'a'.repeat(64))).json();
    assert.equal(health.proof,healthProof(adminKey(app),'a'.repeat(64),app.base));
    const index=await fetch(app.base),overlay=await fetch(app.base+'/overlay.html');
    assert.ok(index.headers.get('content-security-policy').includes("frame-ancestors 'none'"));assert.equal(index.headers.get('x-frame-options'),'DENY');
    assert.ok(overlay.headers.get('content-security-policy').includes("frame-ancestors 'self'"));assert.equal(overlay.headers.get('x-frame-options'),'SAMEORIGIN');
  }finally{controller.abort();await app.close();await rm(dir,{recursive:true,force:true});}
});
