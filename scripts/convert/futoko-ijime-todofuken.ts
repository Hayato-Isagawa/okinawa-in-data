/**
 * 児童生徒の問題行動・不登校等生徒指導上の諸課題に関する調査(令和7年度)
 * 都道府県別の不登校・いじめ認知の変換スクリプト。
 *
 * 入力:
 *   raw/r7_futoko_todofuken.xlsx(表(4-15) 都道府県別 不登校児童生徒数、シート「小中長欠(4-15-1)」)
 *   raw/r7_ijime_ninchi_todofuken.xlsx(表(2-12) 都道府県別 いじめの認知件数、シート「いじめ(2-12-1)」)
 *   ファイルの情報に個人名が入っているため、リポには置かない。取得先と md5 は raw/ACQUISITION.md
 * 出力: data.csv(47都道府県+全国、48行)
 *
 * 抽出規則:
 * - 行の同定はコード列(01〜47、全国=00)。参考行(前年度)はコードが無いため自然に除外
 * - 表の年度は参考行で確かめる(PREVIOUS_YEAR)。表の題とシート名には年度が無い
 * - 列は見出しの文字で確かめる(FUTOKO_COLUMNS・IJIME_COLUMNS)。表の列は年度で動く —
 *   令和7年度のいじめの表は特別支援学校の内訳が 3 列増え、「計」と「1,000人当たり」が
 *   3 列右へ移った。令和6年度の列の位置のまま読むと、沖縄県は「6件・31.0」になり、整数と率の
 *   範囲の検査だけでは県の行の誤りに気づけない
 * - 名称列がコード順に PREFECTURES と一致することを assert(ふりがな混入の検出を兼ねる)
 * - 1,000人当たり・実施率のセルには公表値(小数第1位)が入っているが、一部が浮動小数点
 *   表現の都合で末尾に誤差を含むため小数第1位に丸め直す。件数・人数は整数であることを assert
 * - いじめの「1,000人当たり認知件数」は小・中・高・特別支援の計(国公私立)のみ公表。
 *   アンケート実施状況の列は本データセットの対象外
 * - 不登校の表の特別支援学校と、それを含む「計」の列は収録しない(前年度までと同じ小・中学校の集計)
 */
import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { toCsv } from "../lib/csv";
import { PREFECTURES } from "../lib/prefectures";

const datasetDir = path.resolve(
  process.cwd(),
  "data/datasets/futoko-ijime-todofuken"
);

/** 列の位置(0 始まり)と、その列の見出し。見出しは headerRows の行ごとに 1 つ(空のセルは "") */
type Column = { index: number; heading: string[] };

// 1 行目の見出しは、右に続く列のセルが空なので、左の見出しを引き継いで読む
const FUTOKO_HEADER_ROWS = [3, 4, 5];
const FUTOKO_COLUMNS = {
  sho: { index: 2, heading: ["小学校", "", "不登校児童数"] },
  shoRate: {
    index: 3,
    heading: ["小学校", "", "1,000人当たりの不登校児童数"],
  },
  chu: { index: 4, heading: ["中学校", "", "不登校生徒数"] },
  chuRate: {
    index: 5,
    heading: ["中学校", "", "1,000人当たりの不登校生徒数"],
  },
  kei: { index: 6, heading: ["小・中学校", "", "不登校児童生徒数"] },
  keiRate: {
    index: 7,
    heading: ["小・中学校", "", "1,000人当たりの不登校児童生徒数"],
  },
} satisfies Record<string, Column>;

const IJIME_HEADER_ROWS = [4, 5, 6];
const IJIME_COLUMNS = {
  sho: { index: 2, heading: ["認知件数", "小学校", ""] },
  chu: { index: 3, heading: ["認知件数", "中学校", ""] },
  ko: { index: 4, heading: ["認知件数", "高等学校", ""] },
  tokushi: { index: 5, heading: ["認知件数", "特別支援学校", ""] },
  kei: { index: 9, heading: ["認知件数", "計", ""] },
  rate: { index: 10, heading: ["1,000人当たりの認知件数", "", ""] },
} satisfies Record<string, Column>;

function assertHeadings(
  file: string,
  ws: XLSX.WorkSheet,
  headerRows: number[],
  columns: Record<string, Column>
): void {
  const cell = (row: number, index: number) =>
    String(
      ws[XLSX.utils.encode_cell({ r: row - 1, c: index })]?.v ?? ""
    ).replace(/\s+/g, "");
  for (const { index, heading } of Object.values(columns)) {
    const actual = headerRows.map((row, i) => {
      let c = index;
      while (i === 0 && c > 0 && cell(row, c) === "") c--;
      return cell(row, c);
    });
    if (actual.join("/") !== heading.join("/")) {
      throw new Error(
        `${file}: ${XLSX.utils.encode_col(index)} 列の見出し "${actual.join("/")}" ≠ "${heading.join("/")}"`
      );
    }
  }
}

/** 参考行に書かれた前年度。次の年度の表へ差し替えるときは、ここも 1 年進める */
const PREVIOUS_YEAR = "令和6年度";

function assertYear(file: string, rows: unknown[][]): void {
  const years = rows
    .map((row) => String(row[1] ?? "").trim())
    .filter((name) => name.endsWith("年度"));
  if (years.join("/") !== PREVIOUS_YEAR) {
    throw new Error(
      `${file}: 参考行の年度 "${years.join("/")}" ≠ "${PREVIOUS_YEAR}"`
    );
  }
}

