"""Narration for each segment with Kokoro (open source, runs locally, no account).

Usage: python3 tts.py <spec.json> <outdir>
Writes outdir/seg-N.wav for each segment and outdir/durations.json (seconds).
"""
import json, os, sys
import soundfile as sf
from kokoro_onnx import Kokoro

MODELS = os.environ.get("KOKORO_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "models"))
spec = json.load(open(sys.argv[1]))
out = sys.argv[2]
os.makedirs(out, exist_ok=True)
kokoro = Kokoro(os.path.join(MODELS, "kokoro-v1.0.onnx"), os.path.join(MODELS, "voices-v1.0.bin"))
durations = []
for i, seg in enumerate(spec["segments"]):
    samples, rate = kokoro.create(seg["say"], voice=spec.get("voice") or "af_heart", speed=float(spec.get("speed") or 1.0), lang="en-us")
    sf.write(os.path.join(out, f"seg-{i}.wav"), samples, rate)
    durations.append(len(samples) / rate)
json.dump(durations, open(os.path.join(out, "durations.json"), "w"))
