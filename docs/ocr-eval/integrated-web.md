# OCR comparison (drawn Arabic book pages, exact ground truth)

| engine | image variant | CER% | WER% | reading order% | missing lines | dot errs | other letter errs | sec/page |
|---|---|---|---|---|---|---|---|---|
| Web_new_ar | raw | 26.5 | 52.5 | 94 | 11/76 | 24 | 221 | 3.4 |
| Web_new_ar_offline | raw | 26.5 | 52.5 | 94 | 11/76 | 24 | 221 | 3.1 |
| Web_new_auto | raw | 23.4 | 48.0 | 97 | 5/76 | 20 | 134 | 3.5 |
| Web_old_ar | raw | 57.2 | 78.8 | 98 | 40/76 | 10 | 120 | 3.3 |

## Per page (CER% / WER% / order%)

| page | Web_new_ar/raw | Web_new_ar_offline/raw | Web_new_auto/raw | Web_old_ar/raw |
|---|---|---|---|---|
| classical_clean | 1.8 / 8 / 100 | 1.8 / 8 / 100 | 2.5 / 9 / 100 | 44.8 / 78 / 100 |
| classical_lowq | 30.7 / 84 / 97 | 30.7 / 84 / 97 | 25.9 / 80 / 98 | 82.7 / 96 / 100 |
| footnotes | 4.5 / 16 / 100 | 4.5 / 16 / 100 | 7.6 / 24 / 100 | 52.7 / 84 / 100 |
| mixed_english | 25.5 / 30 / 100 | 25.5 / 30 / 100 | 24.5 / 26 / 100 | 69.0 / 94 / 100 |
| modern_clean | 1.4 / 7 / 100 | 1.4 / 7 / 100 | 1.4 / 7 / 100 | 1.0 / 6 / 100 |
| modern_lowq_skew | 54.0 / 95 / 67 | 54.0 / 95 / 67 | 41.3 / 96 / 100 | 81.8 / 98 / 100 |
| table | 0.0 / 0 / 100 | 0.0 / 0 / 100 | 0.0 / 0 / 100 | 38.3 / 76 / 100 |
| tashkeel | 57.9 / 151 / 100 | 57.9 / 151 / 100 | 44.7 / 108 / 100 | 83.0 / 100 / 100 |
| two_columns | 62.6 / 81 / 78 | 62.6 / 81 / 78 | 63.1 / 81 / 78 | 61.1 / 76 / 78 |

## Special measures

- Web_new_ar/raw/classical_clean: heading_cer=0.0
- Web_new_ar/raw/classical_lowq: heading_cer=0.0
- Web_new_ar/raw/mixed_english: latin_ok=30.0
- Web_new_ar/raw/modern_clean: heading_cer=0.0
- Web_new_ar/raw/modern_lowq_skew: heading_cer=8.7
- Web_new_ar/raw/table: table_cells=100.0, heading_cer=0.0
- Web_new_ar/raw/tashkeel: cer_marks=70.4
- Web_new_ar_offline/raw/classical_clean: heading_cer=0.0
- Web_new_ar_offline/raw/classical_lowq: heading_cer=0.0
- Web_new_ar_offline/raw/mixed_english: latin_ok=30.0
- Web_new_ar_offline/raw/modern_clean: heading_cer=0.0
- Web_new_ar_offline/raw/modern_lowq_skew: heading_cer=8.7
- Web_new_ar_offline/raw/table: table_cells=100.0, heading_cer=0.0
- Web_new_ar_offline/raw/tashkeel: cer_marks=70.4
- Web_new_auto/raw/classical_clean: heading_cer=0.0
- Web_new_auto/raw/classical_lowq: heading_cer=0.0
- Web_new_auto/raw/mixed_english: latin_ok=30.0
- Web_new_auto/raw/modern_clean: heading_cer=0.0
- Web_new_auto/raw/modern_lowq_skew: heading_cer=8.7
- Web_new_auto/raw/table: table_cells=100.0, heading_cer=0.0
- Web_new_auto/raw/tashkeel: cer_marks=66.5
- Web_old_ar/raw/classical_clean: heading_cer=0.0
- Web_old_ar/raw/classical_lowq: heading_cer=0.0
- Web_old_ar/raw/mixed_english: latin_ok=0.0
- Web_old_ar/raw/modern_clean: heading_cer=0.0
- Web_old_ar/raw/modern_lowq_skew: heading_cer=21.7
- Web_old_ar/raw/table: table_cells=26.7, heading_cer=0.0
- Web_old_ar/raw/tashkeel: cer_marks=88.4

## Resources

{
 "Web_new_ar": {
  "engine": "Web_new_ar",
  "platform": "chromium-web (Android code path)",
  "totalSec": 30.776799999999987,
  "peakJsHeapMB": 82,
  "usedBuiltIn": true
 },
 "Web_new_ar_offline": {
  "engine": "Web_new_ar_offline",
  "platform": "chromium-web (Android code path)",
  "totalSec": 28.204499999999943,
  "peakJsHeapMB": 82,
  "usedBuiltIn": true
 },
 "Web_new_auto": {
  "engine": "Web_new_auto",
  "platform": "chromium-web (Android code path)",
  "totalSec": 31.2435,
  "peakJsHeapMB": 82,
  "usedBuiltIn": true
 },
 "Web_old_ar": {
  "engine": "Web_old_ar",
  "platform": "chromium-web (Android code path)",
  "totalSec": 29.36380000000002,
  "peakJsHeapMB": 82,
  "usedBuiltIn": false
 }
}