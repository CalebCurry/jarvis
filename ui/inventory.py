"""Read-only view of everything Jarvis manages, for the visualizer's drawers:
state, profile, projects, agents, skills, memories and playbooks.

Nothing here takes a path from the browser. `build()` enumerates items and gives
each a stable id; `item(id)` serves only an id from that enumeration, after
checking that the real file sits inside one of the allowed folders. Stdlib only.
"""
import json
import os
import re
import subprocess
import time
from pathlib import Path

HOME = Path(__file__).resolve().parent.parent
ME = HOME / "me"
USER_SKILLS = Path.home() / ".claude" / "skills"
MAX_BYTES = 64 * 1024
HEAD_LINES = 40
GROUPS = (("state", "State"), ("profile", "Profile"), ("projects", "Projects"), ("agents", "Agents"),
          ("skills", "Skills"), ("memories", "Memories"), ("playbooks", "Playbooks"))


def inside(path, roots):
    """The real path if it is a file within one of the roots, else None."""
    try:
        real = Path(path).resolve(strict=True)
    except OSError:
        return None
    for root in roots:
        try:
            real.relative_to(Path(root).resolve())
            return real if real.is_file() else None
        except (ValueError, OSError):
            continue
    return None


def read_text(path):
    """Up to MAX_BYTES of a file, and whether it was cut."""
    with open(path, "rb") as f:
        data = f.read(MAX_BYTES + 1)
    return data[:MAX_BYTES].decode("utf-8", "replace"), len(data) > MAX_BYTES


def split_frontmatter(text):
    """('key: value' pairs between leading --- lines, the rest)."""
    meta, lines = {}, text.splitlines()
    if not lines or lines[0].strip() != "---":
        return meta, text
    key = None
    for i, line in enumerate(lines[1:], 1):
        if line.strip() == "---":
            return meta, "\n".join(lines[i + 1:]).lstrip("\n")
        found = re.match(r"([A-Za-z][\w-]*):\s*(.*)$", line)
        if found and not line.startswith((" ", "\t")):
            key = found.group(1)
            meta[key] = found.group(2).strip().strip("\"'")
            if meta[key] in (">", "|", ">-", "|-"):
                meta[key] = ""
        elif key and line.strip():
            meta[key] = (meta[key] + " " + line.strip()).strip()
    return {}, text


