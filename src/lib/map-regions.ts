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

/** 地図の章でパネルが画面の左に並ぶ幅(これより狭いと、パネルは地図の下に流れる) */
export const SIDE_QUERY = "(min-width: 861px)";
