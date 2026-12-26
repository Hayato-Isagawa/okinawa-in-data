/**
 * E2E の全テストに共通の準備。spec は `test` と `expect` を @playwright/test ではなく、ここから読む。
 * VRT(vrt/ の spec)も、同じ差し替えのためにここから読む。差し替えが効いたことは、vrt/pages.spec.ts が
 * 撮る前に実行時にも見る。
 *
 * 計測のスクリプト(Cloudflare Web Analytics の beacon.min.js。BaseLayout.astro が全ページで読む)は、
 * 外へ取りに行かずに、ここで中身の無いスクリプトを返す。async でも、読み込みが終わるまでページの
 * load は来ないので、CI からこの CDN への通信が止まると、load を待つ page.goto が時間切れになる
 * (2026-12-02 に WebKit の 1 件で起きた。原因は推測で、確かめていない)。
 * 差し替えても CSP の script-src の検査は残る — ブラウザは CSP で止めるスクリプトを取りに行かないので、
 * 違反はここに届く前に出る。スクリプトが動かないので送信は起きず、connect-src の送信先の許可は見なくなる。
 * 本物で見るテストは useRealBeacon で戻す(explore.spec.ts の CSP のテスト)。
 *
 * 差し替えが外れて本物が届いたら落とす(下の beaconGuard と beaconWorkerGuard)。blockBeacon を通した
 * context(fixture の context も通る)で、差し替えの印の無い計測のスクリプトの応答を見たら記録し、
 * テストの前と後に見る。テストの外(beforeAll・afterAll)で届いた分は、同じワーカーで次に走るテストの前で落とす
 * (そのテストは無関係でも落ちる)。次のテストが無ければワーカーの後始末で落とす。retries を足すと、次のテストが
 * retry で通って漏れる(2026-12 時点で E2E も VRT も retries は 0)。route の書き方(別名・glob・関数・continue・fetch・unroute)によらず、応答が届いたかで見る。
 * useRealBeacon を呼んだ context だけは記録しない(VRT では useRealBeacon を呼ぶと例外にする。vrt/beacon.spec.ts が見る)。
 * 次は記録されない。
 * - fixture を通らないテスト(@playwright/test の test)と、blockBeacon を通らない context。e2e-fixtures.test.ts が
 *   字面で見る形(import・newContext・newPage)はそこで止まるが、字面の届かない形は残る
 * - 応答の来なかった回。CDN が答えずに待ち続ければ load を待つ goto が時間切れになるが、接続を断られる・
 *   名前が引けないなどですぐ失敗した回は、何も起きずに通る
 * - context を閉じた後に届くはずだった応答(waitUntil: "commit" で先に終えたテストなど)
 * 判定が効くことは beacon.spec.ts が見る。
 *
 * 応答が返らないときを見るテストは、page.route で応答しないハンドラーを足す。page の route は
 * context の route より先に当たるので、ここの応答には落ちない。
 * browser.newContext で自分で作る context には fixture が効かないので、作った直後に blockBeacon を呼ぶ。
 * spec(E2E と VRT)がここから読むこと、ほかのファイルが @playwright/test から値を読まないこと、
 * blockBeacon の呼び出しは、scripts/lib/__tests__/e2e-fixtures.test.ts が字面で見る。
 */
import { basename } from "node:path";
import { test as base, expect, type BrowserContext } from "@playwright/test";

const BEACON = "https://static.cloudflareinsights.com/**";
// 差し替えた応答の印。beacon.spec.ts が、外へ取りに行っていないことをこれで見る
export const STUB_HEADER = "x-e2e-beacon-stub";

const real = new WeakSet<BrowserContext>();
const leaked: string[] = [];

export const blockBeacon = (context: BrowserContext) => {
  context.on("response", (response) => {
    if (
      response.url().startsWith("https://static.cloudflareinsights.com/") &&
      !(STUB_HEADER in response.headers()) &&
      !real.has(context)
    )
      leaked.push(response.url());
  });
  return context.route(BEACON, (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      headers: { [STUB_HEADER]: "1" },
      body: "window.__e2eBeaconStub = true;",
    })
  );
};

// 後に足した route が先に当たるので、blockBeacon の差し替えより前に、外へ取りに行かせる。
// VRT では呼ばせない(撮る絵が CDN の応答しだいになる)。別名で読んでも効くよう、呼ばれた側で見る。
// VRT の testDir が vrt/ であることは playwright-config.test.ts が固定している
export const useRealBeacon = (context: BrowserContext) => {
  if (basename(base.info().project.testDir) === "vrt")
    throw new Error("VRT では本物の計測のスクリプトを読まない(useRealBeacon)");
  real.add(context);
  return context.route(BEACON, (route) => route.continue());
};

// 記録を取り出して空にし、本物が届いていたら落とす。テストの前にも見るのは、テストの外(beforeAll・前のファイルの
// afterAll)で届いた分を次のテストで落とすため。そのワーカーで最後に届いた分はワーカーの後始末で落とす
const check = (when: string) =>
  expect(
    leaked.splice(0),
    `計測のスクリプトが差し替えられずに本物が届いた(${when}。useRealBeacon を呼んでいない context)`
  ).toEqual([]);

export const test = base.extend<
  { beaconGuard: void },
  { beaconWorkerGuard: void }
>({
  beaconWorkerGuard: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright は fixture の第 1 引数の分割代入を求める
    async ({}, use) => {
      await use();
      check("afterAll か、ワーカーで最後のテストの後");
    },
    { scope: "worker", auto: true },
  ],
  beaconGuard: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright は fixture の第 1 引数の分割代入を求める
    async ({}, use) => {
      check(
        "このテストの前。beforeAll か、同じワーカーで前に走った afterAll など"
      );
      await use();
      check("このテスト");
    },
    { auto: true },
  ],
  context: async ({ context }, use) => {
    await blockBeacon(context);
    await use(context);
  },
});

export { expect };
