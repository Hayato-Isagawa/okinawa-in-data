import { readdirSync, readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { test, expect, blockBeacon } from "./fixtures";
import { tabKey } from "./keys";
import { systemHighlightRatio, textOnFillRatios } from "./forced-text";
import {
  FULL_CHART_WIDTH,
  MID_CHART_WIDTH,
  NARROW_CHART_WIDTH,
  renderBarRankingSvg,
} from "../src/lib/chart";
import { POPULAR_DATASET_IDS, POPULAR_PERIOD } from "../src/data/popular";

const DATASET = "/datasets/gakuryoku-chosa-r7-todofuken/";

// トップの「全国と比べる」の地図を、ページの中で指標を選んで切り替える(Playwright の操作だと 1 枚に約 100ms かかる)。
// 差し替えが終わると、表示中の指標が history.state に入り、aria-busy が外れる。止まったときに
// どの指標かが分かるよう、選べない・切り替わらない・読み込みに失敗した、のどれでも key を添えて
// 失敗させる
async function showIndicator(page: Page, entry: { key: string }) {
  await page.evaluate(async ({ key }) => {
    const select = document.getElementById(
      "indicator-select"
    ) as HTMLSelectElement;
    select.value = key;
    // 選択欄に無い指標(タブを押しても選択欄が入れ替わらないなど)だと値が変わらず、下の待ちが
    // 期限まで抜けない
    if (select.value !== key) throw new Error(`${key} を選べない`);
    select.dispatchEvent(new Event("change"));
    const stage = document.getElementById("map-stage")!;
    const error = document.getElementById("map-error")!;
    // ページ側の読み込みの期限(15 秒)より長く待っても切り替わらなければ失敗させる
    const deadline = Date.now() + 20_000;
    while (
      error.hidden &&
      !(history.state?.indicator === key && !stage.hasAttribute("aria-busy"))
    ) {
      if (Date.now() > deadline) {
        throw new Error(`${key} の地図に切り替わらない`);
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }, entry);
  await expect(
    page.locator("#map-error"),
    `${entry.key} の地図の読み込みに失敗した`
  ).toBeHidden();
}

/** トップでだけ WebGL の文脈(webgl・webgl2)を作れなくする(地図の章の平面の地図を出すため)。ほかのページは変えない */
const blockTopWebGL = (page: Page) =>
  page.addInitScript(() => {
    if (location.pathname !== "/") return;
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

/**
 * トップの地図の章で、立体を描けないときに stage の中に出す平面の地図へ、指標の地図を出す(県内の指標の地図は
 * ここにだけ出る)。ページは blockTopWebGL を通して開いておく
 */
async function showFlat(page: Page, key: string) {
  await page.evaluate((k) => {
    const chapter = document.getElementById("map-chapter")!;
    const top = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--header-h")
    );
    scrollTo({
      top: chapter.getBoundingClientRect().top + scrollY - top,
      behavior: "instant",
    });
    document.querySelector<HTMLButtonElement>(`[data-ind="${k}"]`)!.click();
  }, key);
  await expect(
    page.locator("#hero-stage .map-flat .map-figure")
  ).toHaveAttribute("data-key", key, { timeout: 20_000 });
}

test.describe("地図の切替", () => {
  test("先に選んだ指標の応答が遅れても、最後に選んだ指標の地図になる", async ({
    page,
  }) => {
    await page.goto("/");
    const select = page.locator("#indicator-select");
    await expect(select).toBeVisible();
    const registry = JSON.parse(
      (await page.locator("#indicator-registry").textContent()) ?? "[]"
    ) as { key: string; tab: string; datasetId: string }[];
    const tab = registry[0].tab;
    const [slow, fast] = registry.filter((r) => r.tab === tab).slice(1, 3);

    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route(`**/maps/${slow.key}.svg`, async (route) => {
      await gate;
      await route.continue();
    });

    await select.selectOption(slow.key);
    await select.selectOption(fast.key);
    const detail = page.locator("#map-detail-link");
    await expect(detail).toHaveAttribute(
      "href",
      `/datasets/${fast.datasetId}/`
    );
    const shown = await page.locator("#map-stage").innerHTML();

    const late = page.waitForResponse(`**/maps/${slow.key}.svg`);
    release();
    await (await late).finished();
    await page.waitForTimeout(300);

    await expect(select).toHaveValue(fast.key);
    await expect(detail).toHaveAttribute(
      "href",
      `/datasets/${fast.datasetId}/`
    );
    expect(await page.locator("#map-stage").innerHTML()).toBe(shown);
    await expect(page.locator("#map-stage")).not.toHaveAttribute("aria-busy");
    // 2 つの指標の SVG が同じ中身なら、この検査は何も見ていない
    expect(readFileSync(`dist/maps/${slow.key}.svg`, "utf8")).not.toBe(
      readFileSync(`dist/maps/${fast.key}.svg`, "utf8")
    );
  });
});

for (const beacon of ["返る", "返らない"] as const) {
  test(`「戻る」と再読み込みで、全国と比べる地図で選んだ指標と地図に戻る(計測の応答が${beacon})`, async ({
    page,
  }) => {
    await page.goto("/");
    const select = page.locator("#indicator-select");
    // ブラウザ任せの復元は、値だけが変わって地図が追いつかない
    await expect(select).toHaveAttribute("autocomplete", "off");
    const detail = page.locator("#map-detail-link");
    const registry = JSON.parse(
      (await page.locator("#indicator-registry").textContent()) ?? "[]"
    ) as { key: string; datasetId: string }[];
    const picked = registry[2];
    expect(picked.datasetId).not.toBe(registry[0].datasetId);
    await select.selectOption(picked.key);
    const href = `/datasets/${picked.datasetId}/`;
    await expect(detail).toHaveAttribute("href", href);
    await detail.click();
    await page.waitForURL(`**${href}`);

    // load は計測の応答を待つ。返らない間も、選択欄と地図がそろうこと
    if (beacon === "返らない") {
      await page.route("https://static.cloudflareinsights.com/**", () => {});
    }
    for (const move of ["goBack", "reload"] as const) {
      await page[move]({ waitUntil: "commit" });
      await expect(select).toHaveValue(picked.key);
      await expect(detail).toHaveAttribute("href", href);
      await page.waitForTimeout(500);
      await expect(select).toHaveValue(picked.key);
      await expect(detail).toHaveAttribute("href", href);
    }
  });
}

test("地図の応答が 15 秒返らなければ、失敗と言って元の指標に戻す", async ({
  page,
}) => {
  // AbortSignal.timeout は page.clock では進まないので、渡した時間を記録し、2 回目はすぐ切れるものに替える。
  // 1 回目は通して先頭以外の指標にしておく(先頭だと、選び直しを外しても元に戻って見える)
  await page.addInitScript(() => {
    const asked: number[] = [];
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    Object.assign(window, { asked });
    AbortSignal.timeout = (ms) => {
      asked.push(ms);
      return asked.length === 1
        ? timeout(ms)
        : AbortSignal.abort(new DOMException("timeout", "TimeoutError"));
    };
  });
  await page.goto("/");
  const select = page.locator("#indicator-select");
  const [, before, other] = await select
    .locator("option")
    .evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value));
  const stage = page.locator("#map-stage");
  const initial = await stage.innerHTML();
  await select.selectOption(before);
  await expect.poll(() => stage.innerHTML()).not.toBe(initial);
  const shown = await stage.innerHTML();
  await select.selectOption(other);
  await expect(page.locator("#map-error")).toBeVisible();
  await expect(select).toHaveValue(before);
  await expect(stage).not.toHaveAttribute("aria-busy");
  expect(await stage.innerHTML()).toBe(shown);
  expect(
    await page.evaluate(() => (window as unknown as { asked: number[] }).asked)
  ).toEqual([15_000, 15_000]);
});

test.describe("モバイルメニュー", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Tab でメニューの外へ出たら閉じる", async ({ page }) => {
    await page.goto("/about/");
    const toggle = page.locator("#menu-toggle");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.locator("#mobile-menu a").last().focus();
    await page.keyboard.press(tabKey());
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  test("メニューの中を移動している間は閉じない", async ({ page }) => {
    await page.goto("/about/");
    const toggle = page.locator("#menu-toggle");
    await toggle.click();
    await page.locator("#mobile-menu a").first().focus();
    await page.keyboard.press(tabKey());
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  });
});

test.describe("ページ内リンクの着地", () => {
  test("「本文へスキップ」の着地点がヘッダーに隠れない", async ({ page }) => {
    await page.goto(DATASET);
    await page.keyboard.press(tabKey());
    await page.keyboard.press("Enter");
    await page.waitForTimeout(700);
    const { header, first } = await page.evaluate(() => ({
      header: document.querySelector("header")!.getBoundingClientRect().bottom,
      first: document
        .querySelector("main nav, main h1")!
        .getBoundingClientRect().top,
    }));
    expect(first).toBeGreaterThanOrEqual(header);
  });

  test("表へのリンクで、表の見出しがヘッダーに隠れない", async ({ page }) => {
    await page.goto(`${DATASET}#data-table`);
    await page.waitForTimeout(700);
    const { header, caption } = await page.evaluate(() => ({
      header: document.querySelector("header")!.getBoundingClientRect().bottom,
      caption: document
        .querySelector("#data-table caption")!
        .getBoundingClientRect().top,
    }));
    expect(caption).toBeGreaterThanOrEqual(header);
  });
});

test.describe("本文のリンク", () => {
  for (const path of [
    DATASET,
    "/about/",
    "/glossary/",
    "/themes/education-poverty/",
    "/datasets/kodomo-chosa-konkyu-keinen/",
  ]) {
    test(`本文・出典のリンクは地の文と色が違い、平常時も下線が付く: ${path}`, async ({
      page,
    }) => {
      await page.goto(path);
      const links = await page
        .locator("main p .link-underline")
        .evaluateAll((els) =>
          els.map((el) => ({
            text: el.textContent!.trim().slice(0, 20),
            line: getComputedStyle(el).borderBottomWidth,
            color: getComputedStyle(el).color,
            around: getComputedStyle(el.parentElement!).color,
          }))
        );
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        expect(link.line, link.text).toBe("1px");
        expect(link.color, link.text).not.toBe(link.around);
      }
    });
  }

  // 色を直接書いていないリンクは、公開中のページには今のところ出ない(検証中のデータの注記だけ)
  test("色の指定が無い本文リンクもアクセント色になる", async ({ page }) => {
    await page.goto("/about/");
    const { color, accent } = await page.evaluate(() => {
      const p = document.createElement("p");
      p.innerHTML = '<a href="/" class="link-underline">リンク</a><i></i>';
      document.querySelector("main")!.append(p);
      const probe = p.querySelector("i")!;
      probe.style.color = "var(--color-accent)";
      return {
        color: getComputedStyle(p.querySelector("a")!).color,
        accent: getComputedStyle(probe).color,
      };
    });
    expect(color).toBe(accent);
  });

  // ページごとに置いてある部品が違うので、0 件で緑にならないよう 1 つずつ数える
  for (const [path, selector] of [
    ["/datasets/", "main :is(h2, h3) .link-underline"],
    ["/datasets/", "body > header .link-underline"],
    ["/datasets/", "body > footer .link-underline"],
    [DATASET, "main nav .link-underline"],
    ["/glossary/", "main nav .link-underline"],
  ] as const) {
    test(`見出し・パンくず・ナビのリンクには付けない: ${path} ${selector}`, async ({
      page,
    }) => {
      await page.goto(path);
      const lines = await page.locator(selector).evaluateAll((els) =>
        els.map((el) => {
          const c = getComputedStyle(el);
          return `${c.textDecorationLine} ${c.borderBottomWidth}`;
        })
      );
      expect(lines.length).toBeGreaterThan(0);
      expect(new Set(lines)).toEqual(new Set(["none 0px"]));
    });
  }

  for (const selector of [
    "main figcaption .link-underline",
    "main dd .link-underline",
    "main li:not(nav li) > .link-underline",
  ]) {
    test(`図の説明・定義・箇条書きのリンクにも付く: ${selector}`, async ({
      page,
    }) => {
      await page.goto(DATASET);
      const lines = await page.locator(selector).evaluateAll((els) =>
        els.map((el) => {
          const c = getComputedStyle(el);
          return `${c.textDecorationLine} ${c.borderBottomWidth}`;
        })
      );
      expect(lines.length).toBeGreaterThan(0);
      expect(new Set(lines)).toEqual(new Set(["none 1px"]));
    });
  }

  test("引用の中のリンクにも付く", async ({ page }) => {
    await page.goto("/about/");
    const line = await page.evaluate(() => {
      const quote = document.createElement("blockquote");
      quote.innerHTML = '<a href="/" class="link-underline">リンク</a>';
      document.querySelector("main")!.append(quote);
      return getComputedStyle(quote.firstElementChild!).borderBottomWidth;
    });
    expect(line).toBe("1px");
  });

  test("CSV ボタンは白文字と 4.5:1 以上の単色", async ({ page }) => {
    await page.goto(DATASET);
    const style = await page.locator(".btn-ocean").evaluate((el) => {
      const s = getComputedStyle(el);
      return { image: s.backgroundImage, color: s.backgroundColor };
    });
    expect(style.image).toBe("none");
    const [r, g, b] = style.color.match(/\d+/g)!.map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    expect(1.05 / (luminance + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});

test.describe("出典表記のコピー", () => {
  test("失敗したら失敗と言い、成功したら読み上げにも伝わる", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      let fail = true;
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: () => {
            const result = fail
              ? Promise.reject(new Error("denied"))
              : Promise.resolve();
            fail = false;
            return result;
          },
        },
      });
    });
    await page.goto(DATASET);
    const button = page.locator("#citation-copy");
    const status = page.locator("#citation-copy-status");
    await expect(status).toHaveRole("status");
    await button.click();
    await expect(status).toContainText("コピーできませんでした");
    await button.click();
    await expect(status).toContainText("コピーしました");
  });
});

