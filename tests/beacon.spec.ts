/**
 * 計測のスクリプトを、E2E では外へ取りに行かないこと(fixtures.ts)。fixture の context ごと差し替えが
 * 外れると(fixture の後始末の判定も外れるので)、CDN が答えている間はどのテストも通るので、ここで見る。
 * 後始末の判定が効くことも、ここで見る。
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

// 差し替えの印の無い応答を返し(外へは出ない)、fixture の後始末の判定がこのテストを落とすことを見る。
// 判定が効かなくなると、落ちるはずのテストが通るので、test.fail() の期待に反して赤になる
test("差し替えられずに届いた計測のスクリプトがあると、テストは落ちる", async ({
  page,
}) => {
  test.fail();
  await page.route("https://static.cloudflareinsights.com/**", (route) =>
    route.fulfill({ contentType: "text/javascript", body: "" })
  );
  const response = page.waitForResponse((r) =>
    r.url().startsWith("https://static.cloudflareinsights.com/")
  );
  await page.goto("/");
  await response;
});
