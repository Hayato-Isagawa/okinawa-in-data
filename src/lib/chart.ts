/**
 * Observable Plot によるビルド時 SVG 生成(ADR 0001)。
 * linkedom の document を渡してサーバーサイドで描画し、静的 SVG 文字列を返す。
 * クライアントには JS を送らない。
 */
import * as Plot from "@observablehq/plot";
import { parseHTML } from "linkedom";

type PlotOptions = Parameters<typeof Plot.plot>[0];

/** finish は、描いた図(svg か figure)に文字列にする前に手を入れる */
export function renderPlotSvg(
  options: PlotOptions,
  finish?: (element: Element) => void
): string {
  const { document } = parseHTML("<!doctype html><html><body></body></html>");
  const element = Plot.plot({ ...options, document });
  finish?.(element);
  // Plot.plot は svg 単体または figure(svg+凡例)を返す。
  // Plot は <g aria-label="bar"> のように role のない要素へ aria-label を
  // 付与するが、これは ARIA 仕様違反(axe: aria-prohibited-attr)。
  // チャートは ChartFigure 側で role="img"+等価テーブルとして提供するため、
  // <g> と svg ルートの aria-label は除去する(リンク <a> 等には触れない)。
  for (const g of element.querySelectorAll("g[aria-label], svg[aria-label]")) {
    g.removeAttribute("aria-label");
  }
  if (element.hasAttribute("aria-label")) {
    element.removeAttribute("aria-label");
  }
  return element.outerHTML;
}

/**
 * 狭い幅用の図の幅。幅 640・680 の図は 390px の画面で 6px 前後の文字まで縮むので、
 * この幅でもう 1 枚描く
 */
export const NARROW_CHART_WIDTH = 340;

/**
 * 狭い幅用の図の文字の大きさ。320px の画面ではカードの内側が 246px になり、図が 0.72 倍に
 * 縮むので、縮んでも 11px を割らない大きさにする(幅の広い図の 13.2〜14px より大きい)
 */
export const NARROW_FONT_SIZE = 15.5;

/**
 * 幅 640・950 の図の文字の大きさ。幅 640 の図は置き場所 540px まで、幅 950 の図は置き場所
 * 800px まで縮めて使い、どちらも 0.84 倍になるので、縮んでも 11px を割らない大きさにする
 * (13px では 10.95px まで下がった)
 */
export const WIDE_FONT_SIZE = 13.2;

/**
 * 中間の置き場所用の図の幅。置き場所が 414〜539px のとき、幅 340 の図を広げずに出すと右に
 * 最大 199px の空きが残るので、この幅でも描き、置き場所の幅に合わせて出す。480 は、線の図と
 * ランキングが広い幅用の文字(WIDE_FONT_SIZE)を使う最小の幅で、置き場所 414px では 0.86 倍に
 * 縮んで 11.4px になる
 */
export const MID_CHART_WIDTH = 480;

/**
 * 広い置き場所用の図の幅。データセットのページとテーマページでは、1024px 以上の画面で
 * 図の置き場所が 934px(左右の余白 24px)になり、幅 640・680 の図だと右に 250〜300px の空きが
 * 残るので、この幅でも描く(置き場所が図の幅より狭いので、わずかに縮んで出る)
 */
export const FULL_CHART_WIDTH = 950;

/**
 * 幅の違う 3〜4 枚の図を 1 つにまとめる。どれを出すかは global.css の .chart-switch が
 * 置き場所の幅(container query)で決める。外側の role="img" の中に置くので、読み上げは
 * その名前だけになり、何枚あっても二重には読まれない
 */
export function responsiveChartHtml({
  wide,
  mid,
  narrow,
  full,
}: {
  wide: string;
  mid: string;
  narrow: string;
  full?: string;
}): string {
  const rest = `<div class="chart-wide">${wide}</div><div class="chart-mid">${mid}</div><div class="chart-narrow">${narrow}</div>`;
  if (full === undefined) return `<div class="chart-switch">${rest}</div>`;
  return `<div class="chart-switch has-full"><div class="chart-full">${full}</div>${rest}</div>`;
}

/** 折れ線の y 軸の目盛り数の目安(プロット高さ 300px 前後に対する値) */
const Y_TICKS = 8;