test.describe("印刷", () => {
  test("ヘッダーと表の見出しを紙の途中に重ねない", async ({ page }) => {
    await page.goto("/datasets/futoko-ijime-todofuken/");
    const read = () =>
      page.evaluate(() =>
        [
          "body > header",
          ".table-scroll thead th",
          ".table-scroll tbody th",
        ].map((s) => getComputedStyle(document.querySelector(s)!).position)
      );
    expect(await read()).toEqual(["sticky", "sticky", "sticky"]);
    await page.emulateMedia({ media: "print" });
    expect(await read()).toEqual(["static", "static", "static"]);
  });

  test("表が途中で切れない", async ({ page }) => {
    await page.emulateMedia({ media: "print" });
    for (const path of [
      DATASET,
      "/datasets/boshi-fushi-setai-okinawa-shichoson/",
      "/datasets/futoko-ijime-todofuken/",
      "/datasets/shingaku-ritsu-keinen/",
    ]) {
      // A4 縦の印字幅(余白 1cm)
      await page.setViewportSize({ width: 718, height: 1000 });
      await page.goto(path);
      const boxes = await page
        .locator('[role="region"]:has(table)')
        .evaluateAll((els) =>
          els.map((el) => [
            el.scrollHeight - el.clientHeight,
            el.scrollWidth - el.clientWidth,
          ])
        );
      expect(boxes.length).toBeGreaterThan(0);
      for (const [y, x] of boxes) {
        expect(y, `${path} 縦`).toBeLessThanOrEqual(1);
        expect(x, `${path} 横`).toBeLessThanOrEqual(1);
      }
      // 収めるために地名や数値を途中で折らない(縦 1 文字ずつになる)
      const wraps = await page
        .locator(".table-scroll tbody th, .table-scroll td.num")
        .evaluateAll((els) => els.map((el) => getComputedStyle(el).whiteSpace));
      expect(new Set(wraps)).toEqual(new Set(["nowrap"]));
    }
  });
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`ホバーとフォーカスで、下線が消えて左端から線が引かれる(reduced-motion: ${reducedMotion})`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ reducedMotion });
    await blockBeacon(context);
    const page = await context.newPage();
    await page.goto("/datasets/gakuryoku-chosa-r7-todofuken/");
    const link = page.locator("main p .link-underline").first();
    await link.scrollIntoViewIfNeeded();
    const read = () =>
      link.evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          size: s.backgroundSize,
          line: s.borderBottomWidth,
          color: s.borderBottomColor,
          origin: s.backgroundOrigin,
          position: s.backgroundPosition,
          duration: Math.max(
            ...s.transitionDuration.split(",").map(parseFloat)
          ),
          property: s.transitionProperty,
        };
      });
    const rest = await read();
    expect(rest.size).toMatch(/^0%/);
    expect(rest.line).toBe("1px");
    // 左端から引く。border の箱の下端に置くので、平常時の線と位置がそろう
    expect(rest.position).toMatch(/^0(px|%) 100%$/);
    expect(rest.origin).toBe("border-box");
    expect(rest.color).not.toBe("rgba(0, 0, 0, 0)");
    if (reducedMotion === "reduce") expect(rest.duration).toBe(0);
    else {
      expect(rest.duration).toBeGreaterThan(0);
      expect(rest.property).toContain("background-size");
    }

    await link.hover();
    if (reducedMotion === "reduce") expect((await read()).duration).toBe(0);
    await expect.poll(async () => (await read()).size).toBe("100% 2px");
    await expect
      .poll(async () => (await read()).color)
      .toBe("rgba(0, 0, 0, 0)");

    await page.mouse.move(0, 0);
    await expect.poll(async () => (await read()).size).toMatch(/^0%/);
    await page.keyboard.press(tabKey());
    await link.focus();
    await expect.poll(async () => (await read()).size).toBe("100% 2px");
    await context.close();
  });
}

/** 下線(半透明を含む)と背景の比。色の形式と半透明は canvas で重ねて読む */
const underlineRatios = (root: Element) => {
  const canvas = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true })!;
  const pixel = (layers: string[]) => {
    canvas.clearRect(0, 0, 1, 1);
    for (const layer of layers) {
      canvas.fillStyle = layer;
      canvas.fillRect(0, 0, 1, 1);
    }
    return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const lum = (rgb: number[]) => {
    const [r, g, b] = rgb.map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  return [...root.querySelectorAll("a[href]")]
    .filter(
      (a) =>
        getComputedStyle(a).display.startsWith("inline") &&
        parseFloat(getComputedStyle(a).borderBottomWidth) >= 1 &&
        getComputedStyle(a).backgroundImage.includes("gradient") &&
        !a.closest("nav, h1, h2, h3, h4, header")
    )
    .map((a) => {
      const layers: string[] = [];
      for (let e: Element | null = a; e; e = e.parentElement) {
        layers.unshift(getComputedStyle(e).backgroundColor);
      }
      const line = getComputedStyle(a).borderBottomColor;
      const [hi, lo] = [lum(pixel(layers)), lum(pixel([...layers, line]))].sort(
        (x, y) => y - x
      );
      const [hi2, lo2] = [
        lum(pixel(layers)),
        lum(pixel([...layers, getComputedStyle(a).color])),
      ].sort((x, y) => y - x);
      return {
        text: a.textContent!.trim().slice(0, 20),
        ratio: (hi + 0.05) / (lo + 0.05),
        full: (hi2 + 0.05) / (lo2 + 0.05),
      };
    });
};

for (const theme of ["light"] as const) {
  for (const path of ["/about/", "/glossary/", DATASET]) {
    test(`平常時の下線は文字より薄く、背景と 3:1 以上(${theme}): ${path}`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ colorScheme: theme });
      await blockBeacon(context);
      const page = await context.newPage();
      await page.goto(path);
      const lines = await page.locator("main").evaluate(underlineRatios);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line.ratio, line.text).toBeGreaterThanOrEqual(3);
        expect(line.ratio, line.text).toBeLessThan(line.full);
      }
      await context.close();
    });
  }
}

test.describe("強制カラー", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`地図の凡例の色が互いに違い、地図の章の押しているボタンがシステムの強調色の塗りで分かる(${colorScheme})`, async ({
      page,
      browserName,
    }) => {
      // WebKit は forced-colors: active のメディアクエリには当たるが、色そのものは置き換えない。
      // Safari に強制カラーの機能は無い。
      test.skip(
        browserName === "webkit",
        "WebKit は強制カラーで色を置き換えない"
      );
      // 地図のカードが現れる動きの途中だと、下のスクリーンショットが別の場所を撮る
      await page.emulateMedia({
        forcedColors: "active",
        colorScheme,
        reducedMotion: "reduce",
      });
      // 階級の凡例を持つのは県内の指標の地図で、地図の章の平面の地図(立体を描けないときに出す)に出る
      await blockTopWebGL(page);
      await page.goto("/");
      const classes = page.locator(".map-ind:has(.map-classes)").first();
      const key = (await classes.getAttribute("data-map-ind"))!;
      await showFlat(page, key);
      const swatches = await page
        .locator("#hero-stage .map-figure div > span > span")
        .evaluateAll((els) =>
          els.map((el) => getComputedStyle(el).backgroundColor)
        );
      expect(swatches.length).toBeGreaterThan(2);
      expect(new Set(swatches).size).toBe(swatches.length);
      // 地図の章のパネルの凡例の見本も互いに違う
      const chapterSwatches = await classes
        .locator(".map-classes .map-swatch")
        .evaluateAll((els) =>
          els.map((el) => getComputedStyle(el).backgroundColor)
        );
      expect(chapterSwatches.length).toBeGreaterThan(2);
      expect(new Set(chapterSwatches).size).toBe(chapterSwatches.length);
      // 押しているボタンは Highlight の塗り、押していないボタンは塗らない(文字と地はシステムの色)
      const system = (name: string) =>
        page.evaluate((name) => {
          const probe = document.createElement("span");
          probe.style.color = name;
          document.body.append(probe);
          const value = getComputedStyle(probe).color;
          probe.remove();
          return value;
        }, name);
      const highlight = await system("Highlight");
      const looks = await page
        .locator(".map-regions button, .map-inds button")
        .evaluateAll((els) =>
          els.map((el) => ({
            name: el.textContent!.trim(),
            pressed: el.getAttribute("aria-pressed") === "true",
            fill: getComputedStyle(el).backgroundColor,
          }))
        );
      expect(looks.filter((l) => l.pressed)).toHaveLength(2);
      for (const l of looks)
        expect(l.fill === highlight, l.name).toBe(l.pressed);
      // フォーカスの輪郭は map-chapter.spec.ts が見る(範囲のボタンは、立体を描けないときは隠れていてフォーカスできない)
    });

    test(`地図の章の押しているボタンの文字が、強調色の塗りに対して 4.5:1 以上(${colorScheme})`, async ({
      page,
    }) => {
      // 押しているボタンは forced-color-adjust: none で塗るので、文字の色を HighlightText にしないと作者の色が残る。
      // 12 個のボタンを 1 つずつ押して見る(WebKit も Highlight と HighlightText の値を持つので回す)。ブラウザ自身の
      // Highlight と HighlightText の組が 4.5:1 に届かないとき(CI の Linux の WebKit は 3.77)は、その組の比以上
      await page.emulateMedia({
        forcedColors: "active",
        colorScheme,
        reducedMotion: "reduce",
      });
      await blockTopWebGL(page);
      await page.goto("/");
      const buttons = page.locator(".map-regions button, .map-inds button");
      await expect(buttons).toHaveCount(12);
      await expect(buttons.first()).toBeEnabled();
      const floor = Math.min(4.5, (await systemHighlightRatio(page)) - 0.01);
      const seen = new Set<string>();
      for (let i = 0; i < 12; i++) {
        const button = buttons.nth(i);
        await button.evaluate((b: HTMLButtonElement) => b.click());
        await expect(button).toHaveAttribute("aria-pressed", "true");
        const ratios = await page
          .locator(
            '.map-regions button[aria-pressed="true"], .map-inds button[aria-pressed="true"]'
          )
          .evaluateAll(textOnFillRatios);
        expect(ratios).toHaveLength(2);
        for (const r of ratios) {
          seen.add(r.name);
          expect(r.ratio, r.name).toBeGreaterThanOrEqual(floor);
        }
      }
      expect(seen.size).toBe(12);
    });
  }

  test("ヘッダーとメニューの現在地が、色以外でも分かる", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await page.goto("/datasets/");
    for (const nav of ["メインナビゲーション", "モバイルナビゲーション"]) {
      const lines = await page
        .locator(`nav[aria-label="${nav}"] a`)
        .evaluateAll((els) =>
          els.map((el) => [
            el.hasAttribute("aria-current"),
            getComputedStyle(el).textDecorationLine,
          ])
        );
      expect(lines.length).toBeGreaterThan(3);
      for (const [current, line] of lines) {
        expect(line).toBe(current ? "underline" : "none");
      }
    }
  });
});

test("トップの地図の出典リンクにも、平常時の下線が付く", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#map-detail-link")).toHaveCSS(
    "border-bottom-width",
    "1px"
  );
});

test("指標の選択欄は 16px 以上(iOS で拡大されない)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const size = await page
    .locator("#indicator-select")
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThanOrEqual(16);
});

test("計測の応答が返らなくても、地図の操作が出る", async ({ page }) => {
  await page.route("https://static.cloudflareinsights.com/**", () => {});
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator("[data-explorer-controls]")).toBeVisible({
    timeout: 5000,
  });
});

