// Serializer for AngelCode BMFont binary format (.fnt)
// Spec: https://www.angelcode.com/products/bmfont/doc/file_format.html

export type { FntPadding, FntSpacing, FntInfo, FntCommon, FntChar, FntKerning, FntFont } from "./shared.js";
import type { FntFont, FntInfo, FntCommon, FntChar, FntKerning } from "./shared.js";
import { INFO_BITS, COMMON_BITS, INFO_FIXED_SIZE, COMMON_SIZE, CHAR_SIZE, KERNING_SIZE } from "./shared.js";

const enc = new TextEncoder();

const RANGES = {
  uint8: [0, 0xff],
  uint16: [0, 0xffff],
  int16: [-0x8000, 0x7fff],
  uint32: [0, 0xffffffff],
} as const;

type IntType = keyof typeof RANGES;

// Throws instead of letting DataView / Uint8Array silently wrap the value
function check(value: number, type: IntType, field: string): number {
  const [min, max] = RANGES[type];
  if (!Number.isInteger(value) || value < min || value > max)
    throw new RangeError(`${field} must be an integer in the ${type} range ${min}..${max}, got ${value}`);
  return value;
}

function encodeName(value: string, field: string): Uint8Array {
  if (value.includes("\0")) throw new Error(`${field} must not contain a null character`);
  return enc.encode(value);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

function writeBlock(type: number, data: Uint8Array): Uint8Array {
  const meta = new Uint8Array(5);
  meta[0] = type;
  new DataView(meta.buffer).setUint32(1, data.length, true);
  return concat([meta, data]);
}

function writeInfoBlock(info: FntInfo): Uint8Array {
  const nameBytes = encodeName(info.face, "info.face");
  const data = new Uint8Array(INFO_FIXED_SIZE + nameBytes.length + 1);
  const v = new DataView(data.buffer);
  v.setInt16(0, check(info.fontSize, "int16", "info.fontSize"), true);
  let bitField = 0;
  if (info.smooth)       bitField |= INFO_BITS.smooth;
  if (info.unicode)      bitField |= INFO_BITS.unicode;
  if (info.italic)       bitField |= INFO_BITS.italic;
  if (info.bold)         bitField |= INFO_BITS.bold;
  if (info.fixedHeight)  bitField |= INFO_BITS.fixedHeight;
  data[2]  = bitField;
  data[3]  = check(info.charSet, "uint8", "info.charSet");
  v.setUint16(4, check(info.stretchH, "uint16", "info.stretchH"), true);
  data[6]  = check(info.aa, "uint8", "info.aa");
  data[7]  = check(info.padding.up, "uint8", "info.padding.up");
  data[8]  = check(info.padding.right, "uint8", "info.padding.right");
  data[9]  = check(info.padding.down, "uint8", "info.padding.down");
  data[10] = check(info.padding.left, "uint8", "info.padding.left");
  data[11] = check(info.spacing.horizontal, "uint8", "info.spacing.horizontal");
  data[12] = check(info.spacing.vertical, "uint8", "info.spacing.vertical");
  data[13] = check(info.outline, "uint8", "info.outline");
  data.set(nameBytes, INFO_FIXED_SIZE);
  return data;
}

function writeCommonBlock(common: FntCommon): Uint8Array {
  const data = new Uint8Array(COMMON_SIZE);
  const v = new DataView(data.buffer);
  v.setUint16(0, check(common.lineHeight, "uint16", "common.lineHeight"), true);
  v.setUint16(2, check(common.base, "uint16", "common.base"), true);
  v.setUint16(4, check(common.scaleW, "uint16", "common.scaleW"), true);
  v.setUint16(6, check(common.scaleH, "uint16", "common.scaleH"), true);
  v.setUint16(8, check(common.pages, "uint16", "common.pages"), true);
  data[10] = common.packed ? COMMON_BITS.packed : 0;
  data[11] = check(common.alphaChnl, "uint8", "common.alphaChnl");
  data[12] = check(common.redChnl, "uint8", "common.redChnl");
  data[13] = check(common.greenChnl, "uint8", "common.greenChnl");
  data[14] = check(common.blueChnl, "uint8", "common.blueChnl");
  return data;
}

// Spec: p names of the same length n, each followed by a null byte (p * (n + 1) bytes)
function writePagesBlock(pages: string[]): Uint8Array {
  const encoded = pages.map((p, i) => encodeName(p, `pages[${i}]`));
  if (encoded.some(e => e.length === 0))
    throw new Error("Page names must not be empty");
  const n = encoded.length > 0 ? encoded[0].length : 0;
  const mismatch = encoded.findIndex(e => e.length !== n);
  if (mismatch !== -1)
    throw new Error(
      `All page names must have the same byte length (spec requirement): ` +
      `pages[0] is ${n} bytes but pages[${mismatch}] is ${encoded[mismatch].length} bytes`
    );
  const data = new Uint8Array(encoded.length * (n + 1));
  encoded.forEach((e, i) => data.set(e, i * (n + 1)));
  return data;
}

function writeCharsBlock(chars: FntChar[]): Uint8Array {
  const data = new Uint8Array(chars.length * CHAR_SIZE);
  const v = new DataView(data.buffer);
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i], b = i * CHAR_SIZE, f = `chars[${i}]`;
    v.setUint32(b,      check(c.id,       "uint32", `${f}.id`),       true);
    v.setUint16(b + 4,  check(c.x,        "uint16", `${f}.x`),        true);
    v.setUint16(b + 6,  check(c.y,        "uint16", `${f}.y`),        true);
    v.setUint16(b + 8,  check(c.width,    "uint16", `${f}.width`),    true);
    v.setUint16(b + 10, check(c.height,   "uint16", `${f}.height`),   true);
    v.setInt16 (b + 12, check(c.xoffset,  "int16",  `${f}.xoffset`),  true);
    v.setInt16 (b + 14, check(c.yoffset,  "int16",  `${f}.yoffset`),  true);
    v.setInt16 (b + 16, check(c.xadvance, "int16",  `${f}.xadvance`), true);
    data[b + 18] = check(c.page, "uint8", `${f}.page`);
    data[b + 19] = check(c.chnl, "uint8", `${f}.chnl`);
  }
  return data;
}

