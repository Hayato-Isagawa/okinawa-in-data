/**
 * playwright.config.ts が、どのテストファイルをどのブラウザで回すかを固定する。
 *
 * WebKit では a11y.spec.ts を回さない。その設定を少し書き換えるだけで、テストファイルが
 * どのブラウザでも回らなくなる(Chromium の project を消す、testIgnore を全体へ移す、
 * 正規表現を広げる)。回らないテストは落ちないので、E2E は緑のまま検査だけが消える。
 *
 * E2E と VRT の webServer が、ポートに残っている別のサーバーを使わないことも固定する。使うと、
 * 同じポートで配っている別のビルド(このリポの別の作業ツリーなど)を検査して通る。globalSetup
 * の assert-target-site.ts は title しか見ないので、このリポのビルドどうしは見分けられない。
 *
 * E2E と VRT の testDir と testMatch も固定する。e2e-fixtures.test.ts は tests/ と vrt/ の下を既定の
 * testMatch で集めて見るので、Playwright が別の場所や別の名前のファイルを走らせると、そのファイルは
 * 計測のスクリプトの差し替えの検査から黙って外れる。
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import config from "../../../playwright.config";

const specs = readdirSync(
  fileURLToPath(new URL("../../../tests", import.meta.url))
)
  .filter((f) => f.endsWith(".spec.ts"))
  .map((f) => `tests/${f}`);

const ignored = (pattern: unknown, file: string) =>
  (Array.isArray(pattern)
    ? pattern
    : pattern === undefined
      ? []
      : [pattern]
  ).some((p) =>
    p instanceof RegExp ? p.test(file) : file.includes(String(p))
  );

const project = (browserName: string) =>
  (config.projects ?? []).filter((p) => p.use?.browserName === browserName);

test("Chromium の project は 1 つで、どのテストファイルも外していない", () => {
  assert.ok(specs.includes("tests/a11y.spec.ts"), "tests/a11y.spec.ts が無い");
  assert.equal(config.testIgnore, undefined, "config 全体の testIgnore がある");
  assert.equal(config.testMatch, undefined, "config 全体の testMatch がある");
  const [chromium, ...rest] = project("chromium");
  assert.ok(chromium, "Chromium の project が無い");
  assert.deepEqual(rest, [], "Chromium の project が複数ある");
  assert.equal(chromium.testIgnore, undefined);
  assert.equal(chromium.testMatch, undefined);
  assert.equal(chromium.grep, undefined);
  assert.equal(chromium.grepInvert, undefined);
});

test("WebKit の project が外すのは a11y.spec.ts だけ", () => {
  const [webkit, ...rest] = project("webkit");
  assert.ok(webkit, "WebKit の project が無い");
  assert.deepEqual(rest, [], "WebKit の project が複数ある");
  assert.equal(webkit.testMatch, undefined);
  assert.equal(webkit.grep, undefined);
  assert.equal(webkit.grepInvert, undefined);
  assert.deepEqual(
    specs.filter((f) => ignored(webkit.testIgnore, f)),
    ["tests/a11y.spec.ts"]
  );
});

// CI の有無で値を変える書き方(`!process.env.CI` など)も捕まえるため、手元に当たる環境(CI も
// GITHUB_ACTIONS も無い)と、GitHub Actions に当たる環境(CI=true と GITHUB_ACTIONS=true)の
// それぞれで、子プロセスに設定を読み直させる。VRT は、vrt.yml が step に渡す VRT_DIST の値ごとの回も
// 足す(値は vrt.yml から読み、書き写さない)。どの回も、ほかに渡すのは PATH・HOME・TMPDIR
// (tsx の一時ファイルの置き場)だけ。親の環境を受け継ぐと、CI を空文字にしてもキーは残り
// (`process.env.CI === undefined` を見逃す)、GitHub Actions の中では GITHUB_ACTIONS が
// 両方の回に付いてくる。これら以外の変数や、コマンドの引数(process.argv)で切り替える書き方は捕まえない
type Run = { where: string; env: Record<string, string> };
const runs: Run[] = [
  { where: "手元(CI なし)", env: {} },
  {
    where: "GitHub Actions(CI=true)",
    env: { CI: "true", GITHUB_ACTIONS: "true" },
  },
];

const vrtDists = (
  parse(
    readFileSync(
      fileURLToPath(
        new URL("../../../.github/workflows/vrt.yml", import.meta.url)
      ),
      "utf8"
    )
  ) as { jobs: Record<string, { steps: { env?: Record<string, unknown> }[] }> }
).jobs.vrt.steps.flatMap((step) =>
  step.env?.VRT_DIST === undefined ? [] : [String(step.env.VRT_DIST)]
);

const configs: { file: string; testDir: string; runs: Run[] }[] = [
  { file: "playwright.config.ts", testDir: "./tests", runs },
  {
    file: "playwright.vrt.config.ts",
    testDir: "./vrt",
    runs: [
      ...runs,
      ...vrtDists.map((dist) => ({
        where: `vrt.yml(VRT_DIST=${dist})`,
        env: { CI: "true", GITHUB_ACTIONS: "true", VRT_DIST: dist },
      })),
    ],
  },
];

test("vrt.yml から VRT_DIST の値が読める", () => {
  assert.ok(vrtDists.length >= 2, `VRT_DIST が ${vrtDists.length} 件しかない`);
});

// 子プロセスで config を読み、expr(config を c とする式)の値を JSON で返す
const load = (
  file: string,
  env: Record<string, string>,
  expr: string
): unknown =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `const { default: c } = await import(${JSON.stringify(
          new URL(`../../../${file}`, import.meta.url).href
        )}); console.log(JSON.stringify(${expr}));`,
      ],
      {
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          TMPDIR: tmpdir(),
          ...env,
        },
        encoding: "utf8",
        timeout: 30_000,
      }
    )
  );

for (const { file, testDir, runs } of configs) {
  test(`${file} の webServer は、CI でも手元でも、残っている別のサーバーを使わない`, () => {
    for (const { where, env } of runs) {
      const servers = load(
        file,
        env,
        "[c.webServer ?? []].flat()"
      ) as unknown[];
      assert.ok(servers.length > 0, `${where} で webServer が無い`);
      for (const server of servers) {
        assert.equal(
          (server as { reuseExistingServer?: unknown }).reuseExistingServer,
          false,
          where
        );
      }
    }
  });

  // testMatch は正規表現だと JSON で {} になるので、有る無しだけを取り出す
  test(`${file} は、どの環境でも ${testDir} の下を既定の testMatch で集める(project も変えない)`, () => {
    for (const { where, env } of runs) {
      assert.deepEqual(
        load(
          file,
          env,
          `{ testDir: c.testDir, testMatch: c.testMatch !== undefined, projects: (c.projects ?? []).map((p) => ({ name: p.name, testDir: p.testDir !== undefined, testMatch: p.testMatch !== undefined })) }`
        ),
        {
          testDir,
          testMatch: false,
          projects: (
            load(file, env, "(c.projects ?? []).map((p) => p.name)") as string[]
          ).map((name) => ({ name, testDir: false, testMatch: false })),
        },
        where
      );
    }
  });
}
