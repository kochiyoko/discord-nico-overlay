# Discord Nico Overlay v0.1.0-beta.3

**セキュリティ修正版です。β2以前を利用している方は更新してください。**

## ダウンロードと更新

`discord-nico-overlay-v0.1.0-beta.3-windows-x64.zip` をすべて展開し、`Start.cmd` で起動してください。Windows 11 x64・Discordデスクトップ版・OBS Studio・EdgeまたはChromeが必要です。Node.jsは同梱済みです。`Source code (zip)`は開発者向けです。

1. 旧版を終了します。
2. 新版を別フォルダーに展開し、`Start.cmd`を起動します。既存の設定は引き継ぎます。
3. **操作画面でOBS用URLをコピーし、OBSのURLを貼り替えてください。** 古い固定URLでは受信できません。

OBS用URLは表示専用の鍵を含みます。他人へは共有しないでください。アプリ終了は操作画面のボタンまたは`Stop.cmd`を使います。

## 修正内容

- 管理用と表示用の認証を分離。匿名アクセスや表示鍵による管理操作を拒否。
- 認証鍵のWindowsアクセス権を利用者専用に設定。起動コマンドラインに管理鍵を出さない方式へ変更。
- 管理画面の埋め込み・クリックジャッキングを防止。
- 同梱Node.jsをセキュリティ修正済み24.23.0へ更新。
- GIFの容量・解像度・フレーム数・同時読込数などを制限。
- GitHub ActionsのSHA固定と、ビルド・公開権限の分離。

詳しい使い方は[README](https://github.com/kochiyoko/discord-nico-overlay#readme)、対策と限界は[SECURITY.md](https://github.com/kochiyoko/discord-nico-overlay/blob/main/SECURITY.md)、投稿者向け一覧は[COMMANDS.md](https://github.com/kochiyoko/discord-nico-overlay/blob/main/COMMANDS.md)を参照してください。

## β版の制限

Streamkit / Discordの変更によって動かなくなる可能性があります。制限を超えるGIF、CORS未対応やリダイレクトを伴う配信元のGIFは表示を拒否する場合があります。GIF表示は設定でオフにできます。

自動検証には実ブラウザーでの認証・埋め込み攻撃・GIF負荷制限・表示確認を含みます。全バージョンのOBS、別OSユーザーでの侵入試験、画像デコーダーの内部などを網羅するものではありません。

SHA256SUMS.txtでZIPのSHA-256を確認できます。自作部分はMITライセンスです。
