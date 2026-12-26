# 1人当たり県民所得 都道府県別(平成23年度〜令和5年度) 一次データ取得記録

- 取得日: 2026-12-26 / 取得方法: `curl`。PDF は `pdftotext -layout` で .txt 化
- 掲載ページ: https://www.esri.cao.go.jp/jp/sna/data/data_list/kenmin/files/contents/main_2023.html (47都道府県・6政令指定都市分)

## ファイル対応表(元 URL は `https://www.esri.cao.go.jp/jp/sna/data/data_list/kenmin/files/contents/` 起点)

| ファイル | 元 URL | 応答の Last-Modified | sha256 | 用途 |
|---|---|---|---|---|
| `r5_soukatu7.xlsx` | `tables/2023/soukatu7.xlsx` | 2026-11-05 | `14a3e143d8a3d3517e81acef9c58ea6b6bf12e5e1d033b021ab3ee5967804359` | 総括表7 1人当たり県民所得。収録値の原本 |
| `r5_soukatu5.xlsx` | `tables/2023/soukatu5.xlsx` | 2026-11-05 | `c77517c7dbc0d371c9531b50e6cd6830c7e05ab8d267df046d23e75ee6c523e8` | 総括表5 県民所得。照合用 |
| `r5_soukatu9.xlsx` | `tables/2023/soukatu9.xlsx` | 2026-11-05 | `1e5d9dcc1cdca2b53998a7e1ffa0d612b546eae3dafe6cef064adbe1dcf3d097` | 総括表9 総人口。照合用 |
| `riyouchui.pdf`・`.txt` | `pdf/riyouchui.pdf` | 2026-06-10 | `9ebb18f2abcc440d14f77f20473fd7bac4d63f1f032ccae983305847e2f10ed4`(PDF) | 利用上の注意。2026-07-06 に取得したものと同じ内容 |
| `soukatu5.xlsx`・`soukatu7.xlsx` | `tables/2022/` の同名のファイル | (記録なし) | — | **前の年の公表版**(令和4年度まで、2026-07-06 取得)。変換には使わない。版の間の改定を確かめるために残す |

- Excel 3 本のメタデータ(作成者・最終更新者)・プリンター設定・文字列に、個人名は無い
- 計数の修正のお知らせ(`pdf/20260807_syuseiR5.pdf`)と公表状況(`pdf/soukikouhyou2023.pdf`)は読んだだけで、リポには入れていない

## Wayback

- `tables/2023/soukatu7.xlsx`: 控えが無かったので、2026-12-26 に保存を依頼し、`meta.json` の `archiveUrl` に付けた(スナップショットは `web/20261226065148`。時刻は UTC)。`id_` で取得した実体が `r5_soukatu7.xlsx` とバイト一致する
- 掲載ページには 2026-11-09 の控え(`web/20261109112723`)があり、題は 47都道府県・6政令指定都市分。2026-10-16 の控えでは 42都道府県・3政令指定都市分だった

## 利用規約

内閣府ホームページの利用ルール(https://www.cao.go.jp/notice/rule.html )。権利表記の記載がない限り公共データ利用規約(第1.0版)が適用される(2026-12-26 確認)。
