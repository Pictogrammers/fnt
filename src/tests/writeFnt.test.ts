import * as fs from "fs";
import * as path from "path";
import { describe, it, expect } from "vitest";
import { readFnt } from "../readFnt.js";
import { writeFnt } from "../writeFnt.js";
import type { FntFont, FntChar } from "../shared.js";

const FONTS = path.resolve(__dirname, "fonts");
const fontPath = (name: string) => path.join(FONTS, name);

function readFont(name: string): FntFont {
  return readFnt(fs.readFileSync(fontPath(name)));
}

function glyph(id: number): FntChar {
  const char = Number.isInteger(id) && id >= 0 && id <= 0x10ffff ? String.fromCodePoint(id) : "";
  return { id, char, x: 0, y: 0, width: 1, height: 1, xoffset: 0, yoffset: 0, xadvance: 1, page: 0, chnl: 15 };
}

// Without explicit chars, adds a glyph for every id the kerning pairs use (strict mode requires them)
function makeFont(overrides: Partial<FntFont> = {}): FntFont {
  const pages = overrides.pages ?? ["font.png"];
  const kernIds = [...new Set((overrides.kernings ?? []).flatMap(k => [k.first, k.second]))];
  return {
    info: {
      face: "Test", fontSize: 16, smooth: true, unicode: true,
      italic: false, bold: false, fixedHeight: false,
      charSet: 0, stretchH: 100, aa: 1,
      padding: { up: 0, right: 0, down: 0, left: 0 },
      spacing: { horizontal: 2, vertical: 2 },
      outline: 0,
      ...overrides.info,
    },
    common: {
      lineHeight: 20, base: 16, scaleW: 128, scaleH: 128,
      pages: pages.length,
      packed: false, alphaChnl: 0, redChnl: 0, greenChnl: 0, blueChnl: 0,
      ...overrides.common,
    },
    pages,
    chars: overrides.chars ?? kernIds.map(glyph),
    kernings: overrides.kernings ?? [],
  };
}

// Scans raw output and returns the block type byte for each block
function blockTypes(data: Uint8Array): number[] {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const types: number[] = [];
  let off = 4;
  while (off < data.length) {
    types.push(data[off]);
    off += 5 + v.getUint32(off + 1, true);
  }
  return types;
}

// ---------------------------------------------------------------------------
// Output type and header
// ---------------------------------------------------------------------------

describe("writeFnt – output", () => {
  it("returns a Uint8Array", () => {
    expect(writeFnt(makeFont())).toBeInstanceOf(Uint8Array);
  });

  it("starts with BMF3 magic bytes", () => {
    const out = writeFnt(makeFont());
    expect(out[0]).toBe(0x42);
    expect(out[1]).toBe(0x4d);
    expect(out[2]).toBe(0x46);
    expect(out[3]).toBe(0x03);
  });

  it("is parseable by readFnt", () => {
    expect(() => readFnt(writeFnt(makeFont()))).not.toThrow();
  });

  it("always emits blocks 1-4 in order", () => {
    expect(blockTypes(writeFnt(makeFont()))).toEqual([1, 2, 3, 4]);
  });

  it("encodes correct block sizes in the binary output", () => {
    const out = writeFnt(makeFont({ info: { ...makeFont().info, face: "Test" } }));
    const v = new DataView(out.buffer, out.byteOffset, out.byteLength);
    // Block 1 starts at offset 4
    expect(out[4]).toBe(1);
    const infoSize = v.getUint32(5, true);
    expect(infoSize).toBe(14 + 4 + 1); // 14 fixed + "Test\0" = 19
    // Block 2 immediately follows
    const b2 = 4 + 5 + infoSize;
    expect(out[b2]).toBe(2);
    expect(v.getUint32(b2 + 1, true)).toBe(15); // common block is always 15 bytes
  });
});

// ---------------------------------------------------------------------------
// Block type 1 – info
// ---------------------------------------------------------------------------

