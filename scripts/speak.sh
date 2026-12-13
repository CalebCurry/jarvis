#!/usr/bin/env bash
# Read text aloud in a British voice, offline.
# Usage: speak.sh [-o out.wav] [--which] [text...]   (text from args or stdin)
# Backends: Kokoro neural voice if scripts/voice-setup.sh has been run, else the
# system voice (macOS say, espeak-ng, espeak, spd-say). Exit 3: nothing can speak.
# JARVIS_VOICE picks the voice: a Kokoro name (bm_george, bm_fable, bm_lewis,
# bm_daniel, bf_emma, ...) or a system voice name (Daniel, ...).
# Speed: $JARVIS_VOICE_SPEED, else the number in me/voice-speed, else 1.0 (0.7 to 1.6).

DIR="$(cd "$(dirname "$0")" && pwd)"
VOICE_DIR="$(dirname "$DIR")/.voice"
KPY="$VOICE_DIR/.venv/bin/python"
WANT="${JARVIS_VOICE:-}"
OUT="" WHICH=0 TMP="" CHILD=""

while [ $# -gt 0 ]; do
  case "$1" in
    -o) OUT="${2:-}"; shift 2 || exit 2 ;;
    --which) WHICH=1; shift ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    --) shift; break ;;
    *) break ;;
  esac
done

# ---- speed: 1.0 is normal; kept between 0.7 and 1.6 ----
SPEED="${JARVIS_VOICE_SPEED:-$(cat "$(dirname "$DIR")/me/voice-speed" 2>/dev/null)}"
SPEED="$(printf '%s\n' "$SPEED" | awk '{ v = ($1 + 0 > 0) ? $1 + 0 : 1; if (v < 0.7) v = 0.7; if (v > 1.6) v = 1.6; printf "%.2f", v; exit } END { if (NR == 0) printf "1.00" }')"
wpm() { awk -v base="$1" -v s="$SPEED" 'BEGIN { printf "%d", base * s }'; }

# ---- pick a backend ----
PLAYER=""
for p in afplay paplay aplay; do
  if command -v "$p" >/dev/null 2>&1; then PLAYER="$p"; break; fi
done
SYSTEM=""
if command -v say >/dev/null 2>&1; then SYSTEM=say
elif command -v espeak-ng >/dev/null 2>&1; then SYSTEM=espeak-ng
elif command -v espeak >/dev/null 2>&1; then SYSTEM=espeak
elif command -v spd-say >/dev/null 2>&1 && [ -z "$OUT" ]; then SYSTEM=spd-say
fi

KVOICE="" SVOICE=""            # Kokoro names look like bm_george; anything else is a system voice
case "$WANT" in
  '') KVOICE=bm_george ;;
  [a-z][fm]_*) KVOICE="$WANT" ;;
  *) SVOICE="$WANT" ;;
esac
KOKORO=0
if [ -n "$KVOICE" ] && [ -x "$KPY" ] && [ -s "$VOICE_DIR/kokoro.onnx" ] && [ -s "$VOICE_DIR/voices.bin" ]; then
  if [ -n "$OUT" ] || [ -n "$PLAYER" ]; then KOKORO=1; fi
fi
[ "$KOKORO" = 1 ] || [ -n "$SYSTEM" ] || exit 3

# Best installed macOS voice: Premium, then Enhanced, then Daniel, then any en_GB.
mac_voice() {
  local list
  if [ -n "$SVOICE" ]; then printf '%s\n' "$SVOICE"; return; fi
  list="$(say -v '?' 2>/dev/null | sed -n -E 's/^(.*[^ ]) +en_GB +#.*$/\1/p')"
  { printf '%s\n' "$list" | grep -F '(Premium)'
    printf '%s\n' "$list" | grep -F '(Enhanced)'
    printf '%s\n' "$list" | grep -E '^Daniel'
    printf '%s\n' "$list"; } | sed '/^$/d' | head -n 1
}

if [ "$WHICH" = 1 ]; then
  if [ "$KOKORO" = 1 ]; then echo "kokoro $KVOICE (speed $SPEED)"
  elif [ "$SYSTEM" = say ]; then v="$(mac_voice)"; echo "say ${v:-system default} (speed $SPEED)"
  else echo "$SYSTEM ${SVOICE:-en-gb} (speed $SPEED)"
  fi
  exit 0
fi

# ---- the text: markdown to something worth saying, capped at about 900 characters ----
clean() {
  sed -E \
    -e '/^[[:space:]]*```/d' \
    -e 's/!?\[([^]]*)\]\([^)]*\)/\1/g' \
    -e 's#https?://[^[:space:])]+#a link#g' \
    -e 's/\[([^]]+)\]/\1:/g' \
    -e 's/^[[:space:]]*#+[[:space:]]*//' \
    -e 's/^[[:space:]]*[-*+>][[:space:]]+//' \
    -e 's/[*_`~|]//g' \
    -e 's/[[:space:]]+/ /g' -e 's/^ //' -e '/^$/d'
}
if [ $# -gt 0 ]; then TEXT="$(printf '%s\n' "$*" | clean)"
elif [ ! -t 0 ]; then TEXT="$(clean)"
else TEXT=""
fi
if [ "${#TEXT}" -gt 900 ]; then
  TEXT="${TEXT:0:900}"; TEXT="${TEXT% *}. The rest is on screen."
fi
[ -n "$TEXT" ] || exit 0

# ---- speak: children run under wait, so killing this script stops the voice at once ----
trap 'kill "$CHILD" 2>/dev/null; [ -n "$TMP" ] && rm -f "$TMP"; exit 143' TERM INT
run() { "$@" <&0 & CHILD=$!; wait "$CHILD"; }   # <&0: background jobs lose stdin otherwise

if [ "$KOKORO" = 1 ]; then
  WAV="$OUT"
  if [ -z "$WAV" ]; then TMP="$(mktemp "${TMPDIR:-/tmp}/jarvis-voice.XXXXXX")"; WAV="$TMP"; fi
  if run "$KPY" "$DIR/tts.py" -o "$WAV" --voice "$KVOICE" --speed "$SPEED" <<<"$TEXT" 2>/dev/null; then
    status=0
    if [ -z "$OUT" ]; then run "$PLAYER" "$WAV" >/dev/null 2>&1; status=$?; rm -f "$TMP"; fi
    exit $status
  fi
  [ -n "$TMP" ] && rm -f "$TMP"; TMP=""
  [ -n "$SYSTEM" ] || exit 3       # Kokoro failed: fall through to the system voice
fi

case "$SYSTEM" in
  say)
    VOICE="$(mac_voice)"
    set -- -r "$(wpm 185)"
    [ -n "$VOICE" ] && set -- "$@" -v "$VOICE"
    [ -n "$OUT" ] && set -- "$@" -o "$OUT" --file-format=WAVE --data-format=LEI16@22050
    run say "$@" <<<"$TEXT" ;;
  espeak-ng|espeak)
    set -- -v "${SVOICE:-en-gb}" -s "$(wpm 170)" --stdin
    [ -n "$OUT" ] && set -- "$@" -w "$OUT"
    run "$SYSTEM" "$@" <<<"$TEXT" ;;
  spd-say)
    run spd-say -w -l "${SVOICE:-en-GB}" -e <<<"$TEXT" ;;
esac
