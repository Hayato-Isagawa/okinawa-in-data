import { defineConfig } from "@playwright/test";

// reuseExistingServer が有効だと、他プロジェクトの dev サーバーが同じポートを
// 使っていた場合にそのサイトを検査してしまう(2026-08-02 に実際に起き、無関係な
// 83 件の失敗として現れた)。再利用はせず、ポートが埋まっていれば起動の時点で止める。
// ポートは差し替えられるようにし、globalSetup でも検査対象が本サイトであることを確かめる。
const port = Number(process.env.PREVIEW_PORT ?? 4176);
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./tests",
  globalSetup: "./tests/assert-target-site.ts",
  fullyParallel: true,
  // test.only の混入で他の spec が黙って飛ばないよう、CI では止める(playwright.vrt.config.ts と同じ)
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: {
    baseURL,
  },
  // Chromium(Chrome と Edge)に加えて WebKit(Safari のエンジン)でも全部を回す。画面の大きさや
  // UA は既定のまま(devices の端末設定は使わない — テストが自分で幅を決めている)。
  // WebKit のビルドは Safari そのものではなく、CI(Linux)のものは macOS のものとも別。
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: {
    // astro preview ではなく scripts/serve-dist.mjs で dist を配る。astro 7 の preview は
    // エージェントの下では常駐に切り替わり、webServer が「exited early」で落ちる。
    command: `node scripts/serve-dist.mjs dist ${port}`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
