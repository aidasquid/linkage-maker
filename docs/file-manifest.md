<!-- 作成者: aidasquid (via Claude Code) / 作成日: 2026-11-30 / 説明: リンケージメーカーのファイルの一覧と役割。 -->

# ファイルの一覧

| ファイル | 役割 |
|---|---|
| `index.html` | ページ。画面の枠・操作の説明・保存のメニュー。控えの係の登録 |
| `sim.js` | 棒と継ぎ目の規則(three.js を使わない。node でも読める) |
| `view.js` | three.js で描く・マウスとキーの操作・戻す列・保存 |
| `vendor/three.iife.min.js` | three.js r186 の写し(外から読み込まないため) |
| `vendor/LICENSE-three.txt` | three.js のライセンス(MIT) |
| `manifest.webmanifest` | PWA の名前・色・アイコンの指定 |
| `sw.js` | 控えの係(サービスワーカー)。ページのファイルを控え、オフラインでも開けるようにする |
| `icons/icon.svg` | アイコンの元の絵 |
| `icons/icon-192.png`・`icon-512.png`・`icon-maskable-512.png` | 元の絵から作ったアイコン(ヘッドレスの Chrome で `icon.svg` を撮った物) |
| `check-sim.js` | 規則だけの試験 |
| `check-view.mjs` | ヘッドレスの Chrome で操作を動かす確かめ |
| `check-pwa.mjs` | 控えの係・オフラインの確かめ |
| `README.md` | 入口。遊び方・入れ方・試し方・Q&A |
| `docs/design-01-linkage-maker.md` | 設計書(作りの分け方・なぜそうしたか・未実装) |
| `docs/file-manifest.md` | この一覧 |
| `LICENSE` | このリポジトリのライセンス(Apache License 2.0 の全文) |
| `.gitignore` | 試しのデータと作業フォルダーを git から外す |
| `.nojekyll` | GitHub Pages に、ファイルをそのまま配らせる印(空のファイル) |
