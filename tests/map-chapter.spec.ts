/**
 * トップの地図の章(ADR 0010。MapChapter.astro・map-chapter-client.ts・hero-map.ts)。
 *
 * 島は WebGL で描くが、描いた絵そのものは見ない(hero.spec.ts と同じ)。見るのは、本番と同じ CSP の下でエラー無しに
 * 地図の章まで動くこと、パネル(範囲・指標・選択欄・表の「地図で示す」・読み取り欄・凡例・表・出典)の中身が CSV と
 * 一致すること、地図を押して選べること、札の出し方、`#map-<key>-values` で着いたときの出し分け、立体を描けていない
 * ときの平面の地図、JavaScript が無いとき、読み込みの前後で位置が動かないこと、幅ごとの収まり。
 * WebGL が動かない環境で代わりの平面の地図に黙って落ちて緑にならないよう、Chromium はソフトウェア描画を明示して
 * 起動し、canvas に替わったことを先に確かめる
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, blockBeacon } from "./fixtures";
import { tabKey } from "./keys";
import { breaksOf, expectedSteps, stepsContaining } from "./map-steps";
import { rampColor } from "../src/lib/hero-view";
import { SIDE_QUERY } from "../src/lib/map-regions";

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
/** 地図の章の指標(ビルドした HTML のボタンの並び) */
const home = fs.readFileSync(path.join(ROOT, "dist/index.html"), "utf8");
const indicatorKeys = [...home.matchAll(/data-ind="([^"]+)"/g)].map(
  (m) => m[1]
);

// Chromium はソフトウェア描画で描くので、ほかの spec と並べて走らせると 1 本が既定の 30 秒を超えることがある
// (2026-12-12 手元、8 コア・4 ワーカーの全体の実行で 12 本。単独ではどれも 20 秒未満)
test.describe.configure({ timeout: 90_000 });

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

/** 地図の章の進み具合が 1 になる位置(章の上端が stage の上端に来る位置)へ、すぐにスクロールする */
async function toMap(page: Page) {
  await page.evaluate(() => {
    const chapter = document.getElementById("map-chapter")!;
    const top = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--header-h")
    );
    scrollTo({
      top: chapter.getBoundingClientRect().top + scrollY - top,
      behavior: "instant",
    });
  });
}

/** 最初の動きを流さずに開き、canvas に替わって落ち着いてから、地図の章へ進む */
async function openMap(page: Page, width = 1280, height = 720) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await onCanvas(page);
  await settled(page);
  await toMap(page);
  await expect(stage(page)).toHaveAttribute("data-chapter", "map");
  await settled(page);
}

