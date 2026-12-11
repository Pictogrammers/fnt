// Parser for the AngelCode BMFont text format (.fnt)
// Spec (tag meanings): https://www.angelcode.com/products/bmfont/doc/file_format.html
//
// Each line is a tag followed by key=value pairs:
//   info face="Arial" size=32 bold=0 ... padding=0,0,0,0 spacing=1,1
//   char id=65   x=10    y=0 ...
// The spec gives no grammar, so reading is lenient: any line ending, extra or missing
// whitespace, keys in any order or case, quoted or unquoted values, unknown tags and
// keys ignored, missing keys defaulted, and count lines not trusted.

import type { FntFont } from "./shared.js";
import type { Tag } from "./attributes.js";
import { buildFont, decodeInput, readQuoted } from "./attributes.js";

function parseLine(line: string, start: number): Map<string, string> {
  const attrs = new Map<string, string>();
  const key = /[^\s=]+/y;
  let pos = start;
  while (pos < line.length) {
    while (/\s/.test(line[pos] ?? "")) pos++;
    key.lastIndex = pos;
    const match = key.exec(line);
    if (!match) {
      pos++; // a stray "="
      continue;
    }
    pos = key.lastIndex;
    let value = "";
    let p = pos;
    while (/\s/.test(line[p] ?? "")) p++;
    if (line[p] === "=") {
      p++;
      const valueStart = p;
      while (line[p] === " " || line[p] === "\t") p++;
      // "bold= italic=0": after a space, a key=value pair means this value is empty
      if (p > valueStart && /^[^\s="']+\s*=/.test(line.slice(p))) {
        p = valueStart;
      } else if (line[p] === '"' || line[p] === "'") {
        const quoted = readQuoted(line, p, "text");
        value = quoted.value;
        p = quoted.end;
      } else {
        const end = line.slice(p).search(/\s/);
        value = end === -1 ? line.slice(p) : line.slice(p, p + end);
        p = end === -1 ? line.length : p + end;
      }
      pos = p;
    }
    const name = match[0].toLowerCase();
    if (!attrs.has(name)) attrs.set(name, value);
  }
  return attrs;
}

/** Reads a BMFont text descriptor. Returns the same shape as readFnt. */
export function readTextFnt(input: string | ArrayBuffer | ArrayBufferView): FntFont {
  const source = decodeInput(input, "readTextFnt", "text");
  const head = source.trimStart();
  if (head.startsWith("<")) throw new Error("readTextFnt: this is an XML font; use readXmlFnt");
  if (head.startsWith("BMF")) throw new Error("readTextFnt: this is a binary font; use readFnt");

  const tags: Tag[] = [];
  for (const raw of source.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    const match = /^[A-Za-z_][\w-]*(?=\s|$)/.exec(line);
    if (match) tags.push({ name: match[0].toLowerCase(), attrs: parseLine(line, match[0].length) });
  }
  return buildFont(tags, "text", "readTextFnt");
}