function writeKerningsBlock(kernings: FntKerning[]): Uint8Array {
  const data = new Uint8Array(kernings.length * KERNING_SIZE);
  const v = new DataView(data.buffer);
  for (let i = 0; i < kernings.length; i++) {
    const k = kernings[i], b = i * KERNING_SIZE, f = `kernings[${i}]`;
    v.setUint32(b,     check(k.first,  "uint32", `${f}.first`),  true);
    v.setUint32(b + 4, check(k.second, "uint32", `${f}.second`), true);
    v.setInt16 (b + 8, check(k.amount, "int16",  `${f}.amount`), true);
  }
  return data;
}

export interface WriteFntOptions {
  /**
   * Also require values to follow the spec's rules, not just fit their fields (default true).
   * Pass false to write fonts read from files that don't follow the spec.
   */
  strict?: boolean;
}

// BMFont's optional "invalid char" glyph is written with id -1
const INVALID_CHAR_ID = 0xffffffff;
const CHANNEL_VALUES = "0 (glyph), 1 (outline), 2 (glyph and outline), 3 (zero) or 4 (one)";

function specError(message: string): Error {
  return new Error(`${message} (pass { strict: false } to write it anyway)`);
}

function validateSpec(font: FntFont): void {
  const { info, common, pages, chars, kernings } = font;

  for (const key of ["alphaChnl", "redChnl", "greenChnl", "blueChnl"] as const)
    if (common[key] > 4) throw specError(`common.${key} must be ${CHANNEL_VALUES}, got ${common[key]}`);

  const channels = common.packed ? [1, 2, 4, 8] : [15];
  const ids = new Set<number>();
  chars.forEach((c, i) => {
    const f = `chars[${i}]`;
    if (c.id !== INVALID_CHAR_ID) {
      if (info.unicode && (c.id > 0x10ffff || (c.id >= 0xd800 && c.id <= 0xdfff)))
        throw specError(`${f}.id ${c.id} is not a Unicode scalar value, but info.unicode is set`);
      if (!info.unicode && c.id > 0xffff)
        throw specError(`${f}.id ${c.id} is above 0xFFFF, the largest code in a non-unicode charset`);
    }
    if (ids.has(c.id)) throw specError(`${f}.id ${c.id} is used by more than one char`);
    ids.add(c.id);
    if (c.page >= pages.length)
      throw specError(`${f}.page ${c.page} does not exist; the font has ${pages.length} page(s)`);
    if (!channels.includes(c.chnl))
      throw specError(`${f}.chnl must be ${common.packed ? "1, 2, 4 or 8 in a packed font" : "15 when the font is not packed"}, got ${c.chnl}`);
    if (c.x + c.width > common.scaleW || c.y + c.height > common.scaleH)
      throw specError(`${f} at ${c.x},${c.y} sized ${c.width}x${c.height} extends past the ${common.scaleW}x${common.scaleH} texture`);
  });

  const pairs = new Set<string>();
  kernings.forEach((k, i) => {
    const f = `kernings[${i}]`;
    if (!ids.has(k.first)) throw specError(`${f}.first ${k.first} is not the id of a char`);
    if (!ids.has(k.second)) throw specError(`${f}.second ${k.second} is not the id of a char`);
    const pair = `${k.first},${k.second}`;
    if (pairs.has(pair)) throw specError(`${f} repeats the pair ${pair}`);
    pairs.add(pair);
  });
  if (kernings.length > 0 && kernings.every(k => k.amount === 0))
    throw specError("Every kerning pair has amount 0; the spec only includes the kerning block when a pair has a non-zero amount");
}

export function writeFnt(font: FntFont, options: WriteFntOptions = {}): Uint8Array {
  if (font.common.pages !== font.pages.length)
    throw new Error(`common.pages (${font.common.pages}) must equal pages.length (${font.pages.length})`);
  const blocks: Uint8Array[] = [
    new Uint8Array([0x42, 0x4d, 0x46, 0x03]),
    writeBlock(1, writeInfoBlock(font.info)),
    writeBlock(2, writeCommonBlock(font.common)),
    writeBlock(3, writePagesBlock(font.pages)),
    writeBlock(4, writeCharsBlock(font.chars)),
  ];
  // Spec: the kerning block is only present when there are kerning pairs
  if (font.kernings.length > 0)
    blocks.push(writeBlock(5, writeKerningsBlock(font.kernings)));
  // After serializing, so a value that doesn't fit its field reports the RangeError first
  if (options.strict !== false) validateSpec(font);
  return concat(blocks);
}
