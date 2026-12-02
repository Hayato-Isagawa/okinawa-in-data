/**
 * E2E と VRT の spec が、計測のスクリプトを差し替える共通の準備(tests/fixtures.ts)を通ることを字面で見る。
 *
 * @playwright/test から test を読む spec と、browser.newContext で作った直後に blockBeacon を
 * 呼ばない context は、外の CDN へ取りに行く。CDN が答えている間はそれでも通るので、E2E も VRT も
 * 緑のまま差し替えだけが外れる。差し替えそのものが効くことは、E2E は tests/beacon.spec.ts が、
 * VRT は vrt/pages.spec.ts の各テストが見る。
 * 見るファイルは Playwright が集めるものと同じにする(E2E は tests/、VRT は vrt/ の下を再帰的に、
 * 既定の testMatch で。E2E の config に testMatch が無いことは playwright-config.test.ts が、
 * VRT の config はここで見る)。
 * 字面で見るので、動的な import、別名で受けた browser、作った context を別の変数に移してから
 * 呼ぶ形は捕まえない。
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vrtConfig from "../../../playwright.vrt.config";

const root = fileURLToPath(new URL("../../..", import.meta.url));
// Playwright の既定の testMatch(`**/*.@(spec|test).?(c|m)[jt]s?(x)`)と同じ形。Playwright は
// 大文字小文字を区別せずに当てるので(x.Spec.ts も走る)、ここも区別しない
const collect = (dir: string) =>
  readdirSync(`${root}/${dir}`, { recursive: true })
    .map(String)
    .filter((f) => /\.(spec|test)\.[cm]?[jt]sx?$/i.test(f))
    .map((f) => ({
      dir,
      file: `${dir}/${f}`,
      src: readFileSync(`${root}/${dir}/${f}`, "utf8"),
    }));
const e2eSpecs = collect("tests");
const vrtSpecs = collect("vrt");
const specs = [...e2eSpecs, ...vrtSpecs];

// 整形ツールが折り返した形({ のあとで改行する)も読む。vrt/ からは ../tests/fixtures
const fixtureImport: Record<string, RegExp> = {
  tests: /^import \{([^}]*)\} from "\.\/fixtures(?:\.ts)?";$/m,
  vrt: /^import \{([^}]*)\} from "\.\.\/tests\/fixtures(?:\.ts)?";$/m,
};

test("どの spec も、test を fixtures から読み、@playwright/test からは型しか読まない", () => {
  assert.ok(
    e2eSpecs.length >= 9,
    `E2E の spec が ${e2eSpecs.length} 本しか見つからない`
  );
  assert.ok(vrtSpecs.length >= 1, "VRT の spec が見つからない");
  assert.equal(vrtConfig.testDir, "./vrt", "VRT の testDir が vrt/ でない");
  assert.equal(
    vrtConfig.testMatch,
    undefined,
    "VRT の config に testMatch がある"
  );
  for (const p of vrtConfig.projects ?? []) {
    assert.equal(
      p.testMatch,
      undefined,
      `VRT の ${p.name} に testMatch がある`
    );
    assert.equal(p.testDir, undefined, `VRT の ${p.name} に testDir がある`);
  }
  for (const { dir, file, src } of specs) {
    const names = (src.match(fixtureImport[dir])?.[1] ?? "")
      .split(",")
      .map((n) => n.trim().split(/\s+as\s+/)[0]);
    assert.ok(
      names.includes("test"),
      `${file} が fixtures から test を読んでいない`
    );
    for (const m of src.matchAll(
      /^import\b[^;]*from\s*["']@playwright\/test["']/gm
    )) {
      assert.match(m[0], /^import type /, `${file}: ${m[0]}`);
    }
    assert.doesNotMatch(src, /require\(\s*["']@playwright\/test["']/, file);
  }
});

test("browser.newContext で作った context は、作った直後に blockBeacon を通す", () => {
  let found = 0;
  for (const { file, src } of specs) {
    assert.doesNotMatch(
      src,
      /browser\.newPage\(/,
      `${file} が browser.newPage を使う`
    );
    const all = src.match(/\.newContext\(/g)?.length ?? 0;
    const blocked = [
      ...src.matchAll(
        /(?:const|let) (\w+) = await browser\.newContext\([^;]*\);\s*await blockBeacon\(\1\);/g
      ),
    ].length;
    assert.equal(
      blocked,
      all,
      `${file} に blockBeacon を通さない newContext がある`
    );
    found += all;
  }
  // 0 件で緑にならないよう、2026-12 時点の 3 か所を下限にする
  assert.ok(found >= 3, `newContext が ${found} か所しか見つからない`);
});
