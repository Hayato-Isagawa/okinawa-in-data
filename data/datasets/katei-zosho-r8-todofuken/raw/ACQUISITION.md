# 令和8年度 全国学力・学習状況調査「児童生徒質問調査」都道府県別回答結果集計 取得記録(2026-12-26)

- 一覧ページ: https://www.nier.go.jp/26chousakekkahoukoku/factsheet/prefecture_city.html (都道府県別は 2026-09-30 公表)
- 取得方法: `curl`(1 秒の間隔、3 並列)。47 都道府県 × 児童(p)・生徒(m)= 94 本。全部が xlsx(先頭が `PK`)であることと、見出しの県名・学年・年度がファイル名と合うことを確かめた
- **この raw/ は `seikatsu-shukan-r8-todofuken` と共有する**

| ファイル | URL | 追跡 |
|---|---|---|
| `NN(p\|m)_26a.xlsx` | `https://www.nier.go.jp/26chousakekkahoukoku/factsheet/<県>/NN(p\|m)_26a.xlsx`。`<県>` は下の一覧 | 47p・47m だけする |
| `26p_402.xlsx` / `26m_402.xlsx` | `https://www.nier.go.jp/26chousakekkahoukoku/factsheet/data/` の同じ名前(全国・公立) | する |
| `26qn.txt` | `https://www.nier.go.jp/26chousakekkahoukoku/report/data/26qn.pdf`(報告書【質問調査】。控え `web/20261012143606`)を `pdftotext -layout` | する |
| `26kekkakouhyou_3_point.txt` | 結果公表③のポイント資料の PDF を `pdftotext -layout` | する |

md5 は `checksums.md5`(追跡しない県別の Excel も含む)。

`<県>`: 01_hokkaido / 02_aomori / 03_iwate / 04_miyagi / 05_akita / 06_yamagata / 07_fukushima / 08_ibaraki / 09_tochigi / 10_gunma / 11_saitama / 12_chiba / 13_tokyo / 14_kanagawa / 15_niigata / 16_toyama / 17_ishikawa / 18_fukui / 19_yamanashi / 20_nagano / 21_gifu / 22_shizuoka / 23_aichi / 24_mie / 25_shiga / 26_kyoto / 27_osaka / 28_hyougo / 29_nara / 30_wakayama / 31_tottori / 32_shimane / 33_okayama / 34_hiroshima / 35_yamaguchi / 36_tokushima / 37_kagawa / 38_ehime / 39_kouchi / 40_fukuoka / 41_saga / 42_nagasaki / 43_kumamoto / 44_ohita / 45_miyazaki / 46_kagoshima / 47_okinawa

## インターネット・アーカイブの控え

控えが無かった次の 5 本は、2026-12-26 に保存を依頼した(時刻は UTC)。一覧ページは `meta.json` の `archiveUrl` に付けた。どれも `id_` で取得した実体が、手元の原本とバイト一致する。

- 一覧ページ `prefecture_city.html`: `web/20261226121615`
- `26p_402.xlsx`: `web/20261226121709`、`26m_402.xlsx`: `web/20261226122017`
- `47p_26a.xlsx`: `web/20261226121757`、`47m_26a.xlsx`: `web/20261226121715`

結果公表③のポイント資料(https://www.nier.go.jp/26chousakekkahoukoku/factsheet/26kekkakouhyou_3_point.pdf )は控えなし。同じ日に保存を 3 回依頼したが、控えを開けなかった。

## 令和7年度との違い

- 質問番号: 本の冊数は(22)から(29)に変わった。質問文と 6 区分(`26qn.txt` の凡例)は同じ。朝食・就寝・起床は(1)(2)(3)のまま
- 実施期間: 児童は 4月24日〜5月8日、生徒は 4月20日〜5月8日(令和7年度は 4月18日〜30日・4月14日〜30日)
- 「その他」の注記: 令和8年度は「『回答対象とされた設問のうち、回答結果が得られなかったもの』である」
- ランダム方式で集計から除かれた質問の一覧に、収録した 4 質問は入っていない
- 無回答(本の冊数): 小 全国 0.1→3.2%・沖縄 0.1→4.2%、中 全国 3.1→1.5%・沖縄 3.1→2.5%

## 利用規約(2026-12-26 に確認)

- 国立教育政策研究所のサイトは文部科学省ウェブサイト利用規約(https://www.mext.go.jp/b_menu/1351168.htm 、最終改正 令和8年11月25日)に従う。公共データ利用規約(第1.0版)準拠・CC BY 互換
