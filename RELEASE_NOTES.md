# Discord Nico Overlay v0.1.0-beta.3

**初回公開β版です。** Discordのテキストチャンネルの新着チャットを、ニコニコ風の流れるコメントとしてOBSへ表示するWindows用の非公式ツールです。

## ダウンロード

**`discord-nico-overlay-v0.1.0-beta.3-windows-x64.zip`** をダウンロードしてください。Node.jsと必要なライブラリを同梱しています。`Source code (zip)`は開発者向けです。

必要なもの：Windows 11 x64、Discordデスクトップ版、OBS Studio、Microsoft EdgeまたはGoogle Chrome、インターネット接続。

## はじめて使う

1. ZIPをすべて展開し、`Start.cmd`をダブルクリックします。
2. Discord Streamkitで認可し、表示したいサーバー・テキストチャンネルのChat Widget URLを取得します。
3. 操作画面へURLを登録して「保存して接続」を押します。
4. 操作画面のOBS用URLをコピーし、OBSのブラウザソースに設定します。幅1920・高さ1080が目安です。

OBS用URLは表示専用の鍵を含みます。他人へ共有しないでください。使い終わったら操作画面の「アプリを終了」または`Stop.cmd`で終了します。

## 主な機能

- 右から左に流れるコメント、上下固定、文字色・大きさ・書体の装飾
- 標準・カスタム絵文字、スタンプ、GIF（β）
- NGワード・ユーザー、Bot除外、表示停止・全消去
- 過去ログを流さず、新着だけを表示
- 管理用と表示用の認証分離、設定画面の埋め込み防止、GIFの負荷制限

詳しい使い方は[README](https://github.com/kochiyoko/discord-nico-overlay#readme)、投稿者向け一覧は[COMMANDS.md](https://github.com/kochiyoko/discord-nico-overlay/blob/main/COMMANDS.md)、対策と検証範囲は[SECURITY.md](https://github.com/kochiyoko/discord-nico-overlay/blob/main/SECURITY.md)を参照してください。

## β版について

Streamkit / Discordの変更によって動かなくなる可能性があります。制限を超えるGIF、CORS未対応やリダイレクトを伴う配信元のGIFは表示できない場合があります。GIF表示は設定でオフにできます。

自動検証には実ブラウザーでの認証・埋め込み攻撃・GIF負荷制限・表示確認を含みます。利用者環境でのOBS実投稿表示や別の実機での初回認可など、未確認の範囲はREADMEに記載しています。

SHA256SUMS.txtでZIPのSHA-256を確認できます。自作部分はMITライセンスです。
