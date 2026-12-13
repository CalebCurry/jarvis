#!/usr/bin/env bash
# Install Jarvis: create me/ from templates, render the agent and skills into
# ~/.claude, and add narrow allow rules. Re-run after pulling or moving the folder.
# Usage: install.sh [--uninstall]
# Env (for testing): JARVIS_AGENTS_DIR, JARVIS_SKILLS_DIR, JARVIS_SETTINGS, JARVIS_BIN_DIR
# override ~/.claude/agents, ~/.claude/skills, ~/.claude/settings.json and ~/.local/bin.
set -eu

HOME_DIR="$(cd "$(dirname "$0")/.." && pwd)"
AGENTS_DIR="${JARVIS_AGENTS_DIR:-$HOME/.claude/agents}"
SKILLS_DIR="${JARVIS_SKILLS_DIR:-$HOME/.claude/skills}"
SETTINGS="${JARVIS_SETTINGS:-$HOME/.claude/settings.json}"
BIN_DIR="${JARVIS_BIN_DIR:-$HOME/.local/bin}"
LINK="$BIN_DIR/jarvis"
DEST="$AGENTS_DIR/jarvis.md"
ME="$HOME_DIR/me"
MARK="<!-- installed by jarvis -->"   # in the agent; skills get a .jarvis file

case "$HOME_DIR" in
  *[[:space:]]*) echo "The Jarvis folder path contains a space: $HOME_DIR" >&2
                 echo "Move or clone it to a path without spaces, then re-run." >&2; exit 1 ;;
esac

UNINSTALL=0
case "${1:-}" in
  '') ;;
  --uninstall) UNINSTALL=1 ;;
  -h|--help) sed -n '2,6p' "$0"; exit 0 ;;
  *) echo "Unknown option: $1" >&2; exit 1 ;;
esac

ours() { [ -f "$DEST" ] && grep -qF "$MARK" "$DEST"; }
perms() {
  if command -v python3 >/dev/null 2>&1; then
    python3 "$HOME_DIR/scripts/permissions.py" "$1" "$HOME_DIR" "$SETTINGS"
  else
    echo "python3 not found: $1 these rules in permissions.allow of $SETTINGS by hand:"
    for r in "Bash(bash $HOME_DIR/scripts/context.sh)" "Read(/$HOME_DIR/**)"; do echo "  $r"; done
    for t in Edit Write; do for p in state.md 'memory/**' voice-on theme; do echo "  $t(/$HOME_DIR/me/$p)"; done; done
  fi
}

if [ "$UNINSTALL" = 1 ]; then
  if [ -L "$LINK" ] && [ "$(readlink "$LINK")" = "$HOME_DIR/bin/jarvis" ]; then rm "$LINK"; echo "Removed $LINK"; fi
  if ours; then rm "$DEST"; echo "Removed $DEST"
  elif [ -f "$DEST" ]; then echo "Left $DEST alone (not installed by Jarvis)"; fi
  for n in $(ls "$HOME_DIR/skills") remember recall; do
    if [ -f "$SKILLS_DIR/$n/.jarvis" ]; then rm -rf "${SKILLS_DIR:?}/$n"; echo "Removed skill $n"; fi
  done
  perms remove
  echo "Left $ME, $HOME_DIR/.voice and any .bak backups in place."
  exit 0
fi

if [ -f "$DEST" ] && ! ours; then
  echo "$DEST exists and was not installed by Jarvis; not overwriting it." >&2
  echo "Rename or remove it (for example: mv \"$DEST\" \"$DEST.mine\"), then re-run." >&2
  exit 1
fi

TMP="$(mktemp "${TMPDIR:-/tmp}/jarvis.XXXXXX")"
trap 'rm -f "$TMP"' EXIT
ESC_HOME="$(printf '%s' "$HOME_DIR" | sed 's/[\\&|]/\\&/g')"
files() { (cd "$1" && find . -type f ! -name .DS_Store | sed 's|^\./||'); }
# render <src> <dest>: fill in the folder path; back up a differing file once
render() {
  sed "s|{{JARVIS_HOME}}|$ESC_HOME|g" "$1" > "$TMP"
  if [ -f "$2" ] && ! cmp -s "$TMP" "$2" && [ ! -e "$2.bak" ]; then
    cp "$2" "$2.bak"; echo "Backed up $2 to $2.bak"
  fi
  mkdir -p "$(dirname "$2")"
  cp "$TMP" "$2"
}

# 1. me/ from templates (never overwrites)
mkdir -p "$ME/agents"
files "$HOME_DIR/templates" | while IFS= read -r f; do
  if [ ! -e "$ME/$f" ]; then
    mkdir -p "$(dirname "$ME/$f")"
    cp "$HOME_DIR/templates/$f" "$ME/$f"
    echo "Created me/$f"
  fi
done

# 2. the agent
render "$HOME_DIR/agent/jarvis.md" "$DEST"
echo "Installed $DEST"

# 3. skills (a same-named skill without the .jarvis marker is the user's: skip it)
for d in "$HOME_DIR"/skills/*/; do
  n="$(basename "$d")"
  if [ -d "$SKILLS_DIR/$n" ] && [ ! -f "$SKILLS_DIR/$n/.jarvis" ]; then
    echo "Warning: skipped skill $n: $SKILLS_DIR/$n already exists and is not Jarvis's." >&2
    continue
  fi
  files "$d" | while IFS= read -r f; do render "$d$f" "$SKILLS_DIR/$n/$f"; done
  touch "$SKILLS_DIR/$n/.jarvis"
  echo "Installed skill $n"
done

# 4. narrow allow rules so startup and me/ updates never stall on a prompt
perms add

# 5. the `jarvis` command: a symlink on your PATH (never replaces a file of yours)
mkdir -p "$BIN_DIR"
if [ -L "$LINK" ] && [ "$(readlink "$LINK")" = "$HOME_DIR/bin/jarvis" ]; then :
elif [ -e "$LINK" ] || [ -L "$LINK" ]; then echo "Skipped $LINK: something else is already there"
else ln -s "$HOME_DIR/bin/jarvis" "$LINK"; echo "Linked $LINK"; fi
case ":$PATH:" in *":$BIN_DIR:"*) ;; *) echo "Add $BIN_DIR to your PATH to use the jarvis command." ;; esac

echo
echo "Next: run  jarvis  (or  claude --agent jarvis) from any folder; the first run offers a short setup interview."