/** CSV の行(1 列目が市町村名)と、指標の列の位置 */
function csvOf(dataset: string, column: string) {
  const lines = fs
    .readFileSync(path.join(ROOT, "data/datasets", dataset, "data.csv"), "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split(","));
  const col = lines[0].indexOf(column);
  expect(col, `${dataset} の列 ${column}`).toBeGreaterThan(0);
  return (name: string) => lines.find((l) => l[0] === name)?.[col] ?? "";
}
/** CSV のセルの、表での表記(小数はそのまま、整数は桁区切り、文字はそのまま) */
const shown = (cell: string) =>
  cell === ""
    ? "データなし"
    : /^-?\d+$/.test(cell)
      ? Number(cell).toLocaleString("ja-JP")
      : cell;

test("地図の章の指標は 8 つで、最初は冒頭の指標", async ({ page }) => {
  expect(indicatorKeys.length).toBeGreaterThanOrEqual(8);
  await page.goto("/");
  const first = page.locator("[data-ind]").first();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  // 冒頭の「島の高さの値と出典」は、最初の指標の表を指す
  await expect(page.locator(".hero-more a")).toHaveAttribute(
    "href",
    `#map-${indicatorKeys[0]}-values`
  );
  // 冒頭の注記と、最初の指標の表の caption は同じ指標名
  const caption = await page
    .locator(`#map-${indicatorKeys[0]}-values caption`)
    .textContent();
  await expect(page.locator("[data-hero-key]")).toHaveText(
    `島の高さは${caption!.trim()}`
  );
});

test("包む区画の中で、冒頭のすぐ次が地図の章", async ({ page }) => {
  await page.goto("/");
  // 間に置かれるのはスクリプトの要素だけ
  const next = await page.evaluate(() => {
    let n = document.querySelector(".okinawa-3d > .hero")?.nextElementSibling;
    while (n?.tagName === "SCRIPT") n = n.nextElementSibling;
    return n?.id;
  });
  expect(next).toBe("map-chapter");
});

test("本番と同じ CSP の下で、地図の章の操作の全部の経路でエラーが出ない", async ({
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
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await openMap(page);
  for (const key of indicatorKeys) await page.click(`[data-ind="${key}"]`);
  for (const r of ["sakishima", "daito", "all", "main"])
    await page.click(`[data-region="${r}"]`);
  await page.selectOption("#map-select", "那覇市");
  await page.selectOption("#map-select", "");
  await settled(page);
  await page.goto(`/#map-${indicatorKeys[3]}-values`);
  await expect(page.locator(`#map-${indicatorKeys[3]}-values`)).toBeVisible();
  expect(errors).toEqual([]);
});

test("表は、行が県内の全市町村で、値が CSV のセルと一致し、行が市町村のページへつながる", async ({
  page,
}) => {
  await page.goto("/");
  for (const key of indicatorKeys) {
    const table = page.locator(`#map-${key}-values`);
    const { dataset, column, rows, headers } = await table.evaluate((el) => ({
      dataset: (el as HTMLElement).dataset.dataset!,
      column: (el as HTMLElement).dataset.column!,
      headers: [...el.querySelectorAll("thead th")].map((th) =>
        th.getAttribute("scope")
      ),
      rows: [...el.querySelectorAll("tbody tr")].map((tr) => ({
        name: tr.children[0].textContent!.trim(),
        scope: tr.children[0].getAttribute("scope"),
        href: tr.querySelector("a")?.getAttribute("href") ?? "",
        value: tr.children[1].textContent!.trim(),
        pick: tr.querySelector("button")?.dataset.pick,
      })),
    }));
    expect(headers).toEqual(["col", "col", "col"]);
    expect(rows.map((r) => r.name).sort(), key).toEqual(
      [...municipalities].sort()
    );
    const cell = csvOf(dataset, column);
    for (const row of rows) {
      expect(row.scope).toBe("row");
      expect(row.value, `${key} ${row.name}`).toBe(shown(cell(row.name)));
      expect(row.pick).toBe(row.name);
      expect(row.href).toMatch(/^\/area\/[a-z-]+\/$/);
      expect(
        fs.existsSync(path.join(ROOT, "dist", row.href, "index.html"))
      ).toBe(true);
    }
  }
});

test("選択欄と表の「地図で示す」で選ぶと、読み取り欄に名前・値・単位とページへのリンクが出る(全指標・全市町村)", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openMap(page);
  const readout = page.locator("[data-map-readout]");
  for (const key of indicatorKeys) {
    await page.click(`[data-ind="${key}"]`);
    const table = page.locator(`#map-${key}-values`);
    const { dataset, column, unit } = await table.evaluate((el) => ({
      dataset: (el as HTMLElement).dataset.dataset!,
      column: (el as HTMLElement).dataset.column!,
      unit:
        /^値\((.+)\)$/.exec(
          el.querySelectorAll("thead th")[1].textContent!.trim()
        )?.[1] ?? "",
    }));
    const cell = csvOf(dataset, column);
    const isClass = await page
      .locator(`[data-map-ind="${key}"] .map-classes`)
      .count();
    for (const name of municipalities) {
      await page.selectOption("#map-select", name);
      const v = cell(name);
      const value =
        v === "" ? "データなし" : `${shown(v)}${isClass ? "" : unit}`;
      await expect(readout.locator("b")).toHaveText(name);
      await expect(readout.locator(".map-readout-value")).toHaveText(value);
      const href = await readout.locator("a").getAttribute("href");
      expect(href).toBe(
        await table.evaluate(
          (t, n) =>
            [...t.querySelectorAll("tbody tr")]
              .find((tr) => tr.children[0].textContent!.trim() === n)!
              .querySelector("a")!
              .getAttribute("href"),
          name
        )
      );
    }
    // 表の「地図で示す」でも同じ
    await page.locator(`[data-map-ind="${key}"] summary`).click();
    const last = municipalities.at(-1)!;
    await table.locator(`[data-pick="${last}"]`).click();
    await expect(readout.locator("b")).toHaveText(last);
    await expect(page.locator("#map-select")).toHaveValue(last);
    await page.locator(`[data-map-ind="${key}"] summary`).click();
  }
});

test("読み取り欄(aria-live)は、中身が変わる操作でだけ 1 回作り直し、変わらない操作では触らない", async ({
  page,
}) => {
  await openMap(page);
  await page.locator("[data-map-readout]").evaluate((el) => {
    const w = window as unknown as { changes: number };
    w.changes = 0;
    new MutationObserver((list) => (w.changes += list.length)).observe(el, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  const changes = async (act: () => Promise<unknown>) => {
    await page.evaluate(
      () => ((window as unknown as { changes: number }).changes = 0)
    );
    await act();
    await page.waitForTimeout(300);
    return page.evaluate(
      () => (window as unknown as { changes: number }).changes
    );
  };
  const click = (selector: string) =>
    page.locator(selector).evaluate((b: HTMLElement) => b.click());
  const select = page.locator("#map-select");
  // 範囲をまたいで選ぶと、範囲も移るが、作り直すのは 1 回
  expect(await changes(() => select.selectOption("宮古島市"))).toBe(1);
  expect(await changes(() => select.selectOption("浦添市"))).toBe(1);
  // 選んだまま範囲・押している指標・同じ市町村を押しても、中身は変わらない
  expect(await changes(() => click('[data-region="daito"]'))).toBe(0);
  expect(await changes(() => click('[data-region="main"]'))).toBe(0);
  expect(await changes(() => click('[data-region="all"]'))).toBe(0);
  expect(await changes(() => click('[data-ind][aria-pressed="true"]'))).toBe(0);
  expect(await changes(() => click('[data-pick="浦添市"] >> nth=0'))).toBe(0);
  await expect(page.locator("[data-map-readout] b")).toHaveText("浦添市");
});

test("未選択のときは、読み取り欄に最大と最小の市町村と値が文で出て、表の最大と最小と一致する。空の項目で未選択に戻る", async ({
  page,
}) => {
  await openMap(page);
  const readout = page.locator("[data-map-readout]");
  for (const key of indicatorKeys) {
    await page.click(`[data-ind="${key}"]`);
    const isClass =
      (await page.locator(`[data-map-ind="${key}"] .map-classes`).count()) > 0;
    const rows = await page
      .locator(`#map-${key}-values tbody tr`)
      .evaluateAll((trs) =>
        trs.map((tr) => [
          tr.children[0].textContent!.trim(),
          tr.children[1].textContent!.trim(),
        ])
      );
    const classes = await page
      .locator(`[data-map-ind="${key}"] .map-classes li`)
      .allTextContents();
    const order = (v: string) =>
      isClass
        ? classes.map((c) => c.trim()).indexOf(v)
        : Number(v.replace(/,/g, ""));
    const valued = rows.filter(([, v]) => v !== "データなし");
    const max = Math.max(...valued.map(([, v]) => order(v)));
    const min = Math.min(...valued.map(([, v]) => order(v)));
    const text = (await readout.textContent())!;
    for (const [role, target] of [
      ["最大", max],
      ["最小", min],
    ] as const) {
      const names = valued.filter(([, v]) => order(v) === target);
      const m = new RegExp(`${role}が(\\S+?)(ほか(\\d+)市町村)?\\(`).exec(text);
      expect(m, `${key} ${role}: ${text}`).toBeTruthy();
      expect(names.map(([n]) => n)).toContain(m![1]);
      expect(Number(m![3] ?? 0)).toBe(names.length - 1);
    }
  }
  await page.selectOption("#map-select", "那覇市");
  await expect(readout.locator("b")).toHaveText("那覇市");
  await page.selectOption("#map-select", "");
  await expect(readout).toContainText("最大が");
  await expect(readout.locator("b")).toHaveCount(0);
});

/** 札の指す点(画面の位置)。札の left・top は stage の中の位置 */
async function tagPoint(page: Page, which: "hi" | "lo" | "sel") {
  return page.evaluate((w) => {
    const tag = document.querySelector<HTMLElement>(`[data-map-tag='${w}']`)!;
    const s = document.getElementById("hero-stage")!.getBoundingClientRect();
    return {
      x: s.left + parseFloat(tag.style.left),
      y: s.top + parseFloat(tag.style.top),
      on: tag.dataset.on === "true",
      text: tag.textContent ?? "",
    };
  }, which);
}

test("地図の島を押して離すと選び、ドラッグでは選ばない。地図の章へ進みきる前は、押しても選ばない", async ({
  page,
}) => {
  await openMap(page);
  const hi = await tagPoint(page, "hi");
  expect(hi.on, "最大の札が出ている").toBe(true);
  const name = /最大 (\S+?)(ほか\d+市町村)? /.exec(hi.text)![1];
  const readout = page.locator("[data-map-readout]");
  // ドラッグ(押して 20px 動かして離す)では選ばない
  await page.mouse.move(hi.x, hi.y);
  await page.mouse.down();
  await page.mouse.move(hi.x + 20, hi.y, { steps: 4 });
  await page.mouse.up();
  await expect(readout.locator("b")).toHaveCount(0);
  // 押して離すと選ぶ
  await page.mouse.click(hi.x, hi.y);
  await expect(readout.locator("b")).toHaveText(name);
  await expect(page.locator("#map-select")).toHaveValue(name);
  await expect(page.locator("[data-map-tag='sel']")).toHaveAttribute(
    "data-on",
    "true"
  );
  await expect(page.locator("[data-map-tag='sel']")).toContainText(name);
  // 選んだ市町村と同じ市町村を指す最大の札は出さない
  await expect(page.locator("[data-map-tag='hi']")).toHaveAttribute(
    "data-on",
    "false"
  );
  // 進みきる前(少し戻した位置)では、押しても選ばない
  await page.selectOption("#map-select", "");
  await page.evaluate(() => scrollBy({ top: -80, behavior: "instant" }));
  await settled(page);
  const at = await tagPoint(page, "hi");
  await page.mouse.click(hi.x, hi.y);
  await page.mouse.click(at.x, at.y);
  await expect(readout.locator("b")).toHaveCount(0);
});

test("凡例の両端は指標の最小と最大の値で、段で塗る指標は meta.json の区切りと 0 の段を持ち、階級の指標は CSV の階級をすべて持ち、欠けた市町村があれば「データなし」の見本がある", async ({
  page,
}) => {
  await page.goto("/");
  const scene = (await (await page.request.get("/hero/scene.json")).json()) as {
    indicators: Array<{ key: string; t: Record<string, number> }>;
  };
  // 島の色は、位置 t を rampColor に通した色(hero-map.ts)。見本の色をこれと比べる
  const rgb = (hex: string) =>
    `rgb(${[1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)).join(", ")})`;
  let stepped = 0;
  for (const key of indicatorKeys) {
    const block = page.locator(`[data-map-ind="${key}"]`);
    const { t } = scene.indicators.find((i) => i.key === key)!;
    const swatches = await block
      .locator("li .map-swatch")
      .evaluateAll((els) =>
        els.map((el) => getComputedStyle(el).backgroundColor)
      );
    const table = await page.locator(`#map-${key}-values`).evaluate((el) => ({
      dataset: (el as HTMLElement).dataset.dataset!,
      column: (el as HTMLElement).dataset.column!,
      unit:
        /^値\((.+)\)$/.exec(
          el.querySelectorAll("thead th")[1].textContent!.trim()
        )?.[1] ?? "",
    }));
    const breaks = breaksOf(table.dataset, table.column);
    const steps = (await block.locator(".map-steps li").allTextContents()).map(
      (s) => s.trim()
    );
    expect(steps.length > 0, `${key} の段の凡例`).toBe(breaks !== undefined);
    const values = await page
      .locator(`#map-${key}-values tbody td.num`)
      .allTextContents();
    const valued = values.filter((v) => v !== "データなし");
    const classes = await block.locator(".map-classes li").allTextContents();
    if (classes.length) {
      expect(new Set(classes.map((c) => c.trim()))).toEqual(new Set(valued));
      expect(new Set(swatches).size).toBe(classes.length);
      const cell = csvOf(table.dataset, table.column);
      for (const name of municipalities.filter((n) => cell(n) !== "")) {
        const k = classes.findIndex((c) => c.trim() === cell(name));
        expect(swatches[k], `${key}: ${name} ${cell(name)}`).toBe(
          rgb(rampColor(t[name]))
        );
      }
    } else if (breaks) {
      stepped += 1;
      const cell = csvOf(table.dataset, table.column);
      const max = valued.reduce((a, b) => (Number(b) > Number(a) ? b : a));
      expect(steps).toEqual(expectedSteps(breaks, max, table.unit));
      await expect(block.locator(".map-ramp-values")).toHaveCount(0);
      // どの市町村も、凡例の文字が示す段の色の位置(0〜1)で塗る。値の無い市町村は位置を持たない
      for (const name of municipalities) {
        const v = cell(name);
        if (v === "") {
          expect(t[name], name).toBeUndefined();
          continue;
        }
        expect(
          stepsContaining(steps, Number(v)).map((k) => k / (steps.length - 1)),
          `${name} ${v}`
        ).toEqual([t[name]]);
      }
      // 見本の色は、その段の位置の島の色
      expect(swatches).toEqual(
        steps.map((_, k) => rgb(rampColor(k / (steps.length - 1))))
      );
      expect(new Set(swatches).size).toBe(steps.length);
    } else {
      const nums = valued.map((v) => Number(v.replace(/,/g, "")));
      const ends = await block
        .locator(".map-ramp-values span")
        .allTextContents();
      const unit =
        /^値\((.+)\)$/.exec(
          (await page
            .locator(`#map-${key}-values thead th`)
            .nth(1)
            .textContent())!.trim()
        )?.[1] ?? "";
      const byNum = (n: number) =>
        valued.find((v) => Number(v.replace(/,/g, "")) === n)!;
      expect(ends).toEqual([
        `${byNum(Math.min(...nums))}${unit}`,
        `${byNum(Math.max(...nums))}${unit}`,
      ]);
    }
    expect(await block.locator(".map-none").count()).toBe(
      values.length > valued.length ? 1 : 0
    );
  }
  expect(stepped, "段で塗る指標").toBeGreaterThan(0);
});

test("「全体」を選んだまま 860px 以下へ縮むと本島へ移り、「全体」にあったフォーカスが「本島」へ移る", async ({
  page,
}) => {
  await openMap(page, 1280, 800);
  const all = page.locator('[data-region="all"]');
  await all.click();
  await all.focus();
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await page.setViewportSize({ width: 800, height: 800 });
  const main = page.locator('[data-region="main"]');
  await expect(main).toHaveAttribute("aria-pressed", "true");
  await expect(all).toBeHidden();
  await expect(main).toBeFocused();
});

test("「全体」を押さずにフォーカスだけ置いたまま 860px 以下へ縮むと、範囲は変えず、押している範囲のボタンへフォーカスが移る", async ({
  page,
}) => {
  await openMap(page, 1280, 800);
  const daito = page.locator('[data-region="daito"]');
  await daito.click();
  const all = page.locator('[data-region="all"]');
  await all.focus();
  await expect(all).toHaveAttribute("aria-pressed", "false");
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(all).toBeHidden();
  await expect(daito).toHaveAttribute("aria-pressed", "true");
  await expect(daito).toBeFocused();
});

for (const forcedColors of ["none", "active"] as const) {
  test(`押している範囲と指標のボタンも、キーボードでフォーカスすると輪郭が変わり、外側に 2px 以上の線が出る(強制カラー: ${forcedColors})`, async ({
    page,
  }) => {
    // WebKit は forced-colors: active のメディアクエリには当たるが、色そのものは置き換えない。輪郭の規則はメディアクエリの中の
    // CSS なので、WebKit でも回る
    await page.emulateMedia({ forcedColors });
    await openMap(page, 1280, 800);
    // 強制カラーでは、塗り(Highlight)と見分けられる CanvasText の線
    const canvasText = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "CanvasText";
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    });
    for (const sel of [
      '[data-region][aria-pressed="true"]',
      '[data-ind][aria-pressed="true"]',
    ]) {
      const b = page.locator(sel);
      const look = () =>
        b.evaluate((el) => {
          const s = getComputedStyle(el);
          return {
            style: s.outlineStyle,
            width: parseFloat(s.outlineWidth),
            color: s.outlineColor,
            offset: parseFloat(s.outlineOffset),
          };
        });
      await b.evaluate((el) => (el as HTMLElement).blur());
      const before = await look();
      // 1 つ前の要素から Tab で移る(マウスで押したフォーカスでは :focus-visible にならない)
      await b.evaluate((el) => {
        const prev = document.createElement("button");
        prev.dataset.probe = "";
        el.before(prev);
        prev.focus();
      });
      await page.keyboard.press(tabKey());
      await expect(b).toBeFocused();
      const after = await look();
      await page.evaluate(() =>
        document.querySelector("[data-probe]")!.remove()
      );
      expect(after, sel).not.toEqual(before);
      expect(after.style, sel).not.toBe("none");
      expect(after.width, sel).toBeGreaterThanOrEqual(2);
      expect(after.offset, sel).toBeGreaterThanOrEqual(0);
      if (forcedColors === "active") expect(after.color, sel).toBe(canvasText);
    }
  });
}

for (const [width, height] of [
  [1280, 600],
  [1280, 720],
  [1366, 768],
]) {
  test(`${width}×${height}px で、指標のボタンが 44px 以上あり、パネルの中を Tab で移るとどの要素も画面の中に見える`, async ({
    page,
  }) => {
    await openMap(page, width, height);
    for (const b of await page.locator("[data-ind]").all())
      expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // 表を開いて、パネルの見出しの前から Tab で進む
    await page.locator(`[data-map-ind="${indicatorKeys[0]}"] summary`).click();
    await page.locator('[data-region="main"]').focus();
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const box = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || !el.closest("[data-map-panel]")) return null;
        const r = el.getBoundingClientRect();
        return {
          id: `${el.tagName}:${el.textContent?.trim().slice(0, 30)}:${r.top}`,
          top: r.top,
          bottom: r.bottom,
          vh: innerHeight,
        };
      });
      if (!box) break;
      seen.add(box.id);
      expect(box.top, box.id).toBeGreaterThanOrEqual(0);
      expect(box.bottom, box.id).toBeLessThanOrEqual(box.vh);
      await page.keyboard.press(tabKey());
    }
    expect(seen.size).toBeGreaterThan(20);
  });
}

