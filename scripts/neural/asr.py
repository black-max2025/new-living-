# Intelligibility check: transcribe each generated WAV with Whisper and compute word error rate vs the source text.
import json, re, sys, os, unicodedata
from faster_whisper import WhisperModel
out = sys.argv[1]; T = json.load(open(out + '/texts.json')); R = json.load(open(out + '/report.json'))
m = WhisperModel('small', device='cpu', compute_type='int8')
def norm(s, lang):
    s = unicodedata.normalize('NFKD', s.lower())
    s = ''.join(c for c in s if not unicodedata.combining(c)) if lang == 'ar' else unicodedata.normalize('NFC', s)
    s = re.sub(r'[^\w\s]', ' ', s); return s.split()
def wer(a, b):
    d = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        p, d[0] = d[0], i
        for j in range(1, len(b) + 1):
            t = d[j]; d[j] = min(d[j] + 1, d[j-1] + 1, p + (a[i-1] != b[j-1])); p = t
    return d[len(b)] / max(1, len(a))
res = []
for s in R['synth']:
    if s.get('error') or s['kind'] == 'num': continue
    lang = s['lang']; text = T[lang][s['kind']]
    segs, _ = m.transcribe(f"{out}/{s['file']}", language=lang, beam_size=5)
    hyp = ' '.join(x.text for x in segs)
    w = wer(norm(text, lang), norm(hyp, lang)); res.append((s['pack'], s['voice'], s['kind'], w))
    print(f"{s['pack']:10s} {s['voice']:10s} {s['kind']:8s} WER {w:.2f} | {hyp.strip()[:110]}")
json.dump(res, open(out + '/asr.json', 'w'))
