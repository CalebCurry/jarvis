---
name: visualizer
description: Open the full-screen Jarvis visualizer UI in your browser. Use when the user types /visualizer or asks for the Jarvis UI/visualizer.
allowed-tools: Bash({{JARVIS_HOME}}/bin/jarvis ui)
---

# Visualizer

A full-screen HUD for the Jarvis session that `jarvis` runs in a terminal: the
conversation, a box that types into that session (pasted or dictated text sends
by itself), spoken replies, the state page, connected agents, live stats and a
BROWSE drawer. Local only (127.0.0.1) behind a per-run token. It belongs to that
terminal session and stops when the session ends.

Run:
```sh
{{JARVIS_HOME}}/bin/jarvis ui
```
It reopens the page if Jarvis is running, and otherwise prints that it is not.
Reply in one line: either "Visualizer reopened." or "Start Jarvis with `jarvis`
in a terminal; the visualizer opens with it." This session here is separate
from Jarvis's.
