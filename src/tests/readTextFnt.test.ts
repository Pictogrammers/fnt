import { describe, it, expect } from "vitest";
import { readTextFnt } from "../readTextFnt.js";
import { readFnt } from "../readFnt.js";
import { writeFnt } from "../writeFnt.js";
import { SAMPLE_FONT, SAMPLE_TEXT, SAMPLE_XML } from "./helpers.js";

const INFO = 'info face="Test" size=16 bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=1 aa=1 padding=0,0,0,0 spacing=1,1 outline=0';
const COMMON = "common lineHeight=20 base=16 scaleW=128 scaleH=128 pages=1 packed=0 alphaChnl=0 redChnl=4 greenChnl=4 blueChnl=4";
const PAGE = 'page id=0 file="test.png"';

/** A minimal file with the given lines after info/common/page (any of which can be replaced). */
function file(lines: string[], { info = INFO, common = COMMON, page = PAGE } = {}): string {
  return [info, common, page, ...lines].join("\n");
}

describe("readTextFnt – BMFont output", () => {
  it("reads the file BMFont writes into the same shape readFnt returns", () => {
    expect(readTextFnt(SAMPLE_TEXT)).toEqual(SAMPLE_FONT);
  });

  it("reads the invalid-char glyph id -1 as 0xFFFFFFFF with no text", () => {
    const font = readTextFnt(SAMPLE_TEXT);
    expect(font.chars[0].id).toBe(0xffffffff);
    expect(font.chars[0].char).toBe("");
  });

  it("returns exactly the keys readFnt returns", () => {
    const fromText = readTextFnt(SAMPLE_TEXT);
    const fromBinary = readFnt(writeFnt(SAMPLE_FONT));
    expect(Object.keys(fromText.info)).toEqual(Object.keys(fromBinary.info));
    expect(Object.keys(fromText.common)).toEqual(Object.keys(fromBinary.common));
    expect(Object.keys(fromText.chars[0])).toEqual(Object.keys(fromBinary.chars[0]));
    expect(Object.keys(fromText.kernings[0])).toEqual(Object.keys(fromBinary.kernings[0]));
    expect(fromText).toEqual(fromBinary);
  });
});

describe("readTextFnt – input types", () => {
  const bytes = new TextEncoder().encode(SAMPLE_TEXT);

  it.each([
    ["a string", SAMPLE_TEXT],
    ["a Uint8Array", bytes],
    ["a Buffer", Buffer.from(bytes)],
    ["an ArrayBuffer", bytes.buffer],
    ["a DataView", new DataView(bytes.buffer)],
    ["a subarray of a larger buffer", new Uint8Array([1, 2, ...bytes, 3]).subarray(2, 2 + bytes.length)],
  ])("accepts %s", (_, input) => {
    expect(readTextFnt(input)).toEqual(SAMPLE_FONT);
  });

  it("throws a TypeError for anything else", () => {
    expect(() => readTextFnt(42 as never)).toThrow(TypeError);
  });

  it("skips a UTF-8 byte order mark in bytes and strings", () => {
    expect(readTextFnt(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes]))).toEqual(SAMPLE_FONT);
    expect(readTextFnt("﻿" + SAMPLE_TEXT)).toEqual(SAMPLE_FONT);
  });

  it("decodes UTF-16 with a byte order mark", () => {
    const utf16 = new Uint8Array(2 + SAMPLE_TEXT.length * 2);
    utf16.set([0xff, 0xfe]);
    for (let i = 0; i < SAMPLE_TEXT.length; i++) utf16[2 + i * 2] = SAMPLE_TEXT.charCodeAt(i);
    expect(readTextFnt(utf16)).toEqual(SAMPLE_FONT);
  });

  it("decodes a UTF-8 face name", () => {
    const text = file([], { info: 'info face="Café ✓" unicode=1' });
    expect(readTextFnt(new TextEncoder().encode(text)).info.face).toBe("Café ✓");
  });

  it("falls back to windows-1252 for bytes that aren't UTF-8", () => {
    const head = new TextEncoder().encode('info face="Caf');
    const tail = new TextEncoder().encode('" unicode=1\n' + COMMON);
    const bytes1252 = new Uint8Array([...head, 0xe9, ...tail]);
    expect(readTextFnt(bytes1252).info.face).toBe("Café");
  });
});

