# OCR comparison (drawn Arabic book pages, exact ground truth)

| engine | image variant | CER% | WER% | reading order% | missing lines | dot errs | other letter errs | sec/page |
|---|---|---|---|---|---|---|---|---|
| Linux_broken_ar | deskew | 48.0 | 71.5 | 98 | 30/76 | 13 | 108 | 1.8 |
| Linux_broken_ar | raw | 57.2 | 78.8 | 98 | 40/76 | 10 | 120 | 1.8 |
| Linux_new_ar | deskew | 17.5 | 34.5 | 98 | 1/76 | 20 | 159 | 1.2 |
| Linux_new_ar | raw | 26.5 | 52.5 | 94 | 11/76 | 24 | 221 | 1.2 |
| Linux_new_ar_offline | deskew | 17.5 | 34.5 | 98 | 1/76 | 20 | 159 | 1.2 |
| Linux_new_ar_offline | raw | 26.5 | 52.5 | 94 | 11/76 | 24 | 221 | 1.2 |
| Linux_new_auto | deskew | 17.2 | 34.3 | 98 | 1/76 | 21 | 159 | 1.2 |
| Linux_new_auto | raw | 26.4 | 52.4 | 94 | 12/76 | 25 | 218 | 1.1 |
| Linux_old_ar | deskew | 48.0 | 71.5 | 98 | 30/76 | 13 | 108 | 1.8 |
| Linux_old_ar | raw | 57.2 | 78.8 | 98 | 40/76 | 10 | 120 | 1.7 |
| Linux_old_auto | deskew | 48.7 | 72.1 | 98 | 30/76 | 14 | 85 | 1.7 |
| Linux_old_auto | raw | 56.9 | 77.8 | 98 | 40/76 | 11 | 98 | 1.7 |

## Per page (CER% / WER% / order%)

| page | Linux_broken_ar/deskew | Linux_broken_ar/raw | Linux_new_ar/deskew | Linux_new_ar/raw | Linux_new_ar_offline/deskew | Linux_new_ar_offline/raw | Linux_new_auto/deskew | Linux_new_auto/raw | Linux_old_ar/deskew | Linux_old_ar/raw | Linux_old_auto/deskew | Linux_old_auto/raw |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| classical_clean | 44.8 / 78 / 100 | 44.8 / 78 / 100 | 1.8 / 8 / 100 | 1.8 / 8 / 100 | 1.8 / 8 / 100 | 1.8 / 8 / 100 | 2.1 / 9 / 100 | 2.1 / 9 / 100 | 44.8 / 78 / 100 | 44.8 / 78 / 100 | 38.3 / 70 / 100 | 38.3 / 70 / 100 |
| classical_lowq | 67.2 / 87 / 100 | 82.7 / 96 / 100 | 2.5 / 10 / 100 | 30.7 / 84 / 97 | 2.5 / 10 / 100 | 30.7 / 84 / 97 | 2.3 / 10 / 100 | 31.6 / 85 / 100 | 67.2 / 87 / 100 | 82.7 / 96 / 100 | 71.6 / 89 / 100 | 82.7 / 96 / 100 |
| footnotes | 52.7 / 84 / 100 | 52.7 / 84 / 100 | 4.5 / 16 / 100 | 4.5 / 16 / 100 | 4.5 / 16 / 100 | 4.5 / 16 / 100 | 4.5 / 16 / 100 | 4.5 / 16 / 100 | 52.7 / 84 / 100 | 52.7 / 84 / 100 | 52.7 / 84 / 100 | 52.7 / 84 / 100 |
| mixed_english | 69.0 / 94 / 100 | 69.0 / 94 / 100 | 25.5 / 30 / 100 | 25.5 / 30 / 100 | 25.5 / 30 / 100 | 25.5 / 30 / 100 | 25.5 / 30 / 100 | 25.5 / 30 / 100 | 69.0 / 94 / 100 | 69.0 / 94 / 100 | 69.0 / 94 / 100 | 69.0 / 94 / 100 |
| modern_clean | 1.0 / 6 / 100 | 1.0 / 6 / 100 | 1.4 / 7 / 100 | 1.4 / 7 / 100 | 1.4 / 7 / 100 | 1.4 / 7 / 100 | 1.4 / 7 / 100 | 1.4 / 7 / 100 | 1.0 / 6 / 100 | 1.0 / 6 / 100 | 1.0 / 6 / 100 | 1.0 / 6 / 100 |
| modern_lowq_skew | 15.0 / 42 / 100 | 81.8 / 98 / 100 | 1.4 / 7 / 100 | 54.0 / 95 / 67 | 1.4 / 7 / 100 | 54.0 / 95 / 67 | 1.4 / 7 / 100 | 54.5 / 95 / 67 | 15.0 / 42 / 100 | 81.8 / 98 / 100 | 19.0 / 53 / 100 | 81.4 / 98 / 100 |
| table | 38.3 / 76 / 100 | 38.3 / 76 / 100 | 0.0 / 0 / 100 | 0.0 / 0 / 100 | 0.0 / 0 / 100 | 0.0 / 0 / 100 | 0.0 / 0 / 100 | 0.0 / 0 / 100 | 38.3 / 76 / 100 | 38.3 / 76 / 100 | 38.3 / 76 / 100 | 38.3 / 76 / 100 |
| tashkeel | 83.0 / 100 / 100 | 83.0 / 100 / 100 | 57.9 / 151 / 100 | 57.9 / 151 / 100 | 57.9 / 151 / 100 | 57.9 / 151 / 100 | 55.3 / 149 / 100 | 55.3 / 149 / 100 | 83.0 / 100 / 100 | 83.0 / 100 / 100 | 87.4 / 100 / 100 | 87.4 / 100 / 100 |
| two_columns | 61.1 / 76 / 78 | 61.1 / 76 / 78 | 62.6 / 81 / 78 | 62.6 / 81 / 78 | 62.6 / 81 / 78 | 62.6 / 81 / 78 | 62.6 / 81 / 78 | 62.6 / 81 / 78 | 61.1 / 76 / 78 | 61.1 / 76 / 78 | 61.1 / 76 / 78 | 61.1 / 76 / 78 |

