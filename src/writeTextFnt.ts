// Serializer for the AngelCode BMFont text format (.fnt)
// Spec (tag meanings): https://www.angelcode.com/products/bmfont/doc/file_format.html
// Layout: byte for byte what the BMFont tool writes (SaveFont in its source),
// including its column padding on char and kerning lines and CRLF line endings.

import type { FntFont } from "./shared.js";
import type { WriteFntOptions } from "./validate.js";
import { EOL, charsetText, checkForWrite, flag, idText } from "./attributes.js";

// printf's %-Nd: left-aligned in a field N characters wide
function col(value: number | string, width: number): string {
  return String(value).padEnd(width);
}

/**
 * Writes a BMFont text descriptor. Holds everything writeFnt stores; fixedHeight,
 * which BMFont never writes in this format, is added as fixedHeight=1 only when set.
 */
export function writeTextFnt(font: FntFont, options: WriteFntOptions = {}): string {
  checkForWrite(font, options, "text");
  const { info, common, pages, chars, kernings } = font;
  const { padding: p, spacing: s } = info;

  const lines = [
    `info face="${info.face}" size=${info.fontSize} bold=${flag(info.bold)} italic=${flag(info.italic)} ` +
      `charset="${charsetText(info)}" unicode=${flag(info.unicode)} stretchH=${info.stretchH} ` +
      `smooth=${flag(info.smooth)} aa=${info.aa} padding=${p.up},${p.right},${p.down},${p.left} ` +
      `spacing=${s.horizontal},${s.vertical} outline=${info.outline}` +
      (info.fixedHeight ? " fixedHeight=1" : ""),
    `common lineHeight=${common.lineHeight} base=${common.base} scaleW=${common.scaleW} scaleH=${common.scaleH} ` +
      `pages=${common.pages} packed=${flag(common.packed)} alphaChnl=${common.alphaChnl} ` +
      `redChnl=${common.redChnl} greenChnl=${common.greenChnl} blueChnl=${common.blueChnl}`,
    ...pages.map((file, id) => `page id=${id} file="${file}"`),
    `chars count=${chars.length}`,
    ...chars.map(c =>
      `char id=${col(idText(c.id), 4)} x=${col(c.x, 5)} y=${col(c.y, 5)} width=${col(c.width, 5)} ` +
      `height=${col(c.height, 5)} xoffset=${col(c.xoffset, 5)} yoffset=${col(c.yoffset, 5)} ` +
      `xadvance=${col(c.xadvance, 5)} page=${col(c.page, 2)} chnl=${col(c.chnl, 2)}`),
  ];
  // Like the binary kerning block, BMFont only writes kerning lines when there are pairs
  if (kernings.length > 0) {
    lines.push(`kernings count=${kernings.length}`);
    for (const k of kernings)
      lines.push(`kerning first=${col(idText(k.first), 3)} second=${col(idText(k.second), 3)} amount=${col(k.amount, 4)}`);
  }
  return lines.map(line => line + EOL).join("");
}
