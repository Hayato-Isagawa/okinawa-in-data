/**
 * 立体の地図のデータ。ビルド時に作る(ADR 0009・0010)。
 * - 立体地図のページ(/explore/): 市町村の形(km の平面座標)と、指標ごとの値・色・表の行。
 *   ページはこれを JSON で埋め、explore-client.ts が WebGL で描く
 * - トップの冒頭(buildHero): 実際の位置と縮尺の投影 1 本で作った島と海底の段。同じオリジンの JSON で配り、
 *   hero-client.ts が描く。JavaScript の前と WebGL が使えないときの絵(hero-poster.ts)も同じデータから作る
 */
import fs from "node:fs";
import path from "node:path";
import { getDataset, getDatasetRows } from "./datasets";
import { areaHrefByName } from "./areas";
import { INDICATORS, type Indicator } from "./indicators";
import { NO_DATA_GRAY, sortRateClasses } from "./map";
import { zeroScaleOf } from "./map-scale";
import { POPULAR_INDICATOR_KEYS } from "../data/popular";

type Pt = [number, number];
type MuniProps = { name: string; code: string };

export interface ExploreIndicator {
  key: string;
  label: string;
  unit: string;
  datasetId: string;
  /** 値を取った CSV の列名 */
  column: string;
  publisher: string;
  draft: boolean;
  legendNote?: string;
  /** 値のある市町村の最大値。柱の高さは 0 を基点に、この値との比で決める */
  max: number;
  values: Record<string, number>;
  display: Record<string, string>;
  colors: Record<string, string>;
  legend: Array<{ label: string; color: string }>;
  /** 表の行。値が欠けている市町村も行として残す(display が null) */
  rows: Array<{ name: string; href: string; display: string | null }>;
}

/** クライアントへ渡す分(表の行と出典はページが HTML に描くので含めない) */
export interface ExploreScene {
  areas: Array<{ name: string; polys: Pt[][] }>;
  frames: Array<{ label: string; rect: [number, number, number, number] }>;
  indicators: Array<
    Pick<
      ExploreIndicator,
      "key" | "unit" | "max" | "values" | "display" | "colors"
    >
  >;
}

/** 島嶼群ごとの表示域と、シーン上の置き場所(km)。本島と大東は map.ts の各パネルと同じ範囲。
 * 先島は枠を小さくするため陸地のぎりぎりまで詰めている(尖閣諸島を描かないのは同じ)。
 * 先島と大東は実際の位置だと本島が豆粒になるので、枠付きで近くへ寄せる。
 * 先島は同じ縮尺だと本島より大きな枠になるので、半分に縮める(柱の高さは縮めない) */
const GROUPS: Array<{
  label: string;
  names?: string[];
  bbox: [number, number, number, number];
  offset: Pt;
  scale: number;
}> = [
  {
    label: "宮古・八重山(縮尺1/2)",
    names: ["宮古島市", "多良間村", "石垣市", "竹富町", "与那国町"],
    bbox: [122.88, 23.98, 125.52, 24.98],
    offset: [21, -84],
    scale: 0.5,
  },
  {
    label: "大東諸島",
    names: ["南大東村", "北大東村"],
    bbox: [131.13, 25.78, 131.35, 25.99],
    offset: [90, -12],
    scale: 1,
  },
  {
    label: "沖縄本島・周辺離島",
    bbox: [126.55, 25.95, 128.45, 27.15],
    offset: [0, 0],
    scale: 1,
  },
];

// map.ts の 5 段階と同じ色
const BLUES5 = ["#f7fbff", "#c6dbef", "#6baed6", "#2171b5", "#08306b"];

const round = (v: number) => Math.round(v * 100) / 100;

