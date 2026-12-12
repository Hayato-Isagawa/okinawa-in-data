/**
 * トップの地の区画(data-ground。2026-12 の PR 3 の「全体の作り」)。
 *
 * 1. main の中の文字を持つ要素は、どれもちょうど 1 つの区画に入っている(区画は入れ子にしない)。フッターも区画を持つ
 * 2. 区画ごとに、文字(4.5:1。大きい文字は 3:1)・本文のリンクの下線(3:1)・フォーカスの線(3:1)・SVG の文字(4.5:1)の色が、
 *    その場の地に対して比を満たす。地は、要素から祖先へたどって最初に不透明になる背景の色(半透明は重ねる)。
 *    冒頭の地図(#hero-stage)の箱と重なる文字は、区画の手前の要素(文字か、その祖先で区画より内側)に地を敷いていること
 *    (canvas の色の上に文字を直に置かない。ADR 0010)
 *
 * 3. 条件つきで出る文字(「検証中」の印と注記。データが検証中のときにだけ出る)は、出す側のソースから形を読んで
 *    ふだん出る場所へ差し込み、2 と同じく比を測る。動きの間だけ出る「飛ばす」ボタンのフォーカスの線も、動きの間に測る
 *
 * axe(a11y.spec.ts)は HTML の文字の比しか落とさず、下線・フォーカスの線・SVG の文字・canvas の上の文字を見ないので、
 * これを別に置く。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { tabKey } from "./keys";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const GROUNDS = ["abyss", "page", "dusk"];

/** ページの中で、色の比を測る部品を用意する */
const install = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    /** CSS の色を 0〜255 の rgb と 0〜1 の不透明度にする(oklch や color() もブラウザに読ませる) */
    const parse = (css: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return { r, g, b, a: a / 255 };
    };
    const over = (
      top: { r: number; g: number; b: number; a: number },
      under: { r: number; g: number; b: number }
    ) => ({
      r: top.r * top.a + under.r * (1 - top.a),
      g: top.g * top.a + under.g * (1 - top.a),
      b: top.b * top.a + under.b * (1 - top.a),
    });
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const f = (v: number) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (
      x: { r: number; g: number; b: number },
      y: { r: number; g: number; b: number }
    ) => {
      const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p);
      return (hi + 0.05) / (lo + 0.05);
    };
    /** 要素の後ろの地。祖先へたどり、半透明の背景は重ねる。どこで不透明になったかも返す */
    const ground = (el: Element) => {
      const layers: { r: number; g: number; b: number; a: number }[] = [];
      let at: Element | null = el;
      let opaqueAt: Element | null = null;
      for (; at; at = at.parentElement) {
        const c = parse(getComputedStyle(at).backgroundColor);
        if (c.a > 0) layers.push(c);
        if (c.a >= 1) {
          opaqueAt = at;
          break;
        }
      }
      let color = { r: 255, g: 255, b: 255 };
      for (const layer of layers.reverse()) color = over(layer, color);
      return { color, opaqueAt };
    };
    (window as unknown as { __g: unknown }).__g = {
      parse,
      over,
      ratio,
      ground,
    };
  });

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("main の中の文字はどれも、ちょうど 1 つの地の区画に入っていて、フッターも区画を持つ", async ({
  page,
}) => {
  await page.goto("/");
  const m = await page.evaluate(() => {
    const grounds = [
      ...document.querySelectorAll<HTMLElement>("[data-ground]"),
    ];
    const nested = grounds
      .filter((g) => g.parentElement?.closest("[data-ground]"))
      .map((g) => g.dataset.ground);
    const outside: string[] = [];
    const walker = document.createTreeWalker(
      document.querySelector("main")!,
      NodeFilter.SHOW_TEXT
    );
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent!.trim()) continue;
      const el = node.parentElement!;
      if (el.closest("script, style, noscript, template")) continue;
      if (!el.closest("[data-ground]"))
        outside.push(node.textContent!.trim().slice(0, 30));
    }
    return {
      values: grounds.map((g) => g.dataset.ground!),
      nested,
      outside,
      footer: document
        .querySelector("body > footer")
        ?.getAttribute("data-ground"),
    };
  });
  expect(m.values.length).toBeGreaterThan(3);
  for (const v of m.values) expect(["abyss", "page", "dusk"]).toContain(v);
  expect(m.nested).toEqual([]);
  expect(m.outside).toEqual([]);
  expect(m.footer).toBe("dusk");
});

