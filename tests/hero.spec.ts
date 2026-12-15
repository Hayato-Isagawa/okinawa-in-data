/**
 * トップの冒頭(立体の沖縄。ADR 0010)。
 *
 * 島は WebGL で描くが、描いた絵そのものは見ない(ADR 0009・0010 と同じ)。見るのは、本番と同じ CSP の下でエラー無しに
 * canvas へ替わること(#hero-stage の data-stage)、動きの流し方(飛ばすボタン・動きを減らす設定・先頭以外での読み込み・
 * 途中のスクロール)、最大と最小の札が動きの途中に出ないこと、落ち着いたら描画を止めること、値の表と札が CSV と
 * 一致すること、WebGL が使えないとき・JavaScript が無効のときに JavaScript の前の絵と表が読めること、読み込みの前後で
 * 下の要素が動かないこと、幅ごとの収まり。WebGL が動かない環境で「使えないときの絵」に黙って落ちて緑にならないよう、
 * Chromium はソフトウェア描画を明示して起動し、canvas に替わったことを先に確かめる(explore.spec.ts と同じ)。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { test, expect, blockBeacon } from "./fixtures";
import { tabKey } from "./keys";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const csp = fs
  .readFileSync(path.join(ROOT, "public/_headers"), "utf8")
  .match(/^\s*Content-Security-Policy:\s*(.+)$/m)?.[1];
/** 冒頭の「島の高さの値と出典」が指す、地図の章の最初の指標の表(# の行き先) */
const heroTable = fs
  .readFileSync(path.join(ROOT, "dist/index.html"), "utf8")
  .match(/href="(#map-[a-z0-9-]+-values)"/)![1];
const municipalities = (
  JSON.parse(
    fs.readFileSync(
      path.join(ROOT, "src/data/geo/okinawa-municipalities.geojson"),
      "utf8"
    )
  ) as { features: { properties: { name: string } }[] }
).features.map((f) => f.properties.name);

test.use({
  launchOptions: [
    async ({ browserName }, use) => {
      await use(
        browserName === "chromium"
          ? { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }
          : {}
      );
    },
    { scope: "worker" },
  ],
});

const stage = (page: Page) => page.locator("#hero-stage");
const settled = (page: Page, timeout = 30_000) =>
  expect(stage(page)).toHaveAttribute("data-settled", "true", { timeout });
const onCanvas = (page: Page) =>
  expect(stage(page)).toHaveAttribute("data-stage", "canvas", {
    timeout: 20_000,
  });

/** WebGL の文脈(webgl・webgl2)だけを作れなくする。2d の文脈は残す */
const blockWebGL = (page: Page) =>
  page.addInitScript(() => {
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

test("本番と同じ CSP の下で、エラー無しに canvas へ替わる", async ({
  page,
  context,
  baseURL,
}) => {
  expect(csp, "public/_headers に CSP が見つからない").toBeTruthy();
  const origin = new URL(baseURL!).origin;
  await context.route(
    (url) => url.origin === origin,
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), "content-security-policy": csp! },
      });
    }
  );
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(err.message));
  page.on("console", (msg) => {
    if (msg.text().includes("Content Security Policy"))
      problems.push(msg.text());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const scene = page.waitForResponse((r) =>
    r.url().endsWith("/hero/scene.json")
  );
  await page.goto("/");
  expect((await scene).ok()).toBe(true);
  await onCanvas(page);
  await settled(page);
  expect(problems).toEqual([]);
});

// 札(最大と最小)は、カメラが最後の姿勢に落ち着いてから出す(ユーザーの指摘 2026-12-09)。札が出た瞬間を
// ページの中で見張り、そのとき飛ばすボタンが既に隠れている(= 落ち着いた後の処理が済んでいる)ことを見る
test("動きを流すときは飛ばすボタンが出て、最大と最小の札は落ち着くまで出ない", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const seen: { tag: string; skipHidden: boolean }[] = [];
    (window as unknown as { __tagSeen: typeof seen }).__tagSeen = seen;
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as HTMLElement;
        if (el.dataset.heroTag && el.dataset.on === "true")
          seen.push({
            tag: el.dataset.heroTag,
            skipHidden: document.getElementById("hero-skip")!.hidden === true,
          });
      }
    }).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-on"],
    });
  });
  await page.goto("/");
  await onCanvas(page);
  await expect(page.locator("#hero-skip")).toBeVisible();
  // 動きの間は、指標名の注記も札も出さない
  await expect(page.locator("[data-hero-key]")).toBeHidden();
  await settled(page);
  await expect(page.locator("#hero-skip")).toBeHidden();
  await expect(page.locator("[data-hero-key]")).toBeVisible();
  const seen = await page.evaluate(
    () =>
      (
        window as unknown as {
          __tagSeen: { tag: string; skipHidden: boolean }[];
        }
      ).__tagSeen
  );
  expect(seen.map((s) => s.tag)).toEqual(expect.arrayContaining(["hi", "lo"]));
  for (const s of seen)
    expect(s, "動きの途中に札が出た").toMatchObject({ skipHidden: true });
});

