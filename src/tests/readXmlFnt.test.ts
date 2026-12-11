import { describe, it, expect } from "vitest";
import { readXmlFnt } from "../readXmlFnt.js";
import { readFnt } from "../readFnt.js";
import { writeFnt } from "../writeFnt.js";
import { SAMPLE_FONT, SAMPLE_TEXT, SAMPLE_XML } from "./helpers.js";

const INFO = '<info face="Test" size="16" unicode="1"/>';
const COMMON = '<common lineHeight="20" base="16" scaleW="128" scaleH="128" pages="1"/>';

/** A minimal document with the given elements after info and common. */
function doc(body: string, { info = INFO, common = COMMON } = {}): string {
  return `<?xml version="1.0"?>\n<font>\n${info}\n${common}\n${body}\n</font>\n`;
}

describe("readXmlFnt – BMFont output", () => {
  it("reads the file BMFont writes into the same shape readFnt returns", () => {
    expect(readXmlFnt(SAMPLE_XML)).toEqual(SAMPLE_FONT);
  });

  it("returns exactly what readFnt returns for the same font", () => {
    expect(readXmlFnt(SAMPLE_XML)).toEqual(readFnt(writeFnt(SAMPLE_FONT)));
  });
});

describe("readXmlFnt – input types", () => {
  const bytes = new TextEncoder().encode(SAMPLE_XML);

  it.each([
    ["a string", SAMPLE_XML],
    ["a Uint8Array", bytes],
    ["a Buffer", Buffer.from(bytes)],
    ["an ArrayBuffer", bytes.buffer],
  ])("accepts %s", (_, input) => {
    expect(readXmlFnt(input)).toEqual(SAMPLE_FONT);
  });

  it("throws a TypeError for anything else", () => {
    expect(() => readXmlFnt({} as never)).toThrow(TypeError);
  });

  it("skips a byte order mark", () => {
    expect(readXmlFnt(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes]))).toEqual(SAMPLE_FONT);
    expect(readXmlFnt("﻿" + SAMPLE_XML)).toEqual(SAMPLE_FONT);
  });

  it("decodes UTF-16 with a byte order mark", () => {
    const utf16 = new Uint8Array(2 + SAMPLE_XML.length * 2);
    utf16.set([0xfe, 0xff]);
    for (let i = 0; i < SAMPLE_XML.length; i++) utf16[3 + i * 2] = SAMPLE_XML.charCodeAt(i);
    expect(readXmlFnt(utf16)).toEqual(SAMPLE_FONT);
  });

  it("honours the encoding in the XML declaration", () => {
    const head = new TextEncoder().encode('<?xml version="1.0" encoding="ISO-8859-1"?><font><info face="Caf');
    const tail = new TextEncoder().encode('"/><common/></font>');
    expect(readXmlFnt(new Uint8Array([...head, 0xe9, ...tail])).info.face).toBe("Café");
  });

  it("falls back to windows-1252 for bytes that aren't UTF-8 and declare no encoding", () => {
    const head = new TextEncoder().encode('<font><info face="Caf');
    const tail = new TextEncoder().encode('"/><common/></font>');
    expect(readXmlFnt(new Uint8Array([...head, 0xe9, ...tail])).info.face).toBe("Café");
  });

  it("reads UTF-8 when the declaration names an unknown encoding", () => {
    const xml = '<?xml version="1.0" encoding="not-real"?><font><info face="Café ✓"/></font>';
    expect(readXmlFnt(new TextEncoder().encode(xml)).info.face).toBe("Café ✓");
  });
});