describe("readTextFnt – layout leniency", () => {
  it.each([
    ["LF", "\n"],
    ["CRLF", "\r\n"],
    ["CR", "\r"],
  ])("accepts %s line endings", (_, eol) => {
    expect(readTextFnt(SAMPLE_TEXT.replace(/\r\n/g, eol))).toEqual(SAMPLE_FONT);
  });

  it("accepts single spaces, tabs, runs of spaces, indentation and blank lines", () => {
    const loose = SAMPLE_TEXT
      .split("\r\n")
      .map((line, i) => (i % 2 ? "\t  " : "") + line.replace(/ +/g, i % 3 ? " " : " \t "))
      .join("\n\n");
    expect(readTextFnt(loose)).toEqual(SAMPLE_FONT);
  });

  it("accepts spaces around =", () => {
    expect(readTextFnt(file(["char id = 65 x= 1 y =2 width=3"])).chars[0]).toMatchObject({ id: 65, x: 1, y: 2, width: 3 });
  });

  it("accepts keys in any order", () => {
    const char = readTextFnt(file(["char chnl=15 page=0 xadvance=7 yoffset=2 xoffset=1 height=4 width=3 y=6 x=5 id=66"])).chars[0];
    expect(char).toMatchObject({ id: 66, x: 5, y: 6, width: 3, height: 4, xoffset: 1, yoffset: 2, xadvance: 7, page: 0, chnl: 15 });
  });

  it("accepts tags and keys in any case", () => {
    const font = readTextFnt(["INFO Face=\"X\" UNICODE=1", "Common LINEHEIGHT=9 scalew=4", "CHAR ID=65 XAdvance=3"].join("\n"));
    expect(font.info.face).toBe("X");
    expect(font.common).toMatchObject({ lineHeight: 9, scaleW: 4 });
    expect(font.chars[0]).toMatchObject({ id: 65, char: "A", xadvance: 3 });
  });

  it("accepts lines in any order", () => {
    const lines = SAMPLE_TEXT.trim().split("\r\n");
    expect(readTextFnt([...lines].reverse().join("\n"))).toEqual({
      ...SAMPLE_FONT,
      chars: [...SAMPLE_FONT.chars].reverse(),
    });
  });

  it("ignores unknown tags, unknown keys and lines that aren't tags", () => {
    const text = file([
      "# a comment",
      "= stray",
      "metadata author=\"someone\" tool=hiero",
      "char id=65 x=1 letter=\"A\" unknown=7",
    ]);
    const font = readTextFnt(text);
    expect(font.chars).toHaveLength(1);
    expect(font.chars[0]).toMatchObject({ id: 65, x: 1 });
    expect(font.chars[0]).not.toHaveProperty("letter");
  });

  it("uses the first value when a key repeats", () => {
    expect(readTextFnt(file(["char id=65 x=1 x=2"])).chars[0].x).toBe(1);
  });

  it("uses the first info and common lines when they repeat", () => {
    const font = readTextFnt([INFO, COMMON, 'info face="Second"', "common lineHeight=99"].join("\n"));
    expect(font.info.face).toBe("Test");
    expect(font.common.lineHeight).toBe(20);
  });
});

