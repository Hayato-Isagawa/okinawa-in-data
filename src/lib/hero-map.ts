/**
 * トップの冒頭(立体の沖縄)を WebGL で描く(ADR 0010)。hero-client.ts が、WebGL が使えるときだけ読み込む。
 *
 * 動きは 1 回だけ: 光の線(航跡)が与那国から大東へ延び、光の点が航跡を西へ戻りながら、通った島を
 * 冒頭の指標の高さへ伸ばす。カメラは最後の姿勢(hero-view.ts。JavaScript の前の絵と同じ)へ移り、
 * 島と海底に面が付く。最大と最小の札は、カメラが最後の姿勢に落ち着いてから出す(重ねた文字を避けて置き、置けなければ出さない)。
 * 落ち着いたら描画を止める(requestAnimationFrame を回さない)。回す・傾ける・寄る操作は置かない
 */
import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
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
  Scene,
  Shape,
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
  LEVEL_COLORS,
  LEVEL_TOPS,
  FRAMES,
  NARROW_QUERY,
  SAND,
  applyView,
  finalPose,
  fitPoints,
  heightOf,
  toWorld,
  type Kind,
  type Pose,
} from "./hero-view";

/** 航跡が延びきるまで(ms) */
const FLY = 5400;
/** 延びきってから落ち着くまで(ms) */
const SETTLE = 3200;
/** 飛ばしたときに最後の状態へ移る長さ(ms) */
const SKIP = 900;
/** 島が伸びきるまで(ms) */
const RISE = 700;
/** 札の引き出し線の長さ(px)。重ねた文字やもう一方の札を避けるときは、残りの長さを順に試す */
const LEAD = 32;
const LEADS = [LEAD, 24, 16, 44, 56, 72, 96, 128];
/** 動きが止まってから描画を止めるまでの時間(ミリ秒) */
const IDLE = 300;

export interface HeroElements {
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  dot: HTMLElement;
  /** 最大・最小の札(中身は textContent で入れる) */
  hi: HTMLElement;
  lo: HTMLElement;
  /** 札と一緒に出す、指標名の説明 */
  key: HTMLElement;
  /** 札を重ねない、stage の上の文字(注記・見出し・説明・飛ばすボタン) */
  avoid: HTMLElement[];
}

export interface Hero {
  /** 動きを飛ばし、最後の状態へ移す */
  skip(): void;
  /** 動きが終わった(または飛ばして最後の状態に着いた)ときに 1 回呼ぶ */
  onSettle(cb: () => void): void;
}