test.describe("トップの代表数値の棒", () => {
  test("棒の幅の比が、CSV の値の比と一致する", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const groups = await page.locator("[data-gap]").evaluateAll((els) =>
      els.map((el) => ({
        href: el.querySelector("a")!.getAttribute("href")!,
        rows: [...el.querySelectorAll<HTMLElement>("[data-gap-row]")].map(
          (row) => ({
            label: row.querySelector("dt")!.textContent!.trim(),
            row: row.dataset.row!,
            column: row.dataset.column!,
            value: row.dataset.value!,
            // 単位の span の前の文字(値そのもの)
            shown: row
              .querySelector(".gap-value")!
              .firstChild!.textContent!.trim(),
            width: row.querySelector(".gap-bar")!.getBoundingClientRect().width,
          })
        ),
      }))
    );
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      const id = group.href.match(/^\/datasets\/([^/]+)\/$/)![1];
      const lines = readFileSync(`data/datasets/${id}/data.csv`, "utf8")
        .split("\n")
        .map((line) => line.split(","));
      const [okinawa, national] = group.rows;
      expect(group.rows).toHaveLength(2);
      expect(okinawa.row).toBe("沖縄県");
      expect(okinawa.label).toBe("沖縄県");
      // 全国の行は、サイトのほかの場所と同じ「全国平均」の表記で出す
      expect(national.row).not.toBe("沖縄県");
      expect(national.label).toMatch(/^全国平均/);
      expect(national.column).toBe(okinawa.column);
      for (const row of group.rows) {
        // 値は、その行と列の CSV のセルそのもの(別の行や列の値に差し替わると落ちる)
        const column = lines[0].indexOf(row.column);
        expect(column, `${id}: 列 ${row.column} が無い`).toBeGreaterThan(0);
        const cells = lines.find((line) => line[0] === row.row);
        expect(cells?.[column], `${id}: ${row.row} / ${row.column}`).toBe(
          row.value
        );
        expect(row.shown).toBe(row.value);
        expect(row.width).toBeGreaterThan(0);
      }
      const expected = Number(okinawa.value) / Number(national.value);
      expect(
        Math.abs(okinawa.width / national.width - expected) / expected,
        `${id}: 棒の比が値の比と違う`
      ).toBeLessThan(0.005);
    }
  });

  test("動きを減らす設定では、最初から最終の状態で見える", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const moving = await page
      .locator(".gap-reveal, .gap-bar, .gap-dot-okinawa, .gap-dot-label")
      .evaluateAll(
        (els) =>
          els.filter((el) => getComputedStyle(el).animationName !== "none")
            .length
      );
    expect(moving).toBe(0);
    expect(await page.locator(".gap-bar").count()).toBeGreaterThan(0);
  });

  test("印刷では動かさない(スクロールしていない所の棒が縮んだまま刷られない)", async ({
    page,
  }) => {
    await page.emulateMedia({ media: "print", reducedMotion: "no-preference" });
    await page.goto("/");
    const bars = await page
      .locator(".gap-reveal, .gap-bar, .gap-dot-okinawa, .gap-dot-label")
      .evaluateAll((els) =>
        els.map((el) => getComputedStyle(el).animationName)
      );
    expect(bars.length).toBeGreaterThan(0);
    expect(new Set(bars)).toEqual(new Set(["none"]));
    // 棒は背景で描いているので、背景を刷らない既定の印刷でも残す
    await expect(page.locator(".gap-bar").first()).toHaveCSS(
      "print-color-adjust",
      "exact"
    );
  });

  test("動きを許す設定では、棒がスクロールに合わせて伸びる", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    // 対応していないブラウザで回すと、下の検査は何も見ていない
    expect(
      await page.evaluate(() => CSS.supports("animation-timeline: view()"))
    ).toBe(true);
    // 圧縮が animation の短縮形に畳むと、宣言ごと無効になって none に戻る。
    // 棒は組(.gap-reveal)の、沖縄県の点と札は点の列(.gap-strip)のタイムラインで進める
    const animated = await page
      .locator(".gap-reveal, .gap-bar, .gap-dot-okinawa, .gap-dot-label")
      .evaluateAll((els) =>
        els.map((el) => {
          const style = getComputedStyle(el);
          return `${el.classList[0]}: ${style.animationName} / ${style.animationTimeline}`;
        })
      );
    expect(animated.length).toBeGreaterThan(0);
    for (const line of animated) {
      expect(line).toMatch(
        /^(gap-reveal: gap-rise \/ view\(\)|gap-bar: gap-grow \/ --gap-group|gap-dot(-label)?: gap-drop \/ --gap-strip)$/
      );
    }
    const bar = page.locator(".gap-bar").first();
    expect((await bar.boundingBox())!.width).toBe(0);
    await bar.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await expect
      .poll(async () => (await bar.boundingBox())!.width)
      .toBeGreaterThan(100);
  });

  test("スクロールのどの位置で止めても、2 本の棒の比は値の比のまま", async ({
    page,
  }) => {
    // 冒頭と地図の章の立体(WebGL)は止める。40px ごとに描き直しが走り、地図の章で伸びたページでは
    // この検査が時間に収まらなかった(2026-12-12 手元。見るのは棒と点だけ)
    await blockTopWebGL(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    const result = await page.evaluate(async () => {
      let compared = 0;
      let settled = 0;
      let early = 0;
      let midway = 0;
      let dotSettled = 0;
      let dotEarly = 0;
      /** いまの位置での食い違い */
      const judge = (y: number) => {
        const wrong: string[] = [];
        const max = document.documentElement.scrollHeight - innerHeight;
        if (Math.abs(scrollY - Math.min(y, max)) > 1) {
          wrong.push(`y=${y}: スクロール位置が ${scrollY}`);
        }
        for (const group of document.querySelectorAll("[data-gap]")) {
          const rows = [
            ...group.querySelectorAll<HTMLElement>("[data-gap-row]"),
          ];
          const bars = rows.map((r) => r.querySelector(".gap-bar")!);
          const [a, b] = bars.map((bar) => bar.getBoundingClientRect().width);
          const expected =
            Number(rows[0].dataset.value) / Number(rows[1].dataset.value);
          if (a >= 20 && b >= 20) {
            compared++;
            if (Math.abs(a / b - expected) / expected > 0.03) {
              wrong.push(`y=${y}: ${a.toFixed(1)} / ${b.toFixed(1)}`);
            }
          }
          const box = group.getBoundingClientRect();
          const final = parseFloat(getComputedStyle(bars[0]).width);
          // 組が画面の中央より上に来たら、棒は伸びきっている
          if (box.top >= 0 && (box.top + box.bottom) / 2 <= innerHeight / 2) {
            settled++;
            if (Math.abs(a - final) > 1) wrong.push(`y=${y}: 伸びきっていない`);
          }
          // 中央に着く手前(組の中心が画面の上から 62% より下)では、まだ伸びている最中
          if (
            box.bottom <= innerHeight &&
            (box.top + box.bottom) / 2 >= innerHeight * 0.62
          ) {
            midway++;
            if (a > final * 0.85) {
              wrong.push(`y=${y}: 中央の手前でもう ${a.toFixed(0)} / ${final}`);
            }
          }
          // 組が画面の下端に入りきった直後は、まだほとんど伸びていない
          // (入りきる前に伸ばすと、目に入る前に動きが済む)
          const gap = innerHeight - box.bottom;
          if (gap >= 0 && gap <= 40) {
            early++;
            if (a > final * 0.3)
              wrong.push(`y=${y}: 下端でもう ${a.toFixed(0)} / ${final}`);
          }
        }
        // 沖縄県の点と札も同じ: 点の列が入りきった直後は薄く、中央より上では濃い
        const strip = document
          .querySelector(".gap-strip")!
          .getBoundingClientRect();
        const marks = [".gap-dot-okinawa", ".gap-dot-label"].map((sel) =>
          Number(getComputedStyle(document.querySelector(sel)!).opacity)
        );
        if (
          strip.top >= 0 &&
          (strip.top + strip.bottom) / 2 <= innerHeight / 2
        ) {
          dotSettled++;
          if (Math.min(...marks) < 1) wrong.push(`y=${y}: 点が ${marks}`);
        }
        const below = innerHeight - strip.bottom;
        if (below >= 0 && below <= 40) {
          dotEarly++;
          if (Math.max(...marks) > 0.3)
            wrong.push(`y=${y}: 下端で点が ${marks}`);
        }
        return wrong;
      };
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const wrong: string[] = [];
      for (let y = 0; y < document.documentElement.scrollHeight; y += 40) {
        // ページは滑らかにスクロールするので、即時で動かす(そうしないと、着く前の位置で測る)
        scrollTo({ top: y, behavior: "instant" });
        // 時間のほとんどは描画待ち(手元の Chromium は 1 コマ 40〜90ms、2026-12)。値は次のコマで
        // そろうが、まれに 1 コマ遅れるので、食い違ったときだけもう 1 コマ待って判定し直す
        await frame();
        let found = judge(y);
        if (found.length > 0) {
          await frame();
          found = judge(y);
        }
        wrong.push(...found);
      }
      return { compared, settled, early, midway, dotSettled, dotEarly, wrong };
    });
    expect(result.wrong).toEqual([]);
    // 伸びている最中・下端・中央の手前・中央より上の、どの状態も実際に見ている
    expect(result.compared).toBeGreaterThan(10);
    expect(result.settled).toBeGreaterThan(0);
    expect(result.early).toBeGreaterThan(0);
    expect(result.midway).toBeGreaterThan(0);
    expect(result.dotSettled).toBeGreaterThan(0);
    expect(result.dotEarly).toBeGreaterThan(0);
  });

  test("「点の値を表で見る」を開いても、沖縄県の点と札は薄くならない", async ({
    page,
  }) => {
    // カードの位置で進めると、表を開いてカードが伸びたときに進み具合が巻き戻る
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    const opacity = () =>
      page.evaluate(() =>
        [".gap-dot-okinawa", ".gap-dot-label"].map(
          (sel) => getComputedStyle(document.querySelector(sel)!).opacity
        )
      );
    await page.evaluate(() => {
      const box = document.querySelector(".gap-strip")!.getBoundingClientRect();
      scrollTo({
        top: scrollY + box.top + box.height / 2 - innerHeight / 2,
        behavior: "instant",
      });
    });
    await expect.poll(opacity).toEqual(["1", "1"]);
    const details = page.locator(".gap-strip ~ details");
    await details.locator("summary").click();
    await expect(details).toHaveAttribute("open", "");
    await page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r))
        )
    );
    expect(await opacity()).toEqual(["1", "1"]);
  });

  for (const height of [720, 2000, 3200, 4000]) {
    test(`ページの末尾までスクロールすれば、棒と点は最終状態になる(高さ ${height}px)`, async ({
      page,
    }) => {
      // 縦に長い画面では、末尾の組が画面の中央まで上がらない
      await page.setViewportSize({ width: 1280, height });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto("/");
      const end = await page.evaluate(async () => {
        scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: "instant",
        });
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r))
        );
        return {
          short: [...document.querySelectorAll(".gap-bar")].filter(
            (bar) =>
              bar.getBoundingClientRect().width <
              parseFloat(getComputedStyle(bar).width) - 1
          ).length,
          bars: document.querySelectorAll(".gap-bar").length,
          marks: [".gap-dot-okinawa", ".gap-dot-label"].map(
            (sel) => getComputedStyle(document.querySelector(sel)!).opacity
          ),
        };
      });
      expect(end.bars).toBeGreaterThan(0);
      expect(end.short).toBe(0);
      expect(end.marks).toEqual(["1", "1"]);
    });
  }

  test("47 都道府県の点の列は、表と CSV に一致する", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const strip = await page.evaluate(() => {
      const plot = document.querySelector(".gap-strip-plot")!;
      const width = plot.getBoundingClientRect().width;
      const left = plot.getBoundingClientRect().left;
      const center = (el: Element) => {
        const box = el.getBoundingClientRect();
        return (box.left + box.width / 2 - left) / width;
      };
      const ticks = [...document.querySelectorAll(".gap-strip-axis span")];
      return {
        dots: [...plot.querySelectorAll(".gap-dot")].map(center),
        okinawa: center(plot.querySelector(".gap-dot-okinawa")!),
        max: Math.max(...ticks.map((t) => Number(t.textContent))),
        label: plot.querySelector(".gap-dot-label")!.textContent!.trim(),
        summary:
          document.querySelector(".gap-strip")!.previousElementSibling!
            .textContent!,
        table: [...document.querySelectorAll("#gap-pref-table tbody tr")].map(
          (tr) => [...tr.children].map((cell) => cell.textContent!.trim())
        ),
        column: document
          .querySelector("#gap-pref-table thead th:nth-child(2)")!
          .textContent!.trim(),
      };
    });
    const lines = readFileSync(
      "data/datasets/seikatsu-hogo-todofuken/data.csv",
      "utf8"
    )
      .split("\n")
      .map((line) => line.split(","));
    const column = lines[0].findIndex((name) => strip.column.startsWith(name));
    expect(column).toBeGreaterThan(0);
    // 表の行は、CSV のその列のセルそのもの
    expect(strip.table.length).toBeGreaterThan(40);
    for (const [name, value] of strip.table) {
      expect(lines.find((line) => line[0] === name)?.[column], name).toBe(
        value
      );
    }
    // 点は表の行と同じ数で、位置は値に比例する
    const values = strip.table.map(([, value]) => Number(value));
    const expected = values.map((v) => v / strip.max).sort((a, b) => a - b);
    const shown = [...strip.dots].sort((a, b) => a - b);
    expect(shown).toHaveLength(expected.length);
    shown.forEach((x, i) =>
      expect(Math.abs(x - expected[i])).toBeLessThan(0.005)
    );
    const okinawa = Number(strip.table.find(([name]) => name === "沖縄県")![1]);
    expect(Math.abs(strip.okinawa - okinawa / strip.max)).toBeLessThan(0.005);
    expect(strip.label).toBe(`沖縄県 ${okinawa}`);
    // 順位の文は、表の値から数え直したものと一致する
    const rank = values.filter((v) => v > okinawa).length + 1;
    expect(strip.summary.replace(/\s+/g, "")).toBe(
      `${rank}番目沖縄県は人口1,000人あたり${okinawa}人。${values.length}都道府県のうち、値の大きい順で${rank}番目です。`
    );
  });

  for (const width of [320, 390]) {
    test(`${width}px で、値の文字と沖縄県の札が枠に収まる`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      const outside = await page.evaluate(() => {
        const out: string[] = [];
        for (const row of document.querySelectorAll("[data-gap-row]")) {
          const track = row
            .querySelector(".gap-track")!
            .getBoundingClientRect();
          const value = row.querySelector(".gap-value")!;
          if (value.getBoundingClientRect().right > track.right + 0.5) {
            out.push(value.textContent!.trim());
          }
        }
        const strip = document
          .querySelector(".gap-strip")!
          .getBoundingClientRect();
        const label = document.querySelector(".gap-dot-label")!;
        const box = label.getBoundingClientRect();
        if (box.left < strip.left || box.right > strip.right) {
          out.push(label.textContent!.trim());
        }
        // 目盛の数字が 1 文字ずつ折れていない(右端の目盛は使える幅が 0 になる)
        const ticks = [...document.querySelectorAll(".gap-strip-axis span")];
        const heights = ticks.map((t) => t.getBoundingClientRect().height);
        if (
          ticks.length < 2 ||
          Math.max(...heights) > Math.min(...heights) + 1
        ) {
          out.push(`目盛の高さ: ${heights.join(" ")}`);
        }
        return out;
      });
      expect(outside).toEqual([]);
      expect(await page.locator("[data-gap-row]").count()).toBeGreaterThan(0);
    });
  }
});

