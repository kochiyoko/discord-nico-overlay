import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { DEFAULTS, validateConfig } from './src/config.mjs';
import { StreamkitBridge } from './src/bridge.mjs';
import { normalizeMessage } from './src/rpc.mjs';
import { gifUrl } from './public/gif.mjs';
import { APP_ID, dataDirectory, assertRuntime } from './src/runtime.mjs';
import { ACCESS_VERSION, loadAccess, bearer, sameKey, validKey, healthProof } from './src/access.mjs';
const CLIENT_VERSION=6;
const { version } = JSON.parse(await readFile(new URL('./package.json',import.meta.url),'utf8'));

export async function createApp({port=Number(process.env.PORT || 4173),configPath,bridgeFactory,onShutdown}={}) {
  const root=dirname(fileURLToPath(import.meta.url));
  const file=configPath || join(dataDirectory(),'config.json');
  const access=await loadAccess(join(dirname(file),'auth'));
  let config={...DEFAULTS};
  try {config=validateConfig(JSON.parse(await readFile(file,'utf8')));} catch(error) {
    if(error.code!=='ENOENT')console.warn('設定ファイルを読み込めません。初期設定で起動します。');
  }
  const clients=new Set(),seen=new Map(),renderers=new Map();
  const csrf=randomBytes(24).toString('hex');
  let status={state:'disconnected',detail:'Streamkitに接続してください',channelName:''},received=0,filtered=0;
  const broadcast=data=>{
    if(data.type==='status')return;
    const display=data.type==='config'?{type:'config',config:displayConfig(data.config),clientVersion:CLIENT_VERSION}
      :['comment','enrich'].includes(data.type)?{type:data.type,message:displayMessage(data.message,config.showNames)}:data;
    const frame=`event: overlay\ndata: ${JSON.stringify(display)}\n\n`;
    for(const response of clients)if(!response.write(frame)){response.destroy();clients.delete(response);}
  };
  const setStatus=value=>{status={...status,...value};bridge.markConnected?.(status.state==='connected');broadcast({type:'status',status});};
  const ingest=event=>{
    if(!['comment','enrich'].includes(event.type)){broadcast(event);return;}
    const m=event.message;
    if(event.type==='comment'){
      if(seen.has(m.id))return;
      seen.set(m.id,true);if(seen.size>10000)seen.delete(seen.keys().next().value);
      received++;
    }
    if(!config.enabled || m.blocked || (config.ignoreBots&&m.bot) || config.blockedUsers.includes(m.userId) ||
      config.blockedWords.some(w=>(m.filterText||m.text).toLocaleLowerCase().includes(w.toLocaleLowerCase()))){
      if(event.type==='comment')filtered++;else broadcast({type:'delete',id:m.id});return;
    }
    broadcast(event);
  };
  const bridge=bridgeFactory?bridgeFactory(ingest,setStatus):new StreamkitBridge(ingest,setStatus);
  const staticFiles=new Map([
    ['/','index.html'],['/app.mjs','app.mjs'],['/styles.css','styles.css'],
    ['/overlay.html','overlay.html'],['/renderer.mjs','renderer.mjs'],['/engine.mjs','engine.mjs'],
    ['/media.mjs','media.mjs'],['/media-dom.mjs','media-dom.mjs'],
    ['/gif.mjs','gif.mjs'],
    ['/access.mjs','access.mjs'],
  ]);
  let base;
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('X-Frame-Options',req.url?.split('?')[0]==='/overlay.html'?'SAMEORIGIN':'DENY');
    const json=(data,code=200)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
    try {
      if(req.headers.host!==new URL(base).host){json({error:'invalid host'},403);return;}
      if(req.headers.origin && req.headers.origin!==base){json({error:'invalid origin'},403);return;}
      const parsedUrl=new URL(req.url,base),path=parsedUrl.pathname;
      if(req.method==='GET' && path==='/api/health'){
        const challenge=parsedUrl.searchParams.get('challenge');
        json({app:APP_ID,version,accessVersion:ACCESS_VERSION,...(validKey(challenge)?{proof:healthProof(access.admin,challenge,base)}:{})});return;
      }
      const token=bearer(req),admin=sameKey(token,access.admin),viewer=sameKey(token,access.viewer);
      if((path.startsWith('/api/')&&path!=='/api/render-report'&&!admin)||
        (path==='/api/render-report'&&!viewer)) {json({error:'認証が必要です。Start.cmdから操作画面を開いてください。'},401);return;}
      if(req.method==='GET' && path==='/api/state'){json({app:APP_ID,version,config,status,received,filtered,viewers:clients.size,csrf,base,overlayUrl:`${base}/overlay.html#view=${access.viewer}`,diagnostics:bridge.diagnostics || {},renderers:[...renderers.values()]});return;}
      if(req.method==='GET' && path==='/events'){
        if(!sameKey(parsedUrl.searchParams.get('access'),access.viewer)){json({error:'表示用の認証が必要です。'},401);return;}
        if(clients.size>=32){json({error:'Too many viewers'},429);return;}
        res.writeHead(200,{'Content-Type':'text/event-stream','Connection':'keep-alive','X-Accel-Buffering':'no'});
        res.write(`event: overlay\ndata: ${JSON.stringify({type:'config',config:displayConfig(config),clientVersion:CLIENT_VERSION})}\n\n`);
        const query=parsedUrl.searchParams,viewerId=query.get('viewer');
        if(viewerId&&/^[a-f0-9-]{36}$/i.test(viewerId))renderers.set(viewerId,{client:Number(query.get('client'))||0,obs:/OBS/i.test(req.headers['user-agent']||''),shown:0,gifs:0,gifLoaded:0,gifFailed:0,urlText:0});
        clients.add(res);req.on('close',()=>{clients.delete(res);if(viewerId)renderers.delete(viewerId);});return;
      }
      if(req.method==='POST' && path==='/api/render-report'){
        let body='';for await(const chunk of req){body+=chunk;if(body.length>2048){json({error:'too large'},413);return;}}
        const report=JSON.parse(body||'{}'),entry=renderers.get(report.viewer);
        if(!entry){json({error:'unknown viewer'},403);return;}
        for(const key of ['shown','gifs','gifLoaded','gifFailed','urlText'])if(Number.isSafeInteger(report[key])&&report[key]>=0)entry[key]=report[key];
        json({ok:true});return;
      }
      if(req.method==='POST' && path.startsWith('/api/')){
        if(req.headers['x-overlay-token']!==csrf || !req.headers['content-type']?.startsWith('application/json')){json({error:'ページを再読み込みしてください。'},403);return;}
        let body='';for await(const chunk of req){body+=chunk;if(body.length>32000){json({error:'入力が長すぎます。'},413);return;}}
        const input=JSON.parse(body||'{}');
        if(path==='/api/shutdown'){
          if(!onShutdown){json({error:'この起動方法では画面から終了できません。'},409);return;}
          config.enabled=false;broadcast({type:'clear'});json({ok:true});
          setImmediate(()=>Promise.resolve(onShutdown()).catch(()=>console.error('終了処理を完了できませんでした。')));return;
        }
        if(path==='/api/test-gif'){
          if(typeof input.url!=='string'||input.url.length>2048||!gifUrl(input.url))throw new Error('対応するGIFのURLを指定してください。');
          const sample=normalizeMessage({id:`local-gif-test-${Date.now()}-${randomBytes(4).toString('hex')}`,
            content:input.url,author:{id:'local-test',username:'表示テスト'},timestamp:new Date().toISOString()});
          ingest({type:'comment',message:sample});json({ok:true});return;
        }
        if(path==='/api/config'){
          const next=validateConfig(input);
          if(next.streamkitUrl!==config.streamkitUrl){await bridge.disconnect();seen.clear();}
          await mkdir(dirname(file),{recursive:true});await writeFile(file,JSON.stringify(next,null,2),'utf8');config=next;
          broadcast({type:'config',config});json({ok:true});return;
        }
        if(path==='/api/connect'){
          if(!config.streamkitUrl)throw new Error('先にChat Widget URLを保存してください。');
          await bridge.connect(config.streamkitUrl);json({ok:true});return;
        }
        if(path==='/api/disconnect'){await bridge.disconnect();broadcast({type:'clear'});json({ok:true});return;}
        if(path==='/api/clear'){broadcast({type:'clear'});json({ok:true});return;}
        if(path==='/api/pause'){
          config.enabled=!config.enabled;broadcast({type:'config',config});json({ok:true,enabled:config.enabled});return;
        }
        json({error:'not found'},404);return;
      }
      if(req.method==='GET' && path==='/vendor/lottie-light-canvas.min.js'){
        res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});
        res.end(await readFile(join(root,'node_modules/lottie-web/build/player/lottie_light_canvas.min.js')));return;
      }
      if(req.method==='GET' && staticFiles.has(path)){
        const name=staticFiles.get(path),content=await readFile(join(root,'public',name));
        const gifSources='https://cdn.discordapp.com/attachments/ https://media.discordapp.net/attachments/ https://images-ext-1.discordapp.net/external/ https://images-ext-2.discordapp.net/external/ https://media.tenor.com https://c.tenor.com https://media.giphy.com https://media0.giphy.com https://media1.giphy.com https://media2.giphy.com https://media3.giphy.com https://media4.giphy.com';
        res.setHeader('Content-Security-Policy',`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://cdn.discordapp.com/stickers/ ${gifSources}; frame-src 'self'; frame-ancestors ${path==='/overlay.html'?"'self'":"'none'"}; img-src 'self' data: blob: https://cdn.discordapp.com/emojis/ https://cdn.discordapp.com/stickers/ https://media.discordapp.net/stickers/ ${gifSources}; media-src blob:; base-uri 'none'; form-action 'none'`);
        res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'});res.end(content);return;
      }
      json({error:'not found'},404);
    } catch(error){json({error:error instanceof SyntaxError?'入力を読み取れませんでした。':error.message},400);}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  base=`http://127.0.0.1:${server.address().port}`;
  const heartbeat=setInterval(()=>{for(const client of clients)client.write(': heartbeat\n\n');},15000);heartbeat.unref();
  let closing;
  return {base,server,ingest,adminUrl:`${base}/#admin=${access.admin}`,overlayUrl:`${base}/overlay.html#view=${access.viewer}`,close(){return closing ||= (async()=>{clearInterval(heartbeat);await bridge.disconnect(false);for(const c of clients)c.end();await new Promise(resolve=>{server.close(resolve);server.closeIdleConnections();});})();}};
}

if(process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) {
  try{assertRuntime();}catch(error){console.error(error.message);process.exit(1);}
  const shutdown=async()=>{await app.close();process.exit(0);};
  const app=await createApp({onShutdown:shutdown});
  console.log(`Discord Nico Overlay: ${app.base}\n操作画面はStart.cmdから開いてください。\n終了: Ctrl+C`);
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,shutdown);
}

export function displayConfig(config){
  const keys=['fontSize','duration','fixedDuration','opacity','maxActive','overflow','commands','showNames','showGifs','enabled','delay'];
  return Object.fromEntries(keys.map(k=>[k,config[k]]));
}
function displayMessage(m,names){
  const {id,text,runs,stickers,gifs}=m;
  return {id,text,runs,stickers,gifs,...(names?{name:m.name}:{})};
}
