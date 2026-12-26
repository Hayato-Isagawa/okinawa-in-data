# 不登校・いじめの認知件数の Excel 取得記録(2026-12-27)

| ファイル | 取得先 | md5 | 追跡 |
|---|---|---|---|
| `r7_futoko_todofuken.xlsx` | https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040534274&fileKind=0 | `b655b40644d4a342f7b7b46100a63e0f` | しない |
| `r7_futoko_todofuken.txt` | 上の Excel の全部の行を書き出したもの(2026-12-27 に、値の入った全部のセルが原本と一致することを確かめた) | `916c7e4c79077c7f94313bbe9d624d38` | する |
| `r7_ijime_ninchi_todofuken.xlsx` | https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040534191&fileKind=0 | `626db4cb395034c1ec44781d95c44269` | しない |
| `r7_ijime_ninchi_todofuken.txt` | 上の Excel の全部の行を書き出したもの(2026-12-27 に、値の入った全部のセルが原本と一致することを確かめた) | `2d1fd797b64bf955cf616c3c3a7fb14f` | する |
| `r6_futoko_todofuken.xlsx` | https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040366363&fileKind=0 | `75c0b4ea0b9f2ab8a9b2324ca8991124` | しない |
| `r6_futoko_todofuken.txt` | 上の Excel の全部の行を書き出したもの(2026-12-27 に、値の入った全部のセルが原本と一致することを確かめた) | `40d8a8c52582f3352680c6d6e68e4f30` | する |
| `r6_ijime_ninchi_todofuken.xlsx` | https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040366303&fileKind=0 | `819496fc9752881d419c7749ae248984` | しない |
| `r6_ijime_ninchi_todofuken.txt` | 上の Excel の全部の行を書き出したもの(2026-12-27 に、値の入った全部のセルが原本と一致することを確かめた) | `61e65fd0f4d74c55bb59ba72caa7aac5` | する |

- **Excel 4 本は、ファイルの情報に個人名が入っているため、原本を置かない。** e-Stat の利用規約で再配布はできる。2026-12-27 までは置いていた。同日に取り直した e-Stat の版は、置いていた原本とバイト一致した
- 変換(`npx tsx scripts/convert/futoko-ijime-todofuken.ts`)をやり直すときは、上の URL から取得し、`raw/r7_futoko_todofuken.xlsx` と `raw/r7_ijime_ninchi_todofuken.xlsx` として置く。リポには入らない(`.gitignore`)
- 令和6年度の 2 本は前の版の原本で、いまの変換は読まない
- 控えはインターネット・アーカイブにある。gzip で届くので、`curl -L --compressed` で展開して取り、md5 を上の表と比べる。2026-12-27 に、展開した実体が原本とバイト一致することを確かめた
  - `r7_futoko_todofuken.xlsx`: https://web.archive.org/web/20261225231128id_/https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040534274&fileKind=0
  - `r7_ijime_ninchi_todofuken.xlsx`: https://web.archive.org/web/20261225231202id_/https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040534191&fileKind=0
  - `r6_futoko_todofuken.xlsx`: https://web.archive.org/web/20260712234305id_/https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040366363&fileKind=0
  - `r6_ijime_ninchi_todofuken.xlsx`: https://web.archive.org/web/20260712234332id_/https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040366303&fileKind=0
