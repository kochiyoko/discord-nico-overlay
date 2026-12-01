import test from 'node:test';
import assert from 'node:assert/strict';
import { emojiAsset, emojiFromNode, stickerAsset, richBody, splitRichText } from '../public/media.mjs';
import { parseComment } from '../public/engine.mjs';

test('絵文字と装飾コマンド・改行・文字数制限を同時に扱う',()=>{
  const body=richBody({text:'[ue red big] こんにちは <:hello:123456789012345678> 😊\n次の行'});
  const parsed=parseComment(body.text);
  const pieces=splitRichText(parsed.text,body.tokens);
  assert.equal(parsed.position,'ue');assert.equal(parsed.size,'big');
  assert.ok(pieces.some(p=>p.type==='emoji'&&p.id==='123456789012345678'));
  assert.ok(pieces.some(p=>p.text?.includes('😊\n次の行')));
  const limited=richBody({text:'a'.repeat(120)+'<:hello:123456789012345678>'});
  assert.equal(splitRichText(parseComment(limited.text).text,limited.tokens).some(r=>r.type==='emoji'),false);
});

test('偽の内部トークン・任意URL・不正なIDは画像にならない',()=>{
  const body=richBody({text:'\ue000 <:hello:123456789012345678>'});
  const pieces=splitRichText(body.text,body.tokens);
  assert.ok(pieces[0].text.includes('�'));
  assert.equal(pieces.filter(p=>p.type==='emoji').length,1);
  assert.equal(emojiAsset('x/../../foo'),null);
  assert.equal(stickerAsset({id:'123456789012345678',format_type:99}),null);
  assert.equal(emojiFromNode({src:'https://cdn.discordapp.com.evil.example/emojis/123456789012345678.png'}),null);
  assert.equal(emojiFromNode({src:'https://cdn.discordapp.com/attachments/123456789012345678/foo.png'}),null);
  assert.equal(emojiFromNode({src:'data:image/svg+xml,<svg/>'}),null);
});
