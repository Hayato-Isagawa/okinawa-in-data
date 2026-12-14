/**
 * トップの冒頭(立体の沖縄)の視点・高さ・色。ビルド時の絵(hero-poster.ts)と、ページで描く canvas
 * (hero-map.ts)が同じ値を使う。最後の姿勢の絵と canvas が食い違わないよう、カメラはここで 1 つに決める。
 *
 * 座標: HeroScene の枠(1000 × 620、x は東、y は南)を、three の世界では x = x - 500、z = y - 310 に置く。
 * 高さ(three の y)は 0 が海面。
 */
import { PerspectiveCamera, Vector3 } from "three";
import { regionOf, type Region } from "./map-regions";

/**
 * 狭い画面の絵と視点を使う画面。幅が 860px 以下で、縦長(横向きのスマートフォンは広い画面の絵の方が島が大きく出る)。
 * 絵の <picture> と canvas が同じ条件で切り替える
 */
export const NARROW_QUERY = "(max-width: 860px) and (max-aspect-ratio: 1/1)";

export const FOV = 34;

/** 柱の高さ: 海面から上の高さを値に比例させる(高さ = K × 値 ÷ 最大値)。陸の厚みは足さない */
export const RELIEF_K = 50;
/** ごく小さい値・0・欠けも見えるよう、この高さで描く(K の 1%) */
export const MIN_HEIGHT = RELIEF_K * 0.01;
/** 島の底(浅い段の上面)。柱はここから立てる */
export const ISLAND_BASE = -2.3;

/** 海底の段の上面の高さと色。段の一覧(深い順)と同じ長さ */
export const FLOOR = -16;
export const LEVEL_TOPS = [-12.5, -9.5, -6.8, -4.4, ISLAND_BASE];
export const LEVEL_COLORS = [
  "#0e3b5a",
  "#12526e",
  "#1a6b7e",
  "#268692",
  "#46a6a0",
];
export const SAND = "#e9dcc3";
/** 地の色(暗い地 abyss)。canvas の霧と、絵の背景にも使う */
export const ABYSS = "#061c33";

export type Kind = "wide" | "narrow";

/**
 * 絵の枠(viewBox の大きさ)と、最後の姿勢の決め方。
 * azimuth は、カメラを置く向き(注視点から見て、0 が南、正が東へ回る。度)。tilt は見下ろす角度(度)。
 * fit は、島を収める範囲(枠の中の NDC。x・y とも -1〜1、y は上が正)。下は文字を置くので空ける
 */
export const FRAMES: Record<
  Kind,
  {
    w: number;
    h: number;
    azimuth: number;
    tilt: number;
    fit: { x0: number; x1: number; y0: number; y1: number };
    /** 航跡を追う間の視野のずらし(枠の高さに対する割合)。見ている所を、下の文字より上に出す */
    flyShift: number;
  }
> = {
  wide: {
    w: 1600,
    h: 1000,
    azimuth: 0,
    tilt: 50,
    fit: { x0: -0.94, x1: 0.94, y0: -0.3, y1: 0.86 },
    flyShift: 0.24,
  },
  narrow: {
    w: 900,
    h: 1600,
    azimuth: -50,
    tilt: 38,
    fit: { x0: -0.94, x1: 0.94, y0: 0.1, y1: 0.86 },
    flyShift: 0.24,
  },
};

export const heightOf = (ratio: number | undefined) =>
  ratio === undefined ? MIN_HEIGHT : Math.max(MIN_HEIGHT, RELIEF_K * ratio);

export const toWorld = ([x, y]: readonly number[], h = 0) =>
  new Vector3(x - 500, h, y - 310);

/** 収める点(島の外周の頂点を、柱の上面の高さで) */
export type FitPoints = Vector3[];

export interface Pose {
  pos: Vector3;
  look: Vector3;
  /** 枠の中で島を fit の範囲へ動かすずらし(px。setViewOffset の x・y) */
  shift: [number, number];
}

/**
 * 最後の姿勢。枠の縦横比で、島の外周が fit の範囲にちょうど収まる距離とずらしを決める
 * (画面の縦横比には依らない。画面には viewRect で枠ごと収める)
 */
