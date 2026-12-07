import hashlib, json, os, sys, zipfile, subprocess
import onnx
from huggingface_hub import snapshot_download, HfApi

part = sys.argv[1] if len(sys.argv) > 1 else "all"

def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()

def tree(root):
    for d, _, fs in sorted(os.walk(root)):
        for f in sorted(fs):
            p = os.path.join(d, f)
            if "/.cache" in p:
                continue
            print("  %9d  %s  %s" % (os.path.getsize(p), sha(p)[:16], os.path.relpath(p, root)))

def io(p):
    m = onnx.load(p)
    def sh(t):
        return [d.dim_value or d.dim_param or "?" for d in t.type.tensor_type.shape.dim]
    print("  ONNX", p, "opset", [o.version for o in m.opset_import], "ir", m.ir_version)
    for t in m.graph.input:
        print("   in ", t.name, t.type.tensor_type.elem_type, sh(t))
    for t in m.graph.output:
        print("   out", t.name, t.type.tensor_type.elem_type, sh(t))
    ops = sorted({n.op_type for n in m.graph.node})
    print("   ops:", ops)

def show(p, n=6000):
    print("----- %s -----" % p)
    print(open(p, encoding="utf-8", errors="replace").read()[:n])

def hf(repo, allow=None):
    api = HfApi()
    info = api.model_info(repo, files_metadata=True)
    print("=== %s  sha=%s  license tag=%s" % (repo, info.sha, [t for t in info.tags if t.startswith("license")]))
    for s in sorted(info.siblings, key=lambda s: s.rfilename):
        print("  %10s  %s" % (s.size, s.rfilename))
    d = snapshot_download(repo, allow_patterns=allow)
    return d

if part in ("kitten", "all"):
    d = hf("KittenML/kitten-tts-2-pico", ["*_en_int4.onnx", "*_en.onnx", "*_it_int4.onnx", "*_fr_int4.onnx", "*_es_int4.onnx", "voices_en.npz", "voices_fr.npz", "voices_es.npz", "voices_it.npz", "g2p/*", "g2p/**", "*.json", "README.md", "LICENSE*"])
    tree(d)
    for f in ["kitten_tts_2_pico_en_int4.onnx", "kitten_tts_2_pico_en.onnx"]:
        if os.path.exists(os.path.join(d, f)):
            io(os.path.join(d, f))
    show(os.path.join(d, "README.md"), 5000)
    show(os.path.join(d, "vocab.json"), 1500)
    show(os.path.join(d, "config.json"), 2500)
    for l in ["en", "fr", "es", "it"]:
        z = zipfile.ZipFile(os.path.join(d, "voices_%s.npz" % l))
        print("voices", l, [(i.filename, i.file_size) for i in z.infolist()])
    gd = os.path.join(d, "g2p")
    for root, _, fs in os.walk(gd):
        for f in fs:
            p = os.path.join(root, f)
            if os.path.getsize(p) < 6000:
                show(p, 3000)
            else:
                print("----- %s (%d bytes) head -----" % (p, os.path.getsize(p)))
                print(open(p, encoding="utf-8", errors="replace").read(800))

if part in ("voca", "all"):
    d = hf("oddadmix/pico-voca-arabic")
    tree(d)
    io(os.path.join(d, "onnx/model.onnx"))
    for f in ["onnx/model.json", "config.json", "README.md"]:
        if os.path.exists(os.path.join(d, f)):
            show(os.path.join(d, f), 5000)
    for f in ["code/arabic_frontend.py", "code/text.py"]:
        show(os.path.join(d, f), 16000)

