#!/usr/bin/env bash
# SessionStart hook: on /clear (or resume) in a session started by `jarvis`, record the new
# conversation at once in me/session.json, so the visualizer drops the old one immediately
# instead of after the next reply. Never writes to stdout.
exec >/dev/null 2>&1
DIR="$(cd "$(dirname "$0")" && pwd)"
ME="${JARVIS_ME:-$(dirname "$DIR")/me}"
[ "${JARVIS_SHARED:-}" = 1 ] || exit 0
command -v python3 >/dev/null 2>&1 || exit 0
[ -d "$ME" ] || exit 0
HOOK="$(cat)" python3 -c 'import json, os, sys, time
try:
    hook = json.loads(os.environ["HOOK"])
except ValueError:
    sys.exit(0)
if not hook.get("session_id"):
    sys.exit(0)
data = {"session_id": hook["session_id"], "cwd": hook.get("cwd") or os.getcwd(),
        "transcript_path": hook.get("transcript_path") or "", "updated": int(time.time())}
path = sys.argv[1]; tmp = path + ".tmp"
fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w") as f:
    json.dump(data, f)
os.replace(tmp, path)' "$ME/session.json"