function buildAreas(): Pick<ExploreScene, "areas" | "frames"> {
  const fc = JSON.parse(
    fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/data/geo/okinawa-municipalities.geojson"
      ),
      "utf-8"
    )
  ) as GeoJSON.FeatureCollection<
    GeoJSON.Polygon | GeoJSON.MultiPolygon,
    MuniProps
  >;

  const frames: ExploreScene["frames"] = [];
  const projectors = GROUPS.map((g) => {
    const [w, s, e, n] = g.bbox;
    const lon0 = (w + e) / 2;
    const lat0 = (s + n) / 2;
    const kx = Math.cos((lat0 * Math.PI) / 180) * 111.32;
    const ky = 110.57;
    const project = ([lon, lat]: number[]): Pt => [
      round((lon - lon0) * kx * g.scale + g.offset[0]),
      round((lat - lat0) * ky * g.scale + g.offset[1]),
    ];
    if (g.names) {
      const [x0, y0] = project([w, s]);
      const [x1, y1] = project([e, n]);
      frames.push({ label: g.label, rect: [x0, y0, x1, y1] });
    }
    return { g, project };
  });

  const areas = fc.features.map((f) => {
    const name = f.properties.name;
    const { g, project } =
      projectors.find((p) => p.g.names?.includes(name)) ??
      projectors[projectors.length - 1];
    const [w, s, e, n] = g.bbox;
    const rings =
      f.geometry.type === "Polygon"
        ? [f.geometry.coordinates[0]]
        : f.geometry.coordinates.map((p) => p[0]);
    const polys = rings
      // 表示域の外の属島(尖閣諸島・硫黄鳥島・沖大東島)は描かない(map.ts と同じ扱い)
      .filter((ring) => {
        const lon = ring.reduce((sum, c) => sum + c[0], 0) / ring.length;
        const lat = ring.reduce((sum, c) => sum + c[1], 0) / ring.length;
        return lon >= w && lon <= e && lat >= s && lat <= n;
      })
      .map((ring) => ring.map(project));
    return { name, polys };
  });
  return { areas, frames };
}

/** 列の型が文字(階級など)の指標は、高さにできない(/explore/ には入れず、トップの地図の章では色だけで示す) */
const heightless = (column: { type: string }) => column.type === "string";

/** 県内タブの指標のうち、数値の列を持つもの(階級など文字列の列は高さにできない) */
export function buildExplore(): {
  scene: ExploreScene;
  indicators: ExploreIndicator[];
} {
  const { areas, frames } = buildAreas();
  const hrefs = areaHrefByName();
  const indicators = INDICATORS.filter((i) => i.tab === "okinawa").flatMap(
    (i) => {
      const meta = getDataset(i.datasetId);
      const column = meta.files
        .find((f) => f.format === "csv")!
        .columns.find((c) => c.name === i.column)!;
      if (heightless(column)) return [];
      const { header, rows } = getDatasetRows(i.datasetId);
      const colIdx = header.indexOf(i.column);
      const cells = new Map(rows.map((row) => [row[0], row[colIdx]]));
      const values: Record<string, number> = {};
      const display: Record<string, string> = {};
      for (const { name } of areas) {
        const cell = cells.get(name);
        if (cell !== undefined && cell !== "") {
          values[name] = Number(cell);
          // 小数は CSV の表記のまま出す(末尾の 0 を落とさない。データセットのページの表と同じ)。
          // 整数だけ桁区切りを付ける
          display[name] = cell.includes(".")
            ? cell
            : Number(cell).toLocaleString("ja-JP");
        }
      }
      const nums = Object.values(values);
      const min = Math.min(...nums);
      const max = Math.max(...nums);
      const step = (max - min) / 5 || 1;
      const fmt = (v: number) =>
        (Math.round(v * 10) / 10).toLocaleString("ja-JP");
      const colors: Record<string, string> = {};
      for (const [name, v] of Object.entries(values)) {
        colors[name] = BLUES5[Math.min(4, Math.floor((v - min) / step))];
      }
      let legend = BLUES5.map((color, k) => ({
        color,
        label: `${fmt(min + step * k)}〜${fmt(min + step * (k + 1))}`,
      }));
      // 0 の段を持つ塗り分けは、平面の地図(map.ts)と同じ段・色・凡例にする
      const scale = zeroScaleOf(
        meta,
        i.column,
        areas.map((a) => cells.get(a.name) ?? "")
      );
      if (scale) {
        for (const { name } of areas) {
          colors[name] =
            name in values ? BLUES5[scale.indexOf(values[name])] : NO_DATA_GRAY;
        }
        legend = scale.labels.map((label, k) => ({ label, color: BLUES5[k] }));
        if (nums.length < areas.length)
          legend.push({ label: "データなし", color: NO_DATA_GRAY });
      }
      const indicator: ExploreIndicator = {
        key: i.key,
        label: i.label,
        unit: column.unit ?? "",
        datasetId: i.datasetId,
        column: i.column,
        publisher: meta.sources[0].publisher,
        draft: meta.status === "draft",
        legendNote: i.legendNote,
        max,
        values,
        display,
        colors,
        legend,
        // 行は CSV の並びで、CSV に無い市町村は末尾に「データなし」で足す
        rows: [
          ...rows.map((row) => row[0]).filter((name) => hrefs.has(name)),
          ...areas.map((a) => a.name).filter((name) => !cells.has(name)),
        ].map((name) => ({
          name,
          href: hrefs.get(name)!,
          display: display[name] ?? null,
        })),
      };
      return [indicator];
    }
  );

  return {
    indicators,
    scene: {
      areas,
      frames,
      indicators: indicators.map(
        ({ key, unit, max, values, display, colors }) => ({
          key,
          unit,
          max,
          values,
          display,
          colors,
        })
      ),
    },
  };
}