/**
 * 地図と操作の帯の見え方: 地図の見える割合(パネルが左に並ぶ画面は幅、それ以外は高さ)と、操作の要素(押している範囲と
 * 指標・選択欄・読み取り欄。選ぶ前は帯のすぐ下の要約の文)のうち、画面(ヘッダーの下)からはみ出すか、ほかの要素に覆われているもの
 */
const dockState = (page: Page) =>
  page.evaluate((query) => {
    const header = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--header-h")
    );
    const panel = document
      .querySelector("[data-map-panel]")!
      .getBoundingClientRect();
    const side = matchMedia(query).matches;
    const map = side
      ? (innerWidth - panel.right) / innerWidth
      : (panel.top - header) / innerHeight;
    const hidden: string[] = [];
    // 選ぶ前の最大と最小の文は、狭い画面では帯の外の要約の文に出る(読み取り欄は読み上げだけ)
    const readout = document.querySelector(".map-readout-value")
      ? "[data-map-readout]"
      : "[data-map-summary]";
    for (const sel of [
      ".map-regions [aria-pressed=true]",
      ".map-inds [aria-pressed=true]",
      "#map-select",
      readout,
    ]) {
      const el = document.querySelector(sel)!;
      const r = el.getBoundingClientRect();
      const row = el.parentElement!.getBoundingClientRect();
      // 見る点は、要素の見えている幅(横に送る指標の列では、列の見えている所)を 5 等分した位置と両端の近く
      const x0 = Math.max(r.left, row.left) + 2;
      const x1 = Math.min(r.right, row.right) - 2;
      const xs = [0, 0.25, 0.5, 0.75, 1].map((f) => x0 + (x1 - x0) * f);
      const covered = xs.some((x) =>
        [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2].some((y) => {
          const hit = document.elementFromPoint(x, y);
          return !hit || !(hit === el || el.contains(hit));
        })
      );
      if (
        r.top < header - 0.5 ||
        r.bottom > innerHeight + 0.5 ||
        r.left < row.left - 0.5 ||
        r.right > row.right + 0.5 ||
        covered
      )
        hidden.push(sel);
    }
    return { side, map, hidden };
  }, SIDE_QUERY);

for (const [width, height] of [
  [390, 844],
  [375, 667],
  [360, 640],
  [320, 568],
  [768, 1024],
  [844, 390],
  [667, 375],
]) {
  test(`${width}×${height}px の地図の章では、選択欄・指標・表の「地図で示す」で選んでも、パネルの中を送っても、地図と操作の帯が見えたまま、ページがスクロールしない`, async ({
    page,
  }) => {
    await openMap(page, width, height);
    const expectDock = async (step: string) => {
      const s = await dockState(page);
      expect(s.hidden, `${step}: 隠れた操作`).toEqual([]);
      // 縦長の画面は地図が高さの 4 割以上、横長の画面(パネルが左)は幅の半分以上
      expect(s.map, `${step}: 地図の割合`).toBeGreaterThanOrEqual(
        s.side ? 0.5 : 0.4
      );
    };
    await expectDock("地図の章に着いたとき");
    const y = await page.evaluate(() => scrollY);
    const select = page.locator("#map-select");
    const readout = page.locator("[data-map-readout]");
    await select.focus();
    await select.selectOption("名護市");
    await expect(readout).toContainText("名護市");
    await page.waitForTimeout(400);
    await expect(select).toBeFocused();
    await expectDock("選択欄で選んだ後");
    // 最後の指標(狭い画面では横に送る列の外)を押すと、列が送られてその指標が見える(列の外のボタンを押す形は、
    // キーボードの Enter と同じく、ページの中で押す。Playwright のクリックは先にボタンを画面へ送ってしまう)
    const last = page.locator(".map-inds button").last();
    await last.evaluate((b: HTMLButtonElement) => {
      b.parentElement!.scrollTo({ left: 0 });
      b.click();
    });
    await expect(last).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(600);
    await expectDock("最後の指標を押した後");
    // パネルの中を表まで送り、表の「地図で示す」で選ぶ
    const key = await last.getAttribute("data-ind");
    const block = page.locator(`[data-map-ind="${key}"]`);
    // 表を開く(低い画面では summary が見える所の外にあり、Playwright のクリックはページごと送るので、ページの中で開く)
    await block.locator("details").evaluate((d: HTMLDetailsElement) => {
      d.open = true;
    });
    const pick = block.locator('[data-pick="那覇市"]');
    // 指で送るのと同じく、表の枠とパネルだけを送って、ボタンを帯の下の見えている所の中ほどへ出してから押す
    await pick.evaluate((b) => {
      const table = b.closest<HTMLElement>(".map-table")!;
      table.scrollTop +=
        b.getBoundingClientRect().top - table.getBoundingClientRect().top - 48;
      const panel = b.closest<HTMLElement>("[data-map-panel]")!;
      const dock = panel.querySelector("[data-map-dock]")!;
      for (let i = 0; i < 2; i++) {
        const top = Math.max(
          panel.getBoundingClientRect().top,
          dock.getBoundingClientRect().bottom
        );
        const bottom = Math.min(
          panel.getBoundingClientRect().bottom,
          innerHeight
        );
        const r = b.getBoundingClientRect();
        panel.scrollTop += (r.top + r.bottom) / 2 - (top + bottom) / 2;
      }
    });
    await expect(pick).toBeInViewport({ ratio: 1 });
    await pick.click();
    await expect(page.locator("[data-map-readout] b")).toHaveText("那覇市");
    await page.waitForTimeout(400);
    await expectDock("パネルを送って表で選んだ後");
    expect(await page.evaluate(() => scrollY), "ページの位置").toBe(y);
  });
}

/**
 * 横に送る指標の列: 列の幅(w)と、右端の溶ける所(2rem。global.css の .map-inds)の幅、ボタンごとの列の中の位置(列の左端からの
 * 距離)と、ボタンの見えている所の中央で、ほかの要素に覆われていないか
 */
const indRow = (page: Page) =>
  page.evaluate(() => {
    const row = document.querySelector<HTMLElement>(".map-inds")!;
    const box = row.getBoundingClientRect();
    const fade =
      2 * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const buttons = [...row.querySelectorAll<HTMLElement>("button")].map(
      (b) => {
        const r = b.getBoundingClientRect();
        const x0 = Math.max(r.left, box.left) + 2;
        const x1 = Math.min(r.right, box.right - fade) - 2;
        const hit =
          x1 > x0
            ? document.elementFromPoint((x0 + x1) / 2, (r.top + r.bottom) / 2)
            : null;
        return {
          text: b.textContent!.trim().slice(0, 12),
          left: r.left - box.left,
          right: r.right - box.left,
          covered: x1 > x0 && !(hit === b || b.contains(hit)),
          focused: document.activeElement === b,
        };
      }
    );
    return { w: row.clientWidth, fade, buttons };
  });

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [390, 844],
  [414, 896],
]) {
  test(`${width}×${height}px で、どの指標を押してから列を先頭へ戻しても、列の右端に途中で切れた指標があり、どの指標も覆われない`, async ({
    page,
  }) => {
    await openMap(page, width, height);
    expect(await page.locator(".map-inds button").count()).toBe(8);
    for (let i = 0; i < 8; i++) {
      await page
        .locator(".map-inds button")
        .nth(i)
        .evaluate((b: HTMLButtonElement) => b.click());
      await page.waitForTimeout(600);
      await page.evaluate(() =>
        document
          .querySelector(".map-inds")!
          .scrollTo({ left: 0, behavior: "instant" })
      );
      await page.waitForTimeout(100);
      const s = await indRow(page);
      // 溶ける所より左から始まり、列の右端の外へ 8px 以上出る指標(map-chapter-client.ts の fitInds は、溶ける所より 24px
      // 以上左から始まる幅を探すが、320px のように余白の足し方では届かない幅もある)
      const cut = s.buttons.filter(
        (b) => b.left < s.w - s.fade && b.right >= s.w + 8
      );
      expect(cut.length, `${i + 1} 番目を押した後: 切れた指標`).toBe(1);
      expect(
        s.buttons.filter((b) => b.covered).map((b) => b.text),
        `${i + 1} 番目を押した後: 覆われた指標`
      ).toEqual([]);
    }
  });
}

for (const [width, height] of [
  [390, 844],
  [375, 667],
  [320, 568],
]) {
  test(`${width}×${height}px で、キーボードで指標を移ると、フォーカスした指標が列の見えている所(右端の溶ける所の手前)に収まり、覆われない`, async ({
    page,
  }) => {
    await openMap(page, width, height);
    const n = await page.locator(".map-inds button").count();
    for (const pressed of [0, n - 1]) {
      await page
        .locator(".map-inds button")
        .nth(pressed)
        .evaluate((b: HTMLButtonElement) => b.click());
      await page.waitForTimeout(600);
      await page.locator("[data-region]:visible").last().focus();
      const check = async (step: string) => {
        const s = await indRow(page);
        const f = s.buttons.find((b) => b.focused);
        if (!f) return false;
        expect(f.left, `${step} ${f.text}: 左端`).toBeGreaterThanOrEqual(-0.5);
        expect(f.right, `${step} ${f.text}: 右端`).toBeLessThanOrEqual(
          s.w - s.fade + 0.5
        );
        expect(f.covered, `${step} ${f.text}: 覆われた`).toBe(false);
        return true;
      };
      let seen = 0;
      for (let i = 0; i < n; i++) {
        await page.keyboard.press(tabKey());
        if (!(await check(`${pressed + 1} 番目を押して Tab`))) break;
        seen++;
      }
      expect(seen, "Tab で移った指標の数").toBe(n);
      // 選択欄へ出てから Shift+Tab で戻る
      await page.keyboard.press(tabKey());
      seen = 0;
      for (let i = 0; i < n; i++) {
        await page.keyboard.press(tabKey(true));
        if (!(await check(`${pressed + 1} 番目を押して Shift+Tab`))) break;
        seen++;
      }
      expect(seen, "Shift+Tab で移った指標の数").toBe(n);
    }
  });
}

test("帯の下に読む所が残らない低い画面(568×260px)では、操作の帯を貼り付けずにパネルと一緒に流し、高い画面(390×844px)では貼り付ける", async ({
  page,
}) => {
  const dock = () =>
    page.evaluate(() => {
      const d = document.querySelector<HTMLElement>("[data-map-dock]")!;
      const panel = d.closest<HTMLElement>("[data-map-panel]")!;
      return {
        fixed: d.hasAttribute("data-static"),
        position: getComputedStyle(d).position,
        padding: panel.style.getPropertyValue("--map-dock-h"),
        height: d.offsetHeight,
      };
    });
  await openMap(page, 568, 260);
  expect(await dock()).toMatchObject({
    fixed: true,
    position: "relative",
    padding: "0px",
  });
  await openMap(page, 390, 844);
  const tall = await dock();
  expect(tall).toMatchObject({ fixed: false, position: "sticky" });
  expect(tall.padding).toBe(`${tall.height}px`);
});

