/** トップの冒頭の、JavaScript の前と WebGL が使えないときの絵(広い画面用と狭い画面用)。hero-poster.ts */
import type { APIRoute } from "astro";
import { buildHero } from "../../lib/explore-scene";
import { renderHeroPoster } from "../../lib/hero-poster";
import type { Kind } from "../../lib/hero-view";

export function getStaticPaths() {
  return [{ params: { kind: "wide" } }, { params: { kind: "narrow" } }];
}

export const GET: APIRoute = ({ params }) =>
  new Response(renderHeroPoster(buildHero().scene, params.kind as Kind), {
    headers: { "Content-Type": "image/svg+xml; charset=utf-8" },
  });