/** 区画ごとの文字・下線・SVG の文字の色の比を、いまの位置と状態で測る(install の後に呼ぶ) */
const measure = (page: Page) =>
  page.evaluate((names) => {
    type C = { r: number; g: number; b: number; a: number };
    const g = (
      window as unknown as {
        __g: {
          parse: (s: string) => C;
          over: (t: C, u: { r: number; g: number; b: number }) => C;
          ratio: (x: C, y: C) => number;
          ground: (el: Element) => { color: C; opaqueAt: Element | null };
        };
      }
    ).__g;
    const stage = document
      .getElementById("hero-stage")!
      .getBoundingClientRect();
    const overStage = (r: DOMRect) =>
      r.right > stage.left &&
      r.left < stage.right &&
      r.bottom + scrollY > stage.top + scrollY &&
      r.top < stage.bottom;
    const shown = (el: Element) =>
      el.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      }) &&
      el.getBoundingClientRect().width > 1 &&
      el.getBoundingClientRect().height > 1;
    const bad: string[] = [];
    let text = 0;
    let lines = 0;
    let svgText = 0;
    const regions = [
      ...document.querySelectorAll<HTMLElement>("[data-ground]"),
    ].filter((r) => names.includes(r.dataset.ground!));
    for (const region of regions) {
      const seen = new Set<Element>();
      const walker = document.createTreeWalker(region, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.textContent!.trim()) continue;
        const el = node.parentElement!;
        if (seen.has(el) || el.closest("script, style, noscript, template"))
          continue;
        seen.add(el);
        if (!shown(el)) continue;
        const label = `${region.dataset.ground}: 「${node.textContent!.trim().slice(0, 20)}」`;
        const svg = el.closest("svg");
        const { color: bg, opaqueAt } = g.ground(svg ?? el);
        const style = getComputedStyle(el);
        const fg = g.over(g.parse(svg ? style.fill : style.color), bg);
        const size = parseFloat(style.fontSize);
        const large =
          size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
        const need = svg ? 4.5 : large ? 3 : 4.5;
        const r = g.ratio(fg, bg);
        if (svg) svgText++;
        else text++;
        if (r < need) bad.push(`${label} 文字 ${r.toFixed(2)} < ${need}`);
        // 冒頭の地図の上の文字は、区画より内側の要素に地を敷く
        if (
          region.dataset.ground === "abyss" &&
          overStage(el.getBoundingClientRect()) &&
          (!opaqueAt || opaqueAt === region || !region.contains(opaqueAt))
        )
          bad.push(`${label} 地図の上に地を敷いていない`);
      }
      // 本文・出典のリンクの平常時の下線(ADR 0008)
      for (const a of region.querySelectorAll<HTMLElement>("a")) {
        if (!shown(a)) continue;
        const style = getComputedStyle(a);
        // 下の辺だけの線が下線。四辺に線のあるもの(ボタンの形のリンク)は枠なので見ない
        if (
          style.borderBottomStyle === "none" ||
          parseFloat(style.borderBottomWidth) === 0 ||
          (style.borderTopStyle !== "none" &&
            parseFloat(style.borderTopWidth) > 0)
        )
          continue;
        const { color: bg } = g.ground(a);
        const r = g.ratio(g.over(g.parse(style.borderBottomColor), bg), bg);
        lines++;
        if (r < 3)
          bad.push(
            `${region.dataset.ground}: 「${a.textContent!.trim().slice(0, 20)}」の下線 ${r.toFixed(2)} < 3`
          );
      }
    }
    return { bad, text, lines, svgText };
  }, GROUNDS);

