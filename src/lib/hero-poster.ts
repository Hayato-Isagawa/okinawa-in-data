/**
 * トップの冒頭の、JavaScript の前と WebGL が使えないときの絵(ADR 0010)。canvas と同じ島と海底の段を、
 * 最後の姿勢と同じカメラ(hero-view.ts)で投影して SVG にする。枠の外も描くので、ページは
 * preserveAspectRatio="xMidYMid meet" で置けば、画面の縦横比によらず canvas と同じ所に島が来る。
 * 霧と光の当たり方は描かない(canvas と色が少し違う。替わるときに重ねて見せる)
 */
import { Color, PerspectiveCamera, Vector3 } from "three";
import type { HeroScene } from "./explore-scene";
import {
  ABYSS,
  FRAMES,
  ISLAND_BASE,
  LEVEL_COLORS,
  LEVEL_TOPS,
  SAND,
  applyView,
  finalPose,
  fitPoints,
  heightOf,
  toWorld,
  type Kind,
} from "./hero-view";

type Pt = [number, number];

export function renderHeroPoster(scene: HeroScene, kind: Kind): string {
  if (scene.levels.length !== LEVEL_TOPS.length) {
    throw new Error(
      `海底の段が ${scene.levels.length} あります(${LEVEL_TOPS.length} のはず)`
    );
  }
  const f = FRAMES[kind];
  const pose = finalPose(kind, fitPoints(scene));
  const cam = new PerspectiveCamera();
  cam.near = 1;
  cam.far = 12000;
  cam.position.copy(pose.pos);
  cam.lookAt(pose.look);
  cam.updateMatrixWorld();
  applyView(cam, kind, f.w / f.h, pose.shift);
  const v = new Vector3();
  const toScreen = (p: readonly number[], h: number): Pt => {
    v.copy(toWorld(p, h)).project(cam);
    return [((v.x + 1) / 2) * f.w, ((1 - v.y) / 2) * f.h];
  };
  const fmt = (n: number) => String(Math.round(n));
  /** 画面で min px 未満の点を落とした path(輪ごとに閉じる) */
  const pathOf = (rings: Pt[][], min: number) =>
    rings
      .map((ring) => {
        const out: Pt[] = [];
        for (const p of ring) {
          const last = out[out.length - 1];
          if (!last || Math.hypot(last[0] - p[0], last[1] - p[1]) >= min)
            out.push(p);
        }
        return out.length >= 3
          ? `M${out.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join("L")}Z`
          : "";
      })
      .join("");

  const parts: string[] = [];
  // 海の底
  parts.push(
    `<rect x="-4000" y="-4000" width="${f.w + 8000}" height="${f.h + 8000}" fill="${ABYSS}"/>`
  );
  // 段(深い順に重ねる)。上面だけを描く
  scene.levels.forEach((level, k) => {
    const d = level.polys
      .map((poly) =>
        pathOf(
          poly.map((ring) => ring.map((p) => toScreen(p, LEVEL_TOPS[k]))),
          2.5
        )
      )
      .join("");
    if (d)
      parts.push(
        `<path fill="${LEVEL_COLORS[k]}" fill-rule="evenodd" d="${d}"/>`
      );
  });
  // 経緯線
  const grat = scene.grat
    .map(([x1, y1, x2, y2]) => {
      const a = toScreen([x1, y1], 0.2);
      const b = toScreen([x2, y2], 0.2);
      return `M${fmt(a[0])} ${fmt(a[1])}L${fmt(b[0])} ${fmt(b[1])}`;
    })
    .join("");
  parts.push(
    `<path d="${grat}" stroke="#9ec3c6" stroke-opacity="0.16" fill="none"/>`
  );

  // 島: 遠い順に、手前を向いた壁を描いてから上面を描く
  const sand = new Color(SAND);
  const shade = (k: number) =>
    `#${sand.clone().multiplyScalar(k).getHexString()}`;
  const camPos = cam.position;
  const islands = scene.munis
    .map((m) => {
      const top = heightOf(scene.indicator.ratio[m.name]);
      return { m, top, dist: toWorld(m.a, top / 2).distanceTo(camPos) };
    })
    .sort((a, b) => b.dist - a.dist);
  for (const { m, top } of islands) {
    const walls: Record<string, string[]> = {};
    for (const poly of m.s) {
      const ring = poly[0];
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i];
        const q = ring[(i + 1) % ring.length];
        // 壁の外向きの法線(枠の座標は y が南。外周は時計回りでも反時計回りでもよいよう、面積の符号で向きを決める)
        const nx = q[1] - p[1];
        const nz = -(q[0] - p[0]);
        const mid = toWorld([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], 0);
        const toCam = new Vector3(camPos.x - mid.x, 0, camPos.z - mid.z);
        const sign = Math.sign(signedArea(ring)) || 1;
        const facing = (nx * toCam.x + nz * toCam.z) * sign;
        if (facing <= 0) continue;
        const len = Math.hypot(nx, nz) || 1;
        // 西からの光(hero-map.ts の太陽と同じ向き)に向く壁ほど明るい
        const light =
          ((-nx * 300 + nz * 260) / (len * Math.hypot(300, 260))) * sign;
        const tone = light > 0.3 ? "0.78" : light > -0.3 ? "0.66" : "0.54";
        const a = toScreen(p, ISLAND_BASE);
        const b = toScreen(q, ISLAND_BASE);
        const c = toScreen(q, top);
        const d = toScreen(p, top);
        (walls[tone] ??= []).push(
          `M${fmt(a[0])} ${fmt(a[1])}L${fmt(b[0])} ${fmt(b[1])}L${fmt(c[0])} ${fmt(c[1])}L${fmt(d[0])} ${fmt(d[1])}Z`
        );
      }
    }
    for (const [tone, ds] of Object.entries(walls)) {
      parts.push(`<path fill="${shade(Number(tone))}" d="${ds.join("")}"/>`);
    }
    const d = m.s
      .map((poly) =>
        pathOf(
          poly.map((ring) => ring.map((p) => toScreen(p, top))),
          1
        )
      )
      .join("");
    parts.push(`<path fill="${SAND}" fill-rule="evenodd" d="${d}"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f.w} ${f.h}" preserveAspectRatio="xMidYMid meet">${parts.join("")}</svg>`;
}

function signedArea(ring: Pt[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a;
}