test("飛ばすボタンを押すと最後の状態になり、フォーカスが見出しへ移る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const skip = page.locator("#hero-skip");
  await expect(skip).toBeVisible();
  await stage(page).evaluate((el) => {
    const w = window as unknown as { __settledAt?: number };
    new MutationObserver(() => {
      if (el.dataset.settled === "true") w.__settledAt ??= performance.now();
    }).observe(el, { attributes: true, attributeFilter: ["data-settled"] });
  });
  await skip.focus();
  await page.keyboard.press("Enter");
  // 飛ばした後の動き(0.9 秒)で落ち着く。飛ばさなければ、load の後に始まる動き(hero-map.ts の FLY 5.4 秒)と
  // 落ち着くまで(SETTLE 3.2 秒)が過ぎるまで落ち着かない。どちらも時間で決まるので、ページの時計で比べる
  // (待つ時間の長さで比べると、CI のソフトウェア描画でコマが遅いと、飛ばしていても間に合わない)
  await settled(page);
  const { settledAt, loadEnd } = await page.evaluate(() => ({
    settledAt: (window as unknown as { __settledAt?: number }).__settledAt,
    loadEnd: (
      performance.getEntriesByType(
        "navigation"
      )[0] as PerformanceNavigationTiming
    ).loadEventEnd,
  }));
  expect(loadEnd).toBeGreaterThan(0);
  expect(settledAt).toBeLessThan(loadEnd + 5400 + 3200);
  await expect(skip).toBeHidden();
  await expect(page.locator("#hero-heading")).toBeFocused();
});

test("動きを減らす設定では、飛ばすボタンも光の点も出さず、最後の状態から始める", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const w = window as unknown as { __dotOn: boolean };
    w.__dotOn = false;
    new MutationObserver(() => {
      if (document.querySelector("[data-hero-dot][data-on='true']"))
        w.__dotOn = true;
    }).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-on"],
    });
  });
  await page.goto("/");
  await onCanvas(page);
  await settled(page, 5_000);
  await expect(page.locator("#hero-skip")).toBeHidden();
  expect(
    await page.evaluate(
      () => (window as unknown as { __dotOn: boolean }).__dotOn
    )
  ).toBe(false);
});

test("ページの途中の位置で読み込んだときは、動きを流さない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`/${heroTable}`);
  await onCanvas(page);
  // 画面の外にある間は描かない(落ち着きもしない)ので、冒頭を画面に入れてから待つ。# の行き先へ移るかと、
  // 移った後の最初の数コマで落ち着ききるかは、ブラウザと負荷しだいだった
  await stage(page).scrollIntoViewIfNeeded();
  await settled(page, 5_000);
  await expect(page.locator("#hero-skip")).toBeHidden();
});

test("動きの途中に 40px を超えてスクロールすると、飛ばしたのと同じになる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator("#hero-skip")).toBeVisible();
  await page.evaluate(() => scrollTo({ top: 200, behavior: "instant" }));
  await settled(page, 6_000);
  await expect(page.locator("#hero-skip")).toBeHidden();
});

// 描画が止まること(以前の「トップの背景は動かない」の置き換え)。落ち着いた後は requestAnimationFrame を回さない
test("落ち着いたら、requestAnimationFrame の回数が 2 秒間増えない", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __raf: number };
    w.__raf = 0;
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      w.__raf++;
      return original(cb);
    };
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await settled(page);
  // 落ち着いた印の後も、描画は止まるまで数コマ回る
  await page.waitForTimeout(1000);
  const count = () =>
    page.evaluate(() => (window as unknown as { __raf: number }).__raf);
  const before = await count();
  expect(
    before,
    "requestAnimationFrame の見張りが効いていない"
  ).toBeGreaterThan(0);
  await page.waitForTimeout(2000);
  expect(await count()).toBe(before);
});

