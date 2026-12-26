/**
 * 国勢調査 人口等基本集計 — 沖縄県内市町村の母子世帯・父子世帯の変換(2025年と2020年)。
 *
 * 入力(raw/。statInfId と md5 は raw/ACQUISITION.md):
 *   不詳補完値 2025年: 第41-1表(母子)・第44-1表(父子)・第10表(一般世帯数)
 *   不詳補完値 2020年: 第36-1表(母子)・第39-1表(父子)・第10表(一般世帯数)
 *   原数値 2025年: 第41-1表(母子)・第44-1表(父子)・第10表(一般世帯数。補完値と同じことの確認だけに使う)
 *   不詳補完値の 6 本はリポに置いていない。無ければ取得先を示して止まる
 * 出力: data.csv(41市町村、コード昇順)
 *
 * 抽出規則:
 * - 表の題(【不詳補完値】【原数値】と調査年を含む)・列見出し・単位が下の期待と違えば止まる
 * - 地域は地域名列の「47xxx_名称」形式から団体コード5桁で同定(47000=県は集計検証にのみ使用)
 * - 母子・父子とも、狭義(1_)と「他の世帯員がいる世帯を含む」(2_)を収録。
 *   2025年の補完値は、狭義の「(再掲)子18歳未満」(R1_)も収録
 * - 一般世帯数は第10表の世帯人員「0_総数」行の総数列
 * - 「-」(該当数字がないもの)は 0 として収録(notes 参照)
 * - 母子世帯割合(%)= 母子世帯数(狭義)÷一般世帯数×100 を小数第2位で四捨五入(サイト導出値)
 * - 整合検証: 41市町村の合計が同表の沖縄県(47000)の値と一致することを全列で assert
 */
import fs from "node:fs";
import path from "node:path";
import { toCsv } from "../lib/csv";
import { loadOkinawaMunicipalities, readSheetRows } from "../lib/estat-excel";

const datasetDir = path.resolve(
  process.cwd(),
  "data/datasets/boshi-fushi-setai-okinawa-shichoson"
);

const munis = loadOkinawaMunicipalities();
const AREA = /^(47\d{3})_(.+)$/;

interface Table {
  file: string;
  statInfId: string;
  sheet: string;
  survey: string;
  title: string;
}

/** 原本を開き、題・列見出し・単位を確かめてから行を返す */
function openTable(t: Table, item: string, areaCol: number): unknown[][] {
  const source = path.join(datasetDir, "raw", t.file);
  if (!fs.existsSync(source)) {
    throw new Error(
      `原本が無い: ${source}\n次の URL から取得して置く(md5 は raw/ACQUISITION.md): https://www.e-stat.go.jp/stat-search/file-download?statInfId=${t.statInfId}&fileKind=0`
    );
  }
  const rows = readSheetRows(source, t.sheet);
  const cell = (r: number, c: number) => String(rows[r]?.[c] ?? "").trim();
  const expected: Array<[number, number, string]> = [
    [0, 0, t.survey],
    [1, 0, t.title],
    [4, 4, "一般世帯数"],
    [5, 4, item],
    [6, 4, "0_総数"],
    [8, 4, "世帯"],
    [9, areaCol, "地域名"],
  ];
  for (const [r, c, want] of expected) {
    if (cell(r, c) !== want) {
      throw new Error(
        `${t.file}: ${r + 1}行${c + 1}列が想定外: ${cell(r, c)} ≠ ${want}`
      );
    }
  }
  return rows;
}

/** 「-」(該当数字がないもの)= 0。それ以外は非負整数を要求 */
function asCount(v: unknown, label: string): number {
  if (v === "-") return 0;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
    throw new Error(`${label}: 整数でない値 ${String(v)}`);
  }
  return v;
}

