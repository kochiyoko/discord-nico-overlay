import test from 'node:test';
import assert from 'node:assert/strict';
import { gifAsset, messageGifs, validateGifBytes, GIF_LIMITS } from '../public/gif.mjs';
import { normalizeMessage, RpcReader } from '../src/rpc.mjs';
const id='123456789012345678',channel='223456789012345678';
const url='https://cdn.discordapp.com/attachments/123456789012345678/223456789012345678/test.gif?ex=123&hm=test';
const link='https://tenor.com/view/test-gif-1234';
const embed={type:'gifv',url:link,video:{url:'https://media.tenor.com/fixture/tenor.mp4',width:320,height:180}};

test('GIFの実ヘッダー・フレーム数・論理キャンバスの総画素量に上限を設ける',()=>{
  const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
  assert.deepEqual(validateGifBytes(gif),{width:1,height:1,frames:1});
  assert.throws(()=>validateGifBytes(Buffer.from('<svg onload="alert(1)"/>')));
  const huge=Buffer.from(gif);huge[6]=0;huge[7]=32;assert.throws(()=>validateGifBytes(huge));
  const start=gif.indexOf(0x2c,13),frame=gif.subarray(start,-1);
  assert.throws(()=>validateGifBytes(Buffer.concat([gif.subarray(0,start),...Array.from({length:GIF_LIMITS.frames+1},()=>frame),Buffer.from([0x3b])])));
  const canvas=Buffer.from(gif.subarray(0,start));canvas[6]=0;canvas[7]=8;canvas[8]=0;canvas[9]=4;
  assert.throws(()=>validateGifBytes(Buffer.concat([canvas,...Array.from({length:16},()=>frame),Buffer.from([0x3b])])),'小さな差分フレームでも大きな論理キャンバスを予算計算する');
  assert.equal(gifAsset({id:'large',src:url,size:GIF_LIMITS.bytes+1}),null);
});

test('添付GIF・GIFのみの投稿・GIFピッカーの無音動画形式を認識する',()=>{
  const a=normalizeMessage({id,content:'',attachments:[{id:'file',filename:'test.gif',content_type:'image/gif',url,width:320,height:180}]});
  assert.equal(a.gifs.length,1);assert.equal(a.gifs[0].src,url);assert.equal(a.text,'');
  const m=normalizeMessage({id,content:`[big] ${link}`,embeds:[embed]});
  assert.equal(m.gifs[0].playback,'video');assert.equal(m.text,'[big] ');assert.ok(m.filterText.includes(link));
  assert.equal(m.gifs[0].ratio,320/180);
});

test('GIFの短縮URLやCDN URLを残さず、他のリンクと説明文は保持する',()=>{
  const m=normalizeMessage({id,content:'[big] ここすき https://tenor.com/short.gif https://example.com/info',embeds:[embed]});
  assert.equal(m.text,'[big] ここすき  https://example.com/info');
  assert.equal(m.gifs[0].alt,'GIF');
  const direct=normalizeMessage({id,content:'https://media.tenor.com/fixture/a.gif',embeds:[{type:'gifv',url:'https://media.tenor.com/fixture/a.gif',video:embed.video}]});
  assert.equal(direct.gifs.length,1);assert.equal(direct.text,'');
});

test('解析済みURLが複数ノードに分割されていても文字列を残さない',()=>{
  const split=normalizeMessage({id,content:url,content_parsed:[
    {type:'text',content:'https://'},
    {type:'strong',content:[{type:'text',content:'cdn.discordapp.com'}]},
    {type:'text',content:url.slice('https://cdn.discordapp.com'.length)},
  ]});
  assert.equal(split.gifs.length,1);assert.equal(split.text,'');
  const mixed=normalizeMessage({id,content:`説明 ${url}`,content_parsed:[{type:'text',content:'説明 https://'}, {type:'text',content:url.slice(8)}]});
  assert.equal(mixed.text,'説明 ');
});