/**
 * 県内の指標を、閲覧の多い順(src/data/popular.ts の POPULAR_INDICATOR_KEYS)に並べる。
 * 並びの一覧が県内の指標の集合と一致しなければビルドを止める(指標を足した・外したのに並びを直し忘れた形)
 */
export function indicatorsByViews<T extends { key: string }>(list: T[]): T[] {
  const okinawa = INDICATORS.filter((i) => i.tab === "okinawa").map(
    (i) => i.key
  );
  const keys: readonly string[] = POPULAR_INDICATOR_KEYS;
  const missing = okinawa.filter((k) => !keys.includes(k));
  const extra = keys.filter((k) => !okinawa.includes(k));
  if (missing.length || extra.length || new Set(keys).size !== keys.length) {
    throw new Error(
      `POPULAR_INDICATOR_KEYS が県内の指標と一致しません(足りない: ${missing.join(",") || "なし"} / 余計: ${extra.join(",") || "なし"} / 重複: ${keys.length - new Set(keys).size})`
    );
  }
  return [...list].sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key));
}

/** トップの冒頭の座標の枠(試作と同じ 1000 × 620)。x は東へ、y は南へ増える */
export const HERO_FRAME = { w: 1000, h: 620 } as const;
/** 投影を合わせる経度・緯度の範囲(西・南・東・北) */
const HERO_BOX = [122.85, 23.85, 131.45, 27.05] as const;
/** 航跡が通る市町村(西から東へ)。最後は北大東島と南大東島の間で終える */
const HERO_TRACK = [
  "与那国町",
  "竹富町",
  "石垣市",
  "多良間村",
  "宮古島市",
  "久米島町",
  "座間味村",
  "那覇市",
  "恩納村",
  "名護市",
  "国頭村",
] as const;
const HERO_TRACK_END = ["北大東村", "南大東村"] as const;

