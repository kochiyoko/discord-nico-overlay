import { Layout, parseComment, RATIOS } from './engine.mjs';
import { richBody, splitRichText, stickerAsset } from './media.mjs';
import { appendAsset } from './media-dom.mjs';
import { gifAsset, messageGifs, stripGifLinks } from './gif.mjs';
import { sessionKey } from './access.mjs';
const CLIENT_VERSION=6;
const viewKey=sessionKey('view');
const viewerId=crypto.randomUUID();
const health={shown:0,gifs:0,gifLoaded:0,gifFailed:0,urlText:0};
const stage=document.querySelector('#stage'), diagnostic=document.querySelector('#diagnostic');
const params=new URLSearchParams(location.search);
const preview=params.get('preview')==='1';
const debug=params.get('debug')==='1';
const layout=new Layout();
const nodes=new Map();
const disposers=new Map();
let pending=[], dropped=0, rendered=0, source, reconnecting=false;
let config={fontSize:76,duration:4,fixedDuration:3,opacity:1,maxActive:80,overflow:'overlap',commands:true,showNames:false,enabled:true,delay:0};
const now=()=>performance.now()/1000;
function resize(){
  const scale=Math.min(innerWidth/layout.width,innerHeight/layout.height);
  stage.style.transform=`scale(${scale})`;
  stage.style.left=`${(innerWidth-layout.width*scale)/2}px`;
  stage.style.top=`${(innerHeight-layout.height*scale)/2}px`;
}
addEventListener('resize',resize); resize();
function removeNode(id){ for(const cleanup of disposers.get(id)||[])cleanup();disposers.delete(id);nodes.get(id)?.remove();nodes.delete(id); }
function remove(id){ removeNode(id);layout.remove(id);pending=pending.filter(x=>x.message.id!==id); }
function clear(){ for(const id of nodes.keys())removeNode(id);layout.clear();pending=[]; }
function show(message,t,remaining){
  if (!config.enabled) return;
  layout.prune(t);
  if(layout.active.length>=config.maxActive){dropped++;return;}
  const body=richBody(message);
  const stickers=(Array.isArray(message.stickers)?message.stickers:[]).slice(0,3).map(stickerAsset).filter(Boolean);
  let gifs=config.showGifs===false?[]:(Array.isArray(message.gifs)?message.gifs:[]).slice(0,3).map(gifAsset).filter(Boolean);
  if(!gifs.length&&config.showGifs!==false)gifs=messageGifs({content:body.text});
  // 表示側でも分割済み本文をまとめた後に除去する。旧形式の受信データにも対応。
  const parsed=parseComment(gifs.length||config.showGifs===false?stripGifLinks(body.text,gifs):body.text,config.commands);
  if(!parsed.text.trim()&&!stickers.length&&!gifs.length)return;
  const node=document.createElement('div');node.className=`comment ${parsed.font}`;
  node.dataset.id=message.id;
  const cleanups=[];
  if(config.showNames&&message.name)node.append(document.createTextNode(`${message.name}：`));
  for(const run of splitRichText(parsed.text,body.tokens)){
    if(run.type==='text')node.append(document.createTextNode(run.text));
    else appendAsset(node,run,cleanups);
  }
  for(const sticker of stickers)appendAsset(node,sticker,cleanups);
  for(const gif of gifs)appendAsset(node,gif,cleanups,status=>{if(status==='loaded')health.gifLoaded++;else health.gifFailed++;});
  node.style.fontSize=`${config.fontSize*RATIOS[parsed.size]}px`;
  node.style.color=parsed.color;node.style.opacity=config.opacity;
  const rgb=parsed.color.slice(1).match(/../g).map(v=>parseInt(v,16));
  if(rgb[0]*.299+rgb[1]*.587+rgb[2]*.114<65)node.classList.add('dark');
  node.style.visibility='hidden';stage.append(node);
  // CSSと同じフォント・改行・絵文字の実測矩形で衝突判定する。
  let width=node.offsetWidth,height=node.offsetHeight;
  const factor=Math.min(1,(layout.height-24)/height,parsed.position==='naka'?Infinity:(layout.width-24)/width);
  if(factor<1){node.style.fontSize=`${config.fontSize*RATIOS[parsed.size]*factor}px`;width=node.offsetWidth;height=node.offsetHeight;}
  const item=layout.place({id:message.id,width,height,position:parsed.position,
    duration:remaining??(parsed.position==='naka'?config.duration:config.fixedDuration)},t,config.overflow);
  if(!item){for(const cleanup of cleanups)cleanup();node.remove();dropped++;return;}
  node.style.top=`${item.y}px`;node.style.visibility='visible';
  nodes.set(message.id,node);disposers.set(message.id,cleanups);rendered++;
  health.shown++;health.gifs+=gifs.length;
  if(/https?:\/\/\S*(?:tenor|giphy|discordapp)/i.test(parsed.text))health.urlText++;
}
function receive(data){
  if(data.type==='config') {
    if(data.clientVersion&&data.clientVersion!==CLIENT_VERSION){location.reload();return;}
    config={...config,...data.config};clear();
  }
  else if(data.type==='clear')clear();
  else if(data.type==='delete')remove(data.id);
  else if(data.type==='enrich'&&!preview){
    const queued=pending.find(p=>p.message.id===data.message.id);
    if(queued){queued.message=data.message;return;}
    const current=layout.active.find(p=>p.id===data.message.id),t=now();
    if(current&&current.end>t){const remaining=current.end-t;remove(data.message.id);show(data.message,t,remaining);}
  }
  else if(data.type==='comment' && !preview){
    if(pending.length>=300){dropped++;return;}
    pending.push({message:data.message,due:now()+config.delay});
  }
}
function connect(){
  source=new EventSource(`/events?access=${encodeURIComponent(viewKey)}&viewer=${viewerId}&client=${CLIENT_VERSION}`);
  source.addEventListener('overlay',event=>receive(JSON.parse(event.data)));
  source.onopen=()=>{reconnecting=false;};
  source.onerror=()=>{reconnecting=true;clear();};
}
if(!preview&&viewKey){
  connect();
  setInterval(()=>fetch('/api/render-report',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${viewKey}`},
    body:JSON.stringify({viewer:viewerId,...health})}).catch(()=>{}),1500);
}
else if(preview){
  // プレビューは配信と独立。サンプルをOBSへ送らない。
  addEventListener('message',event=>{
    if(event.origin!==location.origin || event.source!==parent)return;
    if(event.data.type==='preview-comment')pending.push({message:event.data.message,due:now()});
    else if(event.data.type==='config')receive(event.data);
    else if(event.data.type==='clear')clear();
  });
  parent.postMessage({type:'preview-ready'},location.origin);
}
function draw(){
  const t=now();
  const due=pending.filter(x=>x.due<=t);pending=pending.filter(x=>x.due>t);
  for(const event of due) { if(t-event.due<2)show(event.message,t);else dropped++; }
  layout.prune(t);
  const live=new Set(layout.active.map(x=>x.id));
  for(const id of nodes.keys())if(!live.has(id))removeNode(id);
  for(const item of layout.active){nodes.get(item.id).style.transform=`translate3d(${item.x-item.velocity*(t-item.start)}px,0,0)`;}
  if(debug){diagnostic.style.display='block';diagnostic.textContent=`${preview?'PREVIEW':reconnecting?'RECONNECTING':'OVERLAY'} | active ${nodes.size} | rendered ${rendered} | dropped ${dropped}`;}
  requestAnimationFrame(draw);
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();});
requestAnimationFrame(draw);
