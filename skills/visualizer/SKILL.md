---
name: visualizer
description: Launch the full-screen Jarvis visualizer UI in your browser. Use when the user types /visualizer or asks for the Jarvis UI/visualizer.
allowed-tools: Bash({{JARVIS_HOME}}/bin/jarvis*)
---

# Visualizer

A full-screen HUD for talking to Jarvis: the conversation and a talk box in the
middle, a reactive orb, the state page (On fire / Waiting on you / Do next),
connected agents, live session stats and a BROWSE drawer. Served only on this
machine (127.0.0.1) behind a random per-run token.

The page and `jarvis` in a terminal share one conversation (`me/session.json`),
one at a time: while it is open in a terminal, the page follows along and its
box waits.

## Launch

1. Run (starts the server if needed, opens the page, returns at once):
   ```sh
   {{JARVIS_HOME}}/bin/jarvis ui
   ```
2. Reply in one line, for example: "Visualizer is open. It continues your
   Jarvis conversation; this session here is separate."

## Notes

- `{{JARVIS_HOME}}/bin/jarvis stop` stops the server; it also stops by itself after 15 minutes with no page open.
- Messages from the page run as `claude -p --agent jarvis --resume <id>` in auto permission mode, on the user's normal Claude Code login.
- Voice: with VOICE ON, replies are read aloud (Kokoro if `scripts/voice-setup.sh` has run, else the system voice); the SPEED slider writes `me/voice-speed` (0.7 to 1.6).
- SPAN SCREENS (Ctrl+Shift+S, Chrome or Edge) spreads it over several monitors; Option+T or the `theme` skill changes the look.
