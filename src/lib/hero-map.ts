/**
 * トップの冒頭(立体の沖縄)と地図の章を、1 枚の canvas に WebGL で描く(ADR 0010)。hero-client.ts が、
 * WebGL が使えるときだけ読み込む。
 *
 * 冒頭の動きは 1 回だけ: 光の線(航跡)が与那国から大東へ延び、光の点が航跡を西へ戻りながら、通った島を
 * 冒頭の指標の高さへ伸ばす。カメラは最後の姿勢(hero-view.ts。JavaScript の前の絵と同じ)へ移り、
 * 島と海底に面が付く。最大と最小の札は、カメラが最後の姿勢に落ち着いてから出す(重ねた文字を避けて置き、置けなければ出さない)。
 *
 * その後の姿勢はスクロールで決まる: 地図の章の上端が画面の下端から stage の上端へ動く間(進み具合 0〜1)に、
 * 最後の姿勢から、地図の章で選んでいる範囲を収める姿勢へ移り、島の高さと色も冒頭の指標から選んだ指標へ移る。
 * 冒頭の札は進み具合が 0 のときだけ、地図の章の札と押して選ぶ操作は 1 のときだけ。
 * 動いていない間は描画を止める(requestAnimationFrame を回さない)。回す・傾ける・寄る操作は置かない
 */
import {
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  EdgesGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Fog,
  HemisphereLight,
  DirectionalLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  RepeatWrapping,
  Scene,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type BufferGeometry as Geo,
  type Material,
} from "three";
import type { HeroScene } from "./explore-scene";
import {
  ABYSS,
  FLOOR,
  ISLAND_BASE,
  LAND,
  LAND_TOP,
  LEVEL_COLORS,
  LEVEL_TOPS,
  FRAMES,
  NARROW_QUERY,
  NONE_STRIPES,
  SAND,
  applyView,
  finalPose,
  fitPoints,
  fitPose,
  heightOf,
  rampColor,
  regionPoints,
  toWorld,
  type Kind,
  type Pose,
} from "./hero-view";
import { REGIONS, SIDE_QUERY, tiesFirstIn, type Region } from "./map-regions";

/** 航跡が延びきるまで(ms) */
const FLY = 5400;
/** 延びきってから落ち着くまで(ms) */
const SETTLE = 3200;
/** 飛ばしたときに最後の状態へ移る長さ(ms)。範囲を切り替えたときのカメラも同じ長さで移る */
const SKIP = 900;
/** 島が伸びきるまで(ms) */
const RISE = 700;
/** 指標を切り替えたときに、高さと色が移る長さ(ms) */
const SWITCH = 600;
/** 札の引き出し線の長さ(px)。重ねた文字やもう一方の札を避けるときは、残りの長さを順に試す */
const LEAD = 32;
const LEADS = [LEAD, 24, 16, 44, 56, 72, 96, 128];
/** 動きが止まってから描画を止めるまでの時間(ミリ秒) */
const IDLE = 300;
/** 地図の章の視点(見下ろす角度。「全体」は範囲が広いので少し真上に寄せる) */
const MAP_VIEW = { azimuth: 0, tilt: 48 };
const MAP_VIEW_ALL = { azimuth: 0, tilt: 56 };
/** 狭い画面は地図の帯が横長なので、少し見下ろして、格子の北の端(その先は暗い)を帯の外へ出す */
const MAP_VIEW_NARROW = { azimuth: 0, tilt: 64 };
/** 狭い画面の地図の章で、段の外の海の底と霧に使う色(いちばん深い段の、光の当たった見た目より一段暗い) */
const MAP_SEA = "#1b3a53";

export interface HeroElements {
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  dot: HTMLElement;
  /** 冒頭の最大・最小の札(中身は textContent で入れる) */
  hi: HTMLElement;
  lo: HTMLElement;
  /** 札と一緒に出す、指標名の説明 */
  key: HTMLElement;
  /** 冒頭の札を重ねない、stage の上の文字(注記・見出し・説明・飛ばすボタン) */
  avoid: HTMLElement[];
  map: {
    /** 地図の章(上端の位置で進み具合を決める) */
    chapter: HTMLElement;
    /** 地図の章の札を重ねない要素(パネル) */
    avoid: HTMLElement[];
    /** 地図の章の最大・最小・選んだ市町村の札 */
    hi: HTMLElement;
    lo: HTMLElement;
    sel: HTMLElement;
  };
}

export interface Hero {
  /** 動きを飛ばし、最後の状態へ移す */
  skip(): void;
  /** 動きが終わった(または飛ばして最後の状態に着いた)ときに 1 回呼ぶ */
  onSettle(cb: () => void): void;
  /** 地図の章の指標(key)・範囲・選んだ市町村を変える */
  setIndicator(key: string): void;
  setRegion(region: Region): void;
  select(name: string | null): void;
  /** 地図の章で島を押して離したとき(進み具合が 1 のときだけ) */
  onPick(cb: (name: string) => void): void;
}

const sm = (x: number) => x * x * (3 - 2 * x);
const cl = (x: number) => Math.min(1, Math.max(0, x));

type CamPose = { pos: Vector3; look: Vector3; shift: [number, number] };
const lerpPose = (a: CamPose, b: CamPose, t: number): CamPose => ({
  pos: a.pos.clone().lerp(b.pos, t),
  look: a.look.clone().lerp(b.look, t),
  shift: [
    a.shift[0] + (b.shift[0] - a.shift[0]) * t,
    a.shift[1] + (b.shift[1] - a.shift[1]) * t,
  ],
});

