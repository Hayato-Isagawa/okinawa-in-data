/** 立体地図のページ(/explore/)の操作(ADR 0009)。
 * 指標の切替と市町村の選択は WebGL に依らず動く(表・出典・読み取り欄は HTML)。
 * 地図の描画は explore-map.ts。値を画面に出すときは textContent だけを使う */
import { createMap, EMPHASIS } from "./explore-map";
import type { ExploreScene } from "./explore-scene";

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const all = <T extends HTMLElement>(sel: string) => [
  ...document.querySelectorAll<T>(sel),
];

const readout = $("explore-readout");
const select = $<HTMLSelectElement>("explore-indicator");
const data = JSON.parse($("explore-scene").textContent!) as ExploreScene;

const state = {
  indicator: data.indicators[0],
  selected: null as string | null,
};

const label = (name: string) =>
  state.indicator.display[name] === undefined
    ? `${name}: データなし`
    : `${name}: ${state.indicator.display[name]}${state.indicator.unit}`;

function choose(name: string | null) {
  state.selected = name;
  for (const b of all<HTMLButtonElement>("[data-explore-pick]")) {
    b.setAttribute("aria-pressed", String(b.dataset.explorePick === name));
  }
  readout.textContent = name
    ? // 柱が立たない値(欠損と 0)と、地図が無いときは、強調の注記を付けない
      !(state.indicator.values[name] > 0) || !map
      ? label(name)
      : `${label(name)}(傾けると、この柱だけ ${EMPHASIS} 倍の高さになります)`
    : "市町村を選ぶと値が出ます。";
  map?.update();
}

function setIndicator(key: string) {
  state.indicator =
    data.indicators.find((i) => i.key === key) ?? data.indicators[0];
  for (const panel of all("[data-explore-panel]")) {
    panel.classList.toggle(
      "explore-off",
      panel.dataset.explorePanel !== state.indicator.key
    );
  }
  choose(state.selected);
}

const map = createMap({
  data,
  state,
  label,
  choose,
  stage: $("explore-stage"),
  canvas: $<HTMLCanvasElement>("explore-canvas"),
  tip: $("explore-tip"),
});
// WebGL が使えないときは、枠の中に代替の説明を出す(表と読み取り欄はそのまま使える)。
// 枠も操作の列も場所は残す: 消すと、下の内容が上へ動く
$("explore-fallback").hidden = !!map;
if (!map) {
  $("explore-map").classList.add("explore-nomap");
  $("explore-canvas").hidden = true;
  // 地図を前提にした文は見えなくし(場所は残す)、表のボタンは「値を読む」ためのものとして出す
  for (const el of all("[data-explore-webgl]"))
    el.classList.add("explore-blank");
  for (const b of all<HTMLButtonElement>("[data-explore-pick]")) {
    b.textContent = "値を読む";
    b.setAttribute("aria-label", `${b.dataset.explorePick}の値を読む`);
  }
}

select.addEventListener("change", () => setIndicator(select.value));
for (const button of all<HTMLButtonElement>("[data-explore-pick]")) {
  button.addEventListener("click", () =>
    choose(
      button.getAttribute("aria-pressed") === "true"
        ? null
        : button.dataset.explorePick!
    )
  );
}
// 「戻る」で開き直したとき、ブラウザが復元した選択欄の値に合わせる
setIndicator(select.value);
// ボタンは押せない状態で配り、動くようになってから押せるようにする(スクリプトが届くまで、
// 押しても何も起きないボタンを「押せる」と伝えない)。地図が無いときは、地図の操作は押せないまま残す
for (const button of all<HTMLButtonElement>(
  map ? "[data-explore-pick], .explore-seg button" : "[data-explore-pick]"
)) {
  button.disabled = false;
}
