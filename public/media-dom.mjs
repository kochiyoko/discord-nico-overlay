// 固定サイズの箱を先に確保するため、画像が読み込まれても衝突判定は変わらない。
const lottieCache = new Map();

async function lottieData(src) {
  if (!lottieCache.has(src)) {
    const task = (async () => {
      const response = await fetch(src, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(3500) });
      if (!response.ok || Number(response.headers.get('content-length')) > 1_048_576) throw new Error('sticker unavailable');
      const reader = response.body.getReader(), chunks = []; let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.length; if (size > 1_048_576) throw new Error('sticker too large');
          chunks.push(value);
        }
      } finally { await reader.cancel().catch(() => {}); }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      const data = JSON.parse(new TextDecoder().decode(bytes));
      if (!data || !Array.isArray(data.layers) || !(data.w > 0 && data.w <= 2048 && data.h > 0 && data.h <= 2048) ||
        !(data.fr > 0 && data.fr <= 120) || !(data.op > 0 && data.op / data.fr <= 60)) throw new Error('invalid sticker');
      // ベクタースタンプ内の任意の外部画像・フォント読み込みは許可しない。
      if (data.assets?.some(a => a.p && !/^data:image\/(?:png|jpeg|webp);base64,/.test(a.p))) throw new Error('external assets');
      if (data.fonts?.list?.some(f => f.fPath)) throw new Error('external fonts');
      return data;
    })();
    lottieCache.set(src, task);
    if (lottieCache.size > 32) lottieCache.delete(lottieCache.keys().next().value);
  }
  return lottieCache.get(src);
}

export function appendAsset(parent, asset, cleanups, report = () => {}) {
  const box = document.createElement('span');
  box.className = `media-token ${asset.type === 'gif' ? 'gif-token' : asset.type === 'sticker' ? 'sticker-token' : 'emoji-token'}`;
  if (asset.type === 'gif') box.style.width = `${asset.ratio * 2.5}em`;
  box.setAttribute('aria-label', asset.alt);
  box.dataset.mediaId = asset.id;
  const fallback = document.createElement('span'); fallback.className = 'media-fallback'; fallback.textContent = asset.alt;
  box.append(fallback); parent.append(box);
  let disposed = false, animation;
  const loaded = () => { if (!disposed) { box.classList.add('media-loaded'); report('loaded'); } };
  if (asset.type === 'gif' && asset.playback === 'video') {
    const video = document.createElement('video');
    video.muted = true; video.defaultMuted = true; video.autoplay = true; video.loop = true; video.playsInline = true;
    video.controls = false; video.disablePictureInPicture = true; video.preload = 'auto';
    video.setAttribute('referrerpolicy', 'no-referrer');
    video.onloadeddata = () => { loaded(); video.play().catch(() => {}); };
    video.onerror = () => { video.remove(); box.classList.remove('media-loaded'); if(!disposed)report('failed'); };
    video.src = asset.src; box.append(video);
    cleanups.push(() => { video.onloadeddata = null; video.onerror = null; video.pause(); video.removeAttribute('src'); video.load(); });
  } else if (asset.type === 'sticker' && asset.format === 3) {
    const canvasHost = document.createElement('span'); canvasHost.className = 'lottie-host'; box.append(canvasHost);
    lottieData(asset.src).then(data => {
      if (disposed || !box.isConnected || !globalThis.lottie) return;
      animation = globalThis.lottie.loadAnimation({ container: canvasHost, renderer: 'canvas', loop: true, autoplay: true,
        animationData: structuredClone(data), rendererSettings: { clearCanvas: true, progressiveLoad: false } });
      animation.addEventListener('DOMLoaded', loaded);
      animation.addEventListener('data_failed', () => box.classList.remove('media-loaded'));
    }).catch(() => {}); // 取得失敗時は名前を表示し続ける。
  } else {
    const image = document.createElement('img'); image.alt = asset.alt; image.decoding = 'async';
    image.referrerPolicy = 'no-referrer'; image.onload = loaded;
    image.onerror = () => { image.remove(); box.classList.remove('media-loaded'); if(!disposed)report('failed'); };
    image.src = asset.src; box.append(image);
    cleanups.push(() => { image.onload = null; image.onerror = null; image.removeAttribute('src'); });
  }
  cleanups.push(() => { disposed = true; animation?.destroy(); });
}
