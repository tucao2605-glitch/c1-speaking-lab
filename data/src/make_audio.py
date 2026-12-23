# Regenerate question audio: pip install kokoro-onnx soundfile; model files from github.com/thewh1teagle/kokoro-onnx releases (model-files-v1.0); q.json = [[id,text],...] for Part 1/3 items in data/bank.js; output -> audio/q/<id>.mp3 (voice bf_emma, chosen by Tu 2026-12-23)
import json, soundfile as sf, subprocess, os
from kokoro_onnx import Kokoro
k=Kokoro("kokoro-v1.0.onnx","voices-v1.0.bin")
os.makedirs("q",exist_ok=True)
for i,t in json.load(open("q.json")):
    s,sr=k.create(t,voice="bf_emma",speed=0.95,lang="en-gb"); sf.write("tmp.wav",s,sr)
    subprocess.run(["ffmpeg","-loglevel","error","-y","-i","tmp.wav","-af","adelay=150","-ac","1","-codec:a","libmp3lame","-b:a","48k",f"q/{i}.mp3"],check=True)
print("done",len(os.listdir("q")))
