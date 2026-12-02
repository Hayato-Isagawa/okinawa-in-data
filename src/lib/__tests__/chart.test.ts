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

test("最初の沖縄の系列は丸、最初の全国の系列は四角で、列の順によらない", () => {
  assert.deepEqual(seriesStyles(["値_沖縄", "値_全国"]).symbols, [
    "circle",
    "square",
  ]);
  assert.deepEqual(seriesStyles(["値_全国", "値_沖縄"]).symbols, [
    "square",
    "circle",
  ]);
  // 地域でない系列が先にあっても、丸と四角は沖縄と全国に残す
  const mixed = seriesStyles(["困窮層", "a_沖縄", "b_全国"]).symbols;
  assert.equal(mixed[1], "circle");
  assert.equal(mixed[2], "square");
  assert.notEqual(mixed[0], "circle");
  assert.notEqual(mixed[0], "square");
});

test("沖縄と全国の両方を名前に含む系列は、どちらの地域でもない", () => {
  const styles = seriesStyles(["沖縄と全国の差", "値_沖縄", "値_全国"]);
  // 地域でない系列の色(沖縄・全国の色ではない)で、実線
  assert.equal(styles.colors[0], SERIES_COLORS[2]);
  assert.equal(styles.dashes[0], null);
  // そのため、後の沖縄と全国の系列が、それぞれの地域の 1 本目になる
  assert.deepEqual(styles.colors.slice(1), [OKINAWA_COLOR, NATIONAL_COLOR]);
  assert.deepEqual(styles.symbols.slice(1), ["circle", "square"]);
  assert.deepEqual(styles.dashes.slice(1), [null, null]);
});

test("同じ地域の 2 本目からの系列は、何本目かで違う破線にし、1 本目と地域でない系列は実線にする", () => {
  const dashes = seriesStyles([
    "受給者数_沖縄",
    "全部支給_沖縄",
    "一部支給_沖縄",
    "受給者数_全国",
    "全部支給_全国",
    "一部支給_全国",
  ]).dashes;
  assert.deepEqual(
    dashes.map((d) => d !== null),
    [false, true, true, false, true, true]
  );
  // 同じ地域の 2 本目と 3 本目は別の模様。地域が違えば、同じ何本目には同じ模様
  assert.notEqual(dashes[1], dashes[2]);
  assert.equal(dashes[1], dashes[4]);
  assert.equal(dashes[2], dashes[5]);
  // 1 つの地域に系列が上限まであっても、2 本目からの模様はどれも違う
  const many = seriesStyles([
    "a_沖縄",
    "b_沖縄",
    "c_沖縄",
    "d_沖縄",
    "e_沖縄",
    "f_沖縄",
  ]);
  assert.equal(new Set(many.dashes.slice(1)).size, 5);
  assert.ok(many.dashes.slice(1).every((d) => d !== null));
  assert.deepEqual(seriesStyles(["値_全国", "値_沖縄"]).dashes, [null, null]);
  assert.deepEqual(seriesStyles(["困窮層", "非困窮層"]).dashes, [null, null]);
  // 描いた図でも、破線の線は破線の系列ごとにその模様で描き、線を描く動きは付かない
  const yColumns = [
    "受給者数_沖縄",
    "全部支給_沖縄",
    "一部支給_沖縄",
    "受給者数_全国",
  ];
  const svg = renderLineChartSvg({
    header: ["年", ...yColumns],
    rows: [
      ["2020", "1", "2", "3", "4"],
      ["2021", "2", "3", "4", "5"],
    ],
    xColumn: "年",
    yColumns,
  });
  const { document } = parseHTML(`<body>${svg}</body>`);
  const dashedLines = [
    ...document.querySelectorAll("g[stroke-dasharray] path"),
  ];
  assert.equal(dashedLines.length, 2);
  assert.deepEqual(
    dashedLines.map((p) => p.closest("g")!.getAttribute("stroke-dasharray")),
    seriesStyles(yColumns).dashes.slice(1, 3)
  );
  for (const line of dashedLines)
    assert.equal(line.closest(".draw-line"), null);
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

test("凡例の見本には、その系列と同じ色と模様の線を、点の形の下に引く", () => {
  const yColumns = [
    "受給者数_沖縄",
    "全部支給_沖縄",
    "一部支給_沖縄",
    "受給者数_全国",
    "困窮層",
  ];
  const svg = renderLineChartSvg({
    header: ["年", ...yColumns],
    rows: [
      ["2020", "1", "2", "3", "4", "5"],
      ["2021", "2", "3", "4", "5", "6"],
    ],
    xColumn: "年",
    yColumns,
  });
  const { document } = parseHTML(`<body>${svg}</body>`);
  const styles = seriesStyles(yColumns);
  const dashes = styles.dashes;
  const swatches = [...document.querySelectorAll("[class$='-swatch']")];
  assert.deepEqual(
    swatches.map((s) => s.textContent),
    yColumns
  );
  swatches.forEach((swatch, i) => {
    const line = swatch.querySelector("svg > line");
    assert.ok(line, `${yColumns[i]} の見本に線がある`);
    assert.equal(line.getAttribute("stroke"), styles.colors[i]);
    assert.equal(line.getAttribute("stroke-dasharray"), styles.dashes[i]);
    // 端の形も図の線と同じにする(線の幅 2 では、丸い端で破線の線が 2 長く、隙間が 2 短く
    // 見える。端の形が違うと、同じ模様の指定でも違う模様に見える)
    const chartLine = document.querySelector(
      dashes[i] === null ? "g.draw-line" : `g[stroke-dasharray="${dashes[i]}"]`
    );
    assert.ok(chartLine, `${yColumns[i]} の図の線がある`);
    assert.equal(
      line.getAttribute("stroke-linecap"),
      chartLine.getAttribute("stroke-linecap")
    );
    // 点の形を線の上に描く(線が形を隠さない)
    assert.equal(line.nextElementSibling?.tagName.toLowerCase(), "path");
  });
});
