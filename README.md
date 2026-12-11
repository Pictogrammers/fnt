# @pictogrammers/fnt

Parse and serialize [AngelCode BMFont](https://www.angelcode.com/products/bmfont/doc/file_format.html) font descriptors (`.fnt`) in all three formats BMFont writes: binary, text and XML.

Supports Node.js and the browser. No runtime dependencies.

## Install

```sh
npm install @pictogrammers/fnt
```

## API

```ts
import { readFnt, writeFnt, readTextFnt, writeTextFnt, readXmlFnt, writeXmlFnt } from '@pictogrammers/fnt';
import type { FntFont, FntInfo, FntCommon, FntChar, FntKerning, WriteFntOptions } from '@pictogrammers/fnt';

// Binary
readFnt(input: ArrayBuffer | ArrayBufferView): FntFont  // Uint8Array, Buffer, DataView, ...
writeFnt(font: FntFont, options?: { strict?: boolean }): Uint8Array

// Text
readTextFnt(input: string | ArrayBuffer | ArrayBufferView): FntFont
writeTextFnt(font: FntFont, options?: { strict?: boolean }): string

// XML
readXmlFnt(input: string | ArrayBuffer | ArrayBufferView): FntFont
writeXmlFnt(font: FntFont, options?: { strict?: boolean }): string
```

All three readers return the same `FntFont` object, so a font read in one format can be written in another. Reading is lenient: the readers accept files that break the spec's rules and return their values as stored. Writing is strict: by default, the writers only write files that follow the spec.

### `FntFont`

```ts
interface FntFont {
  info: FntInfo;       // face name, size, flags, padding, spacing
  common: FntCommon;   // line height, texture dimensions, channel layout
  pages: string[];     // texture filenames, one per page
  chars: FntChar[];    // per-glyph texture coordinates and metrics
  kernings: FntKerning[];
}
```

See [`shared.ts`](./src/shared.ts) for the full type definitions.

### Errors

`readFnt` throws an `Error` for a file that isn't BMF version 3, has a missing info or common block, or is truncated or malformed (for example, a block that runs past the end of the file). It doesn't skip the bad data.

`readTextFnt` and `readXmlFnt` only throw when the input has neither an info nor a common tag, or is in one of the other formats (the message names the reader to use).

`writeFnt` always throws when the file can't be written correctly:

- A `RangeError` names the field when a value isn't an integer that fits its field type (for example, `chars[3].page` is a uint8 and `info.fontSize` is an int16).
- An `Error` when `common.pages` differs from `pages.length`.
- An `Error` when page names don't all have the same UTF-8 byte length (the spec requires it), or a page name is empty.
- An `Error` when the face name or a page name contains a null character.

By default (`strict: true`), `writeFnt` also throws an `Error` naming the field when a value breaks one of the spec's rules:

- `alphaChnl`, `redChnl`, `greenChnl` and `blueChnl` must be 0–4.
- A char's `chnl` must be 15 if the font isn't packed, and 1, 2, 4 or 8 if it is.
- A char's `page` must be the index of an existing page.
- A char's rectangle must lie inside the `scaleW` × `scaleH` texture.
- Char ids must be unique. In a unicode font they must be Unicode code points (up to U+10FFFF, excluding surrogates); in a non-unicode font they must be at most 0xFFFF. The exception is 0xFFFFFFFF, the id BMFont gives its optional "invalid char" glyph (-1).
- Kerning pairs must reference existing char ids and must not repeat.
- At least one kerning pair must have a non-zero amount; the spec only includes the kerning block in that case.

Pass `{ strict: false }` to skip these checks, for example to write back a font read from a file that doesn't follow the spec:

```ts
const font = readFnt(nonConformingBytes);  // reading is lenient
writeFnt(font);                            // throws, naming the first rule the font breaks
writeFnt(font, { strict: false });         // writes the values as they are
```

`writeTextFnt` and `writeXmlFnt` use the same options and the same strict rules. Text and XML can hold any integer, so outside strict mode they only require integers. In strict mode they also apply the binary field ranges and the `common.pages` check, so their output also converts to binary. They don't require page names of equal length; only the binary layout needs that.

`writeFnt` can't check anything that depends on the texture files. It can't confirm that the page names exist, that `scaleW`/`scaleH` match the textures' real size, or that the channel fields describe the pixels. Values the spec doesn't limit, such as `fontSize`, `base` and `lineHeight`, are written as given.

### Text and XML formats

The spec describes what each tag and key means, but gives no grammar for the text or XML files. The writers match the files the BMFont tool writes, which other readers expect:

- **Layout.** Lines end in CRLF. The text writer pads char and kerning values into columns as BMFont does. The kerning lines (or `<kernings>` element) are left out when there are no pairs.
- **`charset`.** Written as BMFont's name for `info.charSet` (`ANSI`, `SHIFTJIS`, `RUSSIAN`, ...), as its number if it has no name, or as `""` for a unicode font with `charSet` 0.
- **Invalid-char glyph.** Id 0xFFFFFFFF is written as `-1`, as BMFont writes it, and read back as 0xFFFFFFFF.
- **`fixedHeight`.** BMFont doesn't write it in any format. To keep everything `writeFnt` stores, the writers add `fixedHeight=1` to the info tag, but only when it's set.
- **Escaping.** BMFont escapes nothing. `writeXmlFnt` escapes names, so its output is always well-formed XML. The text format has no escaping, so `writeTextFnt` refuses a `"` in a name in strict mode, and a line break always.

The readers accept what other tools write:

- Any line ending, extra or missing whitespace, a byte order mark, and UTF-8, UTF-16 or Windows-1252 bytes. `readXmlFnt` also honours an encoding declaration.
- Keys and tags in any order or case, quoted or unquoted values, and quotes left unescaped inside a quoted value.
- Unknown tags and keys are ignored. Missing keys get BMFont's defaults (for example, `stretchH` 100 and `chnl` 15). Numbers are read like C's `strtol`, so `1.5` reads as 1.
- The `chars count` and `kernings count` values aren't trusted; every char and kerning tag is read. Pages are placed by their `id`.
- `readXmlFnt` finds the elements wherever they're nested. It skips comments, CDATA and doctypes, and decodes entities.
- Some tools (Hiero, for one) write `unicode=0` with `charset=""` for Unicode ids. The readers return the flags as stored, but decode those ids as Unicode for `char`, `firstChar` and `secondChar`.

### Notes

- **Flag bit order.** The spec numbers the bitfield bits from the most significant end ("bit 0: smooth" is `0x80`, "bit 7: packed" is `0x01`). That's what BMFont writes and what `writeFnt` writes. Some tools read the numbers the other way round (smooth `0x01`, packed `0x80`). BMFont never sets the three lowest info bits, so `readFnt` reads files that set any of them with that layout instead.
- **`char`, `firstChar`, `secondChar`.** These are derived from the ids when reading. `writeFnt` ignores them and writes `id`, `first` and `second`. For unicode fonts they're code points. For non-unicode fonts the ids are decoded with the code page `info.charSet` selects (0 = Windows-1252, 128 = Shift-JIS, 204 = Windows-1251, ...). An id that doesn't decode to one character gives `""`.
- **Kerning block.** `writeFnt` leaves the kerning block out when there are no pairs, as the spec allows. A file with an empty kerning block won't be rewritten byte for byte.

### Upgrading from 1.x

Version 2.0.0 has breaking changes:

- Flags are read and written in BMFont's bit order (see Notes above). Files that use the other bit order are still read correctly.
- `writeFnt` throws where it used to write invalid files silently (see Errors above). Unequal page-name lengths used to be padded with extra nulls. Use `{ strict: false }` to keep writing fonts that break the spec's value rules.
- `readFnt` throws on truncated or malformed files instead of returning partial data.

---

## Node.js

### Read a font

```ts
import { readFileSync } from 'fs';
import { readFnt } from '@pictogrammers/fnt';

const font = readFnt(readFileSync('OpenSans-Regular-16.fnt'));

console.log(font.info.face);        // "Open Sans"
console.log(font.info.fontSize);    // -16  (negative: the size matches the character height)
console.log(font.common.lineHeight); // 21
console.log(font.pages);            // ["OpenSans-Regular-16.png"]
console.log(font.chars.length);     // 95
console.log(font.kernings.length);  // 23
```

### Inspect glyphs

```ts
// Find the metrics for a specific character
const glyph = font.chars.find(c => c.char === 'A');
if (glyph) {
  console.log(glyph.x, glyph.y);           // position in texture atlas
  console.log(glyph.width, glyph.height);  // size in texture atlas
  console.log(glyph.xoffset, glyph.yoffset, glyph.xadvance);
}

// Get kerning between two characters
const kern = font.kernings.find(k => k.firstChar === 'T' && k.secondChar === 'a');
console.log(kern?.amount); // -1
```

### Write a font

```ts
import { readFileSync, writeFileSync } from 'fs';
import { readFnt, writeFnt } from '@pictogrammers/fnt';

const font = readFnt(readFileSync('OpenSans-Regular-16.fnt'));

// Modify and write back
font.info.outline = 1;

writeFileSync('OpenSans-Regular-16-modified.fnt', writeFnt(font));
```

### Convert between formats

```ts
import { readFileSync, writeFileSync } from 'fs';
import { readTextFnt, writeFnt, writeXmlFnt } from '@pictogrammers/fnt';

const font = readTextFnt(readFileSync('font.fnt'));  // text descriptor
writeFileSync('font-binary.fnt', writeFnt(font));    // binary
writeFileSync('font.xml', writeXmlFnt(font));        // XML
```

### Convert to JSON

```ts
import { readFileSync, writeFileSync } from 'fs';
import { readFnt } from '@pictogrammers/fnt';

const font = readFnt(readFileSync('OpenSans-Regular-16.fnt'));
writeFileSync('OpenSans-Regular-16.json', JSON.stringify(font, null, 2));
```

---

## Web

### Read via `fetch`

```ts
import { readFnt } from '@pictogrammers/fnt';

const font = readFnt(await fetch('fonts/OpenSans-Regular-16.fnt').then(r => r.arrayBuffer()));

console.log(font.info.face);         // "Open Sans"
console.log(font.common.lineHeight); // 21
```

### Read via file picker

```ts
import { readFnt } from '@pictogrammers/fnt';

async function openFont() {
  const [handle] = await window.showOpenFilePicker({
    types: [{ description: 'BMFont', accept: { 'application/octet-stream': ['.fnt'] } }],
  });
  const file = await handle.getFile();
  return readFnt(await file.arrayBuffer());
}

const font = await openFont();
console.log(font.info.face);
```

### Write via file picker (save)

```ts
import { writeFnt } from '@pictogrammers/fnt';

async function saveFont(font) {
  const handle = await window.showSaveFilePicker({
    suggestedName: 'font.fnt',
    types: [{ description: 'BMFont', accept: { 'application/octet-stream': ['.fnt'] } }],
  });
  const writable = await handle.createWritable();
  await writable.write(writeFnt(font));
  await writable.close();
}
```

### Write via download link

```ts
import { writeFnt } from '@pictogrammers/fnt';

function downloadFont(font, filename = 'font.fnt') {
  const url = URL.createObjectURL(new Blob([writeFnt(font)], { type: 'application/octet-stream' }));
  Object.assign(document.createElement('a'), { href: url, download: filename }).click();
  URL.revokeObjectURL(url);
}
```

## Fonts

The fonts included in this repo are for testing only borrowed from the [Moddable SDK](https://github.com/Moddable-OpenSource/moddable). The fixtures in `src/tests/fonts/` were corrected to follow the spec. The originals are kept in `src/tests/fonts/nonconforming/` to test reading files that don't follow it; see [`src/tests/fonts/README.md`](./src/tests/fonts/README.md).
