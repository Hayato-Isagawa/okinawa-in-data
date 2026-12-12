# データでみる沖縄 (okinawa-in-data)

沖縄県の公的データ(第1弾: 教育×子どもの貧困)を PDF 散在状態から構造化し、一次出典への恒久リンクと解説付き可視化で「読めるデータ」として提供する独立サイト。公式 OKINAWA DPF(カタログ型)の再カタログ化はしない。

2026-11 に非公開リポから移した。移行前に書いた文書・コメントに残るリポ名の付かない `#番号`・コミット SHA・Actions の run ID・`rule N` は移行前の環境のもので、第三者は辿れない。このリポの PR / issue の番号は移行前の番号と重なるが、別のものを指す。

## スタック

- Astro 7 (SSG) + React 19 + Tailwind CSS 4 + TypeScript / npm / Node 26 (mise)
- ホスティング: Cloudflare Workers static assets(wrangler.jsonc。Pages ではない)
- 可視化: Observable Plot を**ビルド時に静的 SVG 生成**(クライアント JS を増やさない)。チャートには必ず等価なデータテーブルを併設する。
  例外は立体地図のページ(`/explore/`。ADR 0009)とトップの冒頭の立体の沖縄と地図の章(ADR 0010)の 2 つで、three.js をクライアントで動かす
  (冒頭は JavaScript の前と WebGL が使えないとき、ビルド時に描いた SVG の絵を出す)。**three の minor 以上の定期の更新は
  Dependabot が出さない**(`dependabot.yml` の ignore)。上げるときは手で上げ、トップと `/explore/` を目で確かめる。
  この ignore はセキュリティ更新には効かない — three に脆弱性が出ると minor の更新の PR が出る。
  **three と `@types/three` を含む Dependabot の PR は、patch も含めて自動ではマージされない**
  (`dependabot-auto-merge.yml` の `HOLD`)。開いたまま残るので、トップと `/explore/` を目で確かめてから手でマージする(ADR 0009・0010)

**Node の版を上げるときは、Cloudflare 側のビルド変数 `NODE_VERSION` も同じ値に上げる。**(姉妹リポでの決定の記録: Hayato-Isagawa/edu-evidence の ADR 0046 / 0047)Workers Builds は `.tool-versions` を読むが、その版ではビルドしない(2026-11-12 実測: 24.22.2 を指定しても既定の 24.22.1 で走った)。ビルドの版を決めるのは Worker `okinawa-in-data` の `NODE_VERSION` で、`.node-version` より優先される(2026-11-13 実測: `.node-version` に 26.13.1 を置いても `NODE_VERSION` の 24.22.3 で走った)。ビルド変数は本番(`main`)とプレビュー(それ以外のブランチ)で別々に持つ。変えたら Cloudflare の API `GET /accounts/{account_id}/builds/workers/{Worker のタグ}` を読み、`production_settings.environment_variables` と `previews_base_config.environment_variables` の両方で `NODE_VERSION` が新しい版になったことを確かめる(2026-12-11 時点で Worker `okinawa-in-data` は `previews_enabled: false`。Worker Previews に切り替えたら、この確かめ方が当てはまるかを実測してから、この段落を直す)。出たばかりの版は、Workers Builds のツールのインストール段階でビルドが落ちる(2026-11 の 24.22.3 は通るまで 1 日以上かかった)。Workers Builds の npm は `package.json` の `packageManager` でしか変わらず、無ければ既定の 10.9.2 になる。新しい Node に同梱の npm の版(nodejs.org の `dist/index.json` の `npm` 欄)に合わせる。このため次の順で上げる。

1. ダッシュボードで `NODE_VERSION` を新しい版にし、上の API で本番とプレビューの両方の値を確かめる
2. `.tool-versions` と、`package.json` の `packageManager` を上げる PR を出し、プレビュービルドのログの `Detected the following tools from environment:` に `nodejs@<新しい版>` と `npm@<同梱の版>` が出て、成功するのを確かめる。`packageManager` を上げ忘れると、Build の `check:package-manager`(`.tool-versions` の Node に同梱の npm と比べる)が赤になる。プレビュービルドが落ちたら(段は問わない)、または版上げをやめたら(PR を出す前でも後でも)、`NODE_VERSION` を元の版に戻し、上の API で両方の値が元の版に戻ったことを確かめる。ビルドが取り消された・走らなかった・出た版が違うときは、その場でビルドをやり直して確かめるか、同じく戻す。インストールの段で落ちたなら、戻したうえで、時間を置いて手順 1 からやり直す
3. CI も通ったら PR をマージする

手順 1 から手順 2 の確認までの間に `main` へ入った変更(Dependabot の自動マージを含む)は、そのビルドも新しい版で走り、入らない版なら落ちる(デプロイのコマンドまで進まないので、配信は前のビルドのまま残る)。この間は手で `main` に入れない。

## データ層の鉄則

- `data/` はサイト実装から独立したデータ資産。1データセット = `data/datasets/<id>/`(meta.json + data.csv + data.json + raw/ + notes.md)
- メタデータは `data/schema/dataset-meta.ts` の Zod スキーマが単一ソース。検証は `npm run check:data`
- **数値の転記は一次資料と逐語照合するまで `status: "published"` にしない**。取得は `curl` + `pdftotext -layout`、WebFetch は概要把握のみ(逐語確認に使わない)
- `raw/` には pdftotext の生テキストを監査証跡として保存。変換の判断(セル結合の解釈・欠損の扱い)は notes.md に記録。
  出典の規約で本文を再配布できない、または再配布できるか確認できていないもの(`kodomo-chosa-konkyu-keinen`・`ses-gakuryoku-hogosha-chosa`)は生テキストをリポに入れず、
  `raw/README.md` に理由と原本の取得先を書く(`npm run check:data` は published の `raw/` が空でないことを求める。ADR 0007)
- `data.json` は `npm run build:json` で data.csv から生成する。手編集しない
- 同じ数値を取れるなら、出典は国の統計(e-Stat。利用規約は CC BY 互換)を優先する。沖縄県のサイトは利用規約が制限的で、
  著作権法で認められた場合を除いて転用・引用を認めていない(ADR 0007)

## 開発

dev サーバはバックグラウンドモードで起動する:

```
astro dev --background
```

管理は `astro dev stop` / `astro dev status` / `astro dev logs`。

- clone 後に 1 回 `npm run prepare` で `.githooks/` を有効にする(`.npmrc` の `ignore-scripts=true` で `npm install` / `npm ci` は `prepare` を走らせない。README「セットアップ」)
- コミット前チェック: `npm run lint`(oxlint)+ `npm run format:check`(oxfmt。.astro / .md / .yml / .css / data/datasets / src/data/geo は対象外。ADR 0004)+ `npm run check`(astro check)+ `npm run check:data` + `npm run build` + `npm run check:fonts`
- **書体は使う字に絞った subset を自サイトから配る**(ADR 0011)。`npm run check:fonts` は dist の字が subset にあるかを見る
  (build.yml でも Build の後に回す)。新しい漢字を含む文言やデータを足して落ちたら、`public/fonts/README.md` の手順で subset を作り直す
- 見た目に効く変更(`src/layouts` / `components` / `styles` / `pages` / `lib` / `data`)は `npm run vrt` も回す。
  **依存の更新も見た目に効く**ので `package.json` / `package-lock.json` も VRT の起動条件に入れてある(ADR 0003)
- コミットはユーザーの明示指示または承認を得てから行う
- ユーザー向けの変化がある PR では changelog ページを同時更新する(公開後の運用)
- 地図(`src/lib/map.ts`)の宮古・八重山のパネルは表示域(bbox)を明示する。石垣市の地物には尖閣諸島が含まれ、
  地物にフィットさせると北に間延びして海面が大半になる。尖閣諸島はデータから削除せず、表示域の外に置く