test.describe("トップの数字の章の図", () => {
  const csv = (id: string) =>
    readFileSync(`data/datasets/${id}/data.csv`, "utf8")
      .trim()
      .split("\n")
      .map((line) => line.split(","));

  test("就学援助の差と推移の表は、CSV の値から作られている", async ({
    page,
  }) => {
    await page.goto("/");
    const lines = csv("shugaku-enjo-keinen");
    const [first, last] = [lines[1], lines[lines.length - 1]];
    // 差は、桁の多い方のセルの小数の桁で書く(GapBars の diff と同じ前提)
    const decimals = (cell: string) => cell.split(".")[1]?.length ?? 0;
    const gap = (row: string[]) =>
      (Number(row[1]) - Number(row[2])).toFixed(
        Math.max(decimals(row[1]), decimals(row[2]))
      );
    const detail = page.locator(".fig-detail", {
      has: page.locator("#enjo-trend-table"),
    });
    const squash = async (sel: string) =>
      (await detail.locator(sel).textContent())!.replace(/\s+/g, "");
    expect(await squash(".fig-rank-num")).toBe(`${gap(last)}ポイント`);
    expect(await squash(".fig-rank-text")).toBe(
      `${last[0]}の、全国平均との差。${first[0]}は${gap(first)}ポイントでした`
    );
    const table = await page
      .locator("#enjo-trend-table tbody tr")
      .evaluateAll((trs) =>
        trs.map((tr) => [...tr.children].map((c) => c.textContent!.trim()))
      );
    expect(table).toEqual(lines.slice(1));
    // 折れ線はテーマページと同じ部品(幅ごとの版と文字の検査がそのまま効く)
    await expect(detail.locator(".chart-switch")).toHaveCount(1);
    const label = (await detail
      .locator('[role="img"]')
      .getAttribute("aria-label"))!;
    expect(label).toBe(
      `就学援助率の推移。沖縄県は${first[0]}${first[1]}%から${last[0]}${last[1]}%、全国平均は${first[2]}%から${last[2]}%。`
    );
  });

  test("就学援助の推移の年度は、途切れずに続いている", () => {
    // 途切れたら、図と表に「載せていない年度」の注記が要る(折れ線は間をつないで描く)
    const western = csv("shugaku-enjo-keinen")
      .slice(1)
      .map(([year]) => {
        const [, era, n] = year.match(/^(平成|令和)(元|\d+)年度$/)!;
        return (era === "平成" ? 1988 : 2018) + (n === "元" ? 1 : Number(n));
      });
    expect(western).toEqual(western.map((_, i) => western[0] + i));
  });

  test("4 教科の点の位置・値・表と、下回る教科の数は CSV に一致する", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const lines = csv("gakuryoku-chosa-r8-todofuken");
    const subjects = lines[0].slice(1);
    const okinawa = lines.find((l) => l[0] === "沖縄県")!;
    const national = lines.find((l) => l[0] === "全国（公立）")!;
    const shown = await page.evaluate(() => {
      const ticks = [...document.querySelectorAll(".subjects-scale span")].map(
        (t) => Number(t.textContent)
      );
      return {
        lo: Math.min(...ticks),
        hi: Math.max(...ticks),
        rows: [...document.querySelectorAll<HTMLElement>(".subjects-row")].map(
          (row) => {
            const track = row
              .querySelector(".subjects-track")!
              .getBoundingClientRect();
            const at = (sel: string) => {
              const box = row.querySelector(sel)!.getBoundingClientRect();
              return (box.left + box.width / 2 - track.left) / track.width;
            };
            return {
              subject: row
                .querySelector(".subjects-label")!
                .textContent!.trim(),
              okinawa: row
                .querySelector(".subjects-value-okinawa")!
                .textContent!.trim(),
              national: row
                .querySelector(".subjects-value-national")!
                .textContent!.trim(),
              okinawaAt: at(".subjects-dot-okinawa"),
              nationalAt: at(".subjects-dot-national"),
            };
          }
        ),
        table: [...document.querySelectorAll("#subjects-table tbody tr")].map(
          (tr) => [...tr.children].map((c) => c.textContent!.trim())
        ),
        rankNum: document
          .querySelector(".fig-detail:has(.subjects) .fig-rank-num")!
          .textContent!.replace(/\s+/g, ""),
        rank: document.querySelector(".fig-detail:has(.subjects) .fig-rank")!
          .textContent!,
      };
    });
    expect(shown.rows.map((r) => r.subject)).toEqual(subjects);
    subjects.forEach((subject, i) => {
      const row = shown.rows[i];
      const ok = okinawa[i + 1];
      const nat = national[i + 1];
      expect(row.okinawa, subject).toBe(ok);
      expect(row.national, subject).toBe(nat);
      const pos = (v: string) => (Number(v) - shown.lo) / (shown.hi - shown.lo);
      expect(Math.abs(row.okinawaAt - pos(ok)), subject).toBeLessThan(0.005);
      expect(Math.abs(row.nationalAt - pos(nat)), subject).toBeLessThan(0.005);
      expect(shown.table[i]).toEqual([subject, ok, nat]);
    });
    const below = subjects.filter(
      (_, i) => Number(okinawa[i + 1]) < Number(national[i + 1])
    ).length;
    expect(shown.rankNum).toBe(`${below}教科`);
    expect(shown.rank).toMatch(
      below === subjects.length
        ? new RegExp(`${subjects.length}教科すべてで`)
        : new RegExp(`${subjects.length}教科のうち${below}教科で`)
    );
  });

  for (const width of [320, 390, 768, 1280]) {
    test(`${width}px で、4 教科の値の札が図に収まり、互いに重ならない`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      const wrong = await page.evaluate(() => {
        const out: string[] = [];
        const frame = document
          .querySelector(".subjects")!
          .getBoundingClientRect();
        for (const row of document.querySelectorAll(".subjects-row")) {
          const boxes = [
            ".subjects-value-okinawa",
            ".subjects-dot-okinawa",
            ".subjects-dot-national",
            ".subjects-value-national",
          ].map((sel) => row.querySelector(sel)!.getBoundingClientRect());
          const name = row.querySelector(".subjects-label")!.textContent;
          for (const box of boxes) {
            if (box.left < frame.left - 0.5 || box.right > frame.right + 0.5) {
              out.push(`${name}: 図の外`);
            }
          }
          // 左から順に並ぶ札・点・点・札(低い方の札は左、高い方の札は右)が重ならない
          const sorted = [...boxes].sort((a, b) => a.left - b.left);
          const [lowLabel, , , highLabel] = sorted;
          const dots = sorted.slice(1, 3);
          if (lowLabel.right > dots[0].left + 0.5)
            out.push(`${name}: 左の札が点に重なる`);
          if (highLabel.left < dots[1].right - 0.5)
            out.push(`${name}: 右の札が点に重なる`);
        }
        return out;
      });
      expect(wrong).toEqual([]);
      expect(await page.locator(".subjects-row").count()).toBeGreaterThan(0);
    });
  }

  test("4 教科の図は、動きを許す設定ではスクロールに合わせて現れ、点の位置はどこで止めても値の位置のまま", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    expect(
      await page.evaluate(() => CSS.supports("animation-timeline: view()"))
    ).toBe(true);
    // 要素ごとのアニメーションの名前と、進める timeline
    const animated = await page
      .locator(".subjects-dot-okinawa, .subjects-line, .subjects-value-okinawa")
      .evaluateAll((els) =>
        els.map((el) => {
          const s = getComputedStyle(el);
          return `${el.classList[0]} ${el.classList[1] ?? ""} / ${s.animationName} / ${s.animationTimeline}`;
        })
      );
    expect(animated.length).toBe(12);
    for (const line of animated) {
      expect(line).toMatch(
        /^(subjects-dot subjects-dot-okinawa \/ subjects-pop|subjects-line  \/ subjects-fade|display-en subjects-value \/ subjects-fade) \/ --subjects$/
      );
    }
    // 図が画面に入りきる前・入りきってから中央までの途中・末尾の 3 つの位置で測る
    const states = await page.evaluate(async () => {
      const figure = document.querySelector(".subjects")!;
      const box = figure.getBoundingClientRect();
      const top = box.top + scrollY;
      const h = innerHeight;
      const enter = top + box.height - h;
      const center = top + box.height / 2 - h / 2;
      const out = [];
      for (const [name, y] of [
        ["before", Math.max(0, enter - 200)],
        ["mid", (enter + center) / 2],
        ["end", document.documentElement.scrollHeight],
      ] as const) {
        scrollTo({ top: y, behavior: "instant" });
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r))
        );
        out.push({
          name,
          rows: [
            ...document.querySelectorAll<HTMLElement>(".subjects-track"),
          ].map((track) => {
            const t = track.getBoundingClientRect();
            const o =
              parseFloat(getComputedStyle(track).getPropertyValue("--o")) / 100;
            const n =
              parseFloat(getComputedStyle(track).getPropertyValue("--n")) / 100;
            const dot = track.querySelector<HTMLElement>(
              ".subjects-dot-okinawa"
            )!;
            const line = track.querySelector<HTMLElement>(".subjects-line")!;
            const label = track.querySelector<HTMLElement>(
              ".subjects-value-okinawa"
            )!;
            const d = dot.getBoundingClientRect();
            const l = line.getBoundingClientRect();
            return {
              dotOff: Math.abs((d.left + d.width / 2 - t.left) / t.width - o),
              lineOff: Math.max(
                Math.abs((l.left - t.left) / t.width - Math.min(o, n)),
                Math.abs((l.right - t.left) / t.width - Math.max(o, n))
              ),
              dot: Number(getComputedStyle(dot).opacity),
              line: Number(getComputedStyle(line).opacity),
              label: Number(getComputedStyle(label).opacity),
            };
          }),
        });
      }
      return out;
    });
    for (const { name, rows } of states) {
      expect(rows.length, name).toBe(4);
      for (const row of rows) {
        // 点の中心と線の両端は、どの位置でも値の位置(scale で縮んでも中心は動かない)
        expect(row.dotOff, name).toBeLessThan(0.005);
        expect(row.lineOff, name).toBeLessThan(0.005);
        const expected = { before: [0, 0], mid: [0.05, 0.95], end: [1, 1] }[
          name
        ];
        for (const op of [row.dot, row.line, row.label]) {
          expect(op, name).toBeGreaterThanOrEqual(expected[0]);
          expect(op, name).toBeLessThanOrEqual(expected[1]);
        }
      }
    }
  });

  test("動きを減らす設定と印刷では、4 教科の図は最初から最終の状態", async ({
    page,
  }) => {
    for (const media of [
      { reducedMotion: "reduce" as const },
      { media: "print" as const, reducedMotion: "no-preference" as const },
    ]) {
      await page.emulateMedia(media);
      await page.goto("/");
      const names = await page
        .locator(
          ".subjects-dot-okinawa, .subjects-line, .subjects-value-okinawa"
        )
        .evaluateAll((els) =>
          els.map((el) => getComputedStyle(el).animationName)
        );
      expect(names.length).toBeGreaterThan(0);
      expect(new Set(names)).toEqual(new Set(["none"]));
    }
  });
});

