/**
 * 立体地図のページ(/explore/、ADR 0009)。
 *
 * 地図は WebGL で描くが、指標の切替・市町村の選択・表・出典は HTML なので、ここでは DOM で確かめる
 * (描いた絵そのものは見ていない)。WebGL が動かない環境で「使えないときの代替」に黙って落ちて
 * 緑になるのを避けるため、Chromium はソフトウェア描画を明示して起動し、どのブラウザでも地図が出ていることを最初に確かめる。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { test, expect, blockBeacon, useRealBeacon } from "./fixtures";
import { tabKey } from "./keys";
import {
  breaksOf,
  expectedSteps,
  rangesContaining,
  stepsContaining,
} from "./map-steps";
import { systemHighlightRatio, textOnFillRatios } from "./forced-text";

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

// ソフトウェア描画のフラグは Chromium のもの。ほかのブラウザには渡さない — Linux の WebKit は
// 知らない引数を渡すと起動に失敗する(macOS の WebKit は無視する)。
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

// 計測のビーコン(Cloudflare Web Analytics)の送信には、ここで代わりに応答する。テストのアドレス
// (localhost)からの送信は相手に断られ、WebKit はそれをページのエラーとして報告するので、エラーが
// 無いことを見るテストが落ちる。本番のアドレスでは起きない。スクリプトは全テストで fixtures.ts が
// 中身の無いものに差し替えるが、「本番と同じ CSP の下で、エラー無しで地図が出る」だけは本物を読み込み、
// 送信も試みるので、CSP の script-src と connect-src の検査はどちらも通る
// (そのテストでもスクリプトを差し替えると送信が起きず、connect-src の退行を見なくなる)。
test.beforeEach(async ({ context }) => {
  await context.route("https://cloudflareinsights.com/**", (route) => {
    const request = route.request();
    return route.fulfill({
      status: 204,
      headers: {
        "access-control-allow-origin":
          request.headers()["origin"] ?? new URL(request.frame().url()).origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers":
          request.headers()["access-control-request-headers"] ?? "content-type",
      },
    });
  });
});

const shown = "[data-explore-panel]:not(.explore-off)";
const settled = (page: Page) =>
  expect(page.locator("#explore-stage")).toHaveAttribute(
    "data-settled",
    "true",
    { timeout: 20_000 }
  );

test("本番と同じ CSP の下で、エラー無しで地図が出る", async ({
  page,
  context,
  baseURL,
}) => {
  expect(csp, "public/_headers に CSP が見つからない").toBeTruthy();
  // 計測のスクリプトは本物を読む(fixtures.ts の差し替えでは送信が起きず、connect-src を見ない)。
  // そのため、このテストだけは CDN への通信が止まると load を待って時間切れになりうる
  await useRealBeacon(context);
  // 送信が起きたことも数える。本物を読む指定が外れても、送信が起きなければ connect-src の退行は
  // 違反として出ないので、このテストは緑のまま connect-src を見なくなる。後に足した route が先に
  // 当たり、fallback で上の beforeEach の応答に渡す
  let sends = 0;
  await context.route("https://cloudflareinsights.com/**", (route) => {
    sends++;
    return route.fallback();
  });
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
  await page.goto("/explore/");
  await expect(page.locator("#explore-map")).toBeVisible();
  await expect(page.locator("#explore-fallback")).toBeHidden();
  await settled(page);
  await expect
    .poll(() => sends, {
      message: `計測の送信が起きていない(CSP の違反: ${problems.join(" / ") || "なし"})`,
    })
    .toBeGreaterThan(0);
  expect(problems).toEqual([]);
});

test("どの指標の表も、行が県内の全市町村で、値が CSV のセルと一致する", async ({
  page,
}) => {
  await page.goto("/explore/");
  const tables = await page.locator("[data-explore-table]").evaluateAll((els) =>
    els.map((el) => ({
      key: (el as HTMLElement).dataset.exploreTable!,
      dataset: (el as HTMLElement).dataset.dataset!,
      column: (el as HTMLElement).dataset.column!,
      rows: [...el.querySelectorAll("tbody tr")].map((tr) => [
        tr.children[0].textContent!.trim(),
        tr.children[1].textContent!.trim(),
      ]),
      hrefs: [...el.querySelectorAll("tbody th a")].map((a) =>
        a.getAttribute("href")!
      ),
    }))
  );
  const options = await page
    .locator("#explore-indicator option")
    .evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value));
  expect(tables.length).toBeGreaterThan(0);
  expect(tables.map((t) => t.key)).toEqual(options);
  for (const table of tables) {
    const lines = fs
      .readFileSync(
        path.join(ROOT, "data/datasets", table.dataset, "data.csv"),
        "utf8"
      )
      .split("\n")
      .map((line) => line.split(","));
    const column = lines[0].indexOf(table.column);
    expect(column, `${table.key}: 列 ${table.column}`).toBeGreaterThan(0);
    expect(table.rows.map(([name]) => name).sort()).toEqual(
      [...municipalities].sort()
    );
    // どの行も、その市町村のページへつながる(行ごとに別のページ)
    expect(table.hrefs).toHaveLength(table.rows.length);
    expect(new Set(table.hrefs).size).toBe(table.rows.length);
    for (const href of table.hrefs) {
      expect(href).toMatch(/^\/area\/[a-z-]+\/$/);
      expect(fs.existsSync(path.join(ROOT, "dist", href, "index.html"))).toBe(
        true
      );
    }
    for (const [name, value] of table.rows) {
      const cell = lines.find((line) => line[0] === name)?.[column] ?? "";
      if (cell === "") {
        expect(value, `${table.key}: ${name}`).toBe("データなし");
      } else {
        // 小数は CSV の表記のまま(末尾の 0 を落とさない)。整数は桁区切りだけ付く
        expect(value, `${table.key}: ${name}`).toBe(
          cell.includes(".") ? cell : Number(cell).toLocaleString("ja-JP")
        );
      }
    }
  }
});

/** 出ている凡例の、文字と見本の色 */
const legendItems = (page: Page) =>
  page.locator(`${shown} .explore-swatch`).evaluateAll((els) =>
    els.map((el) => ({
      label: el.parentElement!.textContent!.trim(),
      color: getComputedStyle(el).backgroundColor,
    }))
  );

