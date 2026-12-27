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

/** 凡例にあるはずの文字(0 の段から順)。max は最大値の、表での表記 */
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
    `${c}${unit}以上(最大${max}${unit})`,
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