/** ルートの文字の大きさを変える(rem で組む帯・パネル・文と、rem で書いた帯の @container が追う) */
const rootFont = (page: Page, px: number) =>
  page.addStyleTag({ content: `html { font-size: ${px}px !important; }` });

// 最大と最小の文(.map-summary)は文節の組(.map-phrase)ごとに次の行へ送る。既定の文字の大きさでは組の中で折れず
// (「です。」だけの行を作らない)、文字を大きくして組が 1 行に入りきらないときは、組の中の文節の箱(.map-sub)の間で折って
// 画面からはみ出さない(「(0%未満)です。」のような値と語尾の箱の中では折らない)
for (const [width, height] of [
  [320, 568],
  [375, 667],
]) {
  for (const font of [0, 24]) {
    test(`${width}×${height}px${font ? `・文字 ${font}px` : ""} で、どの範囲と指標でも、最大と最小の文が${font ? "パネルの幅からはみ出さない" : "組の中で折れない"}`, async ({
      page,
    }) => {
      await openMap(page, width, height);
      if (font) await rootFont(page, font);
      const regions = page.locator("[data-region]:visible");
      const inds = page.locator(".map-inds button");
      const nRegions = await regions.count();
      const nInds = await inds.count();
      expect(nRegions).toBeGreaterThan(1);
      expect(nInds).toBe(8);
      let checked = 0;
      for (let r = 0; r < nRegions; r++) {
        await regions.nth(r).evaluate((b: HTMLButtonElement) => b.click());
        for (let i = 0; i < nInds; i++) {
          await inds.nth(i).evaluate((b: HTMLButtonElement) => b.click());
          const s = await page.evaluate(() => {
            const sum =
              document.querySelector<HTMLElement>("[data-map-summary]")!;
            const box = sum.getBoundingClientRect();
            const right =
              box.right - parseFloat(getComputedStyle(sum).paddingRight);
            const panel = sum.closest<HTMLElement>("[data-map-panel]")!;
            // 要素の中の文字が並ぶ行の数(文字の矩形の上端を、4px より近いものは同じ行として数える。箱の矩形は数えない)
            const lines = (el: Element) => {
              const tops: number[] = [];
              const walker = document.createTreeWalker(
                el,
                NodeFilter.SHOW_TEXT
              );
              for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                const range = document.createRange();
                range.selectNodeContents(n);
                for (const q of range.getClientRects())
                  if (q.width > 0 && !tops.some((t) => Math.abs(t - q.top) < 4))
                    tops.push(q.top);
              }
              return tops.length;
            };
            const left =
              box.left + parseFloat(getComputedStyle(sum).paddingLeft);
            // 組を 1 行に並べたときの幅(組の中の文節の箱は、それぞれ 1 行に収まるので、箱の幅を足す)
            const natural = (el: Element) =>
              [...el.querySelectorAll(".map-sub")].reduce(
                (w, sub) => w + sub.getBoundingClientRect().width,
                0
              );
            return {
              text: sum.textContent!.trim(),
              panelOver: panel.scrollWidth - panel.clientWidth,
              groups: [...sum.querySelectorAll(".map-phrase")].map((p) => ({
                text: p.textContent!,
                lines: lines(p),
                over: p.getBoundingClientRect().right - right,
                fits: natural(p) <= right - left - 0.5,
              })),
              // 組の中の文節の箱(.map-sub)ごとの行の数。組が入りきらないときも、箱の間でだけ折る
              subs: [...sum.querySelectorAll(".map-sub")].map((p) => ({
                text: p.textContent!,
                lines: lines(p),
              })),
            };
          });
          expect(s.groups.length, s.text).toBeGreaterThan(1);
          if (font) {
            expect(
              s.panelOver,
              `${s.text} のパネルの横のはみ出し`
            ).toBeLessThanOrEqual(0);
            for (const g of s.groups) {
              expect(g.over, `${g.text} の右端`).toBeLessThanOrEqual(0.5);
              // 1 行に入る組は、文字が大きくても組の中で折らない
              if (g.fits) expect(g.lines, `${g.text} の行の数`).toBe(1);
            }
            expect(
              s.groups.some((g) => g.fits),
              "1 行に入る組がある"
            ).toBe(true);
            expect(s.subs.length).toBeGreaterThan(s.groups.length);
            for (const b of s.subs)
              expect(b.lines, `${b.text} の行の数`).toBe(1);
          } else {
            for (const g of s.groups)
              expect(g.lines, `${g.text} の行の数`).toBe(1);
          }
          checked++;
        }
      }
      expect(checked).toBe(nRegions * nInds);
    });
  }
}

// 狭い画面で市町村を選ぶと、選択欄の右に値の枠を並べ、値の上に指標の名前を添える。選択欄にはいちばん長い市町村名が入る幅を
// 残し、値の枠に入らない指標の名前は末尾を省いて 1 行に収める。文字を大きくして並ばないときは、値の枠を選択欄の下の段に送る
for (const [width, height, font] of [
  [320, 568, 0],
  [375, 667, 0],
  [320, 568, 24],
]) {
  test(`${width}×${height}px${font ? `・文字 ${font}px` : ""} で、どの指標でも、選んだ市町村の名前が選択欄に収まり、値の枠の指標名が 1 行で帯からはみ出さない`, async ({
    page,
  }) => {
    await openMap(page, width, height);
    if (font) await rootFont(page, font);
    const inds = page.locator(".map-inds button");
    expect(await inds.count()).toBe(8);
    // いちばん長い名前の市町村を選ぶ
    const longest = await page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLOptionElement>("#map-select option")]
          .filter((o) => o.value)
          .map((o) => o.textContent!.trim())
          .sort((a, b) => b.length - a.length)[0]
    );
    await page.locator("#map-select").selectOption({ label: longest });
    let cuts = 0;
    for (let i = 0; i < 8; i++) {
      await inds.nth(i).evaluate((b: HTMLButtonElement) => b.click());
      await page.waitForTimeout(100);
      const s = await page.evaluate(() => {
        const sel = document.querySelector<HTMLSelectElement>("#map-select")!;
        const cs = getComputedStyle(sel);
        const ctx = document.createElement("canvas").getContext("2d")!;
        ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const name = sel.selectedOptions[0].textContent!.trim();
        const dock = document.querySelector<HTMLElement>("[data-map-dock]")!;
        const dockBox = dock.getBoundingClientRect();
        const ro = document
          .querySelector<HTMLElement>("[data-map-readout]")!
          .getBoundingClientRect();
        const cap = document.querySelector<HTMLElement>(".map-readout-cap")!;
        const capCs = getComputedStyle(cap);
        return {
          name,
          room:
            sel.clientWidth -
            parseFloat(cs.paddingLeft) -
            parseFloat(cs.paddingRight),
          need: ctx.measureText(name).width,
          capText: cap.textContent,
          capLines:
            cap.getBoundingClientRect().height / parseFloat(capCs.lineHeight),
          // 入らない指標名は、箱の外へ出さずに末尾を省く
          capCut: cap.scrollWidth > cap.clientWidth + 0.5,
          capClipped:
            capCs.overflowX === "hidden" && capCs.textOverflow === "ellipsis",
          over:
            ro.right -
            (dockBox.right - parseFloat(getComputedStyle(dock).paddingRight)),
          below: ro.top >= sel.getBoundingClientRect().bottom - 0.5,
        };
      });
      expect(
        s.room,
        `${s.capText} の選択欄の ${s.name}`
      ).toBeGreaterThanOrEqual(s.need - 0.5);
      expect(s.capLines, `${s.capText} の行の数`).toBeLessThanOrEqual(1.05);
      if (s.capCut) {
        cuts++;
        expect(s.capClipped, `${s.capText} の末尾の省き`).toBe(true);
      }
      expect(s.over, `${s.capText} の値の枠の右端`).toBeLessThanOrEqual(0.5);
      // 文字を大きくした 320px では、値の枠は選択欄の下の段に入る
      if (font) expect(s.below, `${s.capText} の値の枠の段`).toBe(true);
    }
    // 既定の文字の 320px では、省く指標名がある(省きの検査が空回りしていない)
    if (!font && width === 320) expect(cuts).toBeGreaterThan(0);
  });
}

