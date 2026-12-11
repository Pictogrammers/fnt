// Serializer for the AngelCode BMFont XML format (.fnt / .xml)
// Spec (tag meanings): https://www.angelcode.com/products/bmfont/doc/file_format.html
// Layout: what the BMFont tool writes (SaveFont in its source), with CRLF line endings.
// Unlike BMFont, names are escaped, so the output is always well-formed XML.

import type { FntFont } from "./shared.js";
import type { WriteFntOptions } from "./validate.js";
import { EOL, charsetText, checkForWrite, flag, idText } from "./attributes.js";

function escape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\t/g, "&#9;")
    .replace(/\n/g, "&#10;")
    .replace(/\r/g, "&#13;");
}

/**
 * Writes a BMFont XML descriptor. Holds everything writeFnt stores; fixedHeight,
 * which BMFont never writes in this format, is added as fixedHeight="1" only when set.
 */
export function writeXmlFnt(font: FntFont, options: WriteFntOptions = {}): string {
  checkForWrite(font, options, "XML");
  const { info, common, pages, chars, kernings } = font;
  const { padding: p, spacing: s } = info;

  const lines = [
    `<?xml version="1.0"?>`,
    `<font>`,
    `  <info face="${escape(info.face)}" size="${info.fontSize}" bold="${flag(info.bold)}" italic="${flag(info.italic)}" ` +
      `charset="${escape(charsetText(info))}" unicode="${flag(info.unicode)}" stretchH="${info.stretchH}" ` +
      `smooth="${flag(info.smooth)}" aa="${info.aa}" padding="${p.up},${p.right},${p.down},${p.left}" ` +
      `spacing="${s.horizontal},${s.vertical}" outline="${info.outline}"` +
      (info.fixedHeight ? ` fixedHeight="1"` : "") + `/>`,
    `  <common lineHeight="${common.lineHeight}" base="${common.base}" scaleW="${common.scaleW}" scaleH="${common.scaleH}" ` +
      `pages="${common.pages}" packed="${flag(common.packed)}" alphaChnl="${common.alphaChnl}" ` +
      `redChnl="${common.redChnl}" greenChnl="${common.greenChnl}" blueChnl="${common.blueChnl}"/>`,
    `  <pages>`,
    ...pages.map((file, id) => `    <page id="${id}" file="${escape(file)}" />`),
    `  </pages>`,
    `  <chars count="${chars.length}">`,
    ...chars.map(c =>
      `    <char id="${idText(c.id)}" x="${c.x}" y="${c.y}" width="${c.width}" height="${c.height}" ` +
      `xoffset="${c.xoffset}" yoffset="${c.yoffset}" xadvance="${c.xadvance}" page="${c.page}" chnl="${c.chnl}" />`),
    `  </chars>`,
  ];
  // Like the binary kerning block, BMFont only writes kernings when there are pairs
  if (kernings.length > 0) {
    lines.push(`  <kernings count="${kernings.length}">`);
    for (const k of kernings)
      lines.push(`    <kerning first="${idText(k.first)}" second="${idText(k.second)}" amount="${k.amount}" />`);
    lines.push(`  </kernings>`);
  }
  lines.push(`</font>`);
  return lines.map(line => line + EOL).join("");
}
