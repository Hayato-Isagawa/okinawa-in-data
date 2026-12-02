/**
 * E2E の全テストに共通の準備。spec は `test` と `expect` を @playwright/test ではなく、ここから読む。
 * VRT(vrt/pages.spec.ts)も、同じ差し替えのためにここから読む。VRT が読むことは字面では見ておらず、
 * pages.spec.ts が撮る前に差し替えたスクリプトが動いたことを実行時に見る。
 *
 * 計測のスクリプト(Cloudflare Web Analytics の beacon.min.js。BaseLayout.astro が全ページで読む)は、
 * 外へ取りに行かずに、ここで中身の無いスクリプトを返す。async でも、読み込みが終わるまでページの
 * load は来ないので、CI からこの CDN への通信が止まると、load を待つ page.goto が時間切れになる
 * (2026-12-02 に WebKit の 1 件で起きた。原因は推測で、確かめていない)。
 * 差し替えても CSP の script-src の検査は残る — ブラウザは CSP で止めるスクリプトを取りに行かないので、
 * 違反はここに届く前に出る。スクリプトが動かないので送信は起きず、connect-src は見なくなる。
 * 本物で見るテストは useRealBeacon で戻す(explore.spec.ts の CSP のテスト)。
 *
 * 応答が返らないときを見るテストは、page.route で応答しないハンドラーを足す。page の route は
 * context の route より先に当たるので、ここの応答には落ちない。
 * browser.newContext で自分で作る context には fixture が効かないので、作った直後に blockBeacon を呼ぶ。
 * spec がここから読むことと、その呼び出しは scripts/lib/__tests__/e2e-fixtures.test.ts が字面で見る。
 */
import { test as base, type BrowserContext } from "@playwright/test";

const BEACON = "https://static.cloudflareinsights.com/**";
// 差し替えた応答の印。beacon.spec.ts が、外へ取りに行っていないことをこれで見る
export const STUB_HEADER = "x-e2e-beacon-stub";

export const blockBeacon = (context: BrowserContext) =>
  context.route(BEACON, (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      headers: { [STUB_HEADER]: "1" },
      body: "window.__e2eBeaconStub = true;",
    })
  );

// 後に足した route が先に当たるので、blockBeacon の差し替えより前に、外へ取りに行かせる
export const useRealBeacon = (context: BrowserContext) =>
  context.route(BEACON, (route) => route.continue());

export const test = base.extend({
  context: async ({ context }, use) => {
    await blockBeacon(context);
    await use(context);
  },
});

export { expect } from "@playwright/test";