// 値の字が値の枠の列に入らないとき(「データなし」など)は、値を省かずに値の枠を選択欄の下の段へ送り、ページへの矢印に
// 重ねない。帯の中身の幅が 16.5〜17.8rem の間(横向きの 667×375px、縦向きの 300px、文字を大きくした縦向き)で起きていた。
// 低い横長の画面の横幅 690px まで(667×375・646×375)は、値によらず値の枠をいつも下の段に置き、選ぶ前から帯の中を
// 詰めておくので、どれを選んでも帯の中の範囲のボタン・押している指標・選択欄が動かない。ほかの画面では、下の段へ送るのは
// 値の字が入らないときだけで、送った後に入る値を選べば元に戻り、帯の貼り付きも戻る
for (const [width, height, font] of [
  [667, 375, 0],
  [646, 375, 0],
  [300, 600, 0],
  [390, 844, 21],
]) {
  test(`${width}×${height}px${font ? `・文字 ${font}px` : ""} で、どの指標と市町村でも、値の字が値の枠からはみ出さず矢印に重ならない`, async ({
    page,
  }) => {
    test.slow();
    await openMap(page, width, height);
    if (font) await rootFont(page, font);
    const inds = page.locator(".map-inds button");
    expect(await inds.count()).toBe(8);
    const names = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLOptionElement>("#map-select option")]
        .filter((o) => o.value)
        .map((o) => o.value)
    );
    expect(names.length).toBe(41);
    const fixed = width >= 560 && width <= 690 && height <= 480;
    const layout = () =>
      page.evaluate(() => {
        const dock = document.querySelector<HTMLElement>("[data-map-dock]")!;
        const d = dock.getBoundingClientRect();
        const at = (el: Element | null) => {
          const r = el!.getBoundingClientRect();
          return `${Math.round(r.top - d.top)}/${Math.round(r.height)}/${Math.round(r.width)}`;
        };
        return [
          at(dock.querySelector(".map-regions button")),
          at(dock.querySelector(".map-select")),
        ].join(" ");
      });
    // 選ぶ前の帯の中の並び(範囲のボタンと選択欄の位置・高さ・幅)
    const before = await layout();
    let checked = 0;
    let stacked = 0;
    for (let i = 0; i < 8; i++) {
      await inds.nth(i).evaluate((b: HTMLButtonElement) => b.click());
      const r = await page.evaluate(async (names) => {
        const sel = document.querySelector<HTMLSelectElement>("#map-select")!;
        const out: {
          name: string;
          text: string;
          over: number;
          onArrow: number;
          below: boolean;
          stuck: boolean;
          layout: string;
        }[] = [];
        for (const name of names) {
          sel.value = name;
          sel.dispatchEvent(new Event("change", { bubbles: true }));
          await new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r))
          );
          const dock = document.querySelector<HTMLElement>("[data-map-dock]")!;
          const v = dock.querySelector<HTMLElement>(".map-readout-value")!;
          const range = document.createRange();
          range.selectNodeContents(v);
          const textRight = range.getBoundingClientRect().right;
          const a = dock.querySelector<HTMLElement>(".map-readout-link a");
          const d = dock.getBoundingClientRect();
          const at = (el: Element | null) => {
            const r = el!.getBoundingClientRect();
            return `${Math.round(r.top - d.top)}/${Math.round(r.height)}/${Math.round(r.width)}`;
          };
          const sel2 = dock.querySelector<HTMLElement>(".map-select")!;
          out.push({
            name,
            text: v.textContent!,
            over: textRight - v.getBoundingClientRect().right,
            onArrow: a ? textRight - a.getBoundingClientRect().left : -1,
            below:
              v.closest(".map-readout")!.getBoundingClientRect().top >=
              sel2.getBoundingClientRect().bottom - 1,
            stuck: getComputedStyle(dock).position !== "sticky",
            layout: [
              at(dock.querySelector(".map-regions button")),
              at(sel2),
            ].join(" "),
          });
        }
        return out;
      }, names);
      for (const x of r) {
        expect(
          x.over,
          `${x.name} の ${x.text} が値の枠を越える幅`
        ).toBeLessThanOrEqual(0.5);
        expect(
          x.onArrow,
          `${x.name} の ${x.text} が矢印に入る幅`
        ).toBeLessThanOrEqual(0.5);
        checked++;
        if (x.below) stacked++;
        if (fixed) {
          // どれを選んでも、帯の中は選ぶ前と同じ並びのまま
          expect(x.below, `${x.name} の ${x.text} の値の枠の段`).toBe(true);
          expect(x.layout, `${x.name} の ${x.text} を選んだ後の帯の中`).toBe(
            before
          );
        } else {
          // 下の段へ送るのは入らない値(2026-12 のデータでは「データなし」の 1 組だけ)。送った後に入る値を選べば元に戻る
          expect(x.below, `${x.name} の ${x.text} の値の枠の段`).toBe(
            x.text === "データなし"
          );
          // 帯が流れるのは、下の段へ送って帯が高くなったときだけ。入る値を選べば貼り付きに戻る
          if (x.stuck)
            expect(x.below, `${x.name} の ${x.text} で帯が流れる`).toBe(true);
        }
      }
    }
    expect(checked).toBe(8 * 41);
    // 「データなし」は、どの寸法でも下の段へ送られる(送り方の検査が空回りしていない)
    expect(stacked).toBeGreaterThan(0);
  });
}

// 低い横向きの画面(iPhone SE の 1 代目の横向きなど)で市町村を選ぶと、値の枠が選択欄の下の段に入る。帯の中を詰めて
// 低く保ち、パネルの中を送っても帯が貼り付いたまま値が見える
for (const [width, height] of [
  [568, 320],
  [640, 360],
  [667, 375],
  [690, 375],
]) {
  test(`${width}×${height}px で市町村を選んでパネルを送っても、帯が貼り付いて値が見えたまま`, async ({
    page,
  }) => {
    await openMap(page, width, height);
    await page.locator("#map-select").selectOption({ label: "那覇市" });
    await page.waitForTimeout(200);
    const s = await page.evaluate(async () => {
      const dock = document.querySelector<HTMLElement>("[data-map-dock]")!;
      const panel = dock.closest<HTMLElement>("[data-map-panel]")!;
      const box = dock.querySelector<HTMLElement>(".map-readout")!;
      const sel = dock.querySelector<HTMLElement>(".map-select")!;
      const below =
        box.getBoundingClientRect().top >=
        sel.getBoundingClientRect().bottom - 0.5;
      // 押している指標を列の外へ送ったとき、どの指標の値かを示すのは値の左の指標名だけ
      const cap = box.querySelector<HTMLElement>(".map-readout-cap");
      const val = box.querySelector<HTMLElement>(".map-readout-value")!;
      const c = cap?.getBoundingClientRect();
      const v = val.getBoundingClientRect();
      const capShown =
        !!cap &&
        !!c &&
        getComputedStyle(cap).visibility === "visible" &&
        (cap.textContent ?? "").trim() !== "" &&
        c.width >= 24 &&
        c.right <= v.left + 0.5 &&
        c.top < v.bottom &&
        c.bottom > v.top;
      panel.scrollTop = panel.scrollHeight;
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r))
      );
      const p = panel.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      return {
        below,
        capShown,
        scrolled: panel.scrollTop,
        position: getComputedStyle(dock).position,
        top: b.top - p.top,
        bottom: Math.min(p.bottom, innerHeight) - b.bottom,
        room:
          Math.min(p.bottom, innerHeight) - dock.getBoundingClientRect().bottom,
      };
    });
    expect(s.below, "値の枠が下の段にある").toBe(true);
    expect(s.capShown, "指標名が値と同じ行の左に見える").toBe(true);
    expect(s.scrolled).toBeGreaterThan(100);
    expect(s.position).toBe("sticky");
    expect(s.top, "値の枠の上端").toBeGreaterThanOrEqual(0);
    expect(s.bottom, "値の枠の下端").toBeGreaterThanOrEqual(0);
    // 帯の下に凡例や表を読む所が残る
    expect(s.room).toBeGreaterThanOrEqual(64);
  });
}

// 帯の下に 64px 残らない画面では、パネルの見える高さの 4 分の 1 以上残っていても、帯を貼り付けずに流す
// (これらの寸法では、帯の下に残るのは 4 分の 1 以上で 64px より少ない)
for (const [width, height] of [
  [568, 316],
  [667, 310],
  [700, 292],
]) {
  test(`${width}×${height}px で市町村を選ぶと、帯の下に 64px 残らないので帯が流れる`, async ({
    page,
  }) => {
    await openMap(page, width, height);
    await page.locator("#map-select").selectOption({ label: "那覇市" });
    await page.waitForTimeout(200);
    const s = await page.evaluate(() => {
      const dock = document.querySelector<HTMLElement>("[data-map-dock]")!;
      return {
        isStatic: dock.hasAttribute("data-static"),
        position: getComputedStyle(dock).position,
      };
    });
    expect(s.isStatic, "帯に data-static が付く").toBe(true);
    expect(s.position).not.toBe("sticky");
  });
}

// 帯の中を詰めるのは低い横長の画面の横幅 690px までで、691px からは詰めない(範囲のボタンは押しやすい高さのまま、値の枠は
// 選択欄の右に並ぶ)
test("691×375px では、市町村を選んでも帯の中を詰めず、値の枠が選択欄の右に並ぶ", async ({
  page,
}) => {
  await openMap(page, 691, 375);
  await page.locator("#map-select").selectOption({ label: "那覇市" });
  await page.waitForTimeout(200);
  const s = await page.evaluate(() => {
    const dock = document.querySelector<HTMLElement>("[data-map-dock]")!;
    const box = dock.querySelector<HTMLElement>(".map-readout")!;
    const sel = dock.querySelector<HTMLElement>(".map-select")!;
    return {
      region: dock
        .querySelector<HTMLElement>(".map-regions button")!
        .getBoundingClientRect().height,
      beside:
        box.getBoundingClientRect().left >=
        sel.getBoundingClientRect().right - 0.5,
    };
  });
  expect(s.region).toBeGreaterThanOrEqual(44);
  expect(s.beside, "値の枠が選択欄の右にある").toBe(true);
});

for (const [width, height] of [
  [390, 844],
  [844, 390],
]) {
  test(`${width}×${height}px で、パネルの中を Tab で進んでから Shift+Tab で戻っても、フォーカスした要素が操作の帯の下に隠れない`, async ({
    page,
  }) => {
    await openMap(page, width, height);
    await page
      .locator(`[data-map-ind="${indicatorKeys[0]}"] details`)
      .evaluate((d: HTMLDetailsElement) => {
        d.open = true;
      });
    await page.locator("#map-select").focus();
    const check = async (key: string) => {
      const s = await page.evaluate(async () => {
        // フォーカスを送る処理は focusin と、その次のフレーム(ブラウザが後から自分で送ったとき)で動くので、2 フレーム待ってから測る
        await new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done))
        );
        const el = document.activeElement as HTMLElement | null;
        if (!el || !el.closest("[data-map-panel]")) return null;
        const dock = document.querySelector("[data-map-dock]")!;
        const panel = el.closest("[data-map-panel]")!.getBoundingClientRect();
        const top = dock.contains(el)
          ? panel.top
          : Math.max(panel.top, dock.getBoundingClientRect().bottom);
        const bottom = Math.min(panel.bottom, innerHeight);
        const r = el.getBoundingClientRect();
        // 見える範囲より高い要素(表の枠)は、上端が見えていればよい
        const tall = r.bottom - r.top > bottom - top;
        const y = tall ? r.top + 4 : (r.top + r.bottom) / 2;
        const hit = document.elementFromPoint(
          r.left + Math.min(r.width / 2, 20),
          y
        );
        return {
          id: `${el.tagName}:${el.textContent?.trim().slice(0, 30)} top=${r.top.toFixed(1)}/${top.toFixed(1)} bottom=${r.bottom.toFixed(1)}/${bottom.toFixed(1)} hit=${hit?.tagName}.${hit?.className}`,
          shown:
            r.top >= top - 0.5 &&
            (tall ? r.top < bottom : r.bottom <= bottom + 0.5) &&
            !!hit &&
            (hit === el || el.contains(hit)),
        };
      });
      if (s) expect(s.shown, `${key} ${s.id}`).toBe(true);
      return s;
    };
    let n = 0;
    for (let i = 0; i < 120 && (await check("Tab")); i++, n++)
      await page.keyboard.press(tabKey());
    expect(n).toBeGreaterThan(20);
    // 最後の要素へ戻してから、上へ戻る(パネルの外へ抜けて確かめないまま終わらないよう、戻った数も数える)
    await page.keyboard.press(`Shift+${tabKey()}`);
    let m = 0;
    for (let i = 0; i < n - 1 && (await check("Shift+Tab")); i++, m++)
      await page.keyboard.press(`Shift+${tabKey()}`);
    expect(m, "Shift+Tab で確かめた数").toBe(n - 1);
  });
}

