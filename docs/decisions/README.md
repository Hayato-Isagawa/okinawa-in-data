# Architecture Decision Records (ADR)

本ディレクトリは「データでみる沖縄」の主要な意思決定の不変記録を集めたものです。なぜその決定に至ったか、どの選択肢が却下されたか、何が起きたら見直すかを時系列で残し、半年後・1 年後の自分や新しい貢献者が意思決定の背景を辿れるようにします。

## 運用方針

- 決定が確定したら新規 ADR を追加(連番 4 桁)
- 番号は、`git fetch` の後に `git ls-tree origin/main docs/decisions/` で最新の連番を見て、ADR を足す PR がほかに開いていないかも確かめてから決める(別々の PR が同じ番号を取ると、後から片方をリネームすることになる) 先にほかの ADR が `main` に入ったら、マージの前に番号を取り直す。
- **原則として改変しない**(誤植修正は例外)
- **リポジトリ外の個人メモを指す番号(`rule N` / `memory rule N`)で規範を参照しない。** 番号は第三者が辿れない。規範の内容を本文に書き切るか、リポジトリ内の文書を指す
- 決定を覆す場合は新規 ADR を起こし、旧 ADR の「状態」を `撤回(####で上書き)` に変える
- 対象: データ変換・公開ガバナンス、可視化・技術選定、CSP・セキュリティ、運営方針

## 対象外

以下は ADR ではなく別の場所で管理します。

- 個別データセットの変換判断(セル結合の解釈・欠損の扱い) → `data/datasets/<id>/notes.md`
- 過去の記録に残る番号参照(`docs/reviews/` の検証記録、`data/datasets/*/` の取得・変換記録) → 事後に書き換えない。趣旨はいずれも同じ文に併記済み
- コードの実装方針 → コードコメント / PR 本文
- セッション中の作業状態 → `.claude/state/active.md`

## テンプレート

```markdown
# NNNN. タイトル

日付: YYYY-MM-DD\
状態: 採用 / 撤回(####で上書き)

## 背景
## 検討した選択肢
## 決定
## 帰結
## 撤回 / 再検討の条件
```

`日付:` の行末の `\` は、GitHub で `日付:` と `状態:` を別の行に描画するための改行(素の行のままだと 1 つの段落につながる)。ADR 0002〜0007 には無いが、ADR は原則改変しないので直さない。

## 索引

- [0001. 可視化は Observable Plot によるビルド時静的 SVG 生成とする](0001-build-time-svg-visualization.md)
- [0002. Cloudflare Web Analytics を手動スニペット方式で導入し CSP を最小限緩和する](0002-web-analytics-beacon-and-csp.md)
- [0003. VRT のベースラインを「main のコード × PR のコンテンツ」で撮り、判定を `threshold: 0` にする](0003-content-neutral-vrt-baseline-and-exact-threshold.md)
- [0004. lint と整形に oxlint / oxfmt を採用する(edu-evidence ADR 0037 ミラー)](0004-oxlint-and-oxfmt.md)
- [0005. サイト内検索に Pagefind を採用し、CSP に 'wasm-unsafe-eval' を足す](0005-pagefind-site-search-and-wasm-csp.md)
- [0006. build.yml と e2e.yml は PR でだけ回し、main への push では回さない](0006-ci-on-pull-requests-only.md)
- [0007. 本文を再配布できないデータセットは生テキストを入れず、取り下げは meta.json のリネームで行う](0007-raw-text-and-dataset-withdrawal.md)(手で外し忘れたときに止まる検査は 2026-12-27 の追記で訂正)
- [0008. 本文と出典のリンクは平常時も下線とアクセント色で示す](0008-underline-body-links.md)
- [0009. 立体地図のページに限り、WebGL(three.js)をクライアントで動かす](0009-webgl-explore-page.md)(トップページについては 0010 で一部を上書き)
- [0010. トップページでも WebGL(three.js)の立体の沖縄を動かす](0010-webgl-top-page.md)
- [0011. 和文の Web フォント(IBM Plex Sans JP)を、使う字に絞って自サイトから配る](0011-japanese-web-font.md)(等幅数字 `tnum` の記述は 2026-12-10 の追記で訂正)