/** 沖縄の系列の色(単系列の折れ線・テーマページの棒も同じ色) */
export const OKINAWA_COLOR = "#0e7490";
/** 全国の系列の色(ランキングの全国の基準線と同じ色) */
export const NATIONAL_COLOR = "#b45309";
/**
 * 系列の色。どれも白(カードの背景)とも黒(強制カラーの暗い配色の背景)とも 3:1 以上。
 * 沖縄の系列は何本でも先頭の色、全国の系列は 2 番目の色にする。3 番目からは地域で
 * ない系列の色で、先頭から順に割り当てる(沖縄・全国の色は使わない)
 */
export const SERIES_COLORS = [
  OKINAWA_COLOR,
  NATIONAL_COLOR,
  "#7c3aed",
  "#15803d",
  "#be123c",
  "#64748b",
  "#2563eb",
  "#854d0e",
];
/**
 * 同じ地域の 2 本目から順に使う破線の模様。1 つの地域に系列が上限(SERIES_SYMBOLS の数)
 * まであっても足りる数を置く。線は幅 2 で端が丸いので、見た目は線が 2 長く隙間が 2 短い
 * (順に、破線 8/2・短い破線 4/2・点 2/3・一点鎖線 14/2,4/2・長い破線 18/3)。見た目の隙間は
 * 2 以上にする(1 だと、等倍の画面では隙間の画素が透けきらず、実線に近く見える)
 */
const DASH_PATTERNS = ["6,4", "2,4", "0,5", "12,4,2,4", "16,5"];
/**
 * 凡例の見本で破線の模様を始める位置(stroke-dashoffset)。見本の線は短く、点の形の左右に
 * 見えるのは 7〜10 ほどなので、周期の長い模様は始まりのままだと形の左右がどちらも線の部分になり、
 * 実線と同じに見える。6 つの形のどれでも形の左右に隙間が出る範囲の、中ほどの値にしている
 */
const LEGEND_DASH_OFFSETS: Record<string, number> = {
  "6,4": 4,
  "2,4": 5,
  "0,5": 3.5,
  "12,4,2,4": 11,
  "16,5": 15,
};
/** 系列の点の形。色の違いが分かりにくい人と白黒の印刷のために、色と一緒に変える */
const SERIES_SYMBOLS = [
  "circle",
  "square",
  "triangle",
  "diamond",
  "star",
  "cross",
];

/**
 * 系列名から色と点の形を決める(series と同じ順の配列で返す)。色は地域で決め、
 * 同じ地域の系列どうしは点の形で見分ける。形は図の中で系列ごとに違うものにし、
 * 最初の沖縄の系列は丸、最初の全国の系列は四角にする(沖縄と全国が 1 本ずつの図で、
 * どの図でも同じ形になる)。同じ地域の 2 本目からの系列は破線にし(同じ色の線が
 * 年でつながって 1 本に見えないように)、模様は同じ地域の何本目かで変える。dashes は
 * 破線の模様(stroke-dasharray)で、実線は null
 */
export function seriesStyles(series: string[]): {
  colors: string[];
  symbols: string[];
  dashes: Array<string | null>;
} {
  if (series.length > SERIES_SYMBOLS.length) {
    throw new Error(`系列が多すぎます(${series.length} 本)`);
  }
  const region = (s: string) =>
    s.includes("沖縄") && !s.includes("全国")
      ? "okinawa"
      : s.includes("全国") && !s.includes("沖縄")
        ? "national"
        : null;
  const others = SERIES_COLORS.slice(2);
  let nextColor = 0;
  const colors = series.map((s) =>
    region(s) === "okinawa"
      ? OKINAWA_COLOR
      : region(s) === "national"
        ? NATIONAL_COLOR
        : others[nextColor++]
  );
  const symbolIndexes = new Map<string, number>();
  const firstOkinawa = series.find((s) => region(s) === "okinawa");
  const firstNational = series.find((s) => region(s) === "national");
  if (firstOkinawa !== undefined) symbolIndexes.set(firstOkinawa, 0);
  if (firstNational !== undefined) symbolIndexes.set(firstNational, 1);
  const used = new Set(symbolIndexes.values());
  const rest = SERIES_SYMBOLS.map((_, i) => i).filter((i) => !used.has(i));
  let nextSymbol = 0;
  const seen = { okinawa: 0, national: 0 };
  return {
    colors,
    symbols: series.map(
      (s) => SERIES_SYMBOLS[symbolIndexes.get(s) ?? rest[nextSymbol++]]
    ),
    dashes: series.map((s) => {
      const r = region(s);
      if (r === null) return null;
      const n = seen[r]++;
      return n === 0 ? null : DASH_PATTERNS[n - 1];
    }),
  };
}

