/** トップの冒頭(立体の沖縄)のデータ。hero-client.ts が取りに来る(ADR 0010) */
import { buildHero } from "../../lib/explore-scene";

export function GET() {
  return new Response(JSON.stringify(buildHero().scene), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
