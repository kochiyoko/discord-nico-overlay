# Discord Nico Overlay

Discordの指定テキストチャンネルの新着投稿を、ニコニコ動画のコメントのように右から左へ流す、Windows用の非公式OBSオーバーレイです。

**現在はβ版です。** Discord / ニコニコの公式製品ではありません。

## ダウンロード

[GitHub Releases](https://github.com/kochiyoko/discord-nico-overlay/releases) の **`discord-nico-overlay-v0.1.0-beta.3-windows-x64.zip`** をダウンロードしてください。GitHubが自動生成する `Source code (zip)` は開発者向けで、実行環境を含みません。

Windows用ZIPにはNode.jsと必要なライブラリを同梱しています。Node.jsの別途インストール、npmコマンドの実行、Botの作成やトークンの入力は不要です。

必要なもの：Windows 11 x64、Discordデスクトップ版、OBS Studio、Microsoft EdgeまたはGoogle Chrome、インターネット接続。初回配布ではWindows 11 x64を対象とし、ほかのOS・ARM64は未検証です。

## はじめて使う

1. ZIPを**すべて展開**し、書き込み可能なフォルダーに置きます。ZIP内から直接実行しないでください。
2. Discordデスクトップ版を起動し、表示したいチャンネルを閲覧できる状態にします。
3. `Start.cmd` をダブルクリックします。操作画面がブラウザーに開きます。
4. [Discord Streamkit](https://streamkit.discord.com/overlay) を開き、`Install for OBS` からDiscord上で認可します。
5. `Chat Widget` を選び、サーバー・テキストチャンネルを指定します。表示されたウィジェットURLをコピーします。Voice用URLは使えません。
6. このツールの操作画面の `Chat Widget URL` に貼り付け、**保存して接続**を押します。
7. 専用のEdge / Chromeが開きます。必要な認可を確認し、操作画面が**受信中**になったら準備完了です。専用ウィンドウは開いたままにしてください。
8. OBSで「ブラウザ」ソースを追加し、操作画面の**OBS用URL**を貼り付けます。「ローカルファイル」はオフ、幅1920・高さ1080を指定します。映像より上のレイヤーに置いてください。背景は透明です。

操作画面は **Start.cmdから開いてください**。`http://127.0.0.1:4173/`を手入力しただけでは管理操作はできません。

OBS用URLはPCごとの**表示専用の鍵**を含みます。操作画面からコピーし、他人には共有しないでください。

**β2以前から更新する場合は、OBSのURLを操作画面に表示される新しいURLへ貼り替えてください。固定URLのままではコメントを受信できません。**

各利用者のPCで起動するツールです。このURLを他の人に送っても、その人のPCでツールを起動しなければ表示されません。

新着投稿がない間、本番表示は透明です。操作画面のサンプルはプレビュー専用で、OBSには流れません。初回の過去ログ、停止中の投稿は遡って流しません。

## 停止・終了・更新

- **表示を一時停止**：コメント表示を止めます。サーバーとDiscord接続は続きます。「表示を再開」で新着から再開します。
- **切断**：専用StreamkitウィンドウとDiscord接続を閉じます。設定画面は使えます。
- **アプリを終了**：操作画面のボタン、または `Stop.cmd` で終了します。ブラウザーの操作画面を閉じるだけでは終了しません。
- **次回起動**：`Start.cmd` を開き、「保存して接続」を押してください。チャンネルURLなどの設定は保持されます。
- **更新**：旧版を終了してから、新版ZIPを別フォルダーへ展開します。設定は `%LOCALAPPDATA%\DiscordNicoOverlay` に保存されるため引き継がれます。同時に複数版を起動しないでください。

認証情報は同じ保存先の `auth` に利用者専用のアクセス権で保存します。起動時にアクセス権を設定できない場合は起動を中止します。詳しくは [SECURITY.md](SECURITY.md) を参照してください。

## できること

- 右から左への流れるコメント、上・下への固定、色・サイズ・書体の指定
- 文字サイズ、表示時間、不透明度、遅延、同時表示数、混雑時の弾幕表示の調整
- Unicode絵文字、サーバー独自の静止・動く絵文字、スタンプ
- GIFファイル添付、Discord GIFボタンの一部プレビュー、Discord CDN上の直接GIFリンク（β）
- NGワード、NGユーザー、Botの除外、全消去、表示停止
- 投稿の削除・編集時に表示を取り消す機能。編集後の再投稿表示は行いません。

装飾の使い方は [COMMANDS.md](COMMANDS.md) を参照してください。通常の静止画像・音声付き動画・すべてのGIFサイトへの対応はありません。スポイラーは隠します。

## β版の制限

- 公式Streamkitが受け取るローカルRPC通信を観測します。Discordが提供する第三者向けの安定したチャット取得APIとして保証された構成ではなく、DiscordやStreamkitの更新で動かなくなる場合があります。[Discord RPC資料](https://docs.discord.com/developers/topics/rpc)ではWebSocket版RPCは非推奨です。
- GIFの読み込み失敗やプレビュー情報の到着遅れが発生する場合があります。セキュリティのため1ファイル12 MiB、取得5秒、解像度・フレーム数・同時読込数にも上限があります。CORSを許可しない配信元やリダイレクトも表示を拒否します。困った場合は「GIFを表示する（β）」をオフにして保存してください。失敗時は「GIF」という代替表示になる場合があります。
- GIFリンクのファイル名が残るケースは模擬入力で修正・検証しています。修正後のユーザー環境でのOBS実投稿表示と、別の実機での初回Discord認可は、初回リリース時点では未確認です。
- Node.js未導入相当のPATHで、同梱ランタイムによる起動・二重起動・設定保存・終了を検証済みです。初回版で全PCの動作を保証するものではありません。

## 接続できないとき

1. Discordの**デスクトップ版**が起動しているか確認します。
2. Streamkitを通常のブラウザーで開き、ウィジェットが動くか確認します。初回認可はDiscord側で行います。[公式手順](https://support.discord.com/hc/en-us/articles/223415707-Using-Discord-s-OBS-Streamkit-Overlay)
3. Chat用URLか、対象チャンネルを閲覧できるか確認します。
4. 専用ウィンドウが閉じていたら、操作画面で再接続します。ブラウザーがローカルネットワーク接続の許可を求める場合は、対象サイトと用途を確認してください。
5. ポート4173が使用中と表示された場合は、以前の版やほかのオーバーレイを終了してから起動します。このツールは別アプリを強制終了しません。
6. OBSだけ更新されない場合は、ブラウザソースの「現在のページのキャッシュを更新」を押します。

不具合は[Issues](https://github.com/kochiyoko/discord-nico-overlay/issues)へ、バージョン・Windows/OBSのバージョン・再現手順を記載してください。実際のチャット本文、個人設定、ブラウザープロファイル、トークン、署名付き画像URLは公開しないでください。

## データと通信

操作画面とOBSへの配信は `127.0.0.1` のみで待ち受けます。外部向けのWebサーバーは不要です。Discordへの投稿や過去ログの保存は行いません。

チャンネルURL・NG設定などは `%LOCALAPPDATA%\DiscordNicoOverlay\config.json`、専用ブラウザーの状態は同じ場所の `browser-profile` に保存します。起動エラー用のログも同じ場所に作成します。チャット本文・画像・署名付き画像URLをログに書き出す設計にはしていません。

Discord / Streamkitへの通信と、表示する絵文字・スタンプ・GIFのDiscord CDN / 対応プロバイダーへの取得通信があります。オフライン専用ソフトではありません。

## 開発・ビルド

ソースから動かす場合のみ、修正済みNode.js 24.23.0以降の24系（または26.13.1以降の26系）とnpmが必要です。推奨バージョンは `.node-version` を参照してください。

```powershell
npm ci
npm run start
npm run stop
npm test
npm run test:browser
npm run test:media
npm run test:gif
npm run test:security
```

ブラウザーテストにもEdgeまたはChromeが必要です。`NICO_BROWSER_PATH` で実行ファイルを指定できます。開発時は `NICO_DATA_DIR` で設定保存先、`PORT` で待受ポートを変更できます。

Windows x64配布物のビルド：

```powershell
npm ci --ignore-scripts
npm run build:release
npm run test:distribution
```

`.node-version`で指定したNode.jsの公式アーカイブを取得し、最新セキュリティリリースとの比較、公式SHA-256とWindows署名の照合を行ってから同梱します。ビルド出力は `dist/`、ダウンロードキャッシュは `.cache/` です。設定・実投稿・認証鍵・ブラウザープロファイルは梱包対象に含めません。

GitHub ActionsのReleaseワークフローはタグ `v*` のpushで検証・ZIP作成を行い、権限を分けた公開ジョブで**下書きのプレリリース**を作成します。添付物を確認して公開します。

## ライセンス

自作部分は [MIT](LICENSE)。同梱するNode.js・Playwright・lottie-webおよびそれらの同梱コンポーネントのライセンスは [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) と、Windows配布ZIP内の `licenses/` を参照してください。Discord、ニコニコ、投稿されたメディアの権利は各権利者に帰属します。
