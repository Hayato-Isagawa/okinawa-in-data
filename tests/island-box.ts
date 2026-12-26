import type { Page } from "@playwright/test";

/**
 * 画面を撮り、島の色(赤みが青みより強い画素。海底の段は青み、陸は灰)の画素の外接矩形を返す。
 * 撮った画像はページの中で読む(interactions.spec.ts の強制カラーの検査と同じ)。
 *
 * canvas を drawImage で読まないのは、描いた画素を合成の後に読めるとは限らず(preserveDrawingBuffer は既定の false)、
 * 読めないときも、何も描かれていないときも、同じ透明になって見分けられないため。
 * canvas が透明だと、後ろの絵(.hero-poster)の島が透けて写るので、絵を隠して撮る
 */
export async function islandBox(page: Page) {
  // パネルと札も隠して撮る(パネルの下に入った島も写り、外へ出たと分かる)。冒頭の見出しと説明は、stage に重なるので隠す。
  // 数えるのは stage の中だけ
  const style = await page.addStyleTag({
    content:
      ".hero-poster, .hero-copy, [data-map-panel], .hero-tag { visibility: hidden !important; }",
  });
  const shot = (await page.screenshot()).toString("base64");
  await style.evaluate((el) => (el as HTMLElement).remove());
  return page.evaluate(async (shot) => {
    const s = document.getElementById("hero-stage")!.getBoundingClientRect();
    const image = new Image();
    image.src = `data:image/png;base64,${shot}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const px = ctx.getImageData(0, 0, image.width, image.height).data;
    const scale = image.width / innerWidth;
    const y0 = Math.max(0, Math.round(s.top * scale));
    const y1 = Math.min(image.height, Math.round(s.bottom * scale));
    let l = Infinity,
      r = -Infinity,
      t = Infinity,
      b = -Infinity,
      n = 0;
    for (let y = y0; y < y1; y++)
      for (let x = 0; x < image.width; x++) {
        const i = (y * image.width + x) * 4;
        if (px[i] - px[i + 2] > 12 && px[i] > 60) {
          n++;
          l = Math.min(l, x);
          r = Math.max(r, x);
          t = Math.min(t, y);
          b = Math.max(b, y);
        }
      }
    return { l: l / scale, r: r / scale, t: t / scale, b: b / scale, n };
  }, shot);
}
