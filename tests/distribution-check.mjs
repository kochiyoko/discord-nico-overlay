import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

if(process.platform!=='win32')throw new Error('Windows distribution checks require Windows.');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const {version}=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const zipName=`discord-nico-overlay-v${version}-windows-x64.zip`;
const zip=join(root,'dist',zipName),checksums=await readFile(join(root,'dist','SHA256SUMS.txt'),'utf8');
assert.equal(createHash('sha256').update(await readFile(zip)).digest('hex'),checksums.trim().split(/\s+/)[0]);
const temp=await mkdtemp(join(tmpdir(),'nico 配布 test-'));
const extract=join(temp,'展開した アプリ');
const run=(exe,args,options={})=>new Promise((resolve,reject)=>{
  const child=execFile(exe,args,{windowsHide:true,timeout:30000,...options},(error,stdout,stderr)=>{
    if(error){error.stdout=stdout;error.stderr=stderr;reject(error);}else resolve({stdout,stderr});
  });child.stdin?.end();
});
const freePort=async()=>{
  const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));
  const port=listener.address().port;await new Promise(r=>listener.close(r));return port;
};
const walk=async(dir,prefix='')=>{const list=[];for(const e of await readdir(dir,{withFileTypes:true})){const rel=prefix+e.name;list.push(rel);if(e.isDirectory())list.push(...await walk(join(dir,e.name),rel+'/'));}return list;};
const port=await freePort(),base=`http://127.0.0.1:${port}`;
const env={...process.env,PORT:String(port),NICO_DATA_DIR:join(temp,'user data'),NICO_NO_OPEN:'1',
  PATH:`${process.env.SystemRoot}\\System32;${process.env.SystemRoot}`};
delete env.NODE_OPTIONS;
let appFolder,runtime;
const stop=async()=>{if(runtime)await run(runtime,[join(appFolder,'launcher.mjs'),'stop'],{cwd:appFolder,env}).catch(()=>{});};
try{
  // Avoid inheriting a PowerShell 7 Archive module into Windows PowerShell 5.1 on CI.
  await run('powershell.exe',['-NoProfile','-Command',"$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:NICO_TEST_ZIP, $env:NICO_TEST_EXTRACT); if (-not (Get-ChildItem -LiteralPath $env:NICO_TEST_EXTRACT)) { throw 'Archive extraction was empty' }"],
    {env:{...process.env,NICO_TEST_ZIP:zip,NICO_TEST_EXTRACT:extract}});
  const folders=await readdir(extract);assert.equal(folders.length,1);
  appFolder=join(extract,folders[0]);runtime=join(appFolder,'runtime','node.exe');
  const files=await walk(appFolder);
  assert.ok(!files.some(f=>/(^|\/)(?:\.local|\.git|browser-profile|test-results|research)(?:\/|$)/.test(f)));
  assert.ok(!files.some(f=>/\.log$/.test(f)));assert.ok(!files.includes('config.json'));
  for(const file of ['Start.cmd','Stop.cmd','README.md','COMMANDS.md','CHANGELOG.md','LICENSE',
    'licenses/NODE-LICENSE.txt','licenses/PLAYWRIGHT-LICENSE','licenses/PLAYWRIGHT-NOTICE',
    'licenses/PLAYWRIGHT-ThirdPartyNotices.txt','licenses/LOTTIE-LICENSE.md'])assert.ok(files.includes(file),file);
  const expectedNode=(await readFile(join(root,'.node-version'),'utf8')).trim();
  assert.equal((await run(runtime,['--version'],{env})).stdout.trim(),'v'+expectedNode);
  await run(process.env.ComSpec||'C:\\Windows\\System32\\cmd.exe',['/d','/c','Start.cmd'],{cwd:appFolder,env});
  const access=JSON.parse(await readFile(join(env.NICO_DATA_DIR,'auth','keys.json'),'utf8'));
  const state=async()=>{const r=await fetch(base+'/api/state',{headers:{Authorization:`Bearer ${access.admin}`}});assert.equal(r.status,200);return r.json();};
  const initial=await state();assert.equal(initial.version,version);assert.equal(initial.config.streamkitUrl,'');
  assert.equal(initial.status.state,'disconnected');
  await run(process.env.ComSpec||'C:\\Windows\\System32\\cmd.exe',['/d','/c','Start.cmd'],{cwd:appFolder,env});
  assert.equal((await state()).csrf,initial.csrf,'二重起動で別プロセスを作らない');
  const post=(path,data)=>fetch(base+path,{method:'POST',headers:{Authorization:`Bearer ${access.admin}`,'Content-Type':'application/json','X-Overlay-Token':initial.csrf},body:JSON.stringify(data)});
  assert.equal((await post('/api/config',{...initial.config,fontSize:84,showGifs:false})).status,200);
  const persisted=JSON.parse(await readFile(join(env.NICO_DATA_DIR,'config.json'),'utf8'));assert.equal(persisted.fontSize,84);
  await run(process.env.ComSpec||'C:\\Windows\\System32\\cmd.exe',['/d','/c','Stop.cmd'],{cwd:appFolder,env});
  await assert.rejects(fetch(base+'/api/health'));
  await run(runtime,[join(appFolder,'launcher.mjs'),'start','--no-open'],{cwd:appFolder,env});
  assert.equal((await state()).config.fontSize,84);assert.equal((await state()).config.showGifs,false);
  await stop();
  let sawSecret=false;
  const fake=http.createServer(async(req,res)=>{if(req.headers.authorization)sawSecret=true;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({app:'discord-nico-overlay',accessVersion:1,proof:'f'.repeat(64)}));});
  await new Promise(r=>fake.listen(port,'127.0.0.1',r));
  try{
    for(const command of ['start','stop'])await assert.rejects(run(runtime,[join(appFolder,'launcher.mjs'),command,'--no-open'],{cwd:appFolder,env}));
    assert.equal(sawSecret,false,'偽のアプリ識別応答へ管理用の鍵を渡さない');
  }finally{await new Promise(r=>fake.close(r));}
  const other=http.createServer((req,res)=>{res.writeHead(404);res.end('another app');});
  await new Promise(r=>other.listen(port,'127.0.0.1',r));
  try{
    for(const command of ['start','stop'])await assert.rejects(run(runtime,[join(appFolder,'launcher.mjs'),command,'--no-open'],{cwd:appFolder,env}));
    assert.equal(await(await fetch(base)).text(),'another app','ポート競合した別アプリを終了しない');
  }finally{await new Promise(r=>other.close(r));}
  console.log(`Distribution checks passed: SHA-256, notices, clean contents, bundled runtime without PATH Node.js, Japanese/spaced folder, Start/Stop.cmd, duplicate launch, saved settings, restart, unrelated port collision. ${files.length} entries.`);
}finally{await stop();await rm(temp,{recursive:true,force:true});}