def connections():
    try:
        data = json.loads((ME / "connections.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    if not isinstance(data, dict):
        data = {}
    rows = lambda key: [r for r in data.get(key) or [] if isinstance(r, dict) and r.get("name")]
    return rows("projects"), rows("agents")


def entry(group, ident, title, sub="", path=None, roots=(), tag="", head=False, fields=None):
    """One enumerated thing. `path` is kept server-side only."""
    real = inside(path, roots) if path else None
    out = {"id": ident, "group": group, "title": str(title), "sub": str(sub or ""), "tag": tag,
           "_path": real, "_head": head, "_fields": fields}
    if path and not real:
        out["sub"] = (out["sub"] + " " if out["sub"] else "") + "(file missing or outside the allowed folders)"
    if real:
        try:
            out["mtime"] = int(real.stat().st_mtime)
        except OSError:
            pass
    return out


def skills_in(folder, ident, tag, roots):
    found = []
    try:
        names = sorted(p.name for p in Path(folder).iterdir() if not p.name.startswith("."))
    except OSError:
        return found
    for name in names:
        doc = Path(folder) / name / "SKILL.md"
        if not doc.exists():
            continue
        real, description, mark = inside(doc, roots), "", tag
        if real:
            try:
                description = split_frontmatter(read_text(real)[0])[0].get("description", "")
            except OSError:
                pass
        if tag == "user" and (Path(folder) / name / ".jarvis").exists():
            mark = "user · installed by Jarvis"
        found.append(entry("skills", "%s:%s" % (ident, name), name, description, doc, roots, mark, head=True))
    return found


def build():
    """Every item, in drawer order."""
    projects, agents = connections()
    items, me = [], [ME]
    if (ME / "state.md").exists():
        items.append(entry("state", "state", "State page", "what is on fire, waiting, running and next", ME / "state.md", me))
    if (ME / "profile.md").exists():
        items.append(entry("profile", "profile", "Profile", "who you are, goals, autonomy, reply style", ME / "profile.md", me))

    project_dirs = []
    for i, p in enumerate(projects):
        folder = Path(os.path.expanduser(str(p.get("path") or "")))
        project_dirs.append(folder)
        watch = p.get("watch")
        fields = [("Path", p.get("path")), ("Purpose", p.get("purpose")),
                  ("Watch", ", ".join(map(str, watch)) if isinstance(watch, list) else watch), ("Notes", p.get("notes"))]
        items.append(entry("projects", "project:%d" % i, p["name"], p.get("purpose"), tag=str(p.get("path") or ""), fields=fields))

    for i, a in enumerate(agents):
        path = os.path.expanduser(str(a.get("file") or ""))
        roots = [Path(path).parent] if path.endswith(".md") else []   # the registry names this file itself
        fields = [("Project", a.get("project")), ("Model", a.get("model")), ("Purpose", a.get("purpose")), ("Notes", a.get("notes"))]
        items.append(entry("agents", "agent:%d" % i, a["name"], a.get("purpose"), path or None, roots,
                           " · ".join(str(x) for x in (a.get("project"), a.get("model")) if x), head=True, fields=fields))
    for doc in sorted((ME / "agents").glob("*.md")) if (ME / "agents").is_dir() else []:
        items.append(entry("agents", "agent:me:%s" % doc.stem, doc.stem, "Jarvis's own agent", doc, me, "jarvis", head=True))
    for i, folder in enumerate(project_dirs):
        for doc in sorted((folder / ".claude" / "agents").glob("*.md")) if (folder / ".claude" / "agents").is_dir() else []:
            if not any(it["_path"] == inside(doc, [folder / ".claude" / "agents"]) for it in items if it["group"] == "agents"):
                items.append(entry("agents", "agent:p%d:%s" % (i, doc.stem), doc.stem, "in %s, not connected" % projects[i]["name"],
                                   doc, [folder / ".claude" / "agents"], projects[i]["name"], head=True))

    items += skills_in(HOME / "skills", "skill:jarvis", "jarvis", [HOME / "skills"])
    items += skills_in(USER_SKILLS, "skill:user", "user", [USER_SKILLS])
    for i, folder in enumerate(project_dirs):
        items += skills_in(folder / ".claude" / "skills", "skill:p%d" % i, projects[i]["name"], [folder / ".claude" / "skills"])

    memory, listed = ME / "memory", set()
    try:
        index = (memory / "index.md").read_text(encoding="utf-8", errors="replace")
    except OSError:
        index = ""
    for line in index.splitlines():
        found = re.match(r"\s*[-*]\s*\[([^\]]+)\]\(([^)\s]+)\)\s*(?:[—–-]+\s*)?(.*)$", line)
        if found and "/" not in found.group(2) and found.group(2) not in listed:
            listed.add(found.group(2))
            items.append(entry("memories", "memory:%s" % found.group(2), found.group(1), found.group(3), memory / found.group(2), [memory]))
    for doc in sorted(memory.glob("*.md")) if memory.is_dir() else []:
        if doc.name != "index.md" and doc.name not in listed:
            items.append(entry("memories", "memory:%s" % doc.name, doc.stem, "not in the index", doc, [memory]))

    for doc in sorted((HOME / "playbooks").glob("*.md")):
        items.append(entry("playbooks", "playbook:%s" % doc.stem, doc.stem, "", doc, [HOME / "playbooks"]))
    return items


def public(it):
    return {k: v for k, v in it.items() if not k.startswith("_")}


def listing():
    items = build()
    skills = [it for it in items if it["group"] == "skills"]
    projects, agents = connections()
    counts = {"memories": sum(it["group"] == "memories" for it in items), "skills": len(skills),
              "skills_jarvis": sum(it["tag"] == "jarvis" for it in skills),
              "skills_user": sum(it["tag"].startswith("user") for it in skills),
              "projects": len(projects), "agents": len(agents), "playbooks": sum(it["group"] == "playbooks" for it in items)}
    counts["skills_project"] = counts["skills"] - counts["skills_jarvis"] - counts["skills_user"]
    return {"groups": [{"key": k, "label": label} for k, label in GROUPS], "items": [public(it) for it in items], "counts": counts}


def item(ident):
    """The content of one enumerated item, or None if the id is not in the enumeration."""
    it = next((x for x in build() if x["id"] == ident), None)
    if it is None:
        return None
    out = public(it)
    out["fields"] = [[k, str(v)] for k, v in it["_fields"] or [] if v]
    if not it["_path"]:
        return out
    try:
        text, cut = read_text(it["_path"])
    except OSError:
        return out
    meta, body = split_frontmatter(text)
    lines = body.splitlines()
    if it["_head"] and len(lines) > HEAD_LINES:
        body, cut = "\n".join(lines[:HEAD_LINES]), True
    out.update(meta=[[k, v] for k, v in meta.items()], body=body, truncated=cut, file=str(it["_path"]).replace(str(Path.home()), "~", 1))
    return out


# ---------- live session numbers, read from the session's transcript ----------

class Transcript:
    """Sums a Claude Code transcript (JSONL) incrementally: only new bytes are parsed."""

    def __init__(self):
        self.path, self.offset = None, 0
        self.usage, self.tools, self.turns, self.helpers, self.latest = {}, set(), 0, 0, {}

    def follow(self, path):
        if path != self.path:
            self.__init__()
            self.path = path
        try:
            with open(path, "rb") as f:
                f.seek(self.offset)
                chunk = f.read(8 * 1024 * 1024)
        except (OSError, TypeError):
            return
        end = chunk.rfind(b"\n") + 1      # leave a half-written last line for next time
        self.offset += end
        for line in chunk[:end].splitlines():
            try:
                self.add(json.loads(line))
            except ValueError:
                continue

    def add(self, row):
        if not isinstance(row, dict) or row.get("isSidechain"):
            return
        message = row.get("message") if isinstance(row.get("message"), dict) else {}
        content = message.get("content")
        if row.get("type") == "user" and not row.get("isMeta"):
            if isinstance(content, str) or any(isinstance(b, dict) and b.get("type") == "text" for b in content or []):
                self.turns += 1
        elif row.get("type") == "assistant":
            if isinstance(message.get("usage"), dict) and message.get("id"):
                self.usage[message["id"]] = self.latest = message["usage"]   # one message spans several rows: keep the last
            for block in content if isinstance(content, list) else []:
                if isinstance(block, dict) and block.get("type") == "tool_use" and block.get("id") not in self.tools:
                    self.tools.add(block.get("id"))
                    self.helpers += block.get("name") in ("Agent", "Task")

    def totals(self):
        total = lambda key: sum(int(u.get(key) or 0) for u in self.usage.values())
        last = self.latest
        return {"tokens_in": total("input_tokens") + total("cache_creation_input_tokens"), "tokens_out": total("output_tokens"),
                "cache_read": total("cache_read_input_tokens"), "turns": self.turns, "tool_calls": len(self.tools), "helpers": self.helpers,
                "context": sum(int(last.get(k) or 0) for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))}


transcript, voice_cache = Transcript(), {"at": 0, "value": ""}


def voice_backend():
    if time.time() - voice_cache["at"] > 60:
        try:
            done = subprocess.run(["bash", str(HOME / "scripts" / "speak.sh"), "--which"], capture_output=True, text=True, timeout=10)
            voice_cache["value"] = done.stdout.strip() if done.returncode == 0 else "none"
        except (OSError, subprocess.TimeoutExpired):
            voice_cache["value"] = "none"
        voice_cache["at"] = time.time()
    return voice_cache["value"]


def metrics(path):
    """Live numbers for the current conversation's transcript (None: no conversation yet)."""
    if path:
        transcript.follow(path)
    out = transcript.totals() if path else Transcript().totals()
    try:
        started = os.path.getctime(path) if path else None
    except OSError:
        started = None
    out.update(uptime=int(time.time() - started) if started else None, tracked=bool(path), voice_backend=voice_backend())
    try:
        out["reply_age"] = int(time.time() - os.path.getmtime(path)) if path else None
    except OSError:
        out["reply_age"] = None
    return out
