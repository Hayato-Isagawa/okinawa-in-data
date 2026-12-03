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
  addLegendLines,
  renderLineChartSvg,
  responsiveChartHtml,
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

/** 要素と祖先の transform の translate を足した位置(rotate は原点を動かさない) */
function originOf(element: Element): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (let e: Element | null = element; e !== null; e = e.parentElement) {
    for (const m of (e.getAttribute("transform") ?? "").matchAll(
      /translate\(([-\d.e]+),\s*([-\d.e]+)\)/g
    )) {
      x += Number(m[1]);
      y += Number(m[2]);
    }
  }
  return { x, y };
}

/** 目盛りの文字の幅の見積もり(半角は約 0.62 文字分、全角は 1 文字分) */
function labelWidth(label: string, fontSize: number): number {
  return (
    [...label].reduce((w, ch) => w + (ch.charCodeAt(0) < 128 ? 0.62 : 1), 0) *
    fontSize
  );
}

type XAxis = {
  height: number;
  fontSize: number;
  /** 描いた帯の幅(隣り合う目盛りの位置の差。間引いた図は間引いた数で割る) */
  band: number;
  ticks: Element[];
  axisLabel: Element;
};
const xAxisCache = new Map<string, XAxis>();

/** 単系列の折れ線を描き、x 軸の目盛りの文字・軸ラベル・文字の大きさを返す(y の値は 1000 台にして、y 軸の目盛りの文字が x の目盛りの文字と同じにならないようにする) */
function xAxisOf(xLabels: string[], width: number): XAxis {
  const key = `${width}:${xLabels.join("|")}`;
  const cached = xAxisCache.get(key);
  if (cached !== undefined) return cached;
  const html = renderLineChartSvg({
    header: ["年", "値"],
    rows: xLabels.map((x, i) => [x, String(1000 + (i % 7))]),
    xColumn: "年",
    yColumns: ["値"],
    width,
  });
  const { document } = parseHTML(`<body>${html}</body>`);
  const svg = document.querySelector("svg")!;
  const fontSize = Number(
    /font-size:\s*([\d.]+)px/.exec(svg.getAttribute("style") ?? "")![1]
  );
  const texts = [...svg.querySelectorAll("text")];
  const labels = new Set(xLabels);
  const ticks = texts.filter((t) => labels.has(t.textContent ?? ""));
  const axis: XAxis = {
    height: Number(svg.getAttribute("height")),
    fontSize,
    // 目盛りが 2 つ無い図は測れない(間引きのテストが「目盛りが N 個」で落とす)
    band:
      ticks.length < 2
        ? NaN
        : (originOf(ticks[1]).x - originOf(ticks[0]).x) /
          (xLabels.indexOf(ticks[1].textContent ?? "") -
            xLabels.indexOf(ticks[0].textContent ?? "")),
    ticks,
    axisLabel: texts.find((t) => t.textContent === "年")!,
  };
  xAxisCache.set(key, axis);
  return axis;
}

/** 幅と目盛りの数を変えて描く図(短い数字・西暦・西暦と和暦の年度) */
const X_LABEL_KINDS: Record<string, (i: number) => string> = {
  数字: (i) => String(i + 1),
  西暦: (i) => String(2001 + i),
  西暦年度: (i) => `${2001 + i}年度`,
  和暦: (i) => `令和${i + 1}年度`,
};
const AXIS_CASES = [340, 480, 640, 950].flatMap((width) =>
  Object.entries(X_LABEL_KINDS).flatMap(([kind, label]) =>
    Array.from({ length: 29 }, (_, k) => k + 2).map((n) => ({
      width,
      kind,
      xLabels: Array.from({ length: n }, (_, i) => label(i)),
    }))
  )
);
// Plot が帯を整数に切り捨てない図(目盛りが 31 個以上で、切り捨ての余りが 30px を超える)と、
// 帯の式の足す順で切り捨ての結果が 1 ずれる図(幅 194 の 5 個。描く帯は 19 で、間引きが要る)
AXIS_CASES.push(
  ...Object.entries(X_LABEL_KINDS).flatMap(([kind, label]) =>
    [
      { width: 340, n: 38 },
      { width: 194, n: 5 },
    ].map(({ width, n }) => ({
      width,
      kind,
      xLabels: Array.from({ length: n }, (_, i) => label(i)),
    }))
  )
);

