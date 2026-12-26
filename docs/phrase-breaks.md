# トップの和文の折り返し

トップ(`src/pages/index.astro` と、そこで使う部品・スクリプト・地図の断片)の文言・見出し・表・ボタンや、`src/lib/phrase-breaks.ts`・`astro.config.mjs`・`src/styles/global.css` の折り返しの規則を変えるときに読む。文節の切れ目の決め方は `src/lib/phrase-breaks.ts` の冒頭にある。

**トップの和文の見出しと短い文は、文節の切れ目でだけ折る**。折れ目(`<wbr>`)は、ビルドの後に `astro.config.mjs` が dist の
トップの HTML(`index.html`)へ入れる(`src/lib/phrase-breaks.ts`)。どの要素を語の途中で折らない組み方(`keep-all`)にするかは
`global.css` が決め、これもトップだけに効く。ほかのページは字の単位で折るまま(Chromium は `white-space: nowrap` の中でも
`<wbr>` で折るので、表の列見出しが縦に伸びる。括弧書きの長い見出しは、切れ目が無く字の間の非常の折り返しになる)。
トップの折らない指定の中の `<wbr>`(`whitespace-nowrap` のクラスと、`global.css` で折らない地図の章の表のセルと狭い画面の指標の
ボタン)は、同じ理由で `global.css` が消す。数字と、半角の空白をはさんだ後の単位(「0.1 人」「12 か月」)は、`addPhraseBreaks` が 1 つの組(`nobr`)にして
折らない(空白の無い「1か月」も「か」と「月」の間で切らない)。地図の章の最大と最小の文は文節ごとの組(`map-phrase`)にして、組ごと
次の行へ送る箱にし、組が行に入れば組の間でだけ折る(Chromium は keep-all でも閉じ括弧の後で折り、「です。」だけが次の行に残った)。
文字を大きくして 1 つの組が 1 行に入りきらないときだけ、組の中の文節の箱(`map-sub`)の間で折る(画面からはみ出さない。
箱にしないと、Chromium は keep-all でも「0%」と「未満」の間や「)」と「です。」の間で折る。このとき「最大が」だけの行はありうる)。Chromium は keep-all でも中黒の後で折ることがある。実行時に
`innerHTML` で入れる断片(`/maps/*.svg`。全国と県内の両方)とスクリプトが組む文には届かないので、作る側で `addPhraseBreaks` / `phrases` を通す。