test("よく見られているデータセットは、popular.ts の順に並ぶ", async ({
  page,
}) => {
  await page.goto("/");
  const hrefs = await page
    .locator("section[aria-labelledby='popular-heading'] .card-link")
    .evaluateAll((els) => els.map((el) => el.getAttribute("href")));
  expect(hrefs).toEqual(POPULAR_DATASET_IDS.map((id) => `/datasets/${id}/`));
  const note = await page
    .locator("section[aria-labelledby='popular-heading'] .fig-note")
    .textContent();
  const [fy, fm, fd] = POPULAR_PERIOD.from.split("-").map(Number);
  const [ty, tm, td] = POPULAR_PERIOD.to.split("-").map(Number);
  // 同じ年なら後ろの年は省く
  const period = `${fy}年${fm}月${fd}日〜${ty === fy ? "" : `${ty}年`}${tm}月${td}日`;
  expect(note!.trim()).toBe(`${period}に、ページがよく開かれた順です。`);
});

test("作り方の章の出典と CSV の行は、meta.json と CSV のまま", async ({
  page,
}) => {
  await page.goto("/");
  const meta = JSON.parse(
    readFileSync("data/datasets/seikatsu-hogo-todofuken/meta.json", "utf8")
  );
  const lines = readFileSync(
    "data/datasets/seikatsu-hogo-todofuken/data.csv",
    "utf8"
  ).split("\n");
  const okinawa = lines.find((l) => l.startsWith("沖縄県,"))!;
  // 人員と保護率は第9表、分母の推計人口は参考第2表から取っている。両方へのリンクが要る
  const source = page.locator(".making [data-step='source']");
  const tables = ["第9表", "参考第2表"].map((no) =>
    meta.sources.find((s: { title: string }) =>
      s.title.startsWith(`被保護者調査(令和6年度確定値) ${no} `)
    )!
  );
  expect(
    await source
      .locator("a")
      .evaluateAll((els) => els.map((el) => el.getAttribute("href")))
  ).toEqual(tables.flatMap((t) => [t.url, t.archiveUrl]));
  for (const t of tables) {
    await expect(source).toContainText(t.retrievedAt);
    await expect(source).toContainText(t.publisher);
  }
  await expect(page.locator(".making [data-step='csv'] .num")).toHaveText(
    okinawa
  );
  await expect(page.locator(".making [data-step='csv']")).toContainText(
    `列: ${lines[0].split(",").join(", ")}`
  );
  const rate = okinawa.split(",")[3];
  expect(
    (await page
      .locator(".making [data-step='page'] .making-step-big")
      .textContent())!.replace(/\s+/g, "")
  ).toBe(`${rate}人`);
  await expect(page.locator(".making-example")).toContainText(`「${rate}人」`);
  await expect(page.locator(".making [data-step='verify']")).toContainText(
    meta.conversion.convertedAt
  );
});

test.describe("ヘッダーの現在地", () => {
  for (const [path, href, value] of [
    ["/datasets/", "/datasets/", "page"],
    [DATASET, "/datasets/", "true"],
    ["/about/", "/about/", "page"],
    ["/", null, null],
  ] as const) {
    test(`${path} では ${href ?? "どの項目も"} ${value ?? "印を付けない"}`, async ({
      page,
    }) => {
      await page.goto(path);
      for (const nav of ["メインナビゲーション", "モバイルナビゲーション"]) {
        const current = await page
          .locator(`nav[aria-label="${nav}"] [aria-current]`)
          .evaluateAll((els) =>
            els.map((el) => [
              el.getAttribute("href"),
              el.getAttribute("aria-current"),
            ])
          );
        expect(current).toEqual(href === null ? [] : [[href, value]]);
      }
      // 色だけで示さない
      const sizes = await page
        .locator('nav[aria-label="メインナビゲーション"] a')
        .evaluateAll((els) =>
          els.map((el) => [
            el.hasAttribute("aria-current"),
            getComputedStyle(el).backgroundSize,
          ])
        );
      const marks = await page
        .locator('nav[aria-label="モバイルナビゲーション"] a')
        .evaluateAll((els) =>
          els.map((el) => [
            el.hasAttribute("aria-current"),
            getComputedStyle(el).boxShadow !== "none",
          ])
        );
      expect(marks.length).toBeGreaterThan(3);
      for (const [current, mark] of marks) expect(mark).toBe(current);
      expect(sizes.length).toBeGreaterThan(3);
      for (const [current, size] of sizes) {
        expect(size).toMatch(current ? /^100% 2px$/ : /^0(%|px) 1px$/);
      }
    });
  }
});

test("トップは、768〜1119px では地図を広げずにはみ出さず、1120px から広げる", async ({
  page,
}) => {
  // 単独では約 3 秒だが、8 コアの機械で 16 本同時に走らせると既定の 30 秒を超えた(2026-11-30 実測)
  test.setTimeout(90_000);
  // 768〜1920px は 8px 刻みで測り、上限と下限の両方を持つ規則も、幅が 8px 以上あれば捕まえる
  const widths = [
    ...Array.from({ length: 145 }, (_, i) => 768 + i * 8),
    1119,
    2560,
  ];
  const measure = () =>
    page.evaluate(() => {
      const card = document.querySelector(
        'section[aria-labelledby="explorer-heading"]'
      )!;
      const wrap = card.parentElement!;
      const main = document.querySelector("main")!;
      const s = getComputedStyle(main);
      const mr = main.getBoundingClientRect();
      const contentLeft = mr.left + parseFloat(s.paddingLeft);
      const contentRight = mr.right - parseFloat(s.paddingRight);
      const r = card.getBoundingClientRect();
      const w = wrap.getBoundingClientRect();
      // カードの中の要素と文字が、カードの上下左右の外へ出ていないか(大きさ 0 のものは除く)。
      // 文字は要素の箱からはみ出しても箱の大きさに出ないので、文字ノードごとに測る
      const beyond = (e: DOMRect) =>
        e.width > 0 &&
        e.height > 0 &&
        (e.left < r.left - 0.5 ||
          e.right > r.right + 0.5 ||
          e.top < r.top - 0.5 ||
          e.bottom > r.bottom + 0.5);
      const outside = [...card.querySelectorAll("*")]
        .filter((el) => beyond(el.getBoundingClientRect()))
        .map((el) => el.id || el.tagName);
      const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(n);
        if ([...range.getClientRects()].some(beyond)) {
          outside.push(
            `${n.parentElement?.id || n.parentElement?.tagName} の文字`
          );
        }
      }
      return {
        outsideCard: outside.slice(0, 5),
        overflow: document.documentElement.scrollWidth - innerWidth,
        left: r.left,
        right: innerWidth - r.right,
        spreadLeft: contentLeft - w.left,
        spreadRight: w.right - contentRight,
        cardBeyondLeft: contentLeft - r.left,
        cardBeyondRight: r.right - contentRight,
      };
    });
  const check = async (width: number) => {
    const m = await measure();
    // scrollWidth は右へのはみ出ししか数えないので、地図の左右の端も見る
    expect(m.overflow, `${width}px`).toBeLessThanOrEqual(0);
    expect(m.left, `${width}px の左端`).toBeGreaterThanOrEqual(0);
    expect(m.right, `${width}px の右端`).toBeGreaterThanOrEqual(0);
    // カードの内側から左へ突き出す図も scrollWidth には出ないので、中身(要素と文字)がカードに収まることを見る(上下へ出てヒーローなどに重なるのも捕まえる)
    expect(m.outsideCard, `${width}px でカードの外へ出た要素`).toEqual([]);
    // 地図を本文より左右 48px ずつ広げるのは 1120px(70rem)から
    const spread = width >= 1120 ? 48 : 0;
    expect(m.spreadLeft, `${width}px の左の広げ幅`).toBeCloseTo(spread, 1);
    expect(m.spreadRight, `${width}px の右の広げ幅`).toBeCloseTo(spread, 1);
    // 地図のカードそのものは、包む要素の内側の余白(sm:px-2)の 8px だけ内側にある
    expect(m.cardBeyondLeft, `${width}px のカードの左`).toBeCloseTo(
      spread - 8,
      1
    );
    expect(m.cardBeyondRight, `${width}px のカードの右`).toBeCloseTo(
      spread - 8,
      1
    );
  };
  // 8px 刻みの幅では、ページを 1 回だけ開き、幅だけを変えて測る。幅ごとに開き直しても、測る値は
  // 147 幅すべてで同じだった(2026-11-30 実測)。開き直すと 1 幅ごとに約 30ms かかり、負荷が高いと
  // 時間切れになった。
  // 冒頭の立体の沖縄(WebGL)は止め、JavaScript の前の絵のままにする。幅を変えるたびに canvas を
  // 作り直して 1 幅あたり約 180ms かかり、147 幅で時間切れになった(2026-12-11 実測)。冒頭の幅ごとの
  // 収まりは hero.spec.ts が見る。冒頭は高さが決まっていて、絵でも canvas でも下の地図の位置は変わらない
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
  await page.setViewportSize({ width: widths[0], height: 900 });
  await page.goto("/");
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await check(width);
  }
  // 読み込んだときの幅で決まる配置は、幅を変えるだけでは見えないので、次の幅では開き直して測る
  const viewWidths = [768, 1024, 1119, 1120, 1536, 1920, 2560];
  for (const width of viewWidths) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await check(width);
  }
  // 表示範囲と指標を切り替えて差し替わる地図も、いくつかの幅ではみ出さずカードに収まることを見る
  const entries = await page.evaluate(
    () =>
      JSON.parse(
        document.getElementById("indicator-registry")!.textContent!
      ) as Array<{ key: string; tab: string }>
  );
  expect(entries.length).toBeGreaterThan(1);
  for (const entry of entries) {
    await showIndicator(page, entry);
    for (const width of viewWidths) {
      await page.setViewportSize({ width, height: 900 });
      const m = await measure();
      expect(m.overflow, `${entry.key} の ${width}px`).toBeLessThanOrEqual(0);
      expect(
        m.left,
        `${entry.key} の ${width}px の左端`
      ).toBeGreaterThanOrEqual(0);
      expect(
        m.outsideCard,
        `${entry.key} の ${width}px でカードの外へ出た要素`
      ).toEqual([]);
    }
  }
});

test.describe("データセットのカード", () => {
  test("カードのどこを押しても詳細へ、テーマの札はテーマへ移る", async ({
    page,
  }) => {
    await page.goto("/datasets/");
    const card = page.locator("article.card-lift").filter({
      has: page.locator('a[href^="/themes/"]'),
    });
    const href = await card.first().locator("h2 a, h3 a").getAttribute("href");
    // 説明文の上。リンクの ::after が覆うので、要素ではなく座標を押す
    const text = card.first().locator("p").first();
    await text.scrollIntoViewIfNeeded();
    const box = (await text.boundingBox())!;
    await page.mouse.click(box.x + 20, box.y + 10);
    await page.waitForURL(`**${href}`);

    await page.goto("/datasets/");
    const tag = card.first().locator('a[href^="/themes/"]').first();
    const theme = await tag.getAttribute("href");
    await tag.click();
    await page.waitForURL(`**${theme}`);
  });

  test("どのカードも、押せる範囲が自分の中に収まる", async ({ page }) => {
    await page.goto("/datasets/");
    const bad = await page.locator("article.card-lift").evaluateAll((cards) =>
      cards
        .filter((card) => {
          card.scrollIntoView({ block: "center", behavior: "instant" });
          const box = card.getBoundingClientRect();
          const link = card.querySelector("h2 a, h3 a");
          return [
            [box.left + 6, box.bottom - 6],
            [box.right - 6, box.bottom - 6],
            [box.right - 6, box.top + 6],
          ].some(([x, y]) => document.elementFromPoint(x, y) !== link);
        })
        .map((card) => card.textContent!.trim().slice(0, 30))
    );
    expect(await page.locator("article.card-lift").count()).toBeGreaterThan(5);
    expect(bad).toEqual([]);
  });

  test("フォーカスの輪郭は、カード全体に付く", async ({ page }) => {
    await page.goto("/datasets/");
    const link = page
      .locator("article.card-lift")
      .first()
      .locator("h2 a, h3 a");
    await link.focus();
    const outline = await link.evaluate((el) => [
      getComputedStyle(el).outlineStyle,
      getComputedStyle(el, "::after").outlineStyle,
      getComputedStyle(el, "::after").outlineWidth,
    ]);
    expect(outline).toEqual(["none", "solid", "2px"]);
    // 輪郭はカードの角に沿う(角の形はカードと同じトークンで決める)
    const radii = await link.evaluate((el) => [
      getComputedStyle(el, "::after").borderRadius,
      getComputedStyle(el.closest("article")!).borderRadius,
    ]);
    expect(radii[0]).toBe(radii[1]);
  });
});

