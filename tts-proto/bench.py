#!/usr/bin/env python3
"""Living Ideas native-voice prototype: Supertonic 3 INT8 through sherpa-onnx (CPU only).
Generates samples in the six UI languages and measures model size, init time, RAM, first-sentence latency, RTF, chars/s.
Numbers describe THIS machine only; they are not Redmi 8 / i5-2400 numbers."""
import json, os, platform, sys, time, wave
import types, psutil, sherpa_onnx
D = sys.argv[1]; OUT = sys.argv[2]; THREADS = [int(x) for x in (sys.argv[3] if len(sys.argv) > 3 else "1,2,4").split(",")]
QUICK = os.environ.get("QUICK") == "1"
os.makedirs(OUT, exist_ok=True)
TEXT = {
 "ar": "الكتابُ خيرُ جليسٍ في الزمانِ، فيه تجدُ العلمَ والحكمةَ والمتعةَ. وكلما قرأتَ أكثرَ، اتّسعَ أفقُكَ وازدادَ فهمُكَ للحياةِ. فاجعلْ لنفسِكَ وقتًا للقراءةِ كلَّ يومٍ، ولو كان قصيرًا.",
 "en": "A book is a quiet companion. It asks for nothing, yet it gives you time, knowledge and the pleasure of thinking slowly. Read a little every day, and the habit will carry you much further than you expect.",
 "id": "Buku adalah teman yang tenang. Ia tidak meminta apa pun, tetapi memberi Anda waktu, pengetahuan, dan kenikmatan berpikir perlahan. Bacalah sedikit setiap hari, dan kebiasaan itu akan membawa Anda lebih jauh.",
 "fr": "Un livre est un compagnon silencieux. Il ne demande rien, mais il vous offre du temps, du savoir et le plaisir de penser lentement. Lisez un peu chaque jour, et cette habitude vous mènera bien plus loin que prévu.",
 "es": "Un libro es un compañero silencioso. No pide nada, pero te ofrece tiempo, conocimiento y el placer de pensar despacio. Lee un poco cada día, y ese hábito te llevará mucho más lejos de lo que imaginas.",
 "it": "Un libro è un compagno silenzioso. Non chiede nulla, ma ti offre tempo, conoscenza e il piacere di pensare con calma. Leggi un po' ogni giorno, e questa abitudine ti porterà molto più lontano di quanto immagini.",
}
MIXED = {"ar": "قرأتُ في كتابِ Clean Code فصلًا عن الأسماءِ الواضحةِ، ثم انتقلتُ إلى فصلِ Refactoring في الكتابِ نفسِهِ.",
         "en": "Dans le livre « Clean Code », Robert Martin explains why names matter, puis il passe au chapitre sur le refactoring."}
LONG = {l: " ".join([TEXT[l]] * 8) for l in ("ar", "en")}   # ~1600 chars, long-form consistency
def cfg(th):
    p = lambda n: os.path.join(D, n)
    return sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(
        supertonic=sherpa_onnx.OfflineTtsSupertonicModelConfig(
            duration_predictor=p("duration_predictor.int8.onnx"), text_encoder=p("text_encoder.int8.onnx"),
            vector_estimator=p("vector_estimator.int8.onnx"), vocoder=p("vocoder.int8.onnx"),
            tts_json=p("tts.json"), unicode_indexer=p("unicode_indexer.bin"), voice_style=p("voice.bin")),
        debug=False, num_threads=th, provider="cpu"))
def gen(tts, text, lang, sid=6, steps=8, speed=1.0):
    g = sherpa_onnx.GenerationConfig(); g.sid = sid; g.num_steps = steps; g.speed = speed; g.extra["lang"] = lang
    t = time.perf_counter(); a = tts.generate(text, g); el = time.perf_counter() - t
    dur = len(a.samples) / a.sample_rate if a.sample_rate else 0
    return a, el, dur
