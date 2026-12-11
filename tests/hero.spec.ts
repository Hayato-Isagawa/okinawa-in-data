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

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const csp = fs
  .readFileSync(path.join(ROOT, "public/_headers"), "utf8")
  .match(/^\s*Content-Security-Policy:\s*(.+)$/m)?.[1];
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
  await skip.focus();
  await page.keyboard.press("Enter");
  // 飛ばした後の動き(0.9 秒)で落ち着く。飛ばさなければ 8 秒以上かかる
  await settled(page, 6_000);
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
  await page.goto("/#hero-values");
  await onCanvas(page);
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
  const table = page.locator("[data-hero-table]");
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
  expect(headers.map((h) => h.scope)).toEqual(["col", "col"]);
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
  await expect(page.locator("[data-hero-table]")).toBeVisible();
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
  await expect(page.locator("[data-hero-table]")).toBeVisible();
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
          "#hero-values-heading",
          "[data-hero-table]",
          // 下の平面の地図は、操作の列をスクリプトの後に出すので、カードの中は動く(main でも同じ。3b で替える)。
          // カードの上端までを見る
          "#hero-values + *",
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
