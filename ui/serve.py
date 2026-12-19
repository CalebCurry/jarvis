#!/usr/bin/env python3
"""Jarvis visualizer: a localhost-only HUD for the Jarvis session running in your terminal.

`jarvis` runs Claude Code in your terminal as usual and starts this server in the
background; it stops when you quit. The page shows the conversation (read from the
session's transcript), speaks replies, and its box types into that same session
(through ui/wrap.py), exactly as if you had typed it in the terminal.

Python 3 stdlib only. Every request needs the per-run token, a local Host header
and (if present) a same-origin Origin header.
"""
import argparse
import hmac
import json
import os
import re
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import inventory  # noqa: E402

UI = Path(__file__).resolve().parent
JARVIS_HOME = UI.parent
ME = JARVIS_HOME / "me"
TOKEN = secrets.token_urlsafe(24)
STATIC = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/orb.js": ("orb.js", "text/javascript; charset=utf-8"),
    "/span.js": ("span.js", "text/javascript; charset=utf-8"),
    "/themes.js": ("themes.js", "text/javascript; charset=utf-8"),
    "/term.js": ("term.js", "text/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
}
STALE_AFTER = 24 * 3600
SPEED_RANGE = (0.7, 1.6)
SPEAK_TIMEOUT = 60
MAX_BODY = 64 * 1024
PROJECT_FIELDS = ("name", "path", "purpose")
AGENT_FIELDS = ("name", "project", "purpose", "model")
THEMES = ("core", "matrix", "synthwave", "hive", "villain", "halo")  # keep in step with ui/themes.js

run = {"cwd": os.getcwd(), "session_id": None, "owner": None, "polled": 0.0, "speaker": None, "started": time.time()}
run_lock = threading.Lock()

# ---------- state ----------