test("値の表は、行が県内の全市町村で、値が CSV のセルと一致し、札が表の最大と最小を指す", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const table = page.locator(heroTable);
  const { dataset, column, caption, headers, rows } = await table.evaluate(
    (el) => ({
      dataset: (el as HTMLElement).dataset.dataset!,
      column: (el as HTMLElement).dataset.column!,
      caption: el.querySelector("caption")!.textContent!.trim(),
      headers: [...el.querySelectorAll("thead th")].map((th) => ({
        text: th.textContent!.trim(),
        scope: th.getAttribute("scope"),
      })),
      rows: [...el.querySelectorAll("tbody tr")].map((tr) => ({
        name: tr.children[0].textContent!.trim(),
        scope: tr.children[0].getAttribute("scope"),
        tag: tr.children[0].tagName,
        href: tr.querySelector("a")?.getAttribute("href") ?? "",
        value: tr.children[1].textContent!.trim(),
      })),
    })
  );
  // 指標名(caption)は、冒頭の注記の指標名と同じ
  await expect(page.locator("[data-hero-key]")).toHaveText(
    `島の高さは${caption}`
  );
  expect(headers.map((h) => h.scope)).toEqual(["col", "col", "col"]);
  expect(headers[0].text).toBe("市町村");
  expect(headers[1].text).toMatch(/^値/);
  expect(rows.map((r) => r.name).sort()).toEqual([...municipalities].sort());
  const lines = fs
    .readFileSync(path.join(ROOT, "data/datasets", dataset, "data.csv"), "utf8")
    .split("\n")
    .map((line) => line.split(","));
  const col = lines[0].indexOf(column);
  expect(col, `列 ${column}`).toBeGreaterThan(0);
  const numbers: [string, number][] = [];
  for (const row of rows) {
    expect(row.tag).toBe("TH");
    expect(row.scope).toBe("row");
    expect(row.href).toMatch(/^\/area\/[a-z-]+\/$/);
    expect(fs.existsSync(path.join(ROOT, "dist", row.href, "index.html"))).toBe(
      true
    );
    const cell = lines.find((line) => line[0] === row.name)?.[col] ?? "";
    if (cell === "") {
      expect(row.value, row.name).toBe("データなし");
    } else {
      expect(row.value, row.name).toBe(
        cell.includes(".") ? cell : Number(cell).toLocaleString("ja-JP")
      );
      numbers.push([row.name, Number(cell)]);
    }
  }
  await settled(page);
  const max = Math.max(...numbers.map(([, v]) => v));
  const min = Math.min(...numbers.map(([, v]) => v));
  const named = (v: number) =>
    numbers.filter(([, x]) => x === v).map(([n]) => n);
  for (const [which, value, role] of [
    ["hi", max, "最大"],
    ["lo", min, "最小"],
  ] as const) {
    const tag = page.locator(`[data-hero-tag='${which}']`);
    await expect(tag).toBeVisible();
    const text = (await tag.textContent())!;
    const names = named(value);
    expect(text).toContain(role);
    expect(names).toContain(text.match(/^\S+ (\S+?)(ほか\d+市町村)? /)![1]);
    expect(text).toContain(rows.find((r) => r.name === names[0])!.value);
    if (names.length > 1)
      expect(text).toContain(`ほか${names.length - 1}市町村`);
  }
});

