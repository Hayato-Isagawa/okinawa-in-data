/**
 * 令和8年度 全国学力・学習状況調査 都道府県別平均正答率の変換スクリプト。
 *
 * 入力: raw/26pp_101.txt, raw/26pm_101.txt
 *   (NIER「全国-都道府県(公立)」PDF を `pdftotext -layout` した生テキスト)
 * 出力: data.csv
 *
 * 抽出規則:
 * - 各行の ASCII 括弧 `( NN )` / `( NN.N )` が平均正答率(%)。
 *   小学校は 国語/算数、中学校は 国語/数学 の 2 個ずつ。令和8年度は理科の調査が無く、
 *   中学校英語は IRT に基づくスコアで公表されているため正答率が存在しない。
 * - 資料には「都道府県(公立)」「指定都市を除く」「指定都市」の区分があり、
 *   対象は最初の「都道府県(公立)」だけ。各区分の**最初の出現だけ**を採用する。
 * - 教科の数と並びは年度で変わる(令和7年度の小学校は理科を含む 3 教科)ので、
 *   年度・学校種・集計の区分・教科の見出しを、値を読む前に確かめる。
 */
import fs from "node:fs";
import path from "node:path";
import { toCsv } from "../lib/csv";
import { PREFECTURES } from "../lib/prefectures";

const ROW_ORDER = ["全国（国公私立）", "全国（公立）", ...PREFECTURES];

const datasetDir = path.resolve(
  process.cwd(),
  "data/datasets/gakuryoku-chosa-r8-todofuken"
);

/**
 * 生テキストから 区分 → 平均正答率 2 つ を抽出(最初の出現のみ)。
 * 値は一次資料の表記を保持するため文字列のまま返す(「57.0」を 57 にしない)。
 */
function extractRates(
  file: string,
  school: string,
  headings: string[]
): Map<string, string[]> {
  const lines = fs
    .readFileSync(path.join(datasetDir, "raw", file), "utf-8")
    .split("\n");
  const firstRow = lines.findIndex((l) => l.trim().startsWith(ROW_ORDER[0]));
  if (firstRow === -1) throw new Error(`${file} に「${ROW_ORDER[0]}」行がない`);
  const head = lines
    .slice(0, firstRow)
    .map((l) => l.trim().split(/\s+/).join(" "));
  for (const expected of [
    `令和８年度全国学力・学習状況調査 ${school}調査`,
    "全国－都道府県（公立）",
  ]) {
    if (!head.includes(expected)) {
      throw new Error(`${file} の最初の表に「${expected}」がありません`);
    }
  }
  // 教科の見出しの行は「教育委員会数」で始まり、教科名がその順に並ぶ
  const subjectLine = head.find((l) => l.startsWith("教育委員会数")) ?? "";
  if (!subjectLine.endsWith(` ${headings.join(" ")}`)) {
    throw new Error(
      `${file} の教科の見出しが「${headings.join(" ")}」ではない: ${subjectLine}`
    );
  }

  const result = new Map<string, string[]>();
  for (const line of lines) {
    const name = line.trim().split(/\s+/)[0];
    if (!name || !ROW_ORDER.includes(name) || result.has(name)) continue;
    const rates = [...line.matchAll(/\(\s*(\d+(?:\.\d+)?)\s*\)/g)].map(
      (m) => m[1]
    );
    if (rates.length !== 2) {
      throw new Error(
        `${file} 「${name}」行の正答率が ${rates.length} 個(期待 2 個): ${line.slice(0, 120)}`
      );
    }
    result.set(name, rates);
  }
  for (const name of ROW_ORDER) {
    if (!result.has(name)) {
      throw new Error(`${file} に「${name}」行がありません`);
    }
  }
  return result;
}

const elementary = extractRates("26pp_101.txt", "小学校", [
  "国語",
  "算数",
  "児童質問",
]);
const juniorHigh = extractRates("26pm_101.txt", "中学校", [
  "国語",
  "数学",
  "英語３技能",
  "生徒質問",
]);

const header = ["区分", "小学校国語", "小学校算数", "中学校国語", "中学校数学"];
const rows = ROW_ORDER.map((name) => [
  name,
  ...elementary.get(name)!,
  ...juniorHigh.get(name)!,
]);

fs.writeFileSync(path.join(datasetDir, "data.csv"), toCsv([header, ...rows]));
console.log(`✓ data.csv (${rows.length} rows)`);
