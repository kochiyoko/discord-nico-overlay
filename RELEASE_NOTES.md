# Discord Nico Overlay v0.1.0-beta.1

Discordのテキストチャンネルの新着チャットを、ニコニコ風の流れるコメントとしてOBSへ表示するWindows用の非公式ツールです。

## ダウンロードするファイル

**`discord-nico-overlay-v0.1.0-beta.1-windows-x64.zip`** を選んでください。`Source code (zip)` は開発者向けです。

Windows 11 x64・Discordデスクトップ版・OBS Studio・EdgeまたはChromeが必要です。Node.jsは同梱済みです。ZIPをすべて展開し、`Start.cmd` で起動してください。

操作画面に自分のStreamkit Chat Widget URLを登録し、表示されたOBS用URLをブラウザソースへ貼り付けます。使い終わったら操作画面の「アプリを終了」または `Stop.cmd` を使います。

## 主な機能

- 流れるコメント、上下固定、文字色・大きさ・書体の装飾
- 標準・カスタム絵文字、スタンプ、GIF（β）
- NGワード・ユーザー、Bot除外、停止・全消去
- 過去ログを流さず、新着だけを表示

詳しい使い方は [README](https://github.com/kochiyoko/discord-nico-overlay#readme)、投稿者向け一覧は [COMMANDS.md](https://github.com/kochiyoko/discord-nico-overlay/blob/main/COMMANDS.md)、変更履歴は [CHANGELOG.md](https://github.com/kochiyoko/discord-nico-overlay/blob/main/CHANGELOG.md) を参照してください。

## β版について

Streamkit / Discordの変更によって動かなくなる可能性があります。GIFの取得失敗やプレビューの遅れが発生する場合は、設定でGIF表示をオフにできます。GIFのファイル名修正後のユーザー環境のOBS実投稿表示と、別の実機での初回Discord認可は未確認です。

SHA256SUMS.txtでZIPのSHA-256を確認できます。自作部分はMITライセンスです。

## 検証

29件の単体・通信テスト、通常画面・絵文字/スタンプ・GIFのブラウザーテストを通過。配布ZIPを日本語・空白を含むフォルダーに展開し、PATH上にNode.jsがない状態でStart/Stop.cmd、二重起動、設定保存・再起動、別アプリとのポート競合を検証済みです。実際のDiscord本文や画像を配布物に含めていません。
