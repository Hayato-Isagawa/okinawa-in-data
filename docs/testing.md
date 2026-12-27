# テストの回し方・背景と、検査が見ていないもの

どのテストが何を見るかは、各ファイルの冒頭のコメントとテスト名にある。書くときの決まりは `CLAUDE.md`「テスト」に置く。この文書には、その背景、テストのファイルに書いていない注意、検査が緑でも確かめたことにならないものを置く。

## E2E の回し方

- `a11y.spec.ts` と `search.spec.ts` は読み込み時に `dist/` を走査し(無ければ ENOENT で落ちる)、`flat-map.spec.ts` は読み込み時に `dist/index.html`、テストの中で市町村の地図のページと `dist/maps/` を読み(無ければ同じく落ちる)、`external-links.spec.ts`・`interactions.spec.ts`・`search.spec.ts` にはテストの中で `dist/` 全体を走査するものがあり、`headers.spec.ts` は `dist/_headers` を読む。`datasets.spec.ts` は `data/` から対象を作り、公開範囲のテストは `dist/datasets/`・`dist/data/`・sitemap と、リンクを見るために全ページの HTML と `maps/*.svg` も走査する。external-links・flat-map・headers 以外は、`scripts/serve-dist.mjs` が配る `dist/` をブラウザで開く
- 同じポートに残っているサーバーは使わず、ポートが埋まっていれば起動の時点で止まる(E2E と VRT の両方)
- spec が読むパスはリポのルートから解決するので、別のディレクトリから `-c playwright.config.ts` で起動しても同じ対象を見る。config を渡さないと webServer・globalSetup・`forbidOnly` が効かない

## ブラウザ

`a11y.spec.ts` 以外を、Chromium と WebKit の 2 つで回す(理由と実測は `playwright.config.ts` のコメント)。

- 日本では Safari が全端末の 2 割強、スマートフォンの 4 割を占める(StatCounter、2026-11)
- WebKit は `forced-colors: active` のメディアクエリには当たるが、色は置き換えない。色が置き換わることを前提にしたテスト(地図の凡例の色と、トップの地図の章の押しているボタンの塗り)は WebKit では skip する。メディアクエリの中の CSS を見るテストは回る
- ソフトウェア描画のフラグは Chromium にだけ渡す。Linux の WebKit は、知らない引数で起動に失敗する
- ブラウザを足す・外すときは、`e2e.yml` の導入のステップと、キャッシュのキー(入れるブラウザの名前を含む)も直す

## 計測のスクリプトの差し替え

しくみと、記録されない場合は `tests/fixtures.ts` の冒頭にある。

- 本物を読むのは `explore.spec.ts` の CSP のテストだけ(`useRealBeacon`)で、このテストは CDN が止まると今も時間切れになりうる
- `retries` を足すと、テストの外(`beforeAll`・`afterAll`)で届いた本物を落とす判定が、次のテストの retry で通って漏れる
- fixture を通ることは `scripts/lib/__tests__/e2e-fixtures.test.ts` が字面で見る。字面の届かない形と、正しくても落ちる形は、同ファイルの冒頭にある
- 差し替えても VRT の絵は変わらない(2026-12-02 に手元で、本物と差し替えで同じビルドの 15 ページ × 2 幅を撮り、PNG がバイト単位で一致した)

## 立体地図のテスト

- 地図の上の操作を試すときは、地図を画面に入れてから操作する(画面の外にあるとマウスの操作が届かず、何も起きないまま進む)
- 描画が止まったかは `data-settled` で待つ(`/explore/` は `#explore-stage`、トップは `#hero-stage`)
- WebGL が動かない環境で代替の表示に黙って落ちて緑にならないよう、地図が出ていること(トップは canvas に替わったこと)を先に確かめる

## 下限と、`node --test` の口

`test:lib`・`test:githooks`・`test:workflows` は `scripts/assert-test-files.mjs` / `scripts/assert-test-results.mjs` を通す(理由は両ファイルの冒頭)。下限の値は `package.json` にある。`test:githooks` は `--exact` を付け、件数が多くても落とす(上げ忘れにその場で気づくため)。

`test:lib` の `--import tsx` は `assert-test-results.mjs` の引数で渡し、`NODE_OPTIONS` では渡さない。esbuild の worker にまで引き継がれ、テストが chdir した後に初めての変換が起きると(chdir より前に読み込むモジュールがすべてキャッシュにあり、chdir 先から tsx が見つからないとき)、worker が tsx を cwd から探して落ち、本体は時間制限なしで止まる(test:lib が 7 分以上止まった実例がある)。

## 検査が見ていないもの

### 緑でも確かめたことにならないもの

