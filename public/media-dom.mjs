// 固定サイズの箱を先に確保するため、画像が読み込まれても衝突判定は変わらない。
import { GIF_LIMITS, validateGifBytes } from './gif.mjs';
const lottieCache = new Map();
let visibleGifs=0,loadingGifs=0;

async function gifBlob(asset,signal){
  const response=await fetch(asset.src,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal});
  if(!response.ok||Number(response.headers.get('content-length'))>GIF_LIMITS.bytes){await response.body?.cancel();throw new Error('GIF unavailable');}
  const mime=(response.headers.get('content-type')||'').split(';')[0].trim();
  if(asset.playback==='video'?!['video/mp4','video/webm','application/octet-stream'].includes(mime):!['image/gif','application/octet-stream'].includes(mime)){await response.body?.cancel();throw new Error('GIF content type');}
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>GIF_LIMITS.bytes)throw new Error('GIF too large');chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  if(asset.playback!=='video')validateGifBytes(bytes);
  return new Blob([bytes],{type:asset.playback==='video'?mime==='video/webm'||new URL(asset.src).pathname.endsWith('.webm')?'video/webm':'video/mp4':'image/gif'});
}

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
      for(const asset of data.assets||[])if(asset.p){asset.u='';asset.e=1;}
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
  if (asset.type === 'gif') {
    if(visibleGifs>=GIF_LIMITS.visible||loadingGifs>=GIF_LIMITS.loading){report('failed');return;}
    visibleGifs++;loadingGifs++;
    const abort=new AbortController();let borrowed=true,objectUrl,element,failed=false;
    const release=()=>{if(borrowed){borrowed=false;visibleGifs--;}};
    const fail=()=>{if(failed||disposed)return;failed=true;abort.abort();release();if(element){element.onload=null;element.onerror=null;element.onloadedmetadata=null;element.onloadeddata=null;if(asset.playback==='video')element.pause();element.removeAttribute('src');if(asset.playback==='video')element.load();element.remove();}if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=undefined;}box.classList.remove('media-loaded');report('failed');};
    cleanups.push(()=>{disposed=true;abort.abort();release();if(element){element.onload=null;element.onerror=null;element.onloadedmetadata=null;element.onloadeddata=null;if(asset.playback==='video')element.pause();element.removeAttribute('src');if(asset.playback==='video')element.load();}if(objectUrl)URL.revokeObjectURL(objectUrl);});
    gifBlob(asset,AbortSignal.any([abort.signal,AbortSignal.timeout(GIF_LIMITS.timeoutMs)])).then(blob=>{
      if(disposed)return;
      objectUrl=URL.createObjectURL(blob);
      if(asset.playback==='video'){
        const video=document.createElement('video');element=video;
        video.muted=true;video.defaultMuted=true;video.autoplay=true;video.loop=true;video.playsInline=true;
        video.controls=false;video.disablePictureInPicture=true;video.preload='metadata';
        video.onloadedmetadata=()=>{if(!(video.videoWidth>0&&video.videoHeight>0&&video.videoWidth<=GIF_LIMITS.dimension&&video.videoHeight<=GIF_LIMITS.dimension&&video.videoWidth*video.videoHeight<=GIF_LIMITS.pixels&&Number.isFinite(video.duration)&&video.duration<=GIF_LIMITS.videoSeconds))fail();};
        video.onloadeddata=()=>{if(!failed){loaded();video.play().catch(()=>{});}};video.onerror=fail;video.src=objectUrl;box.append(video);
      }else{
        const image=document.createElement('img');element=image;image.alt='GIF';image.decoding='async';image.onload=loaded;image.onerror=fail;image.src=objectUrl;box.append(image);
      }
    }).catch(fail).finally(()=>{loadingGifs--;});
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
