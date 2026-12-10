/**
 * 自サイトから配る書体の subset が、ページの字を欠かしていないかを見るための部品
 * (ADR 0011)。字を集める処理は、subset を作るとき(scripts/subset-fonts.ts)と
 * 検査(scripts/check-font-glyphs.ts)の両方が使う。
 */
import fs from "node:fs";
import path from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { parseHTML } from "linkedom";

/** 字の集まり。キーは 1 字(サロゲートペアも 1 字) */
export type CharSet = Set<string>;

const BLANK = /^\s$/u;

function addText(set: CharSet, text: string | null | undefined) {
  if (!text) return;
  for (const ch of text) if (!BLANK.test(ch)) set.add(ch);
}

/** 画面に出うる属性。title と aria-label は書体を使わない(ツールチップ・読み上げ)ので見ない */
const SHOWN_ATTRS = ["alt", "placeholder", "value"];

/**
 * HTML の、画面に出る字を集める。
 * - 要素の中の文字(noscript の中も。JavaScript が無効なときに出る)
 * - `<script type="application/json">` の中(スクリプトが選択欄などに描く文字列)
 * - alt・placeholder・value の属性
 * 実行するスクリプトと `<style>` と `<title>` の中は見ない。
 * `displayClass` を渡すと、そのクラスを持つ要素の中の字だけを別に集める。
 */
export function collectHtmlChars(
  html: string,
  displayClass?: string
): { all: CharSet; display: CharSet } {
  const all: CharSet = new Set();
  const display: CharSet = new Set();
  const { document } = parseHTML(html);
  for (const el of document.querySelectorAll("script")) {
    if (
      (el.getAttribute("type") ?? "").trim().toLowerCase() ===
      "application/json"
    ) {
      addText(all, el.textContent);
    }
    el.remove();
  }
  for (const el of document.querySelectorAll("style, title, template"))
    el.remove();
  for (const name of SHOWN_ATTRS) {
    for (const el of document.querySelectorAll(`[${name}]`))
      addText(all, el.getAttribute(name));
  }
  // noscript の中は linkedom では文字列のまま入る(parseHTML はスクリプト有効として読む)ので、
  // 中身を HTML として読み直す
  for (const el of document.querySelectorAll("noscript")) {
    const inner = collectHtmlChars(el.innerHTML, displayClass);
    for (const ch of inner.all) all.add(ch);
    for (const ch of inner.display) display.add(ch);
    el.remove();
  }
  addText(all, document.documentElement?.textContent ?? document.textContent);
  if (displayClass) {
    for (const el of document.querySelectorAll(`.${displayClass}`))
      addText(display, el.textContent);
  }
  return { all, display };
}

/** CSS の `content:` に書いた字(疑似要素で出る字)を集める */
export function collectCssContentChars(css: string): CharSet {
  const set: CharSet = new Set();
  for (const m of css.matchAll(
    /content\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g
  )) {
    const body = m[1]
      .slice(1, -1)
      .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex: string) =>
        String.fromCodePoint(parseInt(hex, 16))
      );
    addText(set, body.replace(/\\(.)/g, "$1"));
  }
  return set;
}

// ---- WOFF2 の cmap を読む ----
// 仕様: https://www.w3.org/TR/WOFF2/ 。表の目録を読み、brotli の塊を解いて cmap の表を取り出す。
// cmap は変換(transform)の対象外なので、そのまま読める。

const KNOWN_TAGS = [
  "cmap",
  "head",
  "hhea",
  "hmtx",
  "maxp",
  "name",
  "OS/2",
  "post",
  "cvt ",
  "fpgm",
  "glyf",
  "loca",
  "prep",
  "CFF ",
  "VORG",
  "EBDT",
  "EBLC",
  "gasp",
  "hdmx",
  "kern",
  "LTSH",
  "PCLT",
  "VDMX",
  "vhea",
  "vmtx",
  "BASE",
  "GDEF",
  "GPOS",
  "GSUB",
  "EBSC",
  "JSTF",
  "MATH",
  "CBDT",
  "CBLC",
  "COLR",
  "CPAL",
  "SVG ",
  "sbix",
  "acnt",
  "avar",
  "bdat",
  "bloc",
  "bsln",
  "cvar",
  "fdsc",
  "feat",
  "fmtx",
  "fvar",
  "gvar",
  "hsty",
  "just",
  "lcar",
  "mort",
  "morx",
  "opbd",
  "prop",
  "trak",
  "Zapf",
  "Silf",
  "Glat",
  "Gloc",
  "Feat",
  "Sill",
];

function readBase128(buf: Buffer, pos: number): [number, number] {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    const byte = buf[pos + i];
    if (i === 0 && byte === 0x80)
      throw new Error("WOFF2: UIntBase128 の先頭が 0x80");
    value = value * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) return [value, pos + i + 1];
  }
  throw new Error("WOFF2: UIntBase128 が 5 バイトを超える");
}