export interface HeroScene {
  frame: { w: number; h: number };
  /** s は市町村の多角形(外周と穴)。a はいちばん大きい島の重心(航跡と札の位置) */
  munis: Array<{ name: string; s: Pt[][][]; a: Pt }>;
  /** 航跡が通る点 */
  way: Pt[];
  /** 海底の段。外の段ほど深い。polys はその深さより浅い範囲(陸を含む) */
  levels: Array<{ depth: number; polys: Pt[][][] }>;
  /** 経緯線(x1, y1, x2, y2) */
  grat: Array<[number, number, number, number]>;
  /** 海底の格子の範囲(x0, y0, x1, y1)。段の多角形のこの線の上の辺は、格子の縁で切れた所 */
  grid: [number, number, number, number];
  /** 境界の無い陸(与論島・沖永良部島・大正島)。柱を立てず、灰色の平らな陸で描く */
  land: Pt[][][];
  /** 県内の指標(閲覧の多い順)。トップの地図の章で、選んだ指標の高さと色にする */
  indicators: Array<
    Pick<
      MapIndicator,
      "key" | "kind" | "unit" | "display" | "t" | "ratio" | "hi" | "lo"
    >
  >;
  indicator: {
    key: string;
    label: string;
    unit: string;
    /** 値 ÷ 最大値(0 基点)。値の無い市町村は含まない */
    ratio: Record<string, number>;
    display: Record<string, string>;
    hi: string[];
    lo: string[];
  };
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** 実際の位置と縮尺の投影(メルカトル)。島と海底に同じ投影を使う */
export function heroProjection(): (c: number[]) => Pt {
  const rad = Math.PI / 180;
  const merc = ([lon, lat]: number[]) => [
    lon * rad,
    Math.log(Math.tan(Math.PI / 4 + (lat * rad) / 2)),
  ];
  const [w, s, e, n] = HERO_BOX;
  const [x0, y0] = merc([w, s]);
  const [x1, y1] = merc([e, n]);
  const pad = 24;
  const k = Math.min(
    (HERO_FRAME.w - pad * 2) / (x1 - x0),
    (HERO_FRAME.h - pad * 2) / (y1 - y0)
  );
  const ox = (HERO_FRAME.w - k * (x1 - x0)) / 2;
  const oy = (HERO_FRAME.h - k * (y1 - y0)) / 2;
  return (c) => {
    const [mx, my] = merc(c);
    return [r1(ox + (mx - x0) * k), r1(oy + (y1 - my) * k)];
  };
}

/** 前の点から min 未満の点を落とす(閉じた点は落とす)。3 点に満たない輪は null */
function thinRing(ring: Pt[], min: number): Pt[] | null {
  const out: Pt[] = [];
  for (const p of ring) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(last[0] - p[0], last[1] - p[1]) >= min) out.push(p);
  }
  const [f, l] = [out[0], out[out.length - 1]];
  if (out.length > 1 && Math.hypot(f[0] - l[0], f[1] - l[1]) < min) out.pop();
  return out.length >= 3 ? out : null;
}

/** 輪の符号付き面積と重心(平面) */
function ringCentroid(ring: Pt[]): { area: number; c: Pt } {
  let a = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < ring.length; i++) {
    const p0 = ring[i];
    const p1 = ring[(i + 1) % ring.length];
    const f = p0[0] * p1[1] - p1[0] * p0[1];
    a += f;
    x += (p0[0] + p1[0]) * f;
    y += (p0[1] + p1[1]) * f;
  }
  return { area: a / 2, c: [r1(x / (3 * a)), r1(y / (3 * a))] };
}

type Polys = number[][][][];

/** 硫黄鳥島(久米島町の多角形のうち、全部の頂点が北緯 27.5 度より北にあるもの)だけを外す(ADR 0010 の決定 4) */
function withoutIotorishima(name: string, polys: Polys): Polys {
  if (name !== "久米島町") return polys;
  const kept = polys.filter((p) => !p[0].every((c) => c[1] > 27.5));
  if (polys.length - kept.length !== 1) {
    throw new Error(
      `久米島町の、北緯 27.5 度より北の多角形が ${polys.length - kept.length} 個あります(硫黄鳥島の 1 個のはず)`
    );
  }
  return kept;
}