export function finalPose(kind: Kind, points: FitPoints): Pose {
  const f = FRAMES[kind];
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const look = new Vector3(
    (Math.min(...xs) + Math.max(...xs)) / 2,
    0,
    (Math.min(...zs) + Math.max(...zs)) / 2
  );
  const az = (f.azimuth * Math.PI) / 180;
  const el = (f.tilt * Math.PI) / 180;
  const dir = new Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    Math.cos(az) * Math.cos(el)
  );
  const cam = new PerspectiveCamera(FOV, f.w / f.h, 1, 12000);
  const v = new Vector3();
  const bbox = (d: number) => {
    cam.position.copy(look).addScaledVector(dir, d);
    cam.lookAt(look);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const p of points) {
      v.copy(p).project(cam);
      x0 = Math.min(x0, v.x);
      x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y);
      y1 = Math.max(y1, v.y);
    }
    return { x0, x1, y0, y1 };
  };
  const fits = (b: ReturnType<typeof bbox>) =>
    b.x1 - b.x0 <= f.fit.x1 - f.fit.x0 && b.y1 - b.y0 <= f.fit.y1 - f.fit.y0;
  let lo = 100;
  let hi = 8000;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (fits(bbox(mid))) hi = mid;
    else lo = mid;
  }
  const b = bbox(hi);
  const dx = (f.fit.x0 + f.fit.x1) / 2 - (b.x0 + b.x1) / 2;
  const dy = (f.fit.y0 + f.fit.y1) / 2 - (b.y0 + b.y1) / 2;
  return {
    pos: look.clone().addScaledVector(dir, hi),
    look,
    shift: [(-dx * f.w) / 2, (dy * f.h) / 2],
  };
}

/**
 * 画面(縦横比 aspect)に、絵の枠を「はみ出さずに収める」ときの視野(setViewOffset の引数)。
 * 絵は preserveAspectRatio="xMidYMid meet" で置き、枠の外も描くので、canvas は枠の外まで同じ投影で見せればよい。
 * k は shift の効き(0〜1)
 */
export function viewRect(
  kind: Kind,
  aspect: number,
  shift: [number, number],
  k = 1
) {
  const f = FRAMES[kind];
  const a0 = f.w / f.h;
  const w = aspect >= a0 ? f.h * aspect : f.w;
  const h = aspect >= a0 ? f.h : f.w / aspect;
  return {
    fullWidth: f.w,
    fullHeight: f.h,
    x: (f.w - w) / 2 + shift[0] * k,
    y: (f.h - h) / 2 + shift[1] * k,
    w,
    h,
  };
}

/** カメラを、枠の縦横比と、画面に合わせた視野にする(aspect は画面の縦横比。絵を作るときは枠の縦横比) */
export function applyView(
  camera: PerspectiveCamera,
  kind: Kind,
  aspect: number,
  shift: [number, number],
  k = 1
) {
  const f = FRAMES[kind];
  camera.fov = FOV;
  camera.aspect = f.w / f.h;
  const r = viewRect(kind, aspect, shift, k);
  camera.setViewOffset(r.fullWidth, r.fullHeight, r.x, r.y, r.w, r.h);
  camera.updateProjectionMatrix();
}

/** 収める点: 島の外周の頂点を、柱の上面の高さで(scene は HeroScene) */
export function fitPoints(scene: {
  munis: Array<{ name: string; s: number[][][][] }>;
  indicator: { ratio: Record<string, number> };
}): FitPoints {
  return scene.munis.flatMap((m) => {
    const top = heightOf(scene.indicator.ratio[m.name]);
    return m.s.flatMap((poly) =>
      poly[0].flatMap((p) => [toWorld(p, top), toWorld(p, ISLAND_BASE)])
    );
  });
}

/**
 * 地図の章の島の色: 値の小さい方から大きい方への暖色の帯(試作と同じ 5 色を線形につなぐ)。
 * 値の無い市町村は、帯の色とも海の段の色とも取り違えないよう、2 色の斜めの縞で塗る
 */
export const RAMP = ["#f4efe2", "#efd3a1", "#eba77a", "#e0735a", "#b94a48"];
export const NONE_STRIPES = ["#eef6f5", "#24323c"] as const;
/** 境界の無い陸(与論島・沖永良部島・大正島)。柱を立てず、浅い段の上面より少し高い平らな灰色の陸 */
export const LAND = "#b8c0c4";
export const LAND_TOP = ISLAND_BASE + 0.6;

