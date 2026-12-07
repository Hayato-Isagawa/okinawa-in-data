/**
 * 市町村の隣接。境界データ(src/data/geo/okinawa-municipalities.geojson)で
 * 頂点を 1 つでも共有する市町村どうしを隣接とみなす。境界データは topojson の
 * 共有の弧から作られているので、接する市町村の境界の頂点は座標まで一致する。
 * 海を隔てた市町村(島)は隣接を持たない。
 */
import fs from "node:fs";
import path from "node:path";

type Position = [number, number];
interface Feature {
  properties: { name: string; code: string };
  geometry:
    | { type: "Polygon"; coordinates: Position[][] }
    | { type: "MultiPolygon"; coordinates: Position[][][] };
}

let cache: {
  pairs: Array<[string, string]>;
  byName: Map<string, string[]>;
} | null = null;

function build() {
  if (cache) return cache;
  const geo = JSON.parse(
    fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/data/geo/okinawa-municipalities.geojson"
      ),
      "utf-8"
    )
  ) as { features: Feature[] };

  const features = [...geo.features].sort((a, b) =>
    a.properties.code.localeCompare(b.properties.code)
  );
  const vertices = features.map((f) => {
    const polygons =
      f.geometry.type === "Polygon"
        ? [f.geometry.coordinates]
        : f.geometry.coordinates;
    return new Set(polygons.flat(2).map(([x, y]) => `${x},${y}`));
  });

  const pairs: Array<[string, string]> = [];
  const byName = new Map(
    features.map((f) => [f.properties.name, [] as string[]])
  );
  for (let i = 0; i < features.length; i++) {
    for (let j = i + 1; j < features.length; j++) {
      if (![...vertices[i]].some((v) => vertices[j].has(v))) continue;
      const a = features[i].properties.name;
      const b = features[j].properties.name;
      pairs.push([a, b]);
      byName.get(a)!.push(b);
      byName.get(b)!.push(a);
    }
  }
  cache = { pairs, byName };
  return cache;
}

/** 隣接する市町村の組(団体コードの順) */
export function neighborPairs(): Array<[string, string]> {
  return build().pairs.map(([a, b]) => [a, b]);
}

/** 隣接する市町村の名前(団体コードの順)。島の市町村は空 */
export function neighborsOf(name: string): string[] {
  const list = build().byName.get(name);
  if (!list) throw new Error(`境界データに存在しない市町村名: ${name}`);
  return [...list];
}