def parse_stamp(text):
    text = text.strip()
    for fmt in ("%Y-%m-%d %H:%M", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(text, fmt).timestamp()
        except ValueError:
            pass
    try:
        return datetime.fromisoformat(text).timestamp()
    except ValueError:
        return None


def slug(heading):
    return re.sub(r"[^a-z0-9]+", "_", heading.lower()).strip("_")


def pick(items, fields):
    out = []
    for item in items if isinstance(items, list) else []:
        if isinstance(item, dict) and item.get("name"):
            out.append({k: str(item[k]) for k in fields if item.get(k)})
    return out


def read_connections():
    try:
        data = json.loads((ME / "connections.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return [], []
    if not isinstance(data, dict):
        return [], []
    return pick(data.get("projects"), PROJECT_FIELDS), pick(data.get("agents"), AGENT_FIELDS)


def read_theme():
    try:
        name = (ME / "theme").read_text(encoding="utf-8").strip().lower()
    except OSError:
        return THEMES[0]
    return name if name in THEMES else THEMES[0]


def write_theme(name):
    if name not in THEMES:
        return 400, {"error": "unknown theme; pick one of: " + ", ".join(THEMES)}
    if not ME.is_dir():
        return 409, {"error": "Jarvis is not set up yet (no me/ folder), so the theme is not saved"}
    try:
        (ME / "theme").write_text(name + "\n", encoding="utf-8")
    except OSError as err:
        return 500, {"error": "could not save the theme: %s" % err}
    return 200, {"theme": name}


def read_overlay():
    """me/overlay.html is a page the HUD keeps preloaded; touching me/overlay-show shows it."""
    def stamp(name):
        try:
            return (ME / name).stat().st_mtime_ns
        except OSError:
            return None
    return {"overlay": stamp("overlay.html"), "overlay_show": stamp("overlay-show")}


def private():
    """me/private says on: the screen may be recorded, so the page shows no personal details."""
    try:
        return "on" in (ME / "private").read_text(encoding="utf-8").lower().split()
    except OSError:
        return False


def write_private(body):
    on = body.get("on")
    if not isinstance(on, bool):
        return 400, {"error": 'expected {"on": true|false}'}
    if not ME.is_dir():
        return 409, {"error": "Jarvis is not set up yet (no me/ folder)"}
    try:
        (ME / "private").write_text("on\n" if on else "off\n", encoding="utf-8")
    except OSError as err:
        return 500, {"error": "could not save: %s" % err}
    return 200, {"private": private()}


def read_state():
    if private():
        out = read_state_full()
        out["raw"] = ""
        out["sections"] = {k: ["(hidden)"] * len(v) for k, v in out["sections"].items()}
        out["projects"], out["agents"] = [], []
        out["private"] = True
        return out
    return read_state_full()


def read_state_full():
    projects, agents = read_connections()
    out = {"updated": None, "sections": {}, "raw": "", "projects": projects,
           "agents": agents, "stale": True, "missing": False, "age_seconds": None,
           "theme": read_theme(), "themes": list(THEMES)}
    out.update(read_voice())
    out.update(running=session_running(), reply=read_reply())
    out.update(read_overlay())
    path = ME / "state.md"
    try:
        raw = path.read_text(encoding="utf-8", errors="replace")
        when = path.stat().st_mtime
    except OSError:
        out["missing"] = True
        return out
    out["raw"] = raw
    current = None
    for line in raw.splitlines():
        line = line.strip()
        stamp = re.match(r"updated:\s*(.+)", line, re.I)
        if stamp and current is None and out["updated"] is None:
            out["updated"] = stamp.group(1).strip()
            when = parse_stamp(stamp.group(1)) or when
        elif line.startswith("## "):
            current = out["sections"].setdefault(slug(line[3:]), [])
        elif current is not None and line and not line.startswith("#"):
            item = re.sub(r"^[-*]\s+", "", line)
            if item.strip("() ").lower() != "nothing":
                current.append(item)
    out["age_seconds"] = max(0, int(time.time() - when))
    out["stale"] = out["age_seconds"] > STALE_AFTER
    return out


# ---------- voice settings ----------

def read_voice():
    """me/voice-on holds on/off; me/voice-speed a number (1.0 = normal)."""
    try:
        on = "on" in (ME / "voice-on").read_text(encoding="utf-8").lower().split()
    except OSError:
        on = False
    try:
        speed = float((ME / "voice-speed").read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        speed = 1.0
    return {"voice": on, "voice_speed": min(SPEED_RANGE[1], max(SPEED_RANGE[0], speed))}


def write_voice(body):
    on, speed = body.get("on"), body.get("speed")
    if on is None and speed is None:
        return 400, {"error": 'expected {"on": true|false} and/or {"speed": 0.7-1.6}'}
    if on is not None and not isinstance(on, bool):
        return 400, {"error": '"on" must be true or false'}
    if speed is not None and (isinstance(speed, bool) or not isinstance(speed, (int, float))
                              or not SPEED_RANGE[0] <= speed <= SPEED_RANGE[1]):
        return 400, {"error": '"speed" must be a number from %s to %s' % SPEED_RANGE}
    if not ME.is_dir():
        return 409, {"error": "Jarvis is not set up yet (no me/ folder)"}
    try:
        if on is not None:
            (ME / "voice-on").write_text("on\n" if on else "off\n", encoding="utf-8")
        if speed is not None:
            (ME / "voice-speed").write_text("%.2f\n" % speed, encoding="utf-8")
    except OSError as err:
        return 500, {"error": "could not save: %s" % err}
    return 200, read_voice()


# ---------- the conversation ----------

def read_json(path):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def write_json(path, data):
    if not ME.is_dir():
        return
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(data, f)
    os.replace(tmp, path)


def read_reply():
    """me/reply.json: the last finished reply (written by the Stop hook)."""
    data = read_json(ME / "reply.json")
    return {"id": data.get("id"), "text": str(data.get("text") or "")[:4000]} if data.get("id") else None


def alive(pid):
    try:
        os.kill(int(pid), 0)
        return True
    except (OSError, ValueError, TypeError):
        return False


def session_running():
    return alive(read_json(ME / "term.json").get("pid"))


def transcript_path():
    """The live session's transcript: the id `jarvis` started it with, or, after a
    /clear or --resume, the one its Stop hook last recorded (me/session.json)."""
    rec = read_json(ME / "session.json")
    if rec.get("updated", 0) >= run["started"] - 5:
        path = rec.get("transcript_path")
        # After /clear the new transcript may not exist yet: show nothing, not the old one.
        return path if isinstance(path, str) and os.path.isfile(path) else None
    sid = run["session_id"]
    if not sid:
        return None
    folder = Path.home() / ".claude" / "projects" / re.sub(r"[^A-Za-z0-9]", "-", os.path.realpath(run["cwd"]))
    path = folder / (sid + ".jsonl")
    return str(path) if path.is_file() else None


def send_to_session(message):
    """Type into the terminal session through ui/wrap.py's socket."""
    sock = read_json(ME / "term.json").get("sock")
    if not session_running() or not isinstance(sock, str):
        return 409, {"error": "Jarvis is not running. Start it in a terminal with: jarvis"}
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
            conn.settimeout(5)
            conn.connect(sock)
            conn.sendall((json.dumps(message) + "\n").encode())
            answer = json.loads(conn.makefile("rb").readline() or b"{}")
    except (OSError, ValueError) as err:
        return 502, {"error": "could not reach the Jarvis session: %s" % err}
    return (200, {"sent": True}) if answer.get("ok") else (502, {"error": answer.get("error") or "not sent"})


def say_aloud(text):
    """No page is open: speak through the system voice."""
    old = run["speaker"]
    if old and old.poll() is None:
        old.terminate()
    try:
        run["speaker"] = subprocess.Popen(["bash", str(JARVIS_HOME / "scripts" / "speak.sh")], stdin=subprocess.PIPE,
                                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, text=True)
        run["speaker"].stdin.write(text)
        run["speaker"].stdin.close()
    except OSError:
        pass


def conversation(path, limit=80):
    """User and assistant text from a transcript (JSONL), newest last; tool calls as one-liners."""
    out = []
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            f.seek(max(0, os.path.getsize(path) - 3 * 1024 * 1024))
            for line in f:
                try:
                    entry = json.loads(line)
                except ValueError:
                    continue
                if entry.get("isMeta") or entry.get("isSidechain") or entry.get("type") not in ("user", "assistant"):
                    continue
                content = (entry.get("message") or {}).get("content")
                role = entry["type"]
                tools = []
                if isinstance(content, str):
                    parts = [content]
                else:
                    parts = []
                    for block in content or []:
                        if not isinstance(block, dict):
                            continue
                        if block.get("type") == "text":
                            parts.append(block.get("text") or "")
                        elif block.get("type") == "tool_use":
                            tools.append(block.get("name") or "tool")
                text = "\n".join(p for p in parts if p).strip()
                startup = role == "user" and "scripts/context.sh" in text and text.startswith("Run ")   # the agent's opening instruction
                hidden = role == "user" and (text.startswith(("<", "/", "Base directory for this skill"))
                                             or "<command-name>" in text)   # slash commands, skill bodies, system notes
                if text and not startup and not hidden:
                    out.append({"role": role, "text": text[:4000]})
                out += [{"role": "tool", "text": name} for name in tools]
    except (OSError, TypeError):
        pass
    return out[-limit:]


def watch(server):
    """Background chores: speak a reply here when no page is open (a page speaks it
    itself), and stop when the `jarvis` that started this server is gone."""
    last = (read_reply() or {}).get("id")
    while True:
        time.sleep(0.5)
        reply = read_reply()
        if reply and reply["id"] != last:
            last = reply["id"]
            if time.time() - run["polled"] > 10 and read_voice()["voice"]:
                say_aloud(reply["text"])
        if run["owner"] and not alive(run["owner"]):
            threading.Thread(target=server.shutdown, daemon=True).start()
            return


# ---------- speak ----------

class Voice:
    """One Kokoro process that stays loaded (scripts/tts.py --serve), so a sentence takes
    a fraction of a second instead of reloading the model for every reply."""
    PY = JARVIS_HOME / ".voice" / ".venv" / "bin" / "python"

    def __init__(self):
        self.proc, self.lock = None, threading.Lock()
        want = os.environ.get("JARVIS_VOICE", "")
        self.name = want if re.fullmatch(r"[a-z][fm]_\w+", want) else ("" if want else "bm_george")
        self.usable = bool(self.name) and self.PY.exists() and all(
            (JARVIS_HOME / ".voice" / f).is_file() for f in ("kokoro.onnx", "voices.bin"))

    def _start(self):
        self.proc = subprocess.Popen([str(self.PY), str(JARVIS_HOME / "scripts" / "tts.py"), "--serve"],
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                     text=True, bufsize=1)
        if not json.loads(self.proc.stdout.readline() or "{}").get("ready"):
            raise OSError("voice worker did not start")

    def warm(self):
        if self.usable:
            with self.lock:
                try:
                    self._start()
                except (OSError, ValueError):
                    self.usable = False

    def wav(self, text, path):
        if not self.usable:
            return False
        with self.lock:
            try:
                if not self.proc or self.proc.poll() is not None:
                    self._start()
                speed = read_voice()["voice_speed"]
                self.proc.stdin.write(json.dumps({"text": text, "out": path, "voice": self.name, "speed": speed}) + "\n")
                return bool(json.loads(self.proc.stdout.readline() or "{}").get("ok"))
            except (OSError, ValueError):
                self.proc = None
                return False

    def stop(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()


VOICE = Voice()


def synthesize(text):
    """Text to WAV bytes: the resident Kokoro voice, else scripts/speak.sh."""
    fd, wav = tempfile.mkstemp(prefix="jarvis-voice-", suffix=".wav")
    os.close(fd)
    try:
        if VOICE.wav(text, wav):
            audio = Path(wav).read_bytes()
            if audio:
                return 200, audio
        done = subprocess.run(["bash", str(JARVIS_HOME / "scripts" / "speak.sh"), "-o", wav],
                              input=text, text=True, capture_output=True, timeout=SPEAK_TIMEOUT)
        audio = Path(wav).read_bytes() if done.returncode == 0 else b""
    except (OSError, subprocess.TimeoutExpired):
        return 500, None
    finally:
        try:
            os.unlink(wav)
        except OSError:
            pass
    if audio:
        return 200, audio
    return (501 if done.returncode == 3 else 500), None


# ---------- http ----------

class Handler(BaseHTTPRequestHandler):
    server_version = "JarvisHUD"

    def log_message(self, *args):  # request lines carry the token; keep them out of logs
        pass

    def send_body(self, code, body, ctype, framed=False):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        if framed:   # the overlay page: framed by the HUD only, its own inline script, no network
            self.send_header("X-Frame-Options", "SAMEORIGIN")
            self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; "
                             "style-src 'unsafe-inline'; img-src data:; media-src data:; frame-ancestors 'self'")
        else:
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                             "connect-src 'self'; frame-src 'self'; frame-ancestors 'none'")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def send_json(self, code, obj):
        self.send_body(code, json.dumps(obj).encode("utf-8"), "application/json; charset=utf-8")

    def allowed(self):
        """Local Host, same-origin (or absent) Origin, and the run's token."""
        port = self.server.server_address[1]
        hosts = {"127.0.0.1:%d" % port, "localhost:%d" % port}
        if self.headers.get("Host") not in hosts:
            return False
        origin = self.headers.get("Origin")
        if origin is not None and origin not in {"http://" + h for h in hosts}:
            return False
        if self.headers.get("Sec-Fetch-Site", "none") not in ("none", "same-origin"):
            return False
        query = parse_qs(urlsplit(self.path).query)
        given = self.headers.get("X-Jarvis-Token") or (query.get("t") or [""])[0]
        return hmac.compare_digest(given.encode(), TOKEN.encode())

    def do_GET(self):
        if not self.allowed():
            return self.send_json(403, {"error": "forbidden"})
        path = urlsplit(self.path).path
        if path == "/api/state":
            run["polled"] = time.time()
            return self.send_json(200, read_state())
        if path in ("/api/inventory", "/api/item") and private():
            return self.send_json(200, {"private": True}) if path == "/api/inventory" else self.send_json(404, {"error": "hidden in private mode"})
        if path == "/api/inventory":   # read-only: what Jarvis manages, plus live session numbers
            out = inventory.listing()
            out["metrics"] = inventory.metrics(transcript_path())
            return self.send_json(200, out)
        if path == "/api/item":        # one enumerated item by id; never a path
            ident = (parse_qs(urlsplit(self.path).query).get("id") or [""])[0]
            found = inventory.item(ident) if len(ident) < 200 else None
            return self.send_json(200, found) if found else self.send_json(404, {"error": "not found"})
        if path == "/api/log":         # the conversation so far, as plain text (read-only)
            found = transcript_path()
            return self.send_json(200, {"log": conversation(found) if found else []})
        if path == "/me.js":           # optional personal extension: me/hud.js (gitignored)
            try:
                body = (ME / "hud.js").read_bytes()
            except OSError:
                body = b""
            return self.send_body(200, body, "text/javascript; charset=utf-8")
        if path == "/api/tick":        # cheap, polled often: what changed (overlay, reply, conversation)
            out = read_overlay()
            out["reply"] = (read_reply() or {}).get("id")
            found = transcript_path()
            try:
                st = os.stat(found) if found else None
                out["log"] = "%d:%d" % (st.st_size, st.st_mtime_ns) if st else None
            except OSError:
                out["log"] = None
            return self.send_json(200, out)
        if path == "/overlay":
            try:
                body = (ME / "overlay.html").read_bytes()
            except OSError:
                return self.send_json(404, {"error": "not found"})
            return self.send_body(200, body, "text/html; charset=utf-8", framed=True)
        if path in STATIC:
            name, ctype = STATIC[path]
            try:
                body = (UI / name).read_bytes()
            except OSError:
                return self.send_json(404, {"error": "not found"})
            if name == "index.html":
                body = body.replace(b"__TOKEN__", TOKEN.encode())
            return self.send_body(200, body, ctype)
        self.send_json(404, {"error": "not found"})

    def do_POST(self):
        if not self.allowed():
            return self.send_json(403, {"error": "forbidden"})
        path = urlsplit(self.path).path
        if path not in ("/api/speak", "/api/theme", "/api/voice", "/api/ask", "/api/stop", "/api/private"):
            return self.send_json(404, {"error": "not found"})
        if "application/json" not in self.headers.get("Content-Type", ""):
            return self.send_json(415, {"error": "send application/json"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= MAX_BODY:
                raise ValueError
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError
        except ValueError:
            return self.send_json(400, {"error": "expected a JSON object"})
        if path == "/api/voice":
            return self.send_json(*write_voice(body))
        if path == "/api/private":   # hidden mode: same me/private file the agent writes
            return self.send_json(*write_private(body))
        if path == "/api/stop":   # Esc in the session: interrupts what Jarvis is doing
            return self.send_json(*send_to_session({"key": "escape"}))
        if path == "/api/ask":
            text = body.get("text")
            if not isinstance(text, str) or not text.strip() or len(text) > 20000:
                return self.send_json(400, {"error": 'expected {"text": "..."}'})
            return self.send_json(*send_to_session({"text": text.strip()}))
        field = "theme" if path == "/api/theme" else "text"
        value = body.get(field)
        if not isinstance(value, str) or not value.strip():
            return self.send_json(400, {"error": 'expected {"%s": "..."}' % field})
        if path == "/api/theme":
            return self.send_json(*write_theme(value.strip().lower()))
        code, audio = synthesize(value.strip())
        if audio:
            return self.send_body(code, audio, "audio/wav")
        self.send_json(code, {"error": "no text-to-speech on this machine" if code == 501 else "speech failed"})


def code_stamp():
    """Changes whenever the server's code does, so `jarvis` can replace an outdated server."""
    return int(max(p.stat().st_mtime for p in UI.glob("*.py")))


def _stop(*_):
    raise KeyboardInterrupt


def main():
    parser = argparse.ArgumentParser(description="Serve the Jarvis visualizer for the Jarvis session in your terminal (started by `jarvis`).")
    parser.add_argument("--port", type=int, default=0, help="port to bind (default: any free port)")
    parser.add_argument("--no-open", action="store_true", help="do not open the browser")
    parser.add_argument("--cwd", default=os.getcwd(), help="folder the session runs in")
    parser.add_argument("--session-id", default=None, help="the session's id, to find its transcript")
    parser.add_argument("--owner", type=int, default=None, help="stop when this process (the jarvis launcher) exits")
    args = parser.parse_args()
    run["cwd"], run["session_id"], run["owner"] = os.path.realpath(args.cwd), args.session_id, args.owner

    ThreadingHTTPServer.daemon_threads = True
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError as err:
        sys.exit("Could not bind 127.0.0.1:%d: %s" % (args.port, err))
    url = "http://127.0.0.1:%d/?t=%s" % (server.server_address[1], TOKEN)

    info = ME / "ui.json"   # so `jarvis` can find this server (me/ is private)
    if ME.is_dir():
        write_json(info, {"pid": os.getpid(), "url": url, "code": code_stamp()})
    print("Jarvis visualizer: %s" % url, flush=True)
    print("Session: %s in %s" % (args.session_id or "?", run["cwd"]), flush=True)
    signal.signal(signal.SIGTERM, _stop)
    threading.Thread(target=watch, args=(server,), daemon=True).start()
    threading.Thread(target=VOICE.warm, daemon=True).start()
    if not args.no_open:
        threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        VOICE.stop()
        if read_json(info).get("pid") == os.getpid():
            try:
                os.remove(info)
            except OSError:
                pass
        print("\nJarvis visualizer stopped.", flush=True)


if __name__ == "__main__":
    main()
