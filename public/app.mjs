import { sessionKey } from './access.mjs';
const adminKey=sessionKey('admin');
const $=id=>document.getElementById(id),preview=$('preview');
let csrf='',config={},busy=false,ended=false,sampleId=0;
const numeric=['fontSize','duration','fixedDuration','opacity','delay','maxActive'];
const bools=['commands','showNames','ignoreBots','showGifs'];
const samples=['ここすき','この曲めっちゃいい！','うおおおおおお','8888888888888888','ｗｗｗｗｗｗ','[cyan] きたああああ！','[ue yellow big] 最高！！','[shita small] みんなで見られるの楽しい','長いコメントは、短いコメントより速く流れます。','[pink] かわいい','[blue big] ！？'];
function notice(text,error=false){$('notice').textContent=text;$('notice').className=`visible${error?' error':''}`;clearTimeout(notice.timer);notice.timer=setTimeout(()=>$('notice').className='',6000);}
async function state(){const response=await fetch('/api/state',{headers:{Authorization:`Bearer ${adminKey}`}});if(!response.ok)throw new Error('Start.cmdから操作画面を開き直してください。');return response.json();}
async function api(path,input={}){const response=await fetch(`/api/${path}`,{method:'POST',headers:{Authorization:`Bearer ${adminKey}`,'Content-Type':'application/json','X-Overlay-Token':csrf},body:JSON.stringify(input)});const data=await response.json();if(!response.ok)throw new Error(data.error);return data;}
function readForm(){const next={...config,streamkitUrl:$('streamkitUrl').value.trim(),overflow:$('overflow').value};for(const key of numeric)next[key]=Number($(key).value);for(const key of bools)next[key]=$(key).checked;for(const key of ['blockedUsers','blockedWords'])next[key]=$(key).value.split('\n').map(v=>v.trim()).filter(Boolean);return next;}
function previewConfig(){const next=readForm();for(const key of ['fontSize','duration','opacity'])$(`${key}-out`).value=next[key];preview.contentWindow?.postMessage({type:'config',config:next},location.origin);}
function fill(value){config=value;$('streamkitUrl').value=value.streamkitUrl;for(const key of numeric)$(key).value=value[key];for(const key of bools)$(key).checked=value[key];$('overflow').value=value.overflow;for(const key of ['blockedUsers','blockedWords'])$(key).value=value[key].join('\n');previewConfig();}
function updateStatus(data){const labels={connected:'受信中',disconnected:'未接続',connecting:'接続中',waiting:'認可を確認',error:'接続エラー'};$('status').textContent=labels[data.status.state]||'未接続';$('status').className=`status ${data.status.state}`;$('detail').textContent=(data.status.channelName?`#${data.status.channelName} · `:'')+data.status.detail;$('counts').textContent=`受信 ${data.received} · 除外 ${data.filtered}`;$('pause').textContent=data.config.enabled?'表示を一時停止':'表示を再開';config.enabled=data.config.enabled;}
async function action(fn){if(busy||ended)return;busy=true;for(const id of ['save','connect','disconnect'])$(id).disabled=true;try{await fn();}catch(error){notice(error.message,true);}finally{busy=false;if(!ended)for(const id of ['save','connect','disconnect'])$(id).disabled=false;}}
async function save(){await api('config',readForm());const data=await state();fill(data.config);updateStatus(data);}
$('save').onclick=()=>action(async()=>{await save();notice('設定を保存しました。');});
$('connect').onclick=()=>action(async()=>{await save();$('detail').textContent='Streamkitの専用ウィンドウを開いています…';await api('connect');updateStatus(await state());notice('専用ウィンドウを起動しました。必要に応じてDiscordの認可を行ってください。');});
$('disconnect').onclick=()=>action(async()=>{await api('disconnect');updateStatus(await state());});
$('pause').onclick=()=>action(async()=>{await api('pause');updateStatus(await state());});
$('clear').onclick=()=>action(async()=>{await api('clear');notice('配信中のコメントと表示待ちを消去しました。');});
$('shutdown').onclick=()=>action(async()=>{await api('shutdown');ended=true;clearInterval(init.poll);$('status').textContent='終了しました';$('status').className='status';$('detail').textContent='アプリを終了しました。このタブを閉じてください。';for(const id of ['save','connect','disconnect','pause','clear','shutdown'])$(id).disabled=true;notice('アプリを終了しました。');});
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('obs-url').value);notice('OBS用URLをコピーしました。');}catch{$('obs-url').select();notice('URLを選択しました。Ctrl+Cでコピーしてください。');}};
function sample(text){preview.contentWindow?.postMessage({type:'preview-comment',message:{id:`preview-${++sampleId}`,text:text||samples[(sampleId-1)%samples.length],name:'プレビュー'}},location.origin);}
$('sample').onclick=()=>sample();$('burst').onclick=()=>{for(let i=0;i<45;i++)sample(i%3===0?'うおおおおおおおお':'888888888888');};
$('test-form').onsubmit=e=>{e.preventDefault();sample($('test-text').value.trim()||'テストコメント');};
for(const key of [...numeric,...bools,'overflow'])$(key).addEventListener('input',previewConfig);
addEventListener('message',event=>{if(event.origin===location.origin&&event.source===preview.contentWindow&&event.data.type==='preview-ready'&&config.fontSize)previewConfig();});
async function init(){const data=await state();csrf=data.csrf;fill(data.config);updateStatus(data);$('version').textContent=`v${data.version}`;$('obs-url').value=data.overlayUrl;init.poll=setInterval(async()=>{try{updateStatus(await state());}catch{$('status').textContent='サーバー停止';$('status').className='status error';}},2000);setInterval(()=>{if($('auto').checked && !document.hidden)sample();},1100);setTimeout(()=>{if($('auto').checked)sample('コメントがここを流れます →');},500);}
init().catch(error=>notice(error.message,true));