// Linux の WebKit は、Tab で移ったフォーカスを表の枠(.map-table)の中で見える位置へ送らないことがある(CI で、枠の外や
// 貼り付いた列見出しの下のリンクにフォーカスが残った)。ブラウザが送らないときを focus({ preventScroll: true }) で作り、
// スクリプトが枠の中を送ることを見る
for (const [width, height] of [
  [390, 844],
  [1280, 720],
]) {
  test(`${width}×${height}px で、ブラウザが送らなくても、表の中でフォーカスしたリンクとボタンが枠の中の列見出しの下に見える`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openMap(page, width, height);
    await page
      .locator(`[data-map-ind="${indicatorKeys[0]}"] details`)
      .evaluate((d: HTMLDetailsElement) => {
        d.open = true;
      });
    const r = await page.evaluate(async (key) => {
      const t = document.querySelector(`[data-map-ind="${key}"] .map-table`)!;
      const items = [
        ...t.querySelectorAll<HTMLElement>("tbody a, tbody button"),
      ];
      const hidden: string[] = [];
      for (const order of [items, [...items].reverse()])
        for (const el of order) {
          el.focus({ preventScroll: true });
          await new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done))
          );
          const b = t.getBoundingClientRect();
          const q = el.getBoundingClientRect();
          const head = t.querySelector("thead")!.getBoundingClientRect();
          if (
            q.top < Math.max(b.top, head.bottom) - 0.5 ||
            q.bottom > b.bottom + 0.5
          )
            hidden.push(el.textContent!.trim());
        }
      return { count: items.length, hidden };
    }, indicatorKeys[0]);
    expect(r.count).toBeGreaterThan(40);
    expect(r.hidden).toEqual([]);
  });
}

test("WebGL が使えないときは、地図の章が画面に入ると stage に選んだ指標の平面の地図を出し、範囲のボタンと凡例を場所を残して隠す", async ({
  page,
}) => {
  await blockWebGL(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await expect(stage(page)).not.toHaveAttribute("data-stage", "canvas");
  await toMap(page);
  await expect(stage(page)).toHaveAttribute("data-flat", "true");
  const flat = page.locator("#hero-stage .map-flat");
  await expect(flat.locator("svg").first()).toBeVisible();
  for (const key of [indicatorKeys[0], indicatorKeys[5]]) {
    await page.click(`[data-ind="${key}"]`);
    const expected = await (await page.request.get(`/maps/${key}.svg`)).text();
    const label = /<text[^>]*>([^<]+)<\/text>/.exec(expected)?.[1];
    expect(label, `/maps/${key}.svg の最初の文字`).toBeTruthy();
    await expect(flat).toContainText(label!);
  }
  await expect(page.locator(".map-regions")).toHaveCSS("visibility", "hidden");
  await expect(
    page.locator(`[data-map-ind="${indicatorKeys[5]}"] .map-legend`)
  ).toHaveCSS("visibility", "hidden");
  // 押せない状態で配ったボタンは、スクリプトが押せるようにしている
  await expect(page.locator("[data-ind]").first()).toBeEnabled();
  expect(errors).toEqual([]);
});

test("WebGL が使えず平面の地図を取れないときは、前の指標の地図を残さず、取れなかったことを示す。取れる指標へ替えれば出る", async ({
  page,
}) => {
  await blockWebGL(page);
  await page.route(`**/maps/${indicatorKeys[5]}.svg`, (r) => r.abort());
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await toMap(page);
  await expect(stage(page)).toHaveAttribute("data-flat", "true");
  const figure = page.locator("#hero-stage .map-flat .map-figure");
  const note = page.locator("#hero-stage .map-flat-note");
  // ほかの spec と並べて走らせると、最初の地図の取得に 5 秒を超えることがある
  await expect(figure).toHaveAttribute("data-key", indicatorKeys[0], {
    timeout: 15_000,
  });
  await page.click(`[data-ind="${indicatorKeys[5]}"]`);
  await expect(note).toContainText("読み込めませんでした");
  await expect(figure).not.toHaveAttribute("data-key", /./);
  await expect(figure.locator("svg")).toHaveCount(0);
  await page.click(`[data-ind="${indicatorKeys[1]}"]`);
  await expect(figure).toHaveAttribute("data-key", indicatorKeys[1]);
  await expect(note).not.toContainText("読み込めませんでした");
});

for (const [width, height] of [
  [390, 844],
  [768, 1024],
]) {
  test(`${width}×${height}px で WebGL が使えないとき、先頭では平面の地図を出さず、地図の章が画面に入ってから出す`, async ({
    page,
  }) => {
    await blockWebGL(page);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    // 地図の章の上端が画面の下端にちょうど接する大きさ。接しただけでは出さない
    await page.waitForTimeout(500);
    await expect(stage(page)).not.toHaveAttribute("data-flat", "true");
    await page.evaluate(() => scrollTo({ top: 40, behavior: "instant" }));
    await expect(stage(page)).toHaveAttribute("data-flat", "true");
  });
}

test("JavaScript が無効でも、パネルの見出し・最初の指標の文・平面の地図・表が読め、選べない操作は出さず、ボタンは押せない状態で配られる", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    baseURL,
  });
  await blockBeacon(context);
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator("#map-heading")).toBeVisible();
  await expect(page.locator(".map-flat-static svg").first()).toBeVisible();
  const readout = page.locator("[data-map-readout]");
  await expect(readout).toContainText("最大が");
  // 選べないので、指標のボタン・選択欄・選び方の案内・表の「地図で示す」の列は出さない
  for (const hidden of [
    ".map-inds",
    ".map-select",
    "[data-map-readout] .map-readout-hint",
  ])
    await expect(page.locator(hidden), hidden).toBeHidden();
  await expect(
    page.locator(`#map-${indicatorKeys[0]}-values thead th`).nth(2)
  ).toBeHidden();
  for (const b of await page
    .locator("[data-ind], [data-region], [data-pick]")
    .all()) {
    await expect(b).toBeDisabled();
    await expect(b).toHaveAttribute("autocomplete", "off");
  }
  // # で指した指標の表は、その指標のブロックだけを出して表を見せる(最初の指標の文と平面の地図は隠す)
  await page.goto(`/#map-${indicatorKeys[4]}-values`);
  await expect(
    page.locator(`[data-map-ind="${indicatorKeys[4]}"]`)
  ).toBeVisible();
  await expect(
    page.locator(`[data-map-ind="${indicatorKeys[0]}"]`)
  ).toBeHidden();
  await expect(readout).toBeHidden();
  await expect(page.locator(".map-flat-static")).toBeHidden();
  await expect(
    page.locator(`#map-${indicatorKeys[4]}-values`)
  ).toBeInViewport();
  await context.close();
});

for (const width of [1280, 1440, 1700]) {
  test(`JavaScript が無効で ${width}px のとき、冒頭の指標名の注記が地図の章のパネルの下に隠れない`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      baseURL,
      viewport: { width, height: 800 },
    });
    await blockBeacon(context);
    const page = await context.newPage();
    await page.goto("/");
    await toMap(page);
    await page.evaluate(() => scrollBy({ top: 300, behavior: "instant" }));
    const { key, panel } = await page.evaluate(() => ({
      key: document.querySelector(".hero-key")!.getBoundingClientRect().left,
      panel: document.querySelector("[data-map-panel]")!.getBoundingClientRect()
        .right,
    }));
    await expect(page.locator(".hero-key")).toBeVisible();
    expect(key).toBeGreaterThanOrEqual(panel);
    await context.close();
  });
}

test("#map-<key>-values で開くと、その指標を選び、表を開いて見せる。後から # を変えても追う", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/#map-${indicatorKeys[2]}-values`);
  await expect(
    page.locator(`[data-ind="${indicatorKeys[2]}"]`)
  ).toHaveAttribute("aria-pressed", "true");
  const table = page.locator(`#map-${indicatorKeys[2]}-values`);
  await expect(table).toBeVisible();
  await expect(table).toBeInViewport();
  await page.evaluate(
    (k) => (location.hash = `#map-${k}-values`),
    indicatorKeys[6]
  );
  await expect(
    page.locator(`[data-ind="${indicatorKeys[6]}"]`)
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(`#map-${indicatorKeys[6]}-values`)).toBeVisible();
  await expect(
    page.locator(`#map-${indicatorKeys[6]}-values`)
  ).toBeInViewport();
  // 就学援助の章のリンクで着いた後に別の指標へ替えてから、同じリンクをもう一度押しても(# は変わらない)、その指標へ戻る
  const link = page.locator('a[href="#map-okinawa-shugaku-enjo-values"]');
  await link.click();
  await expect(
    page.locator('[data-ind="okinawa-shugaku-enjo"]')
  ).toHaveAttribute("aria-pressed", "true");
  await page.click(`[data-ind="${indicatorKeys[0]}"]`);
  await link.click();
  await expect(
    page.locator('[data-ind="okinawa-shugaku-enjo"]')
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.locator("#map-okinawa-shugaku-enjo-values")
  ).toBeInViewport();
  // キーボードで同じリンクをもう一度押したときも、次の Tab は表の中へ進む(フォーカスの移動の起点をリンクに残さない)
  await page.click(`[data-ind="${indicatorKeys[0]}"]`);
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.locator('[data-ind="okinawa-shugaku-enjo"]')
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.locator("#map-okinawa-shugaku-enjo-values")
  ).toBeInViewport();
  await page.keyboard.press(tabKey());
  expect(
    await page.evaluate(
      () =>
        !!document.activeElement?.closest("#map-okinawa-shugaku-enjo-values")
    )
  ).toBe(true);
  // 修飾キーつきのクリック(新しいタブ・ウインドウ)は、ページの側で止めない
  const prevented = page.evaluate(
    () =>
      new Promise<boolean>((r) =>
        addEventListener("click", (e) => r(e.defaultPrevented), { once: true })
      )
  );
  await link.click({ modifiers: ["Shift"] });
  expect(await prevented).toBe(false);
  for (const p of page.context().pages()) if (p !== page) await p.close();
  // 冒頭の「島の高さの値と出典」から着くのは最初の指標の表
  await page.goto("/");
  await page.locator(".hero-more a").click();
  await expect(
    page.locator(`#map-${indicatorKeys[0]}-values`)
  ).toBeInViewport();
});

test("# の % の並びが壊れていても(#map-%-values)、エラーを出さずに立体を描き、指標は最初のまま", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/#map-%-values");
  await onCanvas(page);
  await expect(
    page.locator(`[data-ind="${indicatorKeys[0]}"]`)
  ).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

for (const width of [390, 1280]) {
  test(`${width}px で、スクリプトが動く前と後で、地図の章の見出しと選択欄の位置が変わらない`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let scripts = 0;
    await page.route(/\/_astro\/[^?]*\.js$/, async (route) => {
      scripts += 1;
      await held;
      await route.continue();
    });
    await page.goto("/", { waitUntil: "commit" });
    // スタイルシートと書体が届くのを待つ(hero.spec.ts の同じテストと同じ)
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
    const where = () =>
      page.evaluate(() =>
        ["#map-heading", "#map-select", "[data-map-readout]"].map(
          (s) =>
            document.querySelector(s)!.getBoundingClientRect().top + scrollY
        )
      );
    const before = await where();
    expect(scripts, "止めたスクリプトが無い").toBeGreaterThan(0);
    release();
    await onCanvas(page);
    await settled(page);
    expect(await where()).toEqual(before);
  });
}

/**
 * 画面を撮り、島の色(赤みが青みより強い画素。海底の段は青み、陸は灰)の画素の外接矩形を返す。
 * 撮った画像はページの中で読む(interactions.spec.ts の強制カラーの検査と同じ)
 */