/** WebGL が使えなければ null */
export function createHero(
  data: HeroScene,
  el: HeroElements,
  opts: { animate: boolean }
): Hero | null {
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas: el.canvas, antialias: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(ABYSS);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  const scene = new Scene();
  const fog = new Fog(ABYSS, 500, 1500);
  scene.fog = fog;
  const cam = new PerspectiveCamera();
  cam.near = 1;
  cam.far = 12000;
  scene.add(new HemisphereLight(0xe4f4f1, 0x0d3352, 2.2));
  const sun = new DirectionalLight(0xfff1dc, 2.6);
  sun.position.set(-300, 500, 260);
  scene.add(sun);

  // 枠の座標(x 東・y 南)を、寝かせる前の平面(x 東・y 北)へ。寝かせると世界の (x - 500, 0, y - 310) に来る
  const toShape = (poly: number[][][]) => {
    const sh = new Shape(
      poly[0].map(([x, y]) => new Vector2(x - 500, 310 - y))
    );
    for (const h of poly.slice(1))
      sh.holes.push(new Path(h.map(([x, y]) => new Vector2(x - 500, 310 - y))));
    return sh;
  };
  const flat = (geo: Geo, y: number, mat: Material) => {
    const m = new Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    return m;
  };
  // 最初は線だけ(輪郭)を描き、落ち着く前に面を付ける
  const surfaces: MeshStandardMaterial[] = [];
  const solid = (o: ConstructorParameters<typeof MeshStandardMaterial>[0]) => {
    const m = new MeshStandardMaterial({ ...o, transparent: true, opacity: 0 });
    surfaces.push(m);
    return m;
  };
  const LINE = new LineBasicMaterial({
    color: 0x8fe3da,
    transparent: true,
    opacity: 0.9,
  });
  const edges = (mesh: Mesh, deg: number) =>
    mesh.add(new LineSegments(new EdgesGeometry(mesh.geometry, deg), LINE));

  if (data.levels.length !== LEVEL_TOPS.length) {
    throw new Error(
      `海底の段が ${data.levels.length} あります(${LEVEL_TOPS.length} のはず)`
    );
  }
  // 段の外の海の底は、光を当てず地の色そのもので描く(上に重ねる文字の後ろの地と同じ色になる)。
  // 狭い画面の地図の章では、パネルの上の地図の帯に、地の色の何も無い所(格子の外)が穴のように写るので、
  // 進むほどいちばん深い段より一段暗い海の色へ移す(霧も同じ色にする。遠くが地の色に沈まないように)
  const floorMat = new MeshBasicMaterial({ color: ABYSS });
  const abyssColor = new Color(ABYSS);
  const seaColor = new Color(MAP_SEA);
  scene.add(flat(new PlaneGeometry(16000, 16000), FLOOR, floorMat));
  // 海底の段: 上面と、側面と、上面の輪郭の線。格子の縁で切れた所(縁の線の上の辺)は、側面も線も描かない
  // (直線の崖が光って写るため。描かない所からは、段の外の海の底の地の色が見える)
  const [gx0, gy0, gx1, gy1] = data.grid;
  const E = 0.15;
  const onGridEdge = (p: number[], q: number[]) =>
    (Math.abs(p[0] - gx0) < E && Math.abs(q[0] - gx0) < E) ||
    (Math.abs(p[0] - gx1) < E && Math.abs(q[0] - gx1) < E) ||
    (Math.abs(p[1] - gy0) < E && Math.abs(q[1] - gy0) < E) ||
    (Math.abs(p[1] - gy1) < E && Math.abs(q[1] - gy1) < E);
  const inRing = (x: number, y: number, ring: number[][]) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        c = !c;
    }
    return c;
  };
  data.levels.forEach((level, i) => {
    const top = LEVEL_TOPS[i];
    const mat = solid({
      color: LEVEL_COLORS[i],
      roughness: 0.9,
      flatShading: true,
    });
    scene.add(flat(new ShapeGeometry(level.polys.map(toShape), 1), top, mat));
    const wall: number[] = [];
    const line: number[] = [];
    for (const poly of level.polys) {
      for (const ring of poly) {
        // この輪で、辺のどちら側が多角形の外かを、最初の辺の中点から少し動かした点で決める
        const [p0, p1] = ring;
        const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
        const mx = (p0[0] + p1[0]) / 2 + ((p1[1] - p0[1]) / len) * 0.05;
        const my = (p0[1] + p1[1]) / 2 - ((p1[0] - p0[0]) / len) * 0.05;
        const inside =
          inRing(mx, my, poly[0]) &&
          !poly.slice(1).some((h) => inRing(mx, my, h));
        const out = inside ? -1 : 1;
        for (let k = 0; k < ring.length; k++) {
          const p = ring[k];
          const q = ring[(k + 1) % ring.length];
          if (onGridEdge(p, q)) continue;
          const a = toWorld(p, FLOOR);
          const b = toWorld(q, FLOOR);
          const c = toWorld(q, top);
          const d = toWorld(p, top);
          // 外向きの法線(世界の x・z。枠の y は世界の z)に、三角形の表の向きを合わせる
          const nx = (q[1] - p[1]) * out;
          const nz = -(q[0] - p[0]) * out;
          const face = b.clone().sub(a).cross(c.clone().sub(a));
          const tri =
            face.x * nx + face.z * nz >= 0
              ? [a, b, c, a, c, d]
              : [a, c, b, a, d, c];
          for (const v of tri) wall.push(v.x, v.y, v.z);
          line.push(d.x, d.y, d.z, c.x, c.y, c.z);
        }
      }
    }
    const wg = new BufferGeometry();
    wg.setAttribute("position", new Float32BufferAttribute(wall, 3));
    wg.computeVertexNormals();
    scene.add(new Mesh(wg, mat));
    const lg = new BufferGeometry();
    lg.setAttribute("position", new Float32BufferAttribute(line, 3));
    scene.add(new LineSegments(lg, LINE));
  });
  // 境界の無い陸(与論島・沖永良部島・大正島): 柱を立てず、浅い段の上面より少し高い平らな灰色の陸
  if (data.land.length) {
    const land = flat(
      new ExtrudeGeometry(data.land.map(toShape), {
        depth: LAND_TOP - ISLAND_BASE,
        bevelEnabled: false,
        curveSegments: 1,
      }),
      ISLAND_BASE,
      solid({ color: LAND, roughness: 0.85 })
    );
    edges(land, 50);
    scene.add(land);
  }
  const gp: number[] = [];
  for (const [x1, y1, x2, y2] of data.grat)
    gp.push(x1 - 500, 0.2, y1 - 310, x2 - 500, 0.2, y2 - 310);
  const gg = new BufferGeometry();
  gg.setAttribute("position", new Float32BufferAttribute(gp, 3));
  const grat = new LineBasicMaterial({
    color: 0x9ec3c6,
    transparent: true,
    opacity: 0.16,
  });
  scene.add(new LineSegments(gg, grat));

  // 値の無い市町村の縞(2 色の斜めの縞。島の上面の座標で繰り返す)
  const stripes = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 16;
    const g = c.getContext("2d")!;
    g.fillStyle = NONE_STRIPES[1];
    g.fillRect(0, 0, 16, 16);
    g.strokeStyle = NONE_STRIPES[0];
    g.lineWidth = 4;
    for (const o of [-16, 0, 16]) {
      g.beginPath();
      g.moveTo(o, 16);
      g.lineTo(o + 16, 0);
      g.stroke();
    }
    const tex = new CanvasTexture(c);
    tex.wrapS = tex.wrapT = RepeatWrapping;
    tex.repeat.set(0.5, 0.5);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  })();

  // 島(市町村ごと)。底は浅い段の上面で、高さは z の拡大で変える
  const sand = new Color(SAND);
  const white = new Color(0xffffff);
  const islands = data.munis.map((m) => {
    const mat = solid({ color: sand.clone(), roughness: 0.75 });
    const mesh = flat(
      new ExtrudeGeometry(m.s.map(toShape), {
        depth: 1,
        bevelEnabled: false,
        curveSegments: 1,
      }),
      ISLAND_BASE,
      mat
    );
    mesh.userData.name = m.name;
    edges(mesh, 50);
    const target = heightOf(data.indicator.ratio[m.name]);
    const h = heightOf(undefined);
    mesh.scale.z = h - ISLAND_BASE;
    scene.add(mesh);
    /**
     * upAt は伸び始めた時刻(まだなら null)。伸び方は時刻で決め、描く速さに依らない。
     * heroH は冒頭の指標の高さ(伸びる途中を含む)。selFrom・selTo は地図の章で選んでいる指標の
     * 高さ・色・値の有無の、切り替えの前と後(その間を SWITCH の長さで移る。後で selTarget で埋める)
     */
    const sel = { h: target, c: sand.clone(), none: false };
    return {
      mesh,
      mat,
      name: m.name,
      x: m.a[0] - 500,
      anchor: m.a,
      s: m.s,
      h,
      heroH: h,
      target,
      upAt: null as number | null,
      selFrom: sel,
      selTo: sel,
    };
  });

  // 航跡
  const way = data.way.map((p) => toWorld(p, 5));
  const curve = new CatmullRomCurve3(way, false, "centripetal");
  const tube = new TubeGeometry(curve, 600, 0.8, 6, false);
  const wakeMat = new MeshBasicMaterial({
    color: 0xf6c2a6,
    transparent: true,
    opacity: 0.95,
  });
  scene.add(new Mesh(tube, wakeMat));
  const idxN = tube.index!.count;
  tube.setDrawRange(0, 0);

  // 選んだ島の輪郭(太い線)。島の上面の高さに付いて動くよう、島の子にする
  // (島の座標は寝かせる前の平面で、上面は z = 1。島の拡大で z = 1 が上面に来る)
  const outlineMat = new MeshBasicMaterial({
    color: ABYSS,
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  const outlineOf = (s: number[][][][]) => {
    const w = 0.35;
    const pos: number[] = [];
    const at = (x: number, y: number) => pos.push(x, y, 1);
    for (const poly of s) {
      for (const ring of poly) {
        const pts = ring.map(([x, y]) => [x - 500, 310 - y]);
        for (let k = 0; k < pts.length; k++) {
          const [ax, ay] = pts[k];
          const [bx, by] = pts[(k + 1) % pts.length];
          const len = Math.hypot(bx - ax, by - ay) || 1;
          const nx = (-(by - ay) / len) * w;
          const ny = ((bx - ax) / len) * w;
          const q = [
            [ax - nx, ay - ny],
            [bx - nx, by - ny],
            [bx + nx, by + ny],
            [ax + nx, ay + ny],
          ];
          for (const i of [0, 1, 2, 0, 2, 3]) at(q[i][0], q[i][1]);
          // 角の継ぎ目を埋める小さな四角
          at(ax - w, ay - w);
          at(ax + w, ay - w);
          at(ax + w, ay + w);
          at(ax - w, ay - w);
          at(ax + w, ay + w);
          at(ax - w, ay + w);
        }
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    return new Mesh(g, outlineMat);
  };
  let outline: Mesh | null = null;

  const points = fitPoints(data);
  const poses: Partial<Record<Kind, Pose>> = {};
  const finalOf = (kind: Kind) => (poses[kind] ??= finalPose(kind, points));
  const regionPts: Partial<Record<Region, ReturnType<typeof regionPoints>>> =
    {};
  let mapPoses: Partial<Record<Region, Pose>> = {};

  let W = 1;
  let H = 1;
  let kind: Kind = "wide";
  let side = true;
  /** stage の上端(画面の上からの px。ヘッダーの高さ) */
  let stageTop = 0;
  /** 広い画面の地図の章のパネルの幅(px)。CSS は rem で決めるので、文字の大きさの設定で変わる。測って使う */
  let panelW = 0;
  /** 狭い画面の地図の章で、パネルの上に残す地図の高さ(px。CSS の --map-band。画面の高さで割合が変わるので測る) */
  let band = 0;
  const panelEl = el.map.avoid.find((n) => n.matches("[data-map-panel]"));
  /** 冒頭の札を置いたか(落ち着いて進み具合が 0 のときに置き、大きさが変わったら置き直す) */
  let heroPlaced = false;
  const narrowMq = matchMedia(NARROW_QUERY);
  const sideMq = matchMedia(SIDE_QUERY);
  const fit = () => {
    W = Math.max(1, el.stage.clientWidth);
    H = Math.max(1, el.stage.clientHeight);
    renderer.setSize(W, H, false);
    kind = narrowMq.matches ? "narrow" : "wide";
    side = sideMq.matches;
    stageTop = parseFloat(getComputedStyle(el.stage).top) || 0;
    panelW = panelEl?.offsetWidth ?? 0;
    band = parseFloat(getComputedStyle(el.map.chapter).paddingTop) || H / 2;
    mapPoses = {};
    heroPlaced = false;
  };
  /**
   * 地図の章の姿勢: 広い画面は左のパネルの右、狭い画面はパネルの上の範囲に、範囲の島を収める
   * (上は札の分を空ける。box は NDC で、y は上が正)
   */
  const mapPoseOf = (r: Region): Pose => {
    const cached = mapPoses[r];
    if (cached) return cached;
    // 低い横長の画面(横向きのスマートフォン)は、上の空きを詰めて島を上に寄せる
    const low = side && H < 480;
    const box = side
      ? {
          x0: ((Math.min(panelW, W) + 40) / W) * 2 - 1,
          x1: 1 - 80 / W,
          y0: -1 + 64 / H,
          y1: 1 - (low ? 48 : 160) / H,
        }
      : {
          x0: -1 + 32 / W,
          x1: 1 - 32 / W,
          y0: 1 - (2 * (band - 16)) / H,
          y1: 1 - 56 / H,
        };
    const pts = (regionPts[r] ??= regionPoints(data, r));
    // 本島は南北に長く、北の端のすぐ先が格子の外(暗い)なので、狭い画面と低い画面では、縦に余りが出たら上に寄せて
    // 余りを南の海に回す(先島と大東は南の端の先が格子の外なので、中央のまま)
    const align = r === "main" && (low || !side) ? "top" : "center";
    const pose = fitPose(
      kind,
      W / H,
      pts,
      r === "all" ? MAP_VIEW_ALL : side ? MAP_VIEW : MAP_VIEW_NARROW,
      box,
      align
    );
    mapPoses[r] = pose;
    return pose;
  };
  /** 進み具合(0〜1): 地図の章の上端が、画面の下端から stage の上端へ動いた割合。stage の上端(ヘッダーの高さ)は
   * 小数になりうるが、WebKit はスクロールの位置を整数に丸めるので、章の上端へちょうどスクロールしても 1px 未満
   * 届かない。1px 以内なら進みきったとみなす */
  const progress = () => {
    const top = el.map.chapter.getBoundingClientRect().top;
    const span = innerHeight - stageTop;
    if (span <= 0 || top - stageTop < 1) return 1;
    return cl((innerHeight - top) / span);
  };

  const flyPose = (u: number): CamPose => {
    const p = curve.getPointAt(u);
    const q = curve.getPointAt(Math.min(1, u + 0.05));
    const shift: [number, number] = [0, FRAMES[kind].flyShift * FRAMES[kind].h];
    if (kind === "wide")
      return {
        pos: p.clone().add(new Vector3(-26, 46, 70)),
        look: q.clone().setY(0),
        shift,
      };
    // 狭い画面は進む向きの真後ろから追う(横にずれると島が画面の外に出る)
    const tg = curve
      .getTangentAt(Math.min(0.999, u + 0.02))
      .setY(0)
      .normalize();
    return {
      pos: p
        .clone()
        .addScaledVector(tg, -110)
        .add(new Vector3(0, 95, 0)),
      look: p.clone().addScaledVector(tg, 25).setY(0),
      shift,
    };
  };

  const t0 = performance.now();
  let skipAt: number | null = opts.animate ? null : -Infinity;
  const prevPos = new Vector3();
  let cur: CamPose | null = null;
  let skipFrom: CamPose | null = null;
  let shownSolid = 0;
  let settledOnce = false;
  const settleCbs: Array<() => void> = [];
  const pickCbs: Array<(name: string) => void> = [];
  const tv = new Vector3();

  // 地図の章の状態
  let indKey = data.indicators[0]?.key ?? data.indicator.key;
  let region: Region = "main";
  let picked: string | null = null;
  /** 指標を切り替えた時刻(高さと色が移る) */
  let switchAt = -Infinity;
  /** 範囲を切り替えた時刻と、そのときのカメラ(そこから新しい範囲の姿勢へ移る) */
  let regionAt = -Infinity;
  let regionFrom: CamPose | null = null;

  const indicatorOf = (key: string) =>
    data.indicators.find((i) => i.key === key) ?? data.indicators[0];
  /** 選んでいる指標での、島の高さ・色・値の有無(区分の指標は柱を伸ばさず、色だけで示す) */
  const selTarget = (name: string) => {
    const ind = indicatorOf(indKey);
    const t = ind.t[name];
    if (t === undefined)
      return { h: heightOf(undefined), c: white.clone(), none: true };
    return {
      h: ind.kind === "num" ? heightOf(ind.ratio[name]) : heightOf(undefined),
      c: new Color(rampColor(t)),
      none: false,
    };
  };
  for (const isl of islands) isl.selFrom = isl.selTo = selTarget(isl.name);

  /** 光の点を、指す点に置く。画面の外(上下左右と、カメラの後ろ)なら false */
  const place = (node: HTMLElement, at: Vector3) => {
    tv.copy(at).project(cam);
    const x = ((tv.x + 1) / 2) * W;
    const y = ((1 - tv.y) / 2) * H;
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    const hw = node.offsetWidth / 2;
    return (
      tv.z < 1 &&
      x - hw >= 8 &&
      x + hw <= W - 8 &&
      y - node.offsetHeight - LEAD - 8 >= 8 &&
      y <= H - 8
    );
  };
  const show = (node: HTMLElement, on: boolean) => {
    node.dataset.on = String(on);
  };

  /** 札の中身(役割・市町村名・値)。文字は textContent で入れる。区分の指標の値には単位を付けない */
  const fillTag = (
    node: HTMLElement,
    names: readonly string[],
    role: string,
    ind: { display: Record<string, string>; unit: string; kind?: string }
  ) => {
    const n = names[0];
    const v = ind.display[n];
    const parts: Array<[string, string]> = [
      ["", role ? `${role} ` : ""],
      ["b", `${n}${names.length > 1 ? `ほか${names.length - 1}市町村` : ""}`],
      [
        "",
        ` ${v === undefined ? "データなし" : `${v}${ind.kind === "class" ? "" : ind.unit}`}`,
      ],
    ];
    node.replaceChildren(
      ...parts.map(([tag, text]) => {
        if (!tag) return document.createTextNode(text);
        const b = document.createElement(tag);
        b.textContent = text;
        return b;
      })
    );
  };
  type Box = { l: number; r: number; t: number; b: number };
  const hits = (p: Box, q: Box, m = 4) =>
    p.l < q.r + m && q.l < p.r + m && p.t < q.b + m && q.t < p.b + m;
  /** 要素の箱(stage の中の位置)。大きさの無いものは除く */
  const boxesOf = (nodes: HTMLElement[]): Box[] => {
    const sb = el.stage.getBoundingClientRect();
    return nodes
      .map((n) => n.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({
        l: r.left - sb.left,
        r: r.right - sb.left,
        t: r.top - sb.top,
        b: r.bottom - sb.top,
      }));
  };
  type Tag = { node: HTMLElement; at: Vector3; on: boolean; box?: Box };
  /**
   * 札を、渡した順に置く。座標はどれも stage の中の位置(ページのスクロールに依らない)。
   * 札は指す点の真上に引き出し線でつなぎ、線の長さを LEADS の順に試して、stage の中に収まり、重ねた文字と先に置いた
   * 札に重ならず、ほかの札の指す点を覆わず、引き出し線が先に置いた札を貫かず、札が先に置いた札の引き出し線を横切らない
   * 最初の長さを使う。上に置けなければ点の真下で同じように試す。どの長さでも、札を横にずらす量を
   * 小さい順に試す(引き出し線は点の真上のまま。札の左右の端から 12px 以内には寄せない)。画面の縁やパネルの際の島でも
   * 札を出すため。指す点が文字の下にあるときと、どこにも置けないときは出さない(値は表にある)。
   * 先に置いた札のために置けない札があれば、その札を先にして置き直し、名前だけの札でない札(選んだ市町村・最大・最小)が
   * いちばん多く出る並びを使う(同じ数なら、出る札の多い並び。それも同じなら渡した順)
   */
  const placeTags = (tags: Tag[], blocks: Box[]) => {
    type Spot = { x: number; y: number; visible: boolean };
    type Placed = { box: Box; lead: number; below: boolean; shift: number };
    const spots = new Map<Tag, Spot>();
    for (const t of tags) {
      tv.copy(t.at).project(cam);
      const x = ((tv.x + 1) / 2) * W;
      const y = ((1 - tv.y) / 2) * H;
      // 札の大きさは置く位置で変わりうるので、位置を先に入れてから測る
      t.node.style.left = `${x}px`;
      t.node.style.top = `${y}px`;
      const point = { l: x - 4, r: x + 4, t: y - 4, b: y + 4 };
      spots.set(t, {
        x,
        y,
        visible: !(
          tv.z >= 1 ||
          y > H - 8 ||
          blocks.some((b) => hits(point, b, 0))
        ),
      });
    }
    const pointOf = (t: Tag): Box => {
      const { x, y } = spots.get(t)!;
      return { l: x - 4, r: x + 4, t: y - 4, b: y + 4 };
    };
    const shown = tags.filter((t) => spots.get(t)!.visible);
    const sizes = new Map(
      tags.map((t) => [t, { w: t.node.offsetWidth, h: t.node.offsetHeight }])
    );
    const placeIn = (order: Tag[]) => {
      const out = new Map<Tag, Placed>();
      const placed: Box[] = [];
      // 置いた札の引き出し線(後の札の箱が、先の札の線を横切らないように。線が別の札を貫くと、どの点の札か読めない)
      const leads: Box[] = [];
      for (const t of order) {
        const { x, y } = spots.get(t)!;
        const { w, h } = sizes.get(t)!;
        // ほかの札の指す点(覆うと、その札が置けなくなるか、引き出し線が札を貫く)
        const others = shown.filter((o) => o !== t).map(pointOf);
        const fits = (box: Box) =>
          box.l >= 8 &&
          box.r <= W - 8 &&
          box.t >= 8 &&
          box.b <= H - 8 &&
          !blocks.some((b) => hits(box, b)) &&
          !placed.some((b) => hits(box, b)) &&
          !others.some((b) => hits(box, b, 2));
        // 横にずらす量の候補: 0、ずらせる限り、画面の縁に収まる量、避ける箱(パネル・先に置いた札と線・ほかの札の点)の
        // 際へ逃げる量。小さい順
        const maxShift = Math.max(0, w / 2 - 12);
        const l0 = x - w / 2;
        const shifts = [
          0,
          maxShift,
          -maxShift,
          8 - l0,
          W - 8 - (l0 + w),
          ...[...blocks, ...placed, ...leads, ...others].flatMap((b) => [
            b.r + 5 - l0,
            b.l - 5 - (l0 + w),
          ]),
        ]
          .filter((v) => Math.abs(v) <= maxShift)
          .sort((p, q) => Math.abs(p) - Math.abs(q));
        // 点の上に置けなければ、点の下に置く
        let found: Placed | undefined;
        for (const below of [false, true]) {
          for (const shift of shifts) {
            const boxAt = (d: number): Box => {
              const l = l0 + shift;
              return below
                ? { l, r: l + w, t: y + d, b: y + d + h }
                : { l, r: l + w, t: y - d - h, b: y - d };
            };
            // 引き出し線: 点から札の縁まで。先に置いた札の箱を貫かないこと
            const leadAt = (d: number): Box =>
              below
                ? { l: x - 1, r: x + 1, t: y, b: y + d }
                : { l: x - 1, r: x + 1, t: y - d, b: y };
            const lead = LEADS.find(
              (d) =>
                fits(boxAt(d)) &&
                !leads.some((b) => hits(boxAt(d), b, 2)) &&
                !placed.some((b) => hits(leadAt(d), b, 2))
            );
            if (lead === undefined) continue;
            found = { box: boxAt(lead), lead, below, shift };
            break;
          }
          if (found) break;
        }
        if (!found) continue;
        out.set(t, found);
        placed.push(found.box);
        leads.push(
          found.below
            ? { l: x - 1, r: x + 1, t: y, b: y + found.lead }
            : { l: x - 1, r: x + 1, t: y - found.lead, b: y }
        );
      }
      return out;
    };
    const isName = (t: Tag) => t.node.classList.contains("map-tag-name");
    const score = (m: Map<Tag, Placed>) =>
      [...m.keys()].filter((t) => !isName(t)).length * 1000 + m.size;
    let best = placeIn(shown);
    // 置けなかった札を 1 つずつ先頭へ出して置き直す(札は多くても 8 枚なので、試す並びは少ない)
    for (const miss of shown.filter((t) => !best.has(t))) {
      const tried = placeIn([miss, ...shown.filter((t) => t !== miss)]);
      if (score(tried) > score(best)) best = tried;
    }
    for (const t of tags) {
      const { y } = spots.get(t)!;
      const f = best.get(t);
      t.on = Boolean(f);
      t.box = undefined;
      if (!f) continue;
      t.node.style.setProperty("--lead", `${f.lead}px`);
      t.node.style.setProperty("--shift", `${f.shift}px`);
      t.node.dataset.below = String(f.below);
      // 引き出し線と点も含めた箱(冒頭では、流れてくる文字に重ならないかをスクロールのたびに見直す)
      t.box = f.below ? { ...f.box, t: y - 4 } : { ...f.box, b: y + 4 };
    }
  };
  const anchorOf = (name: string) => {
    const isl = islands.find((o) => o.name === name)!;
    return toWorld(isl.anchor, isl.h);
  };
  /** 指す点が下にある札から並べる(上の札が、下の札の上へ逃げる) */
  const lowerFirst = (tags: Tag[]) => {
    const y = new Map(tags.map((t) => [t, tv.copy(t.at).project(cam).y]));
    return [...tags].sort((p, q) => y.get(p)! - y.get(q)!);
  };

  // 島の少ない範囲(宮古と八重山・大東)では、どの島かが分かるよう、市町村の名前だけの小さな札も出す
  // (最大・最小・選んだ市町村の札が指す島には出さない。置けない札は出さない。stage は読み上げから外してある)
  const nameTags = new Map<string, HTMLElement>(
    [...REGIONS.sakishima.names, ...REGIONS.daito.names].map((name) => {
      const node = document.createElement("span");
      node.className = "hero-tag map-tag map-tag-name";
      node.textContent = name;
      el.stage.append(node);
      return [name, node];
    })
  );

  fillTag(el.hi, data.indicator.hi, "最大", data.indicator);
  fillTag(el.lo, data.indicator.lo, "最小", data.indicator);
  const heroTags: Tag[] = [
    { node: el.hi, at: new Vector3(), on: false },
    { node: el.lo, at: new Vector3(), on: false },
  ];
  /** 地図の章の札: 選んだ市町村を先に置き、最大と最小を続ける(選んだ市町村と同じ市町村を指す札は出さない) */
  const mapTagsFor = (): Tag[] => {
    const ind = indicatorOf(indKey);
    const first: Tag[] = [];
    if (picked) {
      const role = ind.hi.includes(picked)
        ? "最大"
        : ind.lo.includes(picked)
          ? "最小"
          : "";
      fillTag(el.map.sel, [picked], role, ind);
      first.push({ node: el.map.sel, at: anchorOf(picked), on: false });
    }
    const rest: Tag[] = [];
    // 札が指す市町村(名前だけの札は、ここに無い市町村にだけ出す)
    const named = new Set(picked ? [picked] : []);
    for (const [node, names, role] of [
      [el.map.hi, ind.hi, "最大"],
      [el.map.lo, ind.lo, "最小"],
    ] as const) {
      if (picked && names.includes(picked)) continue;
      const ordered = tiesFirstIn(names, region);
      fillTag(node, ordered, role, ind);
      rest.push({ node, at: anchorOf(ordered[0]), on: false });
      named.add(ordered[0]);
    }
    const names: Tag[] =
      region === "sakishima" || region === "daito"
        ? REGIONS[region].names
            .filter((n) => !named.has(n))
            .map((n) => ({
              node: nameTags.get(n)!,
              at: anchorOf(n),
              on: false,
            }))
        : [];
    return [...first, ...lowerFirst(rest), ...lowerFirst(names)];
  };

  let rafId = 0;
  /** 動きが止まった時刻。止まってから IDLE ミリ秒たったら描画を止める(コマの数ではなく時間で決める) */
  let idleSince: number | null = null;
  let visible = true;
  /** 描画の文脈が失われている間は描かない */
  let lost = false;
  const kick = () => {
    // 落ち着いた後(大きさが変わった・画面に戻った・スクロールした)は、1 コマだけ描いて止める(動いていればその間)
    idleSince = settledOnce ? -Infinity : null;
    if (!rafId && visible && !lost) {
      rafId = requestAnimationFrame(loop);
    }
  };

  function loop(now: number) {
    rafId = 0;
    if (!visible || lost) return;
    const el0 = now - t0;
    const a = el0 - FLY;
    let u = cl(el0 / FLY);
    const skipped = skipAt !== null;
    const sk = skipped
      ? skipAt === -Infinity
        ? 1
        : cl((now - skipAt!) / SKIP)
      : 0;
    if (skipped) u = 1;
    const settled = skipped ? sk >= 1 : a >= SETTLE;
    const live = !skipped && a > 0 && a < SETTLE;
    const fin = finalOf(kind);
    // 動きの途中(飛ばしていないとき)は、進み具合を 0 とみなす(スクロールすると飛ばしたのと同じになる)
    const p = settled || skipped ? progress() : 0;
    const sp = sm(p);
    // スクロールで決まる姿勢(範囲を切り替えた直後は、切り替えたときのカメラから移る)
    let scrollPose = lerpPose(fin, mapPoseOf(region), sp);
    const rk = reduced.matches ? 1 : cl((now - regionAt) / SKIP);
    if (regionFrom && rk < 1)
      scrollPose = lerpPose(regionFrom, scrollPose, sm(rk));
    else regionFrom = null;

    let pose: CamPose;
    let surf = 0;
    if (a <= 0 && !skipped) pose = flyPose(sm(u) * 0.999);
    else if (live) {
      pose = lerpPose(flyPose(0.999), fin, sm(cl((a - 200) / 1400)));
      surf = sm(cl((a - 2400) / 800));
    } else {
      pose = scrollPose;
      surf = 1;
    }
    if (skipped && !settled) surf = Math.max(shownSolid, sk);
    shownSolid = surf;

    // 飛ばしたとき(スクロールで飛ばしたときも)は、飛ばした時点の位置から、スクロールで決まる姿勢へ SKIP の間に移す
    // (時間で決め、コマの速さによらない)。それ以外は動きのとおりに置く
    if (skipped && cur && skipAt !== -Infinity && !settled) {
      skipFrom ??= cur;
      pose = lerpPose(skipFrom, pose, sm(sk));
    }
    cur = pose;
    let motion = pose.pos.distanceTo(prevPos);
    prevPos.copy(pose.pos);
    cam.position.copy(pose.pos);
    cam.lookAt(pose.look);
    applyView(cam, kind, W / H, pose.shift);
    const dist = pose.pos.distanceTo(pose.look);
    fog.near = dist * 1.1;
    fog.far = dist * 3.2;

    for (const m of surfaces) {
      m.opacity = surf;
      m.visible = surf > 0.01;
      m.transparent = surf < 1;
      m.depthWrite = surf > 0.5;
    }
    LINE.opacity = 0.9 - 0.82 * surf;
    grat.opacity = 0.16 + 0.2 * (1 - surf);
    tube.setDrawRange(
      0,
      Math.floor((idxN * (a > 0 || skipped ? 1 : sm(u))) / 3) * 3
    );
    wakeMat.opacity = 0.95 * (1 - surf);

    // 光の点が航跡を西へ戻り、通った島を冒頭の指標の高さへ伸ばす。地図の章へ進むほど、選んでいる指標の高さと色へ移る
    const dotU = live ? 1 - cl((a - 200) / 1400) : skipped || a > 0 ? 0 : 1;
    const dotP = curve.getPointAt(dotU);
    const swk = reduced.matches ? 1 : sm(cl((now - switchAt) / SWITCH));
    if (swk < 1) motion += 1;
    for (const isl of islands) {
      if (
        isl.upAt === null &&
        (skipped || a >= 1600 || (a > 0 && isl.x >= dotP.x - 2))
      ) {
        isl.upAt = skipAt === -Infinity ? -Infinity : now;
      }
      const r = isl.upAt === null ? 0 : sm(cl((now - isl.upAt) / RISE));
      isl.heroH = heightOf(undefined) + (isl.target - heightOf(undefined)) * r;
      const selH = isl.selFrom.h + (isl.selTo.h - isl.selFrom.h) * swk;
      const h = isl.heroH + (selH - isl.heroH) * sp;
      motion += Math.abs(h - isl.h);
      isl.h = h;
      isl.mesh.scale.z = h - ISLAND_BASE;
      isl.mat.color
        .copy(sand)
        .lerp(isl.selFrom.c.clone().lerp(isl.selTo.c, swk), sp);
      // 値の無い市町村は、地図の章へ半分以上進んだら縞にする
      const none = sp >= 0.5 && (swk < 0.5 ? isl.selFrom.none : isl.selTo.none);
      if ((isl.mat.map !== null) !== none) {
        isl.mat.map = none ? stripes : null;
        isl.mat.needsUpdate = true;
      }
    }
    outlineMat.opacity = sp;
    floorMat.color.lerpColors(abyssColor, seaColor, side ? 0 : sp);
    fog.color.copy(floorMat.color);
    renderer.render(scene, cam);

    // 札: 光の点は戻る間だけ。冒頭の最大と最小は、落ち着いて進み具合が 0 の間だけ(流れてきた文字に重なる札は隠す)。
    // 地図の章の札は、進み具合が 1 で動いていないときだけ(パネルに重なる札は出さない)
    show(el.dot, live && a < 1700 && place(el.dot, dotP.clone().setY(6)));
    const still = settled && motion < 0.01;
    const atHero = still && p === 0;
    const atMap = still && p >= 1;
    if (atHero) {
      const blocks = boxesOf(el.avoid);
      if (!heroPlaced) {
        heroTags[0].at = anchorOf(data.indicator.hi[0]);
        heroTags[1].at = anchorOf(data.indicator.lo[0]);
        placeTags(lowerFirst(heroTags), blocks);
        heroPlaced = true;
      } else {
        for (const t of heroTags)
          t.on = !!t.box && !blocks.some((b) => hits(t.box!, b));
      }
    }
    for (const t of heroTags) show(t.node, t.on && atHero);
    show(el.key, atHero);
    el.stage.dataset.chapter = p > 0 ? "map" : "hero";

    const mapTags = atMap ? mapTagsFor() : [];
    if (mapTags.length) placeTags(mapTags, boxesOf(el.map.avoid));
    for (const node of [el.map.hi, el.map.lo, el.map.sel, ...nameTags.values()])
      show(
        node,
        mapTags.some((t) => t.node === node && t.on)
      );

    if (settled && !settledOnce && still) {
      settledOnce = true;
      for (const cb of settleCbs) cb();
    }
    const busy = !settled || motion > 0.002;
    idleSince = busy ? null : (idleSince ?? now);
    el.stage.dataset.settled = String(!busy && settledOnce);
    if (idleSince === null || now - idleSince < IDLE)
      rafId = requestAnimationFrame(loop);
  }

  // 描画の文脈が失われたら、JavaScript の前の絵に戻す。戻ったら描き直してから canvas に替える
  // (three が喪失の既定の動作を止めるので、文脈は戻りうる)
  el.canvas.addEventListener("webglcontextlost", () => {
    lost = true;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    el.stage.dataset.stage = "poster";
    // 札と光の点は canvas の位置で置いたもので、絵の間に大きさや向きが変わると別の場所を指すので隠す
    // (戻って描き直すと、落ち着いた状態の札がまた出る)
    for (const node of [el.hi, el.lo, el.dot, el.map.hi, el.map.lo, el.map.sel])
      show(node, false);
  });
  el.canvas.addEventListener("webglcontextrestored", () => {
    lost = false;
    kick();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!lost) el.stage.dataset.stage = "canvas";
      })
    );
  });

  // 地図の章で島を押して離したら選ぶ(進み具合が 1 のときだけ)。なぞるだけ・ドラッグでは選ばない(/explore/ と同じ判定)
  const ray = new Raycaster();
  const ptr = new Vector2();
  const hitAt = (e: PointerEvent) => {
    const r = el.canvas.getBoundingClientRect();
    ptr.set(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1
    );
    ray.setFromCamera(ptr, cam);
    const hit = ray.intersectObjects(
      islands.map((i) => i.mesh),
      false
    )[0]?.object;
    return hit ? (hit.userData.name as string) : null;
  };
  const canPick = () =>
    settledOnce &&
    !lost &&
    el.stage.dataset.stage === "canvas" &&
    progress() >= 1;
  let down: { x: number; y: number } | null = null;
  el.canvas.addEventListener("pointerdown", (e) => {
    down = { x: e.clientX, y: e.clientY };
  });
  el.canvas.addEventListener("pointerup", (e) => {
    const d = down;
    down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 6 || !canPick())
      return;
    const name = hitAt(e);
    if (name) for (const cb of pickCbs) cb(name);
  });
  el.canvas.addEventListener("pointermove", (e) => {
    el.canvas.style.cursor =
      e.pointerType === "mouse" && canPick() && hitAt(e) ? "pointer" : "";
  });

  fit();
  const resized = new ResizeObserver(() => {
    fit();
    kick();
  });
  resized.observe(el.stage);
  if (panelEl) resized.observe(panelEl);
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) kick();
  }).observe(el.stage);
  addEventListener(
    "scroll",
    () => {
      if (scrollY > 40 && skipAt === null && !settledOnce) {
        skipAt = performance.now();
      }
      kick();
    },
    { passive: true }
  );
  kick();

  return {
    skip() {
      if (skipAt === null) skipAt = performance.now();
      kick();
    },
    onSettle(cb) {
      if (settledOnce) cb();
      else settleCbs.push(cb);
    },
    setIndicator(key) {
      if (key === indKey) return;
      const now = performance.now();
      const swk = reduced.matches ? 1 : sm(cl((now - switchAt) / SWITCH));
      indKey = key;
      for (const isl of islands) {
        // 移る途中で切り替えたら、いまの高さと色から移る
        isl.selFrom = {
          h: isl.selFrom.h + (isl.selTo.h - isl.selFrom.h) * swk,
          c: isl.selFrom.c.clone().lerp(isl.selTo.c, swk),
          none: swk < 0.5 ? isl.selFrom.none : isl.selTo.none,
        };
        isl.selTo = selTarget(isl.name);
      }
      switchAt = now;
      kick();
    },
    setRegion(r) {
      if (r === region) return;
      regionFrom = cur;
      regionAt = performance.now();
      region = r;
      kick();
    },
    select(name) {
      picked = name;
      if (outline) {
        outline.removeFromParent();
        outline.geometry.dispose();
        outline = null;
      }
      const isl = name ? islands.find((i) => i.name === name) : undefined;
      if (isl) {
        outline = outlineOf(isl.s);
        isl.mesh.add(outline);
      }
      kick();
    },
    onPick(cb) {
      pickCbs.push(cb);
    },
  };
}
