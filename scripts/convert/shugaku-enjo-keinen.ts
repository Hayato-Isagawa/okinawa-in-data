/**
 * 就学援助率(小中学校計)の経年 — 沖縄県・全国(合計)の変換スクリプト。
 *
 * 入力: raw/shugaku-r2jisshi.txt 〜 raw/shugaku-r7jisshi.txt
 *   (文部科学省「就学援助実施状況等調査」各年度結果 PDF の pdftotext -layout 出力。
 *    shugaku-r5jisshi.txt は shugaku-enjo-r4-todofuken、
 *    shugaku-r7jisshi.txt は shugaku-enjo-r6-todofuken と同一資料)
 * 出力: data.csv(平成30〜令和6年度の7行)
 *
 * 抽出規則:
 * - 各 PDF には「<年度>要保護及び準要保護児童生徒数について(学用品費等)」の表が
 *   年度ごとに 3 つ(小中学校計→小→中)並ぶ。年度表題の最初の出現から次の表題までを
 *   小中学校計の表とみなし、その範囲の 沖縄県・合計 行(区分名+10数値)を採用する
 * - 率は 認定者計(C)/児童生徒総数(F) 列(第9トークン)を原文表記のまま収録
 * - ビンテージ: 令和元年度は令和3年度実施 PDF の修正値(令和3年12月23日修正)、
 *   令和2年度は令和4年度実施 PDF の再掲値を採用(=各年度とも入手可能な最終改定値)。
 *   平成30年度は令和2年度実施 PDF の再掲値のみが raw にあるためそれを採用
 * - 整合検証: 要保護(A)+準要保護(B)=認定者計(C) を対象行で assert。
 *   令和4年度・令和6年度の値は単年データセットの値と一致することを assert
 * - 令和5年度率(令和6年度実施): PDF に文字の対応表が無く、pdftotext は表の数字を
 *   フォントの字の番号(ASCII から 29 を引いた値)のまま出す。29 を足して数字に戻し、
 *   extractR5 の検算をすべて通ったときだけ採る
 */
import fs from "node:fs";
import path from "node:path";
import { parseCsv, toCsv } from "../lib/csv";
import { PREFECTURES } from "../lib/prefectures";

const datasetDir = path.resolve(
  process.cwd(),
  "data/datasets/shugaku-enjo-keinen"
);

const TITLE_FRAGMENT = "要保護及び準要保護児童生徒数について";

const SOURCES: Array<{ year: string; file: string; titleYear: string }> = [
  {
    year: "平成30年度",
    file: "shugaku-r2jisshi.txt",
    titleYear: "平成３０年度",
  },
  { year: "令和元年度", file: "shugaku-r3jisshi.txt", titleYear: "令和元年度" },
  { year: "令和2年度", file: "shugaku-r4jisshi.txt", titleYear: "令和２年度" },
  { year: "令和3年度", file: "shugaku-r4jisshi.txt", titleYear: "令和３年度" },
  { year: "令和4年度", file: "shugaku-r5jisshi.txt", titleYear: "令和４年度" },
  { year: "令和6年度", file: "shugaku-r7jisshi.txt", titleYear: "令和６年度" },
];

function extractRates(
  file: string,
  titleYear: string
): { okinawa: string; national: string } {
  const lines = fs
    .readFileSync(path.join(datasetDir, "raw", file), "utf-8")
    .split("\n");
  const anchor = lines.findIndex((l) => l.includes(titleYear + TITLE_FRAGMENT));
  if (anchor === -1)
    throw new Error(`${file}: 表題 "${titleYear}…" が見つかりません`);
  let end = lines.length;
  for (let i = anchor + 1; i < lines.length; i++) {
    if (lines[i].includes(TITLE_FRAGMENT)) {
      end = i;
      break;
    }
  }

  const pick = (name: string): string => {
    for (let i = anchor + 1; i < end; i++) {
      const tokens = lines[i].trim().split(/\s+/);
      if (tokens[0] !== name || tokens.length !== 11) continue;
      const num = (s: string) => Number(s.replaceAll(",", ""));
      const [a, b, c] = [num(tokens[1]), num(tokens[2]), num(tokens[3])];
      if (a + b !== c) {
        throw new Error(
          `${file} ${titleYear} ${name}: 要保護+準要保護≠認定者計 (${a}+${b}≠${c})`
        );
      }
      return tokens[9]; // 就学援助率(C/F)、原文表記のまま
    }
    throw new Error(
      `${file} ${titleYear}: 行 "${name}" が小中学校計の表に見つかりません`
    );
  };

  return { okinawa: pick("沖縄県"), national: pick("合計") };
}

