# 地域別最低賃金 都道府県別(令和8年度) 一次データ取得記録(2026-10-08)

- 取得日: 2026-10-08 / 取得方法: `curl -sL`(リクエスト間 1.2 秒 sleep)。PDF は `pdftotext -layout` で .txt 化
- 発端: 2026-10-05 の週次リンクチェックで、令和7年度の一覧 PDF(`/content/11200000/001571192.pdf`)と改定状況 xlsx(`/content/11200000/001571219.xlsx`)が 404。掲載元の一覧ページが令和8年度版に差し替わっていた
- 制度・定義・利用規約の控えは `../../saitei-chingin-r7-todofuken/raw/`(2026-08-03 取得)にある。本ディレクトリは令和8年度で新たに要るものだけを取得した

## ファイル対応表(元 URL は `https://www.mhlw.go.jp` 起点)

| ファイル | 元 URL | 内容 |
|---|---|---|
| `r8_chiikibetsu_saitei_chingin_zenkoku_ichiran.pdf` / `.txt` | `/content/11200000/001753404.pdf` | **主表**。令和8年度 地域別最低賃金 全国一覧(47都道府県+全国加重平均、改定前額・引上げ額・引上げ率・発効日) |
| `r8_chiikibetsu_saitei_chingin_toushin_jokyo.pdf` / `.txt` | `/content/11302000/001745621.pdf` | 令和8年度 答申状況(別紙)。ランク・目安額・目安差額つき。発効日は「予定」。**変換スクリプトが主表と全行を突き合わせる** |
| `mhlw_chiikibetsu_ichiran_page.html` | `/stf/seisakunitsuite/bunya/koyou_roudou/roudoukijun/minimumichiran/` | 主表と改定状況 xlsx のリンク元 |
| `mhlw_r8_zen_todofuken_toushin_press.html` | `/stf/newpage_75950.html` | 全ての都道府県で答申(令和8年9月3日) |
| `okinawa_roudoukyoku_r8_saitei_chingin_press.pdf` / `.txt` | `https://jsite.mhlw.go.jp/okinawa-roudoukyoku/content/contents/002840324.pdf`(沖縄労働局) | 沖縄県最低賃金の改正決定・官報公示(令和8年10月5日)。2026-10-08 のゲートの指摘で追加 |

一覧ページには同じ PDF が 2 URL で貼られている(`001753404.pdf` = テキストリンク、`001753406.pdf` = サムネイル画像のリンク先)。md5 が一致(`c0d279390409631060456c9bdf85f0de`)するので 1 本だけ保存した。

経年の改定状況 xlsx(`/content/11200000/001756130.xlsx`、平成14〜令和8年度)は `../../saitei-chingin-keinen/raw/` に置いた。一覧ページのもう 1 つの xlsx(`001753408.xlsx`)は「最低賃金に関するセルフチェックシート」でデータではない。

## 逐語(要点)

主表の表題と見出し(`r8_chiikibetsu_saitei_chingin_zenkoku_ichiran.txt`):

> 令和8年度 地域別最低賃金 全国一覧
> 都道府県名 答申された改定額【円】 …

**令和7年度の一覧の見出しは「最低賃金時間額【円】」だった。** 令和8年度は「答申された改定額」で、引上げ率は「5.2%」のように % 付き。

一覧ページ(`mhlw_chiikibetsu_ichiran_page.html`):

> 令和８年度地域別最低賃金額及び発効日は、以下のとおりです。

答申状況の注記(`r8_chiikibetsu_saitei_chingin_toushin_jokyo.txt`):

> ※２ 発効日は、答申公示後の異議の申出の状況等により変更となる可能性有

全都道府県の答申(`mhlw_r8_zen_todofuken_toushin_press.html`、令和8年9月3日):

> 答申された改定額は、都道府県労働局での関係労使からの異議申出に関する手続を経た上で、都道府県労働局長の決定により、令和８年10月１日から令和８年12月２日までの間に順次発効される予定です。
> 改定額の全国加重平均額は1,177円（昨年度1,121円）
> 最高額（1,280円）に対する最低額（1,085円）の比率は84.8％（昨年度は83.4％。なお、この比率は12年連続の改善）