/** 地図の市町村の塗り(getComputedStyle の表記) */
const fillsOf = (page: Page, key: string) =>
  page.locator("#explore-scene").evaluate((el, k) => {
    const scene = JSON.parse(el.textContent!) as {
      indicators: { key: string; colors: Record<string, string> }[];
    };
    const probe = document.createElement("span");
    document.body.append(probe);
    const out = Object.entries(
      scene.indicators.find((i) => i.key === k)!.colors
    ).map(([name, c]) => {
      probe.style.backgroundColor = c;
      return [name, getComputedStyle(probe).backgroundColor];
    });
    probe.remove();
    return Object.fromEntries(out) as Record<string, string>;
  }, key);

/** 段で塗る指標: 凡例が区切り・0 の段・最大値と合い、どの市町村も凡例の文字が示す段の色で塗る */
async function expectSteps(page: Page, key: string, breaks: number[]) {
  const items = await legendItems(page);
  const rows = await page.locator(`${shown} tbody tr`).evaluateAll((trs) =>
    trs.map((tr) => ({
      name: tr.children[0].textContent!.trim(),
      value: tr.children[1].textContent!.trim(),
    }))
  );
  const unit =
    (await page.locator(`${shown} thead th`).nth(1).textContent())!.match(
      /\((.+)\)/
    )?.[1] ?? "";
  const valued = rows.filter((r) => r.value !== "データなし");
  const max = valued
    .map((r) => r.value)
    .reduce((a, b) => (Number(b) > Number(a) ? b : a));
  const missing = rows.length > valued.length;
  expect(items.map((i) => i.label)).toEqual([
    ...expectedSteps(breaks, max, unit),
    ...(missing ? ["データなし"] : []),
  ]);
  expect(new Set(items.map((i) => i.color)).size).toBe(items.length);
  const colors = await fillsOf(page, key);
  const steps = items.slice(0, breaks.length + 2);
  for (const { name, value } of rows) {
    const expected =
      value === "データなし"
        ? [items[items.length - 1].color]
        : stepsContaining(
            steps.map((s) => s.label),
            Number(value)
          ).map((k) => steps[k].color);
    expect(expected, `${name} ${value}`).toEqual([colors[name]]);
  }
}

