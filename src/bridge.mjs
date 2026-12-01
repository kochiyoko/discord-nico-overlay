import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { RpcReader, readFrame, normalizeMessage } from './rpc.mjs';
import { parseStreamkitUrl } from './config.mjs';
import { dataDirectory } from './runtime.mjs';

export function browserPath() {
  const candidates = [process.env.NICO_BROWSER_PATH,
    join(process.env.PROGRAMFILES || 'C:/Program Files', 'Microsoft/Edge/Application/msedge.exe'),
    join(process.env['PROGRAMFILES(X86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
    join(process.env.PROGRAMFILES || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
    join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    join(process.env.LOCALAPPDATA || '', 'Microsoft/Edge/Application/msedge.exe'),
    '/usr/bin/google-chrome', '/usr/bin/chromium'];
  const found = candidates.find(p => p && existsSync(p));
  if (!found) throw new Error('ChromeまたはEdgeが見つかりません。NICO_BROWSER_PATHで実行ファイルを指定できます。');
  return found;
}

export class StreamkitBridge {
  constructor(emit, status) { this.emit = emit; this.status = status; this.context = null; this.busy = false; this.diagnostics = {}; }
  async connect(value) {
    if (this.busy) throw new Error('接続処理中です。少し待ってから操作してください。');
    const target = parseStreamkitUrl(value);
    this.busy = true;
    try {
      await this.disconnect(false);
      this.diagnostics = { sockets: 0, sent: 0, received: 0, channelLoaded: false, subscriptions: 0 };
      this.status({ state: 'connecting', detail: '専用のStreamkitウィンドウを開いています', channelName: '' });
      // 普段のChromeのログイン状態は使わず、このツール専用の一時フォルダーに分離。
      const context = await chromium.launchPersistentContext(
        process.env.NICO_PROFILE_DIR || join(dataDirectory(), 'browser-profile'), {
          executablePath: browserPath(), headless: false, chromiumSandbox: true, viewport: { width: 780, height: 540 },
          args: ['--window-size=820,640', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
        });
      this.context = context;
      const page = context.pages()[0] || await context.newPage();
      context.on('close', () => {
        if (this.context !== context) return;
        this.context = null; this.status({ state: 'disconnected', detail: 'Streamkitウィンドウが閉じられました' });
      });
      let liveSocket = null;
      // ページのWebSocket生成前に観測を開始。DOMのハッシュ付きCSS名には依存しない。
      page.on('websocket', socket => {
        let url;
        try { url = new URL(socket.url()); } catch { return; }
        if (!['127.0.0.1', 'localhost'].includes(url.hostname) || Number(url.port) < 6463 || Number(url.port) > 6472) return;
        this.diagnostics.sockets++;
        liveSocket = socket;
        const reader = new RpcReader(target.channelId, { emit: this.emit, status: this.status });
        socket.on('framesent', ({ payload }) => {
          const frame=readFrame(payload); this.diagnostics.sent++;
          this.diagnostics.lastSent=frame?.cmd || 'unparsed';
          reader.sent(frame);
        });
        socket.on('framereceived', ({ payload }) => {
          const frame=readFrame(payload); this.diagnostics.received++;
          this.diagnostics.lastReceived=frame?.cmd || 'unparsed';
          if(frame?.evt==='MESSAGE_CREATE'){
            const raw=frame.data?.message, message=normalizeMessage(raw);
            this.diagnostics.lastMedia={emojiCount:message?.runs.filter(r=>r.type==='emoji').length||0,
              stickerCount:message?.stickers.length||0,gifCount:message?.gifs.length||0,
              attachmentCount:raw?.attachments?.length||0,embedTypes:raw?.embeds?.map(e=>e.type)||[],
              attachmentFormats:raw?.attachments?.slice(0,3).map(a=>({mime:String(a.content_type||'').slice(0,60),
                extension:String(a.filename||'').match(/\.[a-z0-9]{1,8}$/i)?.[0]||'',keys:Object.keys(a)}))||[],
              stickerFields:Object.keys(raw||{}).filter(k=>/sticker/i.test(k)),
              messageType:raw?.type,hasText:Boolean(raw?.content)};
          }
          if(frame?.evt==='MESSAGE_UPDATE'){
            this.diagnostics.lastUpdate={hasContent:Object.hasOwn(frame.data?.message||{},'content'),
              embedTypes:frame.data?.message?.embeds?.map(e=>e.type)||[],gifCount:normalizeMessage(frame.data?.message)?.gifs.length||0};
          }
          reader.received(frame);
          this.diagnostics.channelLoaded=reader.channelLoaded;
          this.diagnostics.subscriptions=reader.subscribed.size;
        });
        socket.on('close', () => {
          reader.dispose();
          if (this.context === context && liveSocket === socket) this.status({ state: 'connecting', detail: 'Discordとの接続が切れました。Streamkitの再接続を待機中' });
        });
      });
      page.on('framenavigated', frame => {
        if (frame === page.mainFrame() && frame.url().startsWith('https://') && !frame.url().startsWith('https://streamkit.discord.com/')) {
          this.status({ state: 'error', detail: 'Streamkit以外のページへ移動しました。再接続してください。' });
        }
      });
      await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      // 権限が未承認の場合は公式ページに戻って認可し、その後接続ボタンを再度押す。
      this.timer = setTimeout(() => {
        if (this.context === context && !this.connected) this.status({ state: 'waiting', detail: '未接続：Discordデスクトップ版・Streamkitの認可・Chromeのローカルネットワーク許可を確認してください' });
      }, 18000);
    } catch (error) {
      await this.disconnect(false);
      this.status({ state: 'error', detail: 'Streamkitを開けませんでした。ネットワーク・ブラウザーを確認してください。' });
      throw new Error('Streamkit接続に失敗しました。ネットワークと専用ブラウザーの状態を確認してください。');
    } finally { this.busy = false; }
  }
  markConnected(value) { this.connected = value; }
  async disconnect(report = true) {
    clearTimeout(this.timer); this.connected = false;
    const context = this.context; this.context = null;
    if (context) await context.close().catch(() => {});
    if (report) this.status({ state: 'disconnected', detail: '切断しました', channelName: '' });
  }
}