/** 区分が一致する行の総数(5列目)を、41市町村のコード順で返す。県値との一致も確かめる */
function extract(
  t: Table,
  rows: unknown[][],
  kindCol: number,
  kind: string,
  areaCol: number
): number[] {
  const byCode = new Map<string, number>();
  for (const row of rows) {
    if (String(row[kindCol] ?? "").trim() !== kind) continue;
    const m = AREA.exec(String(row[areaCol] ?? "").trim());
    if (!m) continue;
    const [, code, name] = m;
    if (byCode.has(code)) throw new Error(`${t.file} ${kind}: ${code} が重複`);
    const muni = munis.find((x) => x.code5 === code);
    if (code !== "47000" && muni?.name !== name) {
      throw new Error(`${t.file} ${kind}: 想定外の地域 ${m[0]}`);
    }
    byCode.set(code, asCount(row[4], `${t.file} ${kind} ${m[0]}`));
  }
  const pref = byCode.get("47000");
  const values = munis.map((m) => byCode.get(m.code5));
  if (pref === undefined || values.includes(undefined)) {
    throw new Error(`${t.file} ${kind}: 沖縄県か市町村の行がありません`);
  }
  const counts = values as number[];
  const sum = counts.reduce((a, b) => a + b, 0);
  if (sum !== pref) {
    throw new Error(`${t.file} ${kind}: 市町村計 ${sum} ≠ 県値 ${pref}`);
  }
  console.log(`  ${t.survey} ${kind}: 市町村計 ${sum} = 県値`);
  return counts;
}

function parentChild(t: Table, kinds: string[]): number[][] {
  const rows = openTable(t, "子供の数・年齢", 3);
  return kinds.map((kind) => extract(t, rows, 0, kind, 3));
}

function households(t: Table): number[] {
  const rows = openTable(t, "世帯の家族類型", 2);
  return extract(t, rows, 3, "0_総数", 2);
}

const R7 = "令和７年国勢調査　人口等基本集計";
const R2 = "令和２年国勢調査　人口等基本集計";
const title2025 = (no: string, parent: string) =>
  `第${no}－１表　母子・父子世帯の種類、子供の数・年齢別一般世帯数（${parent}世帯）－全国、都道府県、市区町村`;
const title2020 = (no: string, parent: string) =>
  `第${no}－１表　母子・父子世帯の種類，子供の数・年齢別一般世帯数（${parent}世帯）－全国，都道府県，市区町村`;
const HOUSEHOLDS_2025 =
  "第１０表　世帯の家族類型、世帯人員の人数別一般世帯数－全国、都道府県、市区町村";
const HOUSEHOLDS_2020 =
  "第１０表　世帯の家族類型，世帯人員の人数別一般世帯数－全国，都道府県，市区町村";

const kinds2025 = (parent: string) => [
  `1_${parent}世帯（子20歳未満）`,
  `2_${parent}世帯（子20歳未満・他の世帯員がいる世帯を含む）`,
];
const kinds2020 = (parent: string) => [
  `1_${parent}世帯`,
  `2_${parent}世帯（他の世帯員がいる世帯を含む）`,
];

const [boshi, boshiWith, boshi18] = parentChild(
  {
    file: "wb41_01_boshi_setai_shikuchoson_statInfId000040506824.xlsx",
    statInfId: "000040506824",
    sheet: "wb41_01",
    survey: `【不詳補完値】${R7}`,
    title: title2025("４１", "母子"),
  },
  [...kinds2025("母子"), "R1_（再掲）母子世帯（子18歳未満）"]
);
const [fushi, fushiWith, fushi18] = parentChild(
  {
    file: "wb44_01_fushi_setai_shikuchoson_statInfId000040506832.xlsx",
    statInfId: "000040506832",
    sheet: "wb44_01",
    survey: `【不詳補完値】${R7}`,
    title: title2025("４４", "父子"),
  },
  [...kinds2025("父子"), "R1_（再掲）父子世帯（子18歳未満）"]
);
const setai = households({
  file: "wb10_kazoku_ruikei_ippan_setai_shikuchoson_statInfId000040506690.xlsx",
  statInfId: "000040506690",
  sheet: "wb10",
  survey: `【不詳補完値】${R7}`,
  title: HOUSEHOLDS_2025,
});