/**
 * 汎用の折れ線チャート: x 列(年度など)に対して複数の数値系列を描く。
 * rows は CSV の生文字列行。空欄(欠損)は点を打たない。
 */
export function renderLineChartSvg(params: {
  header: string[];
  rows: string[][];
  xColumn: string;
  yColumns: string[];
  yLabel?: string;
  width?: number;
}): string {
  const { header, rows, xColumn, yColumns, yLabel, width } = params;
  const xIdx = header.indexOf(xColumn);
  if (xIdx === -1) throw new Error(`x 列が見つかりません: ${xColumn}`);

  const points: Array<{ x: string; series: string; y: number }> = [];
  for (const row of rows) {
    for (const yCol of yColumns) {
      const yIdx = header.indexOf(yCol);
      if (yIdx === -1) throw new Error(`y 列が見つかりません: ${yCol}`);
      const raw = row[yIdx];
      if (raw === "" || raw === undefined) continue;
      points.push({ x: row[xIdx], series: yCol, y: Number(raw) });
    }
  }

  const plotWidth = width ?? 640;
  const narrow = plotWidth < 480;
  const fontSize = narrow ? NARROW_FONT_SIZE : WIDE_FONT_SIZE;
  // 13px のときに決めた余白や間隔を、文字の大きさに合わせて広げる倍率
  const em = fontSize / 13;
  const xDomain = [...new Set(rows.map((r) => r[xIdx]))];
  // 縦軸の目盛りの数字が左端で切れないよう、Plot が実際に書く目盛りの文字(小数の桁や
  // 3 桁ごとのカンマも Plot の書式のまま)の幅から左の余白を決める。目盛りの線(6)と
  // 間(3)に、字の幅の見積もりの誤差の分(13px で 4)を足す。狭くて済む図は 56 のまま
  const marginLeft = Math.max(
    56,
    Math.ceil(
      Math.max(
        0,
        ...yTickLabels(points, xDomain, plotWidth).map((label) =>
          estimateNumberWidth(label, fontSize)
        )
      ) +
        4 * em
    ) + 9
  );
  // 和暦ラベルは 1 つ 5〜7 文字あり、10 個を超えると横書きでは隣と重なる。
  // 重なる図(狭い幅では帯の幅に収まらない図も)だけ縦書きにし、その分の下余白と
  // 軸ラベル位置を確保する(幅 640 で 5 ラベル程度の図は横書きで読めるため従来のまま)
  // 帯の幅は隣の目盛りとの間隔(d3 の step)で、Plot の band scale が描く値に合わせる。Plot は
  // 両端に余白(paddingOuter 0.1。帯の間は paddingInner 0.1)を取り、整数の px に切り捨てたときの
  // 余りが 30px 以下なら step を切り捨てる(Plot の autoScaleRound と d3-scale の band)。
  // 分母は d3 と同じ順で足す(n + 0.1 と書くと、浮動小数点の誤差で切り捨ての結果が 1 ずれる入力がある)
  const step = (plotWidth - marginLeft - 20) / (xDomain.length - 0.1 + 0.1 * 2);
  const bandWidth =
    (step - Math.floor(step)) * (xDomain.length - 0.1) <= 30
      ? Math.floor(step)
      : step;
  const widestLabel = Math.max(
    ...xDomain.map((label) => estimateLabelWidth(label, fontSize))
  );
  const rotateTicks = xDomain.length >= 10 || widestLabel + 6 > bandWidth;
  const tickSpace = rotateTicks ? Math.ceil(widestLabel) + 16 : 0;
  // 縦書きの目盛りは 1 本に約 16px(13px のとき)要る。帯がそれより狭い図(狭い幅の長い
  // 経年)は最新の年から数えて間引く
  const tickStep = Math.ceil((16 * em) / bandWidth);
  const xTicks = xDomain.filter(
    (_, i) => (xDomain.length - 1 - i) % tickStep === 0
  );
  // 横書きのままの図でも、Plot 既定の labelOffset(27)では軸ラベル(「調査年」など)が
  // 中央の目盛りラベルと重なる。どちらの図も軸ラベルを目盛りの下へ逃がす
  const labelOffset = rotateTicks ? tickSpace + 20 : Math.round(40 * em);
  const marginBottom = rotateTicks ? tickSpace + 40 : Math.round(44 * em);
  const multi = yColumns.length > 1;
  const styles = seriesStyles(yColumns);
  const dashOf = new Map(yColumns.map((s, i) => [s, styles.dashes[i]]));
  const patterns = [
    ...new Set(styles.dashes.filter((d): d is string => d !== null)),
  ];

  return renderPlotSvg(
    {
      width: plotWidth,
      // 余白でプロット領域が潰れないよう、図全体を余白の増分(上 10 + 下)だけ縦に伸ばす
      height:
        (narrow ? 300 : 370) +
        (rotateTicks ? tickSpace : 14 + marginBottom - 44),
      marginLeft,
      // y 軸の単位ラベル(「↑ 人」など)は Plot 既定の marginTop 20 では最上位の目盛りと重なる
      marginTop: 30,
      marginBottom,
      style: { fontSize: `${fontSize}px`, background: "transparent" },
      // band 軸の既定は辞書順ソート。和暦ラベル(平成/令和混在)が崩れるため行順を明示する
      x: { label: xColumn, type: "band", domain: xDomain },
      // 既定の domain はデータの min/max そのもので、目盛りはその内側にしか立たない
      // (=最上位・最下位の目盛りの外側に線が描かれる)。nice で目盛り値まで domain を広げる。
      // nice と目盛り描画で tick 数が違うと domain 上端と最上位目盛りがずれて同じ問題が残るため、
      // 両方に同じ数を渡して上端・下端の目盛りを domain の端に一致させる
      y: { label: yLabel ?? "", grid: true, nice: Y_TICKS, ticks: Y_TICKS },
      // 凡例は色と点の形をまとめた symbol の凡例 1 つにする(Plot は color と symbol が
      // 同じ列なら、形の見本を色で塗る)。文字の大きさは global.css の .chart-switch で決める
      color: multi ? { domain: yColumns, range: styles.colors } : undefined,
      symbol: multi
        ? { legend: true, domain: yColumns, range: styles.symbols }
        : undefined,
      marks: [
        // labelOffset は scale 側では軸に伝わらないため、軸 mark を明示する
        Plot.axisX({
          labelOffset,
          ticks: xTicks,
          ...(rotateTicks ? { tickRotate: -90 } : {}),
        }),
        Plot.line(points, {
          x: "x",
          y: "y",
          stroke: multi ? "series" : OKINAWA_COLOR,
          strokeWidth: 2,
          className: "draw-line",
          filter: (d: { series: string }) => dashOf.get(d.series) === null,
        }),
        // 破線は線を描く動き(global.css の .draw-line。stroke-dasharray を使う)と両立しないので、
        // 動きなしで出す。模様は mark ごとの指定なので、模様ごとに 1 つ描く
        ...patterns.map((pattern) =>
          Plot.line(points, {
            x: "x",
            y: "y",
            stroke: "series",
            strokeWidth: 2,
            strokeDasharray: pattern,
            filter: (d: { series: string }) => dashOf.get(d.series) === pattern,
          })
        ),
        Plot.dot(points, {
          x: "x",
          y: "y",
          fill: multi ? "series" : OKINAWA_COLOR,
          ...(multi ? { symbol: "series", r: 4 } : { r: 3 }),
        }),
      ],
    },
    multi ? (element) => addLegendLines(element, yColumns, styles) : undefined
  );
}