describe("readTextFnt – values", () => {
  it("reads quoted values with spaces", () => {
    const font = readTextFnt(file([], { info: 'info face="Open Sans Light" unicode=1', page: 'page id=0 file="my font_0.png"' }));
    expect(font.info.face).toBe("Open Sans Light");
    expect(font.pages).toEqual(["my font_0.png"]);
  });

  it("reads unquoted and single-quoted strings", () => {
    const font = readTextFnt(file([], { info: "info face=Arial charset=ANSI", page: "page id=0 file='a b.png'" }));
    expect(font.info.face).toBe("Arial");
    expect(font.pages).toEqual(["a b.png"]);
  });

  it("keeps unescaped quotes inside a quoted value (BMFont doesn't escape)", () => {
    const font = readTextFnt(file([], { info: 'info face="My "Cool" Font" size=12 unicode=1' }));
    expect(font.info.face).toBe('My "Cool" Font');
    expect(font.info.fontSize).toBe(12);
  });

  it("keeps = and other symbols inside a quoted value", () => {
    expect(readTextFnt(file([], { page: 'page id=0 file="a=b c,d.png"' })).pages).toEqual(["a=b c,d.png"]);
  });

  it("runs an unterminated quoted value to the end of the line", () => {
    expect(readTextFnt(file([], { info: 'info unicode=1 face="Open' })).info.face).toBe("Open");
  });

  it("reads an empty quoted value", () => {
    expect(readTextFnt(file([], { info: 'info face="" unicode=1' })).info.face).toBe("");
  });

  it("truncates numbers like strtol does (BMFont's own parser)", () => {
    const char = readTextFnt(file(["char id=65 x=1.9 y=12px width=+3 height=-0"])).chars[0];
    expect(char).toMatchObject({ x: 1, y: 12, width: 3, height: 0 });
    expect(Object.is(char.height, -0)).toBe(false);
  });

  it("uses the default for values that aren't numbers", () => {
    const font = readTextFnt(file(["char id=65 x=abc chnl=?"], { info: "info stretchH=wide aa=" }));
    expect(font.chars[0].x).toBe(0);
    expect(font.chars[0].chnl).toBe(15);
    expect(font.info.stretchH).toBe(100);
    expect(font.info.aa).toBe(1);
  });

  it("keeps values outside the binary ranges", () => {
    const font = readTextFnt(file(["char id=70000 x=-5 xadvance=40000"], { info: "info spacing=-2,-2 size=99999 unicode=1" }));
    expect(font.info.spacing).toEqual({ horizontal: -2, vertical: -2 });
    expect(font.info.fontSize).toBe(99999);
    expect(font.chars[0]).toMatchObject({ id: 70000, x: -5, xadvance: 40000 });
  });

  it("reads negative ids as their uint32 value, like the binary format stores them", () => {
    const font = readTextFnt(file(["char id=-1", "char id=-2", "kerning first=-1 second=-2 amount=1"]));
    expect(font.chars.map(c => c.id)).toEqual([0xffffffff, 0xfffffffe]);
    expect(font.kernings[0]).toMatchObject({ first: 0xffffffff, second: 0xfffffffe });
  });

  it.each([
    ["1", true], ["0", false], ["2", true], ["true", true], ["TRUE", true], ["yes", true],
    ["false", false], ["no", false], ["", false],
  ])("reads the boolean %j as %s", (value, expected) => {
    const font = readTextFnt(`info bold=${value} unicode=1\ncommon packed=${value}`);
    expect(font.info.bold).toBe(expected);
    expect(font.common.packed).toBe(expected);
  });

  it("reads padding and spacing lists, filling missing entries with 0", () => {
    const font = readTextFnt(file([], { info: "info padding=1,2,3,4 spacing=5,6" }));
    expect(font.info.padding).toEqual({ up: 1, right: 2, down: 3, left: 4 });
    expect(font.info.spacing).toEqual({ horizontal: 5, vertical: 6 });
    const partial = readTextFnt(file([], { info: "info padding=7,8 spacing=9" }));
    expect(partial.info.padding).toEqual({ up: 7, right: 8, down: 0, left: 0 });
    expect(partial.info.spacing).toEqual({ horizontal: 9, vertical: 0 });
  });

  it("reads fixedHeight, which BMFont doesn't write but writeTextFnt can", () => {
    expect(readTextFnt(file([], { info: "info fixedHeight=1" })).info.fixedHeight).toBe(true);
    expect(readTextFnt(file([])).info.fixedHeight).toBe(false);
  });
});