/** 単年データセットの就学援助関係の値(区分名 → 行) */
function readSingleYear(id: string): Map<string, Record<string, string>> {
  const [head, ...rows] = parseCsv(
    fs.readFileSync(
      path.resolve(process.cwd(), "data/datasets", id, "data.csv"),
      "utf-8"
    )
  );
  return new Map(
    rows.map((r) => [r[0], Object.fromEntries(head.map((h, i) => [h, r[i]]))])
  );
}
const r4 = readSingleYear("shugaku-enjo-r4-todofuken");
const r6 = readSingleYear("shugaku-enjo-r6-todofuken");

/** 令和5年度(小中学校計)の表を、字の番号から数字に戻して読む */
function extractR5(): { okinawa: string; national: string } {
  const file = "shugaku-r6jisshi.txt";
  const pages = fs
    .readFileSync(path.join(datasetDir, "raw", file), "utf-8")
    .split("\f");
  // 字の番号 0x0f・0x11・0x13〜0x1c が「,」「.」「0〜9」。番号に空白文字が混じるので、
  // 半角の空白だけで区切る。区分名(先頭の語)は別の字の番号なので、そのまま残す
  const decode = (s: string) =>
    [...s]
      .map((ch) => String.fromCharCode(ch.charCodeAt(0) + 29))
      .join("")
      .replaceAll(",", "");
  const rows = pages[8]
    .split("\n")
    .map((line) => line.split(" ").filter(Boolean).slice(1).map(decode))
    .filter(
      (cells) =>
        cells.length === 10 && cells.every((c) => /^\d+(\.\d\d)?$/.test(c))
    );
  const names = [...PREFECTURES, "合計"];
  if (rows.length !== names.length) {
    throw new Error(
      `${file}: 表の行が ${rows.length} 行(期待 ${names.length})`
    );
  }
  rows.forEach((row, i) => {
    const [a, b, c, d, e, f] = row.slice(0, 6).map(Number);
    if (a + b !== c || c + d !== e) {
      throw new Error(`${file} ${names[i]}: 計が合いません (${row.join(" ")})`);
    }
    [a, b, c, e].forEach((n, k) => {
      if (Math.abs((n / f) * 100 - Number(row[6 + k])) > 0.005 + 1e-9) {
        throw new Error(`${file} ${names[i]}: 率が人数の比と不一致`);
      }
    });
    // 区分名は読めないので、児童生徒総数が前後の年度の同じ都道府県の間に入ることで
    // 行の並びを確かめる
    const column = "公立小中学校児童生徒総数";
    const around = [r4, r6].map((y) => Number(y.get(names[i])![column]));
    if (f < Math.min(...around) * 0.995 || f > Math.max(...around) * 1.005) {
      throw new Error(
        `${file} ${names[i]}: 児童生徒総数 ${f} が前後の年度の外`
      );
    }
  });
  for (let k = 0; k < 6; k++) {
    const sum = rows.slice(0, 47).reduce((acc, r) => acc + Number(r[k]), 0);
    if (sum !== Number(rows[47][k])) {
      throw new Error(`${file}: 47都道府県の合計 ${sum} ≠ 合計 ${rows[47][k]}`);
    }
  }
  // 年度と全国の人数は、翌年の資料の推移の表(令和5年度の行)で確かめる
  const trend = fs
    .readFileSync(path.join(datasetDir, "raw/shugaku-r7jisshi.txt"), "utf-8")
    .split("\n")
    .map((l) => l.replace(/\s/g, ""))
    .find((l) => l.startsWith("令和５年度") && l.includes("人("));
  const counts = trend
    ?.match(/[\d,]+(?=人)/g)
    ?.map((n) => n.replaceAll(",", ""));
  const [a, b, , d, e] = rows[47];
  if (counts?.join() !== [a, b, d, e].join()) {
    throw new Error(`${file}: 全国の人数が推移の表と不一致: ${trend}`);
  }
  return { okinawa: rows[46][8], national: rows[47][8] };
}

const header = ["年度", "沖縄県", "全国"];
const out = SOURCES.map((s) => {
  const { okinawa, national } = extractRates(s.file, s.titleYear);
  return [s.year, okinawa, national];
});
const r5 = extractR5();
out.splice(out.length - 1, 0, ["令和5年度", r5.okinawa, r5.national]);

// 単年データセットと同一資料の年度は、値の一致をデータセット間で検証する
for (const [year, single] of [
  ["令和4年度", r4],
  ["令和6年度", r6],
] as const) {
  const row = out.find((r) => r[0] === year)!;
  const ref = ["沖縄県", "合計"].map((n) => single.get(n)!["就学援助率"]);
  if (row[1] !== ref[0] || row[2] !== ref[1]) {
    throw new Error(
      `${year}の値が単年データセットと不一致: ${row.slice(1).join("/")} ≠ ${ref.join("/")}`
    );
  }
}

fs.writeFileSync(path.join(datasetDir, "data.csv"), toCsv([header, ...out]));
console.log(`✓ data.csv (${out.length} rows)`);
for (const row of out)
  console.log(`  ${row[0]}: 沖縄 ${row[1]} / 全国 ${row[2]}`);
