#!/usr/bin/env python3
"""Run a command (claude) in this terminal exactly as usual, through a pseudo-terminal,
and accept text from the visualizer to type into it.

    wrap.py --info me/term.json -- claude --agent jarvis ...

Your keystrokes and its screen pass straight through; the window size follows this
terminal. The visualizer server sends {"text": ...} (type it and press Enter) or
{"key": "escape"} over a unix socket only this user can open. --info records
{pid, sock} so the server can find it. Exits with the command's exit status.
"""
import argparse
import fcntl
import json
import os
import pty
import select
import signal
import socket
import struct
import sys
import tempfile
import termios
import threading
import time
import tty

KEYS = {"escape": b"\x1b", "enter": b"\r"}


def copy_size(master):
    try:
        size = fcntl.ioctl(sys.stdin.fileno(), termios.TIOCGWINSZ, b"\0" * 8)
        fcntl.ioctl(master, termios.TIOCSWINSZ, size)
    except OSError:
        pass


def write_all(fd, data):
    while data:
        data = data[os.write(fd, data):]


def listen(path):
    try:
        os.unlink(path)
    except OSError:
        pass
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    mask = os.umask(0o177)
    try:
        server.bind(path)
    finally:
        os.umask(mask)
    server.listen(4)
    return server


def serve(server, master, lock):
    """Each connection sends one JSON line; the reply is one JSON line."""
    while True:
        try:
            conn, _ = server.accept()
        except OSError:
            return
        with conn:
            try:
                conn.settimeout(5)
                msg = json.loads(conn.makefile("rb").readline() or b"{}")
                with lock:
                    if isinstance(msg.get("text"), str) and msg["text"].strip():
                        # Type the text, then press Enter separately so it is not taken as part of a paste.
                        write_all(master, " ".join(msg["text"].split()).encode())
                        time.sleep(0.15)
                        write_all(master, b"\r")
                    elif msg.get("key") in KEYS:
                        write_all(master, KEYS[msg["key"]])
                    else:
                        raise ValueError("expected text or key")
                conn.sendall(b'{"ok": true}\n')
            except (OSError, ValueError) as err:
                try:
                    conn.sendall((json.dumps({"ok": False, "error": str(err)}) + "\n").encode())
                except OSError:
                    pass


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--info", required=True, help="JSON file to record {pid, sock} in")
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ["--"] else args.command
    if not command:
        parser.error("give the command to run after --")
    if not os.isatty(sys.stdin.fileno()):
        os.execvp(command[0], command)   # no terminal to share: just run it

    pid, master = pty.fork()
    if pid == 0:
        try:
            os.execvp(command[0], command)
        except OSError as err:
            sys.stderr.write("jarvis: could not start %s: %s\n" % (command[0], err))
            os._exit(127)

    copy_size(master)
    signal.signal(signal.SIGWINCH, lambda *_: copy_size(master))

    sock = os.path.join(os.path.dirname(os.path.abspath(args.info)), "term.sock")
    if len(sock.encode()) > 100:   # unix socket paths are short
        sock = os.path.join(tempfile.mkdtemp(prefix="jarvis-"), "term.sock")
    server = listen(sock)
    lock = threading.Lock()
    threading.Thread(target=serve, args=(server, master, lock), daemon=True).start()
    fd = os.open(args.info, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump({"pid": os.getpid(), "sock": sock}, f)

    saved = termios.tcgetattr(sys.stdin.fileno())
    tty.setraw(sys.stdin.fileno())
    try:
        while True:
            try:
                ready, _, _ = select.select([sys.stdin.fileno(), master], [], [])
            except InterruptedError:
                continue
            if master in ready:
                try:
                    data = os.read(master, 65536)
                except OSError:
                    data = b""
                if not data:
                    break
                write_all(sys.stdout.fileno(), data)
            if sys.stdin.fileno() in ready:
                data = os.read(sys.stdin.fileno(), 65536)
                if not data:
                    break
                with lock:
                    write_all(master, data)
    finally:
        termios.tcsetattr(sys.stdin.fileno(), termios.TCSAFLUSH, saved)
        server.close()
        for path in (sock, args.info):
            try:
                os.unlink(path)
            except OSError:
                pass
    _, status = os.waitpid(pid, 0)
    sys.exit(os.waitstatus_to_exitcode(status) if hasattr(os, "waitstatus_to_exitcode") else status >> 8)


if __name__ == "__main__":
    main()