test("WebGL が使えないときは、JavaScript の前の絵が残り、表が読める", async ({
  page,
  request,
}) => {
  await blockWebGL(page);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await page.waitForLoadState("load");
  // 読み込みが終わっても、絵のまま
  await page.waitForTimeout(500);
  await expect(stage(page)).toHaveAttribute("data-stage", "poster");
  const img = page.locator(".hero-poster img");
  await expect(img).toBeVisible();
  expect(
    await img.evaluate((el: HTMLImageElement) => el.naturalWidth)
  ).toBeGreaterThan(0);
  await expect(page.locator("#hero-canvas")).toHaveCSS("opacity", "0");
  await expect(page.locator("#hero-skip")).toBeHidden();
  await expect(page.locator("[data-hero-key]")).toBeVisible();
  // 値の表は地図の章の折りたたみの中にある
  await expect(page.locator(heroTable)).toBeAttached();
  await expect(
    page.locator(`details:has(${heroTable}) > summary`)
  ).toBeVisible();
  // 絵に島(市町村の数より多い path)が描かれている
  for (const kind of ["wide", "narrow"]) {
    const svg = await (await request.get(`/hero/${kind}.svg`)).text();
    expect((svg.match(/<path /g) ?? []).length, kind).toBeGreaterThan(
      municipalities.length
    );
  }
  expect(errors).toEqual([]);
});

test("JavaScript が無効でも、絵と見出し・数字・表が出る", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  await blockBeacon(context);
  const page = await context.newPage();
  await page.goto("/");
  const img = page.locator(".hero-poster img");
  await expect(img).toBeVisible();
  expect(
    await img.evaluate((el: HTMLImageElement) => el.naturalWidth)
  ).toBeGreaterThan(0);
  await expect(page.locator("#hero-heading")).toBeVisible();
  await expect(page.locator(".hero-stats")).toBeVisible();
  await expect(page.locator("#hero-skip")).toBeHidden();
  await expect(page.locator(heroTable)).toBeAttached();
  await expect(
    page.locator(`details:has(${heroTable}) > summary`)
  ).toBeVisible();
  await context.close();
});

