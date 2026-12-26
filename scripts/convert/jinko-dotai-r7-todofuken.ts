/**
 * 人口動態総覧(率) 47都道府県(令和7年人口動態統計 確定数)の変換。
 *
 * 入力: raw/mhlw_r07_toukeihyo.xlsx(第５表「人口動態総覧(率), 都道府県別」)
 * 出力: data.csv(全国+47都道府県の48行 × 6指標)
 *
 * 検証:
 * - 表の年次(令和7年)・指標の列見出し・都道府県の並びはパーサが assert
 *   (scripts/lib/jinko-dotai-excel.ts)
 * - 率の単位と、合計特殊出生率の分母の注記(注６「各歳別の日本人女性人口」)を assert。
 *   この注記は国勢調査年かどうかで変わり、meta.json の説明がこれに依っている
 * - 合計特殊出生率の全 48 値を、e-Stat 表4-5(raw/estat_4-5_tfr_000040525844.csv)の
 *   2025 年の列と突合
 * - ほかの 5 指標の全 240 値を、同じ Excel の第４表(件数)÷「諸率の算出に用いた人口」
 *   (日本人人口)から計算し直して突合
 */
import fs from "node:fs";
import path from "node:path";
import { parseCsv, toCsv } from "../lib/csv";
import { readSheetRows } from "../lib/estat-excel";
import { PREFECTURES } from "../lib/prefectures";
import { readSoranRitsu, SORAN_METRICS } from "../lib/jinko-dotai-excel";

const datasetDir = path.resolve(
  process.cwd(),
  "data/datasets/jinko-dotai-r7-todofuken"
);
const YEAR = 2025;
const xlsx = path.join(datasetDir, "raw", "mhlw_r07_toukeihyo.xlsx");
const AREAS = ["全国", ...PREFECTURES];

const table = readSoranRitsu(xlsx, YEAR);

const norm = (v: unknown): string => String(v ?? "").replace(/\s+/g, "");
const sheetText = (rows: unknown[][]): string => rows.flat().map(norm).join("");

const ritsuText = sheetText(readSheetRows(xlsx, table.sheetName));
for (const want of [
  "合計特殊出生率の算出に用いた人口は、各歳別の日本人女性人口である",
  "人口千対",
]) {
  if (!ritsuText.includes(want)) {
    throw new Error(`第５表に「${want}」が無い`);
  }
}

// e-Stat 表4-5 の 2025 年の列(列の位置は見出しの年で引く)
const estat = parseCsv(
  fs.readFileSync(
    path.join(datasetDir, "raw", "estat_4-5_tfr_000040525844.csv"),
    "utf-8"
  )
);
const yearRow = estat.find((r) => r.includes("1960") && r.includes("2000"));
const yearCol = yearRow?.indexOf(String(YEAR)) ?? -1;
if (yearCol < 1) throw new Error("e-Stat 表4-5 に 2025 年の列が無い");
const estatTfr = new Map(
  estat.map((r) => [norm(r[0]).replace(/^\d{2}/, ""), norm(r[yearCol])])
);
let crosschecked = 0;
for (const area of AREAS) {
  const got = table.values.get(area)!.合計特殊出生率;
  if (got !== estatTfr.get(area)) {
    throw new Error(
      `e-Stat 4-5 突合不一致: ${area} 統計表=${got} ≠ e-Stat=${estatTfr.get(area)}`
    );
  }
  crosschecked++;
}

/** 都道府県名の行だけを取り出す(再掲の指定都市は PREFECTURES に無いので入らない) */
function byArea(rows: unknown[][], nameCol: number): Map<string, unknown[]> {
  const short = new Map(
    AREAS.map((a) => [
      a === "北海道" || a === "全国" ? a : a.replace(/[都府県]$/, ""),
      a,
    ])
  );
  const out = new Map<string, unknown[]>();
  for (const row of rows) {
    const area = short.get(norm(row?.[nameCol]));
    if (area && !out.has(area)) out.set(area, row);
  }
  if (out.size !== 48) throw new Error(`48 行そろわない: ${out.size}`);
  return out;
}
const toNum = (v: unknown): number => {
  const n = Number(norm(v).replace(/^△/, "-").replace(/,/g, ""));
  if (norm(v) === "" || !Number.isInteger(n)) {
    throw new Error(`件数として読めない: "${String(v)}"`);
  }
  return n;
};

const kensuRows = readSheetRows(xlsx, "第４表");
const headerCol = (word: string): number => {
  const col = [2, 3].flatMap((r) =>
    (kensuRows[r] ?? []).flatMap((c, i) =>
      norm(c).startsWith(word) ? [i] : []
    )
  );
  if (col.length !== 1) throw new Error(`第４表の列が決まらない: ${word}`);
  return col[0];
};
if (!sheetText(kensuRows.slice(0, 2)).includes("令和７年(2025)")) {
  throw new Error("第４表の年次が令和7年でない");
}
const KENSU = {
  出生率: headerCol("出生数"),
  死亡率: headerCol("死亡数"),
  自然増減率: headerCol("自然増減数"),
  婚姻率: headerCol("婚姻件数"),
  離婚率: headerCol("離婚件数"),
} as const;
const kensu = byArea(kensuRows, 0);

const jinkoRows = readSheetRows(xlsx, "人口-１");
const jinkoText = sheetText(jinkoRows);
for (const want of [
  "諸率の算出に用いた人口",
  "都道府県・男女別人口（日本人人口）",
  "「令和７年国勢調査に関する不詳補完値（参考表）」",
]) {
  if (!jinkoText.includes(want)) throw new Error(`人口-１ に「${want}」が無い`);
}
const jinko = byArea(jinkoRows, 0);

let recomputed = 0;
for (const area of AREAS) {
  const population = toNum(jinko.get(area)![1]);
  for (const [metric, col] of Object.entries(KENSU)) {
    const digits = metric === "離婚率" ? 2 : 1;
    const rate = (toNum(kensu.get(area)![col]) / population) * 1000;
    const got = Number(table.values.get(area)![metric as keyof typeof KENSU]);
    if (Math.abs(rate - got) > 0.5 * 10 ** -digits + 1e-9) {
      throw new Error(`率の再計算と不一致: ${area} ${metric} ${got} ≠ ${rate}`);
    }
    recomputed++;
  }
}

const header = ["都道府県", ...SORAN_METRICS];
const out = AREAS.map((area) => [
  area,
  ...SORAN_METRICS.map((m) => table.values.get(area)![m]),
]);
fs.writeFileSync(path.join(datasetDir, "data.csv"), toCsv([header, ...out]));

console.log(`書き出し: ${out.length} 行(シート ${table.sheetName})`);
console.log(
  `e-Stat 4-5 突合: ${crosschecked} 値 / 件数からの再計算: ${recomputed} 値`
);
for (const m of SORAN_METRICS) {
  const okinawa = Number(table.values.get("沖縄県")![m]);
  const all = PREFECTURES.map((p) => Number(table.values.get(p)![m]));
  console.log(
    `沖縄県 ${m}=${okinawa} 大きい順 ${1 + all.filter((v) => v > okinawa).length}位(同値 ${all.filter((v) => v === okinawa).length}県)/ 全国=${table.values.get("全国")![m]}`
  );
}