/**
 * 折れ線の凡例の見本(Plot は点の形だけを描く)を横に広げ、その系列と同じ色・模様の線を
 * 点の形の下に引く。破線の系列がどれかを凡例で分かるようにする
 */
export function addLegendLines(
  element: Element,
  series: string[],
  styles: { colors: string[]; dashes: Array<string | null> }
): void {
  const swatches = [...element.querySelectorAll("[class$='-swatch']")];
  // Plot の凡例の作りが変わって見本が見つからないときに、線の無い凡例を黙って出さない
  if (swatches.length !== series.length) {
    throw new Error(
      `凡例の見本が ${swatches.length} 個(系列は ${series.length} 本)`
    );
  }
  for (const swatch of swatches) {
    const i = series.indexOf(swatch.textContent ?? "");
    const svg = swatch.querySelector("svg");
    if (i === -1 || svg === null) {
      throw new Error(`凡例の見本が読めません: ${swatch.textContent}`);
    }
    svg.setAttribute("width", "30");
    svg.setAttribute("viewBox", "-15 -8 30 16");
    const line = svg.ownerDocument.createElementNS(
      "http://www.w3.org/2000/svg",
      "line"
    );
    line.setAttribute("x1", "-14");
    line.setAttribute("x2", "14");
    line.setAttribute("stroke", styles.colors[i]);
    line.setAttribute("stroke-width", "2");
    // 図の線(Plot.line)と同じ丸い端にする。端の形が違うと、同じ模様の指定でも違って見える
    line.setAttribute("stroke-linecap", "round");
    const dash = styles.dashes[i];
    if (dash !== null) {
      line.setAttribute("stroke-dasharray", dash);
      line.setAttribute("stroke-dashoffset", String(LEGEND_DASH_OFFSETS[dash]));
    }
    svg.insertBefore(line, svg.firstChild);
  }
}

