import * as fs from "fs";
import * as path from "path";
import { describe, it, expect, beforeAll } from "vitest";
import { readFnt } from "../readFnt.js";
import type { FntFont } from "../shared.js";

function readFntFile(filePath: string): FntFont {
  return readFnt(fs.readFileSync(filePath));
}

// fonts/ holds spec-conforming fixtures; fonts/nonconforming/ holds the same fonts as
// originally generated, with the deviations listed in fonts/README.md
const FONTS = path.resolve(__dirname, "fonts");
const NONCONFORMING = path.join(FONTS, "nonconforming");
const font = (name: string) => path.join(FONTS, name);
const original = (name: string) => path.join(NONCONFORMING, name);

// ---------------------------------------------------------------------------
// Helpers to build minimal synthetic BMF v3 buffers for edge-case tests
// ---------------------------------------------------------------------------

function buildInfoBlock(opts: {
  fontSize?: number;
  bitField?: number;
  charSet?: number;
  stretchH?: number;
  aa?: number;
  padding?: [number, number, number, number];
  spacing?: [number, number];
  outline?: number;
  face?: string;
}): Buffer {
  const face = opts.face ?? "Test";
  const nameBytes = Buffer.from(face + "\0", "utf8");
  const block = Buffer.alloc(14 + nameBytes.length);
  block.writeInt16LE(opts.fontSize ?? 16, 0);
  block[2] = opts.bitField ?? 0xc0; // smooth | unicode (BMFont layout)
  block[3] = opts.charSet ?? 0;
  block.writeUInt16LE(opts.stretchH ?? 100, 4);
  block[6] = opts.aa ?? 1;
  const [pu, pr, pd, pl] = opts.padding ?? [0, 0, 0, 0];
  block[7] = pu; block[8] = pr; block[9] = pd; block[10] = pl;
  const [sh, sv] = opts.spacing ?? [2, 2];
  block[11] = sh; block[12] = sv;
  block[13] = opts.outline ?? 0;
  nameBytes.copy(block, 14);
  return block;
}

function buildCommonBlock(opts: {
  lineHeight?: number;
  base?: number;
  scaleW?: number;
  scaleH?: number;
  pages?: number;
  packed?: boolean;
  bitField?: number;
  alphaChnl?: number;
  redChnl?: number;
  greenChnl?: number;
  blueChnl?: number;
}): Buffer {
  const b = Buffer.alloc(15);
  b.writeUInt16LE(opts.lineHeight ?? 20, 0);
  b.writeUInt16LE(opts.base ?? 16, 2);
  b.writeUInt16LE(opts.scaleW ?? 128, 4);
  b.writeUInt16LE(opts.scaleH ?? 128, 6);
  b.writeUInt16LE(opts.pages ?? 1, 8);
  b[10] = opts.bitField ?? (opts.packed ? 0x01 : 0x00);
  b[11] = opts.alphaChnl ?? 0;
  b[12] = opts.redChnl ?? 0;
  b[13] = opts.greenChnl ?? 0;
  b[14] = opts.blueChnl ?? 0;
  return b;
}

function buildPagesBlock(names: string[]): Buffer {
  return Buffer.from(names.map((n) => n + "\0").join(""), "utf8");
}

function buildCharsBlock(chars: Array<{
  id: number; x: number; y: number; width: number; height: number;
  xoffset: number; yoffset: number; xadvance: number; page: number; chnl: number;
}>): Buffer {
  const b = Buffer.alloc(chars.length * 20);
  chars.forEach((c, i) => {
    const o = i * 20;
    b.writeUInt32LE(c.id, o);
    b.writeUInt16LE(c.x, o + 4);
    b.writeUInt16LE(c.y, o + 6);
    b.writeUInt16LE(c.width, o + 8);
    b.writeUInt16LE(c.height, o + 10);
    b.writeInt16LE(c.xoffset, o + 12);
    b.writeInt16LE(c.yoffset, o + 14);
    b.writeInt16LE(c.xadvance, o + 16);
    b[o + 18] = c.page;
    b[o + 19] = c.chnl;
  });
  return b;
}

function buildKerningsBlock(pairs: Array<{ first: number; second: number; amount: number }>): Buffer {
  const b = Buffer.alloc(pairs.length * 10);
  pairs.forEach((k, i) => {
    const o = i * 10;
    b.writeUInt32LE(k.first, o);
    b.writeUInt32LE(k.second, o + 4);
    b.writeInt16LE(k.amount, o + 8);
  });
  return b;
}

function buildBmfBuffer(blocks: Array<{ type: number; data: Buffer }>): Buffer {
  const header = Buffer.from([0x42, 0x4d, 0x46, 0x03]); // BMF3
  const parts: Buffer[] = [header];
  for (const { type, data } of blocks) {
    const meta = Buffer.alloc(5);
    meta[0] = type;
    meta.writeUInt32LE(data.length, 1);
    parts.push(meta, data);
  }
  return Buffer.concat(parts);
}

