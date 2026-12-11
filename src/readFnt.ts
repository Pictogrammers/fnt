// Parser for AngelCode BMFont binary format (.fnt)
// Spec: https://www.angelcode.com/products/bmfont/doc/file_format.html

export type { FntPadding, FntSpacing, FntInfo, FntCommon, FntChar, FntKerning, FntFont } from "./shared.js";
import type { FntInfo, FntCommon, FntChar, FntKerning, FntFont } from "./shared.js";
import {
  INFO_BITS, COMMON_BITS, LSB_INFO_BITS, LSB_COMMON_BITS, BMFONT_RESERVED_INFO_BITS,
  INFO_FIXED_SIZE, COMMON_SIZE, CHAR_SIZE, KERNING_SIZE, charSetEncoding,
} from "./shared.js";

const utf8 = new TextDecoder("utf-8");

function dv(data: Uint8Array): DataView {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

function toBytes(input: ArrayBuffer | ArrayBufferView): Uint8Array {
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  // Object.prototype.toString also recognises buffers from other realms (iframes, vm contexts)
  const tag = Object.prototype.toString.call(input);
  if (tag === "[object ArrayBuffer]" || tag === "[object SharedArrayBuffer]") return new Uint8Array(input as ArrayBuffer);
  throw new TypeError("readFnt expects an ArrayBuffer or an ArrayBufferView (e.g. Uint8Array, Buffer)");
}

function readNullTerminatedString(data: Uint8Array, offset: number): { value: string; end: number } {
  let end = offset;
  while (end < data.length && data[end] !== 0) end++;
  return { value: utf8.decode(data.subarray(offset, end)), end: end + 1 };
}

function blockError(type: number, offset: number, message: string): Error {
  return new Error(`Invalid block type ${type} at offset ${offset}: ${message}`);
}

// True when the info bitField uses the least-significant-bit-first layout (see shared.ts)
function isLsbLayout(infoBlock: Uint8Array): boolean {
  return (infoBlock[2] & BMFONT_RESERVED_INFO_BITS) !== 0;
}

function parseInfoBlock(data: Uint8Array): FntInfo {
  const v = dv(data);
  const bitField = data[2];
  const bits = isLsbLayout(data) ? LSB_INFO_BITS : INFO_BITS;
  const { value: face } = readNullTerminatedString(data, INFO_FIXED_SIZE);
  return {
    fontSize: v.getInt16(0, true),
    smooth: !!(bitField & bits.smooth),
    unicode: !!(bitField & bits.unicode),
    italic: !!(bitField & bits.italic),
    bold: !!(bitField & bits.bold),
    fixedHeight: !!(bitField & bits.fixedHeight),
    charSet: data[3],
    stretchH: v.getUint16(4, true),
    aa: data[6],
    padding: {
      up: data[7],
      right: data[8],
      down: data[9],
      left: data[10],
    },
    spacing: {
      horizontal: data[11],
      vertical: data[12],
    },
    outline: data[13],
    face,
  };
}

function parseCommonBlock(data: Uint8Array, lsbLayout: boolean): FntCommon {
  const v = dv(data);
  const packedBit = lsbLayout ? LSB_COMMON_BITS.packed : COMMON_BITS.packed;
  return {
    lineHeight: v.getUint16(0, true),
    base: v.getUint16(2, true),
    scaleW: v.getUint16(4, true),
    scaleH: v.getUint16(6, true),
    pages: v.getUint16(8, true),
    packed: !!(data[10] & packedBit),
    alphaChnl: data[11],
    redChnl: data[12],
    greenChnl: data[13],
    blueChnl: data[14],
  };
}

// The spec stores p names of equal length n, each followed by a null byte.
// Splitting on the terminators reads that layout, and also tolerates writers
// that pad shorter names with extra nulls (empty entries are skipped).
function parsePagesBlock(data: Uint8Array): string[] {
  const pages: string[] = [];
  let offset = 0;
  while (offset < data.length) {
    const { value, end } = readNullTerminatedString(data, offset);
    if (value.length > 0) pages.push(value);
    offset = end;
  }
  return pages;
}

type CharDecoder = (id: number) => string;

function unicodeChar(id: number): string {
  try {
    return String.fromCodePoint(id);
  } catch {
    return "";
  }
}

// When the font is not unicode, ids are character codes in the code page
// selected by charSet (double-byte codes carry the lead byte in the high byte).
function makeCharDecoder(info: FntInfo): CharDecoder {
  if (info.unicode) return unicodeChar;
  const encoding = charSetEncoding(info.charSet);
  let decoder: TextDecoder | undefined;
  if (encoding) {
    try {
      decoder = new TextDecoder(encoding, { fatal: true });
    } catch {
      decoder = undefined; // runtime without this legacy encoding
    }
  }
  return (id) => {
    if (decoder && id <= 0xffff) {
      const bytes = id > 0xff ? new Uint8Array([id >> 8, id & 0xff]) : new Uint8Array([id]);
      try {
        // A valid code is exactly one character (rejects e.g. two single-byte chars)
        const text = decoder.decode(bytes);
        return [...text].length === 1 ? text : "";
      } catch {
        return "";
      }
    }
    // Unknown code page: only ASCII is shared by all of them
    return id < 0x80 ? String.fromCharCode(id) : "";
  };
}

function parseCharsBlock(data: Uint8Array, toChar: CharDecoder): FntChar[] {
  const count = data.length / CHAR_SIZE;
  const v = dv(data);
  const chars: FntChar[] = [];
  for (let i = 0; i < count; i++) {
    const b = i * CHAR_SIZE;
    const id = v.getUint32(b, true);
    chars.push({
      id,
      char: toChar(id),
      x: v.getUint16(b + 4, true),
      y: v.getUint16(b + 6, true),
      width: v.getUint16(b + 8, true),
      height: v.getUint16(b + 10, true),
      xoffset: v.getInt16(b + 12, true),
      yoffset: v.getInt16(b + 14, true),
      xadvance: v.getInt16(b + 16, true),
      page: data[b + 18],
      chnl: data[b + 19],
    });
  }
  return chars;
}

function parseKerningsBlock(data: Uint8Array, toChar: CharDecoder): FntKerning[] {
  const count = data.length / KERNING_SIZE;
  const v = dv(data);
  const kernings: FntKerning[] = [];
  for (let i = 0; i < count; i++) {
    const b = i * KERNING_SIZE;
    const first = v.getUint32(b, true);
    const second = v.getUint32(b + 4, true);
    kernings.push({
      first,
      firstChar: toChar(first),
      second,
      secondChar: toChar(second),
      amount: v.getInt16(b + 8, true),
    });
  }
  return kernings;
}

export function readFnt(input: ArrayBuffer | ArrayBufferView): FntFont {
  const data = toBytes(input);

  if (data.length < 4 || data[0] !== 0x42 || data[1] !== 0x4d || data[2] !== 0x46)
    throw new Error("Not a valid BMF font file");

  const version = data[3];
  if (version !== 3)
    throw new Error(`Unsupported BMF version ${version}, expected 3`);

  const view = dv(data);
  let info: FntInfo | undefined;
  let lsbLayout = false;
  let commonData: Uint8Array | undefined;
  let pages: string[] = [];
  let charsData: Uint8Array | undefined;
  let kerningsData: Uint8Array | undefined;

  let offset = 4;
  while (offset < data.length) {
    if (offset + 5 > data.length)
      throw new Error(`Truncated block header at offset ${offset}`);
    const blockType = data[offset];
    const blockSize = view.getUint32(offset + 1, true);
    const start = offset + 5;
    if (blockSize > data.length - start)
      throw blockError(blockType, offset, `size ${blockSize} exceeds the ${data.length - start} bytes remaining`);
    const blockData = data.subarray(start, start + blockSize);

    switch (blockType) {
      case 1:
        if (blockSize < INFO_FIXED_SIZE) throw blockError(1, offset, `size ${blockSize} is below the minimum of ${INFO_FIXED_SIZE}`);
        info = parseInfoBlock(blockData);
        lsbLayout = isLsbLayout(blockData);
        break;
      case 2:
        if (blockSize < COMMON_SIZE) throw blockError(2, offset, `size ${blockSize} is below the minimum of ${COMMON_SIZE}`);
        commonData = blockData;
        break;
      case 3:
        pages = parsePagesBlock(blockData);
        break;
      case 4:
        if (blockSize % CHAR_SIZE !== 0) throw blockError(4, offset, `size ${blockSize} is not a multiple of ${CHAR_SIZE}`);
        charsData = blockData;
        break;
      case 5:
        if (blockSize % KERNING_SIZE !== 0) throw blockError(5, offset, `size ${blockSize} is not a multiple of ${KERNING_SIZE}`);
        kerningsData = blockData;
        break;
    }
    offset = start + blockSize;
  }

  if (!info) throw new Error("Missing info block (type 1)");
  if (!commonData) throw new Error("Missing common block (type 2)");

  // The packed bit's position follows the layout detected from the info block
  const common = parseCommonBlock(commonData, lsbLayout);

  // Decode chars once every block is read: their text depends on info.unicode and info.charSet
  const toChar = makeCharDecoder(info);
  const chars = charsData ? parseCharsBlock(charsData, toChar) : [];
  const kernings = kerningsData ? parseKerningsBlock(kerningsData, toChar) : [];

  return { info, common, pages, chars, kernings };
}
