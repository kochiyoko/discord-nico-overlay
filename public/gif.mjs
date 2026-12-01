// Discord添付とGIFプロバイダーのメディアURLのみを受け付ける。
// signed CDN URLを含むため、URLをログへ出さない。
export function gifUrl(value, playback = 'image') {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
    const host = url.hostname, path = url.pathname;
    const attachment = ['cdn.discordapp.com', 'media.discordapp.net'].includes(host) && /^\/attachments\/\d+\/\d+\//.test(path);
    const proxy = /^images-ext-[12]\.discordapp\.net$/.test(host) && path.startsWith('/external/');
    const provider = ['media.tenor.com', 'c.tenor.com'].includes(host) || /^media[0-4]?\.giphy\.com$/.test(host);
    if (!attachment && !proxy && !provider) return null;
    if (!(playback === 'video' ? /\.(?:mp4|webm)$/i : /\.gif$/i).test(path)) return null;
    return url.href;
  } catch { return null; }
}

export function gifAsset(item) {
  if (!item || typeof item.id !== 'string') return null;
  const playback = item.playback === 'video' ? 'video' : 'image';
  const src = gifUrl(item.src, playback);
  if (!src) return null;
  const width = Number(item.width), height = Number(item.height);
  const ratio = width > 0 && height > 0 ? width / height : Number(item.ratio) || 1.5;
  return { type: 'gif', id: item.id.slice(0, 100), src, playback,
    alt: 'GIF', ratio: Math.max(.4, Math.min(2.4, ratio)),
    ...(typeof item.link === 'string' ? { link: item.link.slice(0, 2048) } : {}) };
}

export function isGifProviderLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      ['tenor.com', 'www.tenor.com', 'giphy.com', 'www.giphy.com', 'gph.is'].includes(url.hostname);
  } catch { return false; }
}

export function waitsForGifPreview(message) {
  return !messageGifs(message).length && [...String(message.content || '').replace(/\|\|[\s\S]*?\|\|/g, '').matchAll(/https:\/\/[^\s<>]+/g)]
    .some(m => isGifProviderLink(m[0]));
}

export function stripGifLinks(text, gifs) {
  let value = String(text);
  // Markdownの表示名（例: file.gif）もリンクと一緒に取り除く。
  value = value.replace(/\[([^\]\n]*)\]\(<?(https:\/\/[^\s<>]+?)>?\)/g, (match, label, url) =>
    isGifLink(url, gifs) ? '' : match);
  for (const gif of gifs) if (gif.link) value = value.replaceAll(`<${gif.link}>`, '').replaceAll(gif.link, '');
  // GIFボタンの短縮URLとembed.urlは一致しないことがある。
  return value.replace(/<?https:\/\/[^\s<>]+>?/g, match => {
    const candidate = match.replace(/^<|>$/g, '');
    return isGifProviderLink(candidate) || gifUrl(candidate) ? '' : match;
  });
}

export function isGifLink(value, gifs = []) {
  if (typeof value !== 'string') return false;
  return Boolean(gifUrl(value) || isGifProviderLink(value) ||
    gifs.some(g => value === g.link || value === g.src));
}

export function messageGifs(message) {
  const gifs = [], seen = new Set();
  const hidden = [...String(message.content || '').matchAll(/\|\|([\s\S]*?)\|\|/g)].map(m => m[1]);
  const add = item => {
    const asset = gifAsset(item);
    if (!asset || seen.has(asset.src)) return;
    seen.add(asset.src); gifs.push(asset);
  };
  for (const a of (Array.isArray(message.attachments) ? message.attachments : []).slice(0, 10)) {
    if (a.spoiler || a.is_spoiler || String(a.filename || '').startsWith('SPOILER_')) continue;
    if (a.content_type && a.content_type !== 'image/gif') continue;
    const src = [a.url, a.proxy_url].map(u => gifUrl(u)).find(Boolean);
    if (src) add({ id: `attachment-${a.id || gifs.length}`, src, width: a.width, height: a.height, alt: a.filename || 'GIF' });
  }
  for (const [index, e] of (Array.isArray(message.embeds) ? message.embeds : []).slice(0, 10).entries()) {
    if (e.url && hidden.some(text => text.includes(e.url))) continue;
    if (e.type !== 'gifv' && e.type !== 'image') continue;
    const video = e.type === 'gifv' ? [e.video?.url, e.video?.proxy_url].map(u => gifUrl(u, 'video')).find(Boolean) : null;
    const image = [e.image?.url, e.image?.proxy_url, e.thumbnail?.url, e.thumbnail?.proxy_url, e.url].map(u => gifUrl(u)).find(Boolean);
    const src = video || image;
    if (src) add({ id: `embed-${index}`, src, playback: video ? 'video' : 'image',
      width: (video ? e.video : e.image || e.thumbnail)?.width,
      height: (video ? e.video : e.image || e.thumbnail)?.height, alt: e.title || 'GIF', link: e.url });
  }
  // Discordのプレビュー生成前でも、CDN上の直接GIFリンクなら表示可能。
  const visible = String(message.content || '').replace(/\|\|[\s\S]*?\|\|/g, '');
  // Markdownのリンク先の閉じ括弧をCDN署名へ含めない。
  const links = visible.replace(/\[([^\]\n]*)\]\(<?(https:\/\/[^\s<>]+?)>?\)/g, '$2');
  for (const m of links.matchAll(/https:\/\/[^\s<>]+/g)) {
    if (gifs.some(g => g.link === m[0])) continue;
    const src = gifUrl(m[0]);
    if (src) add({ id: `link-${gifs.length}`, src, alt: 'GIF', link: m[0] });
  }
  return gifs.slice(0, 3);
}