- **Safari と Firefox で動くこと** — WebKit のビルドは Safari そのものではなく、CI(Linux)のものは macOS のものとも別なので、通ることは Safari で動くことの保証ではない。Firefox は回していない(StatCounter で全端末の約 3%、2026-11)
- **地図の章の、最初の指標以外での名前の札** — `map-chapter.spec.ts` の名前の札のテストが見るのは最初の指標だけ。置く所が無い札は出さないので、ほかの指標と小さな画面では出ないことがある
- **実行時に JS が作るリンクの `rel`** — `external-links.spec.ts` はビルドした HTML と `maps/*.svg` だけを見る
- **トップに新しく足した「検証中」の印と注記の色** — `grounds.spec.ts` が測るのは、ソースから形を読む 7 種だけ(数字の章の札と注記・データセットのカード・地図の出典の最初と切り替え後・地図の経年の図・地図の章の出典)
- **折れ線の縦軸の、数字の幅の広い字(Geneva・ヒラギノの 0.67 文字分)での桁の多い正の値** — `chart.test.ts` は Verdana の字幅で測る
- **`link-check.yml` の、`npm ci` / build が固まった回と、手動・`concurrency` で取り消された回** — 通知されず、run の結果に残るだけ
- **`!!` を既定と同じ `tag:yaml.org,2002:` で宣言し直す `%TAG`** — `ambiguousYaml` は拾わない
- **GitHub 側での YAML の読み** — `scripts/__tests__/workflow-yaml.mjs` の `ambiguousYaml` が拾う書き方で GitHub の挙動が変わるかは、actions/runner と YamlDotNet 5.3.0 のソースを読んで確かめただけで、実行はしていない(経緯は Hayato-Isagawa/edu-evidence#868)

### そのテストは見ないが、ほかの検査が一部を止めるもの

テストごとの限界と、それを止める検査を組で書く。

- **CSP の `connect-src`** — 計測のスクリプトを差し替えたテストでは送信が起きないので、送信先(`https://cloudflareinsights.com`)の許可を見ない。送信先は、本物を読む `explore.spec.ts` の CSP のテストが見る。`'self'` は、差し替えたままの `hero.spec.ts`・`map-chapter.spec.ts`・`search.spec.ts` が、CSP を付けて同じオリジンから取得するテストで見る
- **WebKit でだけ崩れる a11y** — 全ページを axe にかける `a11y.spec.ts` は Chromium でしか回さない。WebKit で axe にかけるのは、トップ(`map-chapter.spec.ts`)と `/search/`(`search.spec.ts`)で、ほかのページは WebKit では axe にかからない
- **立体地図の描いた絵** — E2E は主に DOM で見る。地図の章の範囲の検査は、島の色の画素の外接矩形を測るので、島が描かれなければ落ちるが、絵が正しいかは見ない。トップの冒頭の描画の文脈が戻った後の検査も、島の色の画素があることだけを見る。どちらも `tests/island-box.ts` で画面を撮って数える(canvas を `drawImage` で読むと、描けていても透明が返り、何も描かれていないときと見分けられない)。VRT は地図を覆うか、隠すか、WebGL を止めて撮る
- **`/explore/` でスクリプトが届かないとき** — 押せないボタンと空の枠が残り、代替の説明は出ない。`explore.spec.ts` は、届くまでボタンが押せないことと、届く前後で地図の下の要素が動かないことを見る。届かないままの画面で読み手に説明が無いことは、赤にならない。指標の選択欄は押せる状態で配る(スクリプトが届いた時点の値を読むので、先に変えても効く)
- **取り下げたデータセットが外れていること** — `datasets.spec.ts` が見るのは、データセットのページ・配信ファイル・sitemap に出ていないことと、一覧やページの本文にそのデータセットへのリンクが残っていないこと。どちらも、取り下げ中のものが実在するときだけ検査になる。ローダーの `readDatasets` の除外は、取り下げ中のものが無くても `src/lib/__tests__/datasets.test.ts` が見る。ほかの `meta.json` の `relatedDatasets` に残った id は `check:data` が、`getDataset(id)` で直に引く箇所はビルドが止める(手で外す所は ADR 0007)。リンクの無い文や数値だけが残った場合は赤にならない
- **`check:fonts` の、dist 全体を集める部分と下限** — `font-glyphs.test.ts` は部品だけを見る。集める字かファイルが大きく減れば `check:fonts` 自身の下限で落ちるが、下限を割らない欠けは通る
- **action の SHA の中身** — auto-merge(`dependabot/fetch-metadata`)と zizmor(`zizmor-action`)のテストは `uses:` の形だけを見るので、同じ action の古い SHA への差し替えは通る。版のコメントを残して SHA だけを替えた形は、CI の zizmor が指摘する(zizmor 1.33.1 のソースで確かめ、実行はしていない)。コメントも古い版に揃えた形は、この指摘に掛からない
- **`dependabot-auto-merge.yml` のマージの本体** — 挙動のテストは、与える入力で結果が変わる書き換えを止める。与えない入力でだけ効く書き換え(3 回目からの check の取得の URL を変えるなど。URL を完全一致で見るテストは、最初の 2 回の取得を見る)は、写しとの照合が止める。写しも同じに変えると照合は通るので、PR の差分で見る

## VRT の補足

- ローカルで撮り比べるときは `main` と PR の 2 ビルドを用意し、`VRT_DIST` を差し替えて 2 回走らせる。1 回目で `main` の画像を保存し、2 回目で PR と比べる

  ```
  VRT_DIST=<main の dist> npm run vrt -- --update-snapshots=all
  VRT_DIST=<PR の dist> npm run vrt
  ```

  1 回目の `--update-snapshots=all` を省くと、前に撮った画像が残っているときはそれと比べ、`main` と違っても緑になりうる。画像が無いときは、保存したうえで赤になる。`=all` を付けないと、差が `maxDiffPixels` 以内の古い画像は書き直されない
- 比率で判定していたころの記録: 同一ビルド同士の撮り比べは差分 0(当時の 13 本 × 2 幅=26 件が閾値 0 で全通過)。一方 `h2` の `letter-spacing` を 0.06em 変える実験では、ファミリー既定だった 0.01 だと 26 件中 2 件しか落ちない(0.001 では 12 件)。その後比率そのものをやめた(ADR 0003)