## Special measures

- Linux_broken_ar/raw/classical_clean: heading_cer=0.0
- Linux_broken_ar/raw/classical_lowq: heading_cer=0.0
- Linux_broken_ar/raw/mixed_english: latin_ok=0.0
- Linux_broken_ar/raw/modern_clean: heading_cer=0.0
- Linux_broken_ar/raw/modern_lowq_skew: heading_cer=21.7
- Linux_broken_ar/raw/table: table_cells=26.7, heading_cer=0.0
- Linux_broken_ar/raw/tashkeel: cer_marks=88.4
- Linux_broken_ar/deskew/classical_clean: heading_cer=0.0
- Linux_broken_ar/deskew/classical_lowq: heading_cer=0.0
- Linux_broken_ar/deskew/mixed_english: latin_ok=0.0
- Linux_broken_ar/deskew/modern_clean: heading_cer=0.0
- Linux_broken_ar/deskew/modern_lowq_skew: heading_cer=0.0
- Linux_broken_ar/deskew/table: table_cells=26.7, heading_cer=0.0
- Linux_broken_ar/deskew/tashkeel: cer_marks=88.4
- Linux_new_ar/raw/classical_clean: heading_cer=0.0
- Linux_new_ar/raw/classical_lowq: heading_cer=0.0
- Linux_new_ar/raw/mixed_english: latin_ok=30.0
- Linux_new_ar/raw/modern_clean: heading_cer=0.0
- Linux_new_ar/raw/modern_lowq_skew: heading_cer=8.7
- Linux_new_ar/raw/table: table_cells=100.0, heading_cer=0.0
- Linux_new_ar/raw/tashkeel: cer_marks=70.4
- Linux_new_ar/deskew/classical_clean: heading_cer=0.0
- Linux_new_ar/deskew/classical_lowq: heading_cer=0.0
- Linux_new_ar/deskew/mixed_english: latin_ok=30.0
- Linux_new_ar/deskew/modern_clean: heading_cer=0.0
- Linux_new_ar/deskew/modern_lowq_skew: heading_cer=0.0
- Linux_new_ar/deskew/table: table_cells=100.0, heading_cer=0.0
- Linux_new_ar/deskew/tashkeel: cer_marks=70.4
- Linux_new_ar_offline/raw/classical_clean: heading_cer=0.0
- Linux_new_ar_offline/raw/classical_lowq: heading_cer=0.0
- Linux_new_ar_offline/raw/mixed_english: latin_ok=30.0
- Linux_new_ar_offline/raw/modern_clean: heading_cer=0.0
- Linux_new_ar_offline/raw/modern_lowq_skew: heading_cer=8.7
- Linux_new_ar_offline/raw/table: table_cells=100.0, heading_cer=0.0
- Linux_new_ar_offline/raw/tashkeel: cer_marks=70.4
- Linux_new_ar_offline/deskew/classical_clean: heading_cer=0.0
- Linux_new_ar_offline/deskew/classical_lowq: heading_cer=0.0
- Linux_new_ar_offline/deskew/mixed_english: latin_ok=30.0
- Linux_new_ar_offline/deskew/modern_clean: heading_cer=0.0
- Linux_new_ar_offline/deskew/modern_lowq_skew: heading_cer=0.0
- Linux_new_ar_offline/deskew/table: table_cells=100.0, heading_cer=0.0
- Linux_new_ar_offline/deskew/tashkeel: cer_marks=70.4
- Linux_new_auto/raw/classical_clean: heading_cer=0.0
- Linux_new_auto/raw/classical_lowq: heading_cer=0.0
- Linux_new_auto/raw/mixed_english: latin_ok=30.0
- Linux_new_auto/raw/modern_clean: heading_cer=0.0
- Linux_new_auto/raw/modern_lowq_skew: heading_cer=8.7
- Linux_new_auto/raw/table: table_cells=100.0, heading_cer=0.0
- Linux_new_auto/raw/tashkeel: cer_marks=69.7
- Linux_new_auto/deskew/classical_clean: heading_cer=0.0
- Linux_new_auto/deskew/classical_lowq: heading_cer=0.0
- Linux_new_auto/deskew/mixed_english: latin_ok=30.0
- Linux_new_auto/deskew/modern_clean: heading_cer=0.0
- Linux_new_auto/deskew/modern_lowq_skew: heading_cer=0.0
- Linux_new_auto/deskew/table: table_cells=100.0, heading_cer=0.0
- Linux_new_auto/deskew/tashkeel: cer_marks=69.7
- Linux_old_ar/raw/classical_clean: heading_cer=0.0
- Linux_old_ar/raw/classical_lowq: heading_cer=0.0
- Linux_old_ar/raw/mixed_english: latin_ok=0.0
- Linux_old_ar/raw/modern_clean: heading_cer=0.0
- Linux_old_ar/raw/modern_lowq_skew: heading_cer=21.7
- Linux_old_ar/raw/table: table_cells=26.7, heading_cer=0.0
- Linux_old_ar/raw/tashkeel: cer_marks=88.4
- Linux_old_ar/deskew/classical_clean: heading_cer=0.0
- Linux_old_ar/deskew/classical_lowq: heading_cer=0.0
- Linux_old_ar/deskew/mixed_english: latin_ok=0.0
- Linux_old_ar/deskew/modern_clean: heading_cer=0.0
- Linux_old_ar/deskew/modern_lowq_skew: heading_cer=0.0
- Linux_old_ar/deskew/table: table_cells=26.7, heading_cer=0.0
- Linux_old_ar/deskew/tashkeel: cer_marks=88.4
- Linux_old_auto/raw/classical_clean: heading_cer=0.0
- Linux_old_auto/raw/classical_lowq: heading_cer=0.0
- Linux_old_auto/raw/mixed_english: latin_ok=0.0
- Linux_old_auto/raw/modern_clean: heading_cer=0.0
- Linux_old_auto/raw/modern_lowq_skew: heading_cer=21.7
- Linux_old_auto/raw/table: table_cells=26.7, heading_cer=0.0
- Linux_old_auto/raw/tashkeel: cer_marks=89.8
- Linux_old_auto/deskew/classical_clean: heading_cer=0.0
- Linux_old_auto/deskew/classical_lowq: heading_cer=0.0
- Linux_old_auto/deskew/mixed_english: latin_ok=0.0
- Linux_old_auto/deskew/modern_clean: heading_cer=0.0
- Linux_old_auto/deskew/modern_lowq_skew: heading_cer=0.0
- Linux_old_auto/deskew/table: table_cells=26.7, heading_cer=0.0
- Linux_old_auto/deskew/tashkeel: cer_marks=89.8

