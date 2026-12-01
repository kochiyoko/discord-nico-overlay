import test from 'node:test';
import assert from 'node:assert/strict';
import { Layout, collides, parseComment } from '../public/engine.mjs';

test('装飾は明示的な先頭の角括弧だけで解釈し、本文と安全に分離する',()=>{
  assert.deepEqual(parseComment('[ue red big] 最高！'),{text:'最高！',position:'ue',size:'big',color:'#ff0000',font:'gothic'});
  assert.equal(parseComment('[memo] そのまま').text,'[memo] そのまま');
  assert.equal(parseComment('[red] a',false).text,'[red] a');
  assert.equal(parseComment('[#12ABef mincho] a').color,'#12abef');
  assert.equal(parseComment('[red background:url(x)] 本文').color,'#ffffff');
  assert.equal(parseComment('a\nb\nc\nd\ne').text,'a\nb\nc\nd');
  assert.equal(Array.from(parseComment('😀'.repeat(121)).text).length,120);
});

test('長いコメントは同じ4秒間でより速く進み、完全に退場する',()=>{
  const layout=new Layout();
  const short=layout.place({id:'a',width:100,height:80},0);
  const long=layout.place({id:'b',width:1000,height:80},0);
  assert.ok(long.velocity>short.velocity);
  assert.equal(short.x-short.velocity*4,-short.width);
  assert.equal(long.x-long.velocity*4,-long.width);
});

test('開始時には離れていても、短いコメントへの後続長文の追い付きを避ける',()=>{
  const layout=new Layout();
  const old=layout.place({id:'short',width:100,height:80},0);
  const next=layout.place({id:'long',width:1800,height:80},0.5);
  assert.notEqual(old.y,next.y);
  assert.equal(collides(old,{...next,y:old.y},0.5),true);
  assert.equal(collides(old,next,0.5),false);
});

test('十分に間隔が開いていれば同じ高さを再利用できる',()=>{
  const layout=new Layout();
  const old=layout.place({id:'long',width:900,height:80},0);
  const next=layout.place({id:'short',width:100,height:80},2);
  assert.equal(old.y,next.y);
});

test('上下固定も交差を避け、固定時間が過ぎると行を開放する',()=>{
  const layout=new Layout();
  const upper=layout.place({id:'u',width:600,height:90,position:'ue',duration:3},0);
  const lower=layout.place({id:'s',width:600,height:90,position:'shita',duration:3},0);
  assert.equal(upper.y,12);assert.equal(lower.y,978);
  const again=layout.place({id:'u2',width:600,height:90,position:'ue',duration:3},0);
  assert.ok(again.y>upper.y);
  layout.prune(3);assert.equal(layout.active.length,0);
});

test('空きがなければ弾幕か破棄を選べる',()=>{
  const layout=new Layout(400,200);
  layout.place({id:'a',width:200,height:170,position:'ue'},0);
  assert.equal(layout.place({id:'b',width:200,height:170,position:'ue'},0,'drop'),null);
  assert.equal(layout.place({id:'c',width:200,height:170,position:'ue'},0).overlap,true);
});

test('混在する500件の配置を時間刻みで検算し、非弾幕時に矩形が衝突しない',()=>{
  const layout=new Layout();let seed=17;const random=()=>((seed=(seed*1664525+1013904223)>>>0)/2**32);
  const accepted=[];
  for(let n=0;n<500;n++){
    const t=n*.13;
    const item=layout.place({id:String(n),width:50+random()*1700,height:40+random()*130,
      position:['naka','naka','naka','ue','shita'][Math.floor(random()*5)],duration:2+random()*6},t,'drop');
    if(!item)continue;
    for(const other of accepted){
      const end=Math.min(item.end,other.end);
      for(let tick=t;tick<end;tick+=.025){
        if(other.y+other.height<=item.y || item.y+item.height<=other.y)continue;
        const ax=other.x-other.velocity*(tick-other.start),bx=item.x-item.velocity*(tick-item.start);
        assert.ok(ax+other.width<=bx || bx+item.width<=ax,`${n} collided with ${other.id} at ${tick}`);
      }
    }
    accepted.push(item);
  }
  assert.ok(accepted.length>100);
});
