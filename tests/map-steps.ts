/**
 * 0 の段と決めた区切りで塗る指標(meta.json の map.breaks)の凡例を、画面の文字とデータから確かめる道具。
 * 期待値は meta.json と CSV から作り、src/lib/map-scale.ts は読まない(同じ誤りを写さないため)
 */
import fs from "node:fs";
import path from "node:path";

const dir = (dataset: string) =>
  path.resolve(import.meta.dirname, "../data/datasets", dataset);

/** その列が map.breaks で塗る列なら区切りを、そうでなければ undefined を返す */
export function breaksOf(
  dataset: string,
  column: string
): number[] | undefined {
  const { map } = JSON.parse(
    fs.readFileSync(path.join(dir(dataset), "meta.json"), "utf8")
  ) as { map?: { column: string; breaks?: number[] } };
  return map?.column === column ? map.breaks : undefined;
}

/** 凡例にあるはずの文字(0 の段から順)。max は最大値の、表での表記(いちばん上の段に届かなければ書かない) */
export function expectedSteps(
  [a, b, c]: number[],
  max: string,
  unit: string
): string[] {
  return [
    `0${unit}`,
    `${a}${unit}未満(0${unit}を除く)`,
    `${a}${unit}以上 ${b}${unit}未満`,
    `${b}${unit}以上 ${c}${unit}未満`,
    Number(max) >= c ? `${c}${unit}以上(最大${max}${unit})` : `${c}${unit}以上`,
  ];
}

/** 値が、凡例の何番目の段に書かれた範囲に入るか(凡例の文字を読んで決める) */
export function stepsContaining(labels: string[], value: number): number[] {
  return labels.flatMap((label, i) => {
    const num = (re: RegExp) => {
      const m = re.exec(label);
      return m ? Number(m[1]) : undefined;
    };
    const from = num(/([\d.]+)[^\d.]*以上/);
    const to = num(/([\d.]+)[^\d.]*未満/);
    const hit =
      from === undefined && to === undefined
        ? value === parseFloat(label)
        : (from === undefined ? value > 0 : value >= from) &&
          (to === undefined || value < to);
    return hit ? [i] : [];
  });
}

/**
 * 値を 5 等分した凡例(「4.7〜7.6」)で、値が入りうる段の番号。凡例の文字は丸めてあるので、
 * 境目の近くの値は両隣の 2 つを返す
 */
export function rangesContaining(labels: string[], value: number): number[] {
  const slack = labels.some((l) => l.includes(".")) ? 0.051 : 0.51;
  return labels.flatMap((label, i) => {
    const [from, to] = label
      .split("〜")
      .map((v) => Number(v.replaceAll(",", "")));
    return value >= from - slack && value <= to + slack ? [i] : [];
  });
}