/** トップの地図の章の指標(県内の指標の全部。閲覧の多い順) */
export interface MapIndicator {
  key: string;
  label: string;
  unit: string;
  datasetId: string;
  column: string;
  publisher: string;
  draft: boolean;
  legendNote?: string;
  /** num は数値の列(高さと色)、class は文字の階級の列(色だけで示し、高さは付けない) */
  kind: "num" | "class";
  /** 値の表記(数値は CSV のセルの表記、階級は階級名)。値の無い市町村は含まない */
  display: Record<string, string>;
  /** 色の位置(0〜1)。数値は県内の最小〜最大(steps があれば段の位置)、階級は小さい順の並びの位置 */
  t: Record<string, number>;
  /** 高さの比(値 ÷ 最大値)。数値の指標だけ */
  ratio: Record<string, number>;
  /** 凡例: 数値は最小と最大の表記の 2 つ、階級は小さい順の階級名 */
  legend: string[];
  /** 数値を段で塗るとき(meta.json の map.breaks)の、段の凡例。無ければ連続した色 */
  steps?: string[];
  /** 最大(いちばん大きい階級)と最小の市町村 */
  hi: string[];
  lo: string[];
  /** 表の行(描く市町村の全部。値の無い市町村は display が null) */
  rows: Array<{ name: string; href: string; display: string | null }>;
}

function buildMapIndicator(
  i: Indicator,
  names: string[],
  hrefs: Map<string, string>
): MapIndicator {
  const meta = getDataset(i.datasetId);
  const column = meta.files
    .find((f) => f.format === "csv")!
    .columns.find((c) => c.name === i.column)!;
  const { header, rows } = getDatasetRows(i.datasetId);
  const colIdx = header.indexOf(i.column);
  const cells = new Map(
    rows
      .filter((row) => names.includes(row[0]) && row[colIdx] !== "")
      .map((row) => [row[0], row[colIdx]])
  );
  const display: Record<string, string> = {};
  const t: Record<string, number> = {};
  const ratio: Record<string, number> = {};
  let legend: string[];
  let steps: string[] | undefined;
  let rank: (name: string) => number;
  const kind = heightless(column) ? "class" : "num";
  if (kind === "class") {
    const classes = sortRateClasses(cells.values());
    for (const [name, cell] of cells) {
      display[name] = cell;
      t[name] = classes.indexOf(cell) / Math.max(1, classes.length - 1);
    }
    legend = classes;
    rank = (name) => classes.indexOf(cells.get(name)!);
  } else {
    const values = new Map([...cells].map(([n, c]) => [n, Number(c)]));
    const nums = [...values.values()];
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const scale = zeroScaleOf(meta, i.column, [...cells.values()]);
    steps = scale?.labels;
    for (const [name, cell] of cells) {
      const v = values.get(name)!;
      // 小数は CSV の表記のまま(末尾の 0 を落とさない)。整数だけ桁区切りを付ける(buildExplore と同じ)
      display[name] = cell.includes(".") ? cell : v.toLocaleString("ja-JP");
      t[name] = scale
        ? scale.indexOf(v) / (scale.labels.length - 1)
        : max > min
          ? (v - min) / (max - min)
          : 0.5;
      ratio[name] = Math.round((v / max) * 10000) / 10000;
    }
    const nameOf = (v: number) => [...values].find(([, x]) => x === v)![0];
    legend = [display[nameOf(min)], display[nameOf(max)]];
    rank = (name) => values.get(name)!;
  }
  const ranks = [...cells.keys()].map(rank);
  const at = (r: number) => names.filter((n) => cells.has(n) && rank(n) === r);
  return {
    key: i.key,
    label: i.label,
    unit: column.unit ?? "",
    datasetId: i.datasetId,
    column: i.column,
    publisher: meta.sources[0].publisher,
    draft: meta.status === "draft",
    legendNote: i.legendNote,
    kind,
    display,
    t,
    ratio,
    legend,
    steps,
    hi: at(Math.max(...ranks)),
    lo: at(Math.min(...ranks)),
    // 行は CSV の並びで、CSV に値の無い市町村は末尾に「データなし」で足す
    rows: [
      ...rows.map((row) => row[0]).filter((n) => cells.has(n)),
      ...names.filter((n) => !cells.has(n)),
    ].map((name) => ({
      name,
      href: hrefs.get(name)!,
      display: display[name] ?? null,
    })),
  };
}

