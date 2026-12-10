# 0011. 和文の Web フォント(IBM Plex Sans JP)を、使う字に絞って自サイトから配る

日付: 2026-12-09\
状態: 採用

## 背景

これまで和文はシステムフォント(ヒラギノ、Windows では BIZ UDGothic など)で出し、欧文の見出しと数字だけ Bricolage Grotesque を自サイトから配っていた。`public/fonts/README.md` は、理由を「MB 級の和文 Web フォント読み込みを避けるため」と書いている。

トップを作り直す試作(リポの外で作った)で、和文と数字の書体を 5 組見比べた(IBM Plex Sans JP、Zen Kaku Gothic New ほか。どれも SIL Open Font License 1.1)。運営者は IBM Plex Sans JP(和文・欧文)と Mona Sans(大きな数字)の組を選んだ(2026-12-09)。かぎ括弧の前後が詰まって見出しが締まり、数字も読みやすい。システムフォントのままだと、端末ごとに字の形と幅が変わり、詰めた文字組みが再現しない。

## 検討した選択肢

| 案 | 結果 |
|---|---|
| 今のまま(和文はシステムフォント) | 読み込みは増えない。端末ごとに見た目が変わる。Windows では UD フォントで読める |
| Google Fonts から読む | 手間は少ない。外のサーバーへの通信が増え、CSP の `font-src` と `style-src` を外へ開く必要がある |
| 使う字に絞った subset を、手で作って自サイトから配る | CSP は変えずに済む。字を足すたびに subset を作り直す必要があり、欠けた字は代わりの書体で黙って出る |
| 使う字に絞った subset を、ビルドのたびに dist の字から作る | 作り直しの手間と欠字は減る。Workers Builds の環境で fonttools(Python)を動かせるか確かめていない |

## 決定

- **本文と見出しは IBM Plex Sans JP(400 / 500 / 700)、大きな数字の表示は Mona Sans(幅 75)にする。** どちらも SIL Open Font License 1.1 で、ライセンス文を `public/fonts/` に置く。
- **和文はサイトで使う字に絞った subset にして、自サイトから配る。** CSP は変えない(`font-src` が無いので `default-src 'self'` が効く)。手で作るかビルドで作るかは、書体を入れる PR で、Workers Builds で fonttools が動くかを確かめてから決める。
- **subset は予約フォント名を含まない名前にする。** 2 つの書体のライセンス文は、予約フォント名(IBM Plex は「Plex」、Mona Sans は「Mona」)を定めている。OFL の FAQ は、Web フォントのための subset を改変として扱い、改変した版に予約フォント名を使うことを認めていない。そこで、subset のフォントの内部名と CSS の `font-family` を、予約フォント名を含まない名前にする。Mona Sans の幅を 75 に固定することも改変として扱う。
- **subset には、本文の詰め(`palt`)と表の等幅数字(`tnum`)の機能を残す。**
  - (2026-12-10 追記)IBM Plex Sans JP の原本には `tnum` も `pnum` も無かった。数字の送り幅は元から全部 630(Medium と Bold の「3」だけ 629・628)なので、表の桁は機能を使わずにほぼそろう。`tnum` と `pnum` が subset に残るのは数字の書体(Mona Sans)だけ。測った値と subset の作り方は `public/fonts/README.md` に書いた。
- **subset から欠けた字を検査で止める。** ビルドした全ページの HTML の、画面に出る字と、`<script type="application/json">` に埋め込んだ文字列(実行するスクリプトと `<style>` の中は除く)が、太さごとのファイルのどれにも欠けていないことを確かめる検査を足し、0 件で緑にならない下限を置く。JavaScript が実行時に描く字(サイト内検索の画面の文言、検索欄に打たれた字など)はこの検査では見えないので、代わりの書体で出ることを受け入れる。
- **図(Plot の SVG)の字は変えない。表の数字は Mona Sans にしない。** 図の字は Plot が `font-family="system-ui, sans-serif"` を付けていて、図の幅の見積もり(`chart.ts`)はその前提で作ってある。表の数字は本文の書体(IBM Plex Sans JP)の等幅数字(`tnum`)で桁をそろえる。Mona Sans の等幅数字は 0 に斜線が入るので、Mona Sans は大きな数字の表示にだけ、比例数字で使う。
  - (2026-12-10 追記)上の追記のとおり、表の数字の桁は `tnum` ではなく、IBM Plex Sans JP の数字が元から等幅であることでそろう。
- Bricolage Grotesque の扱い(残すか外すか)と `font-display` の方針、`/fonts/*` のキャッシュの指定(ファイル名にハッシュを付けるか)は、書体を入れる PR で決め、`public/fonts/README.md` に書く。

## 帰結

- 全ページで書体の読み込みが増える。大きさは subset の字数しだいで、PR で測って書く。
- Windows で BIZ UDGothic(UD フォント)を優先していた指定を外すことになる。読みやすさに配慮した書体を、見た目のそろいと引き換えに手放す。
- 字幅がシステムフォントと変わるので、全ページの狭い幅の掃引と VRT の差分の確認が要る(試作では、IBM Plex にすると幅 320px で冒頭の数字の見出しが 2 字で割れた)。
- 書体の差し替えでレイアウトがずれないか(CLS)を測る。
- subset を手で作る場合、新しい字を含むデータの PR では、VRT の main 側(main のコードと PR の `data/` で建てる。ADR 0003)が古い subset で描くため、差分が出うる。
- 実装はこの ADR の後の PR で入れる。`public/fonts/README.md` の「和文はシステムフォント」の記述は、実装の PR で直す。

## 撤回 / 再検討の条件

- subset の大きさが、読み込みの目標(ADR 0001 の Lighthouse Performance 90+)に見合わなくなったとき。
- 欠字の検査を保てなくなったとき。