describe("readXmlFnt – document leniency", () => {
  it("reads a document without an XML declaration, on one line", () => {
    expect(readXmlFnt(SAMPLE_XML.replace(/<\?xml[^>]*\?>/, "").replace(/\r\n\s*/g, ""))).toEqual(SAMPLE_FONT);
  });

  it("reads elements wherever they are nested", () => {
    const xml = `<root><meta><font>${INFO}<x>${COMMON}</x><page id="0" file="a.png"/><char id="65"/><group><kerning first="65" second="65" amount="1"/></group></font></meta></root>`;
    const font = readXmlFnt(xml);
    expect(font.pages).toEqual(["a.png"]);
    expect(font.chars).toHaveLength(1);
    expect(font.kernings).toHaveLength(1);
  });

  it("reads elements written with closing tags instead of />", () => {
    const font = readXmlFnt(doc('<chars><char id="65" x="3"></char></chars><kernings><kerning first="65" second="65" amount="2"></kerning></kernings>'));
    expect(font.chars[0]).toMatchObject({ id: 65, x: 3 });
    expect(font.kernings[0].amount).toBe(2);
  });

  it("ignores element and attribute name case and namespace prefixes", () => {
    const font = readXmlFnt('<FONT><bm:Info FACE="X" Unicode="1"/><COMMON LineHeight="9"/><Char ID="65"/></FONT>');
    expect(font.info.face).toBe("X");
    expect(font.common.lineHeight).toBe(9);
    expect(font.chars[0]).toMatchObject({ id: 65, char: "A" });
  });

  it("skips comments, CDATA, doctypes and processing instructions, even when they contain elements", () => {
    const font = readXmlFnt(doc([
      "<!DOCTYPE font>",
      '<!-- <char id="1"/> -->',
      '<![CDATA[ <char id="2"/> ]]>',
      '<?tool <char id="3"/> ?>',
      '<char id="65"/>',
    ].join("\n")));
    expect(font.chars.map(c => c.id)).toEqual([65]);
  });

  it("ignores unknown elements, unknown attributes and text content", () => {
    const font = readXmlFnt(doc('some text<distanceField fieldType="msdf"/><char id="65" letter="A" extra="1">A</char>'));
    expect(font.chars).toHaveLength(1);
    expect(font.chars[0]).not.toHaveProperty("letter");
  });

  it("reads attributes split across lines, with spaces around =", () => {
    const font = readXmlFnt(doc('<char\n  id = "65"\n\tx\n=\n"4"\n/>'));
    expect(font.chars[0]).toMatchObject({ id: 65, x: 4 });
  });

  it("reads single-quoted and unquoted values", () => {
    const font = readXmlFnt(doc("<page id='0' file='a b.png'/><char id=65 x=7/><char id=66 y=8 />"));
    expect(font.pages).toEqual(["a b.png"]);
    expect(font.chars.map(c => [c.id, c.x, c.y])).toEqual([[65, 7, 0], [66, 0, 8]]);
  });

  it("reads an empty value followed by another attribute as empty", () => {
    expect(readXmlFnt('<font><info bold= italic="1" face= size="3"/></font>').info).toMatchObject({ bold: false, italic: true, face: "", fontSize: 3 });
  });

  it("uses the first value when an attribute repeats", () => {
    expect(readXmlFnt(doc('<char id="65" x="1" x="2"/>')).chars[0].x).toBe(1);
  });

  it("reads an unterminated document as far as it goes", () => {
    const font = readXmlFnt('<font><info face="X"/><common lineHeight="5"/><char id="65" x="1"/><char id="66" x=');
    expect(font.chars.map(c => c.id)).toEqual([65, 66]);
  });
});

