/**
 * phrase-breaks.ts のテスト。和文を文節の切れ目でだけ折るため、ビルドした HTML の文字に折れ目(wbr)を入れる。
 * 折れ目が語の中に入ると「10.07ポ/イント」のように割れ、入らないと keep-all の組み方では行が折れなくなる。
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { addPhraseBreaks, phrases } from "../phrase-breaks";
import { summaryPhrases } from "../map-chapter-text";

test("ひらがなの後に漢字が続く所で切る", () => {
  assert.deepEqual(phrases("まずは教育と子どもの貧困から。"), [
    "まずは",
    "教育と",
    "子どもの",
    "貧困から。",
  ]);
});

test("漢字・カタカナの続き、数字と単位、日付は切らない。読点と句点の後で切る", () => {
  assert.deepEqual(
    phrases("令和4年度の、全国平均との差。平成30年度は10.07ポイントでした。"),
    [
      "令和4年度の、",
      "全国平均との",
      "差。",
      "平成30年度は",
      "10.07ポイントでした。",
    ]
  );
  assert.deepEqual(phrases("都道府県別平均正答率"), ["都道府県別平均正答率"]);
  assert.deepEqual(phrases("2026-08-03"), ["2026-08-03"]);
});

test("漢字にはさまれた 1 字の送り仮名では切らず、1 字の助詞と語の終わりの送り仮名では切る", () => {
  assert.deepEqual(phrases("データの作り方も、公開しています"), [
    "データの",
    "作り方も、",
    "公開しています",
  ]);
  assert.deepEqual(phrases("色の塗り分けと引上げ額"), [
    "色の",
    "塗り分けと",
    "引上げ額",
  ]);
  assert.deepEqual(phrases("教育と子ども、沖縄の市町村は必ず全て高い値"), [
    "教育と",
    "子ども、",
    "沖縄の",
    "市町村は",
    "必ず",
    "全て",
    "高い",
    "値",
  ]);
});

test("行の頭に置かない字(閉じ括弧・句読点・長音・小書きの仮名)の前では切らない", () => {
  assert.deepEqual(phrases("明記しています。"), ["明記しています。"]);
  assert.deepEqual(phrases("(令和7年1月)の値を表で見る"), [
    "(令和7年1月)の",
    "値を",
    "表で",
    "見る",
  ]);
  assert.deepEqual(phrases("「いま」を、データで"), [
    "「いま」を、",
    "データで",
  ]);
});

test("HTML の文字にだけ折れ目を入れ、属性・script・style・svg・title・option の中には入れない", () => {
  const html =
    '<html><head><title>まずは教育と</title><style>p::after{content:"まずは教育と"}</style></head>' +
    '<body><p class="x" aria-label="まずは教育と">まずは<b>教育と</b>子どもの</p>' +
    '<script type="application/json">{"a":"まずは教育と"}</script>' +
    "<svg><text>まずは教育と</text></svg><select><option>まずは教育と</option></select><!-- まずは教育と --></body></html>";
  assert.equal(
    addPhraseBreaks(html),
    '<html><head><title>まずは教育と</title><style>p::after{content:"まずは教育と"}</style></head>' +
      '<body><p class="x" aria-label="まずは教育と">まずは<b>教育と</b>子どもの</p>' +
      '<script type="application/json">{"a":"まずは教育と"}</script>' +
      "<svg><text>まずは教育と</text></svg><select><option>まずは教育と</option></select><!-- まずは教育と --></body></html>"
  );
  assert.equal(
    addPhraseBreaks("<p>まずは教育と子どもの貧困から。</p>"),
    "<p>まずは<wbr>教育と<wbr>子どもの<wbr>貧困から。</p>"
  );
});

test("属性の値に > があっても、属性の中には折れ目を入れない", () => {
  assert.equal(
    addPhraseBreaks('<p title="a > まずは教育と">まずは教育と</p>'),
    '<p title="a > まずは教育と">まずは<wbr>教育と</p>'
  );
});

test("script と style の中のタグのような文字は数えず、閉じた後の文字には折れ目を入れる", () => {
  assert.equal(
    addPhraseBreaks(
      '<script>const s = "<svg><select>";</script><p>まずは教育と</p>'
    ),
    '<script>const s = "<svg><select>";</script><p>まずは<wbr>教育と</p>'
  );
});

test("漢字に挟まれた中黒では切らず、接頭の「ご」「お」は後の語に付け、開き括弧の前で切る", () => {
  assert.deepEqual(phrases("全国学力・学習状況調査"), [
    "全国学力・学習状況調査",
  ]);
  assert.deepEqual(phrases("必ず一次資料をご確認ください。"), [
    "必ず",
    "一次資料を",
    "ご確認ください。",
  ]);
  assert.deepEqual(phrases("厚生労働省「被保護者調査(令和6年度確定値)」の表"), [
    "厚生労働省",
    "「被保護者調査",
    "(令和6年度確定値)」の",
    "表",
  ]);
});

test("数字と、半角の空白をはさんだ後の単位を 1 つの組にする(タグの中と、タグ・文字参照・英文の語の前では組まない)", () => {
  assert.equal(
    addPhraseBreaks("<p>差が人口千人あたり 0.1 人未満で、全 130 行</p>"),
    '<p>差が<wbr>人口千人あたり <span class="nobr">0.1 人</span>未満で、<wbr>全 <span class="nobr">130 行</span></p>'
  );
  assert.equal(
    addPhraseBreaks('<p data-x="あ 1 人">1 <b>人</b>と 2 &amp;</p>'),
    '<p data-x="あ 1 人">1 <b>人</b>と 2 &amp;</p>'
  );
  assert.equal(
    addPhraseBreaks(
      "<p>水深 50 m より浅い所(GEBCO 2026 Grid、15 arc-second)</p>"
    ),
    '<p>水深 <span class="nobr">50 m</span> より<wbr>浅い<wbr>所<wbr>(GEBCO 2026 Grid、<wbr>15 arc-second)</p>'
  );
  // 「か月」は 2 字の単位(「12 か」で組んで「か|月」の間で折ると、単位の中で折れる)。空白の無い「1か月」も切らない
  assert.equal(
    addPhraseBreaks("<p>人員(12 か月分の合計)と、1か月平均の人員</p>"),
    '<p>人員<wbr>(<span class="nobr">12 か月</span>分の<wbr>合計)と、<wbr>1か月平均の<wbr>人員</p>'
  );
});

test("地図の章の最大と最小の文は、括弧の値の前と、市町村名と「ほか N 市町村」の中では切らない", () => {
  assert.deepEqual(
    summaryPhrases("最大が八重瀬町(19.6%)、最小がうるま市(6.5%)です。", [
      "八重瀬町",
      "うるま市",
    ]),
    // 「最小がうるま」は、ひらがなが続くので元から 1 つの組
    ["最大が", "八重瀬町(19.6%)、", "最小がうるま市(6.5%)です。"]
  );
  assert.deepEqual(
    summaryPhrases("最小が浦添市ほか25市町村(0.00%)です。", ["浦添市"]),
    ["最小が", "浦添市ほか25市町村(0.00%)です。"]
  );
});
