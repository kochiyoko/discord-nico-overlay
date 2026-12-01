import test from 'node:test';
import assert from 'node:assert/strict';
import { RpcReader, normalizeMessage, readFrame } from '../src/rpc.mjs';
import { parseStreamkitUrl, validateConfig } from '../src/config.mjs';
const channel='123456789012345678',ts='2026-11-25T00:00:00Z';
const msg=(id,text='本文')=>({id,content:text,author:{id:'u',username:'test'},timestamp:ts});
const dispatch=(evt,message,channelId=channel)=>({cmd:'DISPATCH',evt,data:{channel_id:channelId,message}});
test('URLは公式Chatだけを受け付け、招待コードは保存しない',()=>{
  const u=parseStreamkitUrl(`https://streamkit.discord.com/overlay/chat/${channel}/${channel}?invite_code=secret`);
  assert.equal(u.channelId,channel);assert.ok(!u.url.includes('invite'));
  for(const url of ['https://example.com/overlay/chat/1/2',`https://streamkit.discord.com/overlay/voice/${channel}/${channel}`])assert.throws(()=>parseStreamkitUrl(url));
  assert.throws(()=>validateConfig({duration:NaN}));assert.throws(()=>validateConfig({blockedUsers:['a'.repeat(201)]}));
});
test('初回履歴を流さず、新着は一度だけ、他チャンネルは除外',()=>{
  const events=[],statuses=[];const reader=new RpcReader(channel,{emit:e=>events.push(e),status:s=>statuses.push(s),now:()=>Date.parse(ts)});
  reader.sent({cmd:'GET_CHANNEL',nonce:'1',args:{channel_id:channel}});
  reader.received({cmd:'GET_CHANNEL',nonce:'1',data:{id:channel,name:'test',messages:[msg('old')]}});
  reader.sent({cmd:'SUBSCRIBE',evt:'MESSAGE_CREATE',nonce:'2',args:{channel_id:channel}});
  reader.received({cmd:'SUBSCRIBE',nonce:'2',data:{evt:'MESSAGE_CREATE'}});
  assert.equal(events.length,0);assert.equal(statuses.at(-1).state,'connected');
  reader.received(dispatch('MESSAGE_CREATE',msg('old')));
  reader.received(dispatch('MESSAGE_CREATE',msg('new')));
  reader.received(dispatch('MESSAGE_CREATE',msg('new')));
  reader.received(dispatch('MESSAGE_CREATE',msg('else'),'other'));
  reader.received(dispatch('MESSAGE_CREATE',{...msg('stale'),timestamp:'2020-01-01T00:00:00Z'}));
  assert.equal(events.length,1);assert.equal(events[0].message.id,'new');
});
test('同じ本文の別投稿は両方表示し、編集は取り消し、削除も通知する',()=>{
  const events=[];const reader=new RpcReader(channel,{emit:e=>events.push(e),status:()=>{},now:()=>Date.parse(ts)});
  reader.received(dispatch('MESSAGE_CREATE',msg('a')));reader.received(dispatch('MESSAGE_CREATE',msg('b')));
  reader.received(dispatch('MESSAGE_UPDATE',msg('a','編集後')));reader.received(dispatch('MESSAGE_DELETE',{id:'b'}));
  assert.deepEqual(events.map(e=>e.type),['comment','comment','delete','delete']);
});
test('解析済みメンション・絵文字・改行を平文化し、スポイラーを隠す',()=>{
  const m=normalizeMessage({...msg('x'),content_parsed:[{type:'mention',content:[{type:'text',content:'@名前'}]},
    {type:'emoji',alt:':party:'},{type:'br'},{type:'spoiler',content:'秘密'}]});
  assert.equal(m.text,'@名前:party:\n［ネタバレ］');
  assert.equal(normalizeMessage(msg('x','||秘密||')).text,'［ネタバレ］');
  assert.equal(readFrame('not json'),null);
});