test("x 軸の目盛りは最新の年から等間隔に間引き、縦書き 1 本分(約 16px)より詰めず、間引きすぎない", () => {
  let thinned = 0;
  let unrounded = 0;
  for (const { width, kind, xLabels } of AXIS_CASES) {
    const where = `幅 ${width} の${kind} ${xLabels.length} 個`;
    const { fontSize, band, ticks } = xAxisOf(xLabels, width);
    const kept = ticks.map((t) => xLabels.indexOf(t.textContent ?? ""));
    // 最新の年は必ず出す。目盛りが 1 つだけになる(間隔を測れない)まで間引かない
    assert.equal(kept.at(-1), xLabels.length - 1, `${where}: 最新の年が無い`);
    assert.ok(kept.length >= 2, `${where}: 目盛りが ${kept.length} 個`);
    const step = kept[1] - kept[0];
    for (let i = 1; i < kept.length; i++) {
      assert.equal(kept[i] - kept[i - 1], step, `${where}: 間隔が揃わない`);
    }
    if (step > 1) thinned++;
    if (!Number.isInteger(band)) unrounded++;
    const need = (16 * fontSize) / 13;
    assert.ok(
      step * band >= need,
      `${where}: 目盛りの間隔 ${(step * band).toFixed(1)}px が ${need.toFixed(1)}px より狭い`
    );
    // 1 つ少なく間引けば足りるなら、間引きすぎ
    assert.ok(
      step === 1 || (step - 1) * band < need,
      `${where}: ${step} つおきは間引きすぎ(帯 ${band.toFixed(1)}px)`
    );
  }
  // 間引く図が実際に含まれている(間引きの検査が空回りしない)
  assert.ok(thinned >= 10, `間引いた図は ${thinned} 枚`);
  // 帯を整数に切り捨てない図も含まれている
  assert.ok(unrounded > 0, "帯が整数でない図が無い");
});

test("x 軸の目盛りは、10 個以上か帯の幅に収まらないときだけ縦書きにし、軸ラベルを目盛りの文字の下に置く", () => {
  const seen = {
    rotated: 0,
    horizontal: 0,
    rotatedUnder10: 0,
    nearRotated: 0,
    nearHorizontal: 0,
  };
  for (const { width, kind, xLabels } of AXIS_CASES) {
    const n = xLabels.length;
    const where = `幅 ${width} の${kind} ${n} 個`;
    const { height, fontSize, band, ticks, axisLabel } = xAxisOf(
      xLabels,
      width
    );
    const rotations = ticks.map((t) =>
      /rotate\(-90\)/.test(t.getAttribute("transform") ?? "")
    );
    assert.ok(
      rotations.every((r) => r === rotations[0]),
      `${where}: 縦書きと横書きが混ざる`
    );
    const rotated = rotations[0];
    const widest = Math.max(...xLabels.map((l) => labelWidth(l, fontSize)));
    const message = `最も長い文字 ${widest.toFixed(1)}px、帯 ${band.toFixed(1)}px`;
    if (n >= 10 || widest + 6 > band) {
      assert.ok(rotated, `${where}: 横書き(${message})`);
    } else {
      assert.ok(!rotated, `${where}: 縦書き(${message})`);
    }
    if (rotated) seen.rotated++;
    else seen.horizontal++;
    if (rotated && n < 10) seen.rotatedUnder10++;
    // 境目(文字の幅 + 6)の手前 3px と先 3px に入る図。+6 を +3 や +9 に変えると判定が変わる
    if (rotated && n < 10 && band - widest >= 3) seen.nearRotated++;
    if (!rotated && band - widest < 9) seen.nearHorizontal++;
    // 軸ラベル(「年」)の字の上端が、目盛りの文字の下端より下にあり、図の中に収まる。
    // 縦書きの文字は目盛りの位置から下へ伸び、横書きの文字は 1 行分の高さ
    const tickY = originOf(ticks[0]).y;
    const tickBottom = tickY + (rotated ? widest : fontSize);
    const labelY = originOf(axisLabel).y;
    assert.ok(
      labelY - fontSize >= tickBottom,
      `${where}: 軸ラベルの上端 ${labelY - fontSize} が目盛りの文字の下端 ${tickBottom} より上`
    );
    // 和文の字はベースラインより少し下まで描かれるので、0.2 字分を足して比べる(0.2 は見積もり)
    assert.ok(
      labelY + 0.2 * fontSize <= height,
      `${where}: 軸ラベルの下端 ${labelY + 0.2 * fontSize} が図の下端 ${height} の外`
    );
  }
  // 縦書き・横書き・10 個未満で帯に収まらず縦書き・境目の前後の図、のどれも実際に含まれている
  assert.ok(seen.rotated > 0 && seen.horizontal > 0, JSON.stringify(seen));
  assert.ok(seen.rotatedUnder10 > 0, JSON.stringify(seen));
  assert.ok(
    seen.nearRotated > 0 && seen.nearHorizontal > 0,
    JSON.stringify(seen)
  );
});