const [boshi2020, boshiWith2020] = parentChild(
  {
    file: "swb36_01_boshi_setai_shikuchoson_statInfId000040318004.xlsx",
    statInfId: "000040318004",
    sheet: "swb36_01",
    survey: `【不詳補完値】${R2}`,
    title: title2020("３６", "母子"),
  },
  kinds2020("母子")
);
const [fushi2020, fushiWith2020] = parentChild(
  {
    file: "swb39_01_fushi_setai_shikuchoson_statInfId000040318012.xlsx",
    statInfId: "000040318012",
    sheet: "swb39_01",
    survey: `【不詳補完値】${R2}`,
    title: title2020("３９", "父子"),
  },
  kinds2020("父子")
);
const setai2020 = households({
  file: "swb10_kazoku_ruikei_ippan_setai_shikuchoson_statInfId000040317881.xlsx",
  statInfId: "000040317881",
  sheet: "swb10",
  survey: `【不詳補完値】${R2}`,
  title: HOUSEHOLDS_2020,
});

const [boshiRaw, boshiWithRaw] = parentChild(
  {
    file: "b41_01_boshi_setai_shikuchoson_statInfId000040506596.xlsx",
    statInfId: "000040506596",
    sheet: "b41_01",
    survey: `【原数値】${R7}`,
    title: title2025("４１", "母子"),
  },
  kinds2025("母子")
);
const [fushiRaw, fushiWithRaw] = parentChild(
  {
    file: "b44_01_fushi_setai_shikuchoson_statInfId000040506604.xlsx",
    statInfId: "000040506604",
    sheet: "b44_01",
    survey: `【原数値】${R7}`,
    title: title2025("４４", "父子"),
  },
  kinds2025("父子")
);
const setaiRaw = households({
  file: "b10_kazoku_ruikei_ippan_setai_shikuchoson_statInfId000040506462.xlsx",
  statInfId: "000040506462",
  sheet: "b10",
  survey: `【原数値】${R7}`,
  title: HOUSEHOLDS_2025,
});
// 一般世帯数の列は 1 つだけ置くので、原数値の表でも同じ値であることを確かめる
munis.forEach((m, i) => {
  if (setai[i] !== setaiRaw[i]) {
    throw new Error(
      `${m.name}: 一般世帯数が補完値 ${setai[i]} と原数値 ${setaiRaw[i]} で違う`
    );
  }
});

const ratio = (count: number[], total: number[]) =>
  count.map((v, i) =>
    (Math.round((v / total[i]) * 100 * 100) / 100).toFixed(2)
  );

const columns: Array<[string, Array<string | number>]> = [
  ["市町村", munis.map((m) => m.name)],
  ["団体コード", munis.map((m) => m.code5)],
  ["2025年の母子世帯数", boshi],
  ["2025年の父子世帯数", fushi],
  ["2025年の一般世帯数", setai],
  ["2025年の母子世帯割合", ratio(boshi, setai)],
  ["2020年の母子世帯数", boshi2020],
  ["2020年の父子世帯数", fushi2020],
  ["2020年の一般世帯数", setai2020],
  ["2020年の母子世帯割合", ratio(boshi2020, setai2020)],
  ["2025年の母子世帯数(他の世帯員がいる世帯を含む)", boshiWith],
  ["2025年の父子世帯数(他の世帯員がいる世帯を含む)", fushiWith],
  ["2020年の母子世帯数(他の世帯員がいる世帯を含む)", boshiWith2020],
  ["2020年の父子世帯数(他の世帯員がいる世帯を含む)", fushiWith2020],
  ["2025年の母子世帯数(子が全員18歳未満)", boshi18],
  ["2025年の父子世帯数(子が全員18歳未満)", fushi18],
  ["2025年の母子世帯数(原数値)", boshiRaw],
  ["2025年の父子世帯数(原数値)", fushiRaw],
  ["2025年の母子世帯数(原数値・他の世帯員がいる世帯を含む)", boshiWithRaw],
  ["2025年の父子世帯数(原数値・他の世帯員がいる世帯を含む)", fushiWithRaw],
];

const out = munis.map((_, i) => columns.map(([, values]) => String(values[i])));
fs.writeFileSync(
  path.join(datasetDir, "data.csv"),
  toCsv([columns.map(([name]) => name), ...out])
);
console.log(`✓ data.csv (${out.length} rows × ${columns.length} 列)`);
