/**
 * playwright.config.ts が、どのテストファイルをどのブラウザで回すかを固定する。
 *
 * WebKit では a11y.spec.ts を回さない。その設定を少し書き換えるだけで、テストファイルが
 * どのブラウザでも回らなくなる(Chromium の project を消す、testIgnore を全体へ移す、
 * 正規表現を広げる)。回らないテストは落ちないので、E2E は緑のまま検査だけが消える。
 */
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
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
