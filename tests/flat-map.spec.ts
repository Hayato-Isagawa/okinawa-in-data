/**
 * 市町村の平面の地図(src/lib/map.ts)の、凡例と塗りの対応。データセットのページと、トップに実行時に入れる
 * `/maps/okinawa-*.svg` の全部を、ビルドした HTML から読む。どの市町村も、CSV の値が入る段の見本の色で
 * 塗っていること、map.breaks を持つデータセットの凡例がその区切りであることを見る
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "./fixtures";
import {
  breaksOf,
  expectedSteps,
  rangesContaining,
  stepsContaining,
} from "./map-steps";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DATA = "data/datasets";

interface Meta {
  spatial: { level: string };
  map?: { column: string };
  files: {
    format: string;
    columns?: { name: string; type: string; unit?: string }[];
  }[];
}
const metaOf = (dataset: string) =>
  JSON.parse(read(`${DATA}/${dataset}/meta.json`)) as Meta;

const pages = fs
  .readdirSync(path.join(ROOT, DATA))
  .filter((id) => fs.existsSync(path.join(ROOT, DATA, id, "meta.json")))
  .filter((id) => metaOf(id).map && metaOf(id).spatial.level === "市町村")
  .map((id) => ({
    file: `dist/datasets/${id}/index.html`,
    dataset: id,
    column: metaOf(id).map!.column,
  }));
// トップの地図の章の表が、指標の key とデータセット・列の対応を持つ
const fragments = [
  ...read("dist/index.html").matchAll(
    /<table id="map-([^"]+)-values"[^>]*data-dataset="([^"]+)"[^>]*data-column="([^"]+)"/g
  ),
].map(([, key, dataset, column]) => ({
  file: `dist/maps/${key}.svg`,
  dataset,
  column,
}));

test("平面の地図は、どの市町村も CSV の値が入る段の見本の色で塗り、map.breaks を持つものはその区切りの凡例を出す", () => {
  expect(fragments.map((f) => path.basename(f.file)).sort()).toEqual(
    fs
      .readdirSync(path.join(ROOT, "dist/maps"))
      .filter((f) => f.startsWith("okinawa-"))
      .sort()
  );
  for (const maps of [pages, fragments]) {
    expect(
      maps.filter((m) => breaksOf(m.dataset, m.column)).length
    ).toBeGreaterThan(0);
    for (const { file, dataset, column } of maps) {
      const html = read(file).replaceAll("<wbr>", "");
      const legend = [
        ...html.matchAll(
          /<span style="display:inline-block;[^"]*background:(#[0-9a-f]{6});[^"]*"><\/span>([^<]+)<\/span>/g
        ),
      ].map(([, color, label]) => ({ color, label }));
      const none = legend.find((l) => l.label === "データなし");
      const steps = legend.filter((l) => l !== none);
      const labels = steps.map((l) => l.label);
      expect(steps.length, file).toBeGreaterThan(1);
      expect(new Set(legend.map((l) => l.color)).size, file).toBe(
        legend.length
      );

      const [header, ...lines] = read(`${DATA}/${dataset}/data.csv`)
        .trim()
        .split("\n")
        .map((line) => line.split(","));
      const col = header.indexOf(column);
      expect(col, `${dataset} の列 ${column}`).toBeGreaterThan(0);
      const cells = new Map(lines.map((l) => [l[0], l[col]]));
      const fills = [
        ...html.matchAll(
          /<path[^>]*fill="(#[0-9a-f]{6})"[^>]*><title>([^<:\n]+)/g
        ),
      ].map(([, color, name]) => ({ color, name }));
      expect(new Set(fills.map((f) => f.name)).size, file).toBe(41);

      const spec = metaOf(dataset)
        .files.find((f) => f.format === "csv")!
        .columns!.find((c) => c.name === column)!;
      const breaks = breaksOf(dataset, column);
      if (breaks) {
        const max = fills
          .map((f) => cells.get(f.name) ?? "")
          .reduce((a, b) => (Number(b) > Number(a) ? b : a), "0");
        expect(labels, file).toEqual(
          expectedSteps(breaks, max, spec.unit ?? "")
        );
        expect(none !== undefined, `${file} のデータなし`).toBe(
          fills.some((f) => !cells.get(f.name))
        );
      }
      for (const { name, color } of fills) {
        const cell = cells.get(name) ?? "";
        const where = `${file}: ${name} ${cell}`;
        if (cell === "") {
          if (none) expect(color, where).toBe(none.color);
          else expect(steps.map((s) => s.color)).not.toContain(color);
          continue;
        }
        const hit =
          spec.type === "string"
            ? [labels.indexOf(cell)]
            : breaks
              ? stepsContaining(labels, Number(cell))
              : rangesContaining(labels, Number(cell));
        expect(
          hit.map((k) => steps[k]?.color),
          where
        ).toContain(color);
      }
    }
  }
});