## テスト(`tests/`)

`.github/workflows/e2e.yml` が PR ごとに `npx playwright test` で全部回す。手元では `npm run test:e2e`
(a11y だけなら `npm run test:a11y`)。**先に `npm run build` が要る** — a11y と search は読み込み時に `dist/` を走査し(無ければ ENOENT で落ちる)、
external-links はテストの中で `dist/` を走査し、headers は `dist/_headers` を読む。datasets は `data/` から対象を作り、公開範囲のテストは `dist/datasets/`・`dist/data/`・sitemap も走査する。external-links と headers 以外は `scripts/serve-dist.mjs` が配る `dist/` をブラウザで開く(同じポートに残っているサーバーは使わず、ポートが埋まっていれば起動の時点で止まる)。spec が読むパスはリポのルートから解決するので、別のディレクトリから `-c playwright.config.ts` で起動しても同じ対象を見る(config を渡さないと webServer・globalSetup・`forbidOnly` が効かない)。
CI では `test.only` が混ざると落ちる(`forbidOnly`)。

**spec は `test` と `expect` を `@playwright/test` ではなく `tests/fixtures.ts` から読む**(`@playwright/test` からは型だけ)。
fixture が、計測のスクリプト(`https://static.cloudflareinsights.com/**`。`BaseLayout.astro` が全ページで読む)を
外へ取りに行かせず、中身の無いスクリプトで応答する。async でも読み込みが終わるまで `load` は来ないので、CI から
この CDN への通信が止まると、`load` を待つ `page.goto` が時間切れになる(2026-12-02 に WebKit の 1 件で起きた。原因は推測で、
確かめていない)。差し替えても CSP の `script-src` の検査は残るが、送信が起きないので `connect-src` は見なくなる。
本物を読むのは `explore.spec.ts` の CSP のテストだけ(`useRealBeacon`)で、このテストは CDN が止まると今も時間切れになりうる。
そのテストは送信が起きたことも数える(本物を読む指定が外れると送信が起きず、connect-src の退行が違反として出ないまま緑になるため)。
`browser.newContext` で自分で作る context には fixture が効かないので、作った直後に `blockBeacon(context)` を呼ぶ。
応答が返らないときを見るテストは、`page.route` で応答しないハンドラーを足す(page の route は context の route より先に当たる)。
**差し替えが外れて本物が届いたら、fixture が落とす** — `blockBeacon` を通した context(fixture の context も通る)で、
差し替えの印の無い計測のスクリプトの応答を見たら記録し、テストの前と後に見る(テストの外 — `beforeAll`・`afterAll` — で届いた分は、同じワーカーで次に走るテストの前で落とす。そのテストは無関係でも落ちる。次のテストが無ければワーカーの後始末が落とす。retries を足すと、次のテストが retry で通って漏れる)。route の書き方(別名・glob・関数・`continue`・`fetch`・
`unroute`)によらず、応答が届いたかで見る。`useRealBeacon` を呼んだ context だけは記録しない(VRT のテストの中で呼ぶと、
別名で読んでいても例外になる。`vrt/beacon.spec.ts` が見る)。応答の来なかった回は記録されない — CDN が答えずに待ち続ければ
`goto` が時間切れになるが、接続を断られるなどですぐ失敗した回(手元がオフラインのときなど)と、context を閉じた後に
届くはずだった応答は、何も起きずに通る。fixture を通らないテストと `blockBeacon` を通らない context もこれでは見えないので、
spec が fixtures から読むこと、`tests/` と `vrt/` のほかのファイルが `@playwright/test` から値を読まないこと(import された先で
`test()` を登録できるため)、`beaconGuard` を上書きしないこと、`newContext`・`newPage` の形は
`scripts/lib/__tests__/e2e-fixtures.test.ts` が字面で見る(字面の届かない形は残る。下の test:lib の項目)。
差し替えが効くことと後始末の判定が効くことは `beacon.spec.ts` が見る。VRT(`vrt/`)も同じ fixture を通す(下の VRT の節。字面の検査は `vrt/` の spec にも当てる)。

**a11y.spec.ts 以外を、Chromium と WebKit の 2 つで回す**(`playwright.config.ts` の `projects`。a11y.spec.ts は Chromium だけ —
全ページの axe の検査は WebKit でも結果が同じで、WebKit のテスト時間の半分から 6 割を使っていた。WebKit でだけ崩れる
a11y の退行は見えなくなる。外すのがこの 1 ファイルだけで、Chromium が何も外していないことは
`scripts/lib/__tests__/playwright-config.test.ts` が見る(外れたテストは落ちないので、E2E は緑のまま検査だけが消える)。日本では Safari が全端末の 2 割強、
スマートフォンの 4 割を占める — StatCounter、2026-11)。手元で WebKit を初めて回すときは `npx playwright install webkit` が要る。
**WebKit のビルドは Safari そのものではなく、CI(Linux)のものは macOS のものとも別**なので、通ることは Safari で
動くことの保証ではない。Firefox は回していない(同じ統計で全端末の約 3%)。WebKit で書き方を変えている所:

- **Tab キー** — macOS の WebKit は、Safari の既定と同じく Tab ではリンクやボタンに止まらない。`tests/keys.ts` の
  `tabKey()` が、そのときだけ Option+Tab を返す。**テストで Tab を押すときは `tabKey()` を使う**(素の `"Tab"` だと、
  WebKit ではフォーカスが移らず、落ちるか、何も確かめないまま通る)
- **強制カラー** — WebKit は `forced-colors: active` のメディアクエリには当たるが、色は置き換えない。色が置き換わることを
  前提にしたテスト(地図の凡例とタブ)は WebKit では skip する。メディアクエリの中の CSS を見るテストは回る
- **計測のビーコン** — `explore.spec.ts` は、Cloudflare Web Analytics の送信に、テストの中で代わりに応答する。
  localhost からの送信が断られ、WebKit がそれをページのエラーとして報告するため。CSP のテストは本物のスクリプトを読み込み、
  送信も試みるので、CSP の `script-src` と `connect-src` の検査はどちらも残る(そのテストではスクリプトを差し替えない)
- **起動のフラグ** — `explore.spec.ts` のソフトウェア描画のフラグは Chromium にだけ渡す。Linux の WebKit は、
  知らない引数で起動に失敗する。WebKit で地図が代替表示に黙って落ちないことは、地図の枠が見えることの検査が担う
- ブラウザを足す・外すときは、`e2e.yml` の導入のステップと、キャッシュのキー(入れるブラウザの名前を含む)も直す

- **`a11y.spec.ts`** — dist の全ページを axe にかける(Chromium だけ)
- **`beacon.spec.ts`** — 計測のスクリプトが fixture の差し替えたもので、読み込みに失敗せずに動くこと(fixture の context ごと
  差し替えが外れると、後始末の判定も外れ、CDN が答えている間はほかのテストが通るため)。差し替えの印の無い応答が届くと fixture の後始末がテストを落とすこと
  (`test.fail()`。外へは出ず、`page.route` で印の無い応答を返して見る)。`beforeAll` と `afterAll` で届いた分が実行を落とす
  ことは、Playwright を一時ディレクトリの設定で別に起動し、終了コードと出力で見る(前の判定はテストの本体より先に落ち、
  ワーカーの判定はどのテストにも付かないので、`test.fail()` では見られない)