/**
 * 目盛りの数字の字の幅(文字の大きさに対する比)。図の svg には Plot が
 * font-family="system-ui, sans-serif" を付けるので、字は見る人の環境で変わる。手元で測れた
 * 字のうち、負の値の図で目盛りの文字がいちばん大きく欠けた Verdana の値(2026-12-03 に
 * macOS の Chromium の canvas の measureText で測った。数字はどれも同じ幅)
 */
const WIDE_DIGIT_FONT: Record<string, number> = {
  digit: 0.636,
  "−": 0.818,
  ",": 0.364,
  ".": 0.364,
};

test("縦軸の目盛りの数字は、字の幅の広い字(Verdana)でも、負の値や桁の多い値で図の左端から切れない", () => {
  const cases: Record<string, number[]> = {
    "負の 8 桁": [-12345678, -45678901, -87654321],
    "負の 7 桁": [-1234567, -4567890, -8765432],
    "負の 3 桁": [-120, -450, -980],
    負の小数: [-0.12, -0.55, -0.98],
    "正負の 6 桁": [-345678, 0, 456789],
    "正の 8 桁": [12345678, 45678901, 87654321],
    // カンマの幅の誤差は 3 桁ごとに積み上がる
    "負の 10 桁": [-1234567890, -8765432100],
    "正の 10 桁": [1234567890, 8765432100],
    "負の 13 桁": [-1234567890123, -8765432101234],
    "正の 13 桁": [1234567890123, 8765432101234],
  };
  let negatives = 0;
  for (const [kind, values] of Object.entries(cases)) {
    for (const width of [340, 480, 640, 950]) {
      const where = `幅 ${width} の${kind}`;
      const html = renderLineChartSvg({
        header: ["年", "値"],
        rows: values.map((v, i) => [`令和${i + 1}年`, String(v)]),
        xColumn: "年",
        yColumns: ["値"],
        width,
      });
      const { document } = parseHTML(`<body>${html}</body>`);
      const svg = document.querySelector("svg")!;
      const fontSize = Number(
        /font-size:\s*([\d.]+)px/.exec(svg.getAttribute("style") ?? "")![1]
      );
      // 縦軸の目盛りの文字は、右端を揃えて(text-anchor="end")目盛りの左に置かれる
      const ticks = [
        ...svg.querySelectorAll('g[text-anchor="end"][font-variant] text'),
      ];
      assert.ok(
        ticks.length >= 2,
        `${where}: 目盛りの文字が ${ticks.length} 個`
      );
      for (const t of ticks) {
        const label = t.textContent ?? "";
        if (label.includes("−")) negatives++;
        const ems = [...label].reduce(
          (w, ch) => w + (WIDE_DIGIT_FONT[ch] ?? WIDE_DIGIT_FONT.digit),
          0
        );
        const left = originOf(t).x - ems * fontSize;
        assert.ok(
          left >= 0,
          `${where}: ${label} の左端が ${left.toFixed(1)}px(図の外)`
        );
      }
    }
  }
  // 負号の付いた目盛りを実際に測っている(Plot の負号が変わると、上の検査が空回りする)
  assert.ok(negatives >= 20, `負号の付いた目盛りは ${negatives} 個`);
});

/** 凡例の見本を並べた要素(Plot の凡例と同じく、クラス名が -swatch で終わる span に svg と系列名) */
function swatchesOf(names: string[], className = "plot-swatch"): Element {
  const { document } = parseHTML(
    `<div>${names.map((n) => `<span class="${className}"><svg></svg>${n}</span>`).join("")}</div>`
  );
  return document.querySelector("div")!;
}