async function islandBox(page: Page) {
  // パネルと札は隠して撮る(パネルの下に入った島も写り、外へ出たと分かる)。数えるのは stage の中だけ
  const style = await page.addStyleTag({
    content: "[data-map-panel], .hero-tag { visibility: hidden !important; }",
  });
  const shot = (await page.screenshot()).toString("base64");
  await style.evaluate((el) => (el as HTMLElement).remove());
  return page.evaluate(async (shot) => {
    const s = document.getElementById("hero-stage")!.getBoundingClientRect();
    const image = new Image();
    image.src = `data:image/png;base64,${shot}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const px = ctx.getImageData(0, 0, image.width, image.height).data;
    const scale = image.width / innerWidth;
    const y0 = Math.max(0, Math.round(s.top * scale));
    const y1 = Math.min(image.height, Math.round(s.bottom * scale));
    let l = Infinity,
      r = -Infinity,
      t = Infinity,
      b = -Infinity,
      n = 0;
    for (let y = y0; y < y1; y++)
      for (let x = 0; x < image.width; x++) {
        const i = (y * image.width + x) * 4;
        if (px[i] - px[i + 2] > 12 && px[i] > 60) {
          n++;
          l = Math.min(l, x);
          r = Math.max(r, x);
          t = Math.min(t, y);
          b = Math.max(b, y);
        }
      }
    return { l: l / scale, r: r / scale, t: t / scale, b: b / scale, n };
  }, shot);
}

/** 地図を見せる範囲(画面の位置): 広い画面はパネルの右、狭い画面はパネルの上 */
const mapArea = (page: Page) =>
  page.evaluate((query) => {
    const s = document.getElementById("hero-stage")!.getBoundingClientRect();
    const panel = document
      .querySelector("[data-map-panel]")!
      .getBoundingClientRect();
    const side = matchMedia(query).matches;
    return {
      l: side ? panel.right : s.left,
      r: s.right,
      t: s.top,
      b: side ? s.bottom : Math.min(s.bottom, panel.top),
    };
  }, SIDE_QUERY);

for (const [width, height] of [
  [1280, 720],
  [390, 844],
  [844, 390],
]) {
  test(`${width}×${height}px で、範囲を選ぶと、その範囲のどの市町村の島もパネルにも画面の縁にもかからない`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await openMap(page, width, height);
    const regions = await page
      .locator("[data-region]")
      .evaluateAll((els) =>
        els
          .filter((el) => (el as HTMLElement).offsetParent !== null)
          .map((el) => (el as HTMLElement).dataset.region!)
      );
    expect(regions.length).toBeGreaterThanOrEqual(3);
    const { regionOf } = await import("../src/lib/map-regions");
    for (const region of regions) {
      await page.click(`[data-region="${region}"]`);
      await page.waitForTimeout(400);
      await settled(page);
      // 島の画素の外接矩形。大東の範囲には本島が画面の隅に写るので、ほかの範囲の島が入らない本島と全体で見る
      if (region === "main" || region === "all") {
        const box = await islandBox(page);
        const area = await mapArea(page);
        expect(box.n, `${region} の島の画素`).toBeGreaterThan(200);
        expect(box.l, `${region} の左`).toBeGreaterThan(area.l + 4);
        expect(box.r, `${region} の右`).toBeLessThan(area.r - 4);
        expect(box.t, `${region} の上`).toBeGreaterThan(area.t + 4);
        expect(box.b, `${region} の下`).toBeLessThan(area.b - 4);
      }
      // 市町村ごとに、選んだ札の指す点(島の上面)が地図を見せる範囲の中にある
      const names = municipalities.filter(
        (n) => region === "all" || regionOf(n) === region
      );
      expect(names.length).toBeGreaterThan(region === "daito" ? 1 : 3);
      for (const name of names) {
        // 表の「地図で示す」で選ぶ(ボタンへのスクロールを起こさないよう、ページの中で押す)
        await page
          .locator(`[data-pick="${name}"]`)
          .first()
          .evaluate((b: HTMLButtonElement) => b.click());
        await expect(
          page.locator(`[data-region="${region}"]`),
          `${name} を選んでも ${region} のまま`
        ).toHaveAttribute("aria-pressed", "true");
        await expect(page.locator("[data-map-tag='sel']")).toContainText(name);
        await settled(page);
        const at = await tagPoint(page, "sel");
        const area = await mapArea(page);
        // 画面の縁やパネルの際の島でも、札は横にずれて出る
        expect(at.on, `${region} の ${name} の札`).toBe(true);
        expect(at.x, `${region} の ${name} の x`).toBeGreaterThan(area.l + 4);
        expect(at.x, `${region} の ${name} の x`).toBeLessThan(area.r - 4);
        expect(at.y, `${region} の ${name} の y`).toBeGreaterThan(area.t + 4);
        expect(at.y, `${region} の ${name} の y`).toBeLessThan(area.b - 4);
      }
      await page.selectOption("#map-select", "");
    }
  });
}

for (const [width, height] of [
  [1280, 720],
  [375, 548],
  [320, 460],
]) {
  test(`${width}×${height}px で、宮古と八重山・大東では札の無い市町村に名前の札が出て、札どうしが重ならず、引き出し線が別の札を貫かない`, async ({
    page,
  }) => {
    await openMap(page, width, height);
    const { REGIONS } = await import("../src/lib/map-regions");
    const tagState = () =>
      page.evaluate(() => {
        const sb = document
          .getElementById("hero-stage")!
          .getBoundingClientRect();
        const on = [
          ...document.querySelectorAll<HTMLElement>(".map-tag"),
        ].filter((t) => t.dataset.on === "true");
        const boxes = on.map((t) => {
          const r = t.getBoundingClientRect();
          // 引き出し線は札の中央から --shift だけ戻った所を、--lead の長さで点まで伸びる
          const cs = getComputedStyle(t);
          const shift = parseFloat(cs.getPropertyValue("--shift")) || 0;
          const lead = parseFloat(cs.getPropertyValue("--lead")) || 32;
          const x = r.left + r.width / 2 - shift;
          const below = t.dataset.below === "true";
          return {
            text: t.textContent!.trim(),
            name: t.classList.contains("map-tag-name"),
            box: { l: r.left, r: r.right, t: r.top, b: r.bottom },
            line: below
              ? { l: x - 0.5, r: x + 0.5, t: r.top - lead, b: r.top }
              : { l: x - 0.5, r: x + 0.5, t: r.bottom, b: r.bottom + lead },
            inStage:
              r.left >= sb.left &&
              r.right <= sb.right &&
              r.top >= sb.top &&
              r.bottom <= sb.bottom,
          };
        });
        const hit = (
          p: { l: number; r: number; t: number; b: number },
          q: typeof p
        ) => p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b;
        const overlaps: string[] = [];
        for (const [i, a] of boxes.entries())
          for (const [j, b] of boxes.entries()) {
            if (i < j && hit(a.box, b.box))
              overlaps.push(`${a.text} と ${b.text}`);
            if (i !== j && hit(a.line, b.box))
              overlaps.push(`${a.text} の線が ${b.text}`);
          }
        return { boxes, overlaps };
      });
    for (const region of ["main", "sakishima", "daito"] as const) {
      await page.click(`[data-region="${region}"]`);
      await page.waitForTimeout(400);
      await settled(page);
      // 落ち着いた直後のコマで札を置き直すことがあるので、少し待って見る
      const check = async () => {
        const s = await tagState();
        const named = s.boxes.filter((b) => b.name).map((b) => b.text);
        const texts = s.boxes.map((b) => b.text);
        return {
          overlaps: s.overlaps,
          outside: s.boxes.filter((b) => !b.inStage).map((b) => b.text),
          // 範囲の市町村は、最大・最小・選んだ札か名前の札のどちらか 1 つで名前が出る(本島には名前だけの札を出さない)
          names:
            region === "main"
              ? named
              : REGIONS[region].names.filter(
                  (name) =>
                    texts.filter(
                      (t) =>
                        t === name || (t.includes(name) && !named.includes(t))
                    ).length !== 1
                ),
        };
      };
      await expect
        .poll(check, { message: region, timeout: 5_000 })
        .toEqual({ overlaps: [], outside: [], names: [] });
    }
  });
}

test("文字の大きさを 24px にしても(パネルが広がる)、「全体」でどの市町村の島もパネルにかからず、選んだ札が出る", async ({
  page,
  context,
  browserName,
}) => {
  test.setTimeout(240_000);
  // Chromium は設定そのものを CDP で変え、WebKit はルートの文字の大きさを変える(hero.spec.ts と同じ)
  if (browserName === "chromium") {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Page.setFontSizes", {
      fontSizes: { standard: 24, fixed: 13 },
    });
  } else
    await page.addInitScript(() => {
      const set = () => {
        if (!document.documentElement) return false;
        document.documentElement.style.fontSize = "24px";
        return true;
      };
      if (!set())
        new MutationObserver((_, o) => {
          if (set()) o.disconnect();
        }).observe(document, { childList: true });
    });
  await openMap(page, 1280, 800);
  expect(
    await page.evaluate(
      () =>
        document.querySelector("[data-map-panel]")!.getBoundingClientRect()
          .width
    ),
    "文字の大きさの設定が効いていない"
  ).toBeGreaterThan(500);
  await page.click('[data-region="all"]');
  await settled(page);
  for (const name of municipalities) {
    await page.selectOption("#map-select", name);
    await expect(page.locator("[data-map-tag='sel']")).toContainText(name);
    await settled(page);
    const at = await tagPoint(page, "sel");
    const area = await mapArea(page);
    expect(at.on, `${name} の札`).toBe(true);
    expect(at.x, `${name} の x`).toBeGreaterThan(area.l + 4);
    expect(at.x, `${name} の x`).toBeLessThan(area.r - 4);
  }
});

test("最大・最小が同点の市町村は、いまの範囲にあるものを札と読み取り欄の文で先に挙げ、札はその島を指して出る", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openMap(page, 1280, 800);
  const { regionOf } = await import("../src/lib/map-regions");
  const readout = page.locator("[data-map-readout]");
  let tied = 0;
  for (const key of indicatorKeys) {
    await page.click(`[data-ind="${key}"]`);
    const isClass =
      (await page.locator(`[data-map-ind="${key}"] .map-classes`).count()) > 0;
    const classes = (
      await page
        .locator(`[data-map-ind="${key}"] .map-classes li`)
        .allTextContents()
    ).map((c) => c.trim());
    const rows = (
      await page
        .locator(`#map-${key}-values tbody tr`)
        .evaluateAll((trs) =>
          trs.map((tr) => [
            tr.children[0].textContent!.trim(),
            tr.children[1].textContent!.trim(),
          ])
        )
    ).filter(([, v]) => v !== "データなし");
    const order = (v: string) =>
      isClass ? classes.indexOf(v) : Number(v.replace(/,/g, ""));
    const values = rows.map(([, v]) => order(v));
    const ties = {
      hi: rows
        .filter(([, v]) => order(v) === Math.max(...values))
        .map(([n]) => n),
      lo: rows
        .filter(([, v]) => order(v) === Math.min(...values))
        .map(([n]) => n),
    };
    for (const region of ["main", "sakishima", "daito", "all"] as const) {
      await page.click(`[data-region="${region}"]`);
      // 押した直後はまだ動き出す前で、落ち着いた印が前の範囲のまま残っている
      await page.waitForTimeout(400);
      await settled(page);
      const text = (await readout.textContent())!;
      for (const [role, k] of [
        ["最大", "hi"],
        ["最小", "lo"],
      ] as const) {
        const names = ties[k];
        if (names.length > 1) tied++;
        const inRegion =
          region === "all"
            ? names
            : names.filter((n) => regionOf(n) === region);
        const first = new RegExp(`${role}が(\\S+?)(ほか\\d+市町村)?\\(`).exec(
          text
        )?.[1];
        // 札は次に描くときに置き直すので、描き終わるまで待って見る(ソフトウェア描画は 1 回が遅いことがある)
        const tagName = async () =>
          / (\S+?)(ほか\d+市町村)? /.exec((await tagPoint(page, k)).text)?.[1];
        await expect
          .poll(tagName, { message: `${key} ${region} ${role} の札と文` })
          .toBe(first);
        if (inRegion.length === 0) continue;
        expect(inRegion, `${key} ${region} ${role}: ${text}`).toContain(first);
        await expect
          .poll(async () => (await tagPoint(page, k)).on, {
            message: `${key} ${region} ${role} の札`,
          })
          .toBe(true);
      }
    }
  }
  // 同点の指標が無くなると、この検査は何も確かめない
  expect(tied).toBeGreaterThan(0);
});

