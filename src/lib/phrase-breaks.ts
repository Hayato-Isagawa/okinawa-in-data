/**
 * 和文を文節の切れ目でだけ折るための部品(astro.config.mjs がビルドの後にトップの HTML へ当て、地図の断片と地図の章の読み取り欄も使う)。トップの見出しと短い文は word-break: keep-all で組み、語の途中では折らない。
 * 代わりに、ビルドした HTML の和文に、文節の切れ目の折れ目(<wbr>)を入れる。
 *
 * 文節の切れ目は、字の種類から決める簡単な規則で求める。ひらがなの後に、ひらがなでない字(漢字・カタカナ・数字・括弧など)が
 * 続く所(「教育と|子ども」)と、読点・句点の後と、開き括弧の前で切る。行の頭に置かない字(閉じ括弧・句読点・長音・小書きの仮名)の前では切らない。
 * 漢字やカタカナの続き(「都道府県別平均正答率」)と、数字と単位(「10.07ポイント」)と、漢字にはさまれた 1 字の送り仮名(「作り方」)は切らない。
 */

const HIRAGANA = /[ぁ-ゟ]/;
const KANJI = /[\u3400-\u9fff々]/;
/** 後で切る字(読点・句点・感嘆符・疑問符。中黒は「全国学力・学習状況調査」のように語をつなぐので切らない) */
const AFTER = /[、。！？]/;
/** 前で切る字(開き括弧) */
const OPEN = /[「『（(〔［【〈《]/;
/** 複合語の中の 1 字の送り仮名になる字(動詞の連用形の語尾。「作り方」「塗り分け」「引上げ額」)。助詞(の・と など)と、
 * 語の終わりに来やすい字(「必ず」「全て」「高い」)は入れない */
const OKURI = /[きぎしじちぢひびぴみりえけげせぜねべぺめれ]/;
/** 後の語に付ける接頭の字(「ご確認」「お知らせ」) */
const PREFIX = /[ごお]/;
/** 行の頭に置かない字(この字の前では切らない) */
const NO_START =
  /[、。，．・：；！？）〕］｝〉》」』】ー〜ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ々ゝゞヽヾ)\]}!?,.:;%％]/;

/** text[i - 1] と text[i] の間で折ってよいか */
function breaksAt(text: string, i: number): boolean {
  const a = text[i - 1];
  const b = text[i];
  if (NO_START.test(b) || OPEN.test(a) || /\s/.test(a) || /\s/.test(b))
    return false;
  if (OPEN.test(b)) return true;
  if (PREFIX.test(a) && KANJI.test(b)) return false;
  // 数字の後の「か月」(「1か月」「12 か月」)は 1 つの単位なので切らない
  if (
    /[かヵヶカケ]/.test(a) &&
    b === "月" &&
    /\d\s?$/.test(text.slice(0, i - 1))
  )
    return false;
  // 漢字にはさまれた 1 字の送り仮名(「作り方」「塗り分け」「引上げ額」)は語の中なので切らない。助詞(「教育と子ども」)は切る
  if (OKURI.test(a) && KANJI.test(b) && KANJI.test(text[i - 2] ?? ""))
    return false;
  if (PREFIX.test(b) && KANJI.test(text[i + 1] ?? "") && HIRAGANA.test(a))
    return true;
  return (HIRAGANA.test(a) && !HIRAGANA.test(b)) || AFTER.test(a);
}

/** 文を、間で折ってよい区切りに分ける(つなげると元の文に戻る) */
export function phrases(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 1; i < text.length; i++) {
    if (!breaksAt(text, i)) continue;
    out.push(text.slice(start, i));
    start = i;
  }
  out.push(text.slice(start));
  return out;
}

/** 中の文字に折れ目を入れない要素(文字として描かない・HTML の要素を置けない・図の中の文字) */
const SKIP = new Set([
  "script",
  "style",
  "svg",
  "title",
  "textarea",
  "option",
  "select",
  "pre",
  "code",
  "head",
  "template",
  "math",
]);
/** 中身を HTML としてでなく文字として読む要素 */
const RAW = new Set(["script", "style", "textarea", "title"]);
const JAPANESE = /[\u3041-\u30ff\u3400-\u9fff]/;
/** 数字(小数と桁区切りを含む)と、半角の空白 1 つをはさんだ後の単位(「か月」・和文の 1 字・%・m・km)。英文の語(「2026 Grid」)は組まない */
const NUM_UNIT =
  /(\d[\d.,]*) ([かヵヶカケ]月|[\u3041-\u30ff\u3400-\u9fff々%]|k?m(?![A-Za-z]))/g;

/**
 * ビルドした HTML の文字に、文節の切れ目の <wbr> を入れる。タグ・属性・コメントと、SKIP の要素の中はそのまま返す。
 * 文字の中の文字参照(&amp; など)は ASCII なので、規則が切れ目を置かず、壊さない
 */
export function addPhraseBreaks(html: string): string {
  const skip: string[] = [];
  return html.replace(
    /<!--[\s\S]*?-->|<\/?([a-zA-Z][\w-]*)(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+/g,
    (token, name?: string) => {
      if (token.startsWith("<!--")) return token;
      if (name) {
        const tag = name.toLowerCase();
        // 中身を文字として読む要素(script・style など)の中では、その要素を閉じるタグのほかはタグとして数えない
        if (
          RAW.has(skip.at(-1) ?? "") &&
          !(token.startsWith("</") && skip.at(-1) === tag)
        )
          return token;
        if (token.startsWith("</")) {
          if (skip.at(-1) === tag) skip.pop();
        } else if (SKIP.has(tag) && !token.endsWith("/>")) skip.push(tag);
        return token;
      }
      if (skip.length || !JAPANESE.test(token)) return token;
      // 数字と、半角の空白をはさんだ後の字は、1 つの組にして折らない(「0.1 人未満」が「0.1」と「人未満」に分かれない)
      return phrases(token)
        .join("<wbr>")
        .replace(NUM_UNIT, '<span class="nobr">$1 $2</span>');
    }
  );
}