test.describe("横に長い表", () => {
  const WIDE = "/datasets/futoko-ijime-todofuken/";
  const scrolled = (page: import("@playwright/test").Page, path: string) =>
    page.goto(path).then(() =>
      page.locator(".table-scroll").evaluate((box) => {
        box.scrollIntoView({ block: "center", behavior: "instant" });
        box.scrollLeft = 120;
        box.scrollTop = 80;
        const edge = box.getBoundingClientRect().left + box.clientLeft;
        const at = (selector: string) =>
          Math.round(
            box.querySelector(selector)!.getBoundingClientRect().left - edge
          );
        const first = box.querySelector("thead th")!.getBoundingClientRect();
        return {
          scrollable: box.scrollLeft,
          row: at("tbody tr:nth-child(5) th"),
          corner: at("thead th"),
          cornerOnTop:
            document.elementFromPoint(
              first.left + 4,
              first.top + first.height / 2
            ) === box.querySelector("thead th"),
          headOverRow: [...box.querySelectorAll("tbody th")].every(
            (th) =>
              Number(getComputedStyle(th).zIndex) <
              Number(
                getComputedStyle(box.querySelector("thead th:nth-child(2)")!)
                  .zIndex
              )
          ),
        };
      })
    );

  test("横にスクロールしても、行見出しと左上の見出しが残る", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const state = await scrolled(page, WIDE);
    expect(state.scrollable).toBe(120);
    expect(state.row).toBe(0);
    expect(state.corner).toBe(0);
    expect(state.cornerOnTop).toBe(true);
    expect(state.headOverRow).toBe(true);
  });

  test("行見出しは下の数値を透かさず、右に罫線を持つ", async ({ page }) => {
    await page.goto(WIDE);
    const rows = await page
      .locator(".table-scroll tbody tr:not([data-row-role]) th")
      .evaluateAll((els) =>
        els.map((el) => {
          const style = getComputedStyle(el);
          return `${style.backgroundColor} ${style.borderRightWidth}`;
        })
      );
    expect(rows.length).toBeGreaterThan(10);
    expect(new Set(rows)).toEqual(new Set(["rgb(255, 255, 255) 1px"]));
    // 固定したセルの罫線は、つなげたままだと置いていかれる
    await expect(page.locator(".table-scroll table")).toHaveCSS(
      "border-collapse",
      "separate"
    );
  });

  test("固定するのは 8 列から", async ({ page }) => {
    for (const [path, wide] of [
      ["/datasets/gakko-hoken-keinen/", 1],
      ["/datasets/seikatsu-shukan-r7-todofuken/", 0],
    ] as const) {
      await page.goto(path);
      const columns = await page.locator(".table-scroll thead th").count();
      expect(columns).toBe(wide ? 8 : 7);
      await expect(page.locator(".table-scroll[data-wide]")).toHaveCount(wide);
    }
  });

  test("印刷では、固定のための見た目を付けない", async ({ page }) => {
    await page.emulateMedia({ media: "print" });
    await page.goto(WIDE);
    const head = page.locator(".table-scroll tbody th").first();
    await expect(head).toHaveCSS("position", "static");
    await expect(head).toHaveCSS("border-right-width", "0px");
    await expect(page.locator(".table-scroll table")).toHaveCSS(
      "border-collapse",
      "collapse"
    );
  });

  test("列の少ない表では固定しない", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto("/datasets/kodomo-chosa-konkyu-keinen/");
    await expect(page.locator(".table-scroll tbody th").first()).toHaveCSS(
      "position",
      "static"
    );
  });

  test("固定しても、沖縄県と全国の行の背景は変わらない", async ({ page }) => {
    let checked = 0;
    for (const path of [
      "/datasets/futoko-ijime-todofuken/",
      "/datasets/katei-zosho-r7-todofuken/",
    ]) {
      await page.goto(path);
      const rows = await page
        .locator(".table-scroll[data-wide] tr[data-row-role]")
        .evaluateAll((trs) =>
          trs.map((tr) => [
            getComputedStyle(tr.querySelector("th")!).backgroundColor,
            getComputedStyle(tr.querySelector("td")!).backgroundColor,
          ])
        );
      checked += rows.length;
      for (const [head, cell] of rows) expect(head).toBe(cell);
    }
    expect(checked).toBeGreaterThan(1);
  });
});