- **`datasets.spec.ts`** — データセットページが「サイトの約束」を守っているか。
  `npm run check:data` は meta.json のスキーマを見るが、**それが実際にページへ出ているかは
  見ていない**。ここがその隙間を埋める:
  - meta.json の **出典 URL がすべてリンクとして描画されている**(このサイトが提供して
    いるのは数字ではなく一次出典への恒久リンクなので、出典が出ていないページは
    情報が欠けているのではなく前提が崩れている)
  - **図があるページには表もある**(「チャートには必ず等価なデータテーブルを併設する」)
  - **meta.json を持たないデータセットはページ・配信ファイル・sitemap に出ない**(取り下げは
    `meta.json.hold` へのリネームで止める。ADR 0007)。`dist/datasets/` と `dist/data/` のディレクトリ、
    sitemap のデータセット URL のそれぞれが、meta.json を持つ id の集合と一致するかで見る。
    meta.json があるのに欠けたものと余計なものはいつでも落ちるが、**取り下げたものが外れているかを
    ここで見られるのは、取り下げ中のデータセットが実在するときだけ**。ローダーの除外そのものは
    `src/lib/__tests__/` が一時ディレクトリで見ている(以前は取り下げた実例を 1 件ずつ 404 で引き、
    実例が 1 件以上あることも求めていたので、唯一の実例を戻したとき(`data/datasets/kodomo-chosa-konkyu-keinen/notes.md`「公開再開」)に落ちた)
- **`navigation.spec.ts`** — 主要導線と 404
- **`interactions.spec.ts`** — 操作と見た目の規則。トップの「全国と比べる」の地図の切替で遅い応答が後から選んだ指標を上書きしないことと
  応答が返らないときの戻り、「戻る」で選択欄と地図が食い違わないこと、モバイルメニューを Tab で抜けたら閉じること、
  ヘッダーの現在地(強制カラーでも色以外で分かること)、カードの押せる範囲とフォーカスの輪郭(カードの角に沿う)、
  列の多い表の行見出しの固定、強制カラーでの凡例(平面の地図と地図の章のパネルの見本の色が互いに違うこと)と、地図の章の押しているボタンがシステムの強調色の枠で分かること、
  計測の応答が返らないときの操作、指標の選択欄の文字が 16px 以上であること、
  トップが 768〜1119px では地図を広げずに左右どちらにもはみ出さず、1120px から広げること(768〜1920px を 8px 刻みと 1119・2560px の幅で、ページを 1 回だけ開いて幅だけを変えて測り、そのうち 7 つの幅では開き直しても測る。地図のカード(「全国と比べる」)の左右の端と、カードの中の要素と文字がカードの上下左右に収まることも。指標を切り替えた全部の地図も 7 つの幅で見る。冒頭の立体の沖縄は WebGL を止めて JavaScript の前の絵のまま測る —
  描くと幅を変えるたびに描き直しが走り、このテストの時間に収まらないため)、ページ内リンクの着地点がヘッダーに
  隠れないこと、本文・出典のリンクの下線と色(ADR 0008。「全国と比べる」の地図の出典リンクも。
  ホバーの線の引き直しと、付けない場所も)、CSV ボタンの白文字の比、出典表記のコピーの成否、印刷で表が切れないこと、
  320px と 390px の画面での図の文字と凡例の大きさ、データセットのページとテーマページの図が置き場所 414px 以上でカードの幅いっぱいに出ること(置き場所 414〜539px は幅 480、540〜799px は幅 640/680、800px 以上は幅 950 の版)、図の文字が、480〜1296px と版の切り替わる境目のどの幅でも、出ている版(幅 480・640/680・950 は縮んで出る)で 11px 以上であること(折れ線・ランキング・テーマページとトップの経年の図)、ランキングの右の余白(値の範囲の右端から図の右端まで。最大の値の札が入る所)を札の文字の大きさで割った値が、文字を大きくした版(幅 680 と狭い幅用)でも文字のいちばん小さい版より小さくないこと(dist から集めたランキングのある全ページを、390・520・768・1280px で 4 つの版を 1 回ずつ出して測る。範囲の右端は棒・基準線・目盛りの線のいちばん右とみなす。2026-12 時点のデータの値は最長 5 字で、幅 680 の版の右の余白を 54 から 44 に戻しても切れないので、切れるかではなくこの値で比べる)、ランキングの値の札が、6〜9 字の値(末尾に 0 の付く表記を含む)を持つ仮のデータで描いた 4 つの版(幅 340・480・680・950)のどれでも図の右端で切れないこと(右の余白は値の字数からの見積もりで決めるので、札の幅はブラウザで測る)、図の文字(目盛りの数字など)が図の左右の端で切れず、互いに重ならないこと(dist から集めた図のある全ページと、トップの地図の経年の図。県内の指標の地図は、WebGL を止めて地図の章の stage に出す平面の地図で見る。320〜1280px の 6 幅。重なりは字の大きさの箱で比べる)、地図の文字(都道府県の地図の凡例の帯と、沖縄の地図の位置の地図の地名)が 320・390・1280px で 11px 以上で svg の外へ出ず、位置の地図の地名が枠に重ならないこと(dist から集めた地図のあるページと、トップで切り替えて出す地図)、狭い画面で開いてから印刷したときの折れ線、
  トップの代表数値(`GapBars.astro`)の棒の値がページの示す行と列の CSV のセルそのもので、幅の比が値の比と
  一致し、全国の行が「全国平均」の表記で出ること、動きを減らす設定と印刷では最初から最終の状態で見えること
  (印刷では棒の背景も刷る)、動きを許す設定ではスクロールに合わせて伸びること(`animation` の短縮形に戻すと
  圧縮後に無効になるので落ちる)、スクロールをどこで止めても 2 本の棒の比が値の比のままであること(棒ごとの
  `view()` で進めると下の棒が遅れて比が崩れるので、組のタイムラインで進める。位置は即時のスクロールで
  刻む — ページは滑らかにスクロールするので、そうしないと着く前の位置で測る)、棒が組の入りきった後に
  伸び始めて画面の中央で伸びきること(沖縄県の点と札も、点の列の位置で同じように進む)、「点の値を表で見る」を
  開いても点と札が薄くならないこと(カードの位置で進めると、カードが伸びたときに進み具合が巻き戻る)、
  縦に長い画面でもページの末尾では棒・点・札が最終状態になること、47 都道府県の点の数・位置・
  順位の文が表と CSV に一致すること、320px と 390px で値の文字・沖縄県の札・目盛が収まること、
  トップの数字の章の就学援助の差(大きな数字と文の全体。差の桁は CSV のセルの桁から求める)と推移の読み上げの文と表・
  推移の図の注記が 1 つで、CSV に無い年度の未収録を書いた meta.json の注意書きそのままであること・
  5 教科の点の位置と値と表・下回る教科の数(大きな数字と文)が CSV に一致すること、
  5 教科の値の札が 320〜1280px の 4 幅で図に収まり点に重ならないこと、5 教科の図が動きを許す設定では
  要素ごとに決まったアニメーション(点は subjects-pop、線と値は subjects-fade)で現れ、図が入りきる前は見えず、
  入りきってから中央までの途中では半ば見え、末尾では見えきること、その 3 つの位置のどれでも沖縄県の点の中心と線の両端が
  値の位置のままであること(点を横に動かすと、止めた位置で別の値に見える)、動きを減らす設定と印刷では動かないこと、
  よく見られているデータセットが `src/data/popular.ts` の順に並び、期間の文が年まで一致すること、
  作り方の章の出典(第9表と参考第2表)の URL・保存版・取得日と CSV の行と大きな数字が meta.json と CSV のままであること
- **`headers.spec.ts`** — `_headers` の CSP に `frame-ancestors 'none'` と `form-action 'self'` があるか(`dist/_headers` を読む)
- **`external-links.spec.ts`** — 別の窓で開くリンク(`target` が `_self` / `_parent` / `_top` 以外)が
  すべて `rel="noopener noreferrer"` を持つか。dist の全 HTML と `maps/*.svg`(MapExplorer が
  innerHTML に入れる断片)を linkedom で DOM にして見る。`<base target>` も見る。
  **0 件で緑にならないよう下限(100 件)を置いている**。実行時に JS が作るリンクは見ない
