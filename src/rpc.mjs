import { emojiFromNode, textRuns, messageStickers, MAX_INLINE_MEDIA } from '../public/media.mjs';
import { messageGifs, waitsForGifPreview, stripGifLinks, isGifLink } from '../public/gif.mjs';
// 公式Streamkitが受信するRPCのみを読み取る。認証情報や生フレームは保存しない。
export function readFrame(payload) {
  if (typeof payload !== 'string' || payload.length > 2_000_000) return null;
  try { return JSON.parse(payload); } catch { return null; }
}

export function plainContent(node, depth = 0) {
  if (depth > 20 || node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(x => plainContent(x, depth + 1)).join('');
  if (typeof node !== 'object') return '';
  if (node.type === 'spoiler') return '［ネタバレ］';
  if (node.type === 'emoji') return node.alt || '';
  if (node.type === 'br' || node.type === 'newline') return '\n';
  return plainContent(node.content ?? node.text ?? '', depth + 1);
}

export function normalizeMessage(message) {
  if (!message || typeof message.id !== 'string') return null;
  const raw = String(message.content ?? '').slice(0, 16000);
  const parsed = message.content_parsed;
  const gifs = messageGifs(message);
  const usableParsed = parsed && (!Array.isArray(parsed) || parsed.length > 0);
  // 生本文のスポイラー境界も先に隠し、内部の画像を読み込ませない。
  let source = raw.includes('||') ? textRuns(raw) : usableParsed ? contentRuns(parsed, 0, true, { nodes: 0, gifs }) : textRuns(raw);
  // Discordの解析済みノードはクライアント世代で変わる。標準絵文字が失われた
  // 場合は生本文のUnicodeを使い、肌色・ZWJ・国旗・異体字セレクターも保持する。
  const visibleRaw = raw.replace(/\|\|[\s\S]*?\|\|/g, '［ネタバレ］');
  const parsedText = source.map(r => r.type === 'text' ? r.text : r.alt).join('');
  const unicode = standardEmojiSequences(visibleRaw);
  const parsedUnicode = standardEmojiSequences(parsedText);
  if (unicode.length && unicode.join('\0') !== parsedUnicode.join('\0')) source = textRuns(visibleRaw);
  // URLだけの本文は、解析済みノードが短縮したファイル名を返しても画像だけにする。
  // 本文のない添付でも、解析側の添付ラベルをコメントとして流さない。
  if (gifs.length && !stripGifLinks(visibleRaw, gifs).trim()) source = [];
  const runs = []; let remaining = 4000, mediaCount = 0;
  for (const item of source) {
    if (remaining <= 0) break;
    if (item.type === 'emoji' && mediaCount < MAX_INLINE_MEDIA) {
      runs.push(item); mediaCount++; remaining -= item.alt.length;
    } else {
      const text = String(item.text ?? item.alt ?? '').slice(0, remaining);
      if (text) {
        const previous = runs.at(-1);
        if (previous?.type === 'text') previous.text += text;
        else runs.push({ type: 'text', text });
      }
      remaining -= text.length;
    }
  }
  const originalText = runs.map(r => r.type === 'text' ? r.text : r.alt).join('');
  const stickers = messageStickers(message);
  if (gifs.length) for (const run of runs) if (run.type === 'text') run.text = stripGifLinks(run.text, gifs);
  const text = runs.map(r => r.type === 'text' ? r.text : r.alt).join('');
  return { id: message.id, text, runs, stickers, gifs, filterText: [visibleRaw, originalText, ...stickers.map(s => s.name), ...gifs.map(g => g.alt)].join(' '),
    userId: String(message.author?.id ?? ''), name: String(message.nick || message.author?.global_name || message.author?.username || ''),
    bot: Boolean(message.author?.bot), blocked: Boolean(message.blocked || message.author?.blocked),
    timestamp: message.timestamp ?? null };
}

const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' });
export function standardEmojiSequences(text) {
  return [...graphemes.segment(String(text))].map(s => s.segment)
    .filter(s => /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(s));
}

function standardEmojiFromNode(node) {
  for (const value of [node.surrogates, node.surrogate, node.unicode, node.alt, node.content, node.text, node.name]) {
    if (typeof value === 'string' && standardEmojiSequences(value).length) return value;
  }
  return '';
}

export function contentRuns(node, depth = 0, media = true, budget = { nodes: 0 }) {
  if (depth > 20 || node == null || ++budget.nodes > 1024) return [];
  if (typeof node === 'string') return textRuns(node, media);
  if (Array.isArray(node)) return node.slice(0, 512).flatMap(n => contentRuns(n, depth + 1, media, budget));
  if (typeof node !== 'object') return [];
  if (node.type === 'spoiler') return [{ type: 'text', text: '［ネタバレ］' }];
  if (node.type === 'link' && budget.gifs?.length &&
    [node.target, node.href, node.url].some(value => isGifLink(value, budget.gifs))) return [];
  if (['emoji', 'unicodeEmoji', 'unicode_emoji'].includes(node.type)) {
    const asset = media ? emojiFromNode(node) : null;
    return [asset || { type: 'text', text: standardEmojiFromNode(node) || String(node.alt || node.name || '') }];
  }
  if (node.type === 'br' || node.type === 'newline') return [{ type: 'text', text: '\n' }];
  const allowMedia = media && !['inlineCode', 'codeBlock', 'code'].includes(node.type);
  return contentRuns(node.content ?? node.text ?? '', depth + 1, allowMedia, budget);
}

export class RpcReader {
  constructor(channelId, { emit, status, now = Date.now }) {
    this.channelId = channelId; this.emit = emit; this.status = status; this.now = now;
    this.startedAt = now(); this.seen = new Map(); this.pending = new Map(); this.ready = false;
    this.channelLoaded = false; this.subscribed = new Set();
    this.live = new Map();
  }
  sent(frame) {
    if (!frame?.nonce || !['GET_CHANNEL', 'SUBSCRIBE'].includes(frame.cmd)) return;
    if (frame.args?.channel_id !== this.channelId) return;
    this.pending.set(frame.nonce, { cmd: frame.cmd, evt: frame.evt });
    if (this.pending.size > 100) this.pending.delete(this.pending.keys().next().value);
  }
  received(frame) {
    if (!frame) return;
    const request = this.pending.get(frame.nonce);
    if (request) this.pending.delete(frame.nonce);
    if (frame.evt === 'ERROR') {
      this.ready = false;
      this.status({ state: 'error', detail: `Streamkitの接続・権限を確認してください（RPC ${frame.data?.code ?? 'error'}）。` });
      return;
    }
    if (request?.cmd === 'GET_CHANNEL' && frame.data) {
      if (frame.data.id && frame.data.id !== this.channelId) return;
      for (const message of frame.data.messages ?? []) this.remember(message.id);
      this.channelLoaded = true;
      this.checkReady(frame.data.name);
      return;
    }
    if (request?.cmd === 'SUBSCRIBE') {
      this.subscribed.add(request.evt); this.checkReady(); return;
    }
    if (frame.cmd !== 'DISPATCH' || !['MESSAGE_CREATE', 'MESSAGE_UPDATE', 'MESSAGE_DELETE'].includes(frame.evt)) return;
    if (frame.data?.channel_id !== this.channelId) return;
    const raw = frame.data.message ?? frame.data;
    if (frame.evt === 'MESSAGE_DELETE') {
      if (typeof raw.id === 'string') { this.remember(raw.id); clearTimeout(this.live.get(raw.id)?.pendingTimer); this.live.delete(raw.id); this.emit({ type: 'delete', id: raw.id }); }
      return;
    }
    if (frame.evt === 'MESSAGE_UPDATE') {
      const previous = this.live.get(raw.id);
      const edited = previous && ((Object.hasOwn(raw, 'content') && raw.content !== previous.raw.content) ||
        (raw.edited_timestamp && raw.edited_timestamp !== previous.raw.edited_timestamp));
      if (edited || !previous) {
        if (this.seen.has(raw.id)) this.emit({ type: 'delete', id: raw.id });
        clearTimeout(previous?.pendingTimer);
        this.live.delete(raw.id); return;
      }
      // GIFプレビューはCREATEの後に届くことがある。最近の新着だけを補完する。
      if (this.now() - previous.at > 15000) { clearTimeout(previous.pendingTimer); this.live.delete(raw.id); return; }
      const merged = { ...previous.raw, ...raw }, message = normalizeMessage(merged);
      const signature = message.gifs.map(g => g.src).join('\n');
      if (signature && signature !== previous.gifSignature) {
        if (previous.pendingTimer) {
          clearTimeout(previous.pendingTimer); previous.pendingTimer = null;
          this.emit({ type: 'comment', message });
        } else this.emit({ type: 'enrich', message });
      }
      Object.assign(previous, { raw: merged, gifSignature: signature });
      this.live.set(raw.id, previous);
      return;
    }
    const message = normalizeMessage(raw);
    if (!message) return;
    if (this.seen.has(message.id)) return;
    this.remember(message.id);
    // 再接続で古いCREATEが再送された場合も流さない。
    const postedAt = Date.parse(message.timestamp);
    if (Number.isFinite(postedAt) && postedAt < this.startedAt - 1000) return;
    for (const [id, entry] of this.live) if (this.now() - entry.at > 15000) { clearTimeout(entry.pendingTimer); this.live.delete(id); }
    const entry = { raw, at: this.now(), gifSignature: message.gifs.map(g => g.src).join('\n') };
    this.live.set(message.id, entry);
    while (this.live.size > 300) {
      const id = this.live.keys().next().value; clearTimeout(this.live.get(id)?.pendingTimer); this.live.delete(id);
    }
    if (waitsForGifPreview(raw) || (!message.text.trim() && !message.gifs.length && !message.stickers.length)) {
      entry.pendingTimer = setTimeout(() => {
        if (this.live.get(message.id) !== entry) return;
        entry.pendingTimer = null;
        // 解決できなかったGIFリンクをURL文字列として画面へ流さない。
        const fallback = normalizeMessage(entry.raw);
        fallback.runs = fallback.runs.map(r => r.type === 'text' ? { ...r, text: stripGifLinks(r.text, []) } : r);
        fallback.text = fallback.runs.map(r => r.type === 'text' ? r.text : r.alt).join('');
        if (fallback.text.trim() || fallback.stickers.length || fallback.gifs.length) this.emit({ type: 'comment', message: fallback });
      }, 8000);
      entry.pendingTimer.unref?.();
    } else this.emit({ type: 'comment', message });
  }
  dispose() { for (const entry of this.live.values()) clearTimeout(entry.pendingTimer); this.live.clear(); }
  checkReady(name) {
    if (name) this.name = String(name).slice(0, 100);
    this.ready = this.channelLoaded && this.subscribed.has('MESSAGE_CREATE');
    this.status({ state: this.ready ? 'connected' : 'connecting', channelName: this.name || '',
      detail: this.ready ? '新着コメントを受信中' : 'チャンネル情報・購読を確認中' });
  }
  remember(id) {
    if (typeof id !== 'string') return;
    this.seen.set(id, this.now());
    while (this.seen.size > 10000) this.seen.delete(this.seen.keys().next().value);
  }
}
