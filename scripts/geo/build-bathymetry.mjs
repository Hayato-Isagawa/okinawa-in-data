/**
 * トップの冒頭(立体の沖縄)の海底の段を、GEBCO_2026 の格子から作る。
 *
 * 入力: GEBCO_2026 Grid の ice_surface_elevation を、OPeNDAP(CEDA)から ASCII で 4 つの帯に分けて取ったもの。
 *   東経 122.50〜131.80 度・北緯 23.50〜27.50 度を、15 秒角の格子の 4 点に 1 点(1 分角)に間引いている。
 *   取り方は src/data/geo/README.md の「海底の段」。
 * 出力: src/data/geo/okinawa-bathymetry.json(段ごとの多角形。経度・緯度)
 *
 * 使い方:
 *   node scripts/geo/build-bathymetry.mjs <band0.ascii〜band3.ascii を置いたディレクトリ> [R(km)]
 *
 * 東シナ海の大陸棚: 200 m と 1000 m の段で、その深さより浅いセルが上下左右でつながった塊のうち、
 * 格子の西端と北端の両方に接するものを東シナ海の大陸棚とする(段ごとにちょうど 1 つ)。その塊のうち、
 * 塊の中の水深 50 m より浅いセル(大正島を含む尖閣諸島のまわり)から R km 以内のセルだけを残し、
 * ほかはその段より深い側として扱ってから等値線を作る。陸地に見えた北西の端の段を外し、
 * 尖閣諸島が立つ大陸棚の面はそのまわりだけ残すため(2026-12 の PR 3 の決めごと 5)。
 *
 * 境界の無い陸: 標高が 0 m を超えるセルのうち、市町村の島(okinawa-municipalities.geojson)のどの辺からも
 * LAND_AWAY_KM より離れたものを、10 km でまとめる。与論島・沖永良部島(鹿児島県)と大正島のちょうど 3 群のはず。
 * 島の近くの陸のセルは、粗い格子が海岸からはみ出した分か、境界データに無い小島なので外す。
 */
import fs from "node:fs";
import path from "node:path";
import { contours } from "d3-contour";

const dir = process.argv[2];
const R_KM = Number(process.argv[3] ?? 30);
if (!dir)
  throw new Error(
    "引数に band0.ascii〜band3.ascii を置いたディレクトリを指定してください"
  );
if (!(R_KM > 0))
  throw new Error(`R は正の km で指定してください: ${process.argv[3]}`);

/** 段(水深 m)。外の段ほど深い。描く側はこの一覧の長さで段の色と厚みを作る */
const DEPTHS = [4000, 2000, 1000, 200, 50];
/** 東シナ海の大陸棚を切り抜く段 */
const SHELF_DEPTHS = [1000, 200];
/** 大陸棚の中で残すまわりの目印にする浅さ(m)。DEPTHS の最も浅い段と同じ */
const KEEP_NEAR = 50;
/** 境界の無い陸として残すのは、市町村の島からこれより離れた陸のセル(km) */
const LAND_AWAY_KM = 10;

// ---- 格子を読む ----
const rows = [];
let lats = [];
let lons = null;
for (let i = 0; i < 4; i++) {
  const text = fs.readFileSync(path.join(dir, `band${i}.ascii`), "utf8");
  if (!text.includes("GEBCO_2026.nc") || !text.includes("Int16 elevation[")) {
    throw new Error(
      `band${i}.ascii は GEBCO_2026 の elevation の ASCII ではありません`
    );
  }
  const lines = text
    .split("---------------------------------------------")[1]
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  for (const l of lines) {
    if (/^\[\d+\]/.test(l))
      rows.push(
        l
          .replace(/^\[\d+\],\s*/, "")
          .split(",")
          .map(Number)
      );
  }
  const li = lines.findIndex((l) => l.startsWith("elevation.lat"));
  lats = lats.concat(lines[li + 1].split(",").map(Number));
  const lo = lines.findIndex((l) => l.startsWith("elevation.lon"));
  const bandLons = lines[lo + 1].split(",").map(Number);
  if (lons && bandLons.join() !== lons.join())
    throw new Error(`band${i} の経度が他の帯と違います`);
  lons = bandLons;
}
const ny = rows.length;
const nx = lons.length;
if (
  lats.length !== ny ||
  rows.some((r) => r.length !== nx || r.some((v) => !Number.isFinite(v)))
) {
  throw new Error(`格子の形が合いません: ${ny}×${nx}、緯度 ${lats.length}`);
}
// 緯度は南から北へ、経度は西から東へ、1 分角(1/60 度)の等間隔であること
const step = (xs) => (xs.at(-1) - xs[0]) / (xs.length - 1);
for (const [name, xs] of [
  ["緯度", lats],
  ["経度", lons],
]) {
  if (
    Math.abs(step(xs) - 1 / 60) > 1e-6 ||
    xs.some((x, k) => k > 0 && Math.abs(x - xs[k - 1] - 1 / 60) > 1e-6)
  ) {
    throw new Error(`${name}が 1 分角の等間隔で並んでいません`);
  }
}
if (
  Math.abs(lons[0] - 122.5) > 0.01 ||
  Math.abs(lons.at(-1) - 131.8) > 0.01 ||
  Math.abs(lats[0] - 23.5) > 0.01 ||
  Math.abs(lats.at(-1) - 27.5) > 0.01
) {
  throw new Error(
    `格子の範囲が違います: 経度 ${lons[0]}〜${lons.at(-1)}、緯度 ${lats[0]}〜${lats.at(-1)}`
  );
}
const base = new Float64Array(nx * ny);
for (let j = 0; j < ny; j++)
  for (let i = 0; i < nx; i++) base[j * nx + i] = rows[j][i];

