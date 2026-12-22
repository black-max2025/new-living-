# DIR v1: Document Intermediate Representation

Language neutral. It never assumes right to left, Arabic, or one language per document or page. Versioned: a change that removes or renames a field is DIR v2.

## Document
```
{ "dir": 1, "source": {"format": "pdf|epub|docx|...", "sha256": "..."}, "languages": ["ar","en"],
  "pages": [ Page ], "elements": [ Element ] }
Page    { "n": 1, "w": 595.0, "h": 842.0, "unit": "pt|px", "kind": "digital|scanned|mixed", "image": "ref to the original page image" }
```

## Element
| Field | Meaning |
| --- | --- |
| `id` | stable inside the document |
| `type` | `paragraph, heading, list, table, image, figure, caption, footnote, header, footer, unknown` |
| `page` | page number |
| `box` | `[x, y, w, h]` in the page unit, origin top left |
| `order` | reading order index (document wide) |
| `dir` | `rtl` or `ltr` of this element, not of the page |
| `lang` | BCP 47 tag when known (`ar`, `en`, `fr`, `es`, `it`, `id`), else absent; mixed text keeps per-run tags in `runs` |
| `text` | text, or absent for images; `runs: [{text, lang, dir}]` for mixed lines |
| `src` | `pdf-text`, `ocr-waraqa`, `ocr-paddle`, `ocr-tesseract`, `docx`, `epub` ... (which reader produced the text) |
| `conf` | confidence 0..1 when the reader gives one |
| `level` | heading level 1..6 |
| `image` | file reference for image, figure, or the cropped region for `unknown` |
| `links` | ids of related elements: `caption_of`, `footnote_of`, `figure`, `ref` |
| `children` | list items, table cells `[{row, col, rowspan, colspan, elements}]` |
| `href`, `geom` | original link target and original geometry when the source has them |

## Rules
1. **Nothing is dropped.** An element that cannot be classified is `unknown` with `image` pointing at its region, or the page image stays as the reference layer.
2. **Regions, not pages, choose the reader.** A page can hold digital text, a scanned region and an image with text. Reliable digital text is used as is; scanned Arabic regions go to Waraqa, scanned Latin regions to Paddle; Waraqa failure falls back to Paddle Arabic with a notice, never silently.
3. Mixed lines keep the order of words, punctuation and direction when runs are merged (Unicode bidi applied per run).
4. Columns may have different directions in one page; `order` is computed per column group, then page.
5. Tables with two or more languages keep per-cell `lang` and `dir`.
6. HTML rebuilt from DIR keeps paragraphs, heading levels, column order, images in place with their captions, footnotes with links, page and chapter breaks; elements that could not be rebuilt show the reference page image instead of being omitted.
7. Stored books keep `format:'epub'`, `orig` and ids; DIR is an intermediate step, not a new storage format.