for (const width of [390, 1280]) {
  test(`${width}px で、区画ごとの文字・下線・SVG の文字の色が、その場の地に対して比を満たす`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    // 冒頭は落ち着いた状態(札と注記も出る)で測る
    await expect(page.locator("#hero-stage")).toHaveAttribute(
      "data-settled",
      "true",
      { timeout: 30_000 }
    );
    await install(page);
    const results = [await measure(page)];
    // 地図の章へ進んだ位置でも、指標ごとにパネルを出して測る(パネルは stage に重なるので、地を敷いていることも見る)
    await page.evaluate(() => {
      const chapter = document.getElementById("map-chapter")!;
      const top = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--header-h"
        )
      );
      scrollTo({
        top: chapter.getBoundingClientRect().top + scrollY - top,
        behavior: "instant",
      });
    });
    for (const key of await page
      .locator("[data-ind]")
      .evaluateAll((els) =>
        els.map((el) => (el as HTMLElement).dataset.ind!)
      )) {
      await page.click(`[data-ind="${key}"]`);
      await page.locator(`[data-map-ind="${key}"] summary`).click();
      await page.selectOption("#map-select", "那覇市");
      await expect(page.locator("#hero-stage")).toHaveAttribute(
        "data-settled",
        "true",
        { timeout: 30_000 }
      );
      results.push(await measure(page));
    }
    const result = {
      bad: results.flatMap((r) => r.bad),
      text: results.reduce((n, r) => n + r.text, 0),
      lines: results.reduce((n, r) => n + r.lines, 0),
      svgText: results.reduce((n, r) => n + r.svgText, 0),
    };
    // 0 件で緑にならないよう、測った数の下限を置く
    expect(result.text).toBeGreaterThan(1000);
    expect(result.lines).toBeGreaterThan(30);
    expect(result.svgText).toBeGreaterThan(10);
    expect(result.bad).toEqual([]);
  });

  test(`${width}px で、WebGL が使えないときに地図の章の stage に出す平面の地図の文字も、その場の地に対して比を満たす`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...rest: unknown[]
      ) {
        if (/webgl/i.test(type)) return null;
        return (original as (...a: unknown[]) => unknown).call(
          this,
          type,
          ...rest
        );
      } as typeof original;
    });
    await page.goto("/");
    await page.evaluate(() => {
      const chapter = document.getElementById("map-chapter")!;
      const top = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--header-h"
        )
      );
      scrollTo({
        top: chapter.getBoundingClientRect().top + scrollY - top,
        behavior: "instant",
      });
    });
    await expect(
      page.locator("#hero-stage .map-flat .map-figure")
    ).toHaveAttribute("data-key", /.+/);
    await install(page);
    const result = await measure(page);
    expect(result.svgText).toBeGreaterThan(10);
    expect(result.bad).toEqual([]);
  });
}

test("区画ごとに、キーボードで移ったフォーカスの線が、その場の地に対して 3:1 を満たす", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(page.locator("#hero-stage")).toHaveAttribute(
    "data-settled",
    "true",
    { timeout: 30_000 }
  );
  await install(page);
  const grounds = new Set<string>();
  const bad: string[] = [];
  let checked = 0;
  for (let i = 0; i < 400; i++) {
    await page.keyboard.press(tabKey());
    const r = await page.evaluate(() => {
      type C = { r: number; g: number; b: number; a: number };
      const g = (
        window as unknown as {
          __g: {
            parse: (s: string) => C;
            over: (t: C, u: { r: number; g: number; b: number }) => C;
            ratio: (x: C, y: C) => number;
            ground: (el: Element) => { color: C };
          };
        }
      ).__g;
      const el = document.activeElement!;
      if (el === document.body) return { end: true } as const;
      const region = el.closest<HTMLElement>("[data-ground]");
      // 線は要素か、その ::after(カード全体を押せるリンク)に引く
      const own = getComputedStyle(el);
      const style =
        own.outlineStyle === "none" ? getComputedStyle(el, "::after") : own;
      // 線は要素の外側に引くので、相手は要素の親の地
      const bg = g.ground(el.parentElement ?? el).color;
      const width = parseFloat(style.outlineWidth);
      return {
        end: false,
        ground: region?.dataset.ground ?? null,
        label: `${el.tagName} 「${(el.textContent ?? "").trim().slice(0, 20)}」`,
        outline: style.outlineStyle !== "none" && width > 0,
        ratio: g.ratio(g.over(g.parse(style.outlineColor), bg), bg),
      };
    });
    if (r.end) break;
    if (!r.ground) continue;
    grounds.add(r.ground);
    checked++;
    if (!r.outline) bad.push(`${r.ground}: ${r.label} にフォーカスの線が無い`);
    else if (r.ratio < 3)
      bad.push(`${r.ground}: ${r.label} の線 ${r.ratio.toFixed(2)} < 3`);
  }
  expect(checked).toBeGreaterThan(20);
  expect([...grounds].sort()).toEqual(["abyss", "dusk", "page"]);
  expect(bad).toEqual([]);
});

