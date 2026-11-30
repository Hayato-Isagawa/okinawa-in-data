/** 立体地図のページ(/explore/)の WebGL の描画(ADR 0009)。
 * 最初は真上から見た色分け地図で、傾けると柱が立ち上がる。選んだ市町村だけ高く伸ばす。
 * 描くのは、視点・高さ・色が動いている間だけ */
import {
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Shape,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { ExploreScene } from "./explore-scene";

type Pt = [number, number];
type View = {
  target: Vector3;
  azimuth: number;
  elevation: number;
  distance: number;
};
type Region = "all" | "south" | "sakishima";

/** 傾けたときの、最大値の柱の高さ(0 基点で値に比例) */
const RELIEF = 7;
/** 選んだ市町村の柱は、傾けている間だけこの倍率で伸ばす */
export const EMPHASIS = 2;
const FLAT = 0.4;
const NO_DATA = "#e8eef1";
const RAD = Math.PI / 180;
const TOP = 89.4 * RAD;
const TILTED = 44 * RAD;

interface Context {
  data: ExploreScene;
  /** いま選ばれている指標と市町村。描くたびに読む */
  state: {
    indicator: ExploreScene["indicators"][number];
    selected: string | null;
  };
  label: (name: string) => string;
  choose: (name: string | null) => void;
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  tip: HTMLElement;
}

const all = <T extends HTMLElement>(sel: string) => [
  ...document.querySelectorAll<T>(sel),
];
const bounds = (pts: Pt[]) => {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const inside = (rect: number[], x: number, y: number) =>
  x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3];

/** WebGL が使えなければ null を返す */
export function createMap({
  data,
  state,
  label,
  choose,
  stage,
  canvas,
  tip,
}: Context) {
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 1, 6000);
  const probe = new PerspectiveCamera(32, 1, 1, 6000);
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.minDistance = 40;
  controls.maxDistance = 2400;
  // ホイールとピンチでは寄せない: 地図の上でホイールを回すとページのスクロールが止まる。
  // 寄る・離れるはボタンでする(キーボードでも押せる)
  controls.enableZoom = false;
  scene.add(new AmbientLight(0xffffff, 1.5));
  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(-200, 400, 300);
  scene.add(sun);

  // 地図は XY 平面で作り、押し出し方向(Z)が上になるよう寝かせる。
  // 地図の (x, y) は世界座標の (x, 0, -y) に置かれる
  const land = new Group();
  land.rotation.x = -Math.PI / 2;
  scene.add(land);

  const border = new LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.75,
  });
  const meshes = data.areas.map((area) => {
    const shapes = area.polys.map(
      (poly) => new Shape(poly.map(([x, y]) => new Vector2(x, y)))
    );
    const mesh = new Mesh(
      new ExtrudeGeometry(shapes, { depth: 1, bevelEnabled: false }),
      new MeshStandardMaterial({ color: NO_DATA, roughness: 0.85 })
    );
    mesh.scale.z = FLAT;
    // 同じ色の隣どうしでも境界が分かるよう、上面の縁に線を引く(柱と一緒に上下する)
    for (const poly of area.polys) {
      mesh.add(
        new LineLoop(
          new BufferGeometry().setFromPoints(
            poly.map(([x, y]) => new Vector3(x, y, 1.01))
          ),
          border
        )
      );
    }
    // 名前の札は、いちばん大きい島の中央に立てる
    const boxes = area.polys.map(bounds);
    const main = boxes.reduce((a, b) =>
      (b[2] - b[0]) * (b[3] - b[1]) > (a[2] - a[0]) * (a[3] - a[1]) ? b : a
    );
    const cx = (main[0] + main[2]) / 2;
    const cy = (main[1] + main[3]) / 2;
    const region: Region | null = inside(data.frames[0].rect, cx, cy)
      ? "sakishima"
      : !data.frames.some((f) => inside(f.rect, cx, cy)) && cx > -10 && cy < -8
        ? "south"
        : null;
    mesh.userData = {
      name: area.name,
      color: new Color(NO_DATA),
      cx,
      cy,
      region,
      boxes,
    };
    land.add(mesh);
    return mesh;
  });
  const materialOf = (mesh: Mesh) => mesh.material as MeshStandardMaterial;

  // 位置や縮尺を変えた島嶼群の枠と、その説明
  const frameLabels = data.frames.map((f) => {
    const [x0, y0, x1, y1] = f.rect;
    const corners = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ].map(([x, y]) => new Vector3(x, y, 0));
    land.add(
      new LineLoop(
        new BufferGeometry().setFromPoints(corners),
        new LineBasicMaterial({ color: 0x4a7f96 })
      )
    );
    const el = document.createElement("p");
    el.className = "explore-frame-label text-xs font-semibold";
    el.textContent = f.label;
    stage.append(el);
    // 枠の手前(南)の辺の中央に付ける
    return { el, anchor: new Vector3((x0 + x1) / 2, 0, -Math.min(y0, y1)) };
  });

  // 範囲ごとの、収まりの判定に使う点(島ごとの外接矩形と枠の四隅の、地面と柱の上限の高さ)
  const corners = ([x0, y0, x1, y1]: number[]) =>
    [x0, x1].flatMap((x) =>
      [y0, y1].flatMap((y) => [0, RELIEF].map((h) => new Vector3(x, h, -y)))
    );
  const extent = (region: Region) =>
    region === "all"
      ? [
          ...meshes.flatMap((m) => m.userData.boxes as number[][]),
          ...data.frames.map((f) => f.rect),
        ].flatMap(corners)
      : region === "sakishima"
        ? corners(data.frames[0].rect)
        : meshes
            .filter((m) => m.userData.region === region)
            .flatMap((m) => (m.userData.boxes as number[][]).flatMap(corners));

  const place = (cam: PerspectiveCamera, v: View) => {
    cam.position.set(
      v.target.x + v.distance * Math.sin(v.azimuth) * Math.cos(v.elevation),
      v.distance * Math.sin(v.elevation),
      v.target.z + v.distance * Math.cos(v.azimuth) * Math.cos(v.elevation)
    );
    cam.lookAt(v.target);
  };
  const projected = new Vector3();
  /** その範囲が画面の縦横に収まる、いちばん近い視点。斜めから見ると地面の中心は絵の中心に
   * ならないので、注視点を前後にずらしながら探す */
  function fit(region: Region, azimuth: number, elevation: number): View {
    const points = extent(region);
    const box = bounds(points.map((p) => [p.x, p.z]));
    const center = new Vector3((box[0] + box[2]) / 2, 0, (box[1] + box[3]) / 2);
    const forward = new Vector3(-Math.sin(azimuth), 0, -Math.cos(azimuth));
    probe.aspect = camera.aspect;
    probe.updateProjectionMatrix();
    const best: View = {
      target: center,
      azimuth,
      elevation,
      distance: controls.maxDistance,
    };
    for (let shift = -80; shift <= 80; shift += 8) {
      const target = center.clone().addScaledVector(forward, shift);
      let near = controls.minDistance;
      let far = controls.maxDistance;
      for (let i = 0; i < 16; i++) {
        const distance = (near + far) / 2;
        place(probe, { target, azimuth, elevation, distance });
        probe.updateMatrixWorld();
        const fits = points.every((p) => {
          projected.copy(p).project(probe);
          return (
            Math.abs(projected.x) <= 0.92 &&
            projected.y <= 0.88 &&
            projected.y >= -0.8
          );
        });
        if (fits) far = distance;
        else near = distance;
      }
      if (far < best.distance) Object.assign(best, { target, distance: far });
    }
    return best;
  }

  let region: Region = "all";
  let tilted = false;
  let azimuth = 0;
  let moved = false;
  let goal: View | null = null;
  const current = (): View => {
    const offset = camera.position.clone().sub(controls.target);
    const distance = offset.length();
    return {
      target: controls.target.clone(),
      azimuth: Math.atan2(offset.x, offset.z),
      elevation: Math.asin(offset.y / distance),
      distance,
    };
  };
  function show(v: View) {
    place(camera, v);
    controls.target.copy(v.target);
    controls.update();
  }

  const anchor = new Vector3();
  function placeLabel(el: HTMLElement, world: Vector3, dy: number) {
    const { clientWidth: w, clientHeight: h } = stage;
    projected.copy(world).project(camera);
    // 画面の外にある物の札は出さない(寄ったときに端へ張り付かせない)
    el.hidden =
      Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1 || projected.z > 1;
    if (el.hidden) return;
    const x = ((projected.x + 1) / 2) * w - el.offsetWidth / 2;
    const y = ((1 - projected.y) / 2) * h + dy;
    // 端に寄っても、札は画面の中に残す
    el.style.translate = `${Math.max(4, Math.min(x, w - el.offsetWidth - 4))}px ${Math.max(
      4,
      Math.min(y, h - el.offsetHeight - 4)
    )}px`;
  }

  let queued = false;
  function invalidate() {
    // 押した直後に「止まっている」と読まれないよう、描く予定が入った時点で目印を下ろす
    stage.dataset.settled = "false";
    if (queued) return;
    queued = true;
    requestAnimationFrame(frame);
  }
  function frame() {
    queued = false;
    let moving = false;
    if (goal) {
      const v = current();
      const turn = Math.atan2(
        Math.sin(goal.azimuth - v.azimuth),
        Math.cos(goal.azimuth - v.azimuth)
      );
      v.target.lerp(goal.target, 0.12);
      v.azimuth += turn * 0.12;
      v.elevation += (goal.elevation - v.elevation) * 0.12;
      v.distance += (goal.distance - v.distance) * 0.12;
      const done =
        Math.abs(goal.distance - v.distance) < 0.3 &&
        Math.abs(goal.elevation - v.elevation) < 0.002 &&
        Math.abs(turn) < 0.002;
      show(done ? goal : v);
      if (done) goal = null;
      moving = !done;
    }
    // 真上では平ら、45 度傾けたところで柱が伸びきる
    const tilt = Math.min(1, controls.getPolarAngle() / (45 * RAD));
    const ease = reduced.matches ? 1 : 0.14;
    const { indicator, selected } = state;
    let picked: Mesh | null = null;
    for (const mesh of meshes) {
      const name = mesh.userData.name as string;
      const v = indicator.values[name];
      const chosen = name === selected;
      if (chosen) picked = mesh;
      // ごく小さい値と 0 は、地図に形を残すため同じ薄さ(FLAT)で描く。
      // 選んだ柱は、傾きに応じて EMPHASIS 倍まで伸ばす(真上では高さが見えないので伸ばさない)
      const base =
        v === undefined
          ? FLAT
          : Math.max(FLAT, (v / indicator.max) * RELIEF * tilt);
      const height =
        chosen && v !== undefined ? base * (1 + (EMPHASIS - 1) * tilt) : base;
      const material = materialOf(mesh);
      mesh.userData.color.set(indicator.colors[name] ?? NO_DATA);
      material.emissive.set(chosen ? 0xb45309 : 0x000000);
      mesh.scale.z += (height - mesh.scale.z) * ease;
      const target = mesh.userData.color as Color;
      const off =
        Math.abs(material.color.r - target.r) +
        Math.abs(material.color.g - target.g) +
        Math.abs(material.color.b - target.b);
      // 色も高さも、目標に十分近づいたらそろえて止める(止めないと描き続ける)
      if (off > 0.01) {
        material.color.lerp(target, ease);
        moving = true;
      } else {
        material.color.copy(target);
      }
      if (Math.abs(height - mesh.scale.z) > 0.01) moving = true;
      else mesh.scale.z = height;
    }
    renderer.render(scene, camera);
    for (const f of frameLabels) placeLabel(f.el, f.anchor, 10);
    tip.hidden = !picked;
    if (picked) {
      tip.textContent = label(picked.userData.name);
      anchor.set(picked.userData.cx, picked.scale.z, -picked.userData.cy);
      placeLabel(tip, anchor, -tip.offsetHeight - 8);
    }
    // 動きが止まったことを外から見られるようにする(テストが待つ目印)
    stage.dataset.settled = String(!moving);
    if (moving) invalidate();
  }

  /** 選んだ範囲と傾きの視点へ移る。動きを減らす設定と、最初の表示・幅の変化では即座に */
  function go(jump = false) {
    const v = fit(region, tilted ? azimuth : 0, tilted ? TILTED : TOP);
    moved = false;
    goal = jump || reduced.matches ? null : v;
    if (!goal) show(v);
    press(true);
    invalidate();
  }
  /** ボタンの押した状態を、いまの視点に合わせる。手で動かした後は、範囲はどれも押されていない */
  function press(preset: boolean) {
    for (const b of all<HTMLButtonElement>("[data-explore-region]")) {
      b.setAttribute(
        "aria-pressed",
        String(preset && b.dataset.exploreRegion === region)
      );
    }
    for (const b of all<HTMLButtonElement>("[data-explore-tilt]")) {
      b.setAttribute(
        "aria-pressed",
        String((b.dataset.exploreTilt === "1") === tilted)
      );
    }
  }

  controls.addEventListener("start", () => {
    goal = null;
    moved = true;
  });
  controls.addEventListener("change", invalidate);
  // ドラッグで視点を変えた後は、角度と向きをいまの視点から読み直す
  // (読み直さないと、ボタンの表示が食い違い、「回す」がドラッグ前の向きから回る)
  controls.addEventListener("end", () => {
    const v = current();
    azimuth = v.azimuth;
    tilted = v.elevation < 80 * RAD;
    press(false);
  });
  // 描画の文脈が失われて戻ったら、描き直す(動いていない間は描かないので、空の絵が残る)
  canvas.addEventListener("webglcontextlost", (event) =>
    event.preventDefault()
  );
  canvas.addEventListener("webglcontextrestored", invalidate);

  new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = stage;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (moved) invalidate();
    else go(true);
  }).observe(stage);

  const raycaster = new Raycaster();
  const pointer = new Vector2();
  function pick(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(pointer, camera);
    // 境界線(柱の子)には当てない
    const hit = raycaster.intersectObjects(meshes, false)[0]?.object;
    choose(hit ? hit.userData.name : null);
  }
  // 選ぶのは、動かさずに押して離したときだけ。なぞるだけ・ドラッグでは選択を変えない
  // (表で選んだ市町村が、マウスを運ぶ途中や指で回す操作で変わらないように)
  let down: { x: number; y: number } | null = null;
  canvas.addEventListener("pointerdown", (event) => {
    down = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener("pointerup", (event) => {
    if (
      down &&
      Math.hypot(event.clientX - down.x, event.clientY - down.y) < 6
    ) {
      pick(event);
    }
    down = null;
  });

  for (const button of all<HTMLButtonElement>("[data-explore-region]")) {
    button.addEventListener("click", () => {
      region = button.dataset.exploreRegion as Region;
      go();
    });
  }
  for (const button of all<HTMLButtonElement>("[data-explore-tilt]")) {
    button.addEventListener("click", () => {
      tilted = button.dataset.exploreTilt === "1";
      if (tilted) azimuth = 20 * RAD;
      go();
    });
  }
  for (const button of all<HTMLButtonElement>("[data-explore-rotate]")) {
    button.addEventListener("click", () => {
      tilted = true;
      azimuth += Number(button.dataset.exploreRotate) * 22.5 * RAD;
      go();
    });
  }
  for (const button of all<HTMLButtonElement>("[data-explore-zoom]")) {
    button.addEventListener("click", () => {
      const v = goal ?? current();
      v.distance = Math.min(
        controls.maxDistance,
        Math.max(
          controls.minDistance,
          v.distance * (button.dataset.exploreZoom === "1" ? 0.7 : 1 / 0.7)
        )
      );
      moved = true;
      goal = reduced.matches ? null : v;
      if (!goal) show(v);
      press(false);
      invalidate();
    });
  }
  return { update: invalidate };
}
