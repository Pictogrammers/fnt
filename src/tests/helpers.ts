import * as fs from "fs";
import * as path from "path";
import { readFnt } from "../readFnt.js";
import type { FntFont, FntChar } from "../shared.js";

export const FONTS = path.resolve(__dirname, "fonts");
export const NONCONFORMING = path.join(FONTS, "nonconforming");

/** The binary fixtures, which all follow the spec. */
export const FIXTURES = fs.readdirSync(FONTS).filter(f => f.endsWith(".fnt"));

export function readFixture(name: string, dir = FONTS): FntFont {
  return readFnt(fs.readFileSync(path.join(dir, name)));
}

export function glyph(id: number, overrides: Partial<FntChar> = {}): FntChar {
  const char = Number.isInteger(id) && id >= 0 && id <= 0x10ffff ? String.fromCodePoint(id) : "";
  return { id, char, x: 0, y: 0, width: 1, height: 1, xoffset: 0, yoffset: 0, xadvance: 1, page: 0, chnl: 15, ...overrides };
}

/** A small font that passes strict validation; without explicit chars, adds a glyph for every kerning id. */
export function makeFont(overrides: { info?: Partial<FntFont["info"]>; common?: Partial<FntFont["common"]> } & Partial<Omit<FntFont, "info" | "common">> = {}): FntFont {
  const pages = overrides.pages ?? ["font.png"];
  const kernIds = [...new Set((overrides.kernings ?? []).flatMap(k => [k.first, k.second]))];
  return {
    info: {
      fontSize: 16, smooth: true, unicode: true, italic: false, bold: false, fixedHeight: false,
      charSet: 0, stretchH: 100, aa: 1,
      padding: { up: 0, right: 0, down: 0, left: 0 },
      spacing: { horizontal: 1, vertical: 1 },
      outline: 0, face: "Test",
      ...overrides.info,
    },
    common: {
      lineHeight: 20, base: 16, scaleW: 128, scaleH: 128, pages: pages.length,
      packed: false, alphaChnl: 0, redChnl: 4, greenChnl: 4, blueChnl: 4,
      ...overrides.common,
    },
    pages,
    chars: overrides.chars ?? (kernIds.length ? kernIds.map(id => glyph(id)) : [glyph(65)]),
    kernings: overrides.kernings ?? [],
  };
}

// ---------------------------------------------------------------------------
// A font as the BMFont tool writes it, typed out by hand from the printf formats
// in BMFont's SaveFont: char lines pad each value with %-4d / %-5d / %-2d, kerning
// lines with %-3d / %-4d, every line ends in CRLF, and the invalid-char glyph is -1.
// ---------------------------------------------------------------------------

export const SAMPLE_FONT: FntFont = {
  info: {
    fontSize: -32, smooth: true, unicode: true, italic: false, bold: false, fixedHeight: false,
    charSet: 0, stretchH: 100, aa: 1,
    padding: { up: 0, right: 0, down: 0, left: 0 },
    spacing: { horizontal: 1, vertical: 1 },
    outline: 0, face: "Arial",
  },
  common: {
    lineHeight: 32, base: 26, scaleW: 256, scaleH: 256, pages: 1,
    packed: false, alphaChnl: 0, redChnl: 4, greenChnl: 4, blueChnl: 4,
  },
  pages: ["arial_0.png"],
  chars: [
    { id: 0xffffffff, char: "", x: 0, y: 0, width: 12, height: 20, xoffset: 1, yoffset: 6, xadvance: 14, page: 0, chnl: 15 },
    { id: 65, char: "A", x: 13, y: 0, width: 19, height: 20, xoffset: -1, yoffset: 6, xadvance: 17, page: 0, chnl: 15 },
    { id: 86, char: "V", x: 33, y: 0, width: 19, height: 20, xoffset: -1, yoffset: 6, xadvance: 17, page: 0, chnl: 15 },
  ],
  kernings: [
    { first: 65, firstChar: "A", second: 86, secondChar: "V", amount: -2 },
  ],
};