test("凡例の見本の数が系列の数と合わない・見本が読めないときは、線の無い凡例を出さずに止める", () => {
  const styles = (n: number) => ({
    colors: Array.from({ length: n }, () => OKINAWA_COLOR),
    dashes: Array.from({ length: n }, () => null),
  });
  // 合っていれば止めずに線を引く(下の throws が別の理由で投げていないことの確かめ)
  const ok = swatchesOf(["a", "b"]);
  addLegendLines(ok, ["a", "b"], styles(2));
  assert.equal(ok.querySelectorAll("svg > line").length, 2);
  // 見本が足りない・多すぎる・見つからない(Plot の凡例のクラス名が変わったとき)
  assert.throws(
    () => addLegendLines(swatchesOf(["a"]), ["a", "b"], styles(2)),
    /凡例の見本が 1 個\(系列は 2 本\)/
  );
  assert.throws(
    () => addLegendLines(swatchesOf(["a", "b"]), ["a"], styles(1)),
    /凡例の見本が 2 個\(系列は 1 本\)/
  );
  assert.throws(
    () => addLegendLines(swatchesOf(["a"], "plot-item"), ["a"], styles(1)),
    /凡例の見本が 0 個\(系列は 1 本\)/
  );
  // 見本の名前が系列に無い・見本に svg が無い
  assert.throws(
    () => addLegendLines(swatchesOf(["x"]), ["a"], styles(1)),
    /凡例の見本が読めません: x/
  );
  const noSvg = swatchesOf(["a"]);
  noSvg.querySelector("svg")!.remove();
  assert.throws(
    () => addLegendLines(noSvg, ["a"], styles(1)),
    /凡例の見本が読めません: a/
  );
});

/** 点の形の path の x の広がり(中心から左右の端までの長さ)。d3 の記号が使う M・L・A・h・v・Z だけを読む */
function halfWidthOfSymbol(d: string): number {
  let x = 0;
  let max = 0;
  for (const [, cmd, args] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = args
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (cmd === "M" || cmd === "L") x = n[0];
    else if (cmd === "A") x = n[5];
    else if (cmd === "h") x += n[0];
    else if (cmd !== "v" && cmd !== "Z") throw new Error(`読めない path: ${d}`);
    max = Math.max(max, Math.abs(x));
  }
  return max;
}

test("凡例の見本の線は見本の枠に収まり、どの点の形でも左右に 6px 以上見える", () => {
  // 1 つの地域に 6 本(6 つの形がすべて出て、2 本目からは破線)と、沖縄 3 本・全国 3 本
  const charts = [
    ["a_沖縄", "b_沖縄", "c_沖縄", "d_沖縄", "e_沖縄", "f_沖縄"],
    [
      "受給者数_沖縄",
      "全部支給_沖縄",
      "一部支給_沖縄",
      "受給者数_全国",
      "全部支給_全国",
      "一部支給_全国",
    ],
  ];
  const symbols = new Set<string>();
  for (const yColumns of charts) {
    const html = renderLineChartSvg({
      header: ["年", ...yColumns],
      rows: [
        ["2020", ...yColumns.map(() => "1")],
        ["2021", ...yColumns.map(() => "2")],
      ],
      xColumn: "年",
      yColumns,
    });
    const { document } = parseHTML(`<body>${html}</body>`);
    const swatches = [...document.querySelectorAll("[class$='-swatch']")];
    assert.equal(swatches.length, yColumns.length);
    for (const swatch of swatches) {
      const where = `${swatch.textContent} の見本`;
      const svg = swatch.querySelector("svg")!;
      const width = Number(svg.getAttribute("width"));
      const height = Number(svg.getAttribute("height"));
      const viewBox = (svg.getAttribute("viewBox") ?? "")
        .split(/[\s,]+/)
        .map(Number);
      assert.ok(
        width > 0 && height > 0,
        `${where}: 幅 ${width}・高さ ${height}`
      );
      assert.equal(viewBox.length, 4, `${where}: viewBox が無い`);
      const [vbX, vbY, vbWidth, vbHeight] = viewBox;
      // 既定の preserveAspectRatio(xMidYMid meet)では、幅と高さの比の小さい方で縮む
      const scale = Math.min(width / vbWidth, height / vbHeight);
      const line = svg.querySelector("line")!;
      const x1 = Number(line.getAttribute("x1"));
      const x2 = Number(line.getAttribute("x2"));
      const cap = Number(line.getAttribute("stroke-width")) / 2;
      // 線は y = 0(点の形の中心)を通る横線で、丸い端まで含めて枠に収まる
      assert.equal(Number(line.getAttribute("y1") ?? 0), 0, where);
      assert.equal(Number(line.getAttribute("y2") ?? 0), 0, where);
      assert.ok(
        x1 - cap >= vbX,
        `${where}: 線の左端 ${x1 - cap} が枠 ${vbX} の外`
      );
      assert.ok(
        x2 + cap <= vbX + vbWidth,
        `${where}: 線の右端 ${x2 + cap} が枠 ${vbX + vbWidth} の外`
      );
      assert.ok(
        vbY <= -cap && cap <= vbY + vbHeight,
        `${where}: 線の太さ(y = ±${cap})が枠の縦 ${vbY}〜${vbY + vbHeight} の外`
      );
      // 点の形の外に出ている線の長さ(画面の px)。形の最も広い所(★は ±7.16)の外で測るので、
      // 線の高さでの形の幅で測るより短く出る(★で 6.4px と 8.1px)。6px はこの測り方での
      // いまの最小(★)を切り捨てた値で、見え方から決めた値ではない
      const half = halfWidthOfSymbol(
        svg.querySelector("path")!.getAttribute("d")!
      );
      symbols.add(half.toFixed(2));
      const left = (-half - x1) * scale;
      const right = (x2 - half) * scale;
      assert.ok(left >= 6, `${where}: 左に見える線が ${left.toFixed(2)}px`);
      assert.ok(right >= 6, `${where}: 右に見える線が ${right.toFixed(2)}px`);
    }
  }
  // 6 つの形をすべて見た
  assert.equal(symbols.size, 6, [...symbols].join(","));
});

