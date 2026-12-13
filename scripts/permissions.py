#!/usr/bin/env python3
"""Add or remove Jarvis's narrow allow rules in a Claude Code settings file.

The rules cover only Jarvis's own folder: reading it, running its context
loader, and editing its personal files in me/ (profile, connections, state,
memory, settings), so setup answers and updates always save. Everything else
keeps the user's normal permission settings.

Usage: permissions.py add|remove <jarvis_home> <settings.json>
"""
import json
import os
import shutil
import sys
import tempfile


def rules(home):
    # "//" marks an absolute filesystem path in Claude Code permission rules.
    abs_home = "/" + home
    return [
        "Bash(bash %s/scripts/context.sh)" % home,
        "Read(%s/**)" % abs_home,
        "Edit(%s/me/**)" % abs_home,
        "Write(%s/me/**)" % abs_home,
    ]


def old_rules(home):
    # Narrower per-file rules written by earlier versions; removed on upgrade.
    abs_home = "/" + home
    return ["%s(%s/me/%s)" % (tool, abs_home, target)
            for tool in ("Edit", "Write")
            for target in ("state.md", "memory/**", "voice-on", "theme")]


def by_hand(action, home, path):
    verb = "add these to" if action == "add" else "remove these from"
    print("Could not read %s as JSON; %s permissions.allow by hand:" % (path, verb))
    for r in rules(home):
        print("  " + r)


def main():
    action, home, path = sys.argv[1], sys.argv[2].rstrip("/"), sys.argv[3]
    if action not in ("add", "remove"):
        sys.exit("Unknown action: %s" % action)
    data = {}
    if os.path.exists(path):
        try:
            with open(path, encoding="utf-8") as f:
                text = f.read().strip()
            data = json.loads(text) if text else {}
            allow = data.setdefault("permissions", {}).setdefault("allow", [])
            if not isinstance(allow, list):
                raise ValueError
        except (ValueError, AttributeError, OSError):
            by_hand(action, home, path)
            return
    else:
        allow = data.setdefault("permissions", {}).setdefault("allow", [])

    stale = old_rules(home)
    kept = [r for r in allow if r not in stale and (action == "add" or r not in rules(home))]
    if action == "add":
        kept += [r for r in rules(home) if r not in kept]
    if kept == allow:
        print("Jarvis permissions already in place" if action == "add" else "No Jarvis permissions to remove")
        return
    allow[:] = kept
    if not allow:
        del data["permissions"]["allow"]
        if not data["permissions"]:
            del data["permissions"]

    backup = path + ".jarvis.bak"
    if os.path.exists(path) and not os.path.exists(backup):
        shutil.copy2(path, backup)
        print("Backed up %s to %s" % (path, backup))
    folder = os.path.dirname(os.path.abspath(path))
    os.makedirs(folder, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=folder, prefix=".settings.", suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    if os.path.exists(path):
        shutil.copymode(path, tmp)
    os.replace(tmp, path)
    print("%s Jarvis permissions in %s" % ("Added" if action == "add" else "Removed", path))


if __name__ == "__main__":
    main()