describe("readTextFnt – missing values", () => {
  it("fills keys that are missing with BMFont's defaults", () => {
    const font = readTextFnt("info\ncommon\nchar id=65\nkerning");
    expect(font.info).toEqual({
      fontSize: 0, smooth: false, unicode: false, italic: false, bold: false, fixedHeight: false,
      charSet: 0, stretchH: 100, aa: 1,
      padding: { up: 0, right: 0, down: 0, left: 0 },
      spacing: { horizontal: 0, vertical: 0 },
      outline: 0, face: "",
    });
    expect(font.common).toEqual({
      lineHeight: 0, base: 0, scaleW: 0, scaleH: 0, pages: 0,
      packed: false, alphaChnl: 0, redChnl: 0, greenChnl: 0, blueChnl: 0,
    });
    expect(font.chars[0]).toEqual({
      id: 65, char: "A", x: 0, y: 0, width: 0, height: 0, xoffset: 0, yoffset: 0, xadvance: 0, page: 0, chnl: 15,
    });
    expect(font.kernings[0]).toEqual({ first: 0, firstChar: "\0", second: 0, secondChar: "\0", amount: 0 });
  });

  it("reads files from BMFont versions before outline, packed and the channels existed", () => {
    const old = readTextFnt([
      'info face="Arial" size=32 bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=1 aa=1 padding=0,0,0,0 spacing=1,1',
      "common lineHeight=32 base=26 scaleW=256 scaleH=256 pages=1",
      'page id=0 file="arial_0.png"',
      "char id=65 x=0 y=0 width=19 height=20 xoffset=-1 yoffset=6 xadvance=17 page=0",
    ].join("\n"));
    expect(old.info.outline).toBe(0);
    expect(old.common).toMatchObject({ packed: false, alphaChnl: 0, redChnl: 0, greenChnl: 0, blueChnl: 0 });
    expect(old.chars[0].chnl).toBe(15);
  });

  it("counts the page lines when common has no pages key", () => {
    expect(readTextFnt(file(['page id=1 file="b.png"'], { common: "common lineHeight=1" })).common.pages).toBe(2);
  });

  it("keeps a pages value that disagrees with the page lines", () => {
    expect(readTextFnt(file([], { common: "common pages=3" })).common.pages).toBe(3);
  });

  it("reads a file with no info line", () => {
    const font = readTextFnt([COMMON, PAGE, "char id=65"].join("\n"));
    expect(font.info.face).toBe("");
    expect(font.common.lineHeight).toBe(20);
    expect(font.chars).toHaveLength(1);
  });

  it("reads a file with no common line", () => {
    const font = readTextFnt([INFO, "char id=65"].join("\n"));
    expect(font.info.face).toBe("Test");
    expect(font.common.lineHeight).toBe(0);
  });

  it("returns no chars, kernings or pages when there are none", () => {
    const font = readTextFnt(INFO);
    expect(font.pages).toEqual([]);
    expect(font.chars).toEqual([]);
    expect(font.kernings).toEqual([]);
  });
});

describe("readTextFnt – counts and pages", () => {
  it("ignores chars count and kernings count, reading every line", () => {
    const font = readTextFnt(file(["chars count=99", "char id=65", "char id=66", "kernings count=0", "kerning first=65 second=66 amount=-1"]));
    expect(font.chars).toHaveLength(2);
    expect(font.kernings).toHaveLength(1);
  });

  it("reads chars and kernings without count lines", () => {
    const font = readTextFnt(file(["char id=65", "kerning first=65 second=65 amount=1"]));
    expect(font.chars).toHaveLength(1);
    expect(font.kernings).toHaveLength(1);
  });

  it("places pages by id, whatever order their lines are in", () => {
    const font = readTextFnt([INFO, 'page id=2 file="c.png"', 'page id=0 file="a.png"', 'page id=1 file="b.png"'].join("\n"));
    expect(font.pages).toEqual(["a.png", "b.png", "c.png"]);
  });

  it("leaves an empty name where a page id is skipped", () => {
    const font = readTextFnt([INFO, 'page id=0 file="a.png"', 'page id=2 file="c.png"'].join("\n"));
    expect(font.pages).toEqual(["a.png", "", "c.png"]);
  });

  it("uses the line position for a page without a usable id", () => {
    const font = readTextFnt([INFO, 'page file="a.png"', 'page id=-4 file="b.png"', 'page id=x file="c.png"'].join("\n"));
    expect(font.pages).toEqual(["a.png", "b.png", "c.png"]);
  });

  it("keeps the first page when an id repeats", () => {
    const font = readTextFnt([INFO, 'page id=0 file="a.png"', 'page id=0 file="b.png"'].join("\n"));
    expect(font.pages).toEqual(["a.png"]);
  });
});