/** 帯の上の位置 t(0〜1)の色を、#rrggbb で */
export function rampColor(t: number): string {
  const s = Math.min(
    RAMP.length - 1 - 1e-9,
    Math.max(0, t) * (RAMP.length - 1)
  );
  const i = Math.floor(s);
  const hex = (c: string) =>
    [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
  const a = hex(RAMP[i]);
  const b = hex(RAMP[i + 1]);
  return `#${a
    .map((x, k) =>
      Math.round(x + (b[k] - x) * (s - i))
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
}

/**
 * 地図の章の姿勢: 範囲の島(points)を、画面(縦横比 aspect)の中の box(NDC。x・y とも -1〜1、y は上が正)に
 * ちょうど収める距離とずらし。投影は冒頭と同じ(枠の縦横比と、画面に合わせた視野。applyView)なので、
 * 冒頭の最後の姿勢との間を、位置・注視点・ずらしの補間でつなげる。島が box より横長なら上下に余りが出る。top は
 * 島を box の上端に寄せる(余りを島の下の海に回し、上に格子の外の暗い所を見せない)
 */
export function fitPose(
  kind: Kind,
  aspect: number,
  points: FitPoints,
  view: { azimuth: number; tilt: number },
  box: { x0: number; x1: number; y0: number; y1: number },
  align: "center" | "top" = "center"
): Pose {
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const look = new Vector3(
    (Math.min(...xs) + Math.max(...xs)) / 2,
    0,
    (Math.min(...zs) + Math.max(...zs)) / 2
  );
  const az = (view.azimuth * Math.PI) / 180;
  const el = (view.tilt * Math.PI) / 180;
  const dir = new Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    Math.cos(az) * Math.cos(el)
  );
  const cam = new PerspectiveCamera();
  cam.near = 1;
  cam.far = 12000;
  applyView(cam, kind, aspect, [0, 0]);
  const v = new Vector3();
  const bbox = (d: number) => {
    cam.position.copy(look).addScaledVector(dir, d);
    cam.lookAt(look);
    cam.updateMatrixWorld();
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const p of points) {
      v.copy(p).project(cam);
      x0 = Math.min(x0, v.x);
      x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y);
      y1 = Math.max(y1, v.y);
    }
    return { x0, x1, y0, y1 };
  };
  let lo = 20;
  let hi = 8000;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    const b = bbox(mid);
    if (b.x1 - b.x0 <= box.x1 - box.x0 && b.y1 - b.y0 <= box.y1 - box.y0)
      hi = mid;
    else lo = mid;
  }
  const b = bbox(hi);
  const r = viewRect(kind, aspect, [0, 0]);
  const dx = (box.x0 + box.x1) / 2 - (b.x0 + b.x1) / 2;
  const dy =
    align === "top" ? box.y1 - b.y1 : (box.y0 + box.y1) / 2 - (b.y0 + b.y1) / 2;
  return {
    pos: look.clone().addScaledVector(dir, hi),
    look,
    shift: [(-dx * r.w) / 2, (dy * r.h) / 2],
  };
}

/**
 * 範囲を選んだときに収める島で、その市町村のいちばん大きい島から離れすぎた島を外す距離(枠の座標。1 は約 0.9 km)。
 * 石垣市の尖閣諸島(約 175〜190)と北大東村の沖大東島(約 180)が当たる。収めると島が小さくなる
 * (平面の地図 src/lib/map.ts の表示域と同じ扱い)。島は描き、範囲の外に置く。「全体」では外さない
 */
const FIT_REACH = 100;

/** 範囲の島の点(外周の頂点を、浅い段の上面と、柱がいちばん高いときの上面の高さで) */
export function regionPoints(
  scene: {
    munis: Array<{ name: string; s: number[][][][]; a: number[] }>;
  },
  region: Region
): FitPoints {
  const near = (poly: number[][][], a: number[]) => {
    const xs = poly[0].map((p) => p[0]);
    const ys = poly[0].map((p) => p[1]);
    return (
      Math.hypot(
        (Math.min(...xs) + Math.max(...xs)) / 2 - a[0],
        (Math.min(...ys) + Math.max(...ys)) / 2 - a[1]
      ) <= FIT_REACH
    );
  };
  return scene.munis
    .filter((m) => region === "all" || regionOf(m.name) === region)
    .flatMap((m) =>
      m.s
        .filter((poly) => region === "all" || near(poly, m.a))
        .flatMap((poly) =>
          poly[0].flatMap((p) => [
            toWorld(p, RELIEF_K),
            toWorld(p, ISLAND_BASE),
          ])
        )
    );
}
