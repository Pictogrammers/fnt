// Parser for the AngelCode BMFont XML format (.fnt / .xml)
// Spec (tag meanings): https://www.angelcode.com/products/bmfont/doc/file_format.html
//
//   <font>
//     <info face="Arial" size="32" ... padding="0,0,0,0" spacing="1,1"/>
//     <common lineHeight="32" ... />
//     <pages><page id="0" file="arial_0.png" /></pages>
//     <chars count="1"><char id="65" x="10" ... /></chars>
//     <kernings count="1"><kerning first="65" second="86" amount="-2" /></kernings>
//   </font>
//
// Reading is lenient, with a small scanner instead of a strict XML parser: elements are
// found wherever they are nested, names and keys ignore case, values may use either quote
// or none, unescaped quotes and ampersands (BMFont escapes nothing) are tolerated, and
// comments, CDATA, doctypes and processing instructions are skipped.

import type { FntFont } from "./shared.js";
import type { Tag } from "./attributes.js";
import { buildFont, decodeInput, readQuoted } from "./attributes.js";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeValue(raw: string): string {
  // XML turns literal tabs and line breaks in attribute values into spaces
  return raw.replace(/[\t\n\r]/g, " ").replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);/g, (entity, name: string) => {
    if (name[0] !== "#") return ENTITIES[name] ?? entity;
    const code = name[1] === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    try {
      return String.fromCodePoint(code);
    } catch {
      return entity;
    }
  });
}

function skipTo(source: string, from: number, end: string): number {
  const at = source.indexOf(end, from);
  return at === -1 ? source.length : at + end.length;
}

function parseElement(source: string, pos: number): { attrs: Map<string, string>; end: number } {
  const attrs = new Map<string, string>();
  const key = /[^\s=/>]+/y;
  while (pos < source.length) {
    while (/\s/.test(source[pos] ?? "")) pos++;
    if (source[pos] === ">") return { attrs, end: pos + 1 };
    if (source.startsWith("/>", pos)) return { attrs, end: pos + 2 };
    key.lastIndex = pos;
    const match = key.exec(source);
    if (!match) {
      pos++; // a stray "=" or "/"
      continue;
    }
    pos = key.lastIndex;
    let value = "";
    let p = pos;
    while (/\s/.test(source[p] ?? "")) p++;
    if (source[p] === "=") {
      p++;
      const valueStart = p;
      while (/\s/.test(source[p] ?? "")) p++;
      // bold= italic="0": after a space, another attribute means this value is empty
      if (p > valueStart && /^[^\s="'/>]+\s*=/.test(source.slice(p, p + 256))) {
        p = valueStart;
      } else if (source[p] === '"' || source[p] === "'") {
        const quoted = readQuoted(source, p, "XML");
        value = decodeValue(quoted.value);
        p = quoted.end;
      } else {
        const raw = /[^\s>]*/y;
        raw.lastIndex = p;
        let token = raw.exec(source)![0];
        if (token.endsWith("/") && source[p + token.length] === ">") token = token.slice(0, -1);
        value = decodeValue(token);
        p += token.length;
      }
      pos = p;
    }
    const name = match[0].toLowerCase();
    if (!attrs.has(name)) attrs.set(name, value);
  }
  return { attrs, end: pos };
}

/** Reads a BMFont XML descriptor. Returns the same shape as readFnt. */
export function readXmlFnt(input: string | ArrayBuffer | ArrayBufferView): FntFont {
  const source = decodeInput(input, "readXmlFnt", "XML");
  const head = source.trimStart();
  if (head.startsWith("BMF")) throw new Error("readXmlFnt: this is a binary font; use readFnt");
  if (/^(info|common)\b/i.test(head)) throw new Error("readXmlFnt: this is a text font; use readTextFnt");

  const tags: Tag[] = [];
  const name = /[A-Za-z_][\w.:-]*/y;
  let pos = 0;
  while ((pos = source.indexOf("<", pos)) !== -1) {
    if (source.startsWith("<!--", pos)) pos = skipTo(source, pos + 4, "-->");
    else if (source.startsWith("<![CDATA[", pos)) pos = skipTo(source, pos + 9, "]]>");
    else if (source.startsWith("<?", pos)) pos = skipTo(source, pos + 2, "?>");
    else if (source.startsWith("<!", pos) || source.startsWith("</", pos)) pos = skipTo(source, pos + 2, ">");
    else {
      name.lastIndex = pos + 1;
      const match = name.exec(source);
      if (!match) {
        pos++;
        continue;
      }
      const element = parseElement(source, name.lastIndex);
      // Drop any namespace prefix (bm:char reads as char)
      tags.push({ name: match[0].replace(/^.*:/, "").toLowerCase(), attrs: element.attrs });
      pos = element.end;
    }
  }
  return buildFont(tags, "XML", "readXmlFnt");
}