// 読み込みの前後で、冒頭の文字と下の要素が動かない。canvas に替わった後と、WebGL が使えず絵のままの両方で測る
for (const [width, webgl] of [
  [390, true],
  [1280, true],
  [390, false],
  [1280, false],
] as const) {
  test(`${width}px で、スクリプトが動く前と後で、冒頭の文字と下の要素が動かない${webgl ? "" : "(WebGL が使えないとき)"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (!webgl) await blockWebGL(page);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let scripts = 0;
    await page.route(/\/_astro\/[^?]*\.js$/, async (route) => {
      scripts += 1;
      await held;
      await route.continue();
    });
    await page.goto("/", { waitUntil: "commit" });
    // スタイルシートと書体が届くのを待つ(explore.spec.ts の同じテストと同じ理由)
    await page.waitForFunction(() => {
      const sheets = [
        ...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
      ];
      return (
        document.readyState !== "loading" &&
        sheets.length > 0 &&
        sheets.every((link) => link.sheet)
      );
    });
    await page.evaluate(async () => {
      document.body.getBoundingClientRect();
      await Promise.allSettled(
        [...document.fonts]
          .filter((face) => face.status !== "unloaded")
          .map((face) => face.loaded)
      );
    });
    const tops = () =>
      page.evaluate(() =>
        [
          "#hero-heading",
          ".hero-stats",
          "#map-heading",
          "#map-select",
          "[data-map-readout]",
          // 下の全国の地図は、操作の列をスクリプトの後に出すので、カードの中は動く。カードの上端までを見る
          ".okinawa-3d + *",
        ].map((selector) =>
          Math.round(
            document.querySelector(selector)!.getBoundingClientRect().top +
              scrollY
          )
        )
      );
    const before = await tops();
    expect(scripts, "止めたスクリプトが無い").toBeGreaterThan(0);
    release();
    if (webgl) {
      await onCanvas(page);
      await settled(page);
    } else {
      await page.waitForLoadState("load");
      await page.waitForTimeout(500);
      await expect(stage(page)).toHaveAttribute("data-stage", "poster");
    }
    expect(await tops()).toEqual(before);
  });
}

for (const width of [320, 390, 768, 1024, 1280]) {
  test(`${width}px で、見出しがヘッダーの下に入らず、main の直下の区画どうしが重ならない`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const m = await page.evaluate(() => {
      const header = document
        .querySelector("body > header")!
        .getBoundingClientRect();
      const h1 = document
        .getElementById("hero-heading")!
        .getBoundingClientRect();
      const blocks = [...document.querySelectorAll("main > *")]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.height > 0)
        .map((r) => [r.top + scrollY, r.bottom + scrollY]);
      return { header: header.bottom, h1: h1.top, blocks };
    });
    expect(m.h1).toBeGreaterThanOrEqual(m.header);
    expect(m.blocks.length).toBeGreaterThan(3);
    for (let i = 1; i < m.blocks.length; i++)
      expect(
        m.blocks[i][0],
        `main の ${i + 1} 番目の区画が前の区画に重なる`
      ).toBeGreaterThanOrEqual(m.blocks[i - 1][1] - 0.5);
  });
}

for (const width of [320, 390]) {
  test(`${width}px で、冒頭が横にはみ出さず、飛ばすボタンが 44px 以上ある`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    await expect(page.locator("#hero-skip")).toBeVisible();
    const m = await page.evaluate(() => {
      const skip = document
        .getElementById("hero-skip")!
        .getBoundingClientRect();
      const out = [
        ...document.querySelectorAll<HTMLElement>(
          ".hero-copy *, #hero-skip, [data-hero-key] span"
        ),
      ]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(
          ({ r }) =>
            r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5)
        )
        .map(({ el }) => el.className || el.tagName);
      return {
        scroll: document.documentElement.scrollWidth,
        skip: [skip.width, skip.height],
        out,
      };
    });
    expect(m.scroll).toBeLessThanOrEqual(width);
    expect(m.out).toEqual([]);
    expect(m.skip[0]).toBeGreaterThanOrEqual(44);
    expect(m.skip[1]).toBeGreaterThanOrEqual(44);
  });
}

// 札の置き場所は stage の中の位置で決める(ページの位置で決めると、スクロールしたまま落ち着いたときに札が欠けた)
test("動きの途中でスクロールしたまま落ち着いても、先頭へ戻すと札が先頭で落ち着いたときと同じ場所に出ている", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const where = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-hero-tag]")].map(
        (t) =>
          `${t.dataset.heroTag} on=${t.dataset.on} below=${t.dataset.below} lead=${t.style.getPropertyValue("--lead")}`
      )
    );
  // 先頭で落ち着いたとき(動きを減らす設定で、最初から落ち着いた状態)
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await settled(page);
  const atTop = await where();
  expect(atTop.every((t) => t.includes("on=true"))).toBe(true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator("#hero-skip")).toBeVisible();
  await page.waitForTimeout(2500);
  await page.evaluate(() => scrollTo({ top: 200, behavior: "instant" }));
  await settled(page, 8_000);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  for (const which of ["hi", "lo"])
    await expect(page.locator(`[data-hero-tag='${which}']`)).toBeVisible();
  expect(await where()).toEqual(atTop);
});

// # の行き先へ移るのと、再読み込みで位置が戻るのは読み込みの終わりごろ。その前に位置を読むと流してしまう
for (const how of [
  "# の行き先へ開いたとき",
  "途中の位置で再読み込みしたとき",
]) {
  test(`${how}は、飛ばすボタンを一度も出さない`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const watch = () =>
      page.addInitScript(() => {
        const w = window as unknown as { __skipShown: boolean };
        w.__skipShown = false;
        new MutationObserver(() => {
          const skip = document.getElementById("hero-skip");
          if (skip && !skip.hidden) w.__skipShown = true;
        }).observe(document, {
          subtree: true,
          attributes: true,
          attributeFilter: ["hidden"],
        });
      });
    if (how.startsWith("#")) {
      await watch();
      await page.goto(`/${heroTable}`);
    } else {
      await page.goto("/");
      await page.evaluate(() => scrollTo({ top: 1500, behavior: "instant" }));
      await page.waitForTimeout(300);
      await watch();
      await page.reload();
    }
    await page.waitForLoadState("load");
    await expect(stage(page)).toHaveAttribute("data-stage", "canvas", {
      timeout: 20_000,
    });
    await page.waitForTimeout(1500);
    // # の行き先へ移るかはブラウザしだい(WebKit は読み込みで移らないことがある)。# があれば流さない
    if (!how.startsWith("#"))
      expect(await page.evaluate(() => scrollY)).toBeGreaterThan(40);
    expect(
      await page.evaluate(
        () => (window as unknown as { __skipShown: boolean }).__skipShown
      )
    ).toBe(false);
  });
}

test("先頭で再読み込みしたときは、動きを流す", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await page.reload();
  await expect(page.locator("#hero-skip")).toBeVisible();
});

test("飛ばすボタンにフォーカスを置いたままスクロールしても、落ち着いたときにページが戻らない", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const skip = page.locator("#hero-skip");
  await expect(skip).toBeVisible();
  await skip.focus();
  await page.evaluate(() => scrollTo({ top: 770, behavior: "instant" }));
  await settled(page, 8_000);
  await page.waitForTimeout(1500);
  await expect(page.locator("#hero-heading")).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(770);
});

test("描画の文脈が失われたら絵に戻し、戻ったら描き直して canvas に替える", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await onCanvas(page);
  await settled(page);
  await page.evaluate(() => {
    const canvas = document.getElementById("hero-canvas") as HTMLCanvasElement;
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    const ext = gl!.getExtension("WEBGL_lose_context")!;
    (window as unknown as { __ext: typeof ext }).__ext = ext;
    ext.loseContext();
  });
  await expect(stage(page)).toHaveAttribute("data-stage", "poster");
  await expect(page.locator("#hero-canvas")).toHaveCSS("opacity", "0");
  // 札と光の点は canvas の位置で置くので、絵の間は出さない(大きさや向きが変わると、別の島を指す)
  for (const sel of [
    "[data-hero-tag='hi']",
    "[data-hero-tag='lo']",
    "[data-hero-dot]",
  ])
    await expect(page.locator(sel)).toHaveAttribute("data-on", "false");
  await page.evaluate(() =>
    (
      window as unknown as { __ext: { restoreContext(): void } }
    ).__ext.restoreContext()
  );
  await onCanvas(page);
  for (const which of ["hi", "lo"])
    await expect(page.locator(`[data-hero-tag='${which}']`)).toHaveAttribute(
      "data-on",
      "true"
    );
  // 描き直した canvas には、海の底の色(地の色)以外の画素がある
  const drawn = await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const canvas = document.getElementById("hero-canvas") as HTMLCanvasElement;
    const copy = document.createElement("canvas");
    copy.width = 64;
    copy.height = 40;
    const ctx = copy.getContext("2d")!;
    ctx.drawImage(canvas, 0, 0, 64, 40);
    const px = ctx.getImageData(0, 0, 64, 40).data;
    let other = 0;
    for (let i = 0; i < px.length; i += 4)
      if (
        Math.abs(px[i] - 6) +
          Math.abs(px[i + 1] - 28) +
          Math.abs(px[i + 2] - 51) >
        30
      )
        other++;
    return other;
  });
  expect(drawn).toBeGreaterThan(100);
});

// 以前の「トップの背景は動かない」が見ていた CSS のアニメーション。描画のループ(上の rAF のテスト)とは別に見る
for (const motion of ["no-preference", "reduce"] as const) {
  test(`落ち着いた冒頭には、CSS のアニメーションと遷移が残っていない(${motion === "reduce" ? "動きを減らす設定" : "動きを許す設定"})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await page.goto("/");
    await settled(page);
    await page.waitForTimeout(1000);
    const left = await page.evaluate(() =>
      document
        .querySelector(".hero")!
        .getAnimations({ subtree: true })
        .map(
          (a) =>
            `${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty} ${a.playState}`
        )
    );
    expect(left).toEqual([]);
  });
}