describe("readTextFnt – charset and char text", () => {
  it.each([
    ["", 0], ["ANSI", 0], ["DEFAULT", 1], ["SYMBOL", 2], ["MAC", 77], ["SHIFTJIS", 128], ["HANGUL", 129],
    ["JOHAB", 130], ["GB2312", 134], ["CHINESEBIG5", 136], ["GREEK", 161], ["TURKISH", 162],
    ["VIETNAMESE", 163], ["HEBREW", 177], ["ARABIC", 178], ["BALTIC", 186], ["RUSSIAN", 204],
    ["THAI", 222], ["EASTEUROPE", 238], ["OEM", 255],
  ])("reads charset %j as %i", (name, id) => {
    expect(readTextFnt(`info charset="${name}" unicode=0`).info.charSet).toBe(id);
  });

  it.each([
    ["shiftjis", 128], ["SHIFTJIS_CHARSET", 128], [" Russian ", 204], ["134", 134], ["7", 7], ["NOT-A-CHARSET", 0],
  ])("reads the charset spelling %j as %i", (name, id) => {
    expect(readTextFnt(`info charset="${name}"`).info.charSet).toBe(id);
  });

  it("decodes ids in the font's code page when it isn't unicode", () => {
    const font = readTextFnt(['info charset="SHIFTJIS" unicode=0', "char id=33440", "char id=65"].join("\n"));
    expect(font.chars.map(c => c.char)).toEqual(["あ", "A"]);
  });

  it("decodes ids as windows-1252 for an ANSI font", () => {
    expect(readTextFnt('info charset="ANSI" unicode=0\nchar id=128').chars[0].char).toBe("€");
  });

  it("decodes ids as Unicode for unicode=0 with an empty charset, as Hiero writes", () => {
    const font = readTextFnt('info charset="" unicode=0\nchar id=8364\nkerning first=8364 second=65 amount=-1');
    expect(font.info.unicode).toBe(false);
    expect(font.info.charSet).toBe(0);
    expect(font.chars[0].char).toBe("€");
    expect(font.kernings[0]).toMatchObject({ firstChar: "€", secondChar: "A" });
  });

  it("decodes ids as Unicode when unicode is set, whatever the charset", () => {
    expect(readTextFnt('info charset="SHIFTJIS" unicode=1\nchar id=33440').chars[0].char).toBe(String.fromCodePoint(33440));
  });

  it("gives an empty char for ids that aren't code points", () => {
    expect(readTextFnt("info unicode=1\nchar id=1114112\nchar id=-1").chars.map(c => c.char)).toEqual(["", ""]);
  });

  it("reads an empty value followed by another key as empty", () => {
    const font = readTextFnt("info bold= italic=1 face= size=3\ncommon");
    expect(font.info).toMatchObject({ bold: false, italic: true, face: "", fontSize: 3 });
  });
});

describe("readTextFnt – errors", () => {
  it("throws when the text has no info or common line", () => {
    expect(() => readTextFnt("")).toThrow("readTextFnt: not a BMFont text file (no info or common line)");
    expect(() => readTextFnt("char id=65\nkerning first=1")).toThrow(/no info or common line/);
  });

  it("points to readXmlFnt for an XML font", () => {
    expect(() => readTextFnt(SAMPLE_XML)).toThrow("readTextFnt: this is an XML font; use readXmlFnt");
  });

  it("points to readFnt for a binary font", () => {
    expect(() => readTextFnt(writeFnt(SAMPLE_FONT))).toThrow("readTextFnt: this is a binary font; use readFnt");
  });
});