test('静止・動くカスタム絵文字を識別し、Unicode絵文字も残す',()=>{
  const m=normalizeMessage(msg('custom','[red big] 😊 <:hello:123456789012345678> <a:dance:223456789012345678>'));
  assert.equal(m.runs.filter(r=>r.type==='emoji').length,2);
  assert.equal(m.runs.find(r=>r.id==='223456789012345678').animated,true);
  assert.ok(m.text.includes('😊 :hello: :dance:'));
  assert.ok(m.runs.find(r=>r.type==='emoji').src.startsWith('https://cdn.discordapp.com/emojis/'));
  const parsed=normalizeMessage({...msg('parsed'),content_parsed:[{type:'emoji',src:'https://cdn.discordapp.com/emojis/123456789012345678.gif',alt:':hello:'}]});
  assert.equal(parsed.runs[0].animated,true);
  assert.ok(parsed.runs[0].src.includes('animated=true'));
});

test('標準絵文字の異なる解析済みノードをUnicodeのまま保持する',()=>{
  for(const node of [
    {type:'emoji',name:'slight_smile',surrogates:'🙂'},
    {type:'unicodeEmoji',name:'slight_smile',surrogate:'🙂'},
    {type:'unicode_emoji',unicode:'🙂'},
    {type:'emoji',src:'/assets/emoji.svg',content:'🙂'},
    {type:'unknownEmojiNode',name:'slight_smile'},
  ]){
    const m=normalizeMessage({...msg('standard','🙂'),content_parsed:[node]});
    assert.equal(m.text,'🙂',node.type);
  }
});

test('肌色・ZWJ・国旗・キーキャップ・異体字を欠落させず、標準とカスタムを混在できる',()=>{
  const text='[big] 👍🏽 👨‍👩‍👧‍👦 🇯🇵 1️⃣ ❤️ <:hello:123456789012345678>';
  const m=normalizeMessage({...msg('combined',text),content_parsed:[{type:'text',content:'[big] '},
    {type:'emoji',name:'thumbsup'}, {type:'text',content:' '},
    {type:'emoji',src:'https://cdn.discordapp.com/emojis/123456789012345678.png',alt:':hello:'}]});
  assert.equal(m.text,'[big] 👍🏽 👨‍👩‍👧‍👦 🇯🇵 1️⃣ ❤️ :hello:');
  assert.equal(m.runs.filter(r=>r.type==='emoji').length,1);
  const hidden=normalizeMessage({...msg('hidden-standard','||🙂||'),content_parsed:[{type:'spoiler',content:'🙂'}]});
  assert.equal(hidden.text,'［ネタバレ］');
});

test('スタンプだけの投稿・新旧のフィールド・4形式を認識する',()=>{
  for(const format of [1,2,3,4]){
    const m=normalizeMessage({...msg(`sticker-${format}`,''),sticker_items:[{id:'123456789012345678',name:'Wave',format_type:format}]});
    assert.equal(m.text,'');assert.equal(m.stickers.length,1);assert.ok(m.filterText.includes('Wave'));
    assert.equal(m.stickers[0].format,format);
    assert.ok(m.stickers[0].src.endsWith(format===3?'.json':format===4?'.gif':'.png'));
    if(format===4)assert.ok(m.stickers[0].src.startsWith('https://media.discordapp.net/'));
  }
  const old=normalizeMessage({...msg('old-stickers',''),stickers:[{id:'123456789012345678',name:'旧',format_type:2}]});
  assert.equal(old.stickers[0].name,'旧');
});

test('外部画像・スポイラー画像・コード内の絵文字記法を画像として読まない',()=>{
  const spoiler=normalizeMessage(msg('hidden','||<:secret:123456789012345678>||'));
  assert.equal(spoiler.text,'［ネタバレ］');assert.equal(spoiler.runs.some(r=>r.type==='emoji'),false);
  const external=normalizeMessage({...msg('bad'),content_parsed:[{type:'emoji',src:'https://evil.example/emojis/123456789012345678.png',alt:':bad:'}]});
  assert.equal(external.runs.some(r=>r.type==='emoji'),false);
  const code=normalizeMessage({...msg('code'),content_parsed:[{type:'inlineCode',content:'<:text:123456789012345678>'}]});
  assert.equal(code.runs.some(r=>r.type==='emoji'),false);
  assert.equal(code.text,'<:text:123456789012345678>');
  const limit=normalizeMessage(msg('many','<:hello:123456789012345678>'.repeat(100)));
  assert.equal(limit.runs.filter(r=>r.type==='emoji').length,48);
});
