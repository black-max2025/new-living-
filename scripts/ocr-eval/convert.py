# Downloads medyas/arabic_PP-OCRv6_small_rec (Paddle inference export) and converts it to ONNX with paddle2onnx (Apache-2.0).
import os, sys, subprocess, json, glob, shutil
from huggingface_hub import snapshot_download
d = snapshot_download('medyas/arabic_PP-OCRv6_small_rec'); print('SNAPSHOT', d)
for f in sorted(glob.glob(d + '/**', recursive=True)):
    if os.path.isfile(f): print('FILE', os.path.relpath(f, d), os.path.getsize(f))
inf = d + '/inference'; os.makedirs('models', exist_ok=True)
shutil.copy(inf + '/inference.yml', 'models/medyas-rec.yml'); print(open('models/medyas-rec.yml', encoding='utf8').read()[:1800])
mf = 'inference.json' if os.path.exists(inf + '/inference.json') else 'inference.pdmodel'
cmd = ['paddle2onnx', '--model_dir', inf, '--model_filename', mf, '--params_filename', 'inference.pdiparams', '--save_file', 'models/medyas-rec.onnx', '--opset_version', '14', '--enable_onnx_checker', 'True']
print('RUN', ' '.join(cmd)); r = subprocess.run(cmd, capture_output=True, text=True); print(r.stdout[-1500:], r.stderr[-2500:]); print('RC', r.returncode)
import onnxruntime as ort
s = ort.InferenceSession('models/medyas-rec.onnx'); print('ONNX inputs', [(i.name, i.shape, i.type) for i in s.get_inputs()], 'outputs', [(o.name, o.shape) for o in s.get_outputs()])
print('ONNX size', os.path.getsize('models/medyas-rec.onnx'))
