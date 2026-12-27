/**
 * データセットのページの冒頭の文(lead.ts)のうち、市町村別のデータの文のテスト。
 * 同じ値の市町村が半分を超えるときだけその値を書くことと、市町村数に値の無い市町村を
 * 数えないことを確かめる。実在のデータの更新で落ちないよう、meta と値はここに置く
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatasetMeta } from "../../../data/schema/dataset-meta";
import { getAreas } from "../areas";
import { generateLead } from "../lead";

const TAIL = "県全体の一つの数字では見えない、県内の違いが分かります。";
const names = getAreas().map((a) => a.name);

/** 先頭の市町村から順に cells の値を持つデータの文 */
function lead(cells: string[], type = "number"): string | null {
  const unit = type === "number" ? "%" : undefined;
  const meta = {
    id: "sample",
    spatial: { level: "市町村", area: "沖縄県" },
    map: { column: "率" },
    files: [{ format: "csv", columns: [{ name: "率", type, unit }] }],
  } as unknown as DatasetMeta;
  // 県の行は、市町村数にも値の集計にも入らない
  const rows = [["沖縄県", "99.00"], ...cells.map((c, i) => [names[i], c])];
  return generateLead(meta, ["市町村", "率"], rows);
}

test("同じ値がちょうど半分なら、その値を書かない", () => {
  assert.equal(
    lead(["0.00", "0.00", "0.10", "0.20"]),
    `4市町村の率は0.00%から0.20%まで幅があります。${TAIL}`
  );
});

test("同じ値が半分を超えれば、その値と市町村数を書く", () => {
  assert.equal(
    lead(["0.00", "0.00", "0.00", "0.10", "0.20"]),
    `5市町村の率は0.00%から0.20%まで幅があり、半分以上の3市町村が0.00%です。${TAIL}`
  );
});

test("値の無い市町村は、市町村数にも半分の判定にも数えない", () => {
  // 値のある 5 市町村の 3 つ。空欄も数えると 6 の半分ちょうどになり、書かなくなる
  assert.equal(
    lead(["0.00", "0.00", "0.00", "0.10", "0.20", ""]),
    `5市町村の率は0.00%から0.20%まで幅があり、半分以上の3市町村が0.00%です。${TAIL}`
  );
});

test("値がどこにも無ければ、文を出さない", () => {
  assert.equal(lead(["", ""]), null);
});

test("階級の列は、半分に届かなくても最も多い階級を書き、同数なら全部挙げる", () => {
  assert.equal(
    lead(["10%未満", "20%未満", "20%未満", "30%未満", ""], "string"),
    `4市町村は「10%未満」から「30%未満」までの階級に分かれ、最も多いのは「20%未満」(2市町村)です。${TAIL}`
  );
  assert.equal(
    lead(["10%未満", "10%未満", "20%未満", "20%未満"], "string"),
    `4市町村は「10%未満」から「20%未満」までの階級に分かれ、最も多いのは「10%未満」と「20%未満」(それぞれ2市町村)です。${TAIL}`
  );
});