/** 線 [x1, x2] に破線の模様を描いたときの、線の部分(丸い端を含む)の区間。模様の始まりは x1 - offset */
function dashSegments(
  x1: number,
  x2: number,
  pattern: number[],
  offset: number,
  cap: number
): Array<[number, number]> {
  const p = pattern.length % 2 === 1 ? [...pattern, ...pattern] : pattern;
  const period = p.reduce((a, b) => a + b, 0);
  const segments: Array<[number, number]> = [];
  let pos = x1 - (offset % period) - period;
  while (pos < x2) {
    for (let k = 0; k < p.length; k++) {
      const a = Math.max(pos, x1);
      const b = Math.min(pos + p[k], x2);
      // 線の端にちょうど乗る線の部分は、描くかが描画系しだいなので数えない(数えないと、
      // 外側の端から最初の線までが隙間に入らず、隙間を少なめに見積もる)
      const inside = a < b || (p[k] === 0 && x1 < pos && pos < x2);
      if (k % 2 === 0 && inside) segments.push([a - cap, b + cap]);
      pos += p[k];
    }
  }
  return segments;
}

/**
 * [outer, inner] の中で、outer の側から見て最初の線の部分より内側にある、線の無い長さ。
 * 線の外側の端の手前の空きは、線が短く見えるだけで破線には見えないので数えない。最後の
 * 線の部分と形(inner)の間の空きは数える(実線の見本は形に接するので、そこも実線との違いになる)
 */
function innerGap(
  segments: Array<[number, number]>,
  outer: number,
  inner: number
): number {
  const clipped = segments
    .map(([a, b]): [number, number] => [Math.max(a, outer), Math.min(b, inner)])
    .filter(([a, b]) => a < b)
    .sort((s, t) => s[0] - t[0]);
  if (clipped.length === 0) return 0;
  let covered = 0;
  let end = clipped[0][0];
  for (const [a, b] of clipped) {
    if (b > end) {
      covered += b - Math.max(a, end);
      end = b;
    }
  }
  return inner - clipped[0][0] - covered;
}

