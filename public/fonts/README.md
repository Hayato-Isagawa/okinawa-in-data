# 自己ホストフォント

ADR 0011 で決めた書体を、サイトで使う字に絞った subset にして配る。どちらも
SIL Open Font License 1.1 で、ライセンス文をこのフォルダに置いている(`/fonts/OFL-*.txt` として配る)。
OFL は、subset のような改変した版に予約フォント名を使うことを認めていないので、名前を変えて配る。

| ファイル(`src/assets/fonts/`) | 書体名 | 原本 | 予約フォント名 | ライセンス文 |
|---|---|---|---|---|
| `okidata-sans-jp-{400,500,700}.woff2` | OkiData Sans JP | IBM Plex Sans JP(Regular・Medium・Bold) | Plex | `OFL-ibm-plex-sans-jp.txt` |
| `okidata-numerals.woff2` | OkiData Numerals | Mona Sans(可変。幅を 75 に固定し、太さ 400〜700) | Mona | `OFL-mona-sans.txt` |

- 原本の取得元: github.com/google/fonts の `ofl/ibmplexsansjp/` と `ofl/monasans/`(2026-12-09)
- 和文は、ビルドしたページの字(`npm run build` の dist から集める)に、ASCII・かな・和文の記号・
  全角英数を足した字。数字は ASCII と数字のまわりの記号だけで、和文は本文の書体に落ちる
- 本文の詰め(`palt`)は残している。ADR 0011 は表の数字を等幅数字の機能(`tnum`)でそろえるとしたが、
  IBM Plex Sans JP の原本に `tnum` は無い。数字は最初から等幅(送り幅 630。Medium と Bold の「3」だけ
  629・628)なので、表の桁はそろう。`tnum`・`pnum` が残るのは数字の書体だけ
- 名前の表は、書体名を含む項目だけを変え、著作権表示・商標・ライセンスの項目は原本のまま残す
- 和文は、行の値を届く前の代わりの字(Hiragino。hhea も typo も 880 / -120 / 500)にそろえ、USE_TYPO_METRICS を立てる。
  上と下(hhea と OS/2 の win)は原本の typo の値(880 / -120)にし、行の間(hhea と typo の lineGap)は 500 にする。
  原本の hhea と win(1060 / 440)のままだと、代わりの字と行の箱の高さが違い、下線や札の字の位置が
  書体の切り替わりで動く。CSS の `ascent-override` などで
  そろえる方法は、出荷版の Safari が読まない(2026-12 時点)ので採らない
- ⚠(U+26A0)は原本に無いので、端末の書体で出る(`scripts/lib/font-files.ts` の `JP_FALLBACK_OK`)

## 配り方(ADR 0011 で書体を入れる PR に任せた項目)

- **Bricolage Grotesque は外した。** 大きな数字と英字の表示は、数字の書体(Mona Sans)に替えた
- **`font-display: swap`。** 書体が届くまでは端末の書体で描き、届いたら差し替える。届くまで文字を
  隠す指定(`block`)は、遅い回線で本文が数秒読めなくなるので採らない。差し替えで字幅が変わるので、
  レイアウトのずれ(CLS)を PR で測る
- **先読み(`preload`)はしない。** 遅い回線(150ms・1.6Mbps)で測ると、和文の 400 を先読みすると、
  描画に要る CSS と帯域を取り合って最初の描画が約 130ms 遅れ、それでも書体は最初の描画の後に届いた
- **キャッシュ。** woff2 は `src/assets/fonts/` に置き、`global.css` から読む。ビルドがファイル名に
  中身のハッシュを付けて `/_astro/` に出すので、`public/_headers` の `/_astro/*` の長いキャッシュ
  (1 年・`immutable`)が効く。ページを移るたびに確かめ直さず、作り直した版は名前が変わって届く

## 字を足したとき(`npm run check:fonts` が落ちたとき)

`npm run check:fonts` は、dist の字が subset にあるかを見る。新しい漢字を含む文言やデータを足すと
落ちるので、subset を作り直す。

1. 原本(上の 4 つの ttf。Mona Sans は `MonaSans[wdth,wght].ttf` を `MonaSans-wdth-wght.ttf` に改名)を
   1 つのフォルダに置く
2. fonttools と brotli のある Python を用意する(2026-12-09 は fonttools 4.61.1・brotli 1.2.0 で作った)
3. `npm run build` の後に、`PYTHON=<その python> npx tsx scripts/subset-fonts.ts <原本のフォルダ>`
4. `npm run check:fonts` が通ることを確かめ、`src/assets/fonts/` の 4 つの woff2 を commit する
