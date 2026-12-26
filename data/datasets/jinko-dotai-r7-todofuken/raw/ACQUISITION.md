# 令和7年(2025)人口動態統計(確定数) 一次データ取得記録(2026-12-26)

- 公表ページ: https://www.mhlw.go.jp/toukei/saikin/hw/jinkou/kakutei25/index.html
- 公表は 2 回に分かれた。2026-09-30 は全国の総数だけで、都道府県別・年齢階級別の率は 2026-11-27 に追加された(公表ページの記載)。令和6年は 9 月 16 日の公表に都道府県別も入っていた
- 取得方法: `curl`(1 秒以上の間隔)

| ファイル | URL | md5 | 追跡 |
|---|---|---|---|
| `mhlw_r07_toukeihyo.xlsx` | https://www.mhlw.go.jp/toukei/saikin/hw/jinkou/kakutei25/xls/07_hyoR07.xlsx | `3bf67698be9f0372966d4011339241fe` | しない |
| `mhlw_r07_toukeihyo.txt` | 上の全シートの表示文字列をタブ区切りで書き出したもの | `fe421e0d1803179deb2096ba1765d44d` | する |
| `mhlw_r07_sankou_todofuken_juni.xlsx` | https://www.mhlw.go.jp/toukei/saikin/hw/jinkou/kakutei25/xls/09_sankouR07.xlsx | `3fc8abaa8339a6734a18d42ed10c8d8a` | しない |
| `mhlw_r07_sankou_todofuken_juni.txt` | 上の「表１ 総覧」だけを書き出したもの | `c344cb037ce0c55841bcf39a5931b38a` | する |
| `mhlw_r07_chosa_no_gaiyo.txt` | https://www.mhlw.go.jp/toukei/saikin/hw/jinkou/kakutei25/dl/01_cho.pdf を `pdftotext -layout` | `fc9f538778c4eb2aeec699f8ea8aec52` | する |
| `mhlw_r07_tfr_ni_tsuite.txt` | https://www.mhlw.go.jp/toukei/saikin/hw/jinkou/kakutei25/dl/10_tfrR07.pdf を `pdftotext -layout` | `6a38d1cf87f5f45075dedbf120e86801` | する |
| `estat_4-5_tfr_000040525844.csv` | https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040525844&fileKind=1 (Shift_JIS を UTF-8 に変換) | `8c4cd6dc75a937476a24ed4fb4a8eafc` | する |

- 概況の PDF(`dl/05_gaikyouR07.pdf`・`dl/06_gaikyoR07.pdf`)と報道発表資料(`dl/04_houdouR07.pdf`)は、担当職員の氏名が載っているのでリポに入れていない
- インターネット・アーカイブの控え: 公表ページは `web/20261214060827` にある。控えが無かった次の 4 本は、2026-12-26 に保存を依頼した(時刻は UTC)。e-Stat の CSV は `meta.json` の `archiveUrl` に付けた
  - `xls/07_hyoR07.xlsx`: `web/20261226121514`。`id_` で取得した実体が、手元の Excel とバイト一致する
  - `xls/09_sankouR07.xlsx`: `web/20261226121910`。同じくバイト一致する
  - `dl/10_tfrR07.pdf`: `web/20261226121603`。同じく、取得した PDF とバイト一致する(md5 `1d69dde83e083aea5c9aa2e2badde4b1`)
  - e-Stat の CSV: `web/20261226121646`。Shift_JIS を UTF-8 に変換し、改行をそろえると、`raw/` の CSV と一致する

## 定義の逐語

第５表の注:

> １）都道府県別の表章は、出生は子の住所、死亡は死亡者の住所、死産は母の住所、婚姻は夫の住所、離婚は別居する前の住所による。
> ６）合計特殊出生率の算出に用いた人口は、各歳別の日本人女性人口である（21頁参照）。

「諸率の算出に用いた人口」(都道府県・男女別人口（日本人人口）)の資料:

> 資料：「令和７年国勢調査に関する不詳補完値（参考表）」（総務省統計局）

令和6年の資料は「人口推計（2024年10月１日現在）」だった。

調査の概要(合計特殊出生率の分母):

> 国勢調査年次：平成22（2010）年までの国勢調査年次…「母の５歳階級別の出生数」及び「５歳階級別日本人女性人口」
> 平成27（2015）年以降の国勢調査年次…「母の各歳別の出生数」及び「各歳別日本人女性人口」

## 利用規約(2026-12-26 に確認)

- 厚生労働省: 公共データ利用規約(第1.0版)準拠(https://www.mhlw.go.jp/chosakuken/index.html )
- e-Stat: 政府標準利用規約(第2.0版)準拠・CC BY 互換(https://www.e-stat.go.jp/terms-of-use )