def save(a, path):
    import array
    pcm = array.array("h", [max(-32768, min(32767, int(x * 32767))) for x in a.samples])
    with wave.open(path, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(a.sample_rate); w.writeframes(pcm.tobytes())
proc = psutil.Process()
res = {"machine": {"platform": platform.platform(), "machine": platform.machine(), "cpu_count": os.cpu_count(), "python": sys.version.split()[0], "sherpa_onnx": getattr(sherpa_onnx, "__version__", "?")},
       "model_files_bytes": {f: os.path.getsize(os.path.join(D, f)) for f in sorted(os.listdir(D)) if os.path.isfile(os.path.join(D, f))}, "runs": []}
try: res["machine"]["cpu_flags"] = [l.split(":")[1].split() for l in open("/proc/cpuinfo") if l.startswith(("flags", "Features"))][0]
except Exception: pass
res["machine"]["avx2"] = "avx2" in res["machine"].get("cpu_flags", [])
rss0 = proc.memory_info().rss
for th in THREADS:
    t = time.perf_counter(); tts = sherpa_onnx.OfflineTts(cfg(th)); init = time.perf_counter() - t
    rss_loaded = proc.memory_info().rss
    run = {"threads": th, "init_s": round(init, 3), "rss_loaded_mb": round((rss_loaded - rss0) / 1048576, 1), "samples": []}
    langs = ["en"] if QUICK else list(TEXT)
    for l in langs:
        sents = [s for s in TEXT[l].replace("،", ".").split(".") if s.strip()]
        _, first_t, first_d = gen(tts, sents[0] + ".", l)      # first-sentence latency = time to first audio when reading sentence by sentence
        a, el, dur = gen(tts, TEXT[l], l)
        if th == THREADS[0]: save(a, f"{OUT}/{l}-prose.wav")
        run["samples"].append({"lang": l, "chars": len(TEXT[l]), "first_sentence_s": round(first_t, 3), "gen_s": round(el, 3), "audio_s": round(dur, 2), "rtf": round(el / dur, 3) if dur else None, "chars_per_s": round(len(TEXT[l]) / el, 1)})
    if not QUICK:
        for l, tx in MIXED.items():
            a, el, dur = gen(tts, tx, l)
            if th == THREADS[0]: save(a, f"{OUT}/{l}-mixed.wav")
            run["samples"].append({"lang": l + "-mixed", "chars": len(tx), "gen_s": round(el, 3), "audio_s": round(dur, 2), "rtf": round(el / dur, 3) if dur else None})
        if th == THREADS[0]:
            for l, tx in LONG.items():
                parts = [p.strip() + "." for p in tx.split(".") if p.strip()]; rts = []; au = []
                for p in parts:
                    a, el, dur = gen(tts, p, l); rts.append(el / dur if dur else 0); au.append(a.samples)
                    rss_peak = proc.memory_info().rss
                import itertools
                flat = list(itertools.chain.from_iterable(au))
                aa = types.SimpleNamespace(samples=flat, sample_rate=a.sample_rate); save(aa, f"{OUT}/{l}-long.wav")
                run["samples"].append({"lang": l + "-long", "chars": len(tx), "sentences": len(parts), "rtf_min": round(min(rts), 3), "rtf_max": round(max(rts), 3), "rtf_mean": round(sum(rts) / len(rts), 3), "rss_peak_mb": round((rss_peak - rss0) / 1048576, 1)})
    res["runs"].append(run); del tts
json.dump(res, open(f"{OUT}/result.json", "w"), indent=1, ensure_ascii=False)
m = res["machine"]; print("MACHINE", m["platform"], m["machine"], "cpus", m["cpu_count"], "avx2", m["avx2"], "sherpa", m["sherpa_onnx"])
print("MODEL_MB", round(sum(v for k, v in res["model_files_bytes"].items() if k.endswith((".onnx", ".bin", ".json"))) / 1048576, 1))
for r in res["runs"]:
    print("RUN threads=%d init_s=%s rss_loaded_mb=%s" % (r["threads"], r["init_s"], r["rss_loaded_mb"]))
    for x in r["samples"]: print("  ", json.dumps(x, ensure_ascii=False))
