/**
 * トップの冒頭の読み込み(ADR 0010)。WebGL が使えるときだけ three と立体のデータを取りに行き、
 * JavaScript の前の絵から canvas へ替える。使えないとき・取得に失敗したときは、絵のまま何もしない。
 * 見出し・説明・数字は最初から HTML にあり、ここでは触らない
 */
import type { HeroScene } from "./explore-scene";

const stage = document.getElementById("hero-stage");
const canvas = document.getElementById(
  "hero-canvas"
) as HTMLCanvasElement | null;
const skipButton = document.getElementById(
  "hero-skip"
) as HTMLButtonElement | null;
const heading = document.getElementById("hero-heading");

/** webgl2 か webgl の文脈が作れるか(作った文脈はすぐ捨てる) */
function hasWebGL() {
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") ?? probe.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

async function start() {
  if (!stage || !canvas || !skipButton || !heading || !hasWebGL()) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // 動きを流すのは、ページの先頭で読み込んだときだけ(再読み込み・戻るで途中の位置に来たときは流さない)
  const animate = !reduced && scrollY <= 40;
  const [{ createHero }, data] = await Promise.all([
    import("./hero-map"),
    fetch("/hero/scene.json").then((r) => {
      if (!r.ok) throw new Error(`冒頭のデータを読めません(${r.status})`);
      return r.json() as Promise<HeroScene>;
    }),
  ]);
  // 取りに行く間にスクロールしていたら流さない
  const go = animate && scrollY <= 40;
  const $ = (sel: string) => stage.querySelector<HTMLElement>(sel)!;
  const hero = createHero(
    data,
    {
      stage,
      canvas,
      dot: $("[data-hero-dot]"),
      hi: $("[data-hero-tag='hi']"),
      lo: $("[data-hero-tag='lo']"),
      key: $("[data-hero-key]"),
    },
    { animate: go }
  );
  if (!hero) return;
  // 最初のコマを描いてから替える(動きを流すときは 0.4 秒で重ねて替える。CSS)
  requestAnimationFrame(() => {
    stage.dataset.stage = "canvas";
  });
  const finish = () => {
    const hadFocus = document.activeElement === skipButton;
    skipButton.hidden = true;
    if (hadFocus) heading.focus();
  };
  if (go) {
    skipButton.hidden = false;
    skipButton.addEventListener("click", () => {
      hero.skip();
      finish();
    });
  }
  hero.onSettle(finish);
}

start().catch((e) => {
  // 絵のまま残す(表と出典は下にある)
  console.warn(e);
});