describe("readXmlFnt – values", () => {
  it("decodes XML entities and character references", () => {
    const font = readXmlFnt(doc('<page id="0" file="a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&#233;&#x2713;.png"/>'));
    expect(font.pages).toEqual([`a&b<c>"d"'eé✓.png`]);
  });

  it("keeps unescaped ampersands and unknown entities (BMFont escapes nothing)", () => {
    expect(readXmlFnt(doc("", { info: '<info face="Tom & Jerry &nbsp; &#xZZ;"/>' })).info.face).toBe("Tom & Jerry &nbsp; &#xZZ;");
  });

  it("keeps unescaped quotes inside a value", () => {
    const font = readXmlFnt(doc("", { info: '<info face="My "Cool" Font" size="12"/>' }));
    expect(font.info.face).toBe('My "Cool" Font');
    expect(font.info.fontSize).toBe(12);
  });

  it("keeps > and / inside quoted values", () => {
    expect(readXmlFnt(doc('<page id="0" file="dir/a>b.png" />')).pages).toEqual(["dir/a>b.png"]);
  });

  it("turns literal tabs and line breaks in a value into spaces, but keeps escaped ones", () => {
    expect(readXmlFnt(doc("", { info: '<info face="a\tb\nc&#10;d&#9;e"/>' })).info.face).toBe("a b c\nd\te");
  });

  it("truncates numbers like strtol does, and defaults values that aren't numbers", () => {
    const char = readXmlFnt(doc('<char id="65" x="1.9" y="12px" width="+3" height="abc" chnl=""/>')).chars[0];
    expect(char).toMatchObject({ x: 1, y: 12, width: 3, height: 0, chnl: 15 });
  });

  it("reads -1 ids as 0xFFFFFFFF", () => {
    expect(readXmlFnt(doc('<char id="-1"/>')).chars[0]).toMatchObject({ id: 0xffffffff, char: "" });
  });

  it("keeps values outside the binary ranges", () => {
    const font = readXmlFnt(doc('<char id="65" x="-5" xadvance="40000"/>', { info: '<info spacing="-2,-2" unicode="1"/>' }));
    expect(font.info.spacing).toEqual({ horizontal: -2, vertical: -2 });
    expect(font.chars[0]).toMatchObject({ x: -5, xadvance: 40000 });
  });

  it("reads booleans written as true and false", () => {
    const font = readXmlFnt('<font><info bold="true" italic="false" unicode="TRUE"/><common packed="false"/></font>');
    expect(font.info).toMatchObject({ bold: true, italic: false, unicode: true });
    expect(font.common.packed).toBe(false);
  });

  it("reads fixedHeight, which BMFont doesn't write but writeXmlFnt can", () => {
    expect(readXmlFnt(doc("", { info: '<info fixedHeight="1"/>' })).info.fixedHeight).toBe(true);
  });

  it("reads charset names and decodes ids in that code page", () => {
    const font = readXmlFnt(doc('<char id="33440"/>', { info: '<info charset="SHIFTJIS" unicode="0"/>' }));
    expect(font.info.charSet).toBe(128);
    expect(font.chars[0].char).toBe("あ");
  });

  it("decodes ids as Unicode for unicode=0 with an empty charset, as Hiero writes", () => {
    const font = readXmlFnt(doc('<char id="8364"/>', { info: '<info charset="" unicode="0"/>' }));
    expect(font.info.unicode).toBe(false);
    expect(font.chars[0].char).toBe("€");
  });
});

describe("readXmlFnt – missing values, counts and pages", () => {
  it("fills missing attributes with BMFont's defaults", () => {
    const font = readXmlFnt("<font><info/><common/><char id='65'/></font>");
    expect(font.info).toMatchObject({ face: "", fontSize: 0, stretchH: 100, aa: 1, charSet: 0, outline: 0 });
    expect(font.common).toMatchObject({ lineHeight: 0, pages: 0, packed: false, alphaChnl: 0 });
    expect(font.chars[0]).toMatchObject({ page: 0, chnl: 15 });
  });

  it("ignores the count attributes", () => {
    const font = readXmlFnt(doc('<chars count="5"><char id="65"/></chars><kernings count="0"><kerning first="65" second="65" amount="1"/></kernings>'));
    expect(font.chars).toHaveLength(1);
    expect(font.kernings).toHaveLength(1);
  });

  it("places pages by id and counts them when common has no pages attribute", () => {
    const font = readXmlFnt(doc('<pages><page id="1" file="b.png"/><page id="0" file="a.png"/></pages>', { common: "<common/>" }));
    expect(font.pages).toEqual(["a.png", "b.png"]);
    expect(font.common.pages).toBe(2);
  });

  it("returns empty lists when there are no pages, chars or kernings", () => {
    const font = readXmlFnt("<font><info/></font>");
    expect([font.pages, font.chars, font.kernings]).toEqual([[], [], []]);
  });
});

describe("readXmlFnt – errors", () => {
  it("throws when the document has no info or common element", () => {
    expect(() => readXmlFnt("<font></font>")).toThrow("readXmlFnt: not a BMFont XML file (no info or common element)");
    expect(() => readXmlFnt("")).toThrow(/no info or common element/);
  });

  it("points to readTextFnt for a text font", () => {
    expect(() => readXmlFnt(SAMPLE_TEXT)).toThrow("readXmlFnt: this is a text font; use readTextFnt");
  });

  it("points to readFnt for a binary font", () => {
    expect(() => readXmlFnt(writeFnt(SAMPLE_FONT))).toThrow("readXmlFnt: this is a binary font; use readFnt");
  });
});
