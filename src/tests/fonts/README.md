# Test fonts

The fonts come from the [Moddable SDK](https://github.com/Moddable-OpenSource/moddable) and are used for testing only.

## `fonts/` — spec-conforming fixtures

These files follow the [AngelCode BMFont binary format](https://www.angelcode.com/products/bmfont/doc/file_format.html). They were made from the originals by patching the bytes listed below. Glyph positions, sizes, offsets, advances and kerning pairs weren't changed.

| Field | Original | Fixed | Why |
| --- | --- | --- | --- |
| info `bitField` | `0x03` | `0xC0` (smooth, unicode); `0xE0` for `OpenSans-SemiboldItalic-18` (also italic) | The spec's bit 0 is the most significant bit, as BMFont writes it. The original value sets only reserved bits. |
| info `fontSize` | -13163, 12307, 21889, -19763, -28160 | the negative em size: the size in the file name, and -20 for `myFont` | Each font's `lineHeight` matches its typeface's line spacing at that em size. `myFont`'s full-width CJK glyphs advance 20 px. |
| common `bitField` | `0x80` | `0x00` (not packed) | `0x80` sets only reserved bits; the glyphs aren't packed into separate channels. |
| common `alphaChnl` / `redChnl` / `greenChnl` / `blueChnl` | 0 / 0 / 0 / 0 | 0 / 3 / 3 / 3 | The textures are black text with alpha: glyph in alpha, zero in RGB. |
| common `base` | `myFont` 27, `Roboto-Regular-18` 16 | 20, 19 | In every other fixture, `base` is one pixel above the bottom of "H". `myFont`'s 27 was also greater than its `lineHeight` of 22. |
| common `scaleW` | `OpenSans-Semibold-28`: 154 | 160 | `scaleW` must be the texture width. |
| pages | `open-sans-reg-18.png`, `open-sans-light-72-num.png`, `OpenSans-Semibold-Italic-18.png`, `roboto-reg-18.png` | `<font>.png` | Each page name must name a texture file; these didn't exist. |
| char `page` | 1 | 0 | Page ids are zero-based, and each font has one page. |
| char `chnl` | 0 | 15 | 0 isn't a valid channel; an unpacked glyph is in all channels (15). |
| kerning block | empty block in `myFont` and `Roboto-Regular-18` | removed | The kerning block is only present when there are kerning pairs. |

`OpenSans-Semibold-28.png` was also changed. Its RGB was white under transparent pixels and varied under visible ones, which no spec channel value can describe. Its RGB is now zero, like the other textures. The alpha channel, which holds the glyphs, is unchanged.

## `fonts/nonconforming/` — the originals

These are the files as originally generated, unchanged, with every deviation in the table above. The tests use them to check that `readFnt` still reads them:

- It detects the least-significant-bit-first flags.
- It returns out-of-range or invalid values as stored, without correcting them or throwing.
- It reads an empty kerning block as no pairs.
- `writeFnt` writes the result back without data loss.
