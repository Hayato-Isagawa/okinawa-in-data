/**
 * トップの地図の章のパネル(ADR 0010。MapChapter.astro)。指標・範囲・市町村の選択と、読み取り欄・表・凡例の出し分けを
 * 受け持つ。立体を描けるときは hero-client.ts が connectHero で描く側をつなぎ、選んだものを島の高さと色・カメラ・札に
 * 映す。立体を描けていない間(#hero-stage の data-stage が canvas でない間)は、地図の章が画面に入ったら stage の中に
 * 選んでいる指標の平面の地図(/maps/<key>.svg)を出す
 */
import type { Hero } from "./hero-map";
import { SIDE_QUERY, regionOf, type Region } from "./map-regions";
import {
  READOUT_HINT,
  readoutSummary,
  valueText,
  type ReadoutIndicator,
} from "./map-chapter-text";

type Entry = ReadoutIndicator & { key: string };

const chapter = document.getElementById("map-chapter");
const stage = document.getElementById("hero-stage");
const readJson = <T>(id: string, fallback: T): T => {
  const text = document.getElementById(id)?.textContent;
  return text ? (JSON.parse(text) as T) : fallback;
};
const registry = readJson<Entry[]>("map-registry", []);
const hrefs = readJson<Record<string, string>>("map-hrefs", {});
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

let hero: Hero | null = null;
let indKey = registry[0]?.key ?? "";
let region: Region = "main";
let picked: string | null = null;

/** 描く側をつなぐ(立体を描けるときだけ hero-client.ts が呼ぶ)。いまの選択を渡し、島を押して選べるようにする */
export function connectHero(h: Hero) {
  hero = h;
  h.setIndicator(indKey);
  h.setRegion(region);
  h.select(picked);
  h.onPick((name) => select(name, "map"));
}

// ヘッダーの高さ(stage とパネルの貼り付く位置)。文字の大きさの設定で変わるので測って置く(CSS には既定の大きさの値がある)
const header = document.querySelector<HTMLElement>("body > header");
if (header) {
  new ResizeObserver(() => {
    document.documentElement.style.setProperty(
      "--header-h",
      `${header.getBoundingClientRect().height}px`
    );
  }).observe(header);
}

const panel = chapter?.querySelector<HTMLElement>("[data-map-panel]");
const readout = chapter?.querySelector<HTMLElement>("[data-map-readout]");
const selectEl = document.getElementById(
  "map-select"
) as HTMLSelectElement | null;
const regionButtons = [
  ...(chapter?.querySelectorAll<HTMLButtonElement>("[data-region]") ?? []),
];
const indButtons = [
  ...(chapter?.querySelectorAll<HTMLButtonElement>("[data-ind]") ?? []),
];
const pickButtons = [
  ...(chapter?.querySelectorAll<HTMLButtonElement>("[data-pick]") ?? []),
];
const sideMq = matchMedia(SIDE_QUERY);

const entryOf = (key: string) => registry.find((e) => e.key === key);

function renderReadout() {
  if (!readout) return;
  const ind = entryOf(indKey);
  if (!ind) return;
  // 文が変わらなければ置き換えない(読み上げを繰り返さない)。同点の名前は範囲で変わる
  if (!picked) {
    const text = readoutSummary(ind, region) + READOUT_HINT;
    if (readout.textContent !== text) readout.textContent = text;
    return;
  }
  const name = document.createElement("b");
  name.textContent = picked;
  const value = document.createElement("span");
  value.className = "num map-readout-value";
  value.textContent = valueText(ind, picked);
  const parts: Node[] = [
    name,
    document.createTextNode(` ${ind.label} `),
    value,
  ];
  // 市町村のページ(/area/<slug>/)だけをリンクにする。ページの中の JSON から読む値なので、形を確かめて組み直す
  const slug = /^\/area\/([a-z0-9-]+)\/$/.exec(hrefs[picked] ?? "")?.[1];
  if (slug) {
    const link = document.createElement("a");
    link.href = `/area/${encodeURIComponent(slug)}/`;
    link.className = "hit-area link-underline";
    link.textContent = `${picked}のページへ`;
    const p = document.createElement("span");
    p.className = "map-readout-link target-row";
    p.append(link);
    parts.push(p);
  }
  if (readout.textContent !== parts.map((n) => n.textContent).join(""))
    readout.replaceChildren(...parts);
}

