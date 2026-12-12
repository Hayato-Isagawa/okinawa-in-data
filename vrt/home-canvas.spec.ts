import { fileURLToPath } from "node:url";
import { test, expect } from "../tests/fixtures";

/**
 * canvas に替わって落ち着いた後のトップ(ADR 0010)。札・指標名の注記・canvas に替わった後の組み方を見る。
 * 描いた絵は環境で変わるので、冒頭の 1 枚は撮るときに canvas だけを隠す(隠すと、下にある同じ視点の絵が写る)。
 * 札の位置は、描いた絵ではなく視点の計算と文字の大きさで決まる。地図の章の 1 枚(home-map)は、stage の中身を
 * 全部隠してパネルと読み取り欄を見る(下の絵は冒頭の姿勢のままなので、canvas だけを隠すと札と食い違う)。
 *
 * WebGL を動かすため Chromium をソフトウェア描画で起動する(hero.spec.ts と同じフラグ)。起動の設定はワーカー
 * ごとなので、ほかのページ(pages.spec.ts)と別のファイルにする — 同じ起動で全ページを撮ると、データセットの
 * ページなどが撮るたびに 700〜73,000 画素変わった(2026-12-11 手元)。
 * pages.spec.ts の home の注記にある「canvas と札が写る回」は、落ち着くのを待たずに撮った形のもの。待つ形は
 * 手元で並列に 2 幅 × 18 回撮ってすべて一致した(2026-12-11)。
 */
test.use({
  launchOptions: {
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  },
});

test("home-canvas", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  expect(
    await page.evaluate(() => "__e2eBeaconStub" in window),
    "計測のスクリプトが fixture の差し替えたものになっていない"
  ).toBe(true);
  await page.evaluate(() => {
    for (const img of Array.from(document.images)) img.loading = "eager";
  });
  await page.waitForFunction(() =>
    Array.from(document.images).every(
      (img) => img.complete && img.naturalWidth > 0
    )
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const stage = page.locator("#hero-stage");
  // CI は main のビルドでベースラインを撮る(vrt.yml)。冒頭の立体の沖縄より前の main には冒頭が無いので、
  // そのときは落ち着くのを待たずにそのまま撮る(比べると、トップが変わった差分として出る)。冒頭がある
  // ビルドでは必ず待つ。冒頭が消えたことは hero.spec.ts が落とす
  if ((await stage.count()) > 0) {
    await expect(stage).toHaveAttribute("data-stage", "canvas");
    await expect(stage).toHaveAttribute("data-settled", "true");
    for (const which of ["hi", "lo"])
      await expect(page.locator(`[data-hero-tag='${which}']`)).toBeVisible();
  }
  await expect(page).toHaveScreenshot("home-canvas.png", {
    fullPage: true,
    stylePath: fileURLToPath(
      new URL("./hide-hero-canvas.css", import.meta.url)
    ),
  });
});

test("home-map", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  expect(
    await page.evaluate(() => "__e2eBeaconStub" in window),
    "計測のスクリプトが fixture の差し替えたものになっていない"
  ).toBe(true);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // CI の main 側のベースラインに地図の章が無いときは、冒頭の次の要素まで進んで同じ切り抜きで撮る
  // (比べると、地図の章が入った差分として出る)。見分けは stage ではなく地図の章の有無で行う
  const chapter = page.locator("#map-chapter");
  const has = (await chapter.count()) > 0;
  await page.evaluate((has) => {
    const target = has
      ? document.getElementById("map-chapter")!
      : document.querySelector(".hero")?.nextElementSibling;
    if (!target) return;
    const top = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--header-h")
    );
    scrollTo({
      top: target.getBoundingClientRect().top + scrollY - (top || 0),
      behavior: "instant",
    });
  }, has);
  if (has) {
    const stage = page.locator("#hero-stage");
    await expect(stage).toHaveAttribute("data-stage", "canvas");
    await expect(stage).toHaveAttribute("data-settled", "true");
    for (const which of ["hi", "lo"])
      await expect(page.locator(`[data-map-tag='${which}']`)).toBeVisible();
  }
  await expect(page).toHaveScreenshot("home-map.png", {
    stylePath: fileURLToPath(new URL("./hide-map-stage.css", import.meta.url)),
  });
});