test("指標を切り替えると、凡例・注記・出典・表がその指標のものになる", async ({
  page,
}) => {
  await page.goto("/explore/");
  const options = await page
    .locator("#explore-indicator option")
    .evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value));
  expect(options.length).toBeGreaterThan(1);
  // 段で塗る指標(meta.json の map.breaks)も見る
  const tables = await page
    .locator("[data-explore-table]")
    .evaluateAll((els) =>
      els.map((el) => ({ ...(el as HTMLElement).dataset }))
    );
  const stepped = tables
    .filter((t) => breaksOf(t.dataset!, t.column!))
    .map((t) => t.exploreTable!);
  expect(stepped.length).toBeGreaterThan(0);
  for (const key of [options[options.length - 1], ...stepped, options[0]]) {
    await page.selectOption("#explore-indicator", key);
    const panels = await page
      .locator("[data-explore-panel]")
      .evaluateAll((els) =>
        els.map((el) => ({
          key: (el as HTMLElement).dataset.explorePanel,
          hidden: el.classList.contains("explore-off"),
        }))
      );
    // 出ているのは選んだ指標のパネルだけ(凡例・出典・表の 3 つ)
    expect(panels.filter((p) => !p.hidden).map((p) => p.key)).toEqual([
      key,
      key,
      key,
    ]);
    const dataset = await page
      .locator(`${shown} [data-explore-table]`)
      .getAttribute("data-dataset");
    await expect(
      page.locator(`${shown} a[href^="/datasets/"]`)
    ).toHaveAttribute("href", `/datasets/${dataset}/`);
    // 出典の発行者は、そのデータセットの meta.json の先頭の出典
    const meta = JSON.parse(
      fs.readFileSync(
        path.join(ROOT, "data/datasets", dataset!, "meta.json"),
        "utf8"
      )
    ) as { sources: { publisher: string }[] };
    await expect(page.locator(`${shown}`).nth(1)).toContainText(
      `出典: ${meta.sources[0].publisher}`
    );
    const column = (await page
      .locator(`${shown} [data-explore-table]`)
      .getAttribute("data-column"))!;
    const breaks = breaksOf(dataset!, column);
    if (breaks) {
      await expectSteps(page, key, breaks);
      continue;
    }
    // 凡例は 5 階級で、範囲がつながっていて、表の最小と最大を覆う
    const legend = await page
      .locator(`${shown} .explore-swatch`)
      .evaluateAll((els) =>
        els.map((el) => el.parentElement!.textContent!.trim().split("〜"))
      );
    expect(legend).toHaveLength(5);
    for (let i = 1; i < legend.length; i++) {
      expect(legend[i][0]).toBe(legend[i - 1][1]);
    }
    const values = (
      await page.locator(`${shown} tbody td:nth-child(2)`).allTextContents()
    )
      .filter((v) => v.trim() !== "データなし")
      .map((v) => Number(v.replaceAll(",", "")));
    const num = (v: string) => Number(v.replaceAll(",", ""));
    expect(Math.abs(num(legend[0][0]) - Math.min(...values))).toBeLessThan(
      0.051
    );
    expect(Math.abs(num(legend[4][1]) - Math.max(...values))).toBeLessThan(
      0.051
    );
    // どの市町村も、値の入る範囲の見本の色で塗る
    const items = await legendItems(page);
    expect(new Set(items.map((i) => i.color)).size).toBe(5);
    const fills = await fillsOf(page, key);
    const rows = await page
      .locator(`${shown} tbody tr`)
      .evaluateAll((trs) =>
        trs.map((tr) => [...tr.children].map((c) => c.textContent!.trim()))
      );
    for (const [name, value] of rows) {
      if (value === "データなし") continue;
      expect(
        rangesContaining(
          items.map((i) => i.label),
          num(value)
        ).map((k) => items[k].color),
        `${key}: ${name} ${value}`
      ).toContain(fills[name]);
    }
  }
  // 注記のある指標では、その注記が出る(indicators.ts の legendNote)
  const source = fs.readFileSync(
    path.join(ROOT, "src/lib/indicators.ts"),
    "utf8"
  );
  const notes = await page
    .locator("[data-explore-note]")
    .evaluateAll((els) => els.map((el) => el.textContent!.trim()));
  expect(notes.length).toBeGreaterThan(0);
  for (const note of notes) expect(source).toContain(note);
  // 地図の下の注記(位置や縮尺を変えていること)
  await expect(page.locator("#explore-map")).toContainText(
    "枠の中は位置を移して表示しています"
  );
});

