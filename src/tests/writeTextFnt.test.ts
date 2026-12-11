import * as fs from "fs";
import * as path from "path";
import { describe, it, expect } from "vitest";
import { writeTextFnt } from "../writeTextFnt.js";
import { readTextFnt } from "../readTextFnt.js";
import { readFnt } from "../readFnt.js";
import { writeFnt } from "../writeFnt.js";
import {
  FONTS, NONCONFORMING, FIXTURES, readFixture, glyph, makeFont,
  SAMPLE_FONT, SAMPLE_TEXT, STRICT_CASES, ALWAYS_CASES,
} from "./helpers.js";

const lines = (text: string) => text.split("\r\n").slice(0, -1);
const infoLine = (text: string) => lines(text)[0];

describe("writeTextFnt – BMFont layout", () => {
  it("writes byte for byte what BMFont writes", () => {
    expect(writeTextFnt(SAMPLE_FONT)).toBe(SAMPLE_TEXT);
  });

  it("returns a string ending in CRLF, with only CRLF line endings", () => {
    const out = writeTextFnt(makeFont());
    expect(typeof out).toBe("string");
    expect(out.endsWith("\r\n")).toBe(true);
    expect(out.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("writes the tags in BMFont's order: info, common, pages, chars, kernings", () => {
    const font = makeFont({
      pages: ["a_0.png", "a_1.png"],
      kernings: [{ first: 65, firstChar: "A", second: 86, secondChar: "V", amount: -1 }],
    });
    expect(lines(writeTextFnt(font)).map(l => l.split(" ")[0])).toEqual(
      ["info", "common", "page", "page", "chars", "char", "char", "kernings", "kerning"],
    );
  });

  it("writes one page line per page, numbered from 0", () => {
    const out = writeTextFnt(makeFont({ pages: ["a_0.png", "a_1.png", "a_2.png"] }));
    expect(lines(out).filter(l => l.startsWith("page "))).toEqual([
      'page id=0 file="a_0.png"', 'page id=1 file="a_1.png"', 'page id=2 file="a_2.png"',
    ]);
  });

  it("writes chars count even when there are no chars", () => {
    expect(lines(writeTextFnt(makeFont({ chars: [] })))).toContain("chars count=0");
  });

  it("leaves out the kerning lines when there are no pairs, as BMFont does", () => {
    expect(writeTextFnt(makeFont())).not.toMatch(/kerning/);
  });

  it("pads char and kerning columns like printf, so long values push the next key along", () => {
    const font = makeFont({
      common: { scaleW: 65535, scaleH: 65535 },
      chars: [glyph(123456, { x: 65000, xoffset: -1234, xadvance: 7 }), glyph(65)],
      kernings: [{ first: 123456, firstChar: "", second: 65, secondChar: "A", amount: -32768 }],
    });
    const out = lines(writeTextFnt(font));
    expect(out).toContain("char id=123456 x=65000 y=0     width=1     height=1     xoffset=-1234 yoffset=0     xadvance=7     page=0  chnl=15");
    expect(out).toContain("kerning first=123456 second=65  amount=-32768");
  });

  it("writes booleans as 0 and 1", () => {
    const font = makeFont({ info: { bold: true, italic: true, smooth: false, unicode: true }, common: { packed: false } });
    expect(infoLine(writeTextFnt(font))).toMatch(/ bold=1 italic=1 .* unicode=1 .* smooth=0 /);
  });

  it("writes padding as up,right,down,left and spacing as horizontal,vertical", () => {
    const font = makeFont({ info: { padding: { up: 1, right: 2, down: 3, left: 4 }, spacing: { horizontal: 5, vertical: 6 } } });
    expect(infoLine(writeTextFnt(font))).toContain(" padding=1,2,3,4 spacing=5,6 ");
  });

  it("writes a negative size as given", () => {
    expect(infoLine(writeTextFnt(makeFont({ info: { fontSize: -24 } })))).toContain(" size=-24 ");
  });
});

describe("writeTextFnt – fields BMFont writes differently", () => {
  it.each([
    [true, 0, ""],
    [false, 0, "ANSI"],
    [false, 128, "SHIFTJIS"],
    [false, 77, "MAC"],
    [false, 255, "OEM"],
    [false, 99, "99"],
    [true, 2, "SYMBOL"],
  ])("unicode=%s charSet=%i writes charset=%j and reads it back", (unicode, charSet, name) => {
    const font = makeFont({ info: { unicode, charSet }, chars: [] });
    const out = writeTextFnt(font);
    expect(infoLine(out)).toContain(` charset="${name}" `);
    expect(readTextFnt(out).info.charSet).toBe(charSet);
  });

  it("adds fixedHeight=1 only when it is set, since BMFont never writes it", () => {
    expect(infoLine(writeTextFnt(makeFont()))).not.toContain("fixedHeight");
    const out = writeTextFnt(makeFont({ info: { fixedHeight: true } }));
    expect(infoLine(out)).toMatch(/ outline=0 fixedHeight=1$/);
    expect(readTextFnt(out).info.fixedHeight).toBe(true);
  });

  it("writes the invalid-char glyph 0xFFFFFFFF as -1, as BMFont does", () => {
    expect(lines(writeTextFnt(makeFont({ chars: [glyph(0xffffffff)] })))).toContain(
      "char id=-1   x=0     y=0     width=1     height=1     xoffset=0     yoffset=0     xadvance=1     page=0  chnl=15",
    );
  });

  it("ignores the derived char, firstChar and secondChar text", () => {
    const font = makeFont({ kernings: [{ first: 65, firstChar: "x", second: 86, secondChar: "y", amount: 1 }] });
    font.chars[0].char = "z";
    const back = readTextFnt(writeTextFnt(font));
    expect(back.chars[0].char).toBe("A");
    expect(back.kernings[0]).toMatchObject({ firstChar: "A", secondChar: "V" });
  });
});

describe("writeTextFnt – round trips", () => {
  it.each(FIXTURES)("%s: reads back equal to readFnt", (name) => {
    const font = readFixture(name);
    expect(readTextFnt(writeTextFnt(font))).toEqual(font);
  });

  it.each(FIXTURES)("%s: binary → text → binary gives the original bytes", (name) => {
    const bytes = new Uint8Array(fs.readFileSync(path.join(FONTS, name)));
    const text = writeTextFnt(readFnt(bytes));
    expect(writeFnt(readTextFnt(text))).toEqual(bytes);
    expect(writeTextFnt(readTextFnt(text))).toBe(text);
  });

  it("keeps every field through a round trip, including flags BMFont leaves out", () => {
    const font = makeFont({
      info: {
        face: "Ünïcödé Fönt ✓", fontSize: -17, smooth: false, unicode: false, italic: true, bold: true,
        fixedHeight: true, charSet: 204, stretchH: 150, aa: 4,
        padding: { up: 1, right: 2, down: 3, left: 4 }, spacing: { horizontal: 5, vertical: 6 }, outline: 2,
      },
      common: { lineHeight: 33, base: 27, scaleW: 512, scaleH: 256, packed: true, alphaChnl: 1, redChnl: 2, greenChnl: 3, blueChnl: 4 },
      pages: ["p_0.png", "p_1.png"],
      chars: [
        { id: 0xc0, char: "А", x: 1, y: 2, width: 3, height: 4, xoffset: -5, yoffset: -6, xadvance: 7, page: 1, chnl: 4 },
        { id: 0xffffffff, char: "", x: 10, y: 20, width: 30, height: 40, xoffset: 0, yoffset: 0, xadvance: 9, page: 0, chnl: 8 },
      ],
      kernings: [{ first: 0xc0, firstChar: "А", second: 0xffffffff, secondChar: "", amount: -3 }],
    });
    expect(readTextFnt(writeTextFnt(font))).toEqual(font);
  });
});

describe("writeTextFnt – validation", () => {
  it.each(STRICT_CASES)("refuses %s by default", (_, font, message) => {
    expect(() => writeTextFnt(font)).toThrow(message);
  });

  it.each(STRICT_CASES)("writes %s with { strict: false }, and reads it back", (_, font) => {
    const back = readTextFnt(writeTextFnt(font, { strict: false }));
    expect(back).toEqual({ ...font, chars: back.chars.map((c, i) => ({ ...font.chars[i], char: c.char })) });
  });

  it.each(ALWAYS_CASES)("refuses %s even with { strict: false }", (_, font, message) => {
    expect(() => writeTextFnt(font)).toThrow(message);
    expect(() => writeTextFnt(font, { strict: false })).toThrow(message);
  });

  it("names strict:false in strict-only errors", () => {
    expect(() => writeTextFnt(makeFont({ common: { pages: 2 } }))).toThrow("(pass { strict: false } to write it anyway)");
  });

  it("refuses a line break in a name, even with { strict: false }", () => {
    for (const font of [makeFont({ info: { face: "A\nB" } }), makeFont({ pages: ["a\r.png"] })])
      expect(() => writeTextFnt(font, { strict: false })).toThrow(/must not contain a line break/);
  });

  it("refuses a double quote in a name by default, since nothing in the format escapes it", () => {
    expect(() => writeTextFnt(makeFont({ info: { face: 'My "Cool" Font' } }))).toThrow(
      /info\.face contains a double quote, which the text format cannot escape/,
    );
    expect(() => writeTextFnt(makeFont({ pages: ['a".png'] }))).toThrow(/pages\[0\] contains a double quote/);
  });

  it("writes a double quote with { strict: false }, which readTextFnt still reads", () => {
    const font = makeFont({ info: { face: 'My "Cool" Font' } });
    expect(readTextFnt(writeTextFnt(font, { strict: false })).info.face).toBe('My "Cool" Font');
  });

  it("reports a range error before a spec error, like writeFnt", () => {
    const font = makeFont({ common: { alphaChnl: 300 } });
    expect(() => writeTextFnt(font)).toThrow(RangeError);
  });

  it("checks the binary ranges in strict mode, so the output also converts to binary", () => {
    expect(() => writeTextFnt(makeFont({ info: { fontSize: 40000 } }))).toThrow(/info\.fontSize must be an integer in the int16 range/);
  });

  it("does not require page names of the same length, which only the binary layout needs", () => {
    const font = makeFont({ pages: ["a.png", "longer.png"] });
    expect(readTextFnt(writeTextFnt(font)).pages).toEqual(["a.png", "longer.png"]);
    expect(() => writeFnt(font)).toThrow(/same byte length/);
  });

  it("accepts the edge values the spec allows", () => {
    const font = makeFont({
      common: { scaleW: 10, scaleH: 10 },
      chars: [glyph(0x10ffff, { x: 9, y: 9 }), glyph(0xffffffff), glyph(0)],
      kernings: [
        { first: 0, firstChar: "\0", second: 0x10ffff, secondChar: "", amount: 0 },
        { first: 0x10ffff, firstChar: "", second: 0, secondChar: "\0", amount: -32768 },
      ],
    });
    expect(() => writeTextFnt(font)).not.toThrow();
  });
});

describe("writeTextFnt – non-conforming originals", () => {
  const originals = fs.readdirSync(NONCONFORMING).filter(f => f.endsWith(".fnt"));

  it.each(originals)("%s: refused by default", (name) => {
    expect(() => writeTextFnt(readFixture(name, NONCONFORMING))).toThrow(/pass \{ strict: false \}/);
  });

  it.each(originals)("%s: round-trips with { strict: false }", (name) => {
    const font = readFixture(name, NONCONFORMING);
    expect(readTextFnt(writeTextFnt(font, { strict: false }))).toEqual(font);
  });
});
