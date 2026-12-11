// Shared by the text and XML formats, which store the same tags as key=value attributes.
// Spec (tag meanings): https://www.angelcode.com/products/bmfont/doc/file_format.html
// Layout: the text and XML files the BMFont tool writes (SaveFont in its source).

import type { FntFont, FntInfo, FntCommon, FntChar, FntKerning } from "./shared.js";
import { charSetFromName, charSetName, makeCharDecoder, toBytes } from "./shared.js";
import type { WriteFntOptions } from "./validate.js";
import { INVALID_CHAR_ID, checkIntegers, checkRanges, specError, validateSpec } from "./validate.js";

export type Format = "text" | "XML";

/** One tag (text line or XML element) with lower-cased name and keys. */
export interface Tag {
  name: string;
  attrs: Map<string, string>;
}

// ---------------------------------------------------------------- reading

/**
 * Text for the readers. Strings are used as given. Bytes honour a BOM, then an XML
 * encoding declaration, then UTF-8, falling back to windows-1252 for files written
 * in a Windows code page.
 */
export function decodeInput(input: string | ArrayBuffer | ArrayBufferView, reader: string, format: Format): string {
  if (typeof input === "string") return input.replace(/^﻿/, "");
  const bytes = toBytes(input, reader);
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder("utf-8").decode(bytes.subarray(3));
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  if (format === "XML") {
    const head = new TextDecoder("windows-1252").decode(bytes.subarray(0, 256));
    const label = /^\s*<\?xml[^>]*?\bencoding\s*=\s*["']([^"']+)["']/.exec(head)?.[1];
    if (label && !/^utf-?8$/i.test(label)) {
      try {
        return new TextDecoder(label).decode(bytes);
      } catch {
        // unknown label: fall through to UTF-8
      }
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const AFTER_TEXT_VALUE = /\s+[^\s=]+\s*=|\s*$/y;
const AFTER_XML_VALUE = /\s+[^\s=/>]+\s*=|\s*\/?>/y;

/**
 * Reads a quoted value starting at the opening quote. Neither BMFont nor most other
 * tools escape quotes, so a quote only closes the value when the next attribute or
 * the end of the tag follows it ("My "Cool" Font" reads as My "Cool" Font).
 */
export function readQuoted(source: string, open: number, format: Format): { value: string; end: number } {
  const quote = source[open];
  const after = format === "XML" ? AFTER_XML_VALUE : AFTER_TEXT_VALUE;
  let first = -1;
  for (let j = source.indexOf(quote, open + 1); j !== -1; j = source.indexOf(quote, j + 1)) {
    if (first === -1) first = j;
    after.lastIndex = j + 1;
    if (after.test(source)) return { value: source.slice(open + 1, j), end: j + 1 };
  }
  // No quote is followed by another attribute: take the first one, or run to the end
  const close = first === -1 ? source.length : first;
  return { value: source.slice(open + 1, close), end: Math.min(close + 1, source.length) };
}

function text(tag: Tag | undefined, key: string): string | undefined {
  return tag?.attrs.get(key);
}

// Like strtol, which BMFont uses: leading integer, so "12px" and "1.5" read as 12 and 1
function parseInteger(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const match = /^\s*([+-]?\d+)/.exec(value);
  return match ? Number(match[1]) + 0 : undefined; // + 0 turns -0 into 0
}

function int(tag: Tag | undefined, key: string, fallback: number): number {
  return parseInteger(text(tag, key)) ?? fallback;
}

function bool(tag: Tag | undefined, key: string): boolean {
  const value = text(tag, key)?.trim().toLowerCase();
  if (value === "true" || value === "yes") return true;
  return (parseInteger(value) ?? 0) !== 0;
}

function list(tag: Tag | undefined, key: string, length: number): number[] {
  const parts = (text(tag, key) ?? "").split(",");
  return Array.from({ length }, (_, i) => parseInteger(parts[i]) ?? 0);
}

// Ids are uint32, as in the binary format; BMFont writes its invalid-char glyph as -1
function id(tag: Tag, key: string): number {
  const value = int(tag, key, 0);
  return value < 0 ? value >>> 0 : value;
}

/** Builds the same object readFnt returns. Missing keys get BMFont's defaults. */
export function buildFont(tags: Tag[], format: Format, reader: string): FntFont {
  const infoTag = tags.find(t => t.name === "info");
  const commonTag = tags.find(t => t.name === "common");
  if (!infoTag && !commonTag)
    throw new Error(`${reader}: not a BMFont ${format} file (no info or common ${format === "XML" ? "element" : "line"})`);

  const [up, right, down, left] = list(infoTag, "padding", 4);
  const [horizontal, vertical] = list(infoTag, "spacing", 2);
  const charsetText = text(infoTag, "charset") ?? "";
  const info: FntInfo = {
    fontSize: int(infoTag, "size", 0),
    smooth: bool(infoTag, "smooth"),
    unicode: bool(infoTag, "unicode"),
    italic: bool(infoTag, "italic"),
    bold: bool(infoTag, "bold"),
    fixedHeight: bool(infoTag, "fixedheight"),
    charSet: charSetFromName(charsetText),
    stretchH: int(infoTag, "stretchh", 100),
    aa: int(infoTag, "aa", 1),
    padding: { up, right, down, left },
    spacing: { horizontal, vertical },
    outline: int(infoTag, "outline", 0),
    face: text(infoTag, "face") ?? "",
  };

  // Pages go to the index their id names; holes (ids that skip a number) read as ""
  const pageList: string[] = [];
  tags.filter(t => t.name === "page").forEach((t, i) => {
    let index = int(t, "id", i);
    if (index < 0 || index > 0xffff) index = i;
    pageList[index] ??= text(t, "file") ?? "";
  });
  const pages = Array.from(pageList, p => p ?? "");

  const common: FntCommon = {
    lineHeight: int(commonTag, "lineheight", 0),
    base: int(commonTag, "base", 0),
    scaleW: int(commonTag, "scalew", 0),
    scaleH: int(commonTag, "scaleh", 0),
    pages: int(commonTag, "pages", pages.length),
    packed: bool(commonTag, "packed"),
    alphaChnl: int(commonTag, "alphachnl", 0),
    redChnl: int(commonTag, "redchnl", 0),
    greenChnl: int(commonTag, "greenchnl", 0),
    blueChnl: int(commonTag, "bluechnl", 0),
  };

  // BMFont writes charset="" only for unicode fonts. Other tools (Hiero, for one) write
  // unicode=0 with charset="" and Unicode ids, so decode those ids as Unicode.
  const toChar = makeCharDecoder(info, !info.unicode && charsetText.trim() === "");

  // "chars count" and "kernings count" are ignored: the tags themselves are the data
  const chars: FntChar[] = tags.filter(t => t.name === "char").map(t => {
    const charId = id(t, "id");
    return {
      id: charId,
      char: toChar(charId),
      x: int(t, "x", 0),
      y: int(t, "y", 0),
      width: int(t, "width", 0),
      height: int(t, "height", 0),
      xoffset: int(t, "xoffset", 0),
      yoffset: int(t, "yoffset", 0),
      xadvance: int(t, "xadvance", 0),
      page: int(t, "page", 0),
      chnl: int(t, "chnl", 15),
    };
  });

  const kernings: FntKerning[] = tags.filter(t => t.name === "kerning").map(t => {
    const first = id(t, "first");
    const second = id(t, "second");
    return { first, firstChar: toChar(first), second, secondChar: toChar(second), amount: int(t, "amount", 0) };
  });

  return { info, common, pages, chars, kernings };
}

// ---------------------------------------------------------------- writing

// Characters XML 1.0 cannot hold, even escaped
const NON_XML_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * Checks shared by writeTextFnt and writeXmlFnt. Always: integers, and names the
 * format can hold. Strict (default): also the binary field ranges, a page count
 * that matches, names other readers can parse, and the spec's rules.
 */
export function checkForWrite(font: FntFont, options: WriteFntOptions, format: Format): void {
  checkIntegers(font);
  const names: [string, string][] = [["info.face", font.info.face], ...font.pages.map((p, i): [string, string] => [`pages[${i}]`, p])];
  for (const [field, value] of names) {
    if (value.includes("\0")) throw new Error(`${field} must not contain a null character`);
    if (format === "text" && /[\r\n]/.test(value))
      throw new Error(`${field} must not contain a line break; the text format has one tag per line`);
    const bad = format === "XML" ? NON_XML_CHAR.exec(value) : null;
    if (bad)
      throw new Error(`${field} contains U+${bad[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}, which XML 1.0 cannot hold`);
  }
  if (options.strict === false) return;

  checkRanges(font);
  if (font.common.pages !== font.pages.length)
    throw specError(`common.pages (${font.common.pages}) must equal pages.length (${font.pages.length})`);
  font.pages.forEach((p, i) => {
    if (p.length === 0) throw specError(`pages[${i}] must not be empty`);
  });
  if (format === "text")
    for (const [field, value] of names)
      if (value.includes('"'))
        throw specError(`${field} contains a double quote, which the text format cannot escape`);
  validateSpec(font);
}

/** BMFont writes ids with %d of a signed int, so its invalid-char glyph appears as -1. */
export function idText(value: number): string {
  return value === INVALID_CHAR_ID ? "-1" : String(value);
}

/**
 * BMFont writes charset="" for unicode fonts and a name otherwise. A unicode font
 * with a non-zero charSet keeps its name, so reading the file back gives the same charSet.
 */
export function charsetText(info: FntInfo): string {
  return info.unicode && info.charSet === 0 ? "" : charSetName(info.charSet);
}

export function flag(value: boolean): number {
  return value ? 1 : 0;
}

// BMFont's lines end in CRLF in both formats
export const EOL = "\r\n";
