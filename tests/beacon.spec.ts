/**
 * 計測のスクリプトを、E2E では外へ取りに行かないこと(fixtures.ts)。fixture の context ごと差し替えが
 * 外れると(fixture の後始末の判定も外れるので)、CDN が答えている間はどのテストも通るので、ここで見る。
 * 後始末の判定が効くことも、ここで見る。
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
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

// beforeAll と afterAll で届いた分は、テストの前の判定とワーカーの後始末の判定が落とす。どちらも test.fail() では
// 見られない(前の判定はテストの本体より先に落ち、ワーカーの判定はどのテストにも付かない)ので、Playwright を
// 別に起動し、その終了コードと出力を見る。印の無い応答は page.route で返し、外へは出ない
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const leakingRun = (hook: "beforeAll" | "afterAll", browserName: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), "beacon-guard-"));
  const fixtures = JSON.stringify(path.join(ROOT, "tests/fixtures.ts"));
  writeFileSync(
    path.join(dir, "playwright.config.mjs"),
    `export default { testDir: ".", workers: 1, reporter: "line", use: { browserName: ${JSON.stringify(browserName)} } };\n`
  );
  writeFileSync(
    path.join(dir, "leak.spec.ts"),
    `import { test, expect, blockBeacon } from ${fixtures};
test.${hook}(async ({ browser }) => {
  const c = await browser.newContext();
  await blockBeacon(c);
  const p = await c.newPage();
  await p.route("https://static.cloudflareinsights.com/**", (r) =>
    r.fulfill({ contentType: "text/javascript", body: "" })
  );
  await p.setContent('<script src="https://static.cloudflareinsights.com/beacon.min.js"></script>');
  await c.close();
});
test("clean", async () => {
  expect(1).toBe(1);
});
`
  );
  return spawnSync(
    process.execPath,
    [
      path.join(ROOT, "node_modules/@playwright/test/cli.js"),
      "test",
      "-c",
      path.join(dir, "playwright.config.mjs"),
    ],
    { cwd: dir, encoding: "utf8", timeout: 60_000 }
  );
};

for (const [hook, when] of [
  ["beforeAll", "このテストの前"],
  ["afterAll", "afterAll か、ワーカーで最後のテストの後"],
] as const) {
  test(`${hook} で差し替えられずに届いた計測のスクリプトも、実行を落とす`, async ({
    browserName,
  }) => {
    const run = leakingRun(hook, browserName);
    const output = `${run.stdout}${run.stderr}`;
    expect(run.status, output).toBe(1);
    expect(output).toContain(`本物が届いた(${when}`);
  });
}
