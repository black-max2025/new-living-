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

---

# DIR v1 extensions (additive, still version 1)

Added for Phase 3 so that formatting of every supported format can be kept. **Nothing above changes**: no field removed, renamed or re-typed. Every addition is optional. A reader that knows only the fields above must still read a document that uses the extensions; unknown fields are ignored and **preserved** when a document is read and written again (round trip loses nothing). A change that breaks these rules is DIR v2.

## Document level
| Field | Meaning |
| --- | --- |
| `ext` | list of extension names used by this document, e.g. `["style","css","fixed","x-epub"]` |
| `chapters` | `[{id, title, level, from, to, src}]`: logical chapters as element id ranges; `src` = path inside the source container |
| `toc` | `[{title, target, level, children}]`: table of contents as the source defines it (nav, NCX, Word TOC, outline), `target` = element id or anchor |
| `css` | `[{id, origin, scope, rules}]`: sanitized publisher CSS, always scoped (see rules) |
| `defaults` | document default `style` (page margins, base font, line height, direction) |
| `fixed` | fixed layout: `{pages:[{n, w, h, unit, spread}], mode}`; absent for reflowable books |
| `assets` | `[{id, kind, mime, bytes, sha256, path}]`: images and fonts as files, never inline data |
| `x` | source specific data, namespaced `x-<format>` (e.g. `x-epub`, `x-docx`, `x-fb2`, `x-mobi`, `x-cbz`, `x-pdf`), kept as is |

## Element level (all optional)
| Field | Meaning |
| --- | --- |
| `style` | `{font:{family,size,weight,italic,underline,strike,smallcaps,sup,sub,spacing}, color, bg, align, indent:{first,start,end}, space:{before,after,line}, margin, border, padding, width, height, pageBreak, whiteSpace, css}`; units explicit (`pt`, `px`, `em`, `%`) |
| `class`, `css_id` | original class names / id, used with scoped `css` |
| `runs` | extended: `[{text, lang, dir, style, href, ref, note, anchor}]` so bold, links and notes inside text are kept; plain `text` stays as the concatenation |
| `list` | `{kind: ordered|unordered|definition, level, start, marker, format}` on a list item or list |
| `table` | `{header_rows, widths, borders, caption}`; cells add `{align, valign, shading, header}` next to `row, col, rowspan, colspan` |
| `href` | `{kind: internal|external|note, target, anchor}` (internal targets are element ids, resolved across files) |
| `note` | `{kind: footnote|endnote|marginal, id, anchor}` linking a reference run to its note element |
| `poem` | `{stanza, line}` for verse structure |
| `anchor` | original anchors/ids so links and notes can be rebuilt |
| `src_ref` | where it came from: container path plus line, xpath or part id |
| `unknown_src` | original fragment (text) or region image for `unknown` |

## Rules
1. **CSS is never copied raw.** It is parsed, `@import` and external `url()` removed, a property allow list applied, every selector prefixed with a per-document scope (`.li-pub-<id>`), and `position: fixed`, `z-index` over a small limit, `!important` on layout properties, `body`/`html` selectors and viewport units that escape the reader are removed or rewritten. The reader's theme, dark mode, font size, line spacing and direction settings must still win where the user changed them.
2. **No active content in DIR or in rendered output:** no script, event attributes, `javascript:` or `data:text/html` links, `iframe`, `object`, `embed`, `form` actions, SVG with script, remote resources. Removed items are listed in `x-<format>.removed` (name and count), not silently lost.
3. Images and fonts are `assets` (files), referenced by id. No large Base64 inside DIR.
4. Direction and language stay per element and per run (existing rule).
5. `ext` lets old readers know which parts they do not understand; `x-*` data is never interpreted by the core, only carried.
6. Compatibility test: every DIR v1 document written before the extensions must validate and render identically after.

## Phase 3 implementation notes (`rust/crates/li-document/src/dir.rs`)

Implemented as typed serde structs. Additions beyond the table above, all optional and backward compatible:
- Element types `container`, `quote`, `code`, `break` and `cell` (table cells are child elements with `cell{row,col,rowspan,colspan,header}`).
- `tag` (original HTML tag, so rendering back is lossless) and a nested inline `runs` tree (`{text, tag, a, runs}`) for emphasis, links, ruby, etc.; `attrs` keep `id`, `class`, `dir`, `lang`, filtered `style`, `href`, image reference and `alt`.
- Document level: `chapters[{id,title,level,from,to,src,wrapper}]`, `toc`, `css`, `assets`, `x` (`x-epub`, `x-docx`, ... format reports), `pages` for paged sources.
- Op `dir_from_html`: JS adapters (DOCX, FB2, CBZ, PDF) send their page body; the core builds the DIR, renders it back and returns `check{text_equal, stable, ok}`; the caller adopts the rendered HTML only when `ok`.
