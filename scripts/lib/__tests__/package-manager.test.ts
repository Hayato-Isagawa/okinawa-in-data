import assert from "node:assert/strict";
import { test } from "node:test";
import { packageManagerProblems } from "../package-manager";

// 各ケースは狙う 1 条件だけを崩し、残りは満たす。返った文も見る(別の条件で落ちているだけの
// 緑を避ける)
const ok = {
  packageManager: "npm@11.20.0",
  toolVersions: "nodejs 26.13.1\n",
  nodeVersion: "26.13.1",
  bundledNpm: "11.20.0",
};

test("packageManager・.tool-versions・動いている Node・同梱の npm がそろえば通る", () => {
  assert.deepEqual(packageManagerProblems(ok), []);
});

test("packageManager が同梱の npm と違えば落ちる", () => {
  const [p, ...rest] = packageManagerProblems({ ...ok, bundledNpm: "11.19.0" });
  assert.match(
    p,
    /npm@11\.20\.0\) が、Node 26\.13\.1 の npm \(11\.19\.0\) と違う/
  );
  assert.deepEqual(rest, []);
});

test("動いている Node が .tool-versions と違えば、npm を比べずに落ちる", () => {
  const [p, ...rest] = packageManagerProblems({
    ...ok,
    nodeVersion: "26.12.0",
  });
  assert.match(
    p,
    /\(26\.12\.0\) が \.tool-versions の nodejs 26\.13\.1 と違う/
  );
  assert.deepEqual(rest, []);
});

test("packageManager が npm@<x.y.z> の形でなければ落ちる", () => {
  for (const packageManager of [
    undefined,
    "pnpm@11.20.0",
    "npm@^11.20.0",
    "npm@11.20.0+sha512.abc",
  ]) {
    const [p] = packageManagerProblems({ ...ok, packageManager });
    assert.match(p, /npm@<x\.y\.z> の形ではない/, String(packageManager));
  }
});

test(".tool-versions に nodejs の行が無ければ落ちる", () => {
  const [p] = packageManagerProblems({
    ...ok,
    toolVersions: "python 3.13.0\n",
  });
  assert.match(p, /nodejs の行が無い/);
});