test("冒頭の見出しの文字を、マウスで選べる", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await settled(page);
  await page.locator("#hero-heading > span").first().click({ clickCount: 3 });
  expect(
    await page.evaluate(() => getSelection()!.toString().replace(/\s/g, ""))
  ).toContain("沖縄の「いま」を、");
});

/**
 * 絵(/hero/*.svg)の島の頂点を、画面の stage の位置へ写す(絵は preserveAspectRatio="xMidYMid meet" で置き、
 * canvas も同じ姿勢なので、島の位置は絵で測れる)
 */
const islandPoints = async (page: Page) => {
  const kind = await page.evaluate(() =>
    matchMedia("(max-width: 860px) and (max-aspect-ratio: 1/1)").matches
      ? "narrow"
      : "wide"
  );
  const svg = await (await page.request.get(`/hero/${kind}.svg`)).text();
  return page.evaluate((svg) => {
    const sb = document.getElementById("hero-stage")!.getBoundingClientRect();
    const [vw, vh] = svg
      .match(/viewBox="0 0 (\d+) (\d+)"/)!
      .slice(1)
      .map(Number);
    const s = Math.min(sb.width / vw, sb.height / vh);
    const ox = sb.left + (sb.width - vw * s) / 2;
    const oy = sb.top + (sb.height - vh * s) / 2;
    const pts: [number, number][] = [];
    for (const m of svg.matchAll(
      /<path fill="#(?:e9dcc3|d1c5ae|c2b7a2)"[^>]* d="([^"]+)"/g
    ))
      for (const p of m[1].matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g))
        pts.push([ox + Number(p[1]) * s, oy + Number(p[2]) * s]);
    return pts;
  }, svg);
};