test("破線の見本は、どの点の形でも形の左右に隙間が見え、形に接する実線と見分けられる", () => {
  // 1 つの地域に 6 本で、2 本目から 5 つの破線の模様がすべて出る
  const yColumns = ["a_沖縄", "b_沖縄", "c_沖縄", "d_沖縄", "e_沖縄", "f_沖縄"];
  const html = renderLineChartSvg({
    header: ["年", ...yColumns],
    rows: [
      ["2020", ...yColumns.map(() => "1")],
      ["2021", ...yColumns.map(() => "2")],
    ],
    xColumn: "年",
    yColumns,
  });
  const { document } = parseHTML(`<body>${html}</body>`);
  const svgs = [...document.querySelectorAll("[class$='-swatch'] svg")];
  const halves = svgs.map((svg) =>
    halfWidthOfSymbol(svg.querySelector("path")!.getAttribute("d")!)
  );
  assert.equal(new Set(halves.map((h) => h.toFixed(2))).size, 6);
  const patterns = new Set<string>();
  for (const svg of svgs) {
    const line = svg.querySelector("line")!;
    const dash = line.getAttribute("stroke-dasharray");
    if (dash === null) continue;
    patterns.add(dash);
    const where = `模様 ${dash} の見本`;
    const offset = Number(line.getAttribute("stroke-dashoffset") ?? 0);
    assert.ok(Number.isFinite(offset), `${where}: ずらす量 ${offset}`);
    const viewBox = svg
      .getAttribute("viewBox")!
      .split(/[\s,]+/)
      .map(Number);
    const scale = Math.min(
      Number(svg.getAttribute("width")) / viewBox[2],
      Number(svg.getAttribute("height")) / viewBox[3]
    );
    const x1 = Number(line.getAttribute("x1"));
    const x2 = Number(line.getAttribute("x2"));
    const cap = Number(line.getAttribute("stroke-width")) / 2;
    const segments = dashSegments(
      x1,
      x2,
      dash.split(",").map(Number),
      offset,
      cap
    );
    const mirrored = segments.map(([a, b]): [number, number] => [-b, -a]);
    // ずらす量は模様だけで決まるので、どの模様も 6 つの形のすべてと組み合わせて見る(図に
    // 出ない組み合わせも含む)。1.8px はいまの最小(6,4・2,4・12,4,2,4 の 1.875px)を
    // 切り捨てた値で、見え方から決めた値ではない。ずらさないと、どの模様も形によって 1.8px を下回る(6,4・12,4,2,4・16,5 は 0 になる)
    for (const half of halves) {
      const left = innerGap(segments, x1 - cap, -half) * scale;
      const right = innerGap(mirrored, -(x2 + cap), -half) * scale;
      const shape = `${where}・幅 ±${half.toFixed(2)} の形`;
      assert.ok(left >= 1.8, `${shape}: 左の隙間 ${left.toFixed(2)}px`);
      assert.ok(right >= 1.8, `${shape}: 右の隙間 ${right.toFixed(2)}px`);
    }
  }
  assert.equal(patterns.size, 5, [...patterns].join(" / "));
});

test("図の破線は、丸い端で縮んだ後の見た目の隙間がどれも 2 以上ある", () => {
  // 隙間が 1 だと、等倍の画面では隙間の画素が透けきらず、実線に近く見える
  const yColumns = ["a_沖縄", "b_沖縄", "c_沖縄", "d_沖縄", "e_沖縄", "f_沖縄"];
  const html = renderLineChartSvg({
    header: ["年", ...yColumns],
    rows: [
      ["2020", ...yColumns.map(() => "1")],
      ["2021", ...yColumns.map(() => "2")],
    ],
    xColumn: "年",
    yColumns,
  });
  const { document } = parseHTML(`<body>${html}</body>`);
  const lines = [...document.querySelectorAll("g[stroke-dasharray]")];
  assert.equal(lines.length, 5);
  for (const g of lines) {
    const dash = g.getAttribute("stroke-dasharray")!;
    const width = Number(g.getAttribute("stroke-width"));
    assert.equal(g.getAttribute("stroke-linecap"), "round", dash);
    assert.ok(width > 0, `${dash}: 線の幅 ${width}`);
    const pattern = dash.split(",").map(Number);
    const p = pattern.length % 2 === 1 ? [...pattern, ...pattern] : pattern;
    // 丸い端は線の部分の両端に幅の半分ずつ出るので、見た目の隙間は幅の分だけ短い
    for (let k = 1; k < p.length; k += 2) {
      assert.ok(p[k] - width >= 2, `${dash}: 見た目の隙間 ${p[k] - width}`);
    }
  }
});

test("図の版は、幅 950(あれば)・640/680・480・340 の順に、版ごとの名前で 1 つずつ並ぶ", () => {
  const versions = (html: string) => {
    const { document } = parseHTML(`<!doctype html><body>${html}</body>`);
    const root = document.querySelector(".chart-switch")!;
    return {
      hasFull: root.classList.contains("has-full"),
      children: [...root.children].map(
        (c) => `${c.className}:${c.textContent}`
      ),
    };
  };
  assert.deepEqual(
    versions(
      responsiveChartHtml({ wide: "w", mid: "m", narrow: "n", full: "f" })
    ),
    {
      hasFull: true,
      children: [
        "chart-full:f",
        "chart-wide:w",
        "chart-mid:m",
        "chart-narrow:n",
      ],
    }
  );
  assert.deepEqual(
    versions(responsiveChartHtml({ wide: "w", mid: "m", narrow: "n" })),
    {
      hasFull: false,
      children: ["chart-wide:w", "chart-mid:m", "chart-narrow:n"],
    }
  );
});
