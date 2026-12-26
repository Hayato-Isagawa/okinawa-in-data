/**
 * 令和6年度 就学援助 都道府県別実施状況(小中学校計)の変換スクリプト。
 *
 * 入力: raw/shugaku-r7jisshi.txt
 *   (文部科学省「令和7年度に実施した就学援助実施状況等調査」結果 PDF を
 *    `pdftotext -layout` した生テキスト)
 * 出力: data.csv
 *
 * 抽出規則:
 * - 資料には小中学校計/小学校/中学校の3つの都道府県表があり、いずれも
 *   表題は「令和６年度要保護及び準要保護児童生徒数について(学用品費等)」。
 *   小中学校計・小・中の順に並ぶので、最初の表を採る(小+中=計 を全行で assert)。
 * - 各行は 区分名 + 10数値: (a)要保護 (b)準要保護 (c)=a+b (d)被災 (e)=c+d
 *   (f)公立小中児童生徒総数 の6実数 + 率4列(a/f, b/f, c/f, e/f)。
 *   収録は a, b, c, f と就学援助率(c/f)。被災分(d, e)と e/f は対象外。
 * - 人数のカンマ区切りは除去して整数化(表記正規化)。率は原文表記のまま。
 * - 整合検証: a + b = c、c + d = e、小+中=計、c÷f=率、47都道府県の合計=「合計」を assert。
 */
import fs from "node:fs";
import path from "node:path";
import { toCsv } from "../lib/csv";
import { PREFECTURES } from "../lib/prefectures";

const ROW_ORDER = [...PREFECTURES, "合計"];

const datasetDir = path.resolve(
  process.cwd(),
  "data/datasets/shugaku-enjo-r6-todofuken"
);

const lines = fs
  .readFileSync(path.join(datasetDir, "raw/shugaku-r7jisshi.txt"), "utf-8")
  .split("\n");

const titles = lines.flatMap((l, i) =>
  l.includes("令和６年度要保護及び準要保護児童生徒数について（学用品費等）")
    ? [i]
    : []
);
if (titles.length !== 3) {
  throw new Error(
    `表題が ${titles.length} 個あります(小中計・小・中の 3 個のはず)`
  );
}

/** 表題から次の表題までを 1 つの表として、区分名 → 10 数値 で返す */
function readTable(n: number): Map<string, string[]> {
  const table = new Map<string, string[]>();
  for (let i = titles[n] + 1; i < lines.length; i++) {
    if (lines[i].includes("要保護及び準要保護児童生徒数について")) break;
    const tokens = lines[i].trim().split(/\s+/);
    const name = tokens[0];
    if (!ROW_ORDER.includes(name)) continue;
    if (tokens.length !== 11) {
      throw new Error(
        `「${name}」行のトークン数が ${tokens.length}(期待 11): ${lines[i].trim()}`
      );
    }
    if (table.has(name)) throw new Error(`「${name}」行が重複しています`);
    table.set(
      name,
      tokens.slice(1).map((t) => t.replaceAll(",", ""))
    );
  }
  for (const name of ROW_ORDER) {
    if (!table.has(name)) throw new Error(`「${name}」行がありません`);
  }
  return table;
}

const [total, elementary, juniorHigh] = [0, 1, 2].map(readTable);
const rows = ROW_ORDER.map((name) => {
  const v = total.get(name)!;
  const [a, b, c, d, e, f] = v.slice(0, 6).map(Number);
  if (a + b !== c || c + d !== e) {
    throw new Error(`「${name}」行で 計 が合いません (${v.join(" ")})`);
  }
  for (let i = 0; i < 6; i++) {
    const parts =
      Number(elementary.get(name)![i]) + Number(juniorHigh.get(name)![i]);
    if (parts !== Number(v[i])) {
      throw new Error(`「${name}」行で 小+中 ≠ 小中計 (${parts} ≠ ${v[i]})`);
    }
  }
  if (Math.abs((c / f) * 100 - Number(v[8])) > 0.005 + 1e-9) {
    throw new Error(`「${name}」行の就学援助率 ${v[8]} が ${c}÷${f} と不一致`);
  }
  return [name, v[0], v[1], v[2], v[5], v[8]];
});
for (const col of [1, 2, 3, 4]) {
  const sum = rows.slice(0, 47).reduce((acc, r) => acc + Number(r[col]), 0);
  if (sum !== Number(rows[47][col])) {
    throw new Error(`47都道府県の合計 ${sum} ≠ 合計 ${rows[47][col]}`);
  }
}

const header = [
  "区分",
  "要保護児童生徒数",
  "準要保護児童生徒数",
  "認定者計",
  "公立小中学校児童生徒総数",
  "就学援助率",
];
fs.writeFileSync(path.join(datasetDir, "data.csv"), toCsv([header, ...rows]));
console.log(`✓ data.csv (${rows.length} rows)`);
