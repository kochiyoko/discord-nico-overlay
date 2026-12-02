import { spawn } from 'node:child_process';
import { openSync, closeSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { APP_ID, applicationPort, dataDirectory, assertRuntime } from './src/runtime.mjs';
import { randomBytes } from 'node:crypto';
import { loadAccess, writeStartPage, healthProof, sameKey, ACCESS_VERSION } from './src/access.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const base=`http://127.0.0.1:${applicationPort()}`;
const command=process.argv[2] || 'start';
const authDirectory=join(dataDirectory(),'auth');
let access;
async function inspect(){
  try {
    const challenge=randomBytes(32).toString('hex');
    const r=await fetch(`${base}/api/health?challenge=${challenge}`,{signal:AbortSignal.timeout(1000)});
    if(!r.ok)return 'occupied';
    const health=await r.json().catch(()=>null);
    return health?.app===APP_ID&&health.accessVersion===ACCESS_VERSION&&sameKey(health.proof,healthProof(access.admin,challenge,base))?'running':'occupied';
  }catch(error){return error.cause?.code==='ECONNREFUSED'?'stopped':'occupied';}
}
async function openControl(){
  const startPage=await writeStartPage(authDirectory,base,access);
  if(process.argv.includes('--no-open')||process.env.NICO_NO_OPEN==='1')return;
  if(process.platform==='win32'){
    const child=spawn(join(process.env.SystemRoot||'C:\\Windows','System32','rundll32.exe'),['url.dll,FileProtocolHandler',startPage],{detached:true,windowsHide:true,stdio:'ignore'});
    child.on('error',()=>console.log('操作画面を開けませんでした。Start.cmdから起動し直してください。'));child.unref();
  }
}
async function start(){
  const state=await inspect();
  if(state==='occupied')throw new Error(`ポート${applicationPort()}は別のアプリで使用中です。既存のオーバーレイなどを終了してから起動してください。`);
  if(state==='running'){console.log('起動済みです。認証付きの操作画面を開きます。');await openControl();return;}
  const data=dataDirectory();await mkdir(data,{recursive:true});
  const out=openSync(join(data,'server-out.log'),'w'),err=openSync(join(data,'server-error.log'),'w');
  let child;
  try {child=spawn(process.execPath,[join(root,'server.mjs')],{cwd:root,env:process.env,detached:true,windowsHide:true,stdio:['ignore',out,err]});}
  finally{closeSync(out);closeSync(err);}
  let failed=false;child.on('error',()=>{failed=true;});child.unref();
  for(let i=0;i<60;i++){
    if(await inspect()==='running'){console.log('起動しました。OBS用URLは操作画面からコピーしてください。');await openControl();return;}
    if(failed||child.exitCode!==null)break;
    await delay(250);
  }
  child.kill();
  throw new Error(`起動できませんでした。${join(data,'server-error.log')}を確認してください。`);
}
async function stop(){
  const state=await inspect();
  if(state==='stopped'){console.log('すでに終了しています。');return;}
  if(state==='occupied')throw new Error('別のアプリが使用中のため、停止操作を行いませんでした。');
  const s=await(await fetch(base+'/api/state',{headers:{Authorization:`Bearer ${access.admin}`}})).json();
  const response=await fetch(base+'/api/shutdown',{method:'POST',headers:{Authorization:`Bearer ${access.admin}`,'Content-Type':'application/json','X-Overlay-Token':s.csrf},body:'{}'});
  if(!response.ok)throw new Error('終了操作に失敗しました。操作画面から終了してください。');
  for(let i=0;i<80;i++){if(await inspect()==='stopped'){console.log('終了しました。');return;}await delay(250);}
  throw new Error('終了処理が続いています。少し待ってから確認してください。');
}
try {
  assertRuntime();
  access=await loadAccess(authDirectory);
  if(command==='start')await start();
  else if(command==='stop')await stop();
  else throw new Error('start または stop を指定してください。');
}catch(error){console.error(error.message);process.exitCode=1;}