describe("writeFnt – info block (block type 1)", () => {
  it("roundtrips face name", () => {
    expect(readFnt(writeFnt(makeFont({ info: { ...makeFont().info, face: "Open Sans" } }))).info.face).toBe("Open Sans");
    expect(readFnt(writeFnt(makeFont({ info: { ...makeFont().info, face: "Hiragino Kaku Gothic Std" } }))).info.face).toBe("Hiragino Kaku Gothic Std");
  });

  it("roundtrips negative fontSize", () => {
    const f = makeFont({ info: { ...makeFont().info, fontSize: -13163 } });
    expect(readFnt(writeFnt(f)).info.fontSize).toBe(-13163);
  });

  it("writes flags in BMFont's bit layout (spec bit 0 = 0x80)", () => {
    const bitField = (flags: Partial<FntFont["info"]>) =>
      writeFnt(makeFont({ info: { ...makeFont().info, smooth: false, unicode: false, ...flags } }))[4 + 5 + 2];
    expect(bitField({})).toBe(0x00);
    expect(bitField({ smooth: true })).toBe(0x80);
    expect(bitField({ unicode: true })).toBe(0x40);
    expect(bitField({ italic: true })).toBe(0x20);
    expect(bitField({ bold: true })).toBe(0x10);
    expect(bitField({ fixedHeight: true })).toBe(0x08);
  });

  it("roundtrips smooth and unicode flags (bits 0-1)", () => {
    const off = makeFont({ info: { ...makeFont().info, smooth: false, unicode: false } });
    expect(readFnt(writeFnt(off)).info).toMatchObject({ smooth: false, unicode: false });
    expect(readFnt(writeFnt(makeFont())).info).toMatchObject({ smooth: true, unicode: true });
  });

  it("roundtrips italic flag (bit 2)", () => {
    const f = makeFont({ info: { ...makeFont().info, italic: true } });
    expect(readFnt(writeFnt(f)).info.italic).toBe(true);
  });

  it("roundtrips bold flag (bit 3)", () => {
    const f = makeFont({ info: { ...makeFont().info, bold: true } });
    expect(readFnt(writeFnt(f)).info.bold).toBe(true);
  });

  it("roundtrips fixedHeight flag (bit 4)", () => {
    const f = makeFont({ info: { ...makeFont().info, fixedHeight: true } });
    expect(readFnt(writeFnt(f)).info.fixedHeight).toBe(true);
  });

  it("roundtrips all bitfield flags set simultaneously", () => {
    const info = { ...makeFont().info, smooth: true, unicode: true, italic: true, bold: true, fixedHeight: true };
    expect(readFnt(writeFnt(makeFont({ info }))).info).toMatchObject(
      { smooth: true, unicode: true, italic: true, bold: true, fixedHeight: true }
    );
  });

  it("roundtrips charSet and stretchH", () => {
    const f = makeFont({ info: { ...makeFont().info, charSet: 255, stretchH: 150 } });
    const result = readFnt(writeFnt(f)).info;
    expect(result.charSet).toBe(255);
    expect(result.stretchH).toBe(150);
  });

  it("roundtrips aa", () => {
    const f = makeFont({ info: { ...makeFont().info, aa: 2 } });
    expect(readFnt(writeFnt(f)).info.aa).toBe(2);
  });

  it("roundtrips padding (up, right, down, left)", () => {
    const f = makeFont({ info: { ...makeFont().info, padding: { up: 1, right: 2, down: 3, left: 4 } } });
    expect(readFnt(writeFnt(f)).info.padding).toEqual({ up: 1, right: 2, down: 3, left: 4 });
  });

  it("roundtrips spacing (horizontal, vertical)", () => {
    const f = makeFont({ info: { ...makeFont().info, spacing: { horizontal: 3, vertical: 5 } } });
    expect(readFnt(writeFnt(f)).info.spacing).toEqual({ horizontal: 3, vertical: 5 });
  });

  it("roundtrips outline thickness", () => {
    const f = makeFont({ info: { ...makeFont().info, outline: 2 } });
    expect(readFnt(writeFnt(f)).info.outline).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Block type 2 – common
// ---------------------------------------------------------------------------

describe("writeFnt – common block (block type 2)", () => {
  it("roundtrips lineHeight, base, scaleW, scaleH", () => {
    const f = makeFont({ common: { lineHeight: 24, base: 19, scaleW: 256, scaleH: 512, pages: 1, packed: false, alphaChnl: 0, redChnl: 0, greenChnl: 0, blueChnl: 0 } });
    const c = readFnt(writeFnt(f)).common;
    expect(c).toMatchObject({ lineHeight: 24, base: 19, scaleW: 256, scaleH: 512 });
  });

  it("roundtrips pages count", () => {
    const f = makeFont({ pages: ["p0.png", "p1.png"], common: { lineHeight: 20, base: 16, scaleW: 128, scaleH: 128, pages: 2, packed: false, alphaChnl: 0, redChnl: 0, greenChnl: 0, blueChnl: 0 } });
    expect(readFnt(writeFnt(f)).common.pages).toBe(2);
  });

  it("writes packed as 0x01 (spec bit 7)", () => {
    const out = writeFnt(makeFont({ common: { ...makeFont().common, packed: true } }));
    const infoSize = new DataView(out.buffer).getUint32(5, true);
    expect(out[4 + 5 + infoSize + 5 + 10]).toBe(0x01);
  });

  it("roundtrips packed flag set", () => {
    const f = makeFont({ common: { ...makeFont().common, packed: true } });
    expect(readFnt(writeFnt(f)).common.packed).toBe(true);
  });

  it("roundtrips packed flag clear", () => {
    const f = makeFont({ common: { ...makeFont().common, packed: false } });
    expect(readFnt(writeFnt(f)).common.packed).toBe(false);
  });

  it("roundtrips all channel fields", () => {
    const f = makeFont({ common: { ...makeFont().common, alphaChnl: 4, redChnl: 1, greenChnl: 2, blueChnl: 3 } });
    expect(readFnt(writeFnt(f)).common).toMatchObject({ alphaChnl: 4, redChnl: 1, greenChnl: 2, blueChnl: 3 });
  });
});

// ---------------------------------------------------------------------------
// Block type 3 – pages
// ---------------------------------------------------------------------------

describe("writeFnt – pages block (block type 3)", () => {
  it("roundtrips a single page filename", () => {
    const f = makeFont({ pages: ["OpenSans-Regular-16.png"] });
    expect(readFnt(writeFnt(f)).pages).toEqual(["OpenSans-Regular-16.png"]);
  });

  it("roundtrips multiple pages with equal-length names", () => {
    const f = makeFont({ pages: ["page0.png", "page1.png"], common: { ...makeFont().common, pages: 2 } });
    expect(readFnt(writeFnt(f)).pages).toEqual(["page0.png", "page1.png"]);
  });

  it("throws on unequal-length names (the spec requires equal lengths)", () => {
    const f = makeFont({ pages: ["a.png", "long-name.png"], common: { ...makeFont().common, pages: 2 } });
    expect(() => writeFnt(f)).toThrow("pages[0] is 5 bytes but pages[1] is 13 bytes");
  });

  it("compares name lengths in UTF-8 bytes", () => {
    const f = makeFont({ pages: ["é.png", "ab.png"], common: { ...makeFont().common, pages: 2 } });
    expect(readFnt(writeFnt(f)).pages).toEqual(["é.png", "ab.png"]);
  });

  it("throws on empty page names or names containing a null", () => {
    expect(() => writeFnt(makeFont({ pages: [""] }))).toThrow("Page names must not be empty");
    expect(() => writeFnt(makeFont({ pages: ["a\0b"] }))).toThrow("pages[0] must not contain a null character");
  });

  it("throws when common.pages does not match the number of page names", () => {
    const f = makeFont({ pages: ["x.png"], common: { ...makeFont().common, pages: 7 } });
    expect(() => writeFnt(f)).toThrow("common.pages (7) must equal pages.length (1)");
  });

  it("writes an empty pages block when there are no pages", () => {
    expect(readFnt(writeFnt(makeFont({ pages: [] }))).pages).toEqual([]);
  });

  it("encodes pages block sized as p * stride bytes", () => {
    const f = makeFont({ pages: ["ab.png", "cd.png"], common: { ...makeFont().common, pages: 2 } });
    const out = writeFnt(f);
    const v = new DataView(out.buffer, out.byteOffset, out.byteLength);
    let off = 4;
    while (off < out.length && out[off] !== 3) off += 5 + v.getUint32(off + 1, true);
    const blockSize = v.getUint32(off + 1, true);
    // "ab.png" and "cd.png" are both 6 chars, stride = 7; 2 * 7 = 14
    expect(blockSize).toBe(14);
  });
});

// ---------------------------------------------------------------------------
// Block type 4 – chars
// ---------------------------------------------------------------------------

describe("writeFnt – chars block (block type 4)", () => {
  const sampleChars = [
    { id: 65, char: "A", x: 10, y: 20, width: 12, height: 14, xoffset: -1, yoffset: 6, xadvance: 11, page: 0, chnl: 15 },
    { id: 66, char: "B", x: 24, y: 20, width: 11, height: 14, xoffset:  0, yoffset: 6, xadvance: 12, page: 0, chnl: 15 },
  ];

  it("roundtrips char count (blockSize / 20)", () => {
    const f = makeFont({ chars: sampleChars });
    expect(readFnt(writeFnt(f)).chars).toHaveLength(2);
  });

  it("roundtrips id, x, y, width, height", () => {
    const f = makeFont({ chars: [sampleChars[0]] });
    const c = readFnt(writeFnt(f)).chars[0];
    expect(c).toMatchObject({ id: 65, x: 10, y: 20, width: 12, height: 14 });
  });

  it("roundtrips signed xoffset and yoffset", () => {
    const ch = { ...sampleChars[0], xoffset: -3, yoffset: -2 };
    expect(readFnt(writeFnt(makeFont({ chars: [ch] }))).chars[0]).toMatchObject({ xoffset: -3, yoffset: -2 });
  });

  it("roundtrips signed xadvance", () => {
    const ch = { ...sampleChars[0], xadvance: -1 };
    expect(readFnt(writeFnt(makeFont({ chars: [ch] }))).chars[0].xadvance).toBe(-1);
  });

  it("roundtrips page and chnl", () => {
    const ch = { ...sampleChars[0], page: 1, chnl: 8 };
    const f = makeFont({ pages: ["p0.png", "p1.png"], chars: [ch], common: { ...makeFont().common, pages: 2, packed: true } });
    expect(readFnt(writeFnt(f)).chars[0]).toMatchObject({ page: 1, chnl: 8 });
  });

  it("roundtrips char unicode mapping", () => {
    expect(readFnt(writeFnt(makeFont({ chars: [sampleChars[0]] }))).chars[0].char).toBe("A");
  });

  it("roundtrips a 4-byte unicode code point", () => {
    const emoji = { id: 0x1f600, char: "😀", x: 0, y: 0, width: 20, height: 20, xoffset: 0, yoffset: 0, xadvance: 20, page: 0, chnl: 15 };
    const c = readFnt(writeFnt(makeFont({ chars: [emoji] }))).chars[0];
    expect(c.id).toBe(0x1f600);
    expect(c.char).toBe("😀");
  });

  it("handles empty chars array", () => {
    expect(readFnt(writeFnt(makeFont({ chars: [] }))).chars).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Block type 5 – kernings
// ---------------------------------------------------------------------------

describe("writeFnt – kernings block (block type 5)", () => {
  it("omits block 5 when kernings is empty", () => {
    expect(blockTypes(writeFnt(makeFont({ kernings: [] })))).toEqual([1, 2, 3, 4]);
  });

  it("includes block 5 when kernings is non-empty", () => {
    const f = makeFont({ kernings: [{ first: 84, firstChar: "T", second: 97, secondChar: "a", amount: -1 }] });
    expect(blockTypes(writeFnt(f))).toEqual([1, 2, 3, 4, 5]);
  });

  it("roundtrips first, second, firstChar, secondChar", () => {
    const f = makeFont({ kernings: [{ first: 89, firstChar: "Y", second: 65, secondChar: "A", amount: -2 }] });
    const k = readFnt(writeFnt(f)).kernings[0];
    expect(k).toMatchObject({ first: 89, firstChar: "Y", second: 65, secondChar: "A" });
  });

  it("roundtrips negative kerning amount", () => {
    const f = makeFont({ kernings: [{ first: 80, firstChar: "P", second: 44, secondChar: ",", amount: -2 }] });
    expect(readFnt(writeFnt(f)).kernings[0].amount).toBe(-2);
  });

  it("roundtrips positive kerning amount", () => {
    const f = makeFont({ kernings: [{ first: 40, firstChar: "(", second: 74, secondChar: "J", amount: 1 }] });
    expect(readFnt(writeFnt(f)).kernings[0].amount).toBe(1);
  });

  it("roundtrips multiple kerning pairs preserving order", () => {
    const pairs = [
      { first: 84, firstChar: "T", second: 97,  secondChar: "a", amount: -1 },
      { first: 89, firstChar: "Y", second: 65,  secondChar: "A", amount: -2 },
      { first: 40, firstChar: "(", second: 74,  secondChar: "J", amount:  1 },
    ];
    expect(readFnt(writeFnt(makeFont({ kernings: pairs }))).kernings).toEqual(pairs);
  });
});

// ---------------------------------------------------------------------------
// Value validation
// ---------------------------------------------------------------------------

describe("writeFnt – value validation", () => {
  const char = { id: 65, char: "A", x: 0, y: 0, width: 1, height: 1, xoffset: 0, yoffset: 0, xadvance: 1, page: 0, chnl: 15 };
  const kern = { first: 65, firstChar: "A", second: 66, secondChar: "B", amount: 0 };

  it.each([
    ["info.fontSize", { info: { ...makeFont().info, fontSize: 32768 } }],
    ["info.charSet", { info: { ...makeFont().info, charSet: 256 } }],
    ["info.stretchH", { info: { ...makeFont().info, stretchH: -1 } }],
    ["info.padding.up", { info: { ...makeFont().info, padding: { up: 256, right: 0, down: 0, left: 0 } } }],
    ["info.spacing.vertical", { info: { ...makeFont().info, spacing: { horizontal: 0, vertical: -1 } } }],
    ["info.outline", { info: { ...makeFont().info, outline: 1.5 } }],
    ["common.lineHeight", { common: { ...makeFont().common, lineHeight: 70000 } }],
    ["common.alphaChnl", { common: { ...makeFont().common, alphaChnl: 256 } }],
    ["chars[0].id", { chars: [{ ...char, id: 2 ** 32 }] }],
    ["chars[0].x", { chars: [{ ...char, x: 65536 }] }],
    ["chars[0].xoffset", { chars: [{ ...char, xoffset: -32769 }] }],
    ["chars[0].page", { chars: [{ ...char, page: 300 }] }],
    ["chars[0].chnl", { chars: [{ ...char, chnl: NaN }] }],
    ["kernings[0].second", { chars: [char], kernings: [{ ...kern, second: -1 }] }],
    ["kernings[0].amount", { kernings: [{ ...kern, amount: 40000 }] }],
  ] as Array<[string, Partial<FntFont>]>)("throws a RangeError naming %s instead of wrapping", (field, overrides) => {
    expect(() => writeFnt(makeFont(overrides))).toThrow(RangeError);
    expect(() => writeFnt(makeFont(overrides))).toThrow(field);
  });

  it("accepts the limits of each field type (strict: false)", () => {
    const f = makeFont({
      info: { ...makeFont().info, fontSize: -32768, charSet: 255, stretchH: 65535 },
      chars: [{ ...char, id: 0xffffffff, x: 65535, xoffset: -32768, xadvance: 32767, page: 255, chnl: 255 }],
      kernings: [{ ...kern, first: 0xffffffff, amount: -32768 }],
    });
    const r = readFnt(writeFnt(f, { strict: false }));
    expect(r.info).toMatchObject({ fontSize: -32768, charSet: 255, stretchH: 65535 });
    expect(r.chars[0]).toMatchObject({ id: 0xffffffff, x: 65535, xoffset: -32768, xadvance: 32767, page: 255, chnl: 255 });
    expect(r.kernings[0]).toMatchObject({ first: 0xffffffff, amount: -32768 });
  });

  it("throws when the face name contains a null", () => {
    expect(() => writeFnt(makeFont({ info: { ...makeFont().info, face: "a\0b" } }))).toThrow("info.face must not contain a null");
  });
});

// ---------------------------------------------------------------------------
// Strict validation (default) – values must follow the spec's rules
// ---------------------------------------------------------------------------

describe("writeFnt – strict validation", () => {
  const base = makeFont();
  const packed = { ...base.common, packed: true };
  const unicodeOff = { ...base.info, unicode: false };
  const kern = (first: number, second: number, amount = -1) => ({ first, firstChar: "", second, secondChar: "", amount });

  it.each([
    ["a channel value above 4", { common: { ...base.common, alphaChnl: 5 } }, "common.alphaChnl must be 0 (glyph)"],
    ["a unicode id above U+10FFFF", { chars: [{ ...glyph(65), id: 0x110000 }] }, "chars[0].id 1114112 is not a Unicode scalar value"],
    ["a unicode id that is a surrogate", { chars: [{ ...glyph(65), id: 0xd800 }] }, "chars[0].id 55296 is not a Unicode scalar value"],
    ["a non-unicode id above 0xFFFF", { info: unicodeOff, chars: [{ ...glyph(65), id: 0x10000 }] }, "chars[0].id 65536 is above 0xFFFF"],
    ["a duplicate char id", { chars: [glyph(65), glyph(66), glyph(65)] }, "chars[2].id 65 is used by more than one char"],
    ["a page that does not exist", { chars: [{ ...glyph(65), page: 1 }] }, "chars[0].page 1 does not exist; the font has 1 page(s)"],
    ["chnl other than 15 when not packed", { chars: [{ ...glyph(65), chnl: 8 }] }, "chars[0].chnl must be 15 when the font is not packed, got 8"],
    ["chnl 15 in a packed font", { common: packed, chars: [glyph(65)] }, "chars[0].chnl must be 1, 2, 4 or 8 in a packed font, got 15"],
    ["chnl 0", { chars: [{ ...glyph(65), chnl: 0 }] }, "chars[0].chnl must be 15"],
    ["a glyph past the right edge", { chars: [{ ...glyph(65), x: 120, width: 9 }] }, "chars[0] at 120,0 sized 9x1 extends past the 128x128 texture"],
    ["a glyph past the bottom edge", { chars: [{ ...glyph(65), y: 128, height: 1 }] }, "extends past the 128x128 texture"],
    ["a kerning first id with no char", { chars: [glyph(66)], kernings: [kern(65, 66)] }, "kernings[0].first 65 is not the id of a char"],
    ["a kerning second id with no char", { chars: [glyph(65)], kernings: [kern(65, 66)] }, "kernings[0].second 66 is not the id of a char"],
    ["a repeated kerning pair", { kernings: [kern(65, 66), kern(65, 66, -2)] }, "kernings[1] repeats the pair 65,66"],
    ["kerning pairs that are all zero", { kernings: [kern(65, 66, 0), kern(66, 65, 0)] }, "Every kerning pair has amount 0"],
  ] as Array<[string, Partial<FntFont>, string]>)("throws on %s, unless strict is false", (_, overrides, message) => {
    const f = makeFont(overrides);
    expect(() => writeFnt(f)).toThrow(message);
    expect(() => writeFnt(f)).toThrow("pass { strict: false } to write it anyway");
    expect(() => writeFnt(f, { strict: false })).not.toThrow();
  });

  it("accepts values the spec allows", () => {
    const f = makeFont({
      pages: ["p0.png", "p1.png"],
      common: { ...packed, pages: 2, alphaChnl: 4, redChnl: 0, greenChnl: 1, blueChnl: 2 },
      chars: [
        { ...glyph(0x10ffff), chnl: 1 },
        { ...glyph(0x1f600), page: 1, chnl: 2, x: 127, width: 1, y: 127, height: 1 }, // touches the texture edge
        { ...glyph(65), chnl: 4 },
        { ...glyph(66), chnl: 8 },
        { ...glyph(0xffffffff), char: "", chnl: 8 }, // BMFont's invalid char glyph (id -1)
      ],
      kernings: [kern(65, 66, -1), kern(66, 65, 0), kern(0xffffffff, 65, 2)], // zero is fine alongside non-zero
    });
    expect(() => writeFnt(f)).not.toThrow();
    expect(() => writeFnt(f, { strict: true })).not.toThrow();
  });

  it("accepts non-unicode ids up to 0xFFFF", () => {
    expect(() => writeFnt(makeFont({ info: unicodeOff, chars: [glyph(0x82a0), glyph(0xffff)] }))).not.toThrow();
  });

  it("reports a value that does not fit its field before a spec rule", () => {
    const f = makeFont({ chars: [{ ...glyph(65), page: 300 }] });
    expect(() => writeFnt(f)).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// Roundtrip – all real fonts
// ---------------------------------------------------------------------------

describe("writeFnt – roundtrip real fonts", () => {
  const fntFiles = fs.readdirSync(FONTS).filter(f => f.endsWith(".fnt")).sort();
  const NONCONFORMING = path.join(FONTS, "nonconforming");

  it.each(fntFiles)("%s roundtrips without data loss", (name) => {
    const original = readFont(name);
    const reparsed = readFnt(writeFnt(original));
    expect(reparsed).toEqual(original);
  });

  it.each(fntFiles)("%s is rewritten byte-identically", (name) => {
    const original = fs.readFileSync(fontPath(name));
    expect(Buffer.from(writeFnt(readFnt(original))).equals(original)).toBe(true);
  });

  it.each(fntFiles)("non-conforming %s is refused by default", (name) => {
    const original = readFnt(fs.readFileSync(path.join(NONCONFORMING, name)));
    expect(() => writeFnt(original)).toThrow("pass { strict: false } to write it anyway");
  });

  it.each(fntFiles)("non-conforming %s roundtrips without data loss (strict: false)", (name) => {
    const original = readFnt(fs.readFileSync(path.join(NONCONFORMING, name)));
    expect(readFnt(writeFnt(original, { strict: false }))).toEqual(original);
  });

  it.each(fntFiles)("non-conforming %s is rewritten byte-identically apart from the bitfields and an empty kerning block (strict: false)", (name) => {
    const original = new Uint8Array(fs.readFileSync(path.join(NONCONFORMING, name)));
    const out = writeFnt(readFnt(original), { strict: false });
    // These use the least-significant-bit-first flag layout; writeFnt emits BMFont's
    const infoSize = new DataView(original.buffer).getUint32(5, true);
    const expected = original.slice();
    expected[4 + 5 + 2] = 0xc0;                 // smooth | unicode
    expected[4 + 5 + infoSize + 5 + 10] = 0x01; // packed
    // An empty kerning block (5 + 0 bytes) is optional and is not written back
    const tail = expected.subarray(expected.length - 5);
    const trimmed = tail[0] === 5 && tail[1] + tail[2] + tail[3] + tail[4] === 0 ? expected.subarray(0, expected.length - 5) : expected;
    expect(Buffer.from(out).equals(Buffer.from(trimmed))).toBe(true);
  });
});