if part in ("arbo", "all"):
    print("=== ARBO releases")
    out = subprocess.run(["gh", "api", "repos/ARBO-TEAM/arboTTS/releases", "--paginate", "-q", '.[]|.tag_name+" "+(.assets|map(.name+":"+(.size|tostring))|join(", "))'], capture_output=True, text=True)
    print(out.stdout[:4000], out.stderr[:500])
    os.makedirs("arbo", exist_ok=True)
    subprocess.run("cd arbo && git clone -q --depth 1 https://github.com/ARBO-TEAM/arboTTS.git repo && git clone -q --depth 1 https://github.com/ARBO-TEAM/arbotts-demo.git demo", shell=True)
    for r in ["arbo/repo", "arbo/demo"]:
        print("== tree", r)
        subprocess.run("cd %s && git log --oneline | head -3 && find . -path ./.git -prune -o -type f -size +0 -printf '%%s %%p\\n' | sort -k2 | head -120" % r, shell=True)
    for f in ["arbo/repo/LICENSE", "arbo/demo/LICENSE"]:
        if os.path.exists(f):
            show(f, 400)
    for f in ["arbo/demo/g2p.js", "arbo/demo/app.js"]:
        if os.path.exists(f):
            show(f, 9000)

if part in ("kpkg", "all2"):
    import glob, shutil, tempfile
    t = tempfile.mkdtemp()
    subprocess.run(["pip", "download", "kittenml==0.9.8", "--no-deps", "-d", t], check=False)
    for w in glob.glob(t + "/*"):
        print("PKG", w, os.path.getsize(w))
        x = os.path.join(t, "x"); os.makedirs(x, exist_ok=True)
        if w.endswith(".whl"):
            zipfile.ZipFile(w).extractall(x)
        else:
            subprocess.run(["tar", "xzf", w, "-C", x])
    for d, _, fs in sorted(os.walk(os.path.join(t, "x"))):
        for f in sorted(fs):
            p = os.path.join(d, f)
            print("  %8d %s" % (os.path.getsize(p), os.path.relpath(p, t)))
    for p in glob.glob(t + "/x/**/*.py", recursive=True):
        s = open(p, encoding="utf-8", errors="replace").read()
        if any(k in s.lower() for k in ("espeak", "phonem", "g2p")) and ("fr" in s):
            print("##### FILE", os.path.relpath(p, t), len(s))
            print(s[:14000])
    for p in glob.glob(t + "/x/**/*METADATA", recursive=True):
        show(p, 2500)

if part in ("arbo2", "all2"):
    import urllib.request
    os.makedirs("ar2", exist_ok=True)
    for n in ["arbo_paradee_8m.onnx", "vocab.json"]:
        subprocess.run(["gh", "release", "download", "v2.4.0", "-R", "ARBO-TEAM/arboTTS", "-p", n, "-D", "ar2", "--clobber"])
    tree("ar2")
    io("ar2/arbo_paradee_8m.onnx")
    show("ar2/vocab.json", 1600)
    subprocess.run("cd arbo && rm -rf demo repo; git clone -q --depth 1 https://github.com/ARBO-TEAM/arbotts-demo.git demo; git clone -q --depth 1 https://github.com/ARBO-TEAM/arboTTS.git repo; cd demo; ls -la; ls -la models 2>/dev/null; cd ../repo; ls; cat README.md | head -150", shell=True)
    for f in ["arbo/demo/app.js"]:
        s = open(f, encoding="utf-8").read()
        i = s.find("ort.InferenceSession")
        print("##### app.js around session/inference")
        print(s[max(0, i - 1500): i + 6000])

if part == "arbo3":
    subprocess.run("git clone -q --depth 1 https://github.com/ARBO-TEAM/arbotts-demo.git demo3 && cd demo3 && ls -la && grep -n 'export function textToParadeeTokens' -A 60 g2p.js | head -110", shell=True)
    subprocess.run("cd demo3 && grep -n 'InferenceSession\\|input_ids\\|speed\\|Tensor(\\|noise\\|length_scale\\|sampleRate\\|24000\\|waveform' app.js | head -40", shell=True)
    subprocess.run("cd demo3 && ls models; wc -c *.js; head -c 600 en_dict.js; ls LICENSE* 2>&1", shell=True)

if part == "catt":
    d = hf("TigreGotico/catt-diacritizer")
    tree(d)
    io(os.path.join(d, "catt_eo.int8.onnx"))
    for f in sorted(os.listdir(d)):
        if f.endswith((".py", ".json", ".md", ".txt")) and "ed" not in f.split("_")[:2]:
            p = os.path.join(d, f)
            print("#####", f, os.path.getsize(p)); print(open(p, encoding="utf-8", errors="replace").read()[:9000])