test('GIFリンクの表示名や添付ラベルを流さず、説明文・通常リンクは保持する',()=>{
  for (const node of [
    {type:'link',target:url,content:'test.gif'},
    {type:'text',content:'test.gif'},
  ]) {
    const m=normalizeMessage({id,content:url,content_parsed:[node]});
    assert.equal(m.gifs.length,1);assert.equal(m.text,'');
    assert.ok(m.filterText.includes(url),'NG判定には元のURLを保持する');
  }
  const attachment=normalizeMessage({id,content:'',attachments:[{id:'a',filename:'test.gif',url}],
    content_parsed:[{type:'link',target:url,content:'test.gif'}]});
  assert.equal(attachment.text,'');assert.equal(attachment.gifs.length,1);
  for (const key of ['target','href','url']) {
    const m=normalizeMessage({id,content:`[big] 説明 ${url} https://example.com`,content_parsed:[
      {type:'text',content:'[big] 説明 '},
      {type:'link',[key]:url,content:'test.gif'},
      {type:'text',content:' '},
      {type:'link',target:'https://example.com',content:'通常リンク'},
    ]});
    assert.equal(m.text,'[big] 説明  通常リンク');
  }
  const literal=normalizeMessage({id,content:`test.gif ${url}`,content_parsed:[
    {type:'text',content:'test.gif '},{type:'link',target:url,content:'test.gif'},
  ]});
  assert.equal(literal.text,'test.gif ','説明文に書いたファイル名は保持する');
});

test('MarkdownのGIFリンクは表示名も消し、署名付きURLを壊さない',()=>{
  for (const target of [url,`<${url}>`]) {
    const m=normalizeMessage({id,content:`[test.gif](${target})`});
    assert.equal(m.gifs.length,1);assert.equal(m.gifs[0].src,url);assert.equal(m.text,'');
  }
  const m=normalizeMessage({id,content:`説明 [test.gif](${url}) [通常](https://example.com/info)`});
  assert.equal(m.text,'説明  [通常](https://example.com/info)');
});

test('スポイラー・任意サイト・普通の動画はGIFとして流さない',()=>{
  assert.equal(messageGifs({attachments:[{id:'x',filename:'SPOILER_test.gif',url}]}).length,0);
  assert.equal(messageGifs({content:`||${link}||`,embeds:[embed]}).length,0);
  assert.equal(gifAsset({id:'bad',src:'https://evil.example/a.gif'}),null);
  assert.equal(gifAsset({id:'bad',src:'http://media.tenor.com/a.gif'}),null);
  assert.equal(gifAsset({id:'bad',src:'https://media.tenor.com.evil.example/a.gif'}),null);
  assert.equal(messageGifs({embeds:[{...embed,type:'video'}]}).length,0);
  assert.equal(messageGifs({content:'https://media.tenor.com/fixture/a.gif'}).length,1);
});

test('遅れて届いたGIFプレビューは新着だけを補完し、編集・履歴では再生しない',()=>{
  const events=[];let time=Date.parse('2026-11-28T00:00:00Z');
  const reader=new RpcReader(channel,{emit:e=>events.push(e),status:()=>{},now:()=>time});
  const send=(evt,message)=>reader.received({cmd:'DISPATCH',evt,data:{channel_id:channel,message}});
  send('MESSAGE_CREATE',{id,content:link,author:{id:'user'},timestamp:new Date(time).toISOString(),embeds:[]});
  time+=500;send('MESSAGE_UPDATE',{id,embeds:[embed]});
  assert.deepEqual(events.map(e=>e.type),['comment']);assert.equal(events[0].message.gifs.length,1);
  send('MESSAGE_UPDATE',{id,embeds:[embed]});assert.equal(events.length,1);
  send('MESSAGE_UPDATE',{id,content:'編集後'});assert.equal(events.at(-1).type,'delete');
  send('MESSAGE_UPDATE',{id,embeds:[embed]});assert.notEqual(events.at(-1).type,'enrich');
  send('MESSAGE_UPDATE',{id:'history',content:link,embeds:[embed]});
  assert.equal(events.filter(e=>e.type==='enrich').length,0);
  reader.dispose();
});

test('本文のない添付プレースホルダーもGIFデータ到着後に一度だけ表示する',()=>{
  const events=[];const reader=new RpcReader(channel,{emit:e=>events.push(e),status:()=>{}});
  const send=(evt,message)=>reader.received({cmd:'DISPATCH',evt,data:{channel_id:channel,message}});
  send('MESSAGE_CREATE',{id,content:'',attachments:[]});assert.equal(events.length,0);
  send('MESSAGE_UPDATE',{id,attachments:[{id:'file',filename:'test.gif',url}]});
  assert.equal(events.length,1);assert.equal(events[0].type,'comment');assert.equal(events[0].message.gifs.length,1);
  reader.dispose();
});