test.describe("図の文字", () => {
  test("320px の画面でも、図の文字は 11px 以上、凡例は 13px", async ({
    page,
  }) => {
    let checked = 0;
    let legends = 0;
    for (const path of [
      "/themes/education-poverty/",
      "/datasets/jido-fuyo-teate-keinen/",
      "/datasets/shugaku-enjo-r6-todofuken/",
    ]) {
      await page.goto(path);
      // 320px は狭い幅用の図がいちばん縮む幅(置き場所 246px)。390px も見る
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        const charts = await page.locator(".chart-switch").evaluateAll((els) =>
          els.map((el) => {
            const svg = [...el.querySelectorAll("svg")].find(
              (s) => s.viewBox.baseVal.width > 100 && s.clientWidth > 0
            )!;
            const scale = svg.clientWidth / svg.viewBox.baseVal.width;
            const legend = [
              ...el.querySelectorAll("[class*='-swatches']"),
            ].find((l) => (l as HTMLElement).offsetWidth > 0);
            return {
              version: svg.closest("[class^='chart-']")?.className,
              font: Math.min(
                ...[...svg.querySelectorAll("text")]
                  .filter((t) => (t.textContent ?? "").trim())
                  .map((t) => parseFloat(getComputedStyle(t).fontSize) * scale)
              ),
              legend: legend
                ? parseFloat(getComputedStyle(legend).fontSize)
                : null,
            };
          })
        );
        for (const { version, font, legend } of charts) {
          expect(version, `${path} の ${width}px の版`).toBe("chart-narrow");
          // 文字が 1 つも無いと最小値は Infinity になり、下の判定を素通りする
          expect(font, `${path} の ${width}px の図の文字`).toBeLessThan(
            Infinity
          );
          expect(font, `${path} の ${width}px`).toBeGreaterThanOrEqual(11);
          if (legend !== null) {
            expect(legend, path).toBeGreaterThanOrEqual(13);
            legends += 1;
          }
        }
        checked += charts.length;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(8);
    // 凡例はテーマページの 2 図と児童扶養手当の図にある(× 2 幅)。凡例の部品が見つからなく
    // なったとき(Plot のクラス名が変わったときなど)に、検査が空回りして通らないようにする
    expect(legends).toBeGreaterThanOrEqual(6);
  });

  test("データセットのページとテーマページの図は、置き場所が 414px 以上ならカードの幅いっぱいに出す", async ({
    page,
  }) => {
    let checked = 0;
    for (const path of [
      "/datasets/jido-fuyo-teate-keinen/",
      "/datasets/shugaku-enjo-r6-todofuken/",
      "/themes/education-poverty/",
    ]) {
      await page.goto(path);
      // 500・600px(置き場所 426・526px)は幅 480 の図を、700・768px(置き場所 626・694px)は
      // 幅 640・680 の図を置き場所の幅に合わせ、900px 以上(置き場所 800px 以上)は幅 950 の図を
      // 出す。隣の版を引き伸ばして出す壊れ方も捕まえるため、どの版が出ているかと、その図の元の幅も見る
      for (const width of [500, 600, 700, 768, 900, 1024, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const charts = await page.locator(".chart-switch").evaluateAll((els) =>
          els.map((el) => {
            const shown = [...el.children].filter(
              (c) => (c as HTMLElement).offsetWidth > 0
            );
            const svg = shown[0]?.querySelector<SVGSVGElement>(
              ":scope > svg, :scope > figure > svg"
            );
            return {
              shown: shown.length,
              version: shown[0]?.className,
              box: el.getBoundingClientRect().width,
              svg: svg?.getBoundingClientRect().width ?? 0,
              drawn: svg?.viewBox.baseVal.width ?? 0,
            };
          })
        );
        for (const c of charts) {
          expect(c.shown, `${path} の ${width}px で出ている図`).toBe(1);
          expect(c.svg, `${path} の ${width}px の図の幅`).toBeCloseTo(c.box, 0);
          if (c.box >= 800) {
            expect(c.version, `${path} の ${width}px の版`).toBe("chart-full");
            expect(c.drawn, `${path} の ${width}px の図の元の幅`).toBe(950);
          } else if (c.box < 540) {
            expect(c.version, `${path} の ${width}px の版`).toBe("chart-mid");
            expect(c.drawn, `${path} の ${width}px の図の元の幅`).toBe(480);
          } else {
            expect(c.version, `${path} の ${width}px の版`).toBe("chart-wide");
            expect(c.drawn, `${path} の ${width}px の図の元の幅`).toBeLessThan(
              800
            );
          }
        }
        checked += charts.length;
      }
    }
    // テーマページは図が 2 つ(2 + 1 + 1 図 × 7 幅)
    expect(checked).toBeGreaterThanOrEqual(28);
  });

  test("図の文字は、どの版でも、縮んで出る幅で 11px 以上(版の切り替わる境目も)", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    // 480〜1296px を 8px 刻みで回し、版の切り替わる境目(データセットのページで 487/488・613/614・
    // 889/890px、トップで 487/488・613/614・639/640・645/646px)と、そのすぐ後の幅も足す
    // (左右の余白が 16px だった頃の境目 873/874px も残す)。幅 480・640/680・950 の版は、
    // 置き場所が図の幅より狭いほど縮むので、切り替わった直後の幅で文字がいちばん小さくなる。
    // 狭い幅用の版は広げずに出し、480〜487px では縮まないので、縮む幅(414px 未満)は
    // 320px のテストで見る
    const widths = [
      ...Array.from({ length: 103 }, (_, i) => 480 + i * 8),
      487,
      488,
      489,
      613,
      614,
      615,
      639,
      641,
      645,
      646,
      647,
      873,
      874,
      875,
      877,
      889,
      890,
      891,
      893,
    ].sort((a, b) => a - b);
    const measure = () =>
      page.locator(".chart-switch").evaluateAll((els) =>
        els.map((el) => {
          const shown = [...el.children].find(
            (c) => (c as HTMLElement).offsetWidth > 0
          );
          const svg = shown?.querySelector<SVGSVGElement>(
            ":scope > svg, :scope > figure > svg"
          );
          if (!shown || !svg) return { version: "", min: NaN };
          const scale =
            svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
          const fonts = [...svg.querySelectorAll("text")]
            .filter((t) => (t.textContent ?? "").trim())
            .map((t) => parseFloat(getComputedStyle(t).fontSize) * scale);
          // 文字が 1 つも無いときは NaN にして、下の判定で赤にする
          return {
            version: shown.className,
            min: fonts.length > 0 ? Math.min(...fonts) : NaN,
          };
        })
      );
    const check = async (where: string, versions: string[]) => {
      const seen = new Set<string>();
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        const charts = await measure();
        expect(
          charts.length,
          `${where} の ${width}px の図の数`
        ).toBeGreaterThan(0);
        for (const { version, min } of charts) {
          seen.add(version);
          expect(
            min,
            `${where} の ${width}px の ${version} の文字`
          ).toBeGreaterThanOrEqual(11);
        }
      }
      // 幅の回し方が崩れて、見るはずの版が 1 度も出ないまま緑にならないようにする
      expect([...seen].sort(), `${where} で出た版`).toEqual(
        [...versions].sort()
      );
    };
    // 折れ線(児童扶養手当)、上位 10 件のランキング(幅 680 の版だけ文字が 14px)、テーマページの棒
    for (const path of [
      "/datasets/jido-fuyo-teate-keinen/",
      "/datasets/shugaku-enjo-r6-todofuken/",
      "/themes/education-poverty/",
    ]) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(path);
      await check(path, [
        "chart-narrow",
        "chart-mid",
        "chart-wide",
        "chart-full",
      ]);
    }
    // トップの地図の経年の図は、置き場所の幅がデータセットのページと違い、幅 950 の版が無い
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    await showIndicator(page, { key: "national-suimin" });
    await check("トップの national-suimin", [
      "chart-narrow",
      "chart-mid",
      "chart-wide",
    ]);
  });

  test("ランキングの右の余白は、文字を大きくした版でも、文字のいちばん小さい版より字数で狭くない", async ({
    page,
  }) => {
    // 値の札は棒の右端から始まり、図の右端までに収まらないと切れる。最大の値の札が入るのは、
    // 値の範囲の右端から図の右端まで(右の余白)なので、どの長さの値まで入るかは、右の余白を
    // 札の文字の大きさで割った値(字数の目安)で決まる。文字を大きくした版(幅 680 と狭い幅用)で
    // 右の余白を文字のいちばん小さい版と同じにすると、この値が小さくなり、その版の出る幅でだけ
    // 値が切れる。2026-12 時点のデータの値は最長 5 字で、幅 680 の版の余白を 44 に狭めても
    // 切れないので、実際に切れるかではなく、この値を版ごとに比べる
    const dist = "dist";
    const pages = readdirSync(dist, { recursive: true, encoding: "utf8" })
      .filter(
        (f) =>
          (f === "index.html" || f.endsWith("/index.html")) &&
          readFileSync(`${dist}/${f}`, "utf8").includes('— ランキング"')
      )
      .map((f) => `/${f.replace(/index\.html$/, "")}`);
    expect(pages.length, "ランキングのあるページ").toBeGreaterThan(1);
    for (const path of pages) {
      await page.goto(path);
      const room = new Map<string, { size: number; em: number }>();
      // 狭い幅用(340)・幅 480・幅 680・幅 950 の版がそれぞれ出る幅
      for (const width of [390, 520, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const r = await page
          .locator('[role="img"][aria-label$="— ランキング"] .chart-switch')
          .evaluate((el) => {
            const shown = [...el.children].find(
              (c) => (c as HTMLElement).offsetWidth > 0
            );
            const svg = shown?.querySelector<SVGSVGElement>(
              ":scope > svg, :scope > figure > svg"
            );
            const labels = svg
              ? [...svg.querySelectorAll('g[text-anchor="start"] > text')]
              : [];
            const bars = svg ? [...svg.querySelectorAll("rect")] : [];
            if (!shown || !svg || labels.length === 0 || bars.length === 0) {
              return null;
            }
            const box = svg.getBoundingClientRect();
            const font =
              (parseFloat(getComputedStyle(labels[0]).fontSize) * box.width) /
              svg.viewBox.baseVal.width;
            // 値の範囲の右端。札の左端からは測らない — 基準線(全国の値)が最大の値より右に
            // あるときや、範囲を切りのよい値まで延ばしたときは、最大の値の棒が範囲の右端に届かず、
            // 余り(図の幅に比例する)が空きに足されて版の比べ方が崩れる。範囲は棒・基準線・
            // 目盛りの線の全部を覆うので、そのいちばん右を右端とみなす
            const end = Math.max(
              ...[...bars, ...svg.querySelectorAll("line")].map(
                (e) => e.getBoundingClientRect().right
              )
            );
            return {
              version: shown.className,
              drawn: svg.viewBox.baseVal.width,
              // 図の中での文字の大きさ(縮める前)。どの版の文字がいちばん小さいかに使う
              size: parseFloat(getComputedStyle(labels[0]).fontSize),
              em: (box.right - end) / font,
            };
          });
        expect(r, `${path} の ${width}px の値の札`).not.toBeNull();
        room.set(`${r!.version}:${r!.drawn}`, { size: r!.size, em: r!.em });
      }
      // 版の切り替えが崩れて同じ版を 2 回測ると、比べる相手がいなくなって緑になる
      expect([...room.keys()].sort(), `${path} で出た版`).toEqual([
        "chart-full:950",
        "chart-mid:480",
        "chart-narrow:340",
        "chart-wide:680",
      ]);
      // 文字のいちばん小さい版を基準にする。どの版が基準かは、版の名前で決めず、測った文字の
      // 大きさで決める
      const base = [...room.entries()].reduce((a, c) =>
        c[1].size < a[1].size ? c : a
      );
      // 文字の大きさと右の余白が同じ版どうし(幅 480 と 950)は、描画の端数で 0.001 字ほど食い違う
      // ので、0.01 字まで許す。守りたい崩れ(幅 680 の版の余白を 54 から 44 に戻す)は約 0.7 字
      for (const [version, { em }] of room) {
        expect(
          em,
          `${path} の ${version} の右の余白(字数の目安。基準の ${base[0]} は ${base[1].em.toFixed(2)})`
        ).toBeGreaterThanOrEqual(base[1].em - 0.01);
      }
    }
  });

  test("ランキングの値の札は、6 字以上の値でも 4 つの版のどれでも図の右端で切れない", async ({
    page,
  }) => {
    // 2026-12 時点のデータの値は最長 5 字で、dist の図では長い値を試せないので、仮のデータで
    // 描いた図を開く。札の幅はフォントで変わる(右の余白は字数からの見積もり)ので、ブラウザで測る
    const versions = [
      undefined,
      MID_CHART_WIDTH,
      NARROW_CHART_WIDTH,
      FULL_CHART_WIDTH,
    ];
    // 100.000 は、札の表記(末尾の 0 を含む)の字数が数値(100)の字数より多い値。余白を表記では
    // なく数値から見積もると、この値の図だけ切れる
    const longest = ["99.123", "1234.56", "12345.678", "100.000"];
    const svgs = longest.flatMap((top) => {
      const decimals = top.split(".")[1].length;
      const entries = Array.from({ length: 47 }, (_, i) => {
        const value = Number((Number(top) * (1 - i * 0.015)).toFixed(decimals));
        return {
          name: i === 30 ? "沖縄県" : `県${i}`,
          value,
          display: i === 0 ? top : value.toFixed(decimals),
        };
      });
      return versions.map((width) =>
        renderBarRankingSvg({
          entries,
          highlight: "沖縄県",
          valueLabel: "値",
          topN: 10,
          reference: { label: "全国", value: Number(top) * 0.8 },
          width,
        })
      );
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.setContent(svgs.map((s) => `<div>${s}</div>`).join(""));
    const charts = await page.locator("svg").evaluateAll((els) =>
      els.map((svg) => {
        const box = svg.getBoundingClientRect();
        const labels = [
          ...svg.querySelectorAll('g[text-anchor="start"] > text'),
        ];
        return {
          width: (svg as SVGSVGElement).viewBox.baseVal.width,
          labels: labels.map((t) => t.textContent),
          cut: labels
            .filter((t) => t.getBoundingClientRect().right > box.right + 0.5)
            .map((t) => t.textContent),
        };
      })
    );
    expect(charts.map((c) => c.width)).toEqual(
      longest.flatMap(() => [680, 480, 340, 950])
    );
    charts.forEach((c, i) => {
      const top = longest[Math.floor(i / versions.length)];
      // 札が見つからないと、切れた札も 0 件になって通る
      expect(c.labels, `幅 ${c.width} の ${top} の図の札`).toContain(top);
      expect(c.cut, `幅 ${c.width} の ${top} の図で切れた札`).toEqual([]);
    });
  });

  test("ランキングの破線が値の札に重ならず、またがない札は棒の右端に付く(全ページと仮のデータ)", async ({
    page,
  }) => {
    const measure = () =>
      page.locator("svg:has(g[stroke='#b45309'] line)").evaluateAll((els) =>
        els
          .filter((el) => el.getBoundingClientRect().width > 0)
          .map((el) => {
            const svg = el as SVGSVGElement;
            const scale =
              svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
            const rule = svg
              .querySelector("g[stroke='#b45309'] line")!
              .getBoundingClientRect();
            const x = rule.left + rule.width / 2;
            const bars = [...svg.querySelectorAll("rect")].map((b) =>
              b.getBoundingClientRect()
            );
            return [
              ...svg.querySelectorAll('g[text-anchor="start"] > text'),
            ].map((t) => {
              const r = t.getBoundingClientRect();
              const middle = (r.top + r.bottom) / 2;
              const bar = bars.find(
                (b) => b.top <= middle && middle <= b.bottom
              )!;
              return {
                text: t.textContent!,
                // 破線の太さは 1.5
                overlaps:
                  r.left < x + 0.75 * scale && r.right > x - 0.75 * scale,
                // 札が棒の右端に付いているか(離れた幅を、図の中の px で)
                gap: (r.left - bar.right) / scale,
                width: r.width / scale,
                barToRule: (x - bar.right) / scale,
              };
            });
          })
      );
    type Labels = Awaited<ReturnType<typeof measure>>[number];
    const check = (labels: Labels, where: string) => {
      expect(labels.length, `${where} の値の札`).toBeGreaterThan(0);
      expect(
        labels.filter((l) => l.overlaps).map((l) => l.text),
        `${where} で破線が重なった値`
      ).toEqual([]);
      // 破線の右へ出すのは、棒の右端に置くとまたぐ札だけ。札の幅は字数から見積もるので、
      // 半分の余裕を見て、それより遠い札が棒から離れていないことを見る
      const far = labels.filter(
        (l) => l.barToRule < 0 || l.barToRule > 8 + l.width * 1.5
      );
      expect(
        far.filter((l) => Math.abs(l.gap - 4) > 1.5).map((l) => l.text),
        `${where} で棒から離れた値`
      ).toEqual([]);
      return labels.filter((l) => l.barToRule > 0 && l.gap > l.barToRule)
        .length;
    };

    // 値が基準の前後に細かく並ぶ仮のデータ。いまのデータに無い近さと、版ごとの違いを見る
    const versions = [
      undefined,
      MID_CHART_WIDTH,
      NARROW_CHART_WIDTH,
      FULL_CHART_WIDTH,
    ];
    const national = 1000;
    const svgs = [0.004, 0.02].flatMap((step) =>
      versions.map((width) =>
        renderBarRankingSvg({
          entries: Array.from({ length: 47 }, (_, i) => ({
            name: i === 46 ? "沖縄県" : `県${i}`,
            value: Math.round(national * (1.01 - i * step)),
          })),
          highlight: "沖縄県",
          valueLabel: "値",
          topN: 10,
          reference: { label: "全国", value: national },
          width,
        })
      )
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.setContent(svgs.map((s) => `<div>${s}</div>`).join(""));
    const samples = await measure();
    expect(samples).toHaveLength(svgs.length);
    samples.forEach((labels, i) => {
      // またぐ札が 1 つも無いデータでは、上の検査が空回りする
      expect(
        check(labels, `仮のデータの ${i} 番目の図`),
        `${i} 番目の図で破線の右へ出した札`
      ).toBeGreaterThan(0);
    });

    const dist = "dist";
    const pages = readdirSync(dist, { recursive: true, encoding: "utf8" })
      .filter(
        (f) =>
          f.endsWith("/index.html") &&
          readFileSync(`${dist}/${f}`, "utf8").includes('— ランキング"')
      )
      .map((f) => `/${f.replace(/index\.html$/, "")}`);
    expect(pages.length, "ランキングのあるページ").toBeGreaterThan(1);
    for (const path of pages) {
      await page.goto(path);
      for (const width of [320, 390, 520, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const charts = await measure();
        expect(charts, `${path} の ${width}px の図の数`).toHaveLength(1);
        check(charts[0], `${path} の ${width}px`);
      }
    }
  });

  test("図の文字が、図の左右の端で切れず、互いに重ならない(図のある全ページとトップの経年の図)", async ({
    page,
  }) => {
    // 余白はデータ(目盛りの桁数や県名・年の長さ)で決まるので、決まったページだけでは、
    // 後から足したデータセットの図を見られない。図のあるページ(dist の全 HTML から)と
    // 経年の図(dist/maps から)を集める
    test.setTimeout(180_000);
    const dist = "dist";
    const pages = readdirSync(dist, { recursive: true, encoding: "utf8" })
      .filter(
        (f) =>
          (f === "index.html" || f.endsWith("/index.html")) &&
          readFileSync(`${dist}/${f}`, "utf8").includes('class="chart-switch')
      )
      .map((f) => `/${f.replace(/index\.html$/, "")}`);
    const trendMaps = readdirSync(`${dist}/maps`)
      .filter((f) =>
        readFileSync(`${dist}/maps/${f}`, "utf8").includes(
          'class="chart-switch'
        )
      )
      .map((f) => f.replace(/\.svg$/, ""));
    // 狭い幅用(320・360・390px。文字の箱は整数 px に丸まるので、幅で太さが変わる)、幅 480、
    // 幅 640(ランキングは 680)、幅 950 の版がそれぞれ出る幅
    const widths = [320, 360, 390, 520, 768, 1280];
    const measure = () =>
      page.locator(".chart-switch").evaluateAll((els) =>
        els.map((el) => {
          const shown = [...el.children].find(
            (c) => (c as HTMLElement).offsetWidth > 0
          );
          const svg = shown?.querySelector<SVGSVGElement>(
            ":scope > svg, :scope > figure > svg"
          );
          if (!svg) return { texts: 0, cut: [], overlap: [] };
          const box = svg.getBoundingClientRect();
          const scale = box.width / svg.viewBox.baseVal.width;
          const texts = [...svg.querySelectorAll("text")]
            .filter((t) => (t.textContent ?? "").trim())
            .map((t) => {
              const r = t.getBoundingClientRect();
              // 文字の箱は、字の上下に行の余白が付き、整数の px に切り上がるので、字の大きさより
              // 2〜3px 太い。字の形は字の大きさの中に収まるので、重なりは行の太さの方向(縦書きは
              // 横、横書きは縦)だけを字の大きさまで縮めた箱で比べる
              const em = parseFloat(getComputedStyle(t).fontSize) * scale;
              const vertical = /rotate\(-?90\)/.test(
                t.getAttribute("transform") ?? ""
              );
              const inset = Math.max(
                0,
                ((vertical ? r.width : r.height) - em) / 2
              );
              return {
                text: t.textContent!.trim(),
                r,
                em: vertical
                  ? {
                      left: r.left + inset,
                      right: r.right - inset,
                      top: r.top,
                      bottom: r.bottom,
                    }
                  : {
                      left: r.left,
                      right: r.right,
                      top: r.top + inset,
                      bottom: r.bottom - inset,
                    },
              };
            })
            .filter(({ r }) => r.width > 0);
          const overlap: string[] = [];
          for (let i = 0; i < texts.length; i++) {
            for (let j = i + 1; j < texts.length; j++) {
              const a = texts[i].em;
              const b = texts[j].em;
              const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
              const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
              if (w > 0 && h > 0) {
                overlap.push(
                  `${texts[i].text} と ${texts[j].text}(${w.toFixed(1)}×${h.toFixed(1)})`
                );
              }
            }
          }
          return {
            texts: texts.length,
            cut: texts
              .filter(
                ({ r }) => r.left < box.left - 0.5 || r.right > box.right + 0.5
              )
              .map(({ text }) => text),
            overlap,
          };
        })
      );
    const check = async (where: string) => {
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        const charts = await measure();
        expect(
          charts.length,
          `${where} の ${width}px の図の数`
        ).toBeGreaterThan(0);
        for (const c of charts) {
          // 図が見つからない・文字が 1 つも無いときに、下の 2 つが空回りして通らないようにする
          expect
            .soft(c.texts, `${where} の ${width}px の図の文字の数`)
            .toBeGreaterThan(0);
          expect.soft(c.cut, `${where} の ${width}px で切れた文字`).toEqual([]);
          expect
            .soft(c.overlap, `${where} の ${width}px で重なった文字`)
            .toEqual([]);
        }
      }
    };
    for (const path of pages) {
      await page.goto(path);
      await check(path);
    }
    // トップの地図は、選んだ指標の地図を差し替えて出すので、経年の図のある指標を選んで見る。
    // 集め方が丸ごと壊れたとき(印の文字列が変わったなど)にも赤にする。一部のページだけが
    // 落ちる壊れ方は捕まえない(図の数はデータセットの取り下げで変わるので、下限を置かない)
    expect(pages.length).toBeGreaterThan(1);
    expect(trendMaps.length).toBeGreaterThan(0);
    // 全国の指標は「全国と比べる」の地図で、県内の指標は地図の章の平面の地図(立体を描けないときに出す)で見る
    await blockTopWebGL(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    const entries = await page.evaluate(
      () =>
        JSON.parse(
          document.getElementById("indicator-registry")!.textContent!
        ) as Array<{ key: string }>
    );
    const chapterKeys = await page
      .locator("[data-ind]")
      .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.ind!));
    for (const key of trendMaps) {
      const entry = entries.find((e) => e.key === key);
      expect(
        entry || chapterKeys.includes(key),
        `${key} がトップのどちらかの地図にある`
      ).toBeTruthy();
      if (entry) await showIndicator(page, entry);
      else await showFlat(page, key);
      await check(`トップの ${key}`);
    }
  });

  test("狭い画面で開いてから印刷しても、折れ線が描きかけにならない", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/themes/education-poverty/");
    await page.emulateMedia({ media: "print", reducedMotion: "no-preference" });
    // A4 縦の印字幅(余白 1cm)。画面で隠れていた幅 640 の図が現れる
    await page.setViewportSize({ width: 718, height: 1000 });
    const lines = await page
      .locator(".draw-line path")
      .evaluateAll((paths) =>
        paths
          .filter((p) => p.getBoundingClientRect().width > 0)
          .map((p) => getComputedStyle(p).strokeDasharray)
      );
    expect(lines.length).toBeGreaterThan(0);
    for (const dash of lines) expect(dash).toBe("none");
  });

  test("地図の文字(凡例の帯と位置の地図の地名)は、320px の画面でも 11px 以上で、svg の外へ出ず、位置の地図の枠に重ならない", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await blockTopWebGL(page);
    // 凡例の帯(都道府県の地図)と位置の地図(沖縄の市町村の地図)を持つページと、トップで
    // 切り替えて出す地図を dist から集める
    const dist = "dist";
    const hasMapText = (html: string) =>
      html.includes("-ramp") || html.includes(">本島<");
    const pages = readdirSync(dist, { recursive: true, encoding: "utf8" })
      .filter(
        (f) =>
          (f === "index.html" || f.endsWith("/index.html")) &&
          hasMapText(readFileSync(`${dist}/${f}`, "utf8"))
      )
      .map((f) => `/${f.replace(/index\.html$/, "")}`);
    const maps = readdirSync(`${dist}/maps`)
      .filter((f) => hasMapText(readFileSync(`${dist}/maps/${f}`, "utf8")))
      .map((f) => f.replace(/\.svg$/, ""));
    expect(pages.length).toBeGreaterThan(1);
    expect(maps.length).toBeGreaterThan(1);
    const measure = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<SVGSVGElement>("main svg")]
          .filter(
            (svg) =>
              !svg.closest(".chart-switch") &&
              (svg.viewBox?.baseVal?.width ?? 0) >= 100 &&
              svg.getBoundingClientRect().width > 0
          )
          .flatMap((svg) => {
            const box = svg.getBoundingClientRect();
            const scale = box.width / svg.viewBox.baseVal.width;
            // 位置の地図の枠(塗りの無い線)。地名は枠の上に置くので、字の箱が枠に重ならない
            const frames = [...svg.querySelectorAll('g[fill="none"] path')].map(
              (p) => p.getBoundingClientRect()
            );
            return [...svg.querySelectorAll("text")]
              .filter(
                (t) =>
                  (t.textContent ?? "").trim() &&
                  t.getBoundingClientRect().width > 0
              )
              .map((t) => {
                const r = t.getBoundingClientRect();
                return {
                  text: t.textContent!.trim(),
                  font: parseFloat(getComputedStyle(t).fontSize) * scale,
                  // 外へ出た向きと量(px)。左右は 0.5px、上下は 1.5px まで許す(字の箱は
                  // 字の上下の余白を含むので、字そのものより上下に広い)。失敗したときに、
                  // どの向きにどれだけ出たかが分かるように書き出す
                  out: [
                    ["左", box.left - r.left, 0.5],
                    ["右", r.right - box.right, 0.5],
                    ["上", box.top - r.top, 1.5],
                    ["下", r.bottom - box.bottom, 1.5],
                  ]
                    .filter(([, d, allow]) => (d as number) > (allow as number))
                    .map(
                      ([side, d]) => `${side}へ ${(d as number).toFixed(2)}px`
                    )
                    .join("、"),
                  frames: frames.length,
                  onFrame: frames.some(
                    (f) =>
                      Math.min(r.right, f.right) - Math.max(r.left, f.left) >
                        0 &&
                      Math.min(r.bottom, f.bottom) - Math.max(r.top, f.top) > 0
                  ),
                };
              });
          })
      );
    let framesSeen = 0;
    const check = async (where: string) => {
      const texts = await measure();
      // 地図の文字が 1 つも無いときに、下の判定が空回りして通らないようにする
      expect(texts.length, `${where} の地図の文字の数`).toBeGreaterThan(0);
      for (const { text, font, out, frames, onFrame } of texts) {
        expect.soft(font, `${where} の「${text}」`).toBeGreaterThanOrEqual(11);
        expect.soft(out, `${where} の「${text}」が svg の外へ出る`).toBe("");
        expect
          .soft(onFrame, `${where} の「${text}」が位置の地図の枠に重なる`)
          .toBe(false);
        framesSeen += frames;
      }
    };
    // 320px は地図がいちばん縮む幅。390px と 1280px も見る
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of pages) {
        await page.goto(path);
        await check(`${path} の ${width}px`);
      }
      // 全国の指標は「全国と比べる」の地図で、県内の指標は地図の章の平面の地図(立体を描けないときに出す)で見る
      await page.goto("/");
      const entries = await page.evaluate(
        () =>
          JSON.parse(
            document.getElementById("indicator-registry")!.textContent!
          ) as Array<{ key: string }>
      );
      const chapterKeys = await page
        .locator("[data-ind]")
        .evaluateAll((els) =>
          els.map((el) => (el as HTMLElement).dataset.ind!)
        );
      for (const key of maps) {
        const entry = entries.find((e) => e.key === key);
        expect(
          entry || chapterKeys.includes(key),
          `${key} がトップのどちらかの地図にある`
        ).toBeTruthy();
        if (entry) await showIndicator(page, entry);
        else await showFlat(page, key);
        await check(`トップの ${key} の ${width}px`);
      }
    }
    // 枠の探し方が崩れて 1 つも見つからないまま、重なりの判定が空回りして通らないようにする
    expect(framesSeen).toBeGreaterThan(0);
  });
});

