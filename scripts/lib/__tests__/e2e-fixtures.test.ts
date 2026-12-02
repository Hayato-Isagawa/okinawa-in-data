/**
 * E2E と VRT のテストが、計測のスクリプトを差し替える共通の準備(tests/fixtures.ts)を通ることを字面で見る。
 *
 * @playwright/test から test を読んで登録したテストと、blockBeacon を通さない context は、外の CDN へ
 * 取りに行く。CDN が答えている間はそれでも通るので、E2E も VRT も緑のまま差し替えだけが外れる。
 * fixture を通ったテストで本物が届いたことは、fixture の後始末が実行時に見る(tests/fixtures.ts。
 * route の書き方によらない)。ここが見るのは、その実行時の検査が届かない 2 つ — fixture を通らない
 * テストと、blockBeacon を通らない context — のうち、字面で見分けられる形(import・newContext・newPage)と、
 * fixture の判定(beaconGuard)の上書き。
 *
 * 見るのは tests/ と vrt/ の下の全部のソース。spec は Playwright の既定の testMatch で選ぶ(E2E と VRT の
 * config がそれを変えないことは playwright-config.test.ts が見る)。spec でないファイルも、import された
 * 先で test() を登録できるので、@playwright/test から値を読ませない。
 * 字面で見るので、次は捕まえない。
 * - 動的な import と require の行き先を組み立てる形(変数・連結・createRequire など)と、tests/・vrt/ の外に
 *   あるファイルで登録する形
 * - newContext・newPage・launchPersistentContext 以外の手段で context や page を作る形
 * - newPage の受け手は名前で見る。browser を context という名前で受ける形({ browser: context })は通り、
 *   逆に、page.context().newPage()・ctx で受けた fixture の context・作った context を別の変数に移してから
 *   blockBeacon を通す形は、正しくても落ちる
 * - 入れ子のディレクトリの spec は、import のパスが ./fixtures(vrt/ は ../tests/fixtures)でないので、
 *   正しく読んでいても落ちる
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
// Playwright の既定の testMatch(`**/*.@(spec|test).?(c|m)[jt]s?(x)`)と同じ形。Playwright は
// 大文字小文字を区別せずに当てるので(x.Spec.ts も走る)、ここも区別しない
const SPEC = /\.(spec|test)\.[cm]?[jt]sx?$/i;
const collect = (dir: string) =>
  readdirSync(`${root}/${dir}`, { recursive: true })
    .map(String)
    .filter((f) => /\.[cm]?[jt]sx?$/i.test(f))
    .map((f) => ({
      dir,
      file: `${dir}/${f}`,
      spec: SPEC.test(f),
      src: readFileSync(`${root}/${dir}/${f}`, "utf8"),
    }));
const files = [...collect("tests"), ...collect("vrt")];
const e2eSpecs = files.filter((f) => f.dir === "tests" && f.spec);
const vrtSpecs = files.filter((f) => f.dir === "vrt" && f.spec);

// 整形ツールが折り返した形({ のあとで改行する)も読む。vrt/ からは ../tests/fixtures
const fixtureImport: Record<string, RegExp> = {
  tests: /^import \{([^}]*)\} from "\.\/fixtures(?:\.ts)?";$/m,
  vrt: /^import \{([^}]*)\} from "\.\.\/tests\/fixtures(?:\.ts)?";$/m,
};

test("どの spec も、test を fixtures から読む", () => {
  assert.ok(
    e2eSpecs.length >= 9,
    `E2E の spec が ${e2eSpecs.length} 本しか見つからない`
  );
  assert.ok(vrtSpecs.length >= 1, "VRT の spec が見つからない");
  for (const { dir, file, src } of [...e2eSpecs, ...vrtSpecs]) {
    const names = (src.match(fixtureImport[dir])?.[1] ?? "")
      .split(",")
      .map((n) => n.trim().split(/\s+as\s+/)[0]);
    assert.ok(
      names.includes("test"),
      `${file} が fixtures から test を読んでいない`
    );
  }
});

test("fixtures.ts 以外は、@playwright/test から型しか読まず、fixture の判定を上書きしない(spec でないファイルも)", () => {
  // @playwright/test の中身は playwright/test なので、どちらの名前で読んでも同じ test が返る
  // \x60 はバッククォート(テンプレート文字列で書いた import も読む)
  const source = String.raw`["'\x60](?:@playwright\/test|playwright\/test)["'\x60]`;
  let checked = 0;
  for (const { file, src } of files) {
    if (file === "tests/fixtures.ts") continue;
    checked++;
    for (const m of src.matchAll(
      new RegExp(String.raw`^(?:import|export)\b[^;]*?from\s*${source}`, "gm")
    )) {
      assert.match(m[0], /^(?:import|export) type /, `${file}: ${m[0]}`);
    }
    assert.doesNotMatch(
      src,
      new RegExp(String.raw`require\(\s*${source}`),
      file
    );
    // 型の位置の import("@playwright/test").Page は値を読まないので通す。.then や .test は落とす
    assert.doesNotMatch(
      src,
      new RegExp(String.raw`import\(\s*${source}\s*\)(?!\.[A-Z])`),
      file
    );
    // test.use({ beaconGuard: ... }) で後始末の判定を差し替えると、実行時の検査が外れる
    assert.doesNotMatch(
      src,
      /beacon\w*Guard/,
      `${file} が fixture の判定に触れている`
    );
  }
  assert.ok(checked >= 12, `見たファイルが ${checked} 本しかない`);
});

test("browser.newContext で作った context は、作った直後に blockBeacon を通し、newPage はその context で開く", () => {
  let contexts = 0;
  let pages = 0;
  for (const { file, src } of files) {
    const blocked = [
      ...src.matchAll(
        /(?:const|let) (\w+) = await \w+\.newContext\([^;]*\);\s*await blockBeacon\(\1\);/g
      ),
    ].map((m) => m[1]);
    // newContext を通らずに context を作る形と、角括弧で呼んで字面を外す形は、使わせない
    assert.doesNotMatch(
      src,
      /launchPersistentContext|\[\s*["'`](?:newContext|newPage)["'`]\s*\]/,
      `${file} が newContext・newPage の字面を通らずに context か page を作る`
    );
    const allContexts = src.match(/\.newContext\(/g)?.length ?? 0;
    assert.equal(
      blocked.length,
      allContexts,
      `${file} に blockBeacon を通さない newContext がある`
    );
    // 受け手が fixture の context か、上で blockBeacon を通した変数の newPage だけを数える。
    // browser.newPage や別名の browser、式の結果(x.browser()!.newPage)は、ここに当たらず落ちる
    const ok = new Set(["context", ...blocked]);
    const allPages = src.match(/\.newPage\(/g)?.length ?? 0;
    const okPages = [...src.matchAll(/(?<![\w$.])(\w+)\.newPage\(/g)].filter(
      (m) => ok.has(m[1])
    ).length;
    assert.equal(
      okPages,
      allPages,
      `${file} に blockBeacon を通した context 以外の newPage がある`
    );
    contexts += allContexts;
    pages += allPages;
  }
  // 0 件で緑にならないよう、2026-12 時点の 3 か所ずつを下限にする
  assert.ok(contexts >= 3, `newContext が ${contexts} か所しか見つからない`);
  assert.ok(pages >= 3, `newPage が ${pages} か所しか見つからない`);
});