// 動きを流している間だけ出る「飛ばす」ボタン。落ち着いてからの Tab では hidden なので、上のテストは当たらない
test("動きの間に出る「飛ばす」ボタンのフォーカスの線が、その場の地に対して 3:1 を満たす", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(page.locator("#hero-skip")).toBeVisible();
  await install(page);
  let r: { ok: boolean; outline: boolean; ratio: number } | null = null;
  for (let i = 0; i < 40 && !r; i++) {
    await page.keyboard.press(tabKey());
    r = await page.evaluate(() => {
      type C = { r: number; g: number; b: number; a: number };
      const g = (
        window as unknown as {
          __g: {
            parse: (s: string) => C;
            over: (t: C, u: { r: number; g: number; b: number }) => C;
            ratio: (x: C, y: C) => number;
            ground: (el: Element) => { color: C };
          };
        }
      ).__g;
      const el = document.activeElement!;
      if (el.id !== "hero-skip") return null;
      const style = getComputedStyle(el);
      const bg = g.ground(el.parentElement ?? el).color;
      return {
        ok: el.matches(":focus-visible"),
        outline:
          style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0,
        ratio: g.ratio(g.over(g.parse(style.outlineColor), bg), bg),
      };
    });
  }
  expect(
    r,
    "Tab で「飛ばす」ボタンに届かない(動きが先に終わった)"
  ).not.toBeNull();
  expect(r!.ok).toBe(true);
  expect(r!.outline).toBe(true);
  expect(r!.ratio).toBeGreaterThanOrEqual(3);
});

/**
 * 条件つきで出る「検証中」。いまは検証中のデータが無く(meta.json の status がどれも published)、dist には出ていない。
 * そこで、出す側のソースから印の形(要素・class・style)を読み、ふだん出る場所へ差し込んで、地に対する比を測る。
 * ソースの形が変わって読めなくなったら落ちる(差し込む形をテストに書き写さない)
 */