test("表の「地図で示す」で選ぶと、名前と値が読み取り欄に出る", async ({
  page,
}) => {
  await page.goto("/explore/");
  await expect(page.locator("#explore-map")).toBeVisible();
  const row = page.locator(`${shown} tbody tr`).first();
  const name = (await row.locator("th").textContent())!.trim();
  const value = (await row.locator("td").first().textContent())!.trim();
  const button = row.locator("[data-explore-pick]");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  const unit =
    (await page.locator(`${shown} thead th`).nth(1).textContent())!.match(
      /\((.+)\)/
    )?.[1] ?? "";
  await expect(page.locator("#explore-readout")).toHaveText(
    `${name}: ${value}${unit}(傾けると、この柱だけ 2 倍の高さになります)`
  );
  await expect(page.locator("#explore-tip")).toHaveText(
    `${name}: ${value}${unit}`
  );
  // 選んだまま指標を変えると、読み取り欄は新しい指標の値になる
  await page.selectOption("#explore-indicator", { index: 1 });
  const other = page.locator(`${shown} tbody tr`, {
    has: page.locator(`[data-explore-pick="${name}"]`),
  });
  await expect(other.locator("[data-explore-pick]")).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(page.locator("#explore-readout")).toContainText(
    `${name}: ${(await other.locator("td").first().textContent())!.trim()}`
  );
  // もう一度押すと選択が外れる
  await other.locator("[data-explore-pick]").click();
  await expect(page.locator("#explore-readout")).toHaveText(
    "市町村を選ぶと値が出ます。"
  );
  await expect(page.locator("#explore-tip")).toBeHidden();
});

test("値が欠けている市町村を選ぶと「データなし」と出る", async ({ page }) => {
  await page.goto("/explore/");
  const missing = page.locator("[data-explore-table] tbody tr", {
    has: page.locator("td", { hasText: /^データなし$/ }),
  });
  // 欠損のある指標が 1 つも無くなったら、この検査は何も見ていない
  expect(await missing.count()).toBeGreaterThan(0);
  const table = missing.first().locator("xpath=ancestor::table");
  await page.selectOption(
    "#explore-indicator",
    (await table.getAttribute("data-explore-table"))!
  );
  const name = (await missing.first().locator("th").textContent())!.trim();
  await missing.first().locator("[data-explore-pick]").click();
  await expect(page.locator("#explore-readout")).toHaveText(
    `${name}: データなし`
  );
});