- **`explore.spec.ts`** — 立体地図のページ(`/explore/`、ADR 0009)。地図は WebGL で描くが、**描いた絵そのものは
  見ていない**。見るのは、本番と同じ CSP の下でエラー無しに地図が出ること、どの指標の表も行が県内の全市町村で
  値が CSV のセルの表記と一致すること(小数は末尾の 0 を落とさない。欠損は「データなし」)、行が市町村のページへ
  つながること、指標を切り替えると凡例(5 階級がつながり、表の最小と最大を覆う)・注記・出典の発行者・表が
  その指標のものになること、表の「地図で示す」で選ぶと名前・値・単位と強調の注記が読み取り欄に出ること、
  地図は押して離すと選べて、なぞるだけ・ドラッグでは選択が変わらないこと、ドラッグの後は角度のボタンが
  いまの視点に合うこと、地図の上でホイールを回してもページがスクロールすること、「寄る」「離れる」が
  キーボードで押せること、選ばれているボタンのフォーカスの輪郭が塗りと見分けられること、WebGL が
  使えないときと JavaScript が無効のときに表が読めること、320px と 390px で収まること、スクリプトが動く前と後で
  地図の下の要素(読み取り欄・表の見出し・表)の位置が変わらないこと(390px と 1280px。WebGL が使えるときも使えないときも。
  スクリプトの取得を止めた状態で位置を測ってから流す。地図の枠は最初から場所を取り、WebGL が使えないときも枠と操作の列は
  場所を残し(操作の列は隠す)、代替の説明を枠の中に出す。地図を前提にした文は `visibility: hidden` で場所を残す)、表と地図の操作のボタンは
  押せない状態(`disabled`)で配り、スクリプトが動いてから押せるようにしていること(WebGL が使えないときは、地図の操作は
  押せないまま、枠の上のスワイプはページのスクロールに返し(`touch-action: auto`)、操作の列は `visibility: hidden` で場所を残して隠す。読み上げで代替の説明より先に読まれない)、押せない状態で配る
  ボタンがすべて `autocomplete="off"` を持つこと(Firefox はリロードで、スクリプトが押せるようにしたボタンを押せる状態に戻すので、無いと
  スクリプトが届くまで「押せる」と伝わる。テストは Firefox で回していないので、配る HTML の属性で見る)、
  代替の説明が枠より長くなる低い画面(320×256px)でも枠の中でスクロールして最後まで読めること。**スクリプトが届かないときは、押せないボタンと空の枠が残り、代替の説明は出ない**(指標の選択欄は
  押せる状態で配る — スクリプトが届いた時点の値を読むので、先に変えても効く)。
  地図の上の操作を試すときは、地図を画面に入れてから操作する(画面の外にあるとマウスの操作が届かず、
  何も起きないまま進む)。描画が止まったかは `#explore-stage` の `data-settled` で待つ。WebGL が動かない環境で「使えないときの代替」に
  黙って落ちて緑にならないよう、ソフトウェア描画のフラグを付けて起動し、地図が出ていることを確かめている。
  指標のパネルの出し分けは `hidden` 属性ではなくクラス(`.explore-off`)でしている — Tailwind の土台が
  `[hidden]` を `!important` で隠していて、noscript のスタイルで上書きできないため
- **`hero.spec.ts`** — トップの冒頭の立体の沖縄(ADR 0010)。描いた絵そのものは見ない。本番と同じ CSP の下でエラー無しに
  canvas へ替わること(`#hero-stage` の `data-stage`。WebGL が動かない環境で絵に黙って落ちないよう、ソフトウェア描画の
  フラグで起動して先に確かめる)、動きを流すときは飛ばすボタンが出て、最大と最小の札と指標名の注記が落ち着くまで出ない
  こと(札が出た瞬間をページの中で見張る)、飛ばすボタンで最後の状態になりフォーカスが見出しへ移ること、動きを減らす設定・
  ページの途中の位置での読み込みでは流さないこと、途中で 40px を超えてスクロールすると飛ばしたのと同じになること、
  落ち着いたら `requestAnimationFrame` の回数が 2 秒間増えないこと、値の表(地図の章の最初の指標の表)の行が県内の全市町村で値が CSV のセルの表記と
  一致し、札が表の最大と最小を指すこと、WebGL(webgl・webgl2 の文脈だけ)が使えないときと JavaScript が無効のときに
  JavaScript の前の絵(島の path を持つ)と見出し・数字・表(の折りたたみ)が出ること、スクリプトが動く前と後で冒頭の文字・地図の章の見出しと選択欄と読み取り欄・
  「全国と比べる」の地図のカードの上端が動かないこと(390px と 1280px。canvas に替わった後と絵のままの両方。下の地図のカードの中は、
  操作の列をスクリプトの後に出すので動く)、320〜1280px で見出しがヘッダーの下に入らず main の直下の区画どうしが重ならないこと、
  320px と 390px で横にはみ出さず飛ばすボタンが 44px 以上あること、# の行き先へ開いたときと途中の位置で再読み込みしたときに
  飛ばすボタンを一度も出さないこと(先頭での再読み込みは流す)、動きの途中でスクロールしたまま落ち着いても札が出ること、
  飛ばすボタンにフォーカスを置いたままスクロールしても落ち着いたときにページが戻らないこと、描画の文脈が失われたら絵に戻り(絵の間は札と光の点を出さない)
  戻ったら描き直して canvas に替わること、落ち着いた冒頭に CSS のアニメーションと遷移が残っていないこと、見出しの文字を
  マウスで選べること、低い画面と横向きを含む 14 の大きさ(320×568〜1920×1080px)で見出しが最初の画面に収まり、説明も収まり(横向きのスマートフォンを除く)、島が説明と
  見出しに隠れず(絵の島の頂点を画面の位置へ写して数える)、札が文字ともう一方の札に重ならないこと、ブラウザの文字の大きさを
  24px と 32px にしても見出しが切れず数字が折れず指標名の注記が見出しに重ならないこと(Chromium は設定そのものを CDP で変え、WebKit はルートの文字の大きさを変える)、低い画面(1280×500px)でも文字の大きさの設定を上げると見出しが大きくなること、値の表を Shift+Tab で上へ戻ってもフォーカスした
  リンクが列見出しの下に隠れないこと
- **`map-chapter.spec.ts`** — トップの地図の章(冒頭と同じ stage を、スクロールで地図の姿勢へ移す。ADR 0010)。描いた絵そのものは
  見ない(範囲の検査だけは画面を撮り、島の色の画素の外接矩形を測る)。hero.spec.ts と同じくソフトウェア描画で起動する。
  本番と同じ CSP の下で、指標・範囲・選択・`#map-<key>-values` の全部の経路でエラーが出ないこと、指標ごとの表の行が県内の全市町村で
  値が CSV のセルの表記と一致し行が市町村のページへつながること、選択欄と表の「地図で示す」で選ぶと読み取り欄に名前・値・単位と
  ページへのリンクが出ること(全指標・全市町村)、未選択のときの読み取り欄の最大と最小が表と一致すること、地図を押して離すと選び
  ドラッグと進みきる前では選ばないこと、凡例の両端と階級が表と一致し欠けがあれば「データなし」の見本があること、「全体」のまま
  860px 以下へ縮むと本島へ移りフォーカスも移ること、広い画面でパネルの中を Tab で移るとどの要素も画面の中に見え指標のボタンが
  44px 以上あること、狭い画面で選択欄で選んだ後も選択欄が見えて「地図で示す」ではスクロールしないこと、範囲を選ぶとその範囲の
  どの市町村の島(選んだ札の指す点)もパネルにも画面の縁にもかからないこと(本島と全体は島の画素の外接矩形でも見る。大東の範囲には
  本島が画面の隅に写るため)、地図の章で落ち着いたら `requestAnimationFrame` が止まること、冒頭の札は地図の章へ進み始めると消え
  動きの途中で地図の章までスクロールしても一度も出ないこと、冒頭が stage より伸びる大きさで 8px 刻みにスクロールしても冒頭の札が
  文字に重ならないこと、「戻る」で # が変わればその指標を選び # の無い「戻る」では変えないこと、狭い画面の冒頭の絵が縦長のときだけ
  狭い画面用になること(ビルドした HTML の `<source media>` を読む)、立体を描けない 4 つの経路(WebGL を止める・`scene.json` が
  500・地図のスクリプトが届かない・描画の文脈を失う)で stage に平面の地図が出て選択欄と表が使えること、WebGL が使えないときに範囲の
  ボタンと凡例を場所を残して隠すこと、JavaScript が無効でもパネルと最初の指標の平面の地図が読めボタンが押せない状態で配られ
  `#map-<key>-values` の指標だけが見えること、スクリプトの前後で地図の章の見出しと選択欄が動かないこと、axe(地図の章で指標ごとに
  表を開いた状態・WebGL を止めた状態・スクリプトを止めて noscript を展開した状態。axe はページの中で動くので、JavaScript を
  無効にした状態の代わり)