/** 目盛りラベルの幅の見積もり(半角は約 0.62 文字分) */
function estimateLabelWidth(label: string, fontSize: number): number {
  return (
    [...label].reduce((w, ch) => w + (ch.charCodeAt(0) < 128 ? 0.62 : 1), 0) *
    fontSize
  );
}

/**
 * 折れ線の縦軸の目盛りの文字を、本番と同じ y の指定で一度描いて読む。目盛りの値と書式は
 * domain と目盛りの数(Y_TICKS)で決まり、図の高さや余白には左右されない
 */
function yTickLabels(
  points: Array<{ x: string; y: number }>,
  xDomain: string[],
  width: number
): string[] {
  const { document } = parseHTML("<!doctype html><html><body></body></html>");
  const probe = Plot.plot({
    document,
    width,
    marginLeft: 56,
    x: { type: "band", domain: xDomain },
    y: { grid: true, nice: Y_TICKS, ticks: Y_TICKS },
    marks: [Plot.dot(points, { x: "x", y: "y" })],
  });
  return [
    ...probe.querySelectorAll('[aria-label="y-axis tick label"] text'),
  ].map((t) => t.textContent ?? "");
}

/**
 * 目盛りの数字の 1 字の幅(文字の大きさに対する比)。表に無い字(数字)は約 0.62 文字分。
 * Plot が負の値に付ける負号(U+2212)は、数字より幅の広い字がある(Verdana で 0.82 文字分)。
 * カンマは 3 桁ごとに入るので、少なく見積もると桁の多い値で誤差が積み上がる(Verdana で
 * 0.36 文字分。0.3 文字分では 10 桁で欠けた)
 */
const NUMBER_CHAR_WIDTHS: Record<string, number> = {
  "−": 0.84,
  ",": 0.37,
  ".": 0.3,
};

/** 目盛りの数字の幅の見積もり */
function estimateNumberWidth(label: string, fontSize: number): number {
  return (
    [...label].reduce((w, ch) => w + (NUMBER_CHAR_WIDTHS[ch] ?? 0.62), 0) *
    fontSize
  );
}

/** 競技方式の順位: 自分より大きい値の数 + 1(同値は同順位) */
export function competitionRank(
  entries: Array<{ value: number }>,
  value: number
): number {
  return entries.filter((e) => e.value > value).length + 1;
}

/**
 * 与えた値の文字列に現れる小数桁数(複数あれば最大)。
 * 数値に変換すると 40.0 が 40 になり、公表値をそのまま出す表と食い違うため、
 * 原データの文字列から桁数を取り直すのに使う。列内で桁数が混在するデータが
 * あるので(むし歯は都道府県が小数1桁・全国だけ2桁)、原則1値ずつ渡す。
 */
export function decimalsOf(values: string[]): number {
  let max = 0;
  for (const v of values) {
    const m = /\.(\d+)\s*$/.exec(v);
    if (m) max = Math.max(max, m[1].length);
  }
  return max;
}

/** 同じ値の要素が複数あるか(順位に「タイ」を付すかの判定) */
export function isTied(
  entries: Array<{ value: number }>,
  value: number
): boolean {
  return entries.filter((e) => e.value === value).length > 1;
}

/**
 * 横棒ランキング(値の降順)。highlight の行を強調し、referenceValue が
 * あれば基準線(全国値など)を引く。ビルド時 SVG 生成。
 */
