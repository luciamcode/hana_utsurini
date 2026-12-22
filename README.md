# 華色うつりにけりな

luciaの自作アプリ「華色うつりにけりな」です。GitHub PagesのWeb版（PWA）とCapacitorのAndroid版が、ルートの `index.html` という単一ソースから作られます。

- アプリID: `jp.lucia.utsurini`
- アプリ名: 華色うつりにけりな
- 連携スキーム: `lucia-utsurini://?text=...`（他アプリから文章を受け取る）
- 処理はすべて端末内。文章がサーバーへ送信されることはありません（例外は、連携ボタンを押したときだけ、その文章がURLで連携先アプリへ渡ります）。

## 構成

```
.
├── index.html            … アプリ本体（Web版/Android版共通の単一ソース）
├── native-shim.js        … Androidアプリ環境でのみ有効な橋渡し（ブラウザでは何もしない）
├── manifest.json / sw.js … PWA用（Web版のみ。Android版には sw.js は含まれない）
├── icon-192.png icon-512.png … アイコン
├── capacitor.config.ts   … Capacitor設定（appId / appName / webDir）
├── scripts/
│   └── generate-android-icons.py … Android用アイコン/スプラッシュPNGの生成スクリプト
├── android/              … Androidプロジェクト（Capacitor生成＋署名設定・intent-filter追加）
└── .github/workflows/
    └── build-apk.yml     … 手動実行で署名済みAPKを作るワークフロー
```

`www/` はリポジトリに置きません。APKビルド時にワークフローがルートの `index.html` 等を `www/` へコピーして組み立てます（`.gitignore` 対象）。

リポジトリはテキストファイルのみで管理します（ルートのアイコンPNGを除く）。Android用アイコンとスプラッシュ画像は、ビルド時に `scripts/generate-android-icons.py` が `icon-512.png` から生成し、Gradle本体も `gradle-wrapper.jar` を置かず、ワークフローが `gradle-wrapper.properties` のバージョンを取得して使います。どちらも `.gitignore` 対象の生成物です。

`native-shim.js` は通常のブラウザでは何もしません。Androidアプリ内では次の橋渡しをします。

- 保存ボタン → ドキュメントフォルダへ書き込み、トーストで知らせ、共有シートで渡せるようにする
- 連携ボタン（ことば一撰／PSA／うつりに／エディタ）→ 相手アプリをカスタムスキームで直接開く（未インストールならWeb版をシステムブラウザで開く）
- 共有・コピー → ネイティブの共有シート／クリップボードへ
- 他アプリから `lucia-utsurini://?text=...` で送られた文章をメイン入力欄へ入れる

Web版でも `?text=` で送られた文章を受け取れます（受け取ったらURLからパラメータを消すので、再読み込みで上書きされません）。

## ローカルでの開き方

ブラウザでそのまま試す場合（Node.js 24以上が必要）:

```bash
npm install
mkdir -p www && cp index.html native-shim.js manifest.json icon-192.png icon-512.png www/
npx cap sync android   # www の内容を android へ反映
pip install pillow && python3 scripts/generate-android-icons.py   # アイコン/スプラッシュ生成
```

ルートの `index.html` をブラウザで直接開いても動きます（ネイティブ用シムは無効になり、従来のダウンロード動作になります）。

## APKビルド手順（GitHub Actions）

1. このプロジェクトは公開リポジトリ `luciamcode/hana_utsurini` に置きます（GitHub PagesのWeb版と同一リポジトリ）。ソースと完成APKは公開されますが、下記の署名鍵はSecretsの中なので公開されません。
2. 下記のSecretsを登録する（初回のみ）。
3. GitHubのリポジトリ画面で **Actions →「APKを作る」→ Run workflow** を押す（手動実行のみ。pushでは動きません）。
4. 完了したら、その実行ページの **Artifacts** 欄から `HanaUtsurini-APK` をダウンロードする（保持期間7日）。
5. APKをスマホへ移してインストールする。初回は「不明なアプリのインストール」許可やPlayプロテクトの警告が出ることがあります。

## Secrets登録手順（本人作業）

署名鍵は Lucia Writer / ことば一撰と同じ `lucia.p12`（alias: `lucia`）を流用します。**新しい鍵は生成しません。**

GitHubのリポジトリ画面で **Settings → Secrets and variables → Actions → New repository secret** から、以下2つを登録してください。

| Secret名 | 中身 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `lucia.p12` をBase64化した文字列（他リポジトリに登録したものと同じ値） |
| `ANDROID_KEYSTORE_PASSWORD` | 署名鍵のパスワード |

- このリポジトリは公開ですが、Secretsは暗号化保管され、ソースやビルドログから中身が見えることはありません（ログでは自動で伏せ字になります）。ワークフローの実行・変更ができるのは書き込み権限のある本人だけです。
- 鍵ファイルやパスワードをチャットやリポジトリに貼らないでください。登録は必ずGitHubのSecrets画面から行います。
- `.gitignore` で `*.p12` 等を除外済みですが、鍵ファイル自体をリポジトリに入れないでください。

## 上書き更新の約束

- **appId（`jp.lucia.utsurini`）と署名鍵（`lucia.p12`）は変えないこと。** どちらか一方でも変わると、既存アプリへの上書きインストールができなくなります（アンインストール→新規インストールになり、アプリ内データも消えます）。
- versionCodeはワークフロー実行番号で自動的に増えます。手で触る必要はありません。
- 本体（ルートの `index.html`）を更新したら、コミットすればWeb版（Pages）に反映され、ワークフローを手動実行すれば新しいAPKを上書きインストールできます。

## 既知の制約

- 保存先はドキュメントフォルダ固定です。保存のたびにトーストが出て、「共有」ボタンから他アプリへ渡せます。保存先フォルダの選択ダイアログは出ません。
- 連携はURLに文章を載せる方式のため、長文は途中で切れることがあります。分けて送ってください。
- 他アプリの「共有」メニューから文章を受け取る（ACTION_SEND）受け口は未実装です。必要になったら追加を検討します。
- Capacitor 9系のため、ビルドには Node.js 24以上と JDK 21 が必要です（ワークフローでは設定済み）。