## Resources

{
 "Linux_broken_ar": {
  "engine": "Linux_broken_ar",
  "mode": "broken",
  "lang": "ar",
  "platform": "linux",
  "node": "v20.20.2",
  "threads": 2,
  "cpus": 2,
  "cpuModel": "INTEL(R) XEON(R) PLATINUM 8573C",
  "maxRssMB": 800,
  "cpuSec": 68.4,
  "wallSec": 34.395,
  "fellBack": "Load model from /tmp/broken-rec.onnx failed:Protobuf parsing failed.",
  "builtinFiles": {
   "rec": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.onnx",
   "recYml": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.yml"
  },
  "builtinBytes": 12466872
 },
 "Linux_new_ar": {
  "engine": "Linux_new_ar",
  "mode": "new",
  "lang": "ar",
  "platform": "linux",
  "node": "v20.20.2",
  "threads": 2,
  "cpus": 2,
  "cpuModel": "INTEL(R) XEON(R) PLATINUM 8573C",
  "maxRssMB": 682,
  "cpuSec": 44.2,
  "wallSec": 22.346,
  "fellBack": null,
  "builtinFiles": {
   "rec": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.onnx",
   "recYml": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.yml"
  },
  "builtinBytes": 12466872
 },
 "Linux_new_ar_offline": {
  "engine": "Linux_new_ar_offline",
  "mode": "new",
  "lang": "ar",
  "platform": "linux",
  "node": "v20.20.2",
  "threads": 2,
  "cpus": 2,
  "cpuModel": "INTEL(R) XEON(R) PLATINUM 8573C",
  "maxRssMB": 690,
  "cpuSec": 45.2,
  "wallSec": 22.904,
  "fellBack": null,
  "builtinFiles": {
   "rec": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.onnx",
   "recYml": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.yml"
  },
  "builtinBytes": 12466872
 },
 "Linux_new_auto": {
  "engine": "Linux_new_auto",
  "mode": "new",
  "lang": "auto",
  "platform": "linux",
  "node": "v20.20.2",
  "threads": 2,
  "cpus": 2,
  "cpuModel": "INTEL(R) XEON(R) PLATINUM 8573C",
  "maxRssMB": 693,
  "cpuSec": 44,
  "wallSec": 22.211,
  "fellBack": null,
  "builtinFiles": {
   "rec": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.onnx",
   "recYml": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.yml"
  },
  "builtinBytes": 12466872
 },
 "Linux_old_ar": {
  "engine": "Linux_old_ar",
  "mode": "old",
  "lang": "ar",
  "platform": "linux",
  "node": "v20.20.2",
  "threads": 2,
  "cpus": 2,
  "cpuModel": "INTEL(R) XEON(R) PLATINUM 8573C",
  "maxRssMB": 804,
  "cpuSec": 67.1,
  "wallSec": 33.876,
  "fellBack": null,
  "builtinFiles": {
   "rec": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.onnx",
   "recYml": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.yml"
  },
  "builtinBytes": 12466872
 },
 "Linux_old_auto": {
  "engine": "Linux_old_auto",
  "mode": "old",
  "lang": "auto",
  "platform": "linux",
  "node": "v20.20.2",
  "threads": 2,
  "cpus": 2,
  "cpuModel": "INTEL(R) XEON(R) PLATINUM 8573C",
  "maxRssMB": 827,
  "cpuSec": 64.8,
  "wallSec": 32.633,
  "fellBack": null,
  "builtinFiles": {
   "rec": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.onnx",
   "recYml": "/home/runner/work/new-living-/new-living-/windows/app/ocr-models/medyas-ar-rec.yml"
  },
  "builtinBytes": 12466872
 }
}