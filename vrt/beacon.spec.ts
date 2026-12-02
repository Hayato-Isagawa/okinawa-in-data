import { test, expect, useRealBeacon } from "../tests/fixtures";

// VRT では本物の計測のスクリプトを読ませない(撮る絵が CDN の応答しだいになる)。fixture の useRealBeacon が
// VRT の中で例外になることを見る。外れると、vrt/ の spec が useRealBeacon を(別名でも)呼べば本物を読み、
// 後始末の判定もその context を免除するので、どこも赤にならない
test("useRealBeacon は VRT では例外になる", async ({ context }) => {
  expect(() => useRealBeacon(context)).toThrow(
    "VRT では本物の計測のスクリプトを読まない"
  );
});