- **`grounds.spec.ts`** — トップの地の区画(`data-ground`)。main の中の文字がどれもちょうど 1 つの区画に入っていて(入れ子なし)、
  フッターも区画を持つこと。区画ごとに、文字(4.5:1。大きい文字は 3:1)・本文のリンクの下線(3:1)・SVG の文字(4.5:1)・
  キーボードで移ったフォーカスの線(3:1。カード全体を押せるリンクは `::after` の線)の色が、祖先へたどった地の色に対して
  比を満たすこと、冒頭の地図の箱と重なる文字が区画より内側の要素に地を敷いていること。axe は下線・フォーカスの線・
  SVG の文字・canvas の上の文字を見ないので別に置く。文字の比は、冒頭の位置と、地図の章へ進んだ位置で指標ごとに表を開いた状態と、
  WebGL を止めて地図の章の stage に平面の地図を出した状態で測る。測った数の下限を置いている。動きの間だけ出る「飛ばす」ボタンの
  フォーカスの線も、動きの間に測る。条件つきで出る「検証中」の印と注記(数字の章の札と注記・データセットのカード・地図の出典の
  最初と切り替え後・地図の経年の図・地図の章の出典の 7 種)は、検証中のデータが無いと出ないので、出す側のソースから形(要素・class・style)を
  読んで、ふだん出る場所(経年の図の印は地図の出典の行の親)へ差し込んで測る。差し込んだ注記のリンクへはキーボードで移り、フォーカスの線も測る。ソースの形が変わって読めなくなったら落ちる
- **`search.spec.ts`** — サイト内検索(Pagefind、ADR 0005)が本番と同じ CSP の下で動くか。
  E2E の配信(`scripts/serve-dist.mjs`)は `public/_headers` を適用しないので、そこから読んだ CSP を同一オリジンの
  **全レスポンス**に付けて配る(Pagefind は WASM を Worker で動かし、Worker の CSP は Worker
  スクリプト自身のレスポンスで決まるため、HTML だけに付けると `'wasm-unsafe-eval'` を外しても通る)。
  索引から外したページ(更新履歴・検索・404)が、それぞれの本文にだけある語の結果に出ないことも
  見る — `data-pagefind-body` が 1 つも無いと Pagefind は全ページの body を索引するので、その後退も
  これで落ちる。市町村ページの `data-pagefind-ignore`(数値カード・順位の注記・指標の表・出典リスト)が
  外れると全市町村ページが結果に出る語でも引く。隣接する市町村のリンク(島の市町村には無い)も、出ているページで引く。データセットとテーマのページの表(`DataTable.astro`)の
  `data-pagefind-ignore` の外れは見ていない

**CI は PR でだけ回る。`main` への push では回さない**(2026-09-01。ADR 0006)。実測で push[main] だけが
捕まえた失敗は 0 件だった。2026-08-21 に Actions の月の枠が尽きて private 全リポの CI が 10 日間止まった
事故を受けている。マージ後の `main` では Workers Builds がビルドし、E2E は下の週 1 回の run で回るが、lint・整形・型・
`test:*` は回らない(反対意見と、公開後に枠の制約が当てはまらなくなったことは ADR 0006)。
**代わりに `e2e.yml` が週 1 で `main` を回す** — PR が作った Playwright キャッシュは他の PR から
見えず、`refs/heads/main` の run が作ったものだけが全 PR から引けるため。

Playwright ではないテストが 3 つある。いずれも `npm run check:all` と `build.yml` に入っている。

- **`scripts/lib/__tests__/`・`src/lib/__tests__/`**(`npm run test:lib`) — Excel → CSV の変換ヘルパーと、
  市町村の隣接(境界データの共有頂点で求めた組の一覧と、隣接の無い島の市町村。境界データを取り直して組が変わると落ちる)と、
  データセットのローダーが meta.json の無いディレクトリを読まないこと、`check:data` が meta.json の無い
  (取り下げ中・準備中の)データセットを指す relatedDatasets をエラーにすること、`check:package-manager` の判定
  (`packageManager` の形・`.tool-versions` と動いている Node の一致・同梱の npm との一致)、折れ線の系列の色と点の形
  (沖縄の系列は何本でも沖縄の色・全国は全国の色、地域でない系列には使わないこと、沖縄と全国の両方を名前に含む系列は地域でないこと、最初の沖縄の系列は丸・最初の全国の系列は四角(列の順によらない)、図の中で点の形が重ならないこと、同じ地域の 2 本目からの系列が破線(何本目かで模様が違う)で線を描く動きを持たないこと、図の破線の見た目の隙間(丸い端で縮んだ後)がどれも 2 以上あること、白と黒との 3:1、凡例に色と形の両方が出ること、凡例の見本にその系列と同じ色・模様の線が引かれること、見本の線が見本の枠に収まり点の形の左右に 6px 以上見えること、破線の見本ではどの点の形でも形の左右に隙間が見えること(線の部分どうしの間か、線の部分と形の間。線の外側の端の手前の空きと、線の端にちょうど乗る線の部分は数えない)、見本の数や名前が系列と合わないときにビルドを止めること)、折れ線の x 軸の目盛り(最新の年から等間隔に間引き、約 16px より詰めず間引きすぎないこと、10 個以上か帯の幅に収まらないときだけ縦書きにすること、軸ラベルが目盛りの文字の下に来ること。幅 340・480・640・950 と目盛り 2〜30 個(Plot が帯を整数に切り捨てない幅 340 の 38 個と、帯の式の足す順で切り捨ての結果が変わる幅 194 の 5 個も)で描き、帯の幅は描いた目盛りの位置の差で測る。縦書きの判定の境目(文字の幅 + 6)の前後 3px に入る図も含む)、折れ線の縦軸の目盛りの数字が、負の値と桁の多い値(10 桁・13 桁)でも図の左端から切れないこと(Verdana の字幅で測る。図の字は見る人の system-ui で変わるので、手元で測れた字のうち負の値でいちばん大きく欠けた字を使う。数字の幅の広い字(Geneva・ヒラギノの 0.67 文字分)の桁の多い正の値は見ていない)、図の版が決まった順に版ごとの名前で並ぶこと、
  書体の字の検査(`check:fonts`)が使う部品(HTML の画面に出る字と埋め込みの JSON・表示する属性・noscript を集め、実行するスクリプト・`<style>`・`<title>` と、`title`・`aria-label` の属性を外すこと、表示用のクラスを持つ要素の中の字を別に集めること、CSS の `content` の字、配っている WOFF2 の cmap を読むこと(数字の書体に ASCII と ‰ があり「あ」が無いこと、和文の 3 つの太さに「あ」「ア」「沖」「縄」があること)、WOFF2 でないファイルで例外にすること、欠けた字をコードポイントの順に並べること。dist 全体を集める部分と下限は見ていない)、
  E2E と VRT の spec が `tests/fixtures.ts` を通ること(Playwright と同じく `tests/` と `vrt/` の下を再帰的に既定の testMatch で集め、字面で見る。`tests/` と `vrt/` のほかのファイルも `@playwright/test`・`playwright/test` から値を読まないこと、`beaconGuard` を上書きしないこと、`newContext` の直後に `blockBeacon` を通し、`newPage` はその context か fixture の `context` で開くこと、`launchPersistentContext` と角括弧の `["newContext"]`・`["newPage"]` を使わないことも見る。E2E と VRT の config の testDir と testMatch(project も)は `playwright-config.test.ts` が、手元・CI・`vrt.yml` の `VRT_DIST` の値ごとに読み直して見る。動的な import と require の行き先を組み立てる形(変数・連結・`createRequire` など)、`tests/`・`vrt/` の外のファイルで登録する形、ほかの手段で context や page を作る形は捕まえない。`newPage` の受け手は名前で見るので、browser を `context` という名前で受ける形は通り、`page.context().newPage()` のような正しい形は落ちる。入れ子のディレクトリの spec は、import のパスが `./fixtures`(`vrt/` は `../tests/fixtures`)でないので、正しく読んでいても落ちる)