test("条件つきで出る「検証中」の印と注記を出した状態で、文字と下線が地に対して比を満たす", async ({
  page,
}) => {
  const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");
  const pick = (src: string, re: RegExp, what: string) => {
    const m = src.match(re);
    expect(m, `${what} の形をソースから読めない`).not.toBeNull();
    return m!;
  };
  const gap = read("src/components/GapBars.astro");
  const card = read("src/components/DatasetCard.astro");
  const map = read("src/components/MapExplorer.astro");
  const ind = read("src/lib/indicators.ts");
  const gapBadge = pick(
    gap,
    /\{g\.draft && \(\s*(<span[^>]*>)\s*検証中\s*<\/span>/,
    "数字の章の札"
  )[1];
  const gapNote = pick(
    gap,
    /gaps\.some\(\(g\) => g\.draft\) && \(\s*(<p[^>]*>[\s\S]*?<\/p>)/,
    "数字の章の注記"
  )[1];
  const cardBadge = pick(
    card,
    /meta\.status === "draft" && \(\s*(<span[^>]*>)\s*検証中/,
    "データセットのカード"
  )[1];
  const mapBadge = pick(
    map,
    /initialEntry\.draft && (<span[^>]*>)検証中/,
    "地図の出典(最初)"
  )[1];
  const mapScript = pick(
    map,
    /badge\.className = "([^"]+)";\s*badge\.style\.borderColor = "([^"]+)";\s*badge\.textContent = "検証中";/,
    "地図の出典(切り替え後)"
  );
  const chapterBadge = pick(
    read("src/components/MapChapter.astro"),
    /i\.draft && (<span[^>]*>)検証中/,
    "地図の章の出典"
  )[1];
  const trendBadge = pick(
    ind,
    /(<span[^>]*>)検証中<\/span>'/,
    "地図の経年の図"
  )[1];

  await page.goto("/");
  await expect(page.locator("#hero-stage")).toHaveAttribute(
    "data-settled",
    "true",
    { timeout: 30_000 }
  );
  await install(page);
  const result = await page.evaluate(
    ({
      gapBadge,
      gapNote,
      cardBadge,
      mapBadge,
      mapScript,
      trendBadge,
      chapterBadge,
    }) => {
      type C = { r: number; g: number; b: number; a: number };
      const g = (
        window as unknown as {
          __g: {
            parse: (s: string) => C;
            over: (t: C, u: { r: number; g: number; b: number }) => C;
            ratio: (x: C, y: C) => number;
            ground: (el: Element) => { color: C };
          };
        }
      ).__g;
      const make = (html: string) => {
        const t = document.createElement("template");
        t.innerHTML = html.trim();
        return t.content.firstElementChild as HTMLElement;
      };
      const missing: string[] = [];
      const placed: [string, HTMLElement][] = [];
      const put = (
        what: string,
        at: Element | null | undefined,
        el: HTMLElement,
        after = false
      ) => {
        if (!at) return missing.push(what);
        if (!el.textContent!.trim()) el.textContent = "検証中";
        if (after) at.after(el);
        else at.append(" ", el);
        placed.push([what, el]);
        for (const a of el.matches("a") ? [el] : el.querySelectorAll("a"))
          (a as HTMLElement).dataset.injectedLink = what;
      };
      for (const p of document.querySelectorAll(".fig-more"))
        put("数字の章の札", p, make(gapBadge));
      const lastGap = [...document.querySelectorAll(".fig-more")]
        .at(-1)
        ?.closest("section");
      put("数字の章の注記", lastGap, make(gapNote), true);
      put(
        "データセットのカード",
        document.querySelector("article.card > div"),
        make(cardBadge)
      );
      put(
        "地図の出典(最初)",
        document.getElementById("map-source"),
        make(mapBadge)
      );
      const s = document.createElement("span");
      s.className = mapScript[1];
      s.style.borderColor = mapScript[2];
      put("地図の出典(切り替え後)", document.getElementById("map-source"), s);
      put(
        "地図の経年の図",
        document.getElementById("map-source")?.parentElement,
        make(trendBadge)
      );
      put(
        "地図の章の出典",
        document.querySelector(".map-ind:not(.map-off) .map-source"),
        make(chapterBadge)
      );
      const bad: string[] = [];
      let measured = 0;
      for (const [what, el] of placed) {
        const region = el.closest<HTMLElement>("[data-ground]");
        if (!region) {
          bad.push(`${what}: 地の区画の外`);
          continue;
        }
        for (const node of [el, ...el.querySelectorAll<HTMLElement>("*")]) {
          if (!node.textContent!.trim()) continue;
          const style = getComputedStyle(node);
          const bg = g.ground(node).color;
          const r = g.ratio(g.over(g.parse(style.color), bg), bg);
          measured++;
          if (r < 4.5)
            bad.push(
              `${what}「${node.textContent!.trim().slice(0, 12)}」 文字 ${r.toFixed(2)} < 4.5`
            );
          if (node.tagName === "A") {
            const u = g.ratio(g.over(g.parse(style.borderBottomColor), bg), bg);
            if (
              style.borderBottomStyle === "none" ||
              parseFloat(style.borderBottomWidth) === 0
            )
              bad.push(`${what}: リンクに下線が無い`);
            else if (u < 3) bad.push(`${what}: 下線 ${u.toFixed(2)} < 3`);
          }
        }
      }
      return {
        missing,
        bad,
        measured,
        kinds: new Set(placed.map(([w]) => w)).size,
      };
    },
    {
      gapBadge,
      gapNote,
      cardBadge,
      mapBadge,
      mapScript: [...mapScript],
      trendBadge,
      chapterBadge,
    }
  );
  expect(result.missing).toEqual([]);
  expect(result.kinds).toBe(7);
  expect(result.measured).toBeGreaterThan(8);
  expect(result.bad).toEqual([]);

  // 差し込んだ注記のリンクへキーボードで移り、フォーカスの線を測る(上の Tab のテストは差し込む前の dist を見る)
  const links = page.locator("[data-injected-link]");
  const n = await links.count();
  expect(n, "差し込んだ注記にリンクが無い").toBeGreaterThan(0);
  const ring: string[] = [];
  for (let i = 0; i < n; i++) {
    await links.nth(i).focus();
    await page.keyboard.press(`Shift+${tabKey()}`);
    await page.keyboard.press(tabKey());
    const r = await page.evaluate(() => {
      type C = { r: number; g: number; b: number; a: number };
      const g = (
        window as unknown as {
          __g: {
            parse: (s: string) => C;
            over: (t: C, u: { r: number; g: number; b: number }) => C;
            ratio: (x: C, y: C) => number;
            ground: (el: Element) => { color: C };
          };
        }
      ).__g;
      const el = document.activeElement as HTMLElement;
      const style = getComputedStyle(el);
      const bg = g.ground(el.parentElement ?? el).color;
      return {
        what: el.dataset.injectedLink ?? null,
        ok: el.matches(":focus-visible"),
        outline:
          style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0,
        ratio: g.ratio(g.over(g.parse(style.outlineColor), bg), bg),
      };
    });
    if (!r.what) ring.push(`${i}: キーボードで差し込んだリンクに戻れない`);
    else if (!r.ok || !r.outline) ring.push(`${r.what}: フォーカスの線が無い`);
    else if (r.ratio < 3) ring.push(`${r.what}: 線 ${r.ratio.toFixed(2)} < 3`);
  }
  expect(ring).toEqual([]);
});