export function renderBarRankingSvg(params: {
  /** display は公表値の文字列(表と同じ桁数で値ラベルを出すため。省略時は数値表現) */
  entries: Array<{ name: string; value: number; display?: string }>;
  highlight: string;
  valueLabel: string;
  reference?: { label: string; value: number };
  /** 上位 N + highlight のみ表示(省略はキャプションで明示すること) */
  topN?: number;
  width?: number;
}): string {
  const { entries, highlight, valueLabel, reference, topN, width } = params;
  // 順位は競技方式(自分より大きい値の数+1)。同値は同じ順位になる
  // (FV の読み取り行と同じ数え方。ソート位置だと同値でも別順位に見えてしまう)
  const ranked = [...entries]
    .sort((a, b) => b.value - a.value)
    .map((e) => ({
      ...e,
      label: `${competitionRank(entries, e.value)}位 ${e.name}`,
    }));
  let sorted = ranked;
  if (topN && ranked.length > topN) {
    sorted = ranked.slice(0, topN);
    const hl = ranked.find((e) => e.name === highlight);
    if (hl && !sorted.includes(hl)) sorted = [...sorted, hl];
  }
  // 軸ラベル用の下余白 14px を加算(labelOffset 40 とプロット領域維持のセット。折れ線と同じ幾何)
  const height = sorted.length * (topN ? 24 : 17) + 60 + 14;
  const narrow = width !== undefined && width < 480;
  // 上位 N の図は行の高さが 24px あるので、文字を大きくできる。幅 680 の図は置き場所
  // 540px まで縮めて使う(0.79 倍)ので、14px にして 11px を割らない。幅 950 の図は
  // WIDE_FONT_SIZE、狭い幅の図は NARROW_FONT_SIZE
  const fontSize = !topN
    ? 11.5
    : narrow
      ? NARROW_FONT_SIZE
      : width === undefined
        ? 14
        : WIDE_FONT_SIZE;

  const chartWidth = width ?? 680;
  const marginLeft = topN ? 118 : 84;
  // 棒の右の値の分。文字が 14px 以上の図(幅 680 と狭い幅の上位 N の図)は、値の文字が
  // 長くなるので 54 にする。いちばん長い値の札がそれより広いときは、札の幅の見積もりに
  // 0.5 字(札の左の 4px と、フォントによる幅の違いの分)を足した分まで広げる。広げる幅は
  // 字数で決めるので、広げた版どうしでは右の余白を文字の大きさで割った値がそろい、広げない
  // 版はそれより大きい
  const marginRight = Math.max(
    topN && fontSize >= 14 ? 54 : 44,
    Math.max(
      ...sorted.map(
        (d) => estimateNumberWidth(d.display ?? String(d.value), 1) + 0.5
      )
    ) * fontSize
  );

  // 値の札が基準線をまたぐ行は、札を基準線の右へ出す(棒の右端に置くと、破線が数字に重なる)。
  // 棒の長さと基準線の位置は変えない。横軸の範囲は Plot の既定(0 と、棒・基準線の値)と同じ
  const labelGap = 4;
  const xValues = [0, reference?.value ?? 0, ...sorted.map((d) => d.value)];
  const pxPerValue =
    (chartWidth - marginLeft - marginRight) /
    (Math.max(...xValues) - Math.min(...xValues));
  const crossesReference = (d: { value: number; display?: string }) =>
    reference !== undefined &&
    d.value < reference.value &&
    (reference.value - d.value) * pxPerValue <
      labelGap * 2 +
        estimateNumberWidth(d.display ?? String(d.value), fontSize);

  return renderPlotSvg({
    width: chartWidth,
    height: height + (narrow && topN ? 8 : 0),
    marginLeft,
    marginRight,
    marginBottom: 44 + (narrow && topN ? 8 : 0),
    style: {
      fontSize: `${fontSize}px`,
      background: "transparent",
    },
    x: { label: valueLabel, grid: true },
    y: { label: null, domain: sorted.map((d) => d.label) },
    marks: [
      // Plot 既定の labelOffset(27)では長い軸ラベル(列名)が最終目盛りと重なる。
      // 目盛りの下の行へ逃がす(renderLineChartSvg の横書き分岐と同じ値。狭い幅の図は
      // 文字が大きい分だけ下げる)
      Plot.axisX({ labelOffset: narrow && topN ? 48 : 40 }),
      Plot.barX(sorted, {
        y: "label",
        x: "value",
        fill: (d: { name: string }) =>
          d.name === highlight ? "#0284c7" : "#c9dce4",
      }),
      Plot.text(sorted, {
        y: "label",
        x: (d: { value: number; display?: string }) =>
          crossesReference(d) ? reference!.value : d.value,
        text: (d: { value: number; display?: string }) =>
          d.display ?? String(d.value),
        textAnchor: "start",
        dx: labelGap,
        fill: "#4a6572",
      }),
      ...(reference
        ? [
            Plot.ruleX([reference.value], {
              stroke: "#b45309",
              strokeDasharray: "4,3",
              strokeWidth: 1.5,
            }),
          ]
        : []),
      Plot.ruleX([0]),
    ],
  });
}
