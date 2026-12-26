// build.yml が、check:all のコマンドを全部走らせることを固定する。main への push では検査が回らない(ADR 0006)
// ので、build.yml から検査が 1 つ外れると、どこも赤にならないまま、その検査が止めるはずの PR が入る。
// 例: check:package-manager が外れると、Node と packageManager の食い違いは、本番のビルドが別の npm で動くだけで現れない。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseWorkflow } from "./workflow-yaml.mjs";

const REPO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const read = (file) => fs.readFileSync(path.join(REPO, file), "utf8");

test("check:all のコマンドは、E2E を除いて全部 build.yml のステップにある", () => {
  const commands = JSON.parse(read("package.json"))
    .scripts["check:all"].split("&&")
    .map((c) => c.trim())
    // E2E は e2e.yml が回す
    .filter((c) => c !== "npm run test:e2e");
  const { build } = parseWorkflow(read(".github/workflows/build.yml")).jobs;
  // 飛ばされうるステップと、落ちても job が緑のままのステップは、走らせているものに数えない
  const run = build.steps
    .filter(
      (s) =>
        [undefined, "${{ !cancelled() }}"].includes(s.if) &&
        !s["continue-on-error"]
    )
    .map((s) => s.run?.trim());
  assert.ok(commands.length >= 10, "check:all を読めていない");
  assert.deepEqual(
    commands.filter((c) => !run.includes(c)),
    []
  );
});
