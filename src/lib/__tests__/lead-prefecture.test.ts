/**
 * 都道府県別データセットの自動のリード文(lead.ts の prefectureLead)のうち、
 * 「収録した…すべてで全国平均を下回っています」の数え方と、言わない条件のテスト。
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatasetMeta } from "../../../data/schema/dataset-meta";
import { PREFECTURES } from "../../../scripts/lib/prefectures";
import { generateLead } from "../lead";

/** 沖縄県だけ okinawa、ほかの県は 90 と 110 を交互に並べた表のリード文 */
function lead(
  columns: string[],
  {
    okinawa = columns.map(() => "80"),
    national = columns.map(() => "100"),
  }: { okinawa?: string[]; national?: string[] } = {}
): string {
  const meta = {
    spatial: { level: "都道府県" },
    map: { column: columns[0] },
    files: [
      {
        format: "csv",
        columns: [
          { name: "都道府県", type: "string" },
          ...columns.map((name) => ({ name, type: "number", unit: "%" })),
        ],
      },
    ],
  } as unknown as DatasetMeta;
  const rows = PREFECTURES.map((name, i) => [
    name,
    ...(name === "沖縄県"
      ? okinawa
      : columns.map(() => (i % 2 ? "90" : "110"))),
  ]);
  const text = generateLead(
    meta,
    ["都道府県", ...columns],
    [["全国", ...national], ...rows]
  );
  assert.ok(text !== null && text.startsWith(`沖縄県の${columns[0]}は`));
  return text;
}

test("年度の列は、指標や項目ではなく年度分で数える", () => {
  const fiscal = ["平成30年度", "令和元年度", "令和2年度"];
  assert.match(
    lead(fiscal),
    /収録した3年度分すべてで全国平均を下回っています。$/
  );
  assert.match(
    lead(["平成３０年度", "２０２０年度"]),
    /収録した2年度分すべてで/
  );
  assert.match(lead(["2020年", "2025年"]), /収録した2年分すべてで/);
});

test("年度でない列は、指標と言わず項目で数える", () => {
  const text = lead(["週全体_総数", "週全体_男", "週全体_女"], {
    okinawa: ["105", "106", "107"],
  });
  assert.match(text, /収録した3項目すべてで全国平均を上回っています。$/);
  assert.doesNotMatch(text, /指標/);
});

test("年月らしい列が混ざる・読めない書き方のときは、数えない", () => {
  for (const columns of [
    ["令和5年度", "割合"],
    ["令和4年度", "2025年"],
    ["令和4年度_男", "令和4年度_女"],
    ["2024", "2025"],
    ["R6", "R7"],
    ["令和7年3月", "令和8年3月"],
  ]) {
    assert.doesNotMatch(lead(columns), /収録した/, columns.join("・"));
  }
});

test("全国の行が合計の列(都道府県の最大より大きい)があれば、平均と比べる文を出さない", () => {
  assert.doesNotMatch(
    lead(["医師数", "人口10万対医師数"], { national: ["4700", "100"] }),
    /収録した/
  );
});

test("空欄や、上回る列と下回る列の両方があれば、すべてとは言わない", () => {
  const columns = ["割合A", "割合B"];
  assert.doesNotMatch(lead(columns, { okinawa: ["80", ""] }), /収録した/);
  assert.doesNotMatch(lead(columns, { national: ["100", ""] }), /収録した/);
  assert.doesNotMatch(lead(columns, { okinawa: ["80", "105"] }), /収録した/);
  assert.doesNotMatch(lead(columns, { okinawa: ["80", "100"] }), /収録した/);
  assert.doesNotMatch(lead(["割合A"]), /収録した/);
});
