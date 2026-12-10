import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { FONT_DIR, FONT_FILES } from "../font-files";
import {
  collectCssContentChars,
  collectHtmlChars,
  missingChars,
  woff2CodePoints,
} from "../font-glyphs";

const chars = (s: Set<string>) => [...s].sort().join("");

test("画面に出る字を集め、実行するスクリプト・style・title の中は見ない", () => {
  const { all } = collectHtmlChars(
    `<html><head><title>題</title><style>p{color:red}</style></head>
     <body><p>沖縄</p><script>const x = "漢";</script></body></html>`
  );
  assert.equal(chars(all), chars(new Set("沖縄")));
});

test("JSON として埋め込んだ文字列と、alt・placeholder・value の属性を集める", () => {
  const { all } = collectHtmlChars(
    `<body><script type="application/json">{"k":"率"}</script>
     <img alt="図"><input placeholder="探" value="値"><a title="札" aria-label="名">x</a></body>`
  );
  for (const ch of ["率", "図", "探", "値", "x"]) assert.ok(all.has(ch), ch);
  assert.ok(!all.has("札"), "title は書体を使わない");
  assert.ok(!all.has("名"), "aria-label は画面に出ない");
});

test("noscript の中の字を集める", () => {
  const { all } = collectHtmlChars(
    `<body><noscript><p>無効</p></noscript></body>`
  );
  assert.ok(all.has("無") && all.has("効"));
});

test("表示用のクラスを持つ要素の中の字を別に集める", () => {
  const { all, display } = collectHtmlChars(
    `<body><p class="a display-en">27.2‰</p><p>人</p></body>`,
    "display-en"
  );
  assert.equal(chars(display), chars(new Set("27.2‰")));
  assert.ok(all.has("人") && all.has("‰"));
});

test("CSS の content の字を、エスケープを解いて集める", () => {
  const set = collectCssContentChars(
    `a::after{content:"\\2197"}b::before{content:'※'}c{color:red}`
  );
  assert.equal(chars(set), chars(new Set("↗※")));
});

test("WOFF2 の cmap を読む(数字の書体の subset は ASCII と ‰ を含み、かなを含まない)", () => {
  const cps = woff2CodePoints(
    fs.readFileSync(
      path.join(import.meta.dirname, "../../..", FONT_DIR, FONT_FILES.num)
    )
  );
  for (let c = 0x21; c <= 0x7e; c++) assert.ok(cps.has(c), c.toString(16));
  assert.ok(cps.has(0x2030));
  assert.ok(!cps.has(0x3042));
});

test("WOFF2 の cmap を読む(和文の書体の subset は、かなと「沖縄」を含む)", () => {
  for (const file of Object.values(FONT_FILES.jp)) {
    const cps = woff2CodePoints(
      fs.readFileSync(
        path.join(import.meta.dirname, "../../..", FONT_DIR, file)
      )
    );
    for (const ch of "あア沖縄")
      assert.ok(cps.has(ch.codePointAt(0)!), `${file} ${ch}`);
  }
});

test("WOFF2 でないファイルは例外にする", () => {
  assert.throws(
    () => woff2CodePoints(Buffer.from("not a font at all, really not")),
    /WOFF2 ではない/
  );
});

test("書体に無い字をコードポイントの順で返す", () => {
  assert.deepEqual(missingChars(["あ", "b", "a"], new Set([0x61])), [
    "b",
    "あ",
  ]);
});
