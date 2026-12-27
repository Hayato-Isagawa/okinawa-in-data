# データでみる沖縄 (okinawa-in-data)

沖縄県の公的データ(第1弾: 教育×子どもの貧困)を PDF 散在状態から構造化し、一次出典への恒久リンクと解説付き可視化で「読めるデータ」として提供する独立サイト。公式 OKINAWA DPF(カタログ型)の再カタログ化はしない。

2026-11 に非公開リポから移した。移行前に書いた文書・コメントに残るリポ名の付かない `#番号`・コミット SHA・Actions の run ID・`rule N` は移行前の環境のもので、第三者は辿れない。このリポの PR / issue の番号は移行前の番号と重なるが、別のものを指す。

## スタック

- Astro 7 (SSG) + React 19 + Tailwind CSS 4 + TypeScript / npm / Node 26 (mise)
- ホスティング: Cloudflare Workers static assets(wrangler.jsonc。Pages ではない)
- 可視化: Observable Plot を**ビルド時に静的 SVG 生成**(クライアント JS を増やさない)。チャートには必ず等価なデータテーブルを併設する。
  例外は立体地図のページ(`/explore/`)とトップの冒頭・地図の章の 2 つで、three.js をクライアントで動かす(ADR 0009・0010)
- **three の更新は、トップと `/explore/` を目で確かめてから手で入れる**(テストは描いた絵を見ない)。minor 以上の定期の更新は
  Dependabot が出さない(`dependabot.yml` の ignore)ので、手で上げる。この ignore はセキュリティ更新には効かず、three に脆弱性が出ると minor の PR が出る。
  `three` と `@types/three` を含む Dependabot の PR は、patch も含めて自動ではマージされず、開いたまま残る
  (`dependabot-auto-merge.yml` の `HOLD`)

**Node の版・`package.json` の `packageManager`・Cloudflare のビルド変数 `NODE_VERSION` のどれかを変えるときは、先に
[`docs/node-upgrade.md`](docs/node-upgrade.md) を読む**(版上げをやめるとき、プレビューか `main` のビルドが落ちたとき、途中から引き継ぐとき、Worker Previews に切り替えるときも)。
`.tool-versions` を上げても、Cloudflare のビルドの版は変わらない。同じ文書の手順 1 から手順 2 の確認まで(元の版に戻したときは、戻ったのを API で確かめるまで)の間は、手で `main` に入れない。

## 文書の置き場

主要な意思決定は `docs/decisions/`(ADR、連番 4 桁・原則改変しない)に記録する。関係する決定は、同ディレクトリの README の索引で探す(運用方針も同所)。

| すること | 先に読むもの |
|---|---|
| トップの文言・見出し・表・ボタン、トップに実行時に入れる断片(`/maps/*.svg`)やスクリプトが組む文、和文の折り返しの規則を足す・変える | [`docs/phrase-breaks.md`](docs/phrase-breaks.md) |
| テスト・VRT・`.github/workflows/`・Playwright の設定・`package.json` の `test:*` を足す・変える | [`docs/testing.md`](docs/testing.md) と、対応するテストのコメントとテスト名 |
| E2E・VRT を手元で回す、落ちた原因を調べる | [`docs/testing.md`](docs/testing.md) |
| 検査が緑であること(リンク切れの通知が無いことも)を、確かめた根拠にする | [`docs/testing.md`](docs/testing.md)「検査が見ていないもの」 |
| 書体の subset を作り直す(`check:fonts` が落ちた) | [`public/fonts/README.md`](public/fonts/README.md) |

## データ層の鉄則

- `data/` はサイト実装から独立したデータ資産。1データセット = `data/datasets/<id>/`(meta.json + data.csv + data.json + raw/ + notes.md)
- メタデータは `data/schema/dataset-meta.ts` の Zod スキーマが単一ソース。検証は `npm run check:data`
- **数値の転記は一次資料と逐語照合するまで `status: "published"` にしない**。`draft` が 1 件でもあると E2E(`datasets.spec.ts`)が赤になるので、照合を終えて `published` にしてからマージする。取得は `curl` + `pdftotext -layout`、WebFetch は概要把握のみ(逐語確認に使わない)
- `raw/` には pdftotext の生テキストを監査証跡として保存。変換の判断(セル結合の解釈・欠損の扱い)は notes.md に記録。
  出典の規約で本文を再配布できない、または再配布できるか確認できていないもの(`kodomo-chosa-konkyu-keinen`・`ses-gakuryoku-hogosha-chosa`)は生テキストをリポに入れず、
  `raw/README.md` に理由と原本の取得先を書く(`npm run check:data` は published の `raw/` が空でないことを求める。ADR 0007)
- `data.json` は `npm run build:json` で data.csv から生成する。手編集しない
- 同じ数値を取れるなら、出典は国の統計(e-Stat。利用規約は CC BY 互換)を優先する。沖縄県のサイトは利用規約が制限的で、
  著作権法で認められた場合を除いて転用・引用を認めていない(ADR 0007)
- 公開したデータセットの取り下げは、`meta.json` を `meta.json.hold` にリネームして止める(手で外す所がある。ADR 0007)

## 開発

dev サーバはバックグラウンドモードで起動する:

```
npm run dev -- --background
```

管理は `npm run dev -- stop` / `npm run dev -- status` / `npm run dev -- logs`(`astro` は PATH に無い)。