/** WOFF2 のファイルから、書体が字形を持つコードポイントの集まりを返す */
export function woff2CodePoints(buf: Buffer): Set<number> {
  if (buf.toString("latin1", 0, 4) !== "wOF2")
    throw new Error("WOFF2 ではない(先頭が wOF2 でない)");
  const numTables = buf.readUInt16BE(12);
  const totalCompressedSize = buf.readUInt32BE(20);
  let pos = 48;
  const tables: { tag: string; offset: number; length: number }[] = [];
  let offset = 0;
  for (let i = 0; i < numTables; i++) {
    const flags = buf[pos++];
    let tag: string;
    if ((flags & 0x3f) === 0x3f) {
      tag = buf.toString("latin1", pos, pos + 4);
      pos += 4;
    } else {
      tag = KNOWN_TAGS[flags & 0x3f];
    }
    const transform = (flags >> 6) & 0x03;
    let origLength: number;
    [origLength, pos] = readBase128(buf, pos);
    let length = origLength;
    const transformed =
      tag === "glyf" || tag === "loca" ? transform !== 3 : transform !== 0;
    if (transformed) [length, pos] = readBase128(buf, pos);
    tables.push({ tag, offset, length });
    offset += length;
  }
  // collection(TTC)は配らないので扱わない
  if (buf.toString("latin1", 4, 8) === "ttcf")
    throw new Error("WOFF2: 書体のコレクションは扱わない");
  const data = brotliDecompressSync(
    buf.subarray(pos, pos + totalCompressedSize)
  );
  const cmap = tables.find((t) => t.tag === "cmap");
  if (!cmap) throw new Error("WOFF2: cmap の表が無い");
  return cmapCodePoints(data.subarray(cmap.offset, cmap.offset + cmap.length));
}

function cmapCodePoints(t: Buffer): Set<number> {
  const out = new Set<number>();
  const n = t.readUInt16BE(2);
  for (let i = 0; i < n; i++) {
    const platform = t.readUInt16BE(4 + i * 8);
    const encoding = t.readUInt16BE(6 + i * 8);
    const sub = t.readUInt32BE(8 + i * 8);
    if (
      !(
        platform === 0 ||
        (platform === 3 && (encoding === 1 || encoding === 10))
      )
    )
      continue;
    const format = t.readUInt16BE(sub);
    if (format === 4) {
      const segX2 = t.readUInt16BE(sub + 6);
      const ends = sub + 14;
      const starts = ends + segX2 + 2;
      const deltas = starts + segX2;
      const ranges = deltas + segX2;
      for (let s = 0; s < segX2; s += 2) {
        const end = t.readUInt16BE(ends + s);
        const start = t.readUInt16BE(starts + s);
        const delta = t.readUInt16BE(deltas + s);
        const rangeOffset = t.readUInt16BE(ranges + s);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let glyph: number;
          if (rangeOffset === 0) glyph = (c + delta) & 0xffff;
          else {
            const g = t.readUInt16BE(
              ranges + s + rangeOffset + (c - start) * 2
            );
            glyph = g === 0 ? 0 : (g + delta) & 0xffff;
          }
          if (glyph !== 0) out.add(c);
        }
      }
    } else if (format === 12) {
      const groups = t.readUInt32BE(sub + 12);
      for (let g = 0; g < groups; g++) {
        const base = sub + 16 + g * 12;
        const start = t.readUInt32BE(base);
        const end = t.readUInt32BE(base + 4);
        const glyph = t.readUInt32BE(base + 8);
        for (let c = start; c <= end; c++)
          if (glyph + (c - start) !== 0) out.add(c);
      }
    }
  }
  return out;
}

/** 字の集まりのうち、書体に無いものを、コードポイントの順で返す */
export function missingChars(
  chars: Iterable<string>,
  codePoints: Set<number>
): string[] {
  return [...chars]
    .filter((ch) => !codePoints.has(ch.codePointAt(0)!))
    .sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!);
}

/** dist の全 HTML と地図の SVG 断片、CSS の content から字を集める */
export function collectDistChars(
  distDir: string,
  displayClass: string
): { all: CharSet; display: CharSet; files: number } {
  const all: CharSet = new Set();
  const display: CharSet = new Set();
  let files = 0;
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        // Pagefind の索引と UI(JavaScript が描く字は見ない。ADR 0011)
        if (ent.name === "pagefind") continue;
        walk(p);
      } else if (
        ent.name.endsWith(".html") ||
        (ent.name.endsWith(".svg") && dir.endsWith(`${path.sep}maps`))
      ) {
        const r = collectHtmlChars(fs.readFileSync(p, "utf8"), displayClass);
        for (const ch of r.all) all.add(ch);
        for (const ch of r.display) display.add(ch);
        files++;
      } else if (ent.name.endsWith(".css")) {
        for (const ch of collectCssContentChars(fs.readFileSync(p, "utf8")))
          all.add(ch);
        files++;
      }
    }
  };
  walk(distDir);
  return { all, display, files };
}