## アンカー(主表から)

| | 額 | 改定前 | 引上げ | 発効日 |
|---|---|---|---|---|
| 沖縄県 | 1,086円 | 1,023円 | 63円(6.2%) | 令和8年12月2日 |
| 東京都(最高・単独) | 1,280円 | 1,226円 | 54円(4.4%) | 令和8年10月1日 |
| 宮崎県(最低・単独) | 1,085円 | 1,023円 | 62円(6.1%) | 令和8年10月24日 |
| 全国加重平均 | 1,177円 | 1,121円 | 56円(5.0%) | — |

改定前の額(1,023 / 1,226 / 1,121)は令和7年度データセットの値と一致する。

## Wayback

| 元 URL | スナップショット | 確認 |
|---|---|---|
| `/content/11200000/001753404.pdf` | `web/20261008022557` | `id_` で取得した実体の md5 が手元と一致 |
| `/content/11302000/001745621.pdf` | `web/20261002023915` | `id_` の md5 が手元と一致(保存要求の応答 `20261008022638` は上と同じ理由で不採用) |
| `/stf/newpage_75950.html` | `web/20261002023848` | 本文に「1,177円」。保存要求の応答は `20261008022618` だったが CDX に無く、既存の 10/2 版に転送されるため実在する方を使う |
| 一覧ページ | `web/20261008022655` | 本文に「令和８年度地域別最低賃金の全国一覧」 |
| 沖縄労働局 `002840324.pdf` | `web/20261008030733` | `id_` の md5 が手元と一致 |

沖縄労働局の発表(`okinawa_roudoukyoku_r8_saitei_chingin_press.txt`)の逐語:

> ９月24日に今年度の沖縄県最低賃金の改正を決定しました。本日、官報公示を行い、
> 改正額は令和８年12月２日(水)から発効します。

## 問い合わせ先の氏名の省略(2026-12-27)

問い合わせ先の欄にあった担当者の氏名と直通の電話番号を、写しから省いた。氏名の所は「（氏名は省略）」、番号の所は「（番号は省略）」と書いてある。ほかの行は変えていない。

| ファイル | 省いた行 | 省く前の写しの md5 | いまの写しの md5 |
|---|---|---|---|
| `mhlw_r8_zen_todofuken_toushin_press.html` | 569・571 | `a3a3cdb0af02b2b0a21b7436cb8a23e3` | `601fe3d55a504616078f92389ea22429` |
| `okinawa_roudoukyoku_r8_saitei_chingin_press.txt` | 9・10・11 | `a8133965c4de89f2608c91a9566ea700` | `b13e617675e794f1ed63e5f5b1552fbf` |

| 写し | 原本の取得先 | 原本の md5 | 控え |
|---|---|---|---|
| `mhlw_r8_zen_todofuken_toushin_press.html` | https://www.mhlw.go.jp/stf/newpage_75950.html | `a3a3cdb0af02b2b0a21b7436cb8a23e3` | https://web.archive.org/web/20261002023848id_/https://www.mhlw.go.jp/stf/newpage_75950.html |
| `okinawa_roudoukyoku_r8_saitei_chingin_press.txt` | https://jsite.mhlw.go.jp/okinawa-roudoukyoku/content/contents/002840324.pdf | `c063444bb9f8dc0d7def69bc7d57d65c` | https://web.archive.org/web/20261008030733id_/https://jsite.mhlw.go.jp/okinawa-roudoukyoku/content/contents/002840324.pdf |

- txt は、原本の PDF を `pdftotext -layout`(poppler 26.12.0)で書き出したもの。同じ書き出しをやり直すと「省く前の写し」と一致する
- HTML は取得したページそのものなので、「原本の md5」と「省く前の写しの md5」は同じ値になる
- 控えは、2026-12-27 に取った実体の md5 が「原本の md5」と一致した。インターネット・アーカイブの控えは gzip で届くことがあるので、`curl -L --compressed` で取る
