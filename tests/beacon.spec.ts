/**
 * 計測のスクリプトを、E2E では外へ取りに行かないこと(fixtures.ts)。差し替えが外れても、
 * CDN が答えている間はどのテストも通るので、ここで見る。
 */
import { test, expect, STUB_HEADER } from "./fixtures";

test("計測のスクリプトは、fixture が差し替えたものが読まれて動く", async ({
  page,
}) => {
  const response = page.waitForResponse((r) =>
    r.url().startsWith("https://static.cloudflareinsights.com/")
  );
  await page.goto("/");
  expect((await response).headers()[STUB_HEADER]).toBe("1");
  // 差し替えたスクリプトが、読み込みに失敗せずに動くこと
  await expect
    .poll(() => page.evaluate(() => "__e2eBeaconStub" in window))
    .toBe(true);
});
