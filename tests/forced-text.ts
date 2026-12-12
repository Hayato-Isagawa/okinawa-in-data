import type { Page } from "@playwright/test";

/**
 * 要素の文字の色と、塗り(半透明ならシステムの Canvas の上に重ねた色)との比を返す。`locator.evaluateAll` に渡す。
 * 強制カラーで forced-color-adjust: none を付けた要素は、文字の色が作者の色のまま残るので、文字の色を
 * 塗りに合わせたシステムの色(HighlightText など)にしているかを比で見る
 */
export function textOnFillRatios(els: Element[]) {
  const probe = document.createElement("span");
  probe.style.background = "Canvas";
  document.body.append(probe);
  const canvas = getComputedStyle(probe).backgroundColor;
  probe.remove();
  const parse = (s: string) => {
    const [r, g, b, a = 1] = s.match(/[\d.]+/g)!.map(Number);
    return { r, g, b, a };
  };
  type C = ReturnType<typeof parse>;
  const over = (x: C, y: C): C => ({
    r: x.r * x.a + y.r * (1 - x.a),
    g: x.g * x.a + y.g * (1 - x.a),
    b: x.b * x.a + y.b * (1 - x.a),
    a: 1,
  });
  const lum = (c: C) => {
    const [r, g, b] = [c.r, c.g, c.b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  return els.map((el) => {
    const style = getComputedStyle(el);
    const fill = over(parse(style.backgroundColor), parse(canvas));
    const text = over(parse(style.color), fill);
    const [hi, lo] = [lum(text), lum(fill)].sort((p, q) => q - p);
    return {
      name: (el.textContent ?? "").trim(),
      ratio: (hi + 0.05) / (lo + 0.05),
    };
  });
}

/**
 * ブラウザ自身の Highlight と HighlightText の組の比。強制カラーの色はシステム(利用者)が決めるので、
 * この組が 4.5:1 に届かない環境(CI の Linux の WebKit は 3.77)では、組そのものより上は求められない
 */
export async function systemHighlightRatio(page: Page) {
  await page.evaluate(() => {
    const s = document.createElement("span");
    s.id = "forced-text-probe";
    s.textContent = "x";
    s.style.cssText =
      "forced-color-adjust: none; background: Highlight; color: HighlightText";
    document.body.append(s);
  });
  const probe = page.locator("#forced-text-probe");
  const [{ ratio }] = await probe.evaluateAll(textOnFillRatios);
  await probe.evaluate((s) => s.remove());
  return ratio;
}
