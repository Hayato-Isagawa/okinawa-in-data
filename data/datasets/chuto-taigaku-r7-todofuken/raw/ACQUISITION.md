# 高等学校の中途退学(令和7年度) 一次データ取得記録(2026-12-26)

- 取得日: 2026-12-26 / 取得方法: `curl`(e-Stat の直リンク `https://www.e-stat.go.jp/stat-search/file-download?statInfId=<ID>&fileKind=0`)
- xlsx は再取得できるので `.gitignore` で追跡しない。追跡するのは、全セルをタブ区切りで書き出した .txt と `checksums.md5`

| ファイル | statInfId | 内容 |
|---|---|---|
| `r7_chuto_taigaku_todofuken_6-8.xlsx`(非追跡)・`r7_chuto_taigaku_todofuken_6-8.txt` | `000040534308` | 表(6-8)。公開 2026-11-26・更新 2026-12-16 |
| `r7_chuto_taigaku_jiyubetsu_todofuken_6-9-2.xlsx`(非追跡)・`r7_chuto_taigaku_jiyubetsu_todofuken_6-9-2.txt` | `000040534310` | 表(6-9)②高等学校。公開 2026-11-26 |
| `r7_chuto_taigaku_suii_6-1.xlsx`(非追跡)・`r7_chuto_taigaku_suii_6-1.txt` | `000040534296` | 表(6-1)。公開 2026-11-26 |

## 2026-12-16 の訂正

文部科学省の正誤表(https://www.mext.go.jp/content/20261126-mxt_jidou02-000026371_r7.pdf 、2026-12-16 更新)の p.73(正)と p.74(誤)に、表(6-8)がある。高等学校の列の違いは香川県の在籍者数(誤 24,478 → 正 24,485)と全国の在籍者数(誤 3,182,546 → 正 3,182,553)。取得した e-Stat の Excel は訂正後の値。

## インターネット・アーカイブの控え

控えが無かった 4 本は、2026-12-26 に保存を依頼した(時刻は UTC)。e-Stat の 3 本は `meta.json` の `archiveUrl` に付けた。どれも `id_` で取得した実体が、手元の原本とバイト一致する。

| 原本 | スナップショット |
|---|---|
| 表(6-8) | `web/20261226090813` |
| 表(6-9)② | `web/20261226090834` |
| 表(6-1) | `web/20261226090853` |
| 正誤表 | `web/20261226090939` |

概要の PDF は控え `web/20261221080604` があり、`id_` で取得した実体(gzip を展開したもの)が手元の PDF とバイト一致した(md5 `f51f73056ba43da9751d94342fe3946e`)。

## 利用規約(2026-12-26 に確認)

- e-Stat 利用規約(https://www.e-stat.go.jp/terms-of-use): 政府標準利用規約(第2.0版)準拠・CC BY 互換
- 文部科学省ウェブサイト利用規約(https://www.mext.go.jp/b_menu/1351168.htm 、最終改正 令和8年11月25日): 公共データ利用規約(第1.0版)準拠・CC BY 互換