function readRowsByCode(
  file: string,
  statInfId: string,
  sheetName: string,
  headerRows: number[],
  columns: Record<string, Column>
): Map<string, unknown[]> {
  const source = path.join(datasetDir, "raw", file);
  if (!fs.existsSync(source)) {
    throw new Error(
      `原本が無い: ${source}\n次の URL から取得して置く(控えと md5 は raw/ACQUISITION.md): https://www.e-stat.go.jp/stat-search/file-download?statInfId=${statInfId}&fileKind=0`
    );
  }
  const wb = XLSX.read(fs.readFileSync(source));
  const ws = wb.Sheets[sheetName];
  if (!ws) throw new Error(`${file}: シート "${sheetName}" がありません`);
  assertHeadings(file, ws, headerRows, columns);
  const rows: unknown[][] = XLSX.utils.sheet_to_json(ws, {
    header: 1,
    raw: true,
  });
  assertYear(file, rows);
  const byCode = new Map<string, unknown[]>();
  for (const row of rows) {
    const code = String(row[0] ?? "").trim();
    if (!/^\d{2}$/.test(code)) continue;
    if (byCode.has(code)) throw new Error(`${file}: コード ${code} が重複`);
    byCode.set(code, row);
  }
  // 01〜47 + 00(全国)が揃い、名称がコード順に一致することを検証
  for (let i = 1; i <= 47; i++) {
    const code = String(i).padStart(2, "0");
    const row = byCode.get(code);
    if (!row) throw new Error(`${file}: コード ${code} がありません`);
    const name = String(row[1] ?? "").trim();
    if (name !== PREFECTURES[i - 1]) {
      throw new Error(
        `${file}: コード ${code} の名称 "${name}" ≠ ${PREFECTURES[i - 1]}`
      );
    }
  }
  const national = byCode.get("00");
  if (!national || String(national[1]).trim() !== "全国") {
    throw new Error(`${file}: 全国行(コード00)が見つかりません`);
  }
  return byCode;
}

function asCount(v: unknown, label: string): string {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
    throw new Error(`${label}: 整数でない値 ${String(v)}`);
  }
  return String(v);
}

/** 浮動小数点表現の揺れを含む公表値を小数第1位に丸め直す */
function asRate(v: unknown, label: string): string {
  if (typeof v !== "number" || v < 0 || v > 1000) {
    throw new Error(`${label}: 率が数値でないか範囲外 ${String(v)}`);
  }
  return (Math.round(v * 10) / 10).toFixed(1);
}

const futoko = readRowsByCode(
  "r7_futoko_todofuken.xlsx",
  "000040534274",
  "小中長欠(4-15-1)",
  FUTOKO_HEADER_ROWS,
  FUTOKO_COLUMNS
);
const ijime = readRowsByCode(
  "r7_ijime_ninchi_todofuken.xlsx",
  "000040534191",
  "いじめ(2-12-1)",
  IJIME_HEADER_ROWS,
  IJIME_COLUMNS
);

const header = [
  "都道府県",
  "不登校児童数(小学校)",
  "1000人当たり不登校児童数(小学校)",
  "不登校生徒数(中学校)",
  "1000人当たり不登校生徒数(中学校)",
  "不登校児童生徒数(小中計)",
  "1000人当たり不登校児童生徒数(小中計)",
  "いじめ認知件数(小中高特支計)",
  "1000人当たりいじめ認知件数(小中高特支計)",
];

const codes = [
  ...Array.from({ length: 47 }, (_, i) => String(i + 1).padStart(2, "0")),
  "00",
];
const out = codes.map((code) => {
  const f = futoko.get(code)!;
  const j = ijime.get(code)!;
  const name = String(f[1]).trim();
  return [
    name,
    asCount(f[FUTOKO_COLUMNS.sho.index], `${name} 不登校小`),
    asRate(f[FUTOKO_COLUMNS.shoRate.index], `${name} 不登校小率`),
    asCount(f[FUTOKO_COLUMNS.chu.index], `${name} 不登校中`),
    asRate(f[FUTOKO_COLUMNS.chuRate.index], `${name} 不登校中率`),
    asCount(f[FUTOKO_COLUMNS.kei.index], `${name} 不登校小中計`),
    asRate(f[FUTOKO_COLUMNS.keiRate.index], `${name} 不登校小中率`),
    asCount(j[IJIME_COLUMNS.kei.index], `${name} いじめ計`),
    asRate(j[IJIME_COLUMNS.rate.index], `${name} いじめ率`),
  ];
});

// 小+中=小中計 を全行で検証
for (const row of out) {
  const [name, sho, , chu, , kei] = row;
  if (Number(sho) + Number(chu) !== Number(kei)) {
    throw new Error(`${name}: 不登校 小+中≠小中計 (${sho}+${chu}≠${kei})`);
  }
}

// いじめの 小+中+高+特支=計 を全行で検証
for (const code of codes) {
  const row = ijime.get(code)!;
  const count = (key: keyof typeof IJIME_COLUMNS) =>
    Number(asCount(row[IJIME_COLUMNS[key].index], `${row[1]} いじめ ${key}`));
  const parts = count("sho") + count("chu") + count("ko") + count("tokushi");
  if (parts !== count("kei")) {
    throw new Error(
      `${row[1]}: いじめ 小+中+高+特支≠計 (${parts}≠${count("kei")})`
    );
  }
}

fs.writeFileSync(path.join(datasetDir, "data.csv"), toCsv([header, ...out]));
console.log(`✓ data.csv (${out.length} rows)`);
const okinawa = out.find((r) => r[0] === "沖縄県")!;
const national = out.find((r) => r[0] === "全国")!;
console.log(
  `  沖縄県: 不登校小中 ${okinawa[5]}(${okinawa[6]}) / いじめ ${okinawa[7]}(${okinawa[8]})`
);
console.log(
  `  全国:   不登校小中 ${national[5]}(${national[6]}) / いじめ ${national[7]}(${national[8]})`
);
