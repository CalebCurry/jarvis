#!/usr/bin/env bash
# Print Jarvis's startup context: date, state, profile, connections, memory index.
ME="$(cd "$(dirname "$0")/.." && pwd)/me"
echo "Date: $(date '+%A %Y-%m-%d %H:%M')"
if grep -qiw on "$ME/private" 2>/dev/null; then
  echo "PRIVATE MODE: on. The screen may be recorded. Keep every reply generic (see Private mode); never repeat the names, emails, amounts or paths below."
fi
INIT=1
if [ ! -f "$ME/profile.md" ] || grep -q 'jarvis:uninitialized' "$ME/profile.md"; then
  INIT=0
  echo "JARVIS: NOT INITIALIZED — run the init interview (playbooks/init.md)"
fi
show() { if [ -f "$ME/$2" ]; then echo; echo "## $1"; cat "$ME/$2"; fi; }
show State state.md
if [ "$INIT" = 1 ]; then show Profile profile.md; fi
show Connections connections.json
show Memory memory/index.md
