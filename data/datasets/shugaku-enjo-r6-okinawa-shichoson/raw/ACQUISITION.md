# 就学援助率 沖縄県内市町村別(令和6年度) 一次データ取得記録(2026-12-26)

- 文部科学省「令和7年度就学援助の実施状況(市町村別実施状況)(令和7年7月時点)」沖縄県の PDF(https://www.mext.go.jp/content/20260708-mxt_shuugaku-000050859_47.pdf 、索引 https://www.mext.go.jp/a_menu/shotou/career/05010502/1414943_00009.htm )を `curl` で取得し、`pdftotext -layout` で `shugaku_r7_okinawa.txt` にした
- PDF(リポには入れていない): sha256 `be4568179d988795d05a8b30fa5e4a2738b90bfdf71efed847dc6f13fd8e041b`
- `shugaku_r7_okinawa.txt`: md5 `ed10f3dac0e10c295e40f5635a9ecb9f`
- インターネット・アーカイブの控えが無かったので、2026-12-26 に保存を依頼し、`meta.json` の `archiveUrl` に付けた(スナップショットは `web/20261226090915`。時刻は UTC)。`id_` で取得した実体が、手元の PDF とバイト一致する

## 利用規約(2026-12-26 に確認)

- e-Stat 利用規約(https://www.e-stat.go.jp/terms-of-use): 政府標準利用規約(第2.0版)準拠・CC BY 互換
- 文部科学省ウェブサイト利用規約(https://www.mext.go.jp/b_menu/1351168.htm 、最終改正 令和8年11月25日): 公共データ利用規約(第1.0版)準拠・CC BY 互換