const dLon = step(lons);
const dLat = step(lats);
/** d3-contour の座標(セルの角が整数)を経度・緯度にする */
const toLonLat = ([x, y]) => [
  lons[0] + (x - 0.5) * dLon,
  lats[0] + (y - 0.5) * dLat,
];
const cellLonLat = (s) => [lons[s % nx], lats[Math.floor(s / nx)]];
const km = ([lon1, lat1], [lon2, lat2]) => {
  const r = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) *
      Math.cos(lat2 * r) *
      Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(a));
};

/** 深さ t より浅いセルの、上下左右でつながった塊のうち、西端と北端の両方に接するもの */
function shelfComponents(t) {
  const label = new Int32Array(nx * ny).fill(-1);
  const found = [];
  for (let s = 0; s < nx * ny; s++) {
    if (label[s] >= 0 || !(base[s] >= -t)) continue;
    const cells = [s];
    label[s] = s;
    let west = false;
    let north = false;
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k];
      const i = c % nx;
      const j = Math.floor(c / nx);
      if (i === 0) west = true;
      if (j === ny - 1) north = true;
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
        const q = jj * nx + ii;
        if (label[q] < 0 && base[q] >= -t) {
          label[q] = s;
          cells.push(q);
        }
      }
    }
    if (west && north) found.push(cells);
  }
  return found;
}

/** 互いに 10 km 以内のセルを同じ群にまとめる */
function clusters(cells) {
  const groups = [];
  for (const c of cells) {
    const p = cellLonLat(c);
    const near = groups.filter((g) =>
      g.some((q) => km(p, cellLonLat(q)) <= 10)
    );
    const merged = [c, ...near.flat()];
    for (const g of near) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  return groups;
}

const values = Float64Array.from(base);
const trimmed = [];
for (const t of SHELF_DEPTHS) {
  const comps = shelfComponents(t);
  if (comps.length !== 1)
    throw new Error(
      `${t} m の段で、西端と北端の両方に接する塊が ${comps.length} 個あります(1 個のはず)`
    );
  const [comp] = comps;
  const keep = comp.filter((s) => base[s] >= -KEEP_NEAR);
  const groups = clusters(keep);
  // 魚釣島・久場島・大正島のまわりの 3 群(南小島・北小島は魚釣島の群に入る)
  if (groups.length !== 3) {
    throw new Error(
      `${t} m の大陸棚の中の、水深 ${KEEP_NEAR} m より浅い所の群が ${groups.length} 個あります(尖閣諸島の魚釣島・久場島・大正島のまわりの 3 個のはず)`
    );
  }
  const keepPts = keep.map(cellLonLat);
  let cut = 0;
  for (const s of comp) {
    const p = cellLonLat(s);
    if (keepPts.every((q) => km(p, q) > R_KM)) {
      // 書き戻すのは、この段の等値線のためだけ。深い段(1000 m)の切り抜きは浅い段(200 m)にも効く
      values[s] = Math.min(values[s], -t - 1);
      cut++;
    }
  }
  trimmed.push({ depth: t, cells: comp.length, cut });
}

// ---- 境界の無い陸 ----
const munis = JSON.parse(
  fs.readFileSync(
    path.resolve(process.cwd(), "src/data/geo/okinawa-municipalities.geojson"),
    "utf8"
  )
);
const muniPolys = munis.features.flatMap((f) =>
  f.geometry.type === "Polygon"
    ? [f.geometry.coordinates]
    : f.geometry.coordinates
);
const muniRings = muniPolys.map((p) => p[0]);
/** 点が輪の中にあるか(経度・緯度の平面で数える) */
const inRing = (p, ring) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (
      yi > p[1] !== yj > p[1] &&
      p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi
    )
      c = !c;
  }
  return c;
};
const inMuni = (p) =>
  muniPolys.some(
    ([outer, ...holes]) => inRing(p, outer) && !holes.some((h) => inRing(p, h))
  );