test("地図の章で落ち着いたら、requestAnimationFrame の回数が 2 秒間増えない。大きさを変えた後も止まる", async ({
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
  const count = () =>
    page.evaluate(() => (window as unknown as { __raf: number }).__raf);
  await openMap(page);
  for (const step of ["地図の章", "大きさの変更の後"]) {
    if (step !== "地図の章") {
      await page.setViewportSize({ width: 1100, height: 700 });
      await settled(page);
    }
    await page.waitForTimeout(1000);
    const before = await count();
    expect(
      before,
      "requestAnimationFrame の見張りが効いていない"
    ).toBeGreaterThan(0);
    await page.waitForTimeout(2000);
    expect(await count(), step).toBe(before);
  }
});

test("冒頭の札は、地図の章へ進み始めると消え、地図の章の札が出る", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await onCanvas(page);
  await settled(page);
  await expect(page.locator("[data-hero-tag='hi']")).toHaveAttribute(
    "data-on",
    "true"
  );
  await page.evaluate(() => {
    const chapter = document.getElementById("map-chapter")!;
    scrollTo({
      top: chapter.getBoundingClientRect().top + scrollY - innerHeight + 40,
      behavior: "instant",
    });
  });
  await expect(stage(page)).toHaveAttribute("data-chapter", "map");
  for (const w of ["hi", "lo"])
    await expect(page.locator(`[data-hero-tag='${w}']`)).toHaveAttribute(
      "data-on",
      "false"
    );
  await expect(page.locator("[data-hero-key]")).toBeHidden();
  // 進みきる前は、地図の章の札も出さない
  await settled(page);
  for (const w of ["hi", "lo"])
    await expect(page.locator(`[data-map-tag='${w}']`)).toHaveAttribute(
      "data-on",
      "false"
    );
  await toMap(page);
  await settled(page);
  await expect(page.locator("[data-map-tag='hi']")).toHaveAttribute(
    "data-on",
    "true"
  );
});

test("冒頭の動きの途中で地図の章までスクロールすると、地図の章の姿勢で落ち着き、冒頭の札は一度も出ない", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __heroTagSeen: string[] }).__heroTagSeen = seen;
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as HTMLElement;
        if (el.dataset.heroTag && el.dataset.on === "true")
          seen.push(el.dataset.heroTag);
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
  await toMap(page);
  await settled(page);
  await expect(stage(page)).toHaveAttribute("data-chapter", "map");
  await expect(page.locator("[data-map-tag='hi']")).toHaveAttribute(
    "data-on",
    "true"
  );
  expect(
    await page.evaluate(
      () => (window as unknown as { __heroTagSeen: string[] }).__heroTagSeen
    )
  ).toEqual([]);
});

for (const [width, height] of [
  [844, 390],
  [1280, 500],
  [390, 844],
]) {
  test(`${width}×${height}px で、冒頭の範囲を 8px 刻みでスクロールしても、見えている冒頭の札が文字に重ならない`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await onCanvas(page);
    await settled(page);
    const end = await page.evaluate(
      () =>
        document.getElementById("map-chapter")!.getBoundingClientRect().top +
        scrollY -
        innerHeight
    );
    let checked = 0;
    for (let y = 0; y <= end; y += 8) {
      await page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), y);
      await page.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r))
          )
      );
      const overlaps = await page.evaluate(() => {
        const texts = [
          ...document.querySelectorAll<HTMLElement>(
            "#hero-heading > span, .hero-later, [data-hero-key] span"
          ),
        ]
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0);
        return [...document.querySelectorAll<HTMLElement>("[data-hero-tag]")]
          .filter(
            (t) =>
              t.dataset.on === "true" &&
              getComputedStyle(t).visibility !== "hidden"
          )
          .flatMap((t) => {
            const q = t.getBoundingClientRect();
            return texts
              .filter(
                (r) =>
                  q.left < r.right &&
                  r.left < q.right &&
                  q.top < r.bottom &&
                  r.top < q.bottom
              )
              .map(() => `${t.dataset.heroTag} @ ${scrollY}`);
          });
      });
      expect(overlaps).toEqual([]);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
}

test("「戻る」で # が変われば、その指標を選び、# の無い「戻る」では選択を変えない", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await onCanvas(page);
  // 就学援助の章のリンク(ページの中のリンク)で、選ばれていない指標の表へ
  const link = page.locator('a[href^="#map-okinawa-shugaku-enjo-values"]');
  await link.click();
  const pressed = (key: string) =>
    expect(page.locator(`[data-ind="${key}"]`)).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  await pressed("okinawa-shugaku-enjo");
  await expect(
    page.locator("#map-okinawa-shugaku-enjo-values")
  ).toBeInViewport();
  // 冒頭のリンクで最初の指標へ、戻ると就学援助へ
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.locator(".hero-more a").click();
  await pressed(indicatorKeys[0]);
  await page.goBack();
  await pressed("okinawa-shugaku-enjo");
  // # の無い位置まで戻ると、選択はそのまま
  await page.goBack();
  expect(new URL(page.url()).hash).toBe("");
  await page.waitForTimeout(300);
  await pressed("okinawa-shugaku-enjo");
  // 見えている指標のパネル(凡例・表・出典)は 1 組だけ
  await expect(page.locator(".map-ind:visible")).toHaveCount(1);
});

test("狭い画面の冒頭の絵は、縦長のときだけ狭い画面用になる", async ({
  page,
}) => {
  const media = /<source media="([^"]+)" srcset="\/hero\/narrow\.svg"/.exec(
    home
  )?.[1];
  expect(media, "狭い画面用の絵の source").toBeTruthy();
  for (const [width, height, narrow] of [
    [390, 844, true],
    [844, 390, false],
    [800, 1000, true],
    [1000, 800, false],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    expect(
      await page.evaluate(
        (m) => matchMedia(m.replace(/&amp;/g, "&")).matches,
        media!
      )
    ).toBe(narrow);
    await expect
      .poll(() =>
        page
          .locator(".hero-poster img")
          .evaluate((el: HTMLImageElement) => el.currentSrc)
      )
      .toContain(narrow ? "/hero/narrow.svg" : "/hero/wide.svg");
  }
});

for (const how of [
  "WebGL を止めたとき",
  "scene.json が 500 のとき",
  "地図のスクリプトが届かないとき",
  "描画の文脈を失ったとき",
] as const) {
  test(`${how}も、地図の章へ進むと stage に平面の地図が出て、選択欄と表が使える`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (how === "WebGL を止めたとき") await blockWebGL(page);
    if (how === "scene.json が 500 のとき")
      await page.route("**/hero/scene.json", (r) =>
        r.fulfill({ status: 500, body: "" })
      );
    if (how === "地図のスクリプトが届かないとき")
      await page.route(
        /\/_astro\/.*hero-map.*\.js$|\/_astro\/three.*\.js$/,
        (r) => r.abort()
      );
    await page.goto("/");
    if (how === "描画の文脈を失ったとき") {
      await onCanvas(page);
      await settled(page);
      await page.evaluate(() => {
        const canvas = document.getElementById(
          "hero-canvas"
        ) as HTMLCanvasElement;
        const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
        gl!.getExtension("WEBGL_lose_context")!.loseContext();
      });
      await expect(stage(page)).toHaveAttribute("data-stage", "poster");
    } else {
      await page.waitForLoadState("load");
      await page.waitForTimeout(500);
      await expect(stage(page)).not.toHaveAttribute("data-stage", "canvas");
    }
    await toMap(page);
    await expect(stage(page)).toHaveAttribute("data-flat", "true");
    const figure = page.locator("#hero-stage .map-flat .map-figure");
    await expect(figure).toHaveAttribute("data-key", indicatorKeys[0]);
    expect(await figure.locator("path").count()).toBeGreaterThan(
      municipalities.length
    );
    await page.selectOption("#map-select", "那覇市");
    await expect(page.locator("[data-map-readout] b")).toHaveText("那覇市");
    await page.click(`[data-ind="${indicatorKeys[1]}"]`);
    await expect(figure).toHaveAttribute("data-key", indicatorKeys[1]);
  });
}

test.describe("axe(地図の章)", () => {
  const run = async (page: Page, where: string) => {
    const results = await new AxeBuilder({ page }).analyze();
    expect(
      results.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target.join(" ")),
      })),
      where
    ).toEqual([]);
  };
  test("地図の章へ進み、指標ごとに表を開いた状態で違反が 0 件", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openMap(page);
    for (const key of indicatorKeys) {
      await page.click(`[data-ind="${key}"]`);
      await page.locator(`[data-map-ind="${key}"] summary`).click();
      await page.selectOption("#map-select", "那覇市");
      await run(page, key);
    }
  });
  test("WebGL を止めて平面の地図を出した状態で違反が 0 件", async ({
    page,
  }) => {
    await blockWebGL(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await toMap(page);
    await expect(
      page.locator("#hero-stage .map-flat .map-figure")
    ).toHaveAttribute("data-key", indicatorKeys[0]);
    await run(page, "WebGL なし");
  });
  // axe はページの中で動くので、JavaScript を止めた状態の代わりに、ページのスクリプトを止めて noscript の中身を展開して見る
  // (配る HTML から noscript の札だけを外す。中身は JavaScript が無効のときと同じく、ふつうの要素として組まれる)
  test("JavaScript が無い状態(スクリプトを止めて noscript を展開)で違反が 0 件", async ({
    page,
  }) => {
    await page.route(/\/_astro\/[^?]*\.js$/, (r) => r.abort());
    let expanded = 0;
    await page.route("/", async (r) => {
      const res = await r.fetch();
      const body = (await res.text()).replace(/<\/?noscript>/g, () => {
        expanded++;
        return "";
      });
      await r.fulfill({ response: res, body });
    });
    await page.goto("/");
    expect(expanded).toBeGreaterThan(0);
    await expect(page.locator("noscript")).toHaveCount(0);
    await expect(page.locator(".map-flat-static svg").first()).toBeVisible();
    await run(page, "JavaScript なし");
  });
});
