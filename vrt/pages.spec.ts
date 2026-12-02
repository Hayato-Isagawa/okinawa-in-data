import { test, expect } from "../tests/fixtures";

/**
 * ビジュアルリグレッションテスト。
 *
 * 比較方式はファミリーと同じ「案A + コンテンツ中立」で、CI 内で main と PR の両方を
 * ビルドし、同一 Linux 環境で撮影して比べる。ベースライン PNG はコミットしない
 * (`vrt/__screenshots__/` は gitignore)。システムフォント描画の
 * macOS↔Linux 差を避けるため。
 *
 * デザイントークンは姉妹リポの sync-family-tokens.yml がファミリー横断で
 * 同期しているのに、視覚回帰を見ているのは evi / law / watch の 3 本だけだった。
 * トークンが動いてもこのリポでは誰も見ていない状態だったので入れる。
 *
 * ## このリポは撮りやすい
 *
 * テーマ切替が無く(localStorage も prefers-color-scheme も見ていない)、
 * `client:` の hydration も無い。チャートと地図はビルド時に静的 SVG として
 * 焼かれる(ADR 0001)。つまり撮るたびに変わる要素が構造的に無い。
 * 例外は立体地図のページ(/explore/、ADR 0009)で、地図を WebGL で描く。描画の結果が
 * 環境で変わりうるので、そこだけ地図を覆って撮る(下の mask)。
 *
 * ## 撮らないページ
 *
 * `/changelog/` は PR ごとに 1 行増えるので、撮ると内容の追加だけで必ず差分が
 * 出て本当の崩れが埋もれる(edu-evidence #428 で確認済み)。
 *
 * ## 計測のスクリプト
 *
 * E2E と同じ fixture(tests/fixtures.ts)を通し、計測のスクリプトを外へ取りに行かずに
 * 中身の無いスクリプトで応答する。読み込みが終わるまで load も networkidle も来ないので、
 * CDN への通信が止まると goto が時間切れになる。スクリプトは何も描かないので、撮る絵は
 * 変わらない。main 側も PR 側もこの spec で撮るので、差し替えは両方に効く。
 */

interface Target {
  name: string;
  path: string;
  /** 撮るときに覆う要素。描画の結果が環境で変わりうるものだけに使う */
  mask?: string;
}

// 全ページは撮らない。テンプレートの代表を選ぶ。
// データセットは市町村(地図あり) / 都道府県 / 経年の 3 型があるので 1 本ずつ。
const pages: Target[] = [
  { name: "home", path: "/" },
  { name: "about", path: "/about/" },
  { name: "glossary", path: "/glossary/" },
  { name: "methodology", path: "/methodology/" },
  { name: "theme-education-poverty", path: "/themes/education-poverty/" },
  { name: "datasets-index", path: "/datasets/" },
  { name: "dataset-shichoson", path: "/datasets/gakureki-okinawa-shichoson/" },
  {
    name: "dataset-todofuken",
    path: "/datasets/gakuryoku-chosa-r7-todofuken/",
  },
  { name: "dataset-keinen", path: "/datasets/shingaku-ritsu-keinen/" },
  { name: "area-index", path: "/area/" },
  { name: "area-naha", path: "/area/naha/" },
  // 人口の小さい村。データ欠損時の描き分けが崩れていないかを見る
  { name: "area-aguni", path: "/area/aguni/" },
  // 検索 UI はクライアントで描く。初期表示(入力欄のみ)を撮る
  { name: "search", path: "/search/" },
  // 立体地図(ADR 0009)。地図は WebGL で描くので覆って撮り、まわりの操作・凡例・表を見る
  { name: "explore", path: "/explore/", mask: "#explore-stage" },
  { name: "not-found", path: "/404.html" },
];

for (const p of pages) {
  test(p.name, async ({ page }) => {
    await page.goto(p.path, { waitUntil: "networkidle" });
    // fixture の context ごと差し替えが外れると(後始末の判定も外れるので)、CDN が答えている間は
    // 撮れて差分 0 で通るので、ここで見る
    expect(
      await page.evaluate(() => "__e2eBeaconStub" in window),
      "計測のスクリプトが fixture の差し替えたものになっていない"
    ).toBe(true);

    // 遅延画像があれば読み込ませてから撮る。スクロールに頼ると、読み込みを
    // 開始していない lazy 画像がビューポートから遠ざかって以後読み込まれない
    // (姉妹リポで実測)。lazy を降ろして完了を待つ。
    await page.evaluate(() => {
      for (const img of Array.from(document.images)) img.loading = "eager";
    });
    await page.waitForFunction(() =>
      Array.from(document.images).every(
        (img) => img.complete && img.naturalWidth > 0
      )
    );

    await expect(page).toHaveScreenshot(`${p.name}.png`, {
      fullPage: true,
      mask: p.mask ? [page.locator(p.mask)] : undefined,
    });
  });
}