- **`.githooks/__tests__/`**(`npm run test:githooks`) — pre-commit / pre-push
- **`scripts/__tests__/`**(`npm run test:workflows`) — ワークフローに埋め込まれた判定ロジックと、VRT と E2E が使う配信スクリプト。
  auto-merge・link-check・ci-summary の 3 本はワークフローから `run:` ブロックを取り出し、`gh`(auto-merge は
  `sleep` も)をスタブして走らせる。**写しを置かないので、ワークフロー側を変えるとテスト対象も変わる**
  — 数値や条件をテストに書き写さない(例外として書き写して固定しているものは、下の各項目に書く。ci-summary の印の取得と照合・workflow 全体、auto-merge の workflow 全体とマージの本体など。走らせるのは写しではなく、いつも workflow から取り出した本体)。4 本目の `vrt-baseline.test.mjs` は `vrt.yml` を静的に走査する
  (下記)。5 本目の `serve-dist.test.mjs` は `scripts/serve-dist.mjs` を起動してリクエストする。
  6 本目の `zizmor-workflow.test.mjs` は `zizmor.yml` を `yaml` でパースして読む(全部の workflow に当てる `ambiguousYaml` の判定も、ここに置いている)。
  **6 本とも壊れ方が静かで、CI は緑のまま結果だけが変わる**:
  - `dependabot-auto-merge.yml` の待機ロジック — **main への唯一の自動書き込み経路**。
    2026-08-09 に a11y.yml を e2e.yml に置き換えて job 名が変わったとき、30 分沈黙 → CANCELLED に
    化け、PR が 2 本溜まるまで気づけなかった(2026-08-11 に修正)。
    three と `@types/three` を含む更新は、CI が緑でもマージの手順に入らず正常に終わること(名前は完全一致。
    大文字と小文字は区別しない)、更新される依存の名前を読めないときと、名前の一覧が fetch-metadata の
    出す形(`", "` 区切り)でないときは落ちることも固定している。
    **パースした workflow 全体も、決まった形と比べる** — ステップは fetch-metadata(SHA で pin。SHA の中身は見ない)と
    マージの 2 つで、ステップ・job・env・`if:`・権限・`continue-on-error`・`defaults` を足しても差し替えても落ちる
    (`id: metadata` を残して中身を差し替える、判定なしでマージするステップを足す、などを通さない)。
    マージのステップの `run:` は、写し(`scripts/__tests__/fixtures/auto-merge/merge-run.sh`)と 1 文字ずつ比べ、
    テストが走らせる本文が `run:` そのものであることも見る。**本体を変えたら(コメントだけでも)、写しもコピーで直す**。
    本体の書き換えは、挙動のテストが与える入力の範囲でだけ止まる — check の取得の URL を完全一致で見るテストがあり
    (`status=completed` などの絞り込みを足すと、実行中の check が見えなくなる。ただし見るのは 1 本のテストの
    最初の 2 回の取得だけ)、失敗として扱う結論(錨は成功以外、錨以外は成功・`neutral`・`skipped` 以外。一覧に無い値も含む)で
    止まること、決着していない状態はどれも待つことを、結論と状態ごとに回す。**挙動のテストだけでは本体の書き換えを
    塞ぎきれない** — テストが与えていない入力でだけ効く書き換え(判定の後や前に別のマージを足す、見ない check の
    配列に後から足す、1 ページに収まるかの閾値をずらす、同名の check の畳み方を変える、jq で app を絞る、など)と、
    テストの環境でだけ判定を残す故意の書き換えは、挙動のテストを通る(Hayato-Isagawa/okinawa-in-data#100)。
    これらを止めているのは上の写しとの照合で、本体と写しを同じ変更で両方書き換える形は PR の差分で見る。
    **この workflow を変えるときは、テストの期待値も直す**
  - `link-check.yml` の通知分岐 — open な Issue があると検出を捨てていたため、
    2026-08-17 に見つかった 404 が 2 日間どこにも出なかった(404 自体は 2026-08-19 に直し、
    通知の穴は 2026-08-20 に塞いだ)。既存 Issue の**探し方**(ラベル・状態)と**扱い方**
    (コメントか新規か)、`gh` 失敗時に赤くなることを固定している。
    **lychee が完走しなかった回も、1 本もリンクを見なかった回も通知する** — 何が切れたかは
    分からなくても、分からないこと自体を届ける。判定は「レポートが空か」ではなく
    **`# Summary` を含むか**で見る。pin した action は出力先を `mktemp` で先に作るため、
    lychee が panic してもフッタ 1 行だけの非空ファイルが残るので、空判定では取りこぼす。
    **0 件の回は `exit_code` では拾えない** — `failIfEmpty`(既定 true)は lychee の終了コードを
    0 のまま残して action だけが exit 1 するので(`entrypoint.sh:61-62`)、`continue-on-error`
    と合わさって job も緑になる＝週次チェックが恒久的に no-op になる。`steps.lychee.outcome`
    は continue-on-error 適用**前**の結果なので、そこで拾う。
    タイトルは 3 分岐(`found problems` / `could not produce a report` /
    `found no links to check`)。**シェルからは見えない YAML の配線も固定している**:
    通知ステップにも、その job にも `continue-on-error` が無いこと、
    `failIfEmpty: true` が明示されていること、`lychee-action` が読解した SHA に pin されて
    いること(**上げるときは `entrypoint.sh` を読み直す**)、lychee の `id: lychee` と
    `continue-on-error: true`、job の `issues: write`、`Upload report` が job を落とさないこと。
    通知ステップ・lychee・権限の 3 つと、テストが走らせる本文が通知ステップの `run` そのもので
    あることは、`yaml` でパースした結果で見る。**env / with の値は、そのステップの `env:` /
    `with:` の中で探す** — ファイル全体で探すと、別のステップへ移しても緑のままになる。
    **lychee には job より短い `timeout-minutes` を置いている** — job の制限に当たると GitHub は
    job を取り消し、通知ステップの暗黙の `success()` が偽になって Issue が立たない。ステップの
    制限なら runner は Failed として扱い、`continue-on-error` が job を続けるので「could not
    produce a report」で届く。前後のステップと kill が job の制限の内側に収まるよう、**差は 5 分以上**を
    テストが見る(`<` だけだと 29 / 30 でも通る)。**`npm ci` / build が固まった回と、手動・`concurrency` で
    取り消された回は、今も通知されない**(run の結果に残るだけ)
  - `vrt.yml` のベースライン配線(ADR 0003) — 運ぶ素材(`data/`)を 1 つ落としても VRT は走り、
    多くのページは通る。運ぶ・`paths` で監視する・描画に入らないと明言する、の三択と、運ぶのが
    ビルドより前であることを固定している
  - `ci-summary.yml` の通知判定 — PR の Actions が全部成功したときだけ PR に @メンション付き
    コメントを 1 件付ける(GitHub Mobile の通知を 1 回にまとめる)。失敗時に何もしない設計なので、
    判定が崩れて通知が消えても exit 0 のまま。`--jq` のフィルタは**実 jq に通す** —
    `.app.slug == "github-actions"` の絞り込みが無いと Cloudflare の check-run(`workflow_run` を
    起こさない)を待ち続けて通知が消える。`workflows:` の列挙が「`on:` に `pull_request` を持つ
    workflow の `name:`」と一致することも見る。重複防止の印は github-actions[bot] のコメントからだけ拾う。
    印を探す取得と照合の 3 行は、写しを置かない原則の例外として書き写して完全一致で固定する。gh のスタブが
    記録した呼び出しからも、check-runs の取得と投稿を除くとコメント一覧の取得 1 回(`--jq` は同じ式)だけが
    残ることを見る(fixture に例を並べるだけでは、fixture に無い項目や組み合わせで絞り込みを緩める・狭める
    書き換えを塞ぎきれない)。ただしこの 2 つは経路を写すだけなので、gh を通らない取得(`curl` など)・
    回していない条件(コメントの長さ・`GITHUB_EVENT_NAME` など)の分岐に足した照合・固定した 3 行を死んだコードにして
    別の変数で照合し直す形は塞げない(Hayato-Isagawa/edu-law#401)。ステップの外でも、workflow や job の
    `env`(`BASH_ENV`・`SHELLOPTS`)・`defaults.run.shell`・`on.workflow_run` の `types` / `branches`・`needs` で
    待たせる別の job などで、ステップを変えずに通知を黙って止められる。そこで同じく写しを置き、パースした
    workflow 全体を `zizmor-workflow.test.mjs` と同じ形で固定する。run だけは
    `scripts/__tests__/fixtures/ci-summary/notify-run.sh`(写し)と 1 文字ずつ比べ、テストが走らせる本文も
    同じ写しと比べる。これで上の形はどれも赤になる。**`ci-summary.yml` を変えるとき(`workflows:` の列挙に
    足すときも)はテストの期待値を直し、run を変えたら fixture もコピーで直す**。権限の置き場所・job と step の `if:`・notify の
    `if:` の式・通知ステップの env の値・`concurrency`(job には置かない)・テストが走らせる本文が
    notify の `run` そのものであることは、字面ではなく `yaml` でパースした結果で見る
    (`"permissions":` や `? permissions` のような等価な書き方を素通りさせない)。
    規則ごとに発火することは fixture で確かめている
  - `scripts/serve-dist.mjs`(VRT と E2E の webServer) — VRT は main 側も PR 側も PR のスクリプトで配るので、
    サーバーが壊れても両側が同じに壊れて差分 0 で通る(全部 404 でも `page.goto` は throw しない)。
    Content-Type・index.html と 301・無いパスへの 404.html(status 404)・root の外の 403 と、NUL を含むパス・読めないファイル・
    読めないディレクトリの配下・長すぎるパスで落ちないことを見る。長すぎるパスは 404、それ以外の
    I/O の失敗は 500 にして stderr に出す(VRT は status を見ないので、ログが唯一の手がかり)
  - `zizmor.yml` の検査を黙って無効にできる設定 — どれが崩れても job は緑のまま検査だけが効かなくなる。
    zizmor-action に渡すのが `advanced-security: false`・CI 用の空の設定(`rules: {}`)を指す `config:`・
    `collect: all` の 3 つだけであること、その設定を action の前の step で書くこと、トリガーが `pull_request`・
    週 1 回の `schedule`・`workflow_dispatch` であること、マージキーを使っていないこと、そして workflow 全体が
    決まった形であること(`env` の `ZIZMOR_OFFLINE`・`continue-on-error`・`if`・Checkout の中身も足せない)。
    `uses:` は Dependabot が上げるので形だけを見る(同じ action の古い SHA への差し替えは通る)

YAML をパースして見る検査(ci-summary・link-check・auto-merge の全体の形と build.yml 配線と各 workflow のトリガー・zizmor-workflow)は、共通の
`scripts/__tests__/workflow-yaml.mjs` を使う。**マージキー(`<<:`)は、使っていること自体を
違反にする** — GitHub Actions は展開しないので、`merge: true` で読むと
GitHub では効かない値が「ある」と見え、「あること」を求める検査が緩む。`!!merge <<:` と
`%YAML 1.1` の下の `<<:` は `merge: false` でも yaml が展開するので、マージキーは
展開後の値ではなく文書の木で探している。

共通ファイルには、手元の yaml と GitHub の runner で読みが食い違いうる書き方を拾う **`ambiguousYaml`** もある
(2026-11 時点で姉妹リポと同じ中身)。拾うのは、行区切りに使われうる単独の CR・U+0085・U+2028・U+2029、タブ・LF・CR
以外の制御文字(C0・DEL・C1。行区切りとして読まれる U+0085 を除くと、読みが食い違うのは NUL で、ほかは workflow で使わないので一緒に落とす)、yaml の警告(未知のタグ・
未知のディレクティブなど)、明示したタグ、`%YAML` のディレクティブ、`!!` 以外のハンドルを宣言するか `!!` の接頭辞を
差し替える `%TAG`(`!!` を既定と同じ `tag:yaml.org,2002:` で宣言し直す形は拾わない)、マップや列をキーにした形(`[x]: 1`)、
文字列でないキー(null・数値・真偽値。runner はキーを .NET の書式で文字列にしてから重複を判定するので、`null:` と `"":`
のような組が食い違う)、エイリアスをキーにした形(yaml はエイリアスで書いたキー(`&k t: 99` と `*k : 5`)の重複を検出
せず後に書いた値で読み、runner はアンカーを拒むか、読み直したうえで重複として拒む)、文字列のキーの重複(runner は大文字小文字を区別
せずに重複を判定するので、大文字小文字をそろえて比べる)。どれも yaml はエラーにせず読むので、同じ値に読めればパース結果で
比べる全体の固定(ci-summary・zizmor・auto-merge)を素通りする(Hayato-Isagawa/edu-evidence#868。このリポでも
`runs-on: !foo ubuntu-latest` が素通りした)。yaml のエラー(yaml が検出するキーの重複など)も拾うが、こちらは
`parseWorkflow` が例外を投げるので、全部の workflow を読む auto-merge・ci-summary のテストでも赤になる。
GitHub 側で読みが変わって挙動が変わるかは、actions/runner と YamlDotNet 5.3.0 のソースを読んで確かめただけで、
実行はしていない。
**判定は `.github/workflows/` の全部の workflow に当てる**(テストが読む workflow だけに当てると漏れる。以前は行区切りの
文字を ci-summary と zizmor の 2 本でしか見ていなかった)。判定自体が no-op に落ちていないことは、書き方ごとの fixture で
確かめる。マージキーの判定(`mergeKeyPaths`)は、auto-merge・ci-summary・link-check のテストの fixture でも条件を外すと赤に
なるが、判定そのものの書き方ごとの発火も fixture にまとめて確かめる(`!!merge` のタグの条件だけは、yaml 2.9.1 では Symbol の条件と重なって単独では固定できない)。3 本とも
`zizmor-workflow.test.mjs` の末尾にある。

`test:lib`・`test:githooks`・`test:workflows` は `assert-test-files.mjs` / `assert-test-results.mjs` を
通している。`node --test` は「glob が 0 件」「中身が空」「全件 skip」のどれでも exit 0 で
終わるので、守っているつもりのガードが no-op に落ちても気づけないため。下限 pass 数を
割ったら落ちる。**テストを足したら下限も上げること**(`package.json` の数値)。
`test:lib` は拡張子なしの import を tsx で解決するので、`--import tsx` を `assert-test-results.mjs` の
引数で渡し、`node --test` のフラグにしている。**`NODE_OPTIONS` で渡さない** — esbuild の worker にまで
引き継がれ、テストが chdir した後に初めての変換が起きると(chdir より前に読み込むモジュールがすべて
キャッシュにあり、chdir 先から tsx が見つからないとき)、worker が tsx を cwd から探して落ち、本体は時間制限なしで止まる
(test:lib が 7 分以上止まった実例がある)。引数なら worker には届かない。

## ビジュアルリグレッションテスト(VRT)

CI 内で `main` と PR の両方をビルドし、同一環境で撮り比べる(ファミリーと同じ「案A + コンテンツ中立」)。
ベースライン PNG はコミットしない(`vrt/__screenshots__/` は gitignore)。手元では `npm run vrt`。

- **main 側は「main のコード × PR のコンテンツ」でビルドする**(ADR 0003)。`data/`(datasets と
  schema)を PR 側から main の worktree へ `rsync --delete` で運んでからビルドするので、他ファイルの
  データセット追加・修正が波及しただけの赤は出ない。main のコードで PR の `data/` をビルドできなければ
  main 自身の `data/` で撮り直す(degraded。summary と artifact 名に出る)。運ぶ素材の allowlist と
  degraded 経路は `scripts/__tests__/vrt-baseline.test.mjs` が固定している(`test:workflows` の口)。
  `src/data/geo` は運ばず `paths` で監視する(描画の入力なので)。
  逃がし: Actions から `workflow_dispatch` で `neutral: false` にすると素の main と撮り比べる

- **対象は全ページではなくテンプレートの代表**。データセットは市町村(地図あり) /
  都道府県 / 経年の 3 型があるので 1 本ずつ。テンプレートを増やしたら
  `vrt/pages.spec.ts` に 1 行足す
- **`/changelog/` は撮らない**。PR ごとに 1 行増えるので、撮ると内容の追加だけで必ず差分が出て
  本当の崩れが埋もれる
- **判定は `threshold: 0` + `maxDiffPixels: 500`、`retries: 0`**(ADR 0003。500 は点線下線のノイズ実測 350〜370 px から)。同一ビルド同士の撮り比べは
  差分 0(当時の 13 本 × 2 幅=26 件が閾値 0 で全通過)。一方 `h2` の `letter-spacing` を 0.06em 変える実験では、
  ファミリー既定だった 0.01 だと 26 件中 2 件しか落ちない(0.001 では 12 件)。その後比率そのものを
  やめた — 許容量がページの長さに比例して長いページほど甘く、pixelmatch の既定 `threshold: 0.2`
  未満の色差は比率を下げても数えられないため(edu-law の実測)
- このリポは**テーマ切替も hydration も無く、チャートと地図はビルド時の静的 SVG**(ADR 0001)
  なので、撮るたびに変わる要素が構造的に無い。例外は WebGL で描く 2 つ — 立体地図のページ(`/explore/`、ADR 0009)と
  トップの冒頭と地図の章(ADR 0010)。描画の結果が環境で変わりうるので、`/explore/` は地図(`#explore-stage`)を覆って撮り、トップは WebGL を止めて
  JavaScript の前の絵(ビルド時の SVG)のまま撮る(覆うと地図の上に重ねた見出しまで塗る)のと、ソフトウェア描画で canvas に替えて
  落ち着き札が出てから canvas だけを隠して撮る(`home-canvas`。札・指標名の注記・canvas の後の組み方を見る。隠すと下の同じ視点の絵が写る)のと、
  地図の章までスクロールして落ち着いてから stage の中身を全部隠して画面の大きさで撮る(`home-map`。パネルと読み取り欄を見る。
  下の絵は冒頭の姿勢のままなので、canvas だけを隠すと地図の章の札と食い違う。札の位置は E2E で見る)の 3 本。後の 2 本は
  ソフトウェア描画のフラグで起動するので、別のファイル(`vrt/home-canvas.spec.ts`)にしている(同じ起動で全ページを撮ると、ほかのページが撮るたびに変わった)。どのページも書体が届くのを待って撮る。CI の main 側のベースライン(`vrt.yml`)は、冒頭の立体の沖縄より前の main を撮るときは冒頭が無いので、トップの 2 本は冒頭の状態を待たずに撮る(冒頭があるビルドでは必ず待つ)。
  地図の章より前の main では、`home-map` は冒頭の次の要素までスクロールして同じ切り抜きで撮る(見分けは地図の章の要素の有無)
- **計測のスクリプトは本物を読まない**。`vrt/pages.spec.ts` も `test` と `expect` を `tests/fixtures.ts` から読み、
  E2E と同じく中身の無いスクリプトで応答する(読み込みが終わるまで `networkidle` が来ないので、CDN が止まると
  時間切れになる)。main 側も PR 側も PR の spec で撮るので、両方に効く。スクリプトは何も描かないので絵は変わらない
  (2026-12-02 に手元で、本物と差し替えで同じビルドの 15 ページ × 2 幅を撮り、PNG がバイト単位で一致した)。
  fixture の context ごと差し替えが外れると(後始末の判定も外れるので)CDN が答えている間は差分 0 で通るので、
  撮る前に差し替えたスクリプトが動いたことを各テストで見る。
  `vrt/` に spec を足したときに fixture を通さない形は、`scripts/lib/__tests__/e2e-fixtures.test.ts` が字面で止める(`test:lib`)。
  fixture を通したうえで本物が届いた回は、E2E と同じく fixture の後始末が落とす(上のテストの節)。VRT では
  `useRealBeacon` を呼ぶと例外になる(`vrt/beacon.spec.ts`。撮る絵が CDN の応答しだいになるため)。
  fixture を読むので、`vrt.yml` の `paths` に `tests/fixtures.ts` も入れてある
- **依存の更新でも起動する**(`package.json` / `package-lock.json`。ADR 0003)。astro や tailwind の
  minor は生成される HTML と CSS を変えうるのに、以前は Dependabot PR で誰も見ていなかった。
  ローカルで撮り比べるときは `main` と PR の 2 ビルドを用意し、`VRT_DIST` を差し替えて
  2 回走らせる。`reuseExistingServer` は切ってあるので、ポート 4179 を**別のプロセスが
  掴んでいる**と起動の時点で止まる(以前は手元だけ再利用が有効で、居座っているプロセスを
  そのまま使い、別物を撮って差分 0 で通った)。E2E の設定とあわせて、切ってあることは
  `scripts/lib/__tests__/playwright-config.test.ts` が、手元に当たる環境(`CI` も `GITHUB_ACTIONS` も無い)と
  GitHub Actions に当たる環境(`CI=true`・`GITHUB_ACTIONS=true`)の両方で見る。VRT はさらに、`vrt.yml` が渡す
  `VRT_DIST` の値ごとにも読み直す(値は `vrt.yml` から読む。ほかに渡すのは PATH・HOME・TMPDIR だけ。
  これら以外の環境変数や、コマンドの引数で切り替える書き方は捕まえない)

## セキュリティ

- 静的優先。クライアント JS は必要な island に限定
- CSP は `public/_headers` で管理。script-src を緩める変更は理由を ADR に残す
- 主要な意思決定は `docs/decisions/`(ADR、連番 4 桁・原則改変しない)に記録する。運用方針と索引は同ディレクトリの README を参照
- 外部リンクは `rel="noopener noreferrer"`。`set:html` を使う場合はエスケープを確認
- SheetJS(`xlsx`)は npm レジストリの版ではなく、公式 CDN 配布の 0.20.3 を `package.json` で指定する。
  npm の版(0.18.5)は High の脆弱性が修正されていない
