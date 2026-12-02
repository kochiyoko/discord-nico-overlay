import { randomBytes, timingSafeEqual, createHmac, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, lstat, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const execute=promisify(execFile);
export const ACCESS_VERSION=1;
export function validKey(value){return typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);}
export function sameKey(value,expected){return validKey(value)&&validKey(expected)&&timingSafeEqual(Buffer.from(value,'hex'),Buffer.from(expected,'hex'));}
export function bearer(req){return /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'')?.[1];}
export function healthProof(key,challenge,base){return createHmac('sha256',key).update(`nico-health-v1:${base}:${challenge}`).digest('hex');}

const windowsAcl=`$ErrorActionPreference='Stop'
$user=[System.Security.Principal.WindowsIdentity]::GetCurrent().User
$system=[System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')
foreach($path in (ConvertFrom-Json $env:NICO_ACL_TARGETS)) {
  $directory=[IO.Directory]::Exists($path)
  if($directory){$acl=[System.Security.AccessControl.DirectorySecurity]::new()}else{$acl=[System.Security.AccessControl.FileSecurity]::new()}
  $acl.SetOwner($user)
  $acl.SetAccessRuleProtection($true,$false)
  foreach($sid in @($user,$system)){
    if($directory){$rule=[System.Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')}
    else{$rule=[System.Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','Allow')}
    $acl.AddAccessRule($rule)
  }
  if($directory){[IO.Directory]::SetAccessControl($path,$acl)}else{[IO.File]::SetAccessControl($path,$acl)}
}`;
async function protect(paths){
  const existing=[];
  for(const path of paths){
    try{const s=await lstat(path);if(s.isSymbolicLink()||(!s.isFile()&&!s.isDirectory()))throw new Error('Invalid credential path');existing.push({path,directory:s.isDirectory()});}
    catch(error){if(error.code!=='ENOENT')throw error;}
  }
  if(process.platform==='win32'){
    const powershell=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    try{await execute(powershell,['-NoProfile','-NonInteractive','-Command',windowsAcl],{windowsHide:true,
      env:{...process.env,NICO_ACL_TARGETS:JSON.stringify(existing.map(p=>p.path))},timeout:10000});}
    catch{throw new Error('認証情報のアクセス権を設定できません。ユーザー専用のローカルフォルダーを使用してください。');}
  }else for(const item of existing)await chmod(item.path,item.directory?0o700:0o600);
}
export async function loadAccess(directory){
  await mkdir(directory,{recursive:true,mode:0o700});
  const file=join(directory,'keys.json');
  await protect([directory,file,join(directory,'open.html')]);
  const fresh={format:ACCESS_VERSION,admin:randomBytes(32).toString('hex'),viewer:randomBytes(32).toString('hex')};
  try{await writeFile(file,JSON.stringify(fresh),{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST')throw error;}
  // A simultaneous second launch can observe a file while the first launch is writing it.
  for(let i=0;i<10;i++){
    try{
      const data=JSON.parse(await readFile(file,'utf8'));
      if(data.format===ACCESS_VERSION&&validKey(data.admin)&&validKey(data.viewer)&&data.admin!==data.viewer)return data;
    }catch{}
    await delay(50);
  }
  throw new Error('認証情報を読み込めません。既存の認証ファイルを確認してください。');
}
export async function writeStartPage(directory,base,access){
  const url=new URL(base);if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.pathname!=='/'||!validKey(access.admin))throw new Error('Invalid control URL');
  url.hash=`admin=${access.admin}`;
  const script=`if(window.top===window.self&&!window.opener)location.replace(${JSON.stringify(url.href)});`;
  const hash=createHash('sha256').update(script).digest('base64');
  const file=join(directory,'open.html');
  await protect([directory,file]);
  await writeFile(file,`<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; base-uri 'none'"><title>Discord Nico Overlay</title><p>操作画面を開いています。開かない場合はStart.cmdから起動し直してください。</p><script>${script}</script>`,{mode:0o600});
  // Only the path, never the administrative key, is put on the browser command line.
  return pathToFileURL(file).href;
}