function showIndicator(key: string) {
  if (!entryOf(key)) return;
  indKey = key;
  for (const b of indButtons)
    b.setAttribute("aria-pressed", String(b.dataset.ind === key));
  for (const block of chapter?.querySelectorAll<HTMLElement>(
    "[data-map-ind]"
  ) ?? [])
    block.classList.toggle("map-off", block.dataset.mapInd !== key);
  renderReadout();
  hero?.setIndicator(key);
  void updateFlat();
}

function setRegion(r: Region) {
  region = r;
  for (const b of regionButtons)
    b.setAttribute("aria-pressed", String(b.dataset.region === r));
  renderReadout();
  hero?.setRegion(r);
}

/**
 * 市町村を選ぶ(null で未選択に戻す)。その市町村の範囲へ移る(「全体」を見ているときはそのまま)。
 * 狭い画面では、選択欄から選んだときだけ、選んだ値を示す読み取り欄が画面に収まるようにスクロールする(収まる範囲で、
 * パネルを下げて地図を見せる)
 */
function select(name: string | null, from: "select" | "table" | "map") {
  picked = name;
  if (selectEl) selectEl.value = name ?? "";
  if (name && region !== "all") {
    const r = regionOf(name);
    if (r !== region) setRegion(r);
  }
  renderReadout();
  hero?.select(name);
  if (from === "select" && name && !sideMq.matches && panel && readout) {
    // 読み取り欄(選択欄のすぐ下。選ぶと伸びる)が画面の下端から 16px 内に収まっていなければ、収まるまで進める。収まって
    // いれば、パネルの上端を stage の 56% の位置へ戻す量と、読み取り欄が収まったまま戻せる量の、小さい方だけ戻す
    const top =
      parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--header-h"
        )
      ) || 0;
    const stageH = stage?.clientHeight ?? innerHeight;
    const want = top + stageH * 0.56 - panel.getBoundingClientRect().top;
    const room = innerHeight - 16 - readout.getBoundingClientRect().bottom;
    const up = room < 0 ? room : Math.max(0, Math.min(want, room));
    if (up) scrollBy({ top: -up, behavior: reduced() ? "instant" : "smooth" });
  }
}

// 「全体」は広い画面だけ。「全体」を選んだまま狭くなったら本島へ移す。「全体」にフォーカスがあったら、(移った後の)押している
// 範囲のボタンへ移す(Chromium では幅の変化を受けた時点でフォーカスがもう外れているので、隠れたことで外れたかを blur の時点で
// 見て覚えておく)
const allButton = regionButtons.find((b) => b.dataset.region === "all");
let allFocused = false;
allButton?.addEventListener("focus", () => {
  allFocused = true;
});
allButton?.addEventListener("blur", () => {
  if (allButton.checkVisibility()) allFocused = false;
});
sideMq.addEventListener("change", () => {
  if (sideMq.matches) return;
  if (region === "all") setRegion("main");
  if (allFocused)
    regionButtons
      .find((b) => b.dataset.region === region)
      ?.focus({ preventScroll: true });
  allFocused = false;
});

