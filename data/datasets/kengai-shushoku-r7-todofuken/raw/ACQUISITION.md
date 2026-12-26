# 取得記録

## 問い合わせ先の氏名の省略(2026-12-27)

問い合わせ先の欄にあった担当者の氏名を、写しから省いた。氏名の所は「（氏名は省略）」と書いてある。ほかの行は変えていない。

| ファイル | 省いた行 | 省く前の写しの md5 | いまの写しの md5 |
|---|---|---|---|
| `mext_r7_kakuteichi_kohyo.txt` | 36・37・38・39 | `a135624e58a45420ef73710795d5921c` | `c31e2a7e07762f560f92478004816102` |

| 写し | 原本の取得先 | 原本の md5 | 控え |
|---|---|---|---|
| `mext_r7_kakuteichi_kohyo.txt` | https://www.mext.go.jp/content/20260327-mxt_chousa01-000048552_10.pdf | `d8585bed81e518f5af330fcc57e0625c` | https://web.archive.org/web/20261024085306id_/https://www.mext.go.jp/content/20260327-mxt_chousa01-000048552_10.pdf |

- txt は、原本の PDF を `pdftotext -layout`(poppler 26.12.0)で書き出したもの。同じ書き出しをやり直すと「省く前の写し」と一致する
- 控えは、2026-12-27 に取った実体の md5 が「原本の md5」と一致した。インターネット・アーカイブの控えは gzip で届くことがあるので、`curl -L --compressed` で取る