function minimalFont(overrides?: {
  infoBitField?: number;
  infoFace?: string;
  charSet?: number;
  commonPacked?: boolean;
  commonBitField?: number;
  pages?: string[];
  chars?: Parameters<typeof buildCharsBlock>[0];
  kernings?: Parameters<typeof buildKerningsBlock>[0];
  includeKerningBlock?: boolean;
}): Buffer {
  const blocks: Array<{ type: number; data: Buffer }> = [
    { type: 1, data: buildInfoBlock({ bitField: overrides?.infoBitField, face: overrides?.infoFace, charSet: overrides?.charSet }) },
    { type: 2, data: buildCommonBlock({ packed: overrides?.commonPacked, bitField: overrides?.commonBitField }) },
    { type: 3, data: buildPagesBlock(overrides?.pages ?? ["font.png"]) },
    { type: 4, data: buildCharsBlock(overrides?.chars ?? []) },
  ];
  if (overrides?.includeKerningBlock !== false && overrides?.kernings) {
    blocks.push({ type: 5, data: buildKerningsBlock(overrides.kernings) });
  }
  return buildBmfBuffer(blocks);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("readFnt – header validation", () => {
  it("throws on buffer shorter than 4 bytes", () => {
    expect(() => readFnt(Buffer.from([0x42, 0x4d, 0x46]))).toThrow("Not a valid BMF font file");
  });

  it("throws when magic bytes are wrong", () => {
    expect(() => readFnt(Buffer.from([0x41, 0x4d, 0x46, 0x03]))).toThrow("Not a valid BMF font file");
    expect(() => readFnt(Buffer.from([0x42, 0x4d, 0x47, 0x03]))).toThrow("Not a valid BMF font file");
  });

  it("throws on unsupported BMF version", () => {
    expect(() => readFnt(Buffer.from([0x42, 0x4d, 0x46, 0x02]))).toThrow("Unsupported BMF version 2");
    expect(() => readFnt(Buffer.from([0x42, 0x4d, 0x46, 0x01]))).toThrow("Unsupported BMF version 1");
  });

  it("throws when info block is absent", () => {
    const buf = buildBmfBuffer([
      { type: 2, data: buildCommonBlock({}) },
      { type: 3, data: buildPagesBlock(["font.png"]) },
      { type: 4, data: buildCharsBlock([]) },
    ]);
    expect(() => readFnt(buf)).toThrow("Missing info block");
  });

  it("throws when common block is absent", () => {
    const buf = buildBmfBuffer([
      { type: 1, data: buildInfoBlock({}) },
      { type: 3, data: buildPagesBlock(["font.png"]) },
      { type: 4, data: buildCharsBlock([]) },
    ]);
    expect(() => readFnt(buf)).toThrow("Missing common block");
  });
});

// ---------------------------------------------------------------------------
// Block type 1 – info
// ---------------------------------------------------------------------------

describe("readFnt – info block (block type 1)", () => {
  let font16: FntFont;
  let italic: FntFont;

  beforeAll(() => {
    font16 = readFntFile(font("OpenSans-Regular-16.fnt"));
    italic = readFntFile(font("OpenSans-SemiboldItalic-18.fnt"));
  });

  it("parses face name as null-terminated UTF-8 string", () => {
    expect(font16.info.face).toBe("Open Sans");
    expect(readFntFile(font("Roboto-Regular-18.fnt")).info.face).toBe("Roboto");
    expect(readFntFile(font("myFont.fnt")).info.face).toBe("Hiragino Kaku Gothic Std");
  });

  it("parses fontSize as signed 16-bit integer", () => {
    expect(typeof font16.info.fontSize).toBe("number");
    expect(font16.info.fontSize).toBe(-16);
    expect(readFntFile(font("myFont.fnt")).info.fontSize).toBe(-20);
  });

  // BMFont layout: spec bit 0 is the most significant bit of the byte
  const NONE = { smooth: false, unicode: false, italic: false, bold: false, fixedHeight: false };

  it("parses the flags of the fixture fonts", () => {
    expect(font16.info).toMatchObject({ ...NONE, smooth: true, unicode: true });
    expect(italic.info).toMatchObject({ ...NONE, smooth: true, unicode: true, italic: true });
  });

  it("parses smooth flag (spec bit 0 = 0x80)", () => {
    expect(readFnt(minimalFont({ infoBitField: 0x80 })).info).toEqual(expect.objectContaining({ ...NONE, smooth: true }));
    expect(readFnt(minimalFont({ infoBitField: 0x00 })).info).toEqual(expect.objectContaining(NONE));
  });

  it("parses unicode flag (spec bit 1 = 0x40)", () => {
    expect(readFnt(minimalFont({ infoBitField: 0x40 })).info).toEqual(expect.objectContaining({ ...NONE, unicode: true }));
  });

  it("parses italic flag (spec bit 2 = 0x20)", () => {
    expect(readFnt(minimalFont({ infoBitField: 0x20 })).info).toEqual(expect.objectContaining({ ...NONE, italic: true }));
  });

  it("parses bold flag (spec bit 3 = 0x10)", () => {
    expect(readFnt(minimalFont({ infoBitField: 0x10 })).info).toEqual(expect.objectContaining({ ...NONE, bold: true }));
  });

  it("parses fixedHeight flag (spec bit 4 = 0x08)", () => {
    expect(readFnt(minimalFont({ infoBitField: 0x08 })).info).toEqual(expect.objectContaining({ ...NONE, fixedHeight: true }));
  });

  it("parses all bitfield flags independently", () => {
    // 0xF8 = smooth | unicode | italic | bold | fixedHeight
    const f = readFnt(minimalFont({ infoBitField: 0xf8 }));
    expect(f.info).toMatchObject({ smooth: true, unicode: true, italic: true, bold: true, fixedHeight: true });
  });

  it("accepts the least-significant-bit-first layout used by some tools", () => {
    // The original fixture fonts store 0x03: smooth | unicode with bit 0 read as 0x01
    expect(readFntFile(original("OpenSans-Regular-16.fnt")).info).toMatchObject({ ...NONE, smooth: true, unicode: true });
    const f = readFnt(minimalFont({ infoBitField: 0x1f }));
    expect(f.info).toMatchObject({ smooth: true, unicode: true, italic: true, bold: true, fixedHeight: true });
    expect(readFnt(minimalFont({ infoBitField: 0x05 })).info).toMatchObject({ ...NONE, smooth: true, italic: true });
  });

  it("parses charSet", () => {
    expect(font16.info.charSet).toBe(0);
  });

  it("parses stretchH as unsigned 16-bit integer", () => {
    expect(font16.info.stretchH).toBe(100);
  });

  it("parses aa (supersampling level)", () => {
    expect(font16.info.aa).toBe(1);
  });

  it("parses padding as { up, right, down, left }", () => {
    expect(font16.info.padding).toEqual({ up: 0, right: 0, down: 0, left: 0 });
    // synthetic with non-zero padding
    const blockData = buildInfoBlock({ padding: [1, 2, 3, 4] });
    const buf = buildBmfBuffer([
      { type: 1, data: blockData },
      { type: 2, data: buildCommonBlock({}) },
      { type: 3, data: buildPagesBlock(["f.png"]) },
      { type: 4, data: buildCharsBlock([]) },
    ]);
    const f = readFnt(buf);
    expect(f.info.padding).toEqual({ up: 1, right: 2, down: 3, left: 4 });
  });

  it("parses spacing as { horizontal, vertical }", () => {
    expect(font16.info.spacing).toEqual({ horizontal: 2, vertical: 2 });
    const blockData = buildInfoBlock({ spacing: [3, 5] });
    const buf = buildBmfBuffer([
      { type: 1, data: blockData },
      { type: 2, data: buildCommonBlock({}) },
      { type: 3, data: buildPagesBlock(["f.png"]) },
      { type: 4, data: buildCharsBlock([]) },
    ]);
    expect(readFnt(buf).info.spacing).toEqual({ horizontal: 3, vertical: 5 });
  });

  it("parses outline thickness", () => {
    expect(font16.info.outline).toBe(0);
    const blockData = buildInfoBlock({ outline: 2 });
    const buf = buildBmfBuffer([
      { type: 1, data: blockData },
      { type: 2, data: buildCommonBlock({}) },
      { type: 3, data: buildPagesBlock(["f.png"]) },
      { type: 4, data: buildCharsBlock([]) },
    ]);
    expect(readFnt(buf).info.outline).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Block type 2 – common
// ---------------------------------------------------------------------------

describe("readFnt – common block (block type 2)", () => {
  let font16: FntFont;

  beforeAll(() => {
    font16 = readFntFile(font("OpenSans-Regular-16.fnt"));
  });

  it("parses lineHeight", () => {
    expect(font16.common.lineHeight).toBe(21);
  });

  it("parses base (pixels from top of line to character baseline)", () => {
    expect(font16.common.base).toBe(17);
  });

  it("parses scaleW and scaleH (texture dimensions)", () => {
    expect(font16.common.scaleW).toBe(106);
    expect(font16.common.scaleH).toBe(165);
  });

  it("parses pages count", () => {
    expect(font16.common.pages).toBe(1);
  });

  it("parses packed flag (spec bit 7 = 0x01)", () => {
    expect(font16.common.packed).toBe(false);
    expect(readFnt(minimalFont({ commonBitField: 0x01 })).common.packed).toBe(true);
    expect(readFnt(minimalFont({ commonBitField: 0x00 })).common.packed).toBe(false);
    expect(readFnt(minimalFont({ commonBitField: 0x80 })).common.packed).toBe(false); // reserved bit
  });

  it("parses packed flag as 0x80 when the info block uses the least-significant-bit-first layout", () => {
    // The original fixtures store 0x80 alongside info 0x03
    expect(readFntFile(original("OpenSans-Regular-16.fnt")).common.packed).toBe(true);
    expect(readFnt(minimalFont({ infoBitField: 0x03, commonBitField: 0x80 })).common.packed).toBe(true);
    expect(readFnt(minimalFont({ infoBitField: 0x03, commonBitField: 0x01 })).common.packed).toBe(false);
  });

  it("parses alphaChnl", () => {
    expect(font16.common.alphaChnl).toBe(0);
  });

  it("parses redChnl, greenChnl, blueChnl", () => {
    // The fixture textures are black text with alpha: RGB channels hold zero (3)
    expect(font16.common.redChnl).toBe(3);
    expect(font16.common.greenChnl).toBe(3);
    expect(font16.common.blueChnl).toBe(3);
  });

  it("parses non-zero channel values", () => {
    const data = buildCommonBlock({ alphaChnl: 4, redChnl: 1, greenChnl: 2, blueChnl: 3 });
    const buf = buildBmfBuffer([
      { type: 1, data: buildInfoBlock({}) },
      { type: 2, data },
      { type: 3, data: buildPagesBlock(["f.png"]) },
      { type: 4, data: buildCharsBlock([]) },
    ]);
    const f = readFnt(buf);
    expect(f.common).toMatchObject({ alphaChnl: 4, redChnl: 1, greenChnl: 2, blueChnl: 3 });
  });
});

// ---------------------------------------------------------------------------
// Block type 3 – pages
// ---------------------------------------------------------------------------

describe("readFnt – pages block (block type 3)", () => {
  it("parses a single page filename", () => {
    const font16 = readFntFile(font("OpenSans-Regular-16.fnt"));
    expect(font16.pages).toEqual(["OpenSans-Regular-16.png"]);
  });

  it("parses page filename for myFont", () => {
    const mf = readFntFile(font("myFont.fnt"));
    expect(mf.pages).toEqual(["myFont.png"]);
  });

  it("parses page filenames that name the texture shipped with each font", () => {
    for (const name of fs.readdirSync(FONTS).filter((f) => f.endsWith(".fnt"))) {
      const pages = readFntFile(font(name)).pages;
      expect(pages).toEqual([name.replace(/\.fnt$/, ".png")]);
      expect(fs.existsSync(font(pages[0]))).toBe(true);
    }
  });

  it("parses pages count matches common.pages", () => {
    const f = readFntFile(font("OpenSans-Regular-16.fnt"));
    expect(f.pages.length).toBe(f.common.pages);
  });

  it("parses multiple null-terminated page names from synthetic buffer", () => {
    const buf = buildBmfBuffer([
      { type: 1, data: buildInfoBlock({}) },
      { type: 2, data: buildCommonBlock({ pages: 2 }) },
      { type: 3, data: buildPagesBlock(["page0.png", "page1.png"]) },
      { type: 4, data: buildCharsBlock([]) },
    ]);
    expect(readFnt(buf).pages).toEqual(["page0.png", "page1.png"]);
  });

  it("tolerates names padded with extra nulls by non-conforming writers", () => {
    const buf = buildBmfBuffer([
      { type: 1, data: buildInfoBlock({}) },
      { type: 2, data: buildCommonBlock({ pages: 2 }) },
      { type: 3, data: Buffer.from("a.png\0\0\0\0\0\0\0\0\0long-name.png\0", "utf8") },
      { type: 4, data: buildCharsBlock([]) },
    ]);
    expect(readFnt(buf).pages).toEqual(["a.png", "long-name.png"]);
  });
});

// ---------------------------------------------------------------------------
// Block type 4 – chars
// ---------------------------------------------------------------------------

describe("readFnt – chars block (block type 4)", () => {
  let font16: FntFont;

  beforeAll(() => {
    font16 = readFntFile(font("OpenSans-Regular-16.fnt"));
  });

  it("parses char count (blockSize / 20)", () => {
    expect(font16.chars.length).toBe(95);
    expect(readFntFile(font("myFont.fnt")).chars.length).toBe(115);
  });

  it("parses char id as unsigned 32-bit integer", () => {
    expect(font16.chars[0].id).toBe(32); // space
    expect(font16.chars[1].id).toBe(33); // '!'
  });

  it("maps id to unicode character string", () => {
    expect(font16.chars[0].char).toBe(" ");
    expect(font16.chars[1].char).toBe("!");
    expect(font16.chars[2].char).toBe('"');
  });

  it("parses x and y positions in texture (unsigned 16-bit)", () => {
    expect(font16.chars[0].x).toBe(95);
    expect(font16.chars[0].y).toBe(140);
    expect(font16.chars[1].x).toBe(90);
    expect(font16.chars[1].y).toBe(99);
  });

  it("parses width and height of character image (unsigned 16-bit)", () => {
    expect(font16.chars[0].width).toBe(0);  // space has no glyph
    expect(font16.chars[0].height).toBe(0);
    expect(font16.chars[1].width).toBe(3);
    expect(font16.chars[1].height).toBe(13);
  });

  it("parses xoffset and yoffset as signed 16-bit integers", () => {
    expect(font16.chars[1].xoffset).toBe(1);
    expect(font16.chars[1].yoffset).toBe(5);
  });

  it("parses xadvance as signed 16-bit integer", () => {
    expect(font16.chars[1].xadvance).toBe(4);
  });

  it("parses page field", () => {
    expect(font16.chars.every((c) => c.page === 0)).toBe(true);
    const f = readFnt(minimalFont({
      chars: [{ id: 65, x: 0, y: 0, width: 1, height: 1, xoffset: 0, yoffset: 0, xadvance: 1, page: 3, chnl: 8 }],
    }));
    expect(f.chars[0]).toMatchObject({ page: 3, chnl: 8 });
  });

  it("parses chnl field", () => {
    // Not packed, so every glyph uses all channels (15)
    expect(font16.chars.every((c) => c.chnl === 15)).toBe(true);
  });

  it("parses negative xoffset from synthetic buffer", () => {
    const buf = minimalFont({
      chars: [{ id: 65, x: 0, y: 0, width: 10, height: 10, xoffset: -2, yoffset: -1, xadvance: 8, page: 0, chnl: 15 }],
    });
    const f = readFnt(buf);
    expect(f.chars[0].xoffset).toBe(-2);
    expect(f.chars[0].yoffset).toBe(-1);
    expect(f.chars[0].chnl).toBe(15);
  });

  it("parses char id for full unicode code point (4-byte id)", () => {
    const emoji = 0x1f600; // 😀
    const buf = minimalFont({
      chars: [{ id: emoji, x: 0, y: 0, width: 20, height: 20, xoffset: 0, yoffset: 0, xadvance: 20, page: 0, chnl: 15 }],
    });
    const f = readFnt(buf);
    expect(f.chars[0].id).toBe(emoji);
    expect(f.chars[0].char).toBe("😀");
  });

  it("returns empty string for invalid unicode code points", () => {
    const invalidCodePoint = 0xffffff;
    const buf = minimalFont({
      chars: [{ id: invalidCodePoint, x: 0, y: 0, width: 0, height: 0, xoffset: 0, yoffset: 0, xadvance: 0, page: 0, chnl: 0 }],
    });
    const f = readFnt(buf);
    expect(f.chars[0].char).toBe("");
  });

  it("returns empty chars array when block is empty", () => {
    const buf = minimalFont({ chars: [] });
    expect(readFnt(buf).chars).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Block type 5 – kerning pairs
// ---------------------------------------------------------------------------

describe("readFnt – kernings block (block type 5)", () => {
  let font16: FntFont;
  let italic: FntFont;
  let myFont: FntFont;

  beforeAll(() => {
    font16 = readFntFile(font("OpenSans-Regular-16.fnt"));
    italic = readFntFile(font("OpenSans-SemiboldItalic-18.fnt"));
    myFont = readFntFile(original("myFont.fnt"));
  });

  it("parses kerning pair count (blockSize / 10)", () => {
    expect(font16.kernings.length).toBe(23);
    expect(italic.kernings.length).toBe(51);
  });

  it("parses first and second char ids as unsigned 32-bit integers", () => {
    expect(font16.kernings[0].first).toBe(46);  // '.'
    expect(font16.kernings[0].second).toBe(84); // 'T'
  });

  it("maps first/second ids to unicode character strings", () => {
    expect(font16.kernings[0].firstChar).toBe(".");
    expect(font16.kernings[0].secondChar).toBe("T");
    expect(italic.kernings[0].firstChar).toBe('"');
    expect(italic.kernings[0].secondChar).toBe("o");
  });

  it("parses negative kerning amounts", () => {
    expect(font16.kernings[0].amount).toBe(-1);  // '.' -> 'T'
    // P -> ',' is -2 (more negative)
    const pComma = font16.kernings.find((k) => k.first === 80 && k.second === 44);
    expect(pComma?.amount).toBe(-2);
    // F -> '.' in Regular-72 is -4
    const font72 = readFntFile(font("OpenSans-Regular-72.fnt"));
    const fDot = font72.kernings.find((k) => k.first === 70 && k.second === 46);
    expect(fDot?.amount).toBe(-4);
  });

  it("parses positive kerning amounts", () => {
    // OpenSans-Regular-16: '(' -> 'J' = +1
    const openParen = font16.kernings.find((k) => k.first === 40 && k.second === 74);
    expect(openParen?.amount).toBe(1);
    // 'A' -> 'J' = +2
    const aJ = font16.kernings.find((k) => k.first === 65 && k.second === 74);
    expect(aJ?.amount).toBe(2);
  });

  it("returns empty kernings array when block is absent", () => {
    const buf = buildBmfBuffer([
      { type: 1, data: buildInfoBlock({}) },
      { type: 2, data: buildCommonBlock({}) },
      { type: 3, data: buildPagesBlock(["f.png"]) },
      { type: 4, data: buildCharsBlock([]) },
      // no block type 5
    ]);
    expect(readFnt(buf).kernings).toEqual([]);
  });

  it("returns empty kernings array when kerning block has zero entries", () => {
    // The original myFont has a block type 5 of size 0
    expect(myFont.kernings).toEqual([]);
  });

  it("parses kernings from synthetic buffer", () => {
    const buf = minimalFont({
      kernings: [
        { first: 84, second: 97, amount: -1 },  // T -> a
        { first: 89, second: 65, amount: -2 },  // Y -> A
      ],
    });
    const f = readFnt(buf);
    expect(f.kernings).toHaveLength(2);
    expect(f.kernings[0]).toMatchObject({ first: 84, firstChar: "T", second: 97, secondChar: "a", amount: -1 });
    expect(f.kernings[1]).toMatchObject({ first: 89, firstChar: "Y", second: 65, secondChar: "A", amount: -2 });
  });
});

// ---------------------------------------------------------------------------
// Malformed input
// ---------------------------------------------------------------------------

describe("readFnt – malformed input", () => {
  const valid = fs.readFileSync(font("OpenSans-Regular-16.fnt"));

  it("throws on a truncated block header", () => {
    expect(() => readFnt(valid.subarray(0, 6))).toThrow("Truncated block header at offset 4");
    expect(() => readFnt(valid.subarray(0, valid.length - 3))).toThrow(/Truncated block header|exceeds/);
  });

  it("throws when a block runs past the end of the file", () => {
    expect(() => readFnt(valid.subarray(0, valid.length - 7))).toThrow(/block type 5 .* exceeds the \d+ bytes remaining/);
    expect(() => readFnt(valid.subarray(0, 30))).toThrow(/block type 1 .* exceeds/);
  });

  it("throws when the chars block size is not a multiple of 20", () => {
    const buf = buildBmfBuffer([
      { type: 1, data: buildInfoBlock({}) },
      { type: 2, data: buildCommonBlock({}) },
      { type: 3, data: buildPagesBlock(["f.png"]) },
      { type: 4, data: Buffer.alloc(25) },
    ]);
    expect(() => readFnt(buf)).toThrow("size 25 is not a multiple of 20");
  });

  it("throws when the kerning block size is not a multiple of 10", () => {
    const buf = minimalFont({ includeKerningBlock: false });
    const bad = Buffer.concat([buf, Buffer.from([5, 4, 0, 0, 0, 0, 0, 0, 0])]);
    expect(() => readFnt(bad)).toThrow("size 4 is not a multiple of 10");
  });

  it("throws when the info or common block is too small", () => {
    const shortInfo = buildBmfBuffer([{ type: 1, data: Buffer.alloc(10) }, { type: 2, data: buildCommonBlock({}) }]);
    expect(() => readFnt(shortInfo)).toThrow("size 10 is below the minimum of 14");
    const shortCommon = buildBmfBuffer([{ type: 1, data: buildInfoBlock({}) }, { type: 2, data: Buffer.alloc(14) }]);
    expect(() => readFnt(shortCommon)).toThrow("size 14 is below the minimum of 15");
  });

  it("ignores unknown block types", () => {
    const buf = Buffer.concat([minimalFont(), Buffer.from([9, 2, 0, 0, 0, 0xaa, 0xbb])]);
    expect(readFnt(buf).pages).toEqual(["font.png"]);
  });
});

// ---------------------------------------------------------------------------
// Input types
// ---------------------------------------------------------------------------

describe("readFnt – input types", () => {
  const buf = fs.readFileSync(font("OpenSans-Regular-16.fnt"));
  const copy = () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

  it("accepts ArrayBuffer, Uint8Array, DataView and Node Buffer", () => {
    const expected = readFnt(buf);
    expect(readFnt(copy())).toEqual(expected);
    expect(readFnt(new Uint8Array(copy()))).toEqual(expected);
    expect(readFnt(new DataView(copy()))).toEqual(expected);
  });

  it("respects the byteOffset of a view into a larger buffer", () => {
    const big = new Uint8Array(buf.length + 16);
    big.set(buf, 8);
    expect(readFnt(big.subarray(8, 8 + buf.length))).toEqual(readFnt(buf));
  });

  it("throws a TypeError for unsupported input", () => {
    expect(() => readFnt("BMF" as never)).toThrow(TypeError);
  });
});

// ---------------------------------------------------------------------------
// Character text for non-unicode fonts
// ---------------------------------------------------------------------------

describe("readFnt – char text for non-unicode fonts", () => {
  const glyph = (id: number) => ({ id, x: 0, y: 0, width: 1, height: 1, xoffset: 0, yoffset: 0, xadvance: 1, page: 0, chnl: 15 });

  it("decodes ids with the code page selected by charSet", () => {
    // unicode off (smooth only); charSet 0 = ANSI → windows-1252, where 0x80 is the euro sign
    const ansi = readFnt(minimalFont({ infoBitField: 0x80, charSet: 0, chars: [glyph(0x41), glyph(0x80)] }));
    expect(ansi.chars.map((c) => c.char)).toEqual(["A", "€"]);
    // charSet 204 = RUSSIAN → windows-1251, where 0xC0 is А (U+0410)
    const russian = readFnt(minimalFont({ infoBitField: 0x80, charSet: 204, chars: [glyph(0xc0)] }));
    expect(russian.chars[0].char).toBe("А");
  });

  it("decodes double-byte ids with the lead byte in the high byte", () => {
    // charSet 128 = SHIFTJIS: 0x82A0 is あ
    const sjis = readFnt(minimalFont({ infoBitField: 0x80, charSet: 128, chars: [glyph(0x82a0)] }));
    expect(sjis.chars[0].char).toBe("あ");
  });

  it("returns an empty string for codes that are not a single character", () => {
    const f = readFnt(minimalFont({ infoBitField: 0x80, charSet: 0, chars: [glyph(0x4141), glyph(0x10000)] }));
    expect(f.chars.map((c) => c.char)).toEqual(["", ""]);
  });

  it("falls back to ASCII only for code pages it cannot identify", () => {
    // charSet 2 = SYMBOL
    const f = readFnt(minimalFont({ infoBitField: 0x80, charSet: 2, chars: [glyph(0x41), glyph(0xe9)] }));
    expect(f.chars.map((c) => c.char)).toEqual(["A", ""]);
  });

  it("decodes kerning pair ids the same way", () => {
    const f = readFnt(minimalFont({ infoBitField: 0x80, charSet: 0, kernings: [{ first: 0x80, second: 0x41, amount: -1 }] }));
    expect(f.kernings[0]).toMatchObject({ firstChar: "€", secondChar: "A" });
  });
});

// ---------------------------------------------------------------------------
// readFntFile
// ---------------------------------------------------------------------------

describe("readFntFile", () => {
  it("reads and parses a font from the filesystem", () => {
    const f = readFntFile(font("OpenSans-Regular-16.fnt"));
    expect(f.info.face).toBe("Open Sans");
    expect(f.chars.length).toBeGreaterThan(0);
  });

  it("throws when the file does not exist", () => {
    expect(() => readFntFile(font("nonexistent.fnt"))).toThrow();
  });
});

// ---------------------------------------------------------------------------
// All real fonts smoke test
// ---------------------------------------------------------------------------

describe("readFntFile – all fonts in fonts/ directory", () => {
  const fntFiles = fs
    .readdirSync(FONTS)
    .filter((f) => f.endsWith(".fnt"))
    .sort();

  it.each(fntFiles)("%s parses without error and has required fields", (name) => {
    const f = readFntFile(font(name));
    expect(f.info.face).toBeTypeOf("string");
    expect(f.info.face.length).toBeGreaterThan(0);
    expect(f.common.lineHeight).toBeGreaterThan(0);
    expect(f.common.scaleW).toBeGreaterThan(0);
    expect(f.common.scaleH).toBeGreaterThan(0);
    expect(f.pages.length).toBe(f.common.pages);
    expect(f.chars.length).toBeGreaterThan(0);
    expect(Array.isArray(f.kernings)).toBe(true);
  });

  it.each(fntFiles)("%s holds values consistent with the spec", (name) => {
    const f = readFntFile(font(name));
    const png = fs.readFileSync(font(f.pages[0]));
    expect([f.common.scaleW, f.common.scaleH]).toEqual([png.readUInt32BE(16), png.readUInt32BE(20)]);
    expect(f.common.base).toBeLessThanOrEqual(f.common.lineHeight);
    for (const c of [f.common.alphaChnl, f.common.redChnl, f.common.greenChnl, f.common.blueChnl])
      expect(c).toBeLessThanOrEqual(4);
    const ids = new Set(f.chars.map((c) => c.id));
    expect(ids.size).toBe(f.chars.length);
    for (const c of f.chars) {
      expect(c.page).toBeLessThan(f.pages.length);
      expect(f.common.packed ? [1, 2, 4, 8] : [15]).toContain(c.chnl);
      expect(c.x + c.width).toBeLessThanOrEqual(f.common.scaleW);
      expect(c.y + c.height).toBeLessThanOrEqual(f.common.scaleH);
    }
    for (const k of f.kernings) {
      expect(ids.has(k.first) && ids.has(k.second)).toBe(true);
      expect(k.amount).not.toBe(0);
    }
    // Spec: the kerning block is only present when there are pairs
    const raw = fs.readFileSync(font(name));
    expect(raw[raw.length - 5] === 5 && raw.readUInt32LE(raw.length - 4) === 0).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Non-conforming originals (fonts/nonconforming/, see fonts/README.md)
// ---------------------------------------------------------------------------

describe("readFnt – non-conforming original fixtures", () => {
  const fntFiles = fs.readdirSync(NONCONFORMING).filter((f) => f.endsWith(".fnt")).sort();
  const withoutPageChnl = (f: FntFont) => f.chars.map(({ page, chnl, ...rest }) => rest);

  it("has an original for every fixture", () => {
    expect(fntFiles).toEqual(fs.readdirSync(FONTS).filter((f) => f.endsWith(".fnt")).sort());
  });

  it.each(fntFiles)("%s reads with the same glyphs, kernings and flags as the fixed fixture", (name) => {
    const orig = readFntFile(original(name));
    const fixed = readFntFile(font(name));
    // Least-significant-bit-first flags (0x03) are detected and read as smooth | unicode
    expect(orig.info).toMatchObject({ smooth: true, unicode: true, italic: false, bold: false, fixedHeight: false });
    // Everything the fixes did not touch reads identically
    const { fontSize: _a, italic: _b, ...origInfo } = orig.info;
    const { fontSize: _c, italic: _d, ...fixedInfo } = fixed.info;
    expect(origInfo).toEqual(fixedInfo);
    expect(withoutPageChnl(orig)).toEqual(withoutPageChnl(fixed));
    expect(orig.kernings).toEqual(fixed.kernings);
    expect(orig.common).toMatchObject({ lineHeight: fixed.common.lineHeight, scaleH: fixed.common.scaleH, pages: 1 });
  });

  it.each(fntFiles)("%s surfaces its out-of-spec values as stored", (name) => {
    const orig = readFntFile(original(name));
    // Packed bit 0x80 under the least-significant-bit-first layout; all channels hold the glyph
    expect(orig.common).toMatchObject({ packed: true, alphaChnl: 0, redChnl: 0, greenChnl: 0, blueChnl: 0 });
    // Page 1 of a one-page font and channel 0 are kept, not corrected
    expect(orig.chars.every((c) => c.page === 1 && c.chnl === 0)).toBe(true);
  });

  it("surfaces per-file deviations as stored", () => {
    expect(readFntFile(original("OpenSans-Regular-16.fnt")).info.fontSize).toBe(-13163);
    expect(readFntFile(original("OpenSans-Light-36.fnt")).info.fontSize).toBe(12307);
    expect(readFntFile(original("myFont.fnt")).common).toMatchObject({ base: 27, lineHeight: 22 });
    expect(readFntFile(original("Roboto-Regular-18.fnt")).common.base).toBe(16);
    expect(readFntFile(original("OpenSans-Semibold-28.fnt")).common.scaleW).toBe(154);
    expect(readFntFile(original("OpenSans-Regular-18.fnt")).pages).toEqual(["open-sans-reg-18.png"]);
    expect(readFntFile(original("OpenSans-Regular-72.fnt")).pages).toEqual(["open-sans-light-72-num.png"]);
    expect(readFntFile(original("OpenSans-SemiboldItalic-18.fnt")).pages).toEqual(["OpenSans-Semibold-Italic-18.png"]);
    expect(readFntFile(original("Roboto-Regular-18.fnt")).pages).toEqual(["roboto-reg-18.png"]);
  });

  it("reads an empty kerning block as no kerning pairs", () => {
    expect(readFntFile(original("myFont.fnt")).kernings).toEqual([]);
    expect(readFntFile(original("Roboto-Regular-18.fnt")).kernings).toEqual([]);
  });
});
