#!/usr/bin/env python3
"""Jarvis visualizer: a localhost-only HUD for your Jarvis conversation.

One conversation, two ways in. Messages typed here run through Claude Code
(`claude -p --agent jarvis --resume <id>`, your normal login, no API key); `jarvis`
in a terminal opens the same conversation in interactive Claude Code. Whichever you
used last has the full history: me/session.json points at the current conversation.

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
IDLE_EXIT = float(os.environ.get("JARVIS_IDLE_EXIT") or 900)   # seconds with no page open and nothing running before the server stops
ASK_TIMEOUT = 30 * 60
SPEED_RANGE = (0.7, 1.6)
SPEAK_TIMEOUT = 60
MAX_BODY = 64 * 1024
PROJECT_FIELDS = ("name", "path", "purpose")
AGENT_FIELDS = ("name", "project", "purpose", "model")
THEMES = ("core", "matrix", "synthwave", "hive", "villain", "halo")  # keep in step with ui/themes.js

run = {"mode": "auto", "cwd": os.getcwd(), "ask": None, "asking": False, "polled": 0.0, "speaker": None,
       "started": time.time()}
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


def read_state():
    projects, agents = read_connections()
    out = {"updated": None, "sections": {}, "raw": "", "projects": projects,
           "agents": agents, "stale": True, "missing": False, "age_seconds": None,
           "permission_mode": run["mode"], "theme": read_theme(), "themes": list(THEMES)}
    out.update(read_voice())
    out.update(asking=run["asking"], terminal=terminal_open(), reply=read_reply(),
               conversation=bool(read_session().get("session_id")))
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


def read_session():
    """me/session.json: the current conversation {session_id, cwd, transcript_path}."""
    return read_json(ME / "session.json")


def read_reply():
    """me/reply.json: the last reply from a terminal session (written by the Stop hook)."""
    data = read_json(ME / "reply.json")
    return {"id": data.get("id"), "text": str(data.get("text") or "")[:4000]} if data.get("id") else None


def alive(pid):
    try:
        os.kill(int(pid), 0)
        return True
    except (OSError, ValueError, TypeError):
        return False


def terminal_open():
    """True while `jarvis` has the conversation open in a terminal (me/terminal.json)."""
    return alive(read_json(ME / "terminal.json").get("pid"))


def conversation_dir(sess):
    cwd = sess.get("cwd")
    return cwd if isinstance(cwd, str) and os.path.isdir(cwd) else run["cwd"]


def transcript_path(sess=None):
    sess = read_session() if sess is None else sess
    path = sess.get("transcript_path")
    if isinstance(path, str) and os.path.isfile(path):
        return path
    sid = sess.get("session_id")
    if not isinstance(sid, str) or not re.fullmatch(r"[A-Za-z0-9-]{8,64}", sid):
        return None
    folder = Path.home() / ".claude" / "projects" / re.sub(r"[^A-Za-z0-9]", "-", os.path.realpath(conversation_dir(sess)))
    path = folder / (sid + ".jsonl")
    return str(path) if path.is_file() else None


def child_env():
    env = {k: v for k, v in os.environ.items() if k not in ("CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT")}
    env["JARVIS_NO_VOICE_HOOK"] = "1"   # the page speaks this reply; the hook only records the conversation
    return env


def run_claude(text, sess):
    """One turn: claude -p in the conversation's folder, resuming it when there is one."""
    argv = ["claude", "-p", "--agent", "jarvis", "--permission-mode", run["mode"], "--output-format", "json"]
    sid = sess.get("session_id")
    if sid:
        argv += ["--resume", sid]
    proc = subprocess.Popen(argv, cwd=conversation_dir(sess), env=child_env(), stdin=subprocess.PIPE,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    run["ask"] = proc
    try:
        out, err = proc.communicate(text, timeout=ASK_TIMEOUT)
    except subprocess.TimeoutExpired:
        proc.kill()
        out, err = proc.communicate()
        return None, "Jarvis took longer than %d minutes and was stopped." % (ASK_TIMEOUT // 60)
    finally:
        run["ask"] = None
    if proc.returncode < 0:
        return None, "Stopped."
    try:
        result = json.loads(out.strip().splitlines()[-1])
    except (ValueError, IndexError):
        return None, (err.strip() or out.strip() or "claude exited with code %d" % proc.returncode)[-400:]
    return result, None


def ask(text):
    """Send one message to the shared conversation; returns (status, body)."""
    if terminal_open():
        return 409, {"error": "Jarvis is open in your terminal. Type there, or quit it to talk here."}
    with run_lock:
        if run["asking"]:
            return 409, {"error": "Jarvis is still working on the last message."}
        run["asking"] = True
    try:
        sess = read_session()
        result, error = run_claude(text, sess)
        if result and result.get("is_error") and sess.get("session_id") and "conversation" in str(result.get("result", "")).lower():
            sess = {}                                       # the old conversation is gone: start a new one
            result, error = run_claude(text, sess)
        if error:
            return 502, {"error": error}
        sid = result.get("session_id")
        if sid:
            keep = {"session_id": sid, "cwd": conversation_dir(sess), "updated": int(time.time())}
            if sid == sess.get("session_id") and sess.get("transcript_path"):
                keep["transcript_path"] = sess["transcript_path"]
            write_json(ME / "session.json", keep)
        reply = str(result.get("result") or "").strip()
        if result.get("is_error"):
            return 502, {"error": reply or "Jarvis hit an error."}
        return 200, {"reply": reply or "(no reply)", "session_id": sid}
    finally:
        run["asking"] = False


def cancel():
    proc = run["ask"]
    if proc and proc.poll() is None:
        proc.terminate()
        return 200, {"stopped": True}
    return 200, {"stopped": False}


def new_conversation():
    if run["asking"] or terminal_open():
        return 409, {"error": "Finish or stop the current message first."}
    try:
        os.remove(ME / "session.json")
    except OSError:
        pass
    return 200, {"conversation": False}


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
                if text and not (text.startswith("<") and role == "user"):   # skip command wrappers, system notes
                    out.append({"role": role, "text": text[:4000]})
                out += [{"role": "tool", "text": name} for name in tools]
    except (OSError, TypeError):
        pass
    return out[-limit:]


def watch(server):
    """Background chores: speak a terminal reply here when no page is open (a page
    speaks it itself), and stop the server after a long while with no page open."""
    last = (read_reply() or {}).get("id")
    while True:
        time.sleep(0.5)
        reply = read_reply()
        if reply and reply["id"] != last:
            last = reply["id"]
            if time.time() - run["polled"] > 10 and read_voice()["voice"]:
                say_aloud(reply["text"])
        quiet = time.time() - max(run["polled"], run["started"])
        if quiet > IDLE_EXIT and not run["asking"] and not terminal_open():
            threading.Thread(target=server.shutdown, daemon=True).start()
            return


# ---------- speak ----------

def synthesize(text):
    """Text to WAV bytes with scripts/speak.sh (offline system voice)."""
    fd, wav = tempfile.mkstemp(prefix="jarvis-voice-", suffix=".wav")
    os.close(fd)
    try:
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

    def send_body(self, code, body, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "connect-src 'self'; frame-ancestors 'none'")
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
        if path not in ("/api/speak", "/api/theme", "/api/voice", "/api/ask", "/api/cancel", "/api/new"):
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
        if path == "/api/cancel":
            return self.send_json(*cancel())
        if path == "/api/new":
            return self.send_json(*new_conversation())
        if path == "/api/ask":
            text = body.get("text")
            if not isinstance(text, str) or not text.strip() or len(text) > 20000:
                return self.send_json(400, {"error": 'expected {"text": "..."}'})
            return self.send_json(*ask(text.strip()))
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


def _stop(*_):
    raise KeyboardInterrupt


def main():
    parser = argparse.ArgumentParser(description="Serve the Jarvis visualizer (your Jarvis conversation in the browser).")
    parser.add_argument("--port", type=int, default=0, help="port to bind (default: any free port)")
    parser.add_argument("--no-open", action="store_true", help="do not open the browser")
    parser.add_argument("--cwd", default=os.getcwd(), help="folder a new conversation starts in (default: the current one)")
    parser.add_argument("--permission-mode", default=os.environ.get("JARVIS_PERMISSION_MODE") or "auto", metavar="MODE",
                        help="permission mode for messages sent from the page (default: auto)")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z]+", args.permission_mode):
        parser.error("--permission-mode takes a mode name such as auto")
    run["mode"], run["cwd"] = args.permission_mode, os.path.realpath(args.cwd)

    ThreadingHTTPServer.daemon_threads = True
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError as err:
        sys.exit("Could not bind 127.0.0.1:%d: %s" % (args.port, err))
    url = "http://127.0.0.1:%d/?t=%s" % (server.server_address[1], TOKEN)

    info = ME / "ui.json"   # so `jarvis` can find this server (me/ is private)
    if ME.is_dir():
        write_json(info, {"pid": os.getpid(), "url": url})
    print("Jarvis visualizer: %s" % url, flush=True)
    print("Messages from the page run in %s mode. Press Ctrl-C to stop." % args.permission_mode, flush=True)
    signal.signal(signal.SIGTERM, _stop)
    threading.Thread(target=watch, args=(server,), daemon=True).start()
    if not args.no_open:
        threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        cancel()
        server.server_close()
        if read_json(info).get("pid") == os.getpid():
            try:
                os.remove(info)
            except OSError:
                pass
        print("\nJarvis visualizer stopped.", flush=True)


if __name__ == "__main__":
    main()
