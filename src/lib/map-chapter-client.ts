/**
 * トップの地図の章のパネル(ADR 0010。MapChapter.astro)。指標・範囲・市町村の選択と、読み取り欄・表・凡例の出し分けを
 * 受け持つ。立体を描けるときは hero-client.ts が connectHero で描く側をつなぎ、選んだものを島の高さと色・カメラ・札に
 * 映す。立体を描けていない間(#hero-stage の data-stage が canvas でない間)は、地図の章が画面に入ったら stage の中に
 * 選んでいる指標の平面の地図(/maps/<key>.svg)を出す
 */
import type { Hero } from "./hero-map";
import { SIDE_QUERY, regionOf, type Region } from "./map-regions";
import { phrases } from "./phrase-breaks";
import {
  READOUT_HINT,
  readoutSummary,
  summaryPhrases,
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
  h.onPick((name) => select(name));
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
const summaryEl = chapter?.querySelector<HTMLElement>("[data-map-summary]");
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

/**
 * 要約の文を、文節ごとの組(中では折らない。global.css の .map-phrase)に分け、組の間にだけ折れ目を置いて組む。
 * 文頭の「指標名は、」は別の要素に置く(狭い画面では、すぐ上の押している指標のボタンと同じなので、読み上げだけに残す)。
 * MapChapter.astro のビルド時の組み方と同じ
 */
function summaryNodes(label: string, text: string, names: string[]): Node[] {
  const lead = `${label}は、`;
  const head = document.createElement("span");
  head.className = "map-readout-ind";
  head.textContent = text.startsWith(lead) ? lead : "";
  const rest = summaryPhrases(text.slice(head.textContent.length), names);
  return [
    head,
    ...rest.flatMap((s) => {
      const phrase = document.createElement("span");
      phrase.className = "map-phrase";
      // 組の中は文節ごとの箱(.map-sub)に分ける。組が 1 行に入りきらないときは、箱の間で折る(MapChapter.astro と同じ組み方)
      phrase.append(
        ...phrases(s).flatMap((p, i) => {
          const sub = document.createElement("span");
          sub.className = "map-sub";
          sub.textContent = p;
          return i ? [document.createElement("wbr"), sub] : [sub];
        })
      );
      return [document.createElement("wbr"), phrase];
    }),
  ];
}

function renderReadout() {
  if (!readout) return;
  const ind = entryOf(indKey);
  if (!ind) return;
  // 文が変わらなければ置き換えない(読み上げを繰り返さない)。同点の名前は範囲で変わる
  if (!picked) {
    const text = readoutSummary(ind, region);
    // 狭い画面で見せる文(読み取り欄と同じ文から、文頭の指標名を除いたもの)
    const nodes = summaryNodes(ind.label, text, Object.keys(ind.display));
    if (
      summaryEl &&
      summaryEl.textContent !==
        text.slice((nodes[0] as Node).textContent!.length)
    )
      summaryEl.replaceChildren(...nodes.slice(1));
    if (readout.textContent !== text + READOUT_HINT) {
      // 選び方の案内は別の要素に置く(狭い画面では読み上げだけに残す)
      const hint = document.createElement("span");
      hint.className = "map-readout-hint";
      hint.textContent = READOUT_HINT;
      readout.replaceChildren(
        ...summaryNodes(ind.label, text, Object.keys(ind.display)),
        hint
      );
    }
    return;
  }
  summaryEl?.replaceChildren();
  const name = document.createElement("b");
  name.textContent = picked;
  const value = document.createElement("span");
  value.className = "num map-readout-value";
  value.textContent = valueText(ind, picked);
  // 指標名は別の要素に置く(狭い画面では読み上げだけに残し、見せるのは下の時点を除いた名前)
  const label = document.createElement("span");
  label.className = "map-readout-ind";
  label.textContent = ` ${ind.label} `;
  // 狭い画面で値に小さく添える指標の名前(時点を除く。低い横長の画面の横幅 690px までは値の左、ほかは値の上)。読み上げは上の指標名で足りるので外す
  const cap = document.createElement("span");
  cap.className = "map-readout-cap";
  cap.setAttribute("aria-hidden", "true");
  cap.textContent =
    indButtons
      .find((b) => b.dataset.ind === indKey)
      ?.querySelector(".map-ind-name")
      ?.textContent?.trim() ?? ind.label;
  const parts: Node[] = [name, label, cap, value];
  // 市町村のページ(/area/<slug>/)だけをリンクにする。ページの中の JSON から読む値なので、形を確かめて組み直す
  const slug = /^\/area\/([a-z0-9-]+)\/$/.exec(hrefs[picked] ?? "")?.[1];
  if (slug) {
    const link = document.createElement("a");
    link.href = `/area/${encodeURIComponent(slug)}/`;
    link.className = "hit-area link-underline";
    // 狭い画面では、文字を読み上げだけに残し、矢印のボタンにする(選択欄と値と同じ 1 行に収める)
    const text = document.createElement("span");
    text.className = "map-readout-link-text";
    text.textContent = `${picked}のページへ`;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "map-readout-link-icon");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M6 3l5 5-5 5");
    svg.append(path);
    link.append(text, svg);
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
  revealIndButton(key);
}

/** 狭い画面で指標を横に送る列にしているとき、押している指標が列の中で見えるように列だけを送る */
function revealIndButton(key: string) {
  const on = indButtons.find((b) => b.dataset.ind === key);
  if (on) revealInRow(on, reduced() ? "instant" : "smooth");
}

/**
 * 指標のボタンが、横に送る列の見えている所(左は列の余白の内側、右は端の溶ける所(2rem。global.css の .map-inds)の手前)に
 * 収まるよう、列だけを送る
 */
function revealInRow(on: HTMLElement, behavior: ScrollBehavior) {
  const row = on.parentElement;
  if (!row || row.scrollWidth <= row.clientWidth) return;
  const r = on.getBoundingClientRect();
  const box = row.getBoundingClientRect();
  const pad = parseFloat(getComputedStyle(row).scrollPaddingLeft) || 0;
  const fade =
    2 * parseFloat(getComputedStyle(document.documentElement).fontSize);
  // 収まっていなければ、ボタンの左端を列の余白の内側にそろえる(列は横に送るとボタンの左端で止まる。右端に合わせて送ると、
  // 止まる所へ戻され、また溶ける所にかかる)
  if (r.left < box.left + pad - 0.5 || r.right > box.right - fade + 0.5)
    row.scrollBy({ left: r.left - box.left - pad, behavior });
}

function setRegion(r: Region) {
  region = r;
  for (const b of regionButtons)
    b.setAttribute("aria-pressed", String(b.dataset.region === r));
  renderReadout();
  hero?.setRegion(r);
}

/** 市町村を選ぶ(null で未選択に戻す)。その市町村の範囲へ移る(「全体」を見ているときはそのまま) */
function select(name: string | null) {
  picked = name;
  if (selectEl) selectEl.value = name ?? "";
  if (name && region !== "all") {
    const r = regionOf(name);
    if (r !== region) setRegion(r);
  }
  renderReadout();
  hero?.select(name);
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
    b.addEventListener("click", () => select(b.dataset.pick!));
  selectEl.addEventListener("change", () => select(selectEl.value || null));
  // パネルは貼り付いたまま中でスクロールする。Linux の WebKit は、Tab で移ったフォーカスをパネルの中で見える位置へ
  // 送らない(CI で、パネルの下端の外の要素にフォーカスが残った)。狭い画面では、パネルの中で貼り付く操作の帯の下に
  // 隠れることもある(ブラウザは帯を知らない)。見える範囲の外にあれば送る
  // (パネルだけを動かす。scrollIntoView はページも動かし、地図の章の進み具合が変わりうる)
  const dock = panel.querySelector<HTMLElement>("[data-map-dock]");
  // キーボードで移ったフォーカスだけを見る。Safari(WebKit)はマウスや指で押すとボタンではなくスクロールできる枠(表の
  // .map-table)にフォーカスを移すので、押したときに送ると、押している間にボタンが指の下から動いて押せなくなる
  const reveal = (el: Element) => {
    // 表の枠(.map-table)も中でスクロールする。Linux の WebKit は、Tab で移ったフォーカスを枠の中で見える位置へ送らない
    // ことがある(CI で、枠の下端の外のリンクや、貼り付いた列見出しの下のリンクにフォーカスが残った)ので、先に枠の中を送る
    const box = el.closest<HTMLElement>(".map-table");
    if (box && box !== el) {
      const b = box.getBoundingClientRect();
      const q = el.getBoundingClientRect();
      const head = box.querySelector("thead")?.getBoundingClientRect();
      const boxTop = head ? Math.max(b.top, head.bottom) : b.top;
      if (q.top < boxTop) box.scrollTop += Math.floor(q.top - boxTop);
      else if (q.bottom > b.bottom)
        box.scrollTop += Math.ceil(q.bottom - b.bottom);
    }
    const r = el.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    const top =
      dock && !dock.contains(el) && getComputedStyle(dock).position === "sticky"
        ? Math.max(p.top, dock.getBoundingClientRect().bottom)
        : p.top;
    // パネルの下端は、端数で画面の下端を 1px 未満越えることがある(CI の Linux の WebKit)ので、見える下端は低い方
    const bottom = Math.min(p.bottom, innerHeight);
    // 見える範囲より高い要素(表の枠)は上端をそろえる(下端に合わせると上端が帯の下に入る)
    if (r.top < top || r.bottom - r.top > bottom - top)
      panel.scrollTop += Math.floor(r.top - top);
    else if (r.bottom > bottom) panel.scrollTop += Math.ceil(r.bottom - bottom);
  };
  // 押した要素(またはそれを含む枠)へのフォーカスは送らない。それ以外(キーボードと、スクリプトが動かしたフォーカス)は送る。
  // スクリプトの focus() は、マウスで操作した後だと :focus-visible に当たらないので、:focus-visible では分けない
  let pressed: { node: Node; at: number } | null = null;
  panel.addEventListener(
    "pointerdown",
    (e) => {
      pressed = { node: e.target as Node, at: performance.now() };
    },
    { capture: true }
  );
  panel.addEventListener("focusin", (e) => {
    const el = e.target as Element;
    const byPress =
      pressed !== null &&
      performance.now() - pressed.at < 1000 &&
      el.contains(pressed.node);
    if (byPress && !el.matches(":focus-visible")) return;
    // 横に送る指標の列の中では、列も送る(ブラウザは右端の溶ける所に残すことがある)
    if (indButtons.includes(el as HTMLButtonElement))
      revealInRow(el as HTMLElement, "instant");
    reveal(el);
    // ブラウザが focusin の後に自分で送る(macOS の WebKit)ときは、その後にもう一度見る
    requestAnimationFrame(() => {
      if (document.activeElement !== el) return;
      if (indButtons.includes(el as HTMLButtonElement))
        revealInRow(el as HTMLElement, "instant");
      reveal(el);
    });
  });
  // ブラウザ自身がフォーカスした要素を見える位置へ送るとき(macOS の WebKit は focusin の後に送る)も帯の下に入れない
  // よう、帯の高さをパネルの scroll-padding に渡す(CSS の --map-dock-h)
  // 帯の下に読む所(パネルの見える高さの 4 分の 1、64px 以上)が残らない低い画面では、帯を貼り付けずに流す
  // (大きな文字や横向きの低い画面で、凡例・注記・表に届かなくなるため)
  const fitDock = () => {
    if (!dock) return;
    dock.removeAttribute("data-static");
    // 値の字が値の枠の列に入らないとき(「データなし」など、長い値と狭い列)は、値を省かずに枠を選択欄の下の段へ送る
    // (global.css の @container と同じ並び。@container は帯の幅だけで決めるので、値の長さはここで見る。低い横長の画面の
    // 横幅 690px までは、global.css が値によらず枠をいつも下の段に置く)
    dock.removeAttribute("data-stack");
    const value = dock.querySelector<HTMLElement>(".map-readout-value");
    if (value && value.scrollWidth > value.clientWidth + 0.5)
      dock.setAttribute("data-stack", "");
    if (getComputedStyle(dock).position !== "sticky") {
      panel.style.setProperty("--map-dock-h", "0px");
      return;
    }
    // パネルの見える高さ(画面の中の位置ではなく大きさで見る。地図の章に着く前は、パネルが画面の外にある)。
    // パネルは 16rem より低くならないので、低い画面ではヘッダーの下の高さが先に尽きる
    const seen = Math.min(
      panel.clientHeight,
      innerHeight - (header?.offsetHeight ?? 0)
    );
    const room = seen - dock.offsetHeight;
    const low = room < Math.max(64, seen / 4);
    if (low) dock.setAttribute("data-static", "");
    panel.style.setProperty("--map-dock-h", `${low ? 0 : dock.offsetHeight}px`);
  };
  if (dock) {
    const ro = new ResizeObserver(fitDock);
    ro.observe(dock);
    ro.observe(panel);
    // 値が変わっても帯の大きさが変わらないことがある(列の幅は同じで、字だけが長くなる)ので、中身の変化でも見直す
    if (readout)
      new MutationObserver(fitDock).observe(readout, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    // 書体が後から届くと、帯の大きさを変えずに値の字の幅だけが変わることがある(太字の和文は使う時に読み込む)ので、そのときも見直す
    document.fonts.addEventListener("loadingdone", fitDock);
  }
  // 横に送る指標の列が先頭にあるとき、列の右端に、途中で切れた指標が来るようにする(続きがあると分かる)。ボタンの左右の
  // 余白を 1px ずつ足して、右端の溶ける所(2rem)より左に 24px 以上見え、右端の外に 8px 以上出る指標がある幅を探す(8px までで
  // 見つからない幅もある)。押して列を送った後は、右端の指標が溶ける所の中にしか出ないことがある
  const indRow = indButtons[0]?.parentElement;
  const fitInds = () => {
    if (!indRow) return;
    indRow.style.removeProperty("--ind-pad");
    if (indRow.scrollWidth <= indRow.clientWidth) return;
    const w = indRow.clientWidth;
    const cut = () => {
      const base = indRow.getBoundingClientRect().left - indRow.scrollLeft;
      return indButtons.some((b) => {
        const r = b.getBoundingClientRect();
        return r.left - base <= w - 56 && r.right - base >= w + 8;
      });
    };
    for (let pad = 0; pad <= 8; pad++) {
      indRow.style.setProperty("--ind-pad", `${pad}px`);
      if (cut()) return;
    }
    indRow.style.removeProperty("--ind-pad");
  };
  if (indRow) {
    let lastW = -1;
    new ResizeObserver(() => {
      if (indRow.clientWidth === lastW) return;
      lastW = indRow.clientWidth;
      fitInds();
    }).observe(indRow);
    void document.fonts.ready.then(fitInds);
  }
  // スクリプトが届く前に選択欄を変えていたら、その値を使う
  if (selectEl.value) select(selectEl.value);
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
