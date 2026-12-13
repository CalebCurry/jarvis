"""Kokoro text-to-speech: write a WAV. Run with the .voice venv's python.

Usage: tts.py -o out.wav [--voice bm_george] [--speed 1.0] [text...]  (or text on stdin)
       tts.py --serve   (stays loaded: one JSON request per line on stdin,
                         {"text", "out", "voice", "speed"}; answers {"ok": true|false} per line)
"""
import json
import argparse
import sys
from pathlib import Path

VOICE_DIR = Path(__file__).resolve().parent.parent / ".voice"


def main():
    parser = argparse.ArgumentParser(description="Speak text to a WAV file with Kokoro.")
    parser.add_argument("-o", "--out")
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--voice", default="bm_george")
    parser.add_argument("--speed", type=float, default=1.0)
    parser.add_argument("text", nargs="*")
    args = parser.parse_args()
    if args.serve:
        return serve()
    if not args.out:
        sys.exit("-o is required")
    text = " ".join(args.text).strip() or sys.stdin.read().strip()
    if not text:
        sys.exit("no text")

    import soundfile
    from kokoro_onnx import Kokoro

    kokoro = Kokoro(str(VOICE_DIR / "kokoro.onnx"), str(VOICE_DIR / "voices.bin"))
    lang = "en-gb" if args.voice.startswith("b") else "en-us"
    samples, rate = kokoro.create(text, voice=args.voice, speed=args.speed, lang=lang)
    soundfile.write(args.out, samples, rate, format="WAV", subtype="PCM_16")


def serve():
    """Keep the model loaded so each line of speech takes a fraction of a second."""
    import soundfile
    from kokoro_onnx import Kokoro

    kokoro = Kokoro(str(VOICE_DIR / "kokoro.onnx"), str(VOICE_DIR / "voices.bin"))
    kokoro.create("Ready.", voice="bm_george", speed=1.0, lang="en-gb")   # warm up
    print(json.dumps({"ok": True, "ready": True}), flush=True)
    for line in sys.stdin:
        try:
            req = json.loads(line)
            voice = str(req.get("voice") or "bm_george")
            samples, rate = kokoro.create(str(req["text"]), voice=voice, speed=float(req.get("speed") or 1.0),
                                          lang="en-gb" if voice.startswith("b") else "en-us")
            soundfile.write(str(req["out"]), samples, rate, format="WAV", subtype="PCM_16")
            print(json.dumps({"ok": True}), flush=True)
        except Exception as err:  # keep serving; the caller falls back to speak.sh
            print(json.dumps({"ok": False, "error": str(err)[:200]}), flush=True)


if __name__ == "__main__":
    main()