/** 点から線分までの距離(km。点の緯度で平面に近似する) */
const segKm = (p, a, b) => {
  const kx = Math.cos((p[1] * Math.PI) / 180) * 111.32;
  const ky = 110.57;
  const [px, py, ax, ay, bx, by] = [
    p[0] * kx,
    p[1] * ky,
    a[0] * kx,
    a[1] * ky,
    b[0] * kx,
    b[1] * ky,
  ];
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(
    0,
    Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))
  );
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
const landCells = [];
for (let s = 0; s < nx * ny; s++) {
  if (!(base[s] > 0)) continue;
  const p = cellLonLat(s);
  if (inMuni(p)) continue;
  const away = muniRings.every((ring) =>
    ring.every((a, k) => k === 0 || segKm(p, ring[k - 1], a) > LAND_AWAY_KM)
  );
  if (away) landCells.push(s);
}
const landGroups = clusters(landCells);
if (landGroups.length !== 3) {
  throw new Error(
    `市町村の島から ${LAND_AWAY_KM} km より離れた陸の群が ${landGroups.length} 個あります(与論島・沖永良部島・大正島の 3 個のはず)`
  );
}
const landMask = new Float64Array(nx * ny);
for (const s of landCells) landMask[s] = 1;

const round = (v) => Math.round(v * 1000) / 1000;
/** 前の点から 0.005 度(約 500 m)未満の点を落とす。輪は 4 点以上(閉じた点を含む)を残す */
const thin = (ring) => {
  const out = [];
  for (const p of ring) {
    const q = [round(p[0]), round(p[1])];
    const last = out.at(-1);
    if (!last || Math.hypot(last[0] - q[0], last[1] - q[1]) >= 0.005)
      out.push(q);
  }
  const first = out[0];
  const last = out.at(-1);
  if (first[0] !== last[0] || first[1] !== last[1]) out.push([...first]);
  return out.length >= 4 ? out : null;
};

const levels = contours()
  .size([nx, ny])
  .thresholds(DEPTHS.map((d) => -d))(values)
  .map((c, k) => ({
    depth: DEPTHS[k],
    polygons: c.coordinates
      .map((poly) =>
        poly.map((ring) => thin(ring.map(toLonLat))).filter(Boolean)
      )
      .filter((poly) => poly.length > 0 && poly[0] !== null),
  }));

// 切り抜いた後、1000 m と 200 m の段に、西端と北端の両方に接する多角形が残っていないこと
const eps = dLon;
for (const level of levels.filter((l) => SHELF_DEPTHS.includes(l.depth))) {
  const bad = level.polygons.filter((poly) => {
    const outer = poly[0];
    return (
      Math.min(...outer.map((p) => p[0])) <= lons[0] + eps &&
      Math.max(...outer.map((p) => p[1])) >= lats.at(-1) - eps
    );
  });
  if (bad.length)
    throw new Error(
      `${level.depth} m の段に、西端と北端の両方に接する多角形が ${bad.length} 個残っています`
    );
}

const land = contours()
  .size([nx, ny])
  .thresholds([0.5])(landMask)[0]
  .coordinates.map((poly) =>
    poly.map((ring) => thin(ring.map(toLonLat))).filter(Boolean)
  )
  .filter((poly) => poly.length > 0 && poly[0] !== null);

const out = {
  source:
    "GEBCO Compilation Group (2026) GEBCO 2026 Grid (doi:10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa)",
  grid: {
    variable: "ice_surface_elevation",
    lon: [round(lons[0]), round(lons.at(-1))],
    lat: [round(lats[0]), round(lats.at(-1))],
    stepArcMinutes: 1,
  },
  shelf: {
    depths: SHELF_DEPTHS,
    keepWithinKm: R_KM,
    keepNearShallowerThanM: KEEP_NEAR,
    trimmed,
  },
  levels,
  land: {
    awayFromMunicipalitiesKm: LAND_AWAY_KM,
    cells: landGroups.map((g) => g.length).sort((a, b) => b - a),
    polygons: land,
  },
};
const dest = path.resolve(
  process.cwd(),
  "src/data/geo/okinawa-bathymetry.json"
);
fs.writeFileSync(dest, `${JSON.stringify(out)}\n`);
console.log(
  JSON.stringify({
    size: fs.statSync(dest).size,
    trimmed,
    levels: levels.map((l) => ({
      depth: l.depth,
      polygons: l.polygons.length,
      points: l.polygons.flat(2).length,
    })),
    land: out.land.cells,
  })
);
