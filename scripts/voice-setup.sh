#!/usr/bin/env bash
# Optional, one time: install the natural offline voice (Kokoro, Apache-2.0) into
# .voice/ in the Jarvis folder: about 120 MB of model files plus a small Python
# environment. Safe to re-run. Without it Jarvis uses the system voice.
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
VOICE_DIR="$(dirname "$DIR")/.voice"
BASE="https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
PY="$VOICE_DIR/.venv/bin/python"

mkdir -p "$VOICE_DIR"

# 1. Python environment (3.12 where possible: onnxruntime lags behind new Pythons)
if [ ! -x "$PY" ]; then
  echo "Creating the Python environment..."
  if command -v uv >/dev/null 2>&1; then uv venv --quiet --python 3.12 "$VOICE_DIR/.venv"
  else python3 -m venv "$VOICE_DIR/.venv"
  fi
fi
if ! "$PY" -c 'import kokoro_onnx, soundfile' >/dev/null 2>&1; then
  echo "Installing kokoro-onnx and soundfile..."
  if command -v uv >/dev/null 2>&1; then uv pip install --quiet --python "$PY" kokoro-onnx soundfile
  else "$PY" -m pip install --quiet --upgrade pip && "$PY" -m pip install --quiet kokoro-onnx soundfile
  fi
fi

# 2. model files (skipped when already there)
fetch() {  # fetch <remote name> <local name>
  if [ -s "$VOICE_DIR/$2" ]; then return; fi
  echo "Downloading $1..."
  curl -fL --progress-bar -o "$VOICE_DIR/$2.part" "$BASE/$1"
  mv "$VOICE_DIR/$2.part" "$VOICE_DIR/$2"
}
fetch kokoro-v1.0.int8.onnx kokoro.onnx
fetch voices-v1.0.bin voices.bin

echo "Installed in $VOICE_DIR:"
du -shL "$VOICE_DIR/kokoro.onnx" "$VOICE_DIR/voices.bin" "$VOICE_DIR/.venv" | sed 's/^/  /'

# 3. say hello
echo "Voice: $(bash "$DIR/speak.sh" --which)"
bash "$DIR/speak.sh" "Voice installed. Good to be here." || echo "Could not play the test line." >&2
echo "Done. Pick another voice with JARVIS_VOICE (bm_george, bm_fable, bm_lewis, bm_daniel, bf_emma...)."