// 説明と数字は島を収める範囲の下端より下にだけ置き、低い画面では冒頭を下へ伸ばす(2026-12 の独立レビュー)
for (const [width, height] of [
  [320, 568],
  [375, 667],
  [390, 664],
  [360, 740],
  [390, 844],
  [568, 320],
  [844, 390],
  [932, 430],
  [1024, 540],
  [1280, 500],
  [1280, 700],
  [1366, 768],
  [1280, 800],
  [1920, 1080],
] as const) {
  test(`${width}×${height}px で、見出しが最初の画面に収まり、島が説明や見出しに隠れず、札が文字に重ならない`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await onCanvas(page);
    await settled(page);
    const pts = await islandPoints(page);
    expect(pts.length, "絵から島の頂点を読めない").toBeGreaterThan(1000);
    const m = await page.evaluate((pts) => {
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return {
          name: el.textContent!.trim().slice(0, 12),
          l: r.left,
          r: r.right,
          t: r.top,
          b: r.bottom,
          w: r.width,
        };
      };
      const copy = [
        ...document.querySelectorAll("#hero-heading > span, .hero-later"),
      ].map(box);
      const key = box(document.querySelector("[data-hero-key] span")!);
      const tags = [...document.querySelectorAll("[data-hero-tag]")].map(box);
      const over = (p: ReturnType<typeof box>, q: ReturnType<typeof box>) =>
        p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b;
      const header = document
        .querySelector("body > header")!
        .getBoundingClientRect().bottom;
      const h1 = document
        .getElementById("hero-heading")!
        .getBoundingClientRect();
      return {
        h1: [h1.top >= header - 0.5, h1.bottom <= innerHeight + 0.5],
        lead:
          document.querySelector(".hero-lead")!.getBoundingClientRect()
            .bottom <=
          innerHeight + 0.5,
        hidden: pts.filter(([x, y]) =>
          copy.some((q) => x > q.l && x < q.r && y > q.t && y < q.b)
        ).length,
        tagsOn: [
          ...document.querySelectorAll<HTMLElement>("[data-hero-tag]"),
        ].map((t) => t.dataset.on),
        tagOver: tags.flatMap((t) =>
          [...copy, key]
            .filter((q) => over(t, q))
            .map((q) => `${t.name} × ${q.name}`)
        ),
        tagsApart: !over(tags[0], tags[1]),
      };
    }, pts);
    expect(m.h1, "見出しが最初の画面に収まらない").toEqual([true, true]);
    // 説明は島のすぐ下から並べるので、最初の画面に入る。横向きのスマートフォンだけは高さが足りず、見出しまで
    if (!(width <= 860 && width > height))
      expect(m.lead, "説明が最初の画面に収まらない").toBe(true);
    expect(m.hidden, "説明や見出しの下に入った島の頂点の数").toBe(0);
    expect(m.tagsOn).toEqual(["true", "true"]);
    expect(m.tagOver).toEqual([]);
    expect(m.tagsApart).toBe(true);
  });
}

