import * as fs from "fs";
import * as path from "path";
import { describe, it, expect } from "vitest";
import { writeXmlFnt } from "../writeXmlFnt.js";
import { readXmlFnt } from "../readXmlFnt.js";
import { writeTextFnt } from "../writeTextFnt.js";
import { readTextFnt } from "../readTextFnt.js";
import { readFnt } from "../readFnt.js";
import { writeFnt } from "../writeFnt.js";
import {
  FONTS, NONCONFORMING, FIXTURES, readFixture, glyph, makeFont,
  SAMPLE_FONT, SAMPLE_XML, STRICT_CASES, ALWAYS_CASES,
} from "./helpers.js";

const lines = (xml: string) => xml.split("\r\n").slice(0, -1);
const infoLine = (xml: string) => lines(xml).find(l => l.startsWith("  <info "))!;

describe("writeXmlFnt – BMFont layout", () => {
  it("writes byte for byte what BMFont writes", () => {
    expect(writeXmlFnt(SAMPLE_FONT)).toBe(SAMPLE_XML);
  });

  it("returns a string ending in CRLF, with only CRLF line endings", () => {
    const out = writeXmlFnt(makeFont());
    expect(typeof out).toBe("string");
    expect(out.endsWith("</font>\r\n")).toBe(true);
    expect(out.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("writes the elements in BMFont's order and nesting", () => {
    const font = makeFont({
      pages: ["a_0.png", "a_1.png"],
      kernings: [{ first: 65, firstChar: "A", second: 86, secondChar: "V", amount: -1 }],
    });
    expect(lines(writeXmlFnt(font)).map(l => l.match(/^\s*<\/?[\w?]+/)![0])).toEqual([
      "<?xml", "<font", "  <info", "  <common",
      "  <pages", "    <page", "    <page", "  </pages",
      "  <chars", "    <char", "    <char", "  </chars",
      "  <kernings", "    <kerning", "  </kernings",
      "</font",
    ]);
  });

  it("writes an empty chars element when there are no chars", () => {
    expect(lines(writeXmlFnt(makeFont({ chars: [] })))).toEqual(expect.arrayContaining(['  <chars count="0">', "  </chars>"]));
  });

  it("leaves out the kernings element when there are no pairs, as BMFont does", () => {
    expect(writeXmlFnt(makeFont())).not.toMatch(/kerning/);
  });

  it("writes booleans as 0 and 1, padding and spacing as lists", () => {
    const font = makeFont({
      info: { bold: true, smooth: false, padding: { up: 1, right: 2, down: 3, left: 4 }, spacing: { horizontal: 5, vertical: 6 } },
    });
    expect(infoLine(writeXmlFnt(font))).toMatch(/ bold="1" .* smooth="0" .* padding="1,2,3,4" spacing="5,6" /);
  });

  it("writes the invalid-char glyph 0xFFFFFFFF as -1, as BMFont does", () => {
    expect(writeXmlFnt(makeFont({ chars: [glyph(0xffffffff)] }))).toContain('<char id="-1" ');
  });
});

describe("writeXmlFnt – escaping", () => {
  it("escapes markup characters in names, which BMFont doesn't", () => {
    const font = makeFont({ info: { face: `Tom & "Jerry" <b>` }, pages: ["a&b.png"] });
    const out = writeXmlFnt(font);
    expect(infoLine(out)).toContain(' face="Tom &amp; &quot;Jerry&quot; &lt;b&gt;" ');
    expect(out).toContain('file="a&amp;b.png"');
    expect(readXmlFnt(out)).toEqual(font);
  });

  it("escapes tabs and line breaks so they survive attribute normalization", () => {
    const font = makeFont({ info: { face: "a\tb\nc\r\nd" } });
    const out = writeXmlFnt(font);
    expect(infoLine(out)).toContain(' face="a&#9;b&#10;c&#13;&#10;d" ');
    expect(readXmlFnt(out).info.face).toBe("a\tb\nc\r\nd");
  });

  it("allows a double quote in strict mode, since XML can escape it", () => {
    expect(() => writeXmlFnt(makeFont({ info: { face: 'My "Cool" Font' } }))).not.toThrow();
  });

  it("writes characters outside the BMP as they are", () => {
    const font = makeFont({ info: { face: "Emoji 😀" } });
    expect(readXmlFnt(writeXmlFnt(font)).info.face).toBe("Emoji 😀");
  });

  it.each([
    ["a control character", "a\u0001b", "U+0001"],
    ["a lone surrogate", "a\uD800b", "U+D800"],
    ["U+FFFE", "a￾b", "U+FFFE"],
  ])("refuses %s in a name, even with { strict: false }", (_, face, code) => {
    const font = makeFont({ info: { face } });
    expect(() => writeXmlFnt(font, { strict: false })).toThrow(`info.face contains ${code}, which XML 1.0 cannot hold`);
  });
});

describe("writeXmlFnt – fields BMFont writes differently", () => {
  it.each([
    [true, 0, ""],
    [false, 0, "ANSI"],
    [false, 136, "CHINESEBIG5"],
    [false, 42, "42"],
    [true, 1, "DEFAULT"],
  ])("unicode=%s charSet=%i writes charset=%j and reads it back", (unicode, charSet, name) => {
    const out = writeXmlFnt(makeFont({ info: { unicode, charSet }, chars: [] }));
    expect(infoLine(out)).toContain(` charset="${name}" `);
    expect(readXmlFnt(out).info.charSet).toBe(charSet);
  });

  it('adds fixedHeight="1" only when it is set, since BMFont never writes it', () => {
    expect(infoLine(writeXmlFnt(makeFont()))).not.toContain("fixedHeight");
    const out = writeXmlFnt(makeFont({ info: { fixedHeight: true } }));
    expect(infoLine(out)).toMatch(/ outline="0" fixedHeight="1"\/>$/);
    expect(readXmlFnt(out).info.fixedHeight).toBe(true);
  });
});

describe("writeXmlFnt – round trips", () => {
  it.each(FIXTURES)("%s: reads back equal to readFnt", (name) => {
    const font = readFixture(name);
    expect(readXmlFnt(writeXmlFnt(font))).toEqual(font);
  });

  it.each(FIXTURES)("%s: binary → XML → text → binary gives the original bytes", (name) => {
    const bytes = new Uint8Array(fs.readFileSync(path.join(FONTS, name)));
    const xml = writeXmlFnt(readFnt(bytes));
    const text = writeTextFnt(readXmlFnt(xml));
    expect(writeFnt(readTextFnt(text))).toEqual(bytes);
    expect(writeXmlFnt(readTextFnt(text))).toBe(xml);
  });

  it("keeps every field through a round trip, including flags BMFont leaves out", () => {
    const font = makeFont({
      info: {
        face: "Ünïcödé Fönt", fontSize: -17, smooth: false, unicode: false, italic: true, bold: true,
        fixedHeight: true, charSet: 128, stretchH: 150, aa: 4,
        padding: { up: 1, right: 2, down: 3, left: 4 }, spacing: { horizontal: 5, vertical: 6 }, outline: 2,
      },
      common: { lineHeight: 33, base: 27, scaleW: 512, scaleH: 256, packed: true, alphaChnl: 1, redChnl: 2, greenChnl: 3, blueChnl: 4 },
      pages: ["p_0.png", "p_1.png"],
      chars: [
        { id: 0x82a0, char: "あ", x: 1, y: 2, width: 3, height: 4, xoffset: -5, yoffset: -6, xadvance: 7, page: 1, chnl: 4 },
        { id: 0xffffffff, char: "", x: 10, y: 20, width: 30, height: 40, xoffset: 0, yoffset: 0, xadvance: 9, page: 0, chnl: 8 },
      ],
      kernings: [{ first: 0x82a0, firstChar: "あ", second: 0xffffffff, secondChar: "", amount: -3 }],
    });
    expect(readXmlFnt(writeXmlFnt(font))).toEqual(font);
  });
});

describe("writeXmlFnt – validation", () => {
  it.each(STRICT_CASES)("refuses %s by default", (_, font, message) => {
    expect(() => writeXmlFnt(font)).toThrow(message);
  });

  it.each(STRICT_CASES)("writes %s with { strict: false }, and reads it back", (_, font) => {
    const back = readXmlFnt(writeXmlFnt(font, { strict: false }));
    expect(back).toEqual({ ...font, chars: back.chars.map((c, i) => ({ ...font.chars[i], char: c.char })) });
  });

  it.each(ALWAYS_CASES)("refuses %s even with { strict: false }", (_, font, message) => {
    expect(() => writeXmlFnt(font)).toThrow(message);
    expect(() => writeXmlFnt(font, { strict: false })).toThrow(message);
  });

  it("reports a range error before a spec error, like writeFnt", () => {
    expect(() => writeXmlFnt(makeFont({ common: { alphaChnl: 300 } }))).toThrow(RangeError);
  });

  it("does not require page names of the same length, which only the binary layout needs", () => {
    const font = makeFont({ pages: ["a.png", "longer.png"] });
    expect(readXmlFnt(writeXmlFnt(font)).pages).toEqual(["a.png", "longer.png"]);
  });
});

describe("writeXmlFnt – non-conforming originals", () => {
  const originals = fs.readdirSync(NONCONFORMING).filter(f => f.endsWith(".fnt"));

  it.each(originals)("%s: refused by default", (name) => {
    expect(() => writeXmlFnt(readFixture(name, NONCONFORMING))).toThrow(/pass \{ strict: false \}/);
  });

  it.each(originals)("%s: round-trips with { strict: false }", (name) => {
    const font = readFixture(name, NONCONFORMING);
    expect(readXmlFnt(writeXmlFnt(font, { strict: false }))).toEqual(font);
  });
});
