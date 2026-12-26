# 統計でみる市区町村のすがた2026 E 教育 取得記録(2026-12-27)

| ファイル | 取得先 | md5 | 追跡 |
|---|---|---|---|
| `sugata-e.xls` | https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040463588&fileKind=0 | `d618c8b26dc39f4a7bb3695358f966f9` | しない |
| `sugata-e_okinawa.txt` | 上の Excel から、見出し・沖縄県と県内 41 市町村の行・注を、タブ区切りで書き出したもの(原本に全国計の行は無い) | `417f0b9a8c7be6a2667177be16db92ce` | する |

- **`sugata-e.xls` は、ファイルの情報に個人名が入っているため、原本を置かない。** e-Stat の利用規約で再配布はできる。2026-12-27 までは置いていた。同日に取り直した e-Stat の版は、置いていた原本とバイト一致した
- 変換(`npx tsx scripts/convert/gakko-jido-okinawa-shichoson.ts`)をやり直すときは、上の URL から取得し、`raw/sugata-e.xls` として置く。リポには入らない(`.gitignore`)
- 控えはインターネット・アーカイブにある。gzip で届くので、`curl -L --compressed` で展開して取り、md5 を上の表と比べる。2026-12-27 に、展開した実体が原本とバイト一致することを確かめた
  - `sugata-e.xls`: https://web.archive.org/web/20260712234359id_/https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040463588&fileKind=0
