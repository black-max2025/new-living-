import hashlib, os
D = 'web-src/ocr-models'; f = D + '/medyas-ar-rec.onnx'
h = hashlib.sha256(open(f, 'rb').read()).hexdigest()
txt = """Arabic text recognizer for the page reader (OCR)
Model: medyas/arabic_PP-OCRv6_small_rec  (https://huggingface.co/medyas/arabic_PP-OCRv6_small_rec)
Licence: Apache-2.0 (the model page states it is inherited from PaddleOCR); full text in LICENSE-Apache-2.0.txt
Based on PaddleOCR / PP-OCRv6 small, Copyright PaddlePaddle Authors, Apache-2.0.
Change made here: the published Paddle inference export was converted to ONNX (opset 14) with paddle2onnx (Apache-2.0); no retraining, no weight change.
Files: medyas-ar-rec.onnx (%d bytes, sha256 %s), medyas-ar-rec.yml (settings and character list, copied unchanged).
The old recognizer (PaddlePaddle arabic_PP-OCRv5_mobile_rec) stays in the app as the automatic fallback.
""" % (os.path.getsize(f), h)
open(D + '/NOTICE.txt', 'w', encoding='utf8').write(txt); print('SHA256', h, os.path.getsize(f))
