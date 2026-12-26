# 表26-04(令和8年1月1日現在) 取得記録(2026-12-26)

| ファイル | 取得先 | md5 | 追跡 |
|---|---|---|---|
| `juki-2604.xlsx` | https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040479050&fileKind=0 | `5dc13703c11e2c6c04eb282e7d89fd7b` | しない |
| `juki-2604_okinawa.txt` | 上の Excel から、題・見出し・全国計・沖縄県の行・注を、タブ区切りで書き出したもの | `286bed5408324110c13b854d2873e935` | する |

- **`juki-2604.xlsx` は、ファイルの情報に個人名が入っているため、原本を置かない。** e-Stat の利用規約で再配布はできる
- 変換(`npx tsx scripts/convert/nenshojinko-okinawa-shichoson.ts`)をやり直すときは、上の URL から取得し、`raw/juki-2604.xlsx` として置く。リポには入らない(`.gitignore`)
- e-Stat で差し替えられたときは、インターネット・アーカイブの控え https://web.archive.org/web/20261226121512id_/https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040479050&fileKind=0 から取る。gzip で届くので、`curl -L --compressed` で展開して取り、md5 を上の表と比べる。2026-12-26 に、展開した実体が、取得した Excel とバイト一致することを確かめた

## 表25-04(令和7年1月1日現在。前の版の原本)(2026-12-27)

| ファイル | 取得先 | md5 | 追跡 |
|---|---|---|---|
| `juki-2504.xlsx` | https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040306654&fileKind=0 | `db5c6183d37853ad95b508e4cc0d7475` | しない |
| `juki-2504_okinawa.txt` | 上の Excel から、題・見出し・全国計・沖縄県の行・注を、タブ区切りで書き出したもの | `9f1d237b5084cf1fe43c31b766d1e355` | する |

- **`juki-2504.xlsx` は、ファイルの情報に個人名が入っているため、原本を置かない。** e-Stat の利用規約で再配布はできる。2026-12-27 までは置いていた。同日に取り直した e-Stat の版は、置いていた原本とバイト一致した
- いまの変換は読まない
- 控えはインターネット・アーカイブにある。gzip で届くので、`curl -L --compressed` で展開して取り、md5 を上の表と比べる。2026-12-27 に、展開した実体が原本とバイト一致することを確かめた
  - `juki-2504.xlsx`: https://web.archive.org/web/20260712234733id_/https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040306654&fileKind=0