// 立体を描けていない間の、stage の中の平面の地図
const flatCache = new Map<string, string>();
let flatBox: HTMLElement | null = null;
let chapterInView = false;
let flatLatest = 0;
const FLAT_NOTE = "平面の地図には尖閣諸島と沖大東島を描いていません。";
async function updateFlat() {
  if (!stage) return;
  const on = chapterInView && stage.dataset.stage !== "canvas";
  stage.dataset.flat = String(on);
  if (!on) return;
  if (!flatBox) {
    flatBox = document.createElement("div");
    flatBox.className = "map-flat";
    flatBox.dataset.ground = "page";
    flatBox.inert = true;
    const figure = document.createElement("div");
    figure.className = "map-figure";
    const note = document.createElement("p");
    note.className = "map-flat-note";
    note.textContent = FLAT_NOTE;
    flatBox.append(figure, note);
    stage.append(flatBox);
  }
  const key = indKey;
  const id = ++flatLatest;
  const figure = flatBox.firstElementChild as HTMLElement;
  const note = flatBox.lastElementChild as HTMLElement;
  if (!flatCache.has(key)) {
    try {
      const res = await fetch(`/maps/${key}.svg`, {
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      flatCache.set(key, await res.text());
    } catch (e) {
      // 取れなければ地図を出さない(前の指標の地図も残さない)。値と出典はパネルの表にある
      console.warn(e);
      if (id !== flatLatest) return;
      figure.replaceChildren();
      delete figure.dataset.key;
      note.textContent =
        "平面の地図を読み込めませんでした。値はパネルの表で見られます。";
      return;
    }
  }
  if (id !== flatLatest) return;
  // 同じ配信元のビルド時の SVG(src/pages/maps/[key].svg.ts)。平面の地図の章(MapExplorer)と同じく innerHTML で入れる
  figure.innerHTML = flatCache.get(key)!;
  figure.dataset.key = key;
  note.textContent = FLAT_NOTE;
}

/** `#map-<key>-values` の指標を選び、表を開く。開いた表を返す */
function openHash(hash: string) {
  const m = /^#map-(.+)-values$/.exec(hash);
  let key: string | null = null;
  try {
    key = m ? decodeURIComponent(m[1]) : null;
  } catch {
    // 壊れた % の並び(URIError)。このモジュールの読み込みごと落ちると立体も止まるので、指標の無い # と同じに扱う
  }
  if (!key || !entryOf(key)) return null;
  showIndicator(key);
  const table = document.getElementById(`map-${key}-values`);
  const details = table?.closest("details");
  if (!table || !details) return null;
  details.open = true;
  return table;
}

/** `#map-<key>-values` で着いたら、その指標を選び、表を開いて見せる */
function followHash() {
  openHash(location.hash)?.scrollIntoView({
    block: "start",
    behavior: reduced() ? "instant" : "smooth",
  });
}

if (chapter && stage && panel && readout && selectEl && registry.length) {
  for (const b of [...regionButtons, ...indButtons, ...pickButtons])
    b.disabled = false;
  for (const b of regionButtons)
    b.addEventListener("click", () => setRegion(b.dataset.region as Region));
  for (const b of indButtons)
    b.addEventListener("click", () => showIndicator(b.dataset.ind!));
  for (const b of pickButtons)
    b.addEventListener("click", () => select(b.dataset.pick!, "table"));
  selectEl.addEventListener("change", () =>
    select(selectEl.value || null, "select")
  );
  // 広い画面のパネルは貼り付いたまま中でスクロールする。Linux の WebKit は、Tab で移ったフォーカスを
  // パネルの中で見える位置へ送らない(CI で、パネルの下端の外の要素にフォーカスが残った)ので、外にあれば送る
  // (パネルだけを動かす。scrollIntoView はページも動かし、地図の章の進み具合が変わりうる)
  panel.addEventListener("focusin", (e) => {
    const r = (e.target as Element).getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    // パネルの下端は、端数で画面の下端を 1px 未満越えることがある(CI の Linux の WebKit)ので、見える下端は低い方
    const bottom = Math.min(p.bottom, innerHeight);
    if (r.top < p.top) panel.scrollTop -= Math.ceil(p.top - r.top);
    else if (r.bottom > bottom) panel.scrollTop += Math.ceil(r.bottom - bottom);
  });
  // スクリプトが届く前に選択欄を変えていたら、その値を使う
  if (selectEl.value) select(selectEl.value, "map");
  // 地図の章が画面に入った(進み具合が 0 を超えた)ら。上端が画面の下端に接しただけでは交差に数えないよう、下を 1px 縮める
  new IntersectionObserver(
    ([e]) => {
      chapterInView = e.isIntersecting;
      void updateFlat();
    },
    { rootMargin: "0px 0px -1px 0px" }
  ).observe(chapter);
  new MutationObserver(() => void updateFlat()).observe(stage, {
    attributes: true,
    attributeFilter: ["data-stage"],
  });
  addEventListener("hashchange", followHash);
  // 着いた後に別の指標へ替えてから同じリンクを押すと、# が変わらず hashchange が来ない。リンク本来の移動(表へのスクロールと、
  // フォーカスの移動の起点)はブラウザに任せ、その前に指標と表をその # のものにしておく。修飾キーつき(新しいタブなど)は触らない
  document.addEventListener("click", (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
      return;
    const a = (e.target as Element | null)?.closest<HTMLAnchorElement>(
      'a[href^="#map-"]'
    );
    if (a && a.hash === location.hash) openHash(a.hash);
  });
  followHash();
}
