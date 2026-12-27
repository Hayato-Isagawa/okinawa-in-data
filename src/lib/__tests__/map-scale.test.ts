/**
 * 0 の段と決めた区切りで塗る塗り分け(map-scale.ts)のテスト。境目の値・0・欠測が、
 * どの段の色と凡例になるかを、平面の地図(map.ts)の SVG まで通して確かめる。
 * 実在のデータの更新で落ちないよう、meta と値はここに置く
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatasetMeta } from "../../../data/schema/dataset-meta";
import { getAreas } from "../areas";
import { NO_DATA_GRAY, renderOkinawaMunicipalityMapSvg } from "../map";
import { zeroScaleOf } from "../map-scale";

const metaWith = (breaks?: number[]) =>
  ({
    id: "sample",
    map: { column: "率", breaks },
    files: [
      {
        format: "csv",
        columns: [
          { name: "市町村", type: "string" },
          { name: "率", type: "number", unit: "%" },
        ],
      },
    ],
  }) as unknown as DatasetMeta;

const scale = zeroScaleOf(metaWith([0.1, 0.3, 1]), "率", [
  "0.00",
  "0.05",
  "",
  "16.60",
])!;

test("0 は 0 の段に入り、0 より大きければ 0 の段に入らない", () => {
  assert.equal(scale.indexOf(0), 0);
  assert.equal(scale.indexOf(0.01), 1);
});

test("区切りちょうどの値(0.1・0.3・1)は上の段に、直前の値は下の段に入る", () => {
  assert.deepEqual(
    [0.09, 0.1, 0.29, 0.3, 0.99, 1, 30.56].map(scale.indexOf),
    [1, 2, 2, 3, 3, 4, 4]
  );
});

test("凡例は 0 の段から順に並び、最大値は CSV の表記のまま(末尾の 0 を落とさない)", () => {
  assert.deepEqual(scale.labels, [
    "0%",
    "0.1%未満(0%を除く)",
    "0.1%以上 0.3%未満",
    "0.3%以上 1%未満",
    "1%以上(最大16.60%)",
  ]);
  // 最大値がいちばん上の区切りに届かなければ、最大値を書かない(ちょうどなら書く)
  const top = (...cells: string[]) =>
    zeroScaleOf(metaWith([0.1, 0.3, 1]), "率", cells)!.labels.at(-1);
  assert.equal(top("0.00", "0.68", "0.05"), "1%以上");
  assert.equal(top("0.00", "0.00"), "1%以上");
  assert.equal(top("0.00", "1.00"), "1%以上(最大1.00%)");
});

test("区切りの無いデータセットと、地図の列でない列には使わない", () => {
  assert.equal(zeroScaleOf(metaWith(), "率", ["0.1"]), undefined);
  assert.equal(zeroScaleOf(metaWith([0.1, 0.3, 1]), "人数", ["1"]), undefined);
});

test("負の値や数でない値があれば止まる", () => {
  for (const bad of ["-0.1", "不明"]) {
    assert.throws(
      () => zeroScaleOf(metaWith([0.1, 0.3, 1]), "率", ["0", bad]),
      /0 以上の値/
    );
  }
});

test("平面の地図で、0・区切りちょうど・欠測の市町村がそれぞれの段の色になり、欠測は凡例に出る", () => {
  const names = getAreas().map((a) => a.name);
  const cells = new Map(names.map((n) => [n, "0.00"]));
  cells.set("那覇市", "0.10");
  cells.set("浦添市", "0.30");
  cells.set("宜野湾市", "1.00");
  cells.set("糸満市", "0.09");
  cells.set("名護市", "");
  const fills = (all: Map<string, string>) => {
    const values = new Map(
      [...all].filter(([, c]) => c !== "").map(([n, c]) => [n, Number(c)])
    );
    const html = renderOkinawaMunicipalityMapSvg({
      values,
      label: "率(%)",
      scale: zeroScaleOf(metaWith([0.1, 0.3, 1]), "率", [...all.values()]),
    });
    const of = (name: string) =>
      new RegExp(
        `<path[^>]*fill="(#[0-9a-f]{6})"[^>]*><title>${name}[:<]`
      ).exec(html)?.[1];
    return { html, of };
  };
  const { html, of } = fills(cells);
  assert.deepEqual(
    ["石垣市", "糸満市", "那覇市", "浦添市", "宜野湾市", "名護市"].map(of),
    ["#f7fbff", "#c6dbef", "#6baed6", "#2171b5", "#08306b", NO_DATA_GRAY]
  );
  const legend = [
    ...html.matchAll(/background:(#[0-9a-f]{6});[^>]*><\/span>([^<]+)</g),
  ].map(([, color, label]) => [label, color]);
  assert.deepEqual(legend, [
    ["0%", "#f7fbff"],
    ["0.1%未満(0%を除く)", "#c6dbef"],
    ["0.1%以上 0.3%未満", "#6baed6"],
    ["0.3%以上 1%未満", "#2171b5"],
    ["1%以上(最大1.00%)", "#08306b"],
    ["データなし", NO_DATA_GRAY],
  ]);
  // 欠測が無ければ、凡例に「データなし」を出さない
  cells.set("名護市", "0.00");
  assert.doesNotMatch(fills(cells).html, /データなし/);
});