- clone 後に 1 回 `npm run prepare` で `.githooks/` を有効にする(`.npmrc` の `ignore-scripts=true` で `npm install` / `npm ci` は `prepare` を走らせない。README「セットアップ」)
- コミット前チェック: `npm run lint`(oxlint)+ `npm run format:check`(oxfmt。対象外は `.oxfmtrc.json` の `ignorePatterns`。ADR 0004)+ `npm run check`(astro check)+ `npm run check:data` + `npm run build` + `npm run check:fonts`
- 書体は使う字に絞った subset を自サイトから配る(ADR 0011)。新しい漢字を含む文言やデータを足すと `npm run check:fonts` が落ちうる
- 見た目に効く変更(`src/layouts` / `components` / `styles` / `pages` / `lib` / `data` / `assets` と `astro.config.*`)は `npm run vrt` も回す。
  **依存の更新も見た目に効く**ので `package.json` / `package-lock.json` も VRT の起動条件に入れてある(ADR 0003)
- コミットはユーザーの明示指示または承認を得てから行う
- ユーザー向けの変化がある PR では changelog ページを同時更新する
- 地図(`src/lib/map.ts`)の宮古・八重山のパネルは表示域(bbox)を明示する。石垣市の地物には尖閣諸島が含まれ、
  地物にフィットさせると北に間延びして海面が大半になる。尖閣諸島はデータから削除せず、表示域の外に置く

## テスト

E2E は `e2e.yml` が PR ごとに全部回す。手元では `npm run build` の後に `npm run test:e2e`(a11y だけなら `npm run test:a11y`)。古い `dist/` が残っていると、それを検査する。
手元で WebKit を初めて回すときは `npx playwright install webkit` が要る。

**`build.yml` と `e2e.yml` は PR で回り、`main` への push では回らない**(ADR 0006)。マージ後の `main` では Workers Builds がビルドし、E2E は週 1 回の run で回るが、
lint・整形・型・`test:*` は回らない。`e2e.yml` の週 1 回の run は、全 PR が引く Playwright のキャッシュの供給源でもある。

spec(`tests/`・`vrt/`)を書くとき:

- `test` と `expect` は `@playwright/test` ではなく `tests/fixtures.ts` から読む(`@playwright/test` からは型だけ。spec でないファイルも)。計測のスクリプトを外へ取りに行かせないため
- `browser.newContext` で自分で作る context には fixture が効かないので、作った直後に `blockBeacon(context)` を呼ぶ
- 応答が返らないときを見るテストは、`page.route` で応答しないハンドラーを足す
- Tab を押すときは `tests/keys.ts` の `tabKey()` を使う(素の `"Tab"` だと、macOS の WebKit ではフォーカスが移らず、落ちるか、何も確かめないまま通る)
- dist の HTML を文字列で探すときは、`<wbr>` を外してから語を探す

workflow と `node --test` のテスト(`test:lib`・`test:githooks`・`test:workflows`。`npm run check:all` と `build.yml` に入っている):

- **テストを足したら、`package.json` の下限の数値も上げる。** 上げ忘れても赤にならず、後でその分のテストが消えても気づけない(`--exact` を付けた `test:githooks` だけは、上げ忘れも赤になる)
- テストは `run:` を workflow から取り出して走らせる。数値や条件をテストに書き写さない(例外は各テストのコメントにある)
- `ci-summary.yml` と `dependabot-auto-merge.yml` を変えるときは、テストの期待値を直し、`run:` を変えたら `scripts/__tests__/fixtures/` の写しもコピーで直す(`run:` の中のコメントだけの変更でも)
- `lychee-action` を上げるときは、その版の `entrypoint.sh` を読み直す(通知の分岐がその挙動に依っている)
- YAML をパースする検査は `scripts/__tests__/workflow-yaml.mjs` を使い、`mergeKeyPaths` を併用する。`ambiguousYaml` は姉妹リポと同じ中身(2026-11 時点)

## ビジュアルリグレッションテスト(VRT)

`vrt.yml` が `main` と PR の両方をビルドし、同じ環境で撮り比べる(ADR 0003)。手元では `npm run vrt`(手元の `dist/` を、前に手元で撮った画像と比べる。`main` と比べる手順は `docs/testing.md`「VRT の補足」)。ベースライン PNG はコミットしない。

- main 側は「main のコード × PR の `data/`」でビルドするので、`data/` の変更が波及しただけの赤は出ない(ビルドできなければ main の `data/` で撮り直し、summary と artifact 名に degraded と出る)。素の main と比べるときは、Actions から `workflow_dispatch` で
  `neutral: false` にする
- 対象は全ページではなくテンプレートの代表。テンプレートを増やしたら `vrt/pages.spec.ts` に 1 行足す
- `/changelog/` は撮らない(PR ごとに 1 行増え、必ず差分が出て本当の崩れが埋もれる)
- 判定は `threshold: 0` + `maxDiffPixels: 500`、`retries: 0`(理由は `playwright.vrt.config.ts` と ADR 0003)
- WebGL で描く地図は、描画の結果が環境で変わりうるので、そのまま撮らない(撮り方は `vrt/` の各 spec の冒頭)
- 撮る前に、差し替えた計測のスクリプトが動いたことを各テストで見る(差し替えが外れても、CDN が答えている間は差分 0 で通るため)

## セキュリティ

- 静的優先。クライアント JS は、要る部品の `<script>` に限る(React の `client:` は 2026-12 時点で使っていない)
- CSP は `public/_headers` で管理。script-src を緩める変更は理由を ADR に残す
- 外部リンクは `rel="noopener noreferrer"`。`set:html` を使う場合はエスケープを確認
- SheetJS(`xlsx`)は npm レジストリの版ではなく、公式 CDN 配布の 0.20.3 を `package.json` で指定する。
  npm の版(0.18.5)は High の脆弱性が修正されていない
