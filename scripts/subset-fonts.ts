/**
 * 自サイトから配る書体の subset を作る(ADR 0011。手順は public/fonts/README.md)。
 *
 *   npm run build
 *   PYTHON=<fonttools と brotli のある python> tsx scripts/subset-fonts.ts <原本のフォルダ>
 *
 * 原本のフォルダには、IBMPlexSansJP-{Regular,Medium,Bold}.ttf と MonaSans-wdth-wght.ttf
 * (google/fonts の ofl/monasans の MonaSans[wdth,wght].ttf)を置く。
 *
 * - 和文(IBM Plex Sans JP): dist の字に、ASCII・かな・和文の記号・全角英数を足した字
 * - 数字(Mona Sans): 幅を 75 に固定し、太さ 400〜700 の可変のまま、ASCII と数字まわりの記号
 * どちらも予約フォント名(Plex・Mona)を含まない名前に変える(OFL の FAQ 2.6。ADR 0011)。
 * 和文は行の値を typo の値にそろえる(下の METRICS)。
 * 本文の詰め(palt)と、数字の書体の等幅数字(tnum)・比例数字(pnum)は残す(IBM Plex Sans JP には
 * tnum も pnum も無い)。名前の表は全部の項目を残す(fonttools の既定は 0〜6 だけで、商標(7)や
 * ライセンス(13・14)が落ちる)。
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { collectDistChars } from "./lib/font-glyphs";
import {
  DISPLAY_CLASS,
  FONT_DIR,
  FONT_FILES,
  JP_FAMILY,
  NUM_FAMILY,
  numeralChars,
} from "./lib/font-files";

const src = process.argv[2];
if (!src) {
  console.error(
    "使い方: PYTHON=<python> tsx scripts/subset-fonts.ts <原本のフォルダ>"
  );
  process.exit(64);
}
const python = process.env.PYTHON ?? "python3";
const out = FONT_DIR;

const range = (a: number, b: number) =>
  Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i));

const { all } = collectDistChars("dist", DISPLAY_CLASS);
if (all.size < 500)
  throw new Error(`dist の字が ${all.size} 字しかない(先に npm run build)`);
const jpChars = new Set([
  ...all,
  ...range(0x20, 0x7e),
  ...range(0x3000, 0x303f), // 和文の記号
  ...range(0x3041, 0x3096), // ひらがな
  ...range(0x30a0, 0x30ff), // カタカナ
  ...range(0xff01, 0xff5e), // 全角英数
]);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "font-subset-"));
const unicodesFile = (name: string, chars: Iterable<string>) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(
    file,
    [...chars]
      .map((c) => c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0"))
      .join("\n")
  );
  return file;
};

const py = (...args: string[]) =>
  execFileSync(python, args, { stdio: ["ignore", "inherit", "inherit"] });

// 名前の表の、書体名を含む項目だけを差し替える(著作権表示(0)・商標(7)・ライセンス(13)はそのまま)
const RENAME = `
import sys
from fontTools.ttLib import TTFont
path, old, new = sys.argv[1], sys.argv[2], sys.argv[3]
f = TTFont(path)
ps_old, ps_new = old.replace(" ", ""), new.replace(" ", "")
for rec in f["name"].names:
    if rec.nameID in (1, 3, 4, 6, 16, 17, 21, 22, 25):
        s = rec.toUnicode().replace(old, new).replace(ps_old, ps_new)
        rec.string = s
names = [r.toUnicode() for r in f["name"].names if r.nameID in (1, 3, 4, 6, 16, 17, 21, 22, 25)]
bad = [n for n in names if "Plex" in n or "Mona" in n]
if bad:
    sys.exit("予約フォント名が残っている: " + repr(bad))
f.save(path)
`;

// 和文の行の値を、届く前の代わりの字(Hiragino。hhea も typo も 880 / -120 / 500)にそろえる。
// 上と下(hhea・win)は原本の typo の値(880 / -120)にし、行の間(lineGap)は 500 にして、
// USE_TYPO_METRICS(fsSelection の bit 7)を立てる。原本の hhea と win は 1060 / 440 で、
// 代わりの字より行の箱が上下に広く、下線や札の字の位置が書体の切り替わりで動く(#150)。
// 行の間は、行の高さを指定しない所(line-height: normal)だけに効く。
// CSS の ascent-override などは出荷版の Safari が読まない(2026-12 時点)ので、書体の側で直す。
// 横組みで出る字は、上端が 880〜881(400・500 の「ず」が 881)、下端が -223(g)で、行の箱から
// わずかにはみ出すが、ブラウザははみ出した分も描く
const METRICS = `
import sys
from fontTools.ttLib import TTFont
path = sys.argv[1]
f = TTFont(path)
os2, hhea = f["OS/2"], f["hhea"]
if os2.version < 4:
    sys.exit("OS/2 の版が 4 未満で、USE_TYPO_METRICS を立てられない")
asc, desc, gap = os2.sTypoAscender, os2.sTypoDescender, 500
os2.sTypoLineGap = gap
hhea.ascent, hhea.descent, hhea.lineGap = asc, desc, gap
os2.usWinAscent, os2.usWinDescent = asc, -desc
os2.fsSelection |= 1 << 7
f.save(path)
`;

const subsetArgs = (input: string, unicodes: string, output: string) => [
  "-m",
  "fontTools.subset",
  input,
  `--unicodes-file=${unicodes}`,
  "--layout-features+=palt,tnum,pnum",
  "--name-IDs=*",
  "--flavor=woff2",
  `--output-file=${output}`,
];

const jpList = unicodesFile("jp.txt", jpChars);
for (const [weight, file] of Object.entries(FONT_FILES.jp)) {
  const input = path.join(src, `IBMPlexSansJP-${weight}.ttf`);
  const output = path.join(out, file);
  py(...subsetArgs(input, jpList, output));
  py("-c", RENAME, output, "IBM Plex Sans JP", JP_FAMILY);
  py("-c", METRICS, output);
}

const instanced = path.join(tmp, "mona-75.ttf");
py(
  "-m",
  "fontTools.varLib.instancer",
  path.join(src, "MonaSans-wdth-wght.ttf"),
  "wdth=75",
  "wght=400:700",
  "-o",
  instanced
);
const numOut = path.join(out, FONT_FILES.num);
py(...subsetArgs(instanced, unicodesFile("num.txt", numeralChars()), numOut));
py("-c", RENAME, numOut, "Mona Sans", NUM_FAMILY);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(
  `和文 ${jpChars.size} 字で subset を作った: ${Object.values(FONT_FILES.jp).join(", ")}, ${FONT_FILES.num}`
);
