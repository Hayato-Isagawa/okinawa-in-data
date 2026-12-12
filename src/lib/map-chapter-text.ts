/**
 * トップの地図の章の読み取り欄の文。ビルド時(MapChapter.astro)とスクリプト(map-chapter-client.ts)で同じ文を作る
 */
export interface ReadoutIndicator {
  label: string;
  unit: string;
  kind: "num" | "class";
  /** 値の表記。値の無い市町村は含まない */
  display: Record<string, string>;
  hi: string[];
  lo: string[];
}

/** 市町村の値の表記(単位付き。区分の指標は単位を付けない。値が無ければ「データなし」) */
export function valueText(ind: ReadoutIndicator, name: string): string {
  const v = ind.display[name];
  if (v === undefined) return "データなし";
  return ind.kind === "class" ? v : `${v}${ind.unit}`;
}

const who = (names: string[]) =>
  names.length > 1 ? `${names[0]}ほか${names.length - 1}市町村` : names[0];

/** 未選択のときの文: その指標の最大と最小の市町村と値 */
export function readoutSummary(ind: ReadoutIndicator): string {
  return `${ind.label}は、最大が${who(ind.hi)}(${valueText(ind, ind.hi[0])})、最小が${who(ind.lo)}(${valueText(ind, ind.lo[0])})です。市町村を選ぶと、その値を示します。`;
}
