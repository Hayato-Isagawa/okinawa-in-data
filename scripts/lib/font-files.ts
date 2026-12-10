/**
 * 自サイトから配る書体の名前とファイル(ADR 0011)。subset を作るスクリプトと検査が使う。
 * 書体名は、原本の予約フォント名(IBM Plex は「Plex」、Mona Sans は「Mona」)を含めない。
 */
export const JP_FAMILY = "OkiData Sans JP";
export const NUM_FAMILY = "OkiData Numerals";

/** subset の置き場。global.css から読み、ビルドがファイル名にハッシュを付けて /_astro/ に出す */
export const FONT_DIR = "src/assets/fonts";

/** 大きな数字の書体を当てるクラス(global.css) */
export const DISPLAY_CLASS = "display-en";

export const FONT_FILES = {
  jp: {
    Regular: "okidata-sans-jp-400.woff2",
    Medium: "okidata-sans-jp-500.woff2",
    Bold: "okidata-sans-jp-700.woff2",
  } as Record<string, string>,
  num: "okidata-numerals.woff2",
};

/** 数字の書体に入れる字: ASCII と、数字のまわりで使う記号 */
export function numeralChars(): string[] {
  const ascii = Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) =>
    String.fromCodePoint(0x20 + i)
  );
  return [
    ...ascii,
    "‰",
    "–",
    "—",
    "−",
    "‘",
    "’",
    "“",
    "”",
    "…",
    "·",
    "×",
    "±",
    "°",
  ];
}

/**
 * 数字の書体の検査で見る字: 和文(かな・漢字・全角)と記号の多くは、書体の指定で和文の書体へ落ちる
 * ことを前提にしているので見ない。見るのは ASCII の範囲だけ
 */
export function isNumeralTarget(ch: string): boolean {
  const cp = ch.codePointAt(0)!;
  return cp >= 0x21 && cp <= 0x7e;
}

/**
 * 原本の書体に字形が無く、端末の書体で出ることを受け入れる字。subset を作り直しても入らないので、
 * 検査はこの字を欠けとして数えない(足すときは、原本に無いことを確かめてから)
 * - ⚠(U+26A0): 出典カードの注意書き(SourceCard.astro)。IBM Plex Sans JP に無い
 */
export const JP_FALLBACK_OK = ["⚠"];