const sm = (x: number) => x * x * (3 - 2 * x);
const cl = (x: number) => Math.min(1, Math.max(0, x));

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
  // 段の外の海の底は、光を当てず地の色そのもので描く(上に重ねる文字の後ろの地と同じ色になる)
  scene.add(
    flat(
      new PlaneGeometry(16000, 16000),
      FLOOR,
      new MeshBasicMaterial({ color: ABYSS })
    )
  );
  data.levels.forEach((level, i) => {
    const g = new ExtrudeGeometry(level.polys.map(toShape), {
      depth: LEVEL_TOPS[i] - FLOOR,
      bevelEnabled: false,
      curveSegments: 1,
    });
    const m = flat(
      g,
      FLOOR,
      solid({ color: LEVEL_COLORS[i], roughness: 0.9, flatShading: true })
    );
    edges(m, 85);
    scene.add(m);
  });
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

  // 島(市町村ごと)。底は浅い段の上面で、高さは z の拡大で変える
  const islands = data.munis.map((m) => {
    const mesh = flat(
      new ExtrudeGeometry(m.s.map(toShape), {
        depth: 1,
        bevelEnabled: false,
        curveSegments: 1,
      }),
      ISLAND_BASE,
      solid({ color: new Color(SAND), roughness: 0.75 })
    );
    edges(mesh, 50);
    const target = heightOf(data.indicator.ratio[m.name]);
    const h = heightOf(undefined);
    mesh.scale.z = h - ISLAND_BASE;
    scene.add(mesh);
    /** upAt は伸び始めた時刻(まだなら null)。伸び方は時刻で決め、描く速さに依らない */
    return {
      mesh,
      name: m.name,
      x: m.a[0] - 500,
      anchor: m.a,
      h,
      target,
      upAt: null as number | null,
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

  const points = fitPoints(data);
  const poses: Partial<Record<Kind, Pose>> = {};
  const finalOf = (kind: Kind) => (poses[kind] ??= finalPose(kind, points));

  let W = 1;
  let H = 1;
  let kind: Kind = "wide";
  const narrowMq = matchMedia(NARROW_QUERY);
  const fit = () => {
    W = Math.max(1, el.stage.clientWidth);
    H = Math.max(1, el.stage.clientHeight);
    renderer.setSize(W, H, false);
    kind = narrowMq.matches ? "narrow" : "wide";
  };

  const flyPose = (u: number): { pos: Vector3; look: Vector3 } => {
    const p = curve.getPointAt(u);
    const q = curve.getPointAt(Math.min(1, u + 0.05));
    if (kind === "wide")
      return {
        pos: p.clone().add(new Vector3(-26, 46, 70)),
        look: q.clone().setY(0),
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
    };
  };
  const lerpPose = (
    a: { pos: Vector3; look: Vector3 },
    b: { pos: Vector3; look: Vector3 },
    t: number
  ) => ({
    pos: a.pos.clone().lerp(b.pos, t),
    look: a.look.clone().lerp(b.look, t),
  });

  const t0 = performance.now();
  let skipAt: number | null = opts.animate ? null : -Infinity;
  const camPos = new Vector3();
  const camLook = new Vector3();
  const prevPos = new Vector3();
  let camInit = false;
  let skipFrom: { pos: Vector3; look: Vector3 } | null = null;
  let shownSolid = 0;
  let settledOnce = false;
  const settleCbs: Array<() => void> = [];
  const tv = new Vector3();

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

  /** 札の中身(役割・市町村名・値)。文字は textContent で入れる */
  const fillTag = (
    node: HTMLElement,
    names: readonly string[],
    role: string
  ) => {
    const n = names[0];
    const parts: Array<[string, string]> = [
      ["", `${role} `],
      ["b", `${n}${names.length > 1 ? `ほか${names.length - 1}市町村` : ""}`],
      ["", ` ${data.indicator.display[n]}${data.indicator.unit}`],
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
  /**
   * 最大と最小の札を置く。座標はどれも stage の中の位置(ページのスクロールに依らない)。
   * 札は指す点の真上に引き出し線でつなぎ、線の長さを LEADS の順に試して、stage の中に収まり、重ねた文字ともう一方の
   * 札に重ならない最初の長さを使う。上に置けなければ点の真下で同じように試す。指す点が文字の下にあるときと、
   * どこにも置けないときは出さない(値は下の表にある)
   */
  const placeTags = (
    tags: { node: HTMLElement; at: Vector3; on: boolean }[]
  ) => {
    const sb = el.stage.getBoundingClientRect();
    const blocks: Box[] = el.avoid
      .map((n) => n.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({
        l: r.left - sb.left,
        r: r.right - sb.left,
        t: r.top - sb.top,
        b: r.bottom - sb.top,
      }));
    const at = tags.map((t) => {
      tv.copy(t.at).project(cam);
      return { x: ((tv.x + 1) / 2) * W, y: ((1 - tv.y) / 2) * H, z: tv.z };
    });
    const placed: Box[] = [];
    // 指す点が下にある札から置く(上の札が、下の札の上へ逃げる)
    for (const k of [0, 1].sort((p, q) => at[q].y - at[p].y)) {
      const t = tags[k];
      const { x, y, z } = at[k];
      t.node.style.left = `${x}px`;
      t.node.style.top = `${y}px`;
      t.on = false;
      const point = { l: x - 4, r: x + 4, t: y - 4, b: y + 4 };
      if (z >= 1 || y > H - 8 || blocks.some((b) => hits(point, b, 0)))
        continue;
      const w = t.node.offsetWidth;
      const h = t.node.offsetHeight;
      const fits = (box: Box) =>
        box.l >= 8 &&
        box.r <= W - 8 &&
        box.t >= 8 &&
        box.b <= H - 8 &&
        !blocks.some((b) => hits(box, b)) &&
        !placed.some((b) => hits(box, b));
      // 点の上に置けなければ、点の下に置く
      for (const below of [false, true]) {
        const lead = LEADS.find((d) =>
          fits(
            below
              ? { l: x - w / 2, r: x + w / 2, t: y + d, b: y + d + h }
              : { l: x - w / 2, r: x + w / 2, t: y - d - h, b: y - d }
          )
        );
        if (lead === undefined) continue;
        t.node.style.setProperty("--lead", `${lead}px`);
        t.node.dataset.below = String(below);
        t.on = true;
        placed.push(
          below
            ? { l: x - w / 2, r: x + w / 2, t: y + lead, b: y + lead + h }
            : { l: x - w / 2, r: x + w / 2, t: y - lead - h, b: y - lead }
        );
        break;
      }
    }
  };

  fillTag(el.hi, data.indicator.hi, "最大");
  fillTag(el.lo, data.indicator.lo, "最小");

  let rafId = 0;
  /** 動きが止まった時刻。止まってから IDLE ミリ秒たったら描画を止める(コマの数ではなく時間で決める) */
  let idleSince: number | null = null;
  let visible = true;
  /** 描画の文脈が失われている間は描かない */
  let lost = false;
  const kick = () => {
    // 落ち着いた後(大きさが変わった・画面に戻った)は、1 コマだけ描いて止める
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

    let pose: { pos: Vector3; look: Vector3 };
    let surf = 0;
    let camT = 0;
    if (a <= 0 && !skipped) pose = flyPose(sm(u) * 0.999);
    else if (live) {
      camT = sm(cl((a - 200) / 1400));
      pose = lerpPose(flyPose(0.999), fin, camT);
      surf = sm(cl((a - 2400) / 800));
    } else {
      camT = 1;
      pose = fin;
      surf = 1;
    }
    if (skipped && !settled) surf = Math.max(shownSolid, sk);
    shownSolid = surf;

    // 飛ばしたときは、飛ばした時点の位置から最後の姿勢へ SKIP の間に移す(時間で決め、コマの速さによらない)。
    // それ以外は動きのとおりに置く
    if (skipped && camInit && skipAt !== -Infinity) {
      if (!skipFrom) skipFrom = { pos: camPos.clone(), look: camLook.clone() };
      pose = lerpPose(skipFrom, pose, sm(sk));
    }
    camPos.copy(pose.pos);
    camLook.copy(pose.look);
    camInit = true;
    let motion = camPos.distanceTo(prevPos);
    prevPos.copy(camPos);
    cam.position.copy(camPos);
    cam.lookAt(camLook);
    const t = skipped ? Math.max(camT, sk) : camT;
    const fly = FRAMES[kind].flyShift * FRAMES[kind].h;
    applyView(cam, kind, W / H, [
      fin.shift[0] * t,
      fly + (fin.shift[1] - fly) * t,
    ]);
    const dist = camPos.distanceTo(camLook);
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

    // 光の点が航跡を西へ戻り、通った島を指標の高さへ伸ばす
    const dotU = live ? 1 - cl((a - 200) / 1400) : skipped || a > 0 ? 0 : 1;
    const dotP = curve.getPointAt(dotU);
    for (const isl of islands) {
      if (
        isl.upAt === null &&
        (skipped || a >= 1600 || (a > 0 && isl.x >= dotP.x - 2))
      ) {
        isl.upAt = skipAt === -Infinity ? -Infinity : now;
      }
      const r = isl.upAt === null ? 0 : sm(cl((now - isl.upAt) / RISE));
      const h = heightOf(undefined) + (isl.target - heightOf(undefined)) * r;
      motion += Math.abs(h - isl.h);
      isl.h = h;
      isl.mesh.scale.z = h - ISLAND_BASE;
    }
    renderer.render(scene, cam);

    // 札: 光の点は戻る間だけ。最大と最小は、落ち着いてから
    show(el.dot, live && a < 1700 && place(el.dot, dotP.clone().setY(6)));
    const still = settled && motion < 0.01;
    const tags = (
      [
        [el.hi, data.indicator.hi],
        [el.lo, data.indicator.lo],
      ] as const
    ).map(([node, names]) => {
      const isl = islands.find((o) => o.name === names[0])!;
      return { node, at: toWorld(isl.anchor, isl.h), on: false };
    });
    if (still) placeTags(tags);
    for (const t of tags) show(t.node, t.on);
    show(el.key, still);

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
    for (const node of [el.hi, el.lo, el.dot]) show(node, false);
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

  fit();
  new ResizeObserver(() => {
    fit();
    kick();
  }).observe(el.stage);
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) kick();
  }).observe(el.stage);
  addEventListener(
    "scroll",
    () => {
      if (scrollY > 40 && skipAt === null && !settledOnce) {
        skipAt = performance.now();
        kick();
      }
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
  };
}
