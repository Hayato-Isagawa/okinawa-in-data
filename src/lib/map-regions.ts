/**
 * 地図の章の表示範囲と、パネルが横に並ぶ幅。地図の章のパネルのスクリプト(map-chapter-client.ts)が読むので、
 * three に依らない所に置く(three を読むと、立体の地図のスクリプトが届かないときにパネルまで動かなくなる)
 */

/**
 * 地図の章の表示範囲。names の無い「本島」は、ほかの範囲に入らない市町村(沖縄本島と周辺の島)。
 * 「全体」は全部の市町村。範囲の枠は、その範囲の全部の市町村の島から作る
 */
export const REGIONS = {
  main: { label: "本島" },
  sakishima: {
    label: "宮古と八重山",
    names: ["宮古島市", "多良間村", "石垣市", "竹富町", "与那国町"],
  },
  daito: { label: "大東", names: ["南大東村", "北大東村"] },
  all: { label: "全体" },
} as const satisfies Record<
  string,
  { label: string; names?: readonly string[] }
>;
export type Region = keyof typeof REGIONS;

/** 市町村の属する範囲(「全体」以外) */
export function regionOf(name: string): Exclude<Region, "all"> {
  if ((REGIONS.sakishima.names as readonly string[]).includes(name))
    return "sakishima";
  if ((REGIONS.daito.names as readonly string[]).includes(name)) return "daito";
  return "main";
}

/**
 * 同点の市町村(最大・最小が複数)を、いまの範囲にあるものから並べる(「全体」ではそのまま)。札はその先頭の島を指し、
 * 札と読み取り欄の文は先頭の名前に「ほか N 市町村」を付ける。範囲に同点の島があるのに、範囲の外の島を指して札が出ないのを避ける
 */
export function tiesFirstIn(
  names: readonly string[],
  region: Region
): string[] {
  if (region === "all") return [...names];
  return [
    ...names.filter((n) => regionOf(n) === region),
    ...names.filter((n) => regionOf(n) !== region),
  ];
}

/**
 * 地図の章でパネルが画面の左に並ぶ画面: 861px 以上と、560px 以上の横長(横向きのスマートフォン。地図の下にパネルを
 * 置くと、低い画面では地図か操作のどちらかが隠れる)。これ以外は、パネルは地図の下に貼り付く。CSS の同じ条件と揃える
 */
export const SIDE_QUERY =
  "(min-width: 861px), (min-width: 560px) and (min-aspect-ratio: 4/3)";
