"""Generuje krótką pętlę „hard techno” 150 BPM (stopa, hi-hat, bas) do testowania tańca.
Użycie: python3 demo_techno.py wyjscie.wav   (potem np. ffmpeg -i wyjscie.wav -c:a libvorbis demo.ogg)"""
import sys, wave
import numpy as np

SR, BPM, BARS = 44100, 150, 8
beat = 60 / BPM
n = int(SR * beat * 4 * BARS)
out = np.zeros(n)
t_k = np.arange(int(SR * 0.35)) / SR
# stopa: sinus z opadającą częstotliwością + przester
f = 45 + 160 * np.exp(-t_k * 28)
kick = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t_k * 7)
kick = np.tanh(kick * 3.5) * 0.9
rng = np.random.default_rng(7)
t_h = np.arange(int(SR * 0.05)) / SR
hat = rng.normal(0, 1, len(t_h)) * np.exp(-t_h * 90)
hat = np.diff(np.concatenate([[0], hat])) * 0.25          # prosty filtr górnoprzepustowy
t_b = np.arange(int(SR * beat / 2)) / SR
bass = np.tanh(np.sin(2 * np.pi * 55 * t_b) * 2) * np.exp(-t_b * 9) * 0.35
for i in range(BARS * 4):
    s = int(i * beat * SR)
    out[s:s + len(kick)] += kick[: n - s]
    off = s + int(beat * SR / 2)
    if off < n:
        out[off:off + len(hat)] += hat[: n - off]
        out[off:off + len(bass)] += bass[: n - off]
out = np.clip(out / np.max(np.abs(out)) * 0.85, -1, 1)
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((out * 32767).astype('<i2').tobytes())
print('ok', n / SR, 's')