// ブラウザの文字の大きさの設定。Chromium は設定そのものを CDP で変える。WebKit には同じ口が無いので、ルートの
// 文字の大きさを変える(このサイトは html に文字の大きさを指定していないので、rem と em の効き方は設定と同じ)
for (const [size, width] of [
  [24, 320],
  [24, 390],
  [32, 390],
  [24, 861],
  [32, 1024],
] as const) {
  test(`文字の大きさを ${size}px にしても、${width}px で見出しが切れず、数字が折れない`, async ({
    page,
    context,
    browserName,
  }) => {
    if (browserName === "chromium") {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Page.setFontSizes", {
        fontSizes: { standard: size, fixed: 13 },
      });
    } else
      await page.addInitScript((size) => {
        const set = () => {
          if (!document.documentElement) return false;
          document.documentElement.style.fontSize = `${size}px`;
          return true;
        };
        if (!set())
          new MutationObserver((_, o) => {
            if (set()) o.disconnect();
          }).observe(document, { childList: true });
      }, size);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await settled(page);
    expect(
      await page.evaluate(() =>
        parseFloat(getComputedStyle(document.documentElement).fontSize)
      ),
      "文字の大きさの設定が効いていない"
    ).toBe(size);
    const m = await page.evaluate(() => {
      const hero = document.querySelector(".hero")!.getBoundingClientRect();
      const lines = [...document.querySelectorAll("#hero-heading > span")].map(
        (el) => el.getBoundingClientRect()
      );
      return {
        clipped: lines.filter(
          (r) =>
            r.left < -0.5 ||
            r.right > innerWidth + 0.5 ||
            r.top < hero.top - 0.5 ||
            r.bottom > hero.bottom + 0.5
        ).length,
        later:
          document.querySelector(".hero-later")!.getBoundingClientRect().top >=
          hero.top - 0.5,
        keyOver: (() => {
          const k = document
            .querySelector("[data-hero-key] span")!
            .getBoundingClientRect();
          return lines.some(
            (r) =>
              r.left < k.right &&
              k.left < r.right &&
              r.top < k.bottom &&
              k.top < r.bottom
          );
        })(),
        dd: [...document.querySelectorAll(".hero-stats dd")].map(
          (dd) =>
            dd.getBoundingClientRect().height /
            parseFloat(getComputedStyle(dd).fontSize)
        ),
      };
    });
    expect(m.clipped).toBe(0);
    expect(m.later).toBe(true);
    expect(m.keyOver, "指標名の注記が見出しに重なる").toBe(false);
    for (const lines of m.dd)
      expect(lines, "数字が 2 行に折れた").toBeLessThan(1.5);
  });
}

// 低い画面では見出しの大きさに画面の高さで上限を付けるが、文字を大きくした設定ではその上限も上げる(WCAG 1.4.4。
// 上限が画面の高さだけで決まると、設定を変えても見出しが大きくならない)
test("低い画面でも、文字の大きさの設定を上げると見出しが大きくなる", async ({
  page,
  context,
  browserName,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const h1Size = () =>
    page.evaluate(() =>
      parseFloat(
        getComputedStyle(document.getElementById("hero-heading")!).fontSize
      )
    );
  await page.goto("/");
  const base = await h1Size();
  if (browserName === "chromium") {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Page.setFontSizes", {
      fontSizes: { standard: 32, fixed: 13 },
    });
  } else
    await page.addInitScript(() => {
      const set = () => {
        if (!document.documentElement) return false;
        document.documentElement.style.fontSize = "32px";
        return true;
      };
      if (!set())
        new MutationObserver((_, o) => {
          if (set()) o.disconnect();
        }).observe(document, { childList: true });
    });
  await page.goto("/");
  expect(
    await page.evaluate(() =>
      parseFloat(getComputedStyle(document.documentElement).fontSize)
    ),
    "文字の大きさの設定が効いていない"
  ).toBe(32);
  expect(await h1Size()).toBeGreaterThan(base * 1.2);
});

// 列見出しを枠の上に固定した表。Shift+Tab で上へ戻ったとき、フォーカスしたリンクが列見出しの下に隠れない
test("値の表を Shift+Tab で上へ戻っても、フォーカスしたリンクが列見出しの下に隠れない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${heroTable}`);
  await settled(page);
  await page.locator(`${heroTable} tbody tr:last-child a`).focus();
  const hidden: string[] = [];
  let seen = 0;
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press(tabKey(true));
    const r = await page.evaluate(async () => {
      // フォーカスを送る処理は focusin と、その次のフレームで動くので、2 フレーム待ってから測る
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done))
      );
      const el = document.activeElement!;
      if (!el.closest("[data-map-table] tbody")) return null;
      const q = el.getBoundingClientRect();
      const th = el
        .closest(".map-table")!
        .querySelector("thead th")!
        .getBoundingClientRect();
      return { name: el.textContent!.trim(), covered: q.top < th.bottom - 0.5 };
    });
    if (!r) break;
    seen++;
    if (r.covered) hidden.push(r.name);
  }
  expect(seen).toBeGreaterThan(30);
  expect(hidden).toEqual([]);
});
