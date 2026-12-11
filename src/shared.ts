export interface FntPadding {
  up: number;
  right: number;
  down: number;
  left: number;
}

export interface FntSpacing {
  horizontal: number;
  vertical: number;
}

export interface FntInfo {
  /** Null-terminated UTF-8 font name. */
  face: string;
  /** int16. Negative values mean the size matches the character height rather than the cell height. */
  fontSize: number;
  bold: boolean;
  italic: boolean;
  /** When false, char ids are codes in the code page selected by `charSet`. */
  unicode: boolean;
  smooth: boolean;
  fixedHeight: boolean;
  /** uint8. Windows charset id (0 = ANSI, 128 = Shift-JIS, ...). Only meaningful when `unicode` is false. */
  charSet: number;
  /** uint16. Height stretch in percent; 100 means no stretch. */
  stretchH: number;
  /** uint8. Supersampling level; 1 means none. */
  aa: number;
  /** Each side is a uint8. */
  padding: FntPadding;
  /** Each axis is a uint8. */
  spacing: FntSpacing;
  /** uint8. Outline thickness. */
  outline: number;
}

export interface FntCommon {
  /** uint16. Distance in pixels between each line of text. */
  lineHeight: number;
  /** uint16. Pixels from the top of the line to the base of the characters. */
  base: number;
  /** uint16. Texture width. */
  scaleW: number;
  /** uint16. Texture height. */
  scaleH: number;
  /** uint16. Number of texture pages; must equal `FntFont.pages.length` when writing. */
  pages: number;
  /** True when monochrome characters are packed into each texture channel. */
  packed: boolean;
  /** uint8. 0 = glyph, 1 = outline, 2 = glyph and outline, 3 = zero, 4 = one. */
  alphaChnl: number;
  /** uint8. Same values as `alphaChnl`. */
  redChnl: number;
  /** uint8. Same values as `alphaChnl`. */
  greenChnl: number;
  /** uint8. Same values as `alphaChnl`. */
  blueChnl: number;
}

export interface FntChar {
  /** uint32. Character id; authoritative when writing. */
  id: number;
  /** Text for `id`, derived when reading ("" if it can't be decoded). Ignored by `writeFnt`. */
  char: string;
  /** uint16. */
  x: number;
  /** uint16. */
  y: number;
  /** uint16. */
  width: number;
  /** uint16. */
  height: number;
  /** int16. */
  xoffset: number;
  /** int16. */
  yoffset: number;
  /** int16. */
  xadvance: number;
  /** uint8. Index into `FntFont.pages`. */
  page: number;
  /** uint8. Texture channel holding the glyph: 1 = blue, 2 = green, 4 = red, 8 = alpha, 15 = all. */
  chnl: number;
}

export interface FntKerning {
  /** uint32. */
  first: number;
  /** Text for `first`, derived when reading. Ignored by `writeFnt`. */
  firstChar: string;
  /** uint32. */
  second: number;
  /** Text for `second`, derived when reading. Ignored by `writeFnt`. */
  secondChar: string;
  /** int16. */
  amount: number;
}

export interface FntFont {
  info: FntInfo;
  common: FntCommon;
  /** Texture file names; the spec requires every name to have the same byte length. */
  pages: string[];
  chars: FntChar[];
  kernings: FntKerning[];
}

// The spec numbers bits from the most significant end ("bit 0: smooth",
// "bit 7: packed"). These masks match what the BMFont tool writes and what
// other BMFont readers expect.
export const INFO_BITS = {
  smooth: 0x80,
  unicode: 0x40,
  italic: 0x20,
  bold: 0x10,
  fixedHeight: 0x08,
} as const;

export const COMMON_BITS = {
  packed: 0x01,
} as const;

// Some third-party tools read the spec's bit numbers from the least significant
// end instead. BMFont never sets the three lowest info bits, so a file that sets
// any of them was written with these masks; readFnt accepts both layouts.
export const LSB_INFO_BITS = {
  smooth: 0x01,
  unicode: 0x02,
  italic: 0x04,
  bold: 0x08,
  fixedHeight: 0x10,
} as const;

export const LSB_COMMON_BITS = {
  packed: 0x80,
} as const;

export const BMFONT_RESERVED_INFO_BITS = 0x07;

export const INFO_FIXED_SIZE = 14;
export const COMMON_SIZE = 15;
export const CHAR_SIZE = 20;
export const KERNING_SIZE = 10;

// Windows charset ids (LOGFONT lfCharSet) mapped to WHATWG encoding labels
const CHARSET_ENCODINGS: Record<number, string> = {
  0: "windows-1252",   // ANSI_CHARSET
  77: "macintosh",     // MAC_CHARSET
  128: "shift_jis",    // SHIFTJIS_CHARSET
  129: "euc-kr",       // HANGUL_CHARSET
  134: "gbk",          // GB2312_CHARSET
  136: "big5",         // CHINESEBIG5_CHARSET
  161: "windows-1253", // GREEK_CHARSET
  162: "windows-1254", // TURKISH_CHARSET
  163: "windows-1258", // VIETNAMESE_CHARSET
  177: "windows-1255", // HEBREW_CHARSET
  178: "windows-1256", // ARABIC_CHARSET
  186: "windows-1257", // BALTIC_CHARSET
  204: "windows-1251", // RUSSIAN_CHARSET
  222: "windows-874",  // THAI_CHARSET
  238: "windows-1250", // EASTEUROPE_CHARSET
};

export function charSetEncoding(charSet: number): string | undefined {
  return CHARSET_ENCODINGS[charSet];
}
