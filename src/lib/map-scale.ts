/**
 * 0 を 1 つの段にし、0 より大きい値を決めた区切りで分ける塗り分け。meta.json の map.breaks を持つ
 * データセットだけが使い、平面の地図(map.ts)・/explore/・トップの地図の章(explore-scene.ts)が同じ段で塗って、
 * 地図どうしで色の意味をそろえる
 */
import type { DatasetMeta } from "../../data/schema/dataset-meta";

export interface ZeroScale {
  /** 凡例の文字(0 の段から大きい順。単位つき) */
  labels: string[];
  /** 値が入る段の番号(0 が 0 の段) */
  indexOf: (v: number) => number;
}

/** column の塗り分け。cells は市町村の行の CSV のセル(空欄を含んでよい) */
export function zeroScaleOf(
  meta: DatasetMeta,
  column: string,
  cells: string[]
): ZeroScale | undefined {
  const breaks = meta.map?.column === column ? meta.map.breaks : undefined;
  if (!breaks) return undefined;
  const unit =
    meta.files
      .find((f) => f.format === "csv")
      ?.columns.find((c) => c.name === column)?.unit ?? "";
  const filled = cells.filter((c) => c !== "");
  if (filled.some((c) => !(Number(c) >= 0))) {
    throw new Error(
      `${meta.id}: map.breaks は 0 以上の値の列にだけ使えます(${column})`
    );
  }
  const max = filled.reduce((a, b) => (Number(b) > Number(a) ? b : a), "0");
  const u = (v: number | string) => `${v}${unit}`;
  const last = breaks.length - 1;
  return {
    labels: [
      u(0),
      `${u(breaks[0])}未満(${u(0)}を除く)`,
      ...breaks.slice(1).map((b, i) => `${u(breaks[i])}以上 ${u(b)}未満`),
      // いちばん上の段に入る値が無い年に「1%以上(最大0.68%)」と書かない
      Number(max) >= breaks[last]
        ? `${u(breaks[last])}以上(最大${u(max)})`
        : `${u(breaks[last])}以上`,
    ],
    indexOf: (v) => (v === 0 ? 0 : 1 + breaks.filter((b) => v >= b).length),
  };
}
