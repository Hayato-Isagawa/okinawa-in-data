/**
 * chart.ts の系列の見分け方のテスト。
 *
 * 折れ線の系列は色と点の形の両方で見分ける(色だけに頼らない)。色は地域で決め、
 * 沖縄の系列は何本でも沖縄の色、全国の系列は全国の色にする。
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import {
  NATIONAL_COLOR,
  OKINAWA_COLOR,
  SERIES_COLORS,
  renderLineChartSvg,
  seriesStyles,
} from "../chart";

test("沖縄と全国は列の順によらず決まった色になる", () => {
  const a = seriesStyles(["平均睡眠時間_沖縄", "平均睡眠時間_全国"]);
  const b = seriesStyles(["全国", "沖縄県"]);
  assert.equal(a.colors[0], b.colors[1]);
  assert.equal(a.colors[1], b.colors[0]);
  assert.notEqual(a.colors[0], a.colors[1]);
  const c = seriesStyles(["その他", "全国", "沖縄県"]);
  assert.deepEqual(c.colors, [SERIES_COLORS[2], NATIONAL_COLOR, OKINAWA_COLOR]);
});

test("沖縄の系列は何本でも沖縄の色、全国の系列は全国の色になる", () => {
  const s = seriesStyles([
    "受給者数_沖縄",
    "全部支給_沖縄",
    "一部支給_沖縄",
    "受給者数_全国",
    "全部支給_全国",
    "一部支給_全国",
  ]);
  assert.deepEqual(s.colors, [
    OKINAWA_COLOR,
    OKINAWA_COLOR,
    OKINAWA_COLOR,
    NATIONAL_COLOR,
    NATIONAL_COLOR,
    NATIONAL_COLOR,
  ]);
});

test("地域でない系列には沖縄・全国の色を使わず、点の形は図の中で重ならない", () => {
  const s = seriesStyles([
    "小6 国語",
    "小6 算数",
    "小6 平均",
    "中3 国語",
    "中3 数学",
    "中3 平均",
  ]);
  assert.ok(
    s.colors.every((c) => c !== OKINAWA_COLOR && c !== NATIONAL_COLOR),
    s.colors.join(",")
  );
  assert.equal(new Set(s.colors).size, 6);
  assert.equal(new Set(s.symbols).size, 6);
  const mixed = seriesStyles([
    "受給者数_沖縄",
    "全部支給_沖縄",
    "受給者数_全国",
  ]);
  assert.equal(new Set(mixed.symbols).size, 3);
});

test("同じ地域の 2 本目からの系列は破線にし、1 本目と地域でない系列は実線にする", () => {
  assert.deepEqual(
    seriesStyles([
      "受給者数_沖縄",
      "全部支給_沖縄",
      "一部支給_沖縄",
      "受給者数_全国",
      "全部支給_全国",
      "一部支給_全国",
    ]).dashed,
    [false, true, true, false, true, true]
  );
  assert.deepEqual(seriesStyles(["値_全国", "値_沖縄"]).dashed, [false, false]);
  assert.deepEqual(seriesStyles(["困窮層", "非困窮層"]).dashed, [false, false]);
  // 描いた図でも、破線の線は破線の系列の数だけあり、線を描く動きは付かない
  const yColumns = ["受給者数_沖縄", "全部支給_沖縄", "受給者数_全国"];
  const svg = renderLineChartSvg({
    header: ["年", ...yColumns],
    rows: [
      ["2020", "1", "2", "3"],
      ["2021", "2", "3", "4"],
    ],
    xColumn: "年",
    yColumns,
  });
  const { document } = parseHTML(`<body>${svg}</body>`);
  const dashedLines = [...document.querySelectorAll("[stroke-dasharray] path")];
  assert.equal(dashedLines.length, 1);
  assert.equal(dashedLines[0].closest(".draw-line"), null);
  assert.equal(document.querySelectorAll(".draw-line path").length, 2);
});

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test("系列の色はどれも白(カードの背景)とも黒(強制カラーの暗い配色の背景)とも 3:1 以上", () => {
  // 強制カラーでもカードの背景は変わるが、SVG の線と点の色はそのまま残る
  for (const color of SERIES_COLORS) {
    const onWhite = (1 + 0.05) / (luminance(color) + 0.05);
    const onBlack = (luminance(color) + 0.05) / 0.05;
    assert.ok(onWhite >= 3, `${color} の白との比は ${onWhite.toFixed(2)}:1`);
    assert.ok(onBlack >= 3, `${color} の黒との比は ${onBlack.toFixed(2)}:1`);
  }
});

/** 凡例の見本を [系列名, 色, 形] で返す */
function legendOf(yColumns: string[]): Array<[string, string, string]> {
  const svg = renderLineChartSvg({
    header: ["年", ...yColumns],
    rows: [
      ["2020", ...yColumns.map(() => "1")],
      ["2021", ...yColumns.map(() => "2")],
    ],
    xColumn: "年",
    yColumns,
  });
  const { document } = parseHTML(`<body>${svg}</body>`);
  return [...document.querySelectorAll("[class$='-swatch']")].map((s) => [
    s.textContent ?? "",
    s.querySelector("svg")?.getAttribute("fill") ?? "",
    s.querySelector("path")?.getAttribute("d") ?? "",
  ]);
}

test("複数系列の折れ線は、凡例に色と形の両方を出し、沖縄の形は図によらない", () => {
  const legend = legendOf(["値_沖縄", "値_全国"]);
  assert.deepEqual(
    legend.map(([name, fill]) => [name, fill]),
    [
      ["値_沖縄", OKINAWA_COLOR],
      ["値_全国", NATIONAL_COLOR],
    ]
  );
  assert.notEqual(legend[0][2], legend[1][2]);
  const reversed = legendOf(["値_全国", "値_沖縄"]);
  assert.equal(reversed[1][2], legend[0][2]);
});
