// @ts-check
import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { addPhraseBreaks } from "./src/lib/phrase-breaks.ts";

/**
 * トップの HTML の和文に、文節の切れ目の折れ目(<wbr>)を入れる。トップの見出しと短い文は keep-all で組むので、語や数字の
 * 途中では折れない(src/lib/phrase-breaks.ts)。ほかのページは字の単位で折る組み方のままなので入れない(Chromium は
 * white-space: nowrap の中でも <wbr> で折り、表の列見出しが縦に伸びる)。pagefind の索引より前に走る(npm run build の順)
 * @returns {import("astro").AstroIntegration}
 */
const phraseBreaks = () => ({
  name: "phrase-breaks",
  hooks: {
    "astro:build:done": async ({ dir }) => {
      const root = fileURLToPath(dir);
      const path = `${root}/index.html`;
      await writeFile(path, addPhraseBreaks(await readFile(path, "utf8")));
    },
  },
});

export default defineConfig({
  // 本番ドメインは公開直前に決定(プロジェクト方針)。決定後にこの値を差し替える
  site: "https://okinawa-in-data.org",
  // dev サーバーのポートはリポジトリごとに固定する。既定の 4321 だと、
  // 別リポの dev サーバーが先に取っていた場合に Astro が黙って番号を繰り上げ、
  // 「起動したつもりのポートに別プロジェクトが居る」状態になる。
  // 4321 は設定を持たないプロジェクト用に空けてある。
  server: { port: 4326 },
  integrations: [react(), sitemap(), phraseBreaks()],
  vite: {
    plugins: [tailwindcss()],
    // CSP を script-src 'self' で維持するため、小さなスクリプトの
    // インライン化(<script type="module"> 直書き)を無効にする
    build: { assetsInlineLimit: 0 },
  },
});
