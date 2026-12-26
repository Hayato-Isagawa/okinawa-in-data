/**
 * 住民基本台帳 人口・世帯数・人口動態(市区町村別)【総計】沖縄県分の変換。
 *
 * 入力: raw/juki-2603.xlsx(総務省 表26-03、令和8年1月1日現在。リポには置いていない。
 *       取得先は raw/ACQUISITION.md)
 * 出力: data.csv(41市町村、コード昇順)
 *
 * 列マッピング(ヘッダ6行、実測で確認):
 *   [0]団体コード(6桁) [2]市区町村名 [3]男 [4]女 [5]計 [6]世帯数
 *   [10]出生者数 [16]死亡者数(いずれも令和7年 1〜12月)
 * 表の題・年・列見出し・単位が下の期待と違えば止まる(別の年の表・別の表を渡したとき)
 */
import fs from "node:fs";
import path from "node:path";
import { toCsv } from "../lib/csv";
import {
  loadOkinawaMunicipalities,
  readSheetRows,
  collectOkinawaRows,
  asInt,
} from "../lib/estat-excel";

const datasetDir = path.resolve(
  process.cwd(),
  "data/datasets/jinko-setai-okinawa-shichoson"
);

const source = path.join(datasetDir, "raw/juki-2603.xlsx");
if (!fs.existsSync(source)) {
  throw new Error(
    `原本が無い: ${source}\n次の URL から取得して置く(控えと md5 は raw/ACQUISITION.md): https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040479049&fileKind=0`
  );
}
const rows = readSheetRows(source);

const TITLE =
  "令和8年1月1日住民基本台帳人口・世帯数、令和7年（1月1日から同年12月31日まで）人口動態（市区町村別）（総計）";
if (String(rows[0]?.[0] ?? "").trim() !== TITLE) {
  throw new Error(`表の題が想定外: ${String(rows[0]?.[0])}`);
}
// 列 → [和暦の年, 見出しの上段, 見出しの下段, 単位]
const COLUMNS: Array<[number, string, string, string, string]> = [
  [3, "令和8年", "人口", "男", "人"],
  [4, "令和8年", "人口", "女", "人"],
  [5, "令和8年", "人口", "計", "人"],
  [6, "令和8年", "世帯数", "世帯数", "世帯"],
  [10, "令和7年", "住民票記載数", "出生者数", "人"],
  [16, "令和7年", "住民票消除数", "死亡者数", "人"],
];
for (const [col, ...want] of COLUMNS) {
  const got = [1, 3, 4, 5].map((r) => String(rows[r]?.[col] ?? "").trim());
  if (got.join("|") !== want.join("|")) {
    throw new Error(`列 ${col} の見出しが想定外: ${got} ≠ ${want}`);
  }
}

const byCode = collectOkinawaRows(rows, 0);
const munis = loadOkinawaMunicipalities();

const header = [
  "市町村",
  "団体コード",
  "人口",
  "男",
  "女",
  "世帯数",
  "出生者数",
  "死亡者数",
];
const out = munis.map((m) => {
  const r = byCode.get(m.code5)!;
  const name = String(r[2])
    .trim()
    .replace(/^.+?郡/, "");
  if (name !== m.name) {
    throw new Error(`${m.code5}: 名称不一致 ${name} ≠ ${m.name}`);
  }
  if (Number(r[3]) + Number(r[4]) !== Number(r[5])) {
    throw new Error(`${m.name}: 男+女 が人口計と一致しない`);
  }
  return [
    m.name,
    m.code5,
    asInt(r[5], `${m.name} 人口計`),
    asInt(r[3], `${m.name} 男`),
    asInt(r[4], `${m.name} 女`),
    asInt(r[6], `${m.name} 世帯数`),
    asInt(r[10], `${m.name} 出生者数`),
    asInt(r[16], `${m.name} 死亡者数`),
  ];
});

fs.writeFileSync(path.join(datasetDir, "data.csv"), toCsv([header, ...out]));
console.log(`✓ data.csv (${out.length} rows)`);