export const SAMPLE_TEXT = [
  'info face="Arial" size=-32 bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=1 aa=1 padding=0,0,0,0 spacing=1,1 outline=0',
  "common lineHeight=32 base=26 scaleW=256 scaleH=256 pages=1 packed=0 alphaChnl=0 redChnl=4 greenChnl=4 blueChnl=4",
  'page id=0 file="arial_0.png"',
  "chars count=3",
  "char id=-1   x=0     y=0     width=12    height=20    xoffset=1     yoffset=6     xadvance=14    page=0  chnl=15",
  "char id=65   x=13    y=0     width=19    height=20    xoffset=-1    yoffset=6     xadvance=17    page=0  chnl=15",
  "char id=86   x=33    y=0     width=19    height=20    xoffset=-1    yoffset=6     xadvance=17    page=0  chnl=15",
  "kernings count=1",
  "kerning first=65  second=86  amount=-2  ",
].map(line => line + "\r\n").join("");

export const SAMPLE_XML = [
  '<?xml version="1.0"?>',
  "<font>",
  '  <info face="Arial" size="-32" bold="0" italic="0" charset="" unicode="1" stretchH="100" smooth="1" aa="1" padding="0,0,0,0" spacing="1,1" outline="0"/>',
  '  <common lineHeight="32" base="26" scaleW="256" scaleH="256" pages="1" packed="0" alphaChnl="0" redChnl="4" greenChnl="4" blueChnl="4"/>',
  "  <pages>",
  '    <page id="0" file="arial_0.png" />',
  "  </pages>",
  '  <chars count="3">',
  '    <char id="-1" x="0" y="0" width="12" height="20" xoffset="1" yoffset="6" xadvance="14" page="0" chnl="15" />',
  '    <char id="65" x="13" y="0" width="19" height="20" xoffset="-1" yoffset="6" xadvance="17" page="0" chnl="15" />',
  '    <char id="86" x="33" y="0" width="19" height="20" xoffset="-1" yoffset="6" xadvance="17" page="0" chnl="15" />',
  "  </chars>",
  '  <kernings count="1">',
  '    <kerning first="65" second="86" amount="-2" />',
  "  </kernings>",
  "</font>",
].map(line => line + "\r\n").join("");

// ---------------------------------------------------------------------------
// Fonts that break one rule each. `strict` cases throw only in strict mode;
// `always` cases throw whatever the options.
// ---------------------------------------------------------------------------

export const STRICT_CASES: [string, FntFont, RegExp][] = [
  ["a value outside its binary range", makeFont({ chars: [glyph(65, { x: -1 })] }), /chars\[0\]\.x must be an integer in the uint16 range/],
  ["spacing below 0 (as Hiero writes)", makeFont({ info: { spacing: { horizontal: -2, vertical: -2 } } }), /info\.spacing\.horizontal must be an integer in the uint8 range/],
  ["common.pages that differs from the page list", makeFont({ common: { pages: 2 } }), /common\.pages \(2\) must equal pages\.length \(1\)/],
  ["an empty page name", makeFont({ pages: [""] }), /pages\[0\] must not be empty/],
  ["a channel value above 4", makeFont({ common: { alphaChnl: 5 } }), /common\.alphaChnl must be 0 \(glyph\)/],
  ["a chnl that doesn't match packed", makeFont({ chars: [glyph(65, { chnl: 1 })] }), /chars\[0\]\.chnl must be 15/],
  ["a page that doesn't exist", makeFont({ chars: [glyph(65, { page: 1 })] }), /chars\[0\]\.page 1 does not exist/],
  ["a glyph outside the texture", makeFont({ chars: [glyph(65, { x: 128 })] }), /extends past the 128x128 texture/],
  ["a duplicate char id", makeFont({ chars: [glyph(65), glyph(65)] }), /chars\[1\]\.id 65 is used by more than one char/],
  ["kerning for a missing char", makeFont({ chars: [glyph(65)], kernings: [{ first: 65, firstChar: "A", second: 86, secondChar: "V", amount: -1 }] }), /kernings\[0\]\.second 86 is not the id of a char/],
  ["only zero kerning amounts", makeFont({ kernings: [{ first: 65, firstChar: "A", second: 86, secondChar: "V", amount: 0 }] }), /Every kerning pair has amount 0/],
];

export const ALWAYS_CASES: [string, FntFont, RegExp][] = [
  ["a fractional value", makeFont({ common: { lineHeight: 20.5 } }), /common\.lineHeight must be an integer, got 20\.5/],
  ["NaN", makeFont({ chars: [glyph(65, { xadvance: NaN })] }), /chars\[0\]\.xadvance must be an integer, got NaN/],
  ["a null character in the face", makeFont({ info: { face: "A\0B" } }), /info\.face must not contain a null character/],
  ["a null character in a page name", makeFont({ pages: ["a\0.png"] }), /pages\[0\] must not contain a null character/],
];
