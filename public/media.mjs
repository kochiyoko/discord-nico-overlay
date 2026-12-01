// Discordの公開アセットだけを扱う。投稿内の任意URLを画像として読み込まない。
const ID = /^\d{15,22}$/;
const EMOJI = /<(a?):([^:\s<>]{1,64}):(\d{15,22})>/g;
export const MAX_INLINE_MEDIA = 48;
const TOKEN_START = 0xe000;

export function emojiAsset(id, name = 'emoji', animated = false) {
  if (!ID.test(String(id))) return null;
  return { type: 'emoji', id: String(id), alt: `:${String(name).replace(/^:|:$/g, '').slice(0, 64)}:`,
    animated: Boolean(animated), src: `https://cdn.discordapp.com/emojis/${id}.webp?size=64${animated ? '&animated=true' : ''}` };
}

export function emojiFromNode(node) {
  let id = node.id ?? node.emojiId ?? node.emoji_id;
  let animated = Boolean(node.animated);
  if (node.src) {
    try {
      const url = new URL(node.src);
      const match = url.pathname.match(/^\/emojis\/(\d{15,22})\.(?:png|gif|webp|jpe?g|avif)$/i);
      if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        !['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname) || !match) return null;
      id = match[1]; animated ||= url.pathname.endsWith('.gif') || url.searchParams.get('animated') === 'true';
    } catch { return null; }
  }
  return emojiAsset(id, node.alt ?? node.name ?? 'emoji', animated);
}

export function textRuns(value, media = true) {
  const text = String(value ?? '').replace(/\|\|[\s\S]*?\|\|/g, '［ネタバレ］');
  if (!media) return [{ type: 'text', text }];
  const runs = [];
  let start = 0;
  for (const match of text.matchAll(EMOJI)) {
    if (match.index > start) runs.push({ type: 'text', text: text.slice(start, match.index) });
    runs.push(emojiAsset(match[3], match[2], Boolean(match[1])));
    start = match.index + match[0].length;
  }
  if (start < text.length) runs.push({ type: 'text', text: text.slice(start) });
  return runs;
}

export function stickerAsset(value) {
  if (!value || !ID.test(String(value.id))) return null;
  const id = String(value.id), format = Number(value.format_type ?? value.format ?? 1);
  if (![1, 2, 3, 4].includes(format)) return null;
  const name = String(value.name || 'スタンプ').slice(0, 80);
  const src = format === 4 ? `https://media.discordapp.net/stickers/${id}.gif`
    : `https://cdn.discordapp.com/stickers/${id}.${format === 3 ? 'json' : 'png'}`;
  return { type: 'sticker', id, name, alt: `［${name}］`, format, format_type: format, src };
}

export function messageStickers(message) {
  const found = new Map();
  for (const item of [...(Array.isArray(message.sticker_items) ? message.sticker_items : []),
    ...(Array.isArray(message.stickers) ? message.stickers : []),
    ...(Array.isArray(message.sticker_ids) ? message.sticker_ids.map(id => ({ id })) : [])].slice(0, 12)) {
    const asset = stickerAsset(item);
    if (asset && !found.has(asset.id)) found.set(asset.id, asset);
  }
  return [...found.values()].slice(0, 3);
}

// 絵文字を1文字のトークンへ置き換えてから、既存の装飾・行数・文字数制限を適用する。
// 投稿に含まれる私用領域文字は置換し、内部トークンと取り違えない。
export function richBody(message) {
  const source = Array.isArray(message.runs) ? message.runs : textRuns(message.text);
  const tokens = [];
  let text = '';
  for (const run of source.slice(0, 512)) {
    const asset = run.type === 'emoji' ? emojiFromNode(run) : null;
    if (asset && tokens.length < MAX_INLINE_MEDIA) {
      text += String.fromCodePoint(TOKEN_START + tokens.length); tokens.push(asset);
    } else {
      text += String(run.text ?? run.alt ?? '').replace(/[\ue000-\ue02f]/g, '�');
    }
  }
  return { text, tokens };
}

export function splitRichText(text, tokens) {
  return String(text).split(/([\ue000-\ue02f])/u).filter(Boolean).map(part => {
    const index = part.codePointAt(0) - TOKEN_START;
    return part.length === 1 && tokens[index] ? tokens[index] : { type: 'text', text: part };
  });
}
