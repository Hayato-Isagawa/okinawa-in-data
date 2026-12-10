/**
 * 自サイトから配る書体の subset が、ビルドしたページの字を欠かしていないかを見る
 * (npm run check:fonts。先に npm run build が要る。ADR 0011)。
 *
 * 欠けた字は、書体の指定の次の書体(端末のシステムフォント)で黙って出るので、見た目の崩れに
 * 誰も気づかない。字を足すデータや文言を入れたら、ここで落ちる。直し方は public/fonts/README.md
 * (subset を作り直す)。
 *
 * 見ない字(ADR 0011): JavaScript が実行時に描く字(サイト内検索の画面の文言、検索欄に打たれた字)。
 */
import fs from "node:fs";
import path from "node:path";
import {
  collectDistChars,
  missingChars,
  woff2CodePoints,
} from "./lib/font-glyphs";
import {
  DISPLAY_CLASS,
  FONT_DIR,
  FONT_FILES,
  JP_FALLBACK_OK,
  isNumeralTarget,
} from "./lib/font-files";

const dist = process.argv[2] ?? "dist";
const fonts = FONT_DIR;

// 0 件で緑にならないための下限(2026-12 時点で dist の字は約 1,100 字・ファイルは約 120)
const MIN_CHARS = 500;
const MIN_FILES = 50;

const { all, display, files } = collectDistChars(dist, DISPLAY_CLASS);
const problems: string[] = [];
if (files < MIN_FILES || all.size < MIN_CHARS) {
  problems.push(
    `dist から集めた字が少なすぎる(ファイル ${files}、字 ${all.size})。先に npm run build`
  );
}

const show = (chars: string[]) =>
  chars
    .map((c) => `${c}(U+${c.codePointAt(0)!.toString(16).toUpperCase()})`)
    .join(" ");

for (const file of Object.values(FONT_FILES.jp)) {
  const missing = missingChars(
    [...all].filter((c) => !JP_FALLBACK_OK.includes(c)),
    woff2CodePoints(fs.readFileSync(path.join(fonts, file)))
  );
  if (missing.length)
    problems.push(`${file} に無い字 ${missing.length} 字: ${show(missing)}`);
}
const numTargets = [...display].filter(isNumeralTarget);
if (numTargets.length === 0)
  problems.push(
    `.${DISPLAY_CLASS} の中の ASCII の字が 0 字(クラス名が変わった?)`
  );
const numMissing = missingChars(
  numTargets,
  woff2CodePoints(fs.readFileSync(path.join(fonts, FONT_FILES.num)))
);
if (numMissing.length)
  problems.push(`${FONT_FILES.num} に無い字: ${show(numMissing)}`);

if (problems.length) {
  console.error(problems.join("\n"));
  console.error("subset を作り直す手順は public/fonts/README.md");
  process.exit(1);
}
console.log(
  `書体の字の検査: ${files} ファイル・${all.size} 字がすべて subset にある`
);
