// Discord添付とGIFプロバイダーのメディアURLのみを受け付ける。
// signed CDN URLを含むため、URLをログへ出さない。
export const GIF_LIMITS=Object.freeze({bytes:12*1024*1024,dimension:2048,pixels:2_097_152,frames:300,
  framePixels:32_000_000,visible:8,loading:6,timeoutMs:5000,videoSeconds:30});

export function validateGifBytes(bytes){
  if(bytes.length>GIF_LIMITS.bytes||bytes.length<14||!['GIF87a','GIF89a'].includes(String.fromCharCode(...bytes.subarray(0,6))))throw new Error('invalid GIF');
  const word=at=>bytes[at]|bytes[at+1]<<8,w=word(6),h=word(8);
  const dimensions=(w,h)=>w>0&&h>0&&w<=GIF_LIMITS.dimension&&h<=GIF_LIMITS.dimension&&w*h<=GIF_LIMITS.pixels;
  if(!dimensions(w,h))throw new Error('GIF dimensions');
  let i=13+(bytes[10]&128?3*2**((bytes[10]&7)+1):0),frames=0,pixels=0;
  const blocks=()=>{for(;;){if(i>=bytes.length)throw new Error('truncated GIF');const n=bytes[i++];if(!n)return;i+=n;if(i>bytes.length)throw new Error('truncated GIF');}};
  while(i<bytes.length){
    const tag=bytes[i++];
    if(tag===0x3b){if(!frames)throw new Error('empty GIF');return {width:w,height:h,frames};}
    if(tag===0x21){i++;blocks();continue;}
    if(tag!==0x2c||i+9>bytes.length)throw new Error('invalid GIF block');
    const x=word(i),y=word(i+2),fw=word(i+4),fh=word(i+6),packed=bytes[i+8];i+=9;
    if(!dimensions(fw,fh)||x+fw>w||y+fh>h||++frames>GIF_LIMITS.frames||(pixels+=w*h)>GIF_LIMITS.framePixels)throw new Error('GIF frame budget');
    if(packed&128)i+=3*2**((packed&7)+1);
    i++;blocks();
  }
  throw new Error('truncated GIF');
}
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
  if((Number(item.size)>GIF_LIMITS.bytes)||(width>GIF_LIMITS.dimension)||(height>GIF_LIMITS.dimension)||(width*height>GIF_LIMITS.pixels))return null;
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
    if (src) add({ id: `attachment-${a.id || gifs.length}`, src, width: a.width, height: a.height, size:a.size, alt: a.filename || 'GIF' });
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
