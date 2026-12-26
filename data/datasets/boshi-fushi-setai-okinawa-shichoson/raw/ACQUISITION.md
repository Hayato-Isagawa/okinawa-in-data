# 取得記録(2025年への更新。2026-12-26)

| ファイル | 表 | 取得先(statInfId) | md5 | 控え(時刻は UTC) | 追跡 |
|---|---|---|---|---|---|
| `wb41_01_boshi_setai_shikuchoson_statInfId000040506824.xlsx` | 2025年 不詳補完値 第41-1表 | `000040506824` | `fea499b6b6dc093ccafa86dfa9899f78` | `20261226133810` | しない |
| `wb44_01_fushi_setai_shikuchoson_statInfId000040506832.xlsx` | 2025年 不詳補完値 第44-1表 | `000040506832` | `49b5300021b5e81abcf8a85ed306a566` | `20261226133822` | しない |
| `wb10_kazoku_ruikei_ippan_setai_shikuchoson_statInfId000040506690.xlsx` | 2025年 不詳補完値 第10表 | `000040506690` | `67443a1adf20e7d5a247c9eaf7d3e941` | `20261226133854` | しない |
| `swb36_01_boshi_setai_shikuchoson_statInfId000040318004.xlsx` | 2020年 不詳補完値 第36-1表 | `000040318004` | `bcfb9c7fc345055743dcb72d799c6b6a` | `20261226133906` | しない |
| `swb39_01_fushi_setai_shikuchoson_statInfId000040318012.xlsx` | 2020年 不詳補完値 第39-1表 | `000040318012` | `f8b1d5bbabb855e049d052882e1faf67` | `20261226133919` | しない |
| `swb10_kazoku_ruikei_ippan_setai_shikuchoson_statInfId000040317881.xlsx` | 2020年 不詳補完値 第10表 | `000040317881` | `0ded399b55f70aff410f28b6c6782d72` | `20261226133932` | しない |
| `b41_01_boshi_setai_shikuchoson_statInfId000040506596.xlsx` | 2025年 原数値 第41-1表 | `000040506596` | `134baa1dda486ed67ff0adb96db582c5` | `20261226133655` | する |
| `b44_01_fushi_setai_shikuchoson_statInfId000040506604.xlsx` | 2025年 原数値 第44-1表 | `000040506604` | `d8ec70a4ef196f12a4f0b62c8b06720c` | `20261226133747` | する |
| `b10_kazoku_ruikei_ippan_setai_shikuchoson_statInfId000040506462.xlsx` | 2025年 原数値 第10表 | `000040506462` | `9ae6b6d468ede88f13e70815c2d42aea` | `20261226133757` | する |

- 取得先の URL は `https://www.e-stat.go.jp/stat-search/file-download?statInfId=<番号>&fileKind=0`、控えの URL は `https://web.archive.org/web/<時刻>/<取得先の URL>`
- **不詳補完値の Excel 6 本は、ファイルの情報に個人名が入っているため、原本を置かない。** e-Stat の利用規約で再配布はできる。原数値の 3 本には入っていない
- 変換(`npx tsx scripts/convert/boshi-fushi-setai-okinawa-shichoson.ts`)をやり直すときは、6 本を上の URL から取得し、上のファイル名で `raw/` に置く。リポには入らない(`.gitignore`)
- e-Stat で差し替えられたときは、控えから取る。URL の時刻の後に `id_` を付け、`curl -L --compressed` で取って、md5 を上の表と比べる。2026-12-26 に、9 本とも、控えの実体が取得した Excel とバイト一致することを確かめた

## 抽出テキスト

`*_okinawa.txt` の 6 本は、不詳補完値の Excel から、題・見出し(先頭 10 行)と、全国・沖縄県・41市町村の行を、タブ区切りで書き出したもの。第41-1表・第44-1表・第36-1表・第39-1表は全区分・全列、第10表は世帯人員「0_総数」の行の全列。

| ファイル | 元 | md5 | 控え |
|---|---|---|---|
| `ug_03_r7kokusei_yogo_kaisetsu.txt` | https://www.stat.go.jp/data/kokusei/2025/kekka/pdf/ug_03.pdf の `pdftotext -layout`(全ページ) | PDF: `ad30c34854e5cceb3bbde4df25007b4b` | `20260610025818` |
| `outline_01_r7kokusei_p54_fushohokan.txt` | https://www.stat.go.jp/data/kokusei/2025/kekka/pdf/outline_01.pdf の 54 ページ(PDF の 56 ページ目)の `pdftotext -layout` | PDF: `b92625d6e2d52a426243aa5bc9aa793f` | `20261118005311` |

PDF 2 本は置いていない。控えの実体は、取得した PDF とバイト一致する(2026-12-26)。

## 前の版(2020年の原数値)

`b36_01_…000032142682.xlsx`・`b39_01_…000032142690.xlsx`・`b10_…000032142501.xlsx` と `ug_03_r2kokusei_yogo_kaisetsu.*` は、2026-12-26 まで公開していた版の原本で、いまの変換では使わない。2026-12-26 に取り直した 3 本の Excel は、md5 が一致した(改定なし)。
