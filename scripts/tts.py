"""Kokoro text-to-speech: write a WAV. Run with the .voice venv's python.

Usage: tts.py -o out.wav [--voice bm_george] [--speed 1.0] [text...]  (or text on stdin)
"""
import argparse
import sys
from pathlib import Path

VOICE_DIR = Path(__file__).resolve().parent.parent / ".voice"


def main():
    parser = argparse.ArgumentParser(description="Speak text to a WAV file with Kokoro.")
    parser.add_argument("-o", "--out", required=True)
    parser.add_argument("--voice", default="bm_george")
    parser.add_argument("--speed", type=float, default=1.0)
    parser.add_argument("text", nargs="*")
    args = parser.parse_args()
    text = " ".join(args.text).strip() or sys.stdin.read().strip()
    if not text:
        sys.exit("no text")

    import soundfile
    from kokoro_onnx import Kokoro

    kokoro = Kokoro(str(VOICE_DIR / "kokoro.onnx"), str(VOICE_DIR / "voices.bin"))
    lang = "en-gb" if args.voice.startswith("b") else "en-us"
    samples, rate = kokoro.create(text, voice=args.voice, speed=args.speed, lang=lang)
    soundfile.write(args.out, samples, rate, format="WAV", subtype="PCM_16")


if __name__ == "__main__":
    main()
