#!/usr/bin/env bash
# Stop hook, after every Jarvis turn:
# 1. In a session started by `jarvis` (JARVIS_SHARED=1), records the conversation in
#    me/session.json, so the visualizer and the terminal continue the same one.
# 2. Speaks the reply when me/voice-on says "on". With the visualizer running, the
#    reply goes to it instead (me/reply.json), so it is spoken exactly once.
# Returns at once (speech runs in the background) and never writes to stdout.
exec >/dev/null 2>&1
DIR="$(cd "$(dirname "$0")" && pwd)"
ME="${JARVIS_ME:-$(dirname "$DIR")/me}"   # set by `jarvis`, so a copy of the repo keeps to its own me/
command -v python3 >/dev/null 2>&1 || exit 0
[ -d "$ME" ] || exit 0
HOOK="$(cat)"

[ "${JARVIS_SHARED:-}" = 1 ] && HOOK="$HOOK" python3 -c 'import json, os, sys, time
try:
    hook = json.loads(os.environ["HOOK"])
except ValueError:
    sys.exit(0)
if hook.get("hook_event_name", "Stop") != "Stop" or not hook.get("session_id"):
    sys.exit(0)   # a subagent finishing is not the conversation
data = {"session_id": hook["session_id"], "cwd": hook.get("cwd") or os.getcwd(),
        "transcript_path": hook.get("transcript_path") or "", "updated": int(time.time())}
path = sys.argv[1]
tmp = path + ".tmp"
fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w") as f:
    json.dump(data, f)
os.replace(tmp, path)' "$ME/session.json"

[ -z "${JARVIS_NO_VOICE_HOOK:-}" ] || exit 0   # sent from the visualizer: the page speaks it
SERVER=0
python3 -c 'import json, os, sys
os.kill(json.load(open(sys.argv[1]))["pid"], 0)' "$ME/ui.json" 2>/dev/null && SERVER=1
[ "$SERVER" = 1 ] || grep -qiw on "$ME/voice-on" 2>/dev/null || exit 0

TEXT="$(HOOK="$HOOK" python3 -c '
import json, os, sys

def text_of(entry):
    if not isinstance(entry, dict) or entry.get("type") != "assistant":
        return ""
    content = (entry.get("message") or {}).get("content")
    if isinstance(content, str):
        return content.strip()
    parts = [b.get("text", "") for b in content or [] if isinstance(b, dict) and b.get("type") == "text"]
    return "\n".join(p for p in parts if p).strip()

try:
    hook = json.loads(os.environ["HOOK"])
except ValueError:
    sys.exit(0)
said = hook.get("last_assistant_message")
if not (isinstance(said, str) and said.strip()):
    said = ""
    try:
        with open(os.path.expanduser(hook.get("transcript_path") or ""), "rb") as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - 512 * 1024))
            lines = f.read().decode("utf-8", "replace").splitlines()
    except OSError:
        lines = []
    for line in reversed(lines):
        try:
            said = text_of(json.loads(line))
        except ValueError:
            continue
        if said:
            break
sys.stdout.write(said.strip())
')"
[ -n "$TEXT" ] || exit 0

if [ "$SERVER" = 1 ]; then
  TEXT="$TEXT" python3 -c 'import json, os, sys, time
tmp = sys.argv[1] + ".tmp"
with open(tmp, "w") as f:
    json.dump({"id": time.time_ns(), "text": os.environ["TEXT"]}, f)
os.replace(tmp, sys.argv[1])' "$ME/reply.json"
  exit 0
fi

# stop a reply that is still being spoken, then start this one
PIDFILE="$ME/voice.pid"
OLD="$(cat "$PIDFILE" 2>/dev/null)"
case "$OLD" in
  ''|*[!0-9]*) ;;
  *) case "$(ps -p "$OLD" -o command= 2>/dev/null)" in *speak.sh*) kill "$OLD" ;; esac ;;
esac
printf '%s\n' "$TEXT" | nohup bash "$DIR/speak.sh" &
echo $! > "$PIDFILE"
exit 0
