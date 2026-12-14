/**
 * トップの地図の章の読み取り欄の文。ビルド時(MapChapter.astro)とスクリプト(map-chapter-client.ts)で同じ文を作る
 */
import { tiesFirstIn, type Region } from "./map-regions";
import { phrases } from "./phrase-breaks";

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

/** 未選択のときの文の後に足す案内(JavaScript が無いときは選べないので、ビルド時は別の要素にして隠す) */
export const READOUT_HINT = "市町村を選ぶと、その値を示します。";

/**
 * 未選択のときの文: その指標の最大と最小の市町村と値。同点のときは、いまの範囲にある市町村の名前を先に挙げる
 * (地図の札と同じ市町村)
 */
export function readoutSummary(ind: ReadoutIndicator, region: Region): string {
  const hi = tiesFirstIn(ind.hi, region);
  const lo = tiesFirstIn(ind.lo, region);
  return `${ind.label}は、最大が${who(hi)}(${valueText(ind, hi[0])})、最小が${who(lo)}(${valueText(ind, lo[0])})です。`;
}

/**
 * 最大と最小の文を、折ってよい組に分ける。文節の切れ目で切るが、括弧の値の前と、市町村名(names)と「ほか N 市町村」の中では
 * 切らない(「渡名喜村」と「(6.5%)です。」、「うるま」と「市」、「浦添市ほか」と「25市町村」が別の行に分かれない)
 */
export function summaryPhrases(text: string, names: string[]): string[] {
  const keep = new Set<number>();
  for (const name of names)
    for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + 1))
      for (let j = i + 1; j < i + name.length; j++) keep.add(j);
  // 「浦添市ほか25市町村」の「ほか」から後も切らない
  for (const m of text.matchAll(/ほか\d+市町村/g))
    for (let j = m.index + 1; j < m.index + m[0].length; j++) keep.add(j);
  const out: string[] = [];
  let at = 0;
  for (const s of phrases(text)) {
    if (out.length && (s.startsWith("(") || keep.has(at)))
      out[out.length - 1] += s;
    else out.push(s);
    at += s.length;
  }
  return out;
}
