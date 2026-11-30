/**
 * 立体地図のページ(/explore/)のデータ。市町村の形(km の平面座標)と、指標ごとの値・色・表の行を
 * ビルド時に作る。ページはこれを JSON で埋め、explore-client.ts が WebGL で描く(ADR 0009)。
 */
import fs from "node:fs";
import path from "node:path";
import { getDataset, getDatasetRows } from "./datasets";
import { areaHrefByName } from "./areas";
import { INDICATORS } from "./indicators";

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
      if (column.type === "string") return [];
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
        legend: BLUES5.map((color, k) => ({
          color,
          label: `${fmt(min + step * k)}〜${fmt(min + step * (k + 1))}`,
        })),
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