// 数字と、半角の空白をはさんだ後の単位(「0.1 人」「50 m」「12 か月」)は、astro.config.mjs が 1 つの組(.nobr)にし、
// global.css が折らない。組が行の途中で 2 行に分かれない
for (const width of [320, 360, 414]) {
  test(`${width}px のトップで、数字と単位の組が 2 行に分かれない`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const groups = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("main .nobr")].map((g) => {
        const range = document.createRange();
        range.selectNodeContents(g);
        const rects = [...range.getClientRects()].filter((q) => q.width > 0);
        return {
          text: g.textContent!,
          shown: rects.length > 0,
          lines: new Set(rects.map((q) => Math.round(q.top))).size,
        };
      })
    );
    const shown = groups.filter((g) => g.shown);
    expect(shown.length).toBeGreaterThan(10);
    expect(groups.map((g) => g.text)).toContain("12 か月");
    for (const g of shown) expect(g.lines, `「${g.text}」の行の数`).toBe(1);
  });
}

// 和文の折り返し(astro.config.mjs が文節の切れ目に <wbr> を入れ、見出しと短い文は word-break: keep-all で組む。global.css)。
// 折れ目が入らないと keep-all の文は幅の端で字の間から折れ、keep-all が外れると語の途中で折れる
for (const width of [320, 375, 390, 1440]) {
  test(`${width}px のトップで、見出しと短い文の語・数字と単位・固有名詞が行の途中で割れない`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    expect(await page.locator("main wbr").count()).toBeGreaterThan(100);
    const split = await page.evaluate(() => {
      const keep = [
        "10.07ポイント",
        "全国学力・学習状況調査",
        "都道府県別平均正答率",
        "最終更新",
        "小中学生",
        "データセット",
      ];
      const found: string[] = [];
      const broken: string[] = [];
      const walker = document.createTreeWalker(
        document.querySelector("main")!,
        NodeFilter.SHOW_TEXT
      );
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        const el = node.parentElement!;
        // keep-all かどうかでは絞らない(keep-all が外れた要素を数えずに通らないよう)。字の単位で折る本文
        // (データセットのカードの説明)だけを外す
        if (!el.getClientRects().length || el.closest(".card-desc")) continue;
        for (const word of keep) {
          const at = node.data.indexOf(word);
          if (at < 0) continue;
          found.push(word);
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + word.length);
          const tops = new Set(
            [...range.getClientRects()]
              .filter((r) => r.width > 0)
              .map((r) => Math.round(r.top))
          );
          if (tops.size > 1) broken.push(`${word}(${el.className})`);
        }
      }
      return { found: [...new Set(found)].sort(), broken };
    });
    expect(split.found).toEqual(
      [
        "10.07ポイント",
        "小中学生",
        "全国学力・学習状況調査",
        "最終更新",
        "データセット",
        "都道府県別平均正答率",
      ].sort()
    );
    expect(split.broken).toEqual([]);
  });
}
