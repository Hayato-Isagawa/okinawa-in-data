import type { APIRoute } from "astro";
// ?raw で CSS をそのまま文字列として取り込む。fs で読むとビルド後の
// バンドル位置を指してしまい、ソースの global.css に届かない。
import css from "../styles/global.css?raw";

/**
 * デザイントークンを機械可読な形で公開する。
 *
 * 値は `src/styles/global.css` から抽出する。ここに数値を書き写すと実装と
 * ずれるため、CSS を唯一の真実として毎ビルド読み直す。
 *
 * ポートフォリオ(hayato-isagawa.work)のデザインハブが、この出力を集めて
 * 横断比較する。別オリジンからは getComputedStyle で測れないため、
 * 各サイトが自分で公開する形にしている。
 *
 * 姉妹サイト(edu-evidence / edu-watch / edu-law)との違い:
 *   - トークンの大半は `:root` にある。`@theme` に置くのは Tailwind の文字の大きさを上書きするもの
 *     (--text-xs。画面の HTML の文字の最小 13px。図と地図の SVG の文字と印刷は含まない)だけで、両方を読む
 *   - ダークモードを持たない。すべて light のみ
 *   - 色以外に、グラデーション・形(角丸 0 と罫線)・余白(4px 刻みと左右の余白)・押せる所の下限・
 *     HTML の文字の最小のトークンがある。影のトークンは持たない
 *   - 左右の余白(--gutter)は広い画面で値が変わる。ここに出すのは :root の既定の値(狭い画面)だけ
 */

/** `--name: value;` を拾う。value 内の `;` は使っていない前提。 */
function parseDeclarations(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    out[m[1]] = m[2].trim().replace(/\s+/g, " ");
  }
  return out;
}

/**
 * コメントを取り除く。日本語コメント中にセレクタと同じ文字列があると、
 * ブロック抽出の正規表現が別の範囲を拾う事故が起きる(姉妹サイトで実際に発生)。
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** 対応する `}` までを取り出す(ネストは想定しない)。 */
function extractBlock(source: string, opener: RegExp): string[] {
  const blocks: string[] = [];
  for (const m of source.matchAll(opener)) {
    const start = source.indexOf("{", m.index ?? 0);
    if (start < 0) continue;
    const end = source.indexOf("}", start);
    if (end < 0) continue;
    blocks.push(source.slice(start + 1, end));
  }
  return blocks;
}

function categorise(name: string): string {
  if (name.startsWith("--color-")) return "color";
  if (name.startsWith("--grad-")) return "gradient";
  if (name === "--radius" || name === "--rule") return "shape";
  if (name.startsWith("--space-") || name === "--gutter") return "spacing";
  if (name === "--target-min") return "size";
  if (name.startsWith("--text-")) return "typography";
  return "other";
}

export const GET: APIRoute = () => {
  const source = stripComments(css);

  const light: Record<string, string> = {};
  for (const block of extractBlock(source, /(^|\})\s*:root\s*\{/g)) {
    Object.assign(light, parseDeclarations(block));
  }
  for (const block of extractBlock(source, /@theme[^{]*\{/g)) {
    Object.assign(light, parseDeclarations(block));
  }

  const tokens: Record<
    string,
    Record<string, { light: string; dark?: string }>
  > = {};
  for (const [name, value] of Object.entries(light)) {
    const cat = categorise(name);
    tokens[cat] ??= {};
    tokens[cat][name] = { light: value };
  }

  const body = {
    $schema: "https://hayato-isagawa.work/schemas/design-tokens-v1.json",
    site: {
      id: "okinawa-in-data",
      name: "データでみる沖縄",
      url: "https://okinawa-in-data.org",
      // edu ファミリーの木の部位体系(根・葉・双葉)には属さない別ブランド。
      brandRole: "独立ブランド(沖縄の海)",
      themeAttribute: "なし(ライトのみ)",
    },
    source: "src/styles/global.css",
    generatedAt: new Date().toISOString(),
    tokens,
  };

  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
