// Checks shared by writeFnt, writeTextFnt and writeXmlFnt
// Spec: https://www.angelcode.com/products/bmfont/doc/file_format.html

import type { FntFont } from "./shared.js";

export interface WriteFntOptions {
  /**
   * Also require values to follow the spec's rules, not just fit the format (default true).
   * Pass false to write fonts read from files that don't follow the spec.
   */
  strict?: boolean;
}

export const RANGES = {
  uint8: [0, 0xff],
  uint16: [0, 0xffff],
  int16: [-0x8000, 0x7fff],
  uint32: [0, 0xffffffff],
} as const;

export type IntType = keyof typeof RANGES;

// Throws instead of letting DataView / Uint8Array silently wrap the value
export function check(value: number, type: IntType, field: string): number {
  const [min, max] = RANGES[type];
  if (!Number.isInteger(value) || value < min || value > max)
    throw new RangeError(`${field} must be an integer in the ${type} range ${min}..${max}, got ${value}`);
  return value;
}

/** Every numeric field with its binary type, in the order writeFnt serializes them. */
function numericFields(font: FntFont): [number, IntType, string][] {
  const { info, common, chars, kernings } = font;
  const fields: [number, IntType, string][] = [
    [info.fontSize, "int16", "info.fontSize"],
    [info.charSet, "uint8", "info.charSet"],
    [info.stretchH, "uint16", "info.stretchH"],
    [info.aa, "uint8", "info.aa"],
    [info.padding.up, "uint8", "info.padding.up"],
    [info.padding.right, "uint8", "info.padding.right"],
    [info.padding.down, "uint8", "info.padding.down"],
    [info.padding.left, "uint8", "info.padding.left"],
    [info.spacing.horizontal, "uint8", "info.spacing.horizontal"],
    [info.spacing.vertical, "uint8", "info.spacing.vertical"],
    [info.outline, "uint8", "info.outline"],
    [common.lineHeight, "uint16", "common.lineHeight"],
    [common.base, "uint16", "common.base"],
    [common.scaleW, "uint16", "common.scaleW"],
    [common.scaleH, "uint16", "common.scaleH"],
    [common.pages, "uint16", "common.pages"],
    [common.alphaChnl, "uint8", "common.alphaChnl"],
    [common.redChnl, "uint8", "common.redChnl"],
    [common.greenChnl, "uint8", "common.greenChnl"],
    [common.blueChnl, "uint8", "common.blueChnl"],
  ];
  chars.forEach((c, i) => {
    const f = `chars[${i}]`;
    fields.push(
      [c.id, "uint32", `${f}.id`],
      [c.x, "uint16", `${f}.x`],
      [c.y, "uint16", `${f}.y`],
      [c.width, "uint16", `${f}.width`],
      [c.height, "uint16", `${f}.height`],
      [c.xoffset, "int16", `${f}.xoffset`],
      [c.yoffset, "int16", `${f}.yoffset`],
      [c.xadvance, "int16", `${f}.xadvance`],
      [c.page, "uint8", `${f}.page`],
      [c.chnl, "uint8", `${f}.chnl`],
    );
  });
  kernings.forEach((k, i) => {
    const f = `kernings[${i}]`;
    fields.push(
      [k.first, "uint32", `${f}.first`],
      [k.second, "uint32", `${f}.second`],
      [k.amount, "int16", `${f}.amount`],
    );
  });
  return fields;
}

/** Text and XML can hold any integer; this only rejects values that aren't integers. */
export function checkIntegers(font: FntFont): void {
  for (const [value, , field] of numericFields(font))
    if (!Number.isInteger(value)) throw new RangeError(`${field} must be an integer, got ${value}`);
}

/** The binary field sizes, applied to text and XML in strict mode so they hold what binary can. */
export function checkRanges(font: FntFont): void {
  for (const [value, type, field] of numericFields(font)) check(value, type, field);
}

// BMFont's optional "invalid char" glyph is written with id -1
export const INVALID_CHAR_ID = 0xffffffff;
const CHANNEL_VALUES = "0 (glyph), 1 (outline), 2 (glyph and outline), 3 (zero) or 4 (one)";

export function specError(message: string): Error {
  return new Error(`${message} (pass { strict: false } to write it anyway)`);
}

/** The spec's rules on values, which apply whatever the file format. */
export function validateSpec(font: FntFont): void {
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