test("見る範囲と見る角度のボタンは、押した状態が切り替わる", async ({
  page,
}) => {
  await page.goto("/explore/");
  await settled(page);
  const pressed = () =>
    page
      .locator(".explore-seg [aria-pressed='true']")
      .evaluateAll((els) => els.map((el) => el.textContent!.trim()));
  expect(await pressed()).toEqual(["全県", "真上から"]);
  await page.click('[data-explore-tilt="1"]');
  await page.click('[data-explore-region="south"]');
  expect(await pressed()).toEqual(["本島中南部", "傾ける"]);
  await settled(page);
  // 回すと、傾けた状態になる
  await page.click('[data-explore-tilt="0"]');
  await page.click('[data-explore-rotate="1"]');
  expect(await pressed()).toEqual(["本島中南部", "傾ける"]);
  await settled(page);
});

// 地図の枠がスクリプトの実行後に現れると、下の読み取り欄・出典・表が押し下げられる
// (2026-12 の本番の計測で CLS 0.19〜0.24)。スクリプトを止めた状態で位置を測り、流した後と比べる。
// WebGL が使えないときも同じ: 枠を消すと、下の要素が上へ動く(390px では枠が隠れて始まっていた頃より大きい)。
for (const [width, webgl] of [
  [390, true],
  [1280, true],
  [390, false],
  [1280, false],
] as const) {
  test(`${width}px で、スクリプトが動く前と後で、地図の下の要素が動かない${webgl ? "" : "(WebGL が使えないとき)"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    if (!webgl) {
      await page.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = () => null;
      });
    }
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let scripts = 0;
    await page.route(/\/_astro\/[^?]*\.js$/, async (route) => {
      scripts += 1;
      await held;
      await route.continue();
    });
    await page.goto("/explore/", { waitUntil: "commit" });
    // 本文の最後まで読み込まれ、スタイルシートが全部当たるのを待つ(load はスクリプトを待つので使えない)。
    // 1 枚だけを目印にすると、もう 1 枚が届く前の位置を測って、直っていても食い違う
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
    // 書体(ADR 0011)が届いて差し替わるのも待つ。届く前に測ると、差し替えで動いた分を
    // スクリプトのせいとして数える(書体は止めていないので、届く時刻しだいで落ちる)。
    // 届いたかの判定に FontFace の status は使わない — WebKit は font-display: swap の書体を、届く前から
    // "error" と返す。status は、要求されていない書体(unloaded)を外すのにだけ使う。
    // document.fonts.ready も使わない — WebKit では load まで決着せず、load は止めたスクリプトを待つ。
    // 要求された書体の loaded の約束を待つ。通信が失敗した書体は失敗で決着する(応答が返らないままなら
    // 決着せず、テストの時間切れになる)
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
          "#explore-readout",
          "#explore-table-heading",
          "[data-explore-panel]:not(.explore-off) table",
        ].map((selector) =>
          Math.round(
            document.querySelector(selector)!.getBoundingClientRect().top +
              scrollY
          )
        )
      );
    const before = await tops();
    expect(scripts, "止めたスクリプトが無い").toBeGreaterThan(0);
    await expect(page.locator("#explore-stage")).not.toHaveAttribute(
      "data-settled",
      "true"
    );
    release();
    if (webgl) await settled(page);
    else await expect(page.locator("#explore-fallback")).toBeVisible();
    expect(await tops()).toEqual(before);
  });
}

test("スクリプトが動くまで、ボタンは押せない状態で、動いたら押せるようになる", async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_astro\/[^?]*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/explore/", { waitUntil: "commit" });
  await page.waitForFunction(() => document.readyState !== "loading");
  const buttons = page.locator("[data-explore-pick], .explore-seg button");
  const enabled = () =>
    buttons.evaluateAll(
      (els) => els.filter((b) => !(b as HTMLButtonElement).disabled).length
    );
  const count = await buttons.count();
  expect(count).toBeGreaterThan(municipalities.length);
  expect(await enabled()).toBe(0);
  release();
  await settled(page);
  expect(await enabled()).toBe(count);
});

test("WebGL が使えないときは、代替の説明と表が出て、表から値を読める", async ({
  page,
}) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto("/explore/");
  // 代替の説明は地図の枠の中に出る。枠と操作の列は場所を残し、操作は押せないままにする
  await expect(page.locator("#explore-stage #explore-fallback")).toBeVisible();
  await expect(page.locator("#explore-canvas")).toBeHidden();
  const controls = page.locator(".explore-seg button");
  expect(await controls.count()).toBeGreaterThan(0);
  for (const control of await controls.all()) {
    await expect(control).toBeDisabled();
  }
  // 地図が無いので、枠の上のスワイプはページのスクロールに返し、押せない操作の列は隠す
  // (読み上げで代替の説明より先に読ませない。場所が残ることは、上の「地図の下の要素が動かない」が見る)
  await expect(page.locator("#explore-stage")).toHaveCSS(
    "touch-action",
    "auto"
  );
  // 列だけでなく中のボタンも見る(ボタンにだけ visibility: visible が付くと、ボタンが見えて読まれる)
  const hidden = page.locator(".explore-seg, .explore-seg button");
  expect(await hidden.count()).toBeGreaterThan(0);
  for (const el of await hidden.all()) {
    await expect(el).toBeHidden();
  }
  const texts = page.locator("[data-explore-webgl]");
  expect(await texts.count()).toBeGreaterThan(0);
  for (const el of await texts.all()) {
    await expect(el).toBeHidden();
  }
  const row = page.locator(`${shown} tbody tr`).first();
  await expect(row.locator("[data-explore-pick]")).toHaveText("値を読む");
  await row.locator("[data-explore-pick]").click();
  await expect(page.locator("#explore-readout")).toHaveText(
    new RegExp(
      `^${(await row.locator("th").textContent())!.trim()}: ${(await row.locator("td").first().textContent())!.trim()}[^(]*$`
    )
  );
  expect(errors).toEqual([]);
});

// 代替の説明は高さの決まった枠の中に出す。低い画面(1280×1024 を 400% に拡大した大きさ)では枠より
// 長くなるので、枠の中でスクロールして最後まで読めること
test("WebGL が使えないときの説明は、低い画面でも最後まで読める", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/explore/");
  const fallback = page.locator("#explore-fallback");
  await expect(fallback).toBeVisible();
  const m = await fallback.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    const stage = document
      .getElementById("explore-stage")!
      .getBoundingClientRect();
    const text = el.querySelector("span")!.getBoundingClientRect();
    return {
      overflows: el.scrollHeight > el.clientHeight,
      cut: Math.round(text.bottom - stage.bottom),
    };
  });
  expect(m.overflows, "説明が枠に収まっていて、何も確かめていない").toBe(true);
  expect(m.cut).toBeLessThanOrEqual(0);
});

test("JavaScript が無効でも、すべての指標の表が読める", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  await blockBeacon(context);
  const page = await context.newPage();
  await page.goto("/explore/");
  const tables = page.locator("[data-explore-table]");
  expect(await tables.count()).toBeGreaterThan(1);
  for (const table of await tables.all()) await expect(table).toBeVisible();
  // 動かない操作は出さない
  for (const control of await page.locator("[data-explore-js]").all()) {
    await expect(control).toBeHidden();
  }
  await context.close();
});

for (const width of [320, 390]) {
  test(`${width}px で横にはみ出さず、ボタンが 44px 以上ある`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/explore/");
    await expect(page.locator("#explore-map")).toBeVisible();
    const m = await page.evaluate(() => {
      const buttons = [
        ...document.querySelectorAll(
          ".explore-seg button, [data-explore-panel]:not(.explore-off) .explore-pick"
        ),
      ];
      const card = document
        .getElementById("explore-stage")!
        .closest(".card")!
        .getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        count: buttons.length,
        small: buttons.filter((b) => b.getBoundingClientRect().height < 44)
          .length,
        outside: [...document.querySelectorAll(".explore-seg")].filter(
          (seg) => seg.getBoundingClientRect().right > card.right
        ).length,
        font: parseFloat(
          getComputedStyle(document.getElementById("explore-indicator")!)
            .fontSize
        ),
      };
    });
    expect(m.overflow).toBeLessThanOrEqual(0);
    expect(m.count).toBeGreaterThan(10);
    expect(m.small).toBe(0);
    expect(m.outside).toBe(0);
    // 16px 未満だと iOS が入力時に拡大する
    expect(m.font).toBeGreaterThanOrEqual(16);
  });
}

test.describe("地図の上の操作", () => {
  /** 地図を画面に入れて、その位置を返す(画面の外にあると、マウスの操作が地図に届かない) */
  async function canvasBox(page: Page) {
    await page.evaluate(() =>
      document
        .getElementById("explore-stage")!
        .scrollIntoView({ block: "center", behavior: "instant" })
    );
    const box = (await page.locator("#explore-canvas").boundingBox())!;
    const height = page.viewportSize()!.height;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    return box;
  }
  /** 地図の上で、押すと市町村が選ばれる点を探す */
  async function findLand(page: Page) {
    const box = await canvasBox(page);
    for (let fy = 0.2; fy < 0.9; fy += 0.04) {
      for (let fx = 0.3; fx < 0.8; fx += 0.04) {
        const point = {
          x: box.x + box.width * fx,
          y: box.y + box.height * fy,
        };
        await page.mouse.click(point.x, point.y);
        // 札は次の描画で出る。描画が止まるのを待ってから見る
        await settled(page);
        if (await page.locator("#explore-tip").isVisible())
          return { box, point };
      }
    }
    throw new Error("押して選べる市町村が見つからない");
  }
  const readout = (page: Page) =>
    page.locator("#explore-readout").textContent();

  test("押すと選べて、なぞるだけ・ドラッグでは選択が変わらない", async ({
    page,
  }) => {
    await page.goto("/explore/");
    await settled(page);
    const { box } = await findLand(page);
    const chosen = await readout(page);
    expect(chosen).toMatch(/^.+: .+/);
    // 選ばれた市町村は、表のボタンも押した状態になる
    await expect(
      page.locator(`${shown} [data-explore-pick][aria-pressed="true"]`)
    ).toHaveCount(1);
    // 地図の上をなぞる
    for (let fx = 0.1; fx < 0.9; fx += 0.05) {
      await page.mouse.move(box.x + box.width * fx, box.y + box.height * 0.5);
    }
    expect(await readout(page)).toBe(chosen);
    // 海の上から押してドラッグする(視点を動かす)
    await page.mouse.move(box.x + 8, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 60, { steps: 5 });
    await page.mouse.up();
    expect(await readout(page)).toBe(chosen);
    // 海の上で、動かさずに押して離すと選択が外れる
    await page.mouse.click(box.x + 4, box.y + 4);
    await expect(page.locator("#explore-readout")).toHaveText(
      "市町村を選ぶと値が出ます。"
    );
  });

  test("ドラッグで傾けると、角度のボタンがいまの視点に合い、範囲はどれも押されていない", async ({
    page,
  }) => {
    await page.goto("/explore/");
    await settled(page);
    const box = await canvasBox(page);
    await page.mouse.move(box.x + 10, box.y + box.height - 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 10, box.y + box.height - 160, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator('[data-explore-tilt="1"]')).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.locator('[data-explore-tilt="0"]')).toHaveAttribute(
      "aria-pressed",
      "false"
    );
    await expect(
      page.locator('[data-explore-region][aria-pressed="true"]')
    ).toHaveCount(0);
    // 範囲のボタンを押すと、その範囲が押した状態に戻る
    await page.click('[data-explore-region="all"]');
    await expect(page.locator('[data-explore-region="all"]')).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await settled(page);
  });

  test("地図の上でホイールを回しても、ページがスクロールする", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto("/explore/");
    await settled(page);
    const box = await canvasBox(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const before = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, 400);
    await expect
      .poll(() => page.evaluate(() => scrollY))
      .toBeGreaterThan(before + 100);
  });

  test("「寄る」「離れる」はキーボードで押せて、範囲のボタンの押した状態を外す", async ({
    page,
  }) => {
    await page.goto("/explore/");
    await settled(page);
    const zoomIn = page.locator('[data-explore-zoom="1"]');
    await zoomIn.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.locator('[data-explore-region][aria-pressed="true"]')
    ).toHaveCount(0);
    await settled(page);
    await page.locator('[data-explore-zoom="-1"]').click();
    await settled(page);
  });

  test("選ばれているボタンのフォーカスの輪郭は、塗りと見分けられる色になる", async ({
    page,
  }) => {
    await page.goto("/explore/");
    const colors = async (selector: string) => {
      const el = page.locator(selector).first();
      await el.focus();
      await page.keyboard.press(tabKey(true));
      await page.keyboard.press(tabKey());
      return el.evaluate((node) => {
        const style = getComputedStyle(node);
        return [style.outlineColor, style.backgroundColor, style.outlineStyle];
      });
    };
    for (const selector of [
      '.explore-seg button[aria-pressed="true"]',
      '.explore-seg button[aria-pressed="false"]',
    ]) {
      const [outline, background, style] = await colors(selector);
      expect(style, selector).not.toBe("none");
      expect(outline, selector).not.toBe(background);
    }
    expect((await colors('.explore-seg button[aria-pressed="true"]'))[0]).toBe(
      "rgb(255, 255, 255)"
    );
    // 強制カラーでは、システムの色になる
    await page.emulateMedia({ forcedColors: "active" });
    const [forced] = await colors('.explore-seg button[aria-pressed="true"]');
    expect(forced).not.toBe("rgb(255, 255, 255)");
    expect(forced).not.toBe("rgb(3, 105, 161)");
    // 強制カラーで塗る選ばれているボタン(範囲・角度と、表の「地図で示す」)の文字は、塗りに対して 4.5:1 以上
    // (forced-color-adjust: none なので、文字の色を HighlightText にしないと作者の色が残る)。ブラウザ自身の
    // Highlight と HighlightText の組が 4.5:1 に届かないときは、その組の比以上
    await page
      .locator(".explore-pick")
      .first()
      .evaluate((b: HTMLButtonElement) => b.click());
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ forcedColors: "active", colorScheme });
      const ratios = await page
        .locator(
          '.explore-seg button[aria-pressed="true"], .explore-pick[aria-pressed="true"]'
        )
        .evaluateAll(textOnFillRatios);
      expect(ratios.length).toBeGreaterThanOrEqual(3);
      const floor = Math.min(4.5, (await systemHighlightRatio(page)) - 0.01);
      for (const r of ratios)
        expect(r.ratio, `${colorScheme} ${r.name}`).toBeGreaterThanOrEqual(
          floor
        );
    }
  });
});

// 押せない状態で配るボタンは、スクリプトが動いてから押せるようにする。Firefox はリロードで、
// スクリプトが押せるようにしたボタンを押せる状態に戻すので(押せない向きには戻さない)、
// autocomplete="off" が無いと、スクリプトが届くまで「押せる」と伝わる。見るのは押せない状態で
// 配るボタンだけでよい(CI は Firefox を回さないので、属性で見る)
test("押せない状態で配るボタンは、リロードで押せる状態に戻されない(autocomplete=off)", async ({
  page,
  request,
}) => {
  const html = await (await request.get("/explore/")).text();
  const buttons = await page.evaluate(
    (source) =>
      [
        ...new DOMParser()
          .parseFromString(source, "text/html")
          .querySelectorAll("button[disabled]"),
      ].map((b) => ({
        name: (b.getAttribute("aria-label") ?? b.textContent ?? "").trim(),
        autocomplete: b.getAttribute("autocomplete"),
      })),
    html
  );
  expect(buttons.length).toBeGreaterThan(0);
  expect(
    buttons.filter((b) => b.autocomplete !== "off").map((b) => b.name)
  ).toEqual([]);
});