/** トップの冒頭のデータ。表の行と出典はページが HTML に描く(indicator と indicators を返す) */
export function buildHero(): {
  scene: HeroScene;
  indicator: ExploreIndicator;
  indicators: MapIndicator[];
} {
  const project = heroProjection();
  const fc = JSON.parse(
    fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/data/geo/okinawa-municipalities.geojson"
      ),
      "utf-8"
    )
  ) as GeoJSON.FeatureCollection<
    GeoJSON.Polygon | GeoJSON.MultiPolygon,
    MuniProps
  >;

  const munis = fc.features.map((f) => {
    const name = f.properties.name;
    const raw =
      f.geometry.type === "Polygon"
        ? [f.geometry.coordinates]
        : f.geometry.coordinates;
    // 小さな島(北小島・入砂島など)は 0.5 の間引きで 3 点に満たなくなるので、外周だけは細かい間引きで残す
    // (尖閣諸島も、ほかの島と同じく描く。ADR 0010 の決定 4)
    const s = withoutIotorishima(name, raw)
      .map((poly) => {
        const [outer, ...holes] = poly.map((ring) => ring.map(project));
        const kept = thinRing(outer, 0.5) ?? thinRing(outer, 0.1);
        if (!kept) return [];
        return [
          kept,
          ...holes
            .map((ring) => thinRing(ring, 0.5))
            .filter((r): r is Pt[] => r !== null),
        ];
      })
      .filter((poly) => poly.length > 0);
    const dropped = raw.length - (name === "久米島町" ? 1 : 0) - s.length;
    if (dropped !== 0)
      throw new Error(`${name} の島が ${dropped} 個、点が少なすぎて描けません`);
    const biggest = s
      .map((poly) => ringCentroid(poly[0]))
      .sort((p, q) => Math.abs(q.area) - Math.abs(p.area))[0];
    if (!biggest) throw new Error(`${name} の島が 1 つも残っていません`);
    return { name, s, a: biggest.c };
  });
  if (munis.length !== 41)
    throw new Error(`市町村が ${munis.length} あります(41 のはず)`);

  const anchor = (name: string) => {
    const m = munis.find((x) => x.name === name);
    if (!m) throw new Error(`航跡の市町村 ${name} が境界データにありません`);
    return m.a;
  };
  const [e0, e1] = HERO_TRACK_END.map(anchor);
  const way: Pt[] = [
    ...HERO_TRACK.map(anchor),
    [r1((e0[0] + e1[0]) / 2), r1((e0[1] + e1[1]) / 2)],
  ];

  const bathy = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "src/data/geo/okinawa-bathymetry.json"),
      "utf-8"
    )
  ) as {
    grid: {
      lon: [number, number];
      lat: [number, number];
      stepArcMinutes: number;
    };
    levels: Array<{ depth: number; polygons: Polys }>;
    land: { polygons: Polys };
  };
  const levels = bathy.levels.map(({ depth, polygons }) => ({
    depth,
    polys: polygons
      .map((poly) =>
        poly
          .map((ring) => thinRing(ring.map(project), 0.6))
          .filter((r): r is Pt[] => r !== null)
      )
      .filter((poly) => poly.length > 0),
  }));
  if (levels.some((l, k) => k > 0 && l.depth >= levels[k - 1].depth)) {
    throw new Error("海底の段は深い順に並べてください");
  }
  // 格子の縁: 等深線はセルの角で閉じるので、格子の端のセルの中心から半セル外(scripts/geo/build-bathymetry.mjs の toLonLat)。
  // 段の多角形の点を丸めた後の座標で比べるので、点の最小と最大から取る(縁に触れない段は無い)
  const all = levels.flatMap((l) => l.polys.flat(2));
  const grid: HeroScene["grid"] = [
    Math.min(...all.map((p) => p[0])),
    Math.min(...all.map((p) => p[1])),
    Math.max(...all.map((p) => p[0])),
    Math.max(...all.map((p) => p[1])),
  ];
  const half = bathy.grid.stepArcMinutes / 120;
  const [gx0, gy1] = project([
    bathy.grid.lon[0] - half,
    bathy.grid.lat[0] - half,
  ]);
  const [gx1, gy0] = project([
    bathy.grid.lon[1] + half,
    bathy.grid.lat[1] + half,
  ]);
  if (
    [gx0 - grid[0], gy0 - grid[1], gx1 - grid[2], gy1 - grid[3]].some(
      (d) => Math.abs(d) > 0.2
    )
  ) {
    throw new Error(
      `段の多角形の範囲 ${grid.join(",")} が、格子の範囲 ${[gx0, gy0, gx1, gy1].join(",")} と合いません`
    );
  }
  const land = bathy.land.polygons
    .map((poly) =>
      poly
        .map((ring) => thinRing(ring.map(project), 0.3))
        .filter((r): r is Pt[] => r !== null)
    )
    .filter((poly) => poly.length > 0);
  if (land.length !== bathy.land.polygons.length) {
    throw new Error("境界の無い陸の多角形が、点が少なすぎて描けません");
  }

  const [w, s, e, n] = HERO_BOX;
  const grat: HeroScene["grat"] = [];
  for (let lon = Math.ceil(w); lon <= Math.floor(e); lon++) {
    const [ax, ay] = project([lon, s]);
    const [, by] = project([lon, n]);
    grat.push([ax, ay, ax, by]);
  }
  for (let lat = Math.ceil(s); lat <= Math.floor(n); lat++) {
    const [ax, ay] = project([w, lat]);
    const [bx] = project([e, lat]);
    grat.push([ax, ay, bx, ay]);
  }

  // 冒頭の指標: 閲覧の多い順の先頭の、高さを付けられる指標(buildExplore は数値の列の指標だけを返す)
  const indicator = indicatorsByViews(buildExplore().indicators)[0];
  const ratio: Record<string, number> = {};
  for (const [name, v] of Object.entries(indicator.values)) {
    ratio[name] = Math.round((v / indicator.max) * 10000) / 10000;
  }
  const vals = Object.values(indicator.values);
  const hi = Math.max(...vals);
  const lo = Math.min(...vals);
  const namesOf = (v: number) =>
    munis.map((m) => m.name).filter((name) => indicator.values[name] === v);

  const names = munis.map((m) => m.name);
  const hrefs = areaHrefByName();
  const indicators = indicatorsByViews(
    INDICATORS.filter((i) => i.tab === "okinawa")
  ).map((i) => buildMapIndicator(i, names, hrefs));

  return {
    indicator,
    indicators,
    scene: {
      frame: { w: HERO_FRAME.w, h: HERO_FRAME.h },
      munis,
      way,
      levels,
      grat,
      grid,
      land,
      indicators: indicators.map(
        ({ key, kind, unit, display, t, ratio, hi, lo }) => ({
          key,
          kind,
          unit,
          display,
          t,
          ratio,
          hi,
          lo,
        })
      ),
      indicator: {
        key: indicator.key,
        label: indicator.label,
        unit: indicator.unit,
        ratio,
        display: indicator.display,
        hi: namesOf(hi),
        lo: namesOf(lo),
      },
    },
  };
}
