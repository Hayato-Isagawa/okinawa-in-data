import { test } from "node:test";
import assert from "node:assert/strict";
import { buildHero } from "../explore-scene";
import { regionPoints, toWorld } from "../hero-view";

// 地図の章で範囲を選ぶと、その範囲の島に視点を合わせる(src/lib/hero-map.ts)。石垣市の尖閣諸島と北大東村の沖大東島は、
// いちばん大きい島から遠く、収めると島が小さくなるので、範囲には入れない(「全体」には入れる)
const { scene } = buildHero();
const muni = (name: string) => scene.munis.find((m) => m.name === name)!;
const has = (pts: ReturnType<typeof regionPoints>, poly: number[][][]) => {
  const [x, , z] = toWorld(poly[0][0]).toArray();
  return pts.some((p) => Math.abs(p.x - x) < 1e-9 && Math.abs(p.z - z) < 1e-9);
};
const far = (name: string) =>
  muni(name).s.filter(
    (poly) =>
      Math.hypot(
        poly[0][0][0] - muni(name).a[0],
        poly[0][0][1] - muni(name).a[1]
      ) > 150
  );

test("宮古と八重山の範囲には、石垣市の尖閣諸島を入れず、石垣島は入れる。「全体」には尖閣諸島も入れる", () => {
  const senkaku = far("石垣市");
  assert.ok(senkaku.length >= 3, "石垣市の遠い島(尖閣諸島)");
  const region = regionPoints(scene, "sakishima");
  const all = regionPoints(scene, "all");
  for (const poly of senkaku) {
    assert.equal(has(region, poly), false);
    assert.equal(has(all, poly), true);
  }
  // 石垣島は、石垣市でいちばん大きい島(外周の面積で比べる)
  const area = (poly: number[][][]) =>
    Math.abs(
      poly[0].reduce(
        (sum, [x, y], i, ring) =>
          sum +
          x * ring[(i + 1) % ring.length][1] -
          ring[(i + 1) % ring.length][0] * y,
        0
      ) / 2
    );
  const ishigaki = muni("石垣市").s.reduce((p, q) =>
    area(q) > area(p) ? q : p
  );
  assert.ok(!senkaku.includes(ishigaki), "いちばん大きい島は尖閣諸島ではない");
  assert.equal(has(region, ishigaki), true);
});

test("大東の範囲には、北大東村の沖大東島を入れず、北大東島と南大東島は入れる", () => {
  const oki = far("北大東村");
  assert.equal(oki.length, 1, "北大東村の遠い島(沖大東島)");
  const region = regionPoints(scene, "daito");
  assert.equal(has(region, oki[0]), false);
  assert.equal(has(regionPoints(scene, "all"), oki[0]), true);
  for (const name of ["北大東村", "南大東村"])
    assert.equal(
      has(
        region,
        muni(name).s.find((p) => !oki.includes(p))!
      ),
      true,
      name
    );
});
