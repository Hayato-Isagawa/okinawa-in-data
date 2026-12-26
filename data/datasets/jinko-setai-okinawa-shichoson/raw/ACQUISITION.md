# 表26-03(令和8年1月1日現在) 取得記録(2026-12-26)

| ファイル | 取得先 | md5 | 追跡 |
|---|---|---|---|
| `juki-2603.xlsx` | https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040479049&fileKind=0 | `deb568bc3207b54429de0c8ee125e82e` | しない |
| `juki-2603_okinawa.txt` | 上の Excel から、題・見出し・全国計・沖縄県の行・注を、タブ区切りで書き出したもの | `d97a7d40caafbd1c9ed305666a16133e` | する |

- **`juki-2603.xlsx` は、ファイルの情報に個人名が入っているため、原本を置かない。** e-Stat の利用規約で再配布はできる
- 変換(`npx tsx scripts/convert/jinko-setai-okinawa-shichoson.ts`)をやり直すときは、上の URL から取得し、`raw/juki-2603.xlsx` として置く。リポには入らない(`.gitignore`)
- e-Stat で差し替えられたときは、インターネット・アーカイブの控え https://web.archive.org/web/20261226121512id_/https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040479049&fileKind=0 から取る。gzip で届くので、`curl -L --compressed` で展開して取り、md5 を上の表と比べる。2026-12-26 に、展開した実体が、取得した Excel とバイト一致することを確かめた

## 表25-03(令和7年1月1日現在。前の版の原本)(2026-12-27)

| ファイル | 取得先 | md5 | 追跡 |
|---|---|---|---|
| `juki-2503.xlsx` | https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040306653&fileKind=0 | `f0ca04194269d84cbe26ca306c80ff1d` | しない |
| `juki-2503_okinawa.txt` | 上の Excel から、題・見出し・全国計・沖縄県の行・注を、タブ区切りで書き出したもの | `a21646222208ffaa2db308b703c0f86b` | する |

- **`juki-2503.xlsx` は、ファイルの情報に個人名が入っているため、原本を置かない。** e-Stat の利用規約で再配布はできる。2026-12-27 までは置いていた。同日に取り直した e-Stat の版は、置いていた原本とバイト一致した
- いまの変換は読まない
- 控えはインターネット・アーカイブにある。gzip で届くので、`curl -L --compressed` で展開して取り、md5 を上の表と比べる。2026-12-27 に、展開した実体が原本とバイト一致することを確かめた
  - `juki-2503.xlsx`: https://web.archive.org/web/20260712234445id_/https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040306653&fileKind=0
