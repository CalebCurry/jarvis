# Jarvis

Jarvis is a small "chief of staff" agent for [Claude Code](https://claude.com/claude-code). It knows your projects and your current focus, hands real work to the skills and agents those projects already have, keeps a one-page state (on fire, waiting on you, next), and remembers your preferences and decisions. It is plain markdown and shell scripts; your personal files stay in a gitignored folder.

## Requirements

- macOS or Linux, with bash
- Claude Code recent enough for `--agent`, agent `initialPrompt` and agent hooks
- Access to Opus (the agent uses `model: opus`)
- python3 3.9 or newer, used by install to merge settings (without it, install prints the rules to add by hand)

## Setup

1. Clone the repo:
   ```sh
   git clone https://github.com/CalebCurry/jarvis && cd jarvis
   ```
2. Install:
   ```sh
   ./scripts/install.sh
   ```
3. Start Jarvis, from any folder:
   ```sh
   jarvis
   ```
   Claude Code starts in your terminal as usual, and the visualizer opens in your browser. The visualizer belongs to that session and stops when you quit (`/exit`). `jarvis --no-ui` skips the browser, `jarvis ui` reopens it, and `jarvis -p "..."` is a one-shot. Jarvis runs in auto permission mode unless you pass `--permission-mode`.
4. Answer about five questions: who you are, your goals, which project folders, how much autonomy, reply style.
5. Use it. Each session opens with a three-line brief (On fire / Waiting on you / Do next). Then say what you want: "fix the signup bug in the app", "brief me", "remember that releases go out on Tuesdays".

## Everyday use

- **Talk to Jarvis.** Replies are a sentence or two (change that in the setup interview); the work goes to a helper in the right project.
- **Skills**, usable in any Claude Code session:
  - `brief`: On fire / Waiting on you / Do next, and records status updates.
  - `memory`: "remember …", "recall …", "what did I say about …", "forget …".
  - `new-agent`: creates an agent inside a project (or just for Jarvis) and registers it.
  - `visualizer`: a full-screen page for talking to Jarvis (below).
  - `theme`: switches the visualizer's look.
- **From a normal session**, say "ask jarvis …". It then runs as a subagent: it answers and does small things, and for bigger work it returns a ready brief instead, since a subagent cannot start helpers of its own.
- **Permissions.** `jarvis` runs in auto mode by default, since background helpers can't answer prompts; pass `--permission-mode default` to be asked instead.

## Voice (optional)

```sh
./scripts/voice-setup.sh
```

This downloads a free, offline neural voice (Kokoro), about 250 MB including its Python environment, into `.voice/`. The default is the British `bm_george`; set `JARVIS_VOICE` to pick another (for example `bm_fable`, `bf_emma`). Without it, Jarvis falls back to your system voice. In a Jarvis session, say "voice on" or "voice off" to have replies read aloud, and "talk faster" / "talk slower" to change the speed (also a slider in the visualizer; stored in `me/voice-speed`, or set `JARVIS_VOICE_SPEED`).

## Visualizer

`jarvis` opens it automatically, and `jarvis ui` reopens it. It is a local page (127.0.0.1, per-run token) for the Jarvis session running in your terminal. It is not a separate chat: it is a window onto that session.

- **The conversation** in the middle is read from the session's transcript, so it shows what you type in either place.
- **The box** types into the terminal session, exactly as if you had typed it there. Press Enter to send. With AUTO on (the default), pasted or dictated text sends by itself, so a dictation device just works. STOP interrupts Jarvis (Esc).
- **Around it:** replies spoken aloud (VOICE), your state page, connected agents, live session stats, and BROWSE (skills, memories, agents, projects, playbooks).
- **Voice keys:** X stops the reply being spoken, V flips VOICE (while the talk box is empty). MUTE silences the page without changing the voice setting.
- **Hidden mode:** the HIDDEN button under the date switches private mode (`me/private`): the page masks personal details and Jarvis keeps replies generic.
- **Lifetime:** quit Claude in the terminal, or close the window, and the visualizer stops; the next `jarvis` starts fresh. Resume an older conversation with `jarvis --resume`.
- It runs on your Claude Code login; no API key is needed.
- Themes: `/theme` lists them (core, matrix, synthwave, hive, villain, halo); `/theme <name>` switches live. In the page, THEME opens the list (hover to preview, click to keep), and Option+T goes to the next one.
- The page can span multiple monitors (Chrome/Edge: the SPAN SCREENS button, which asks once for window-management permission).
- The mic button is optional. If you use it, Chrome and Edge send the audio to the browser vendor for speech recognition.

## Add your own connections

Everything Jarvis knows about your setup is in one file, `me/connections.json`. The setup interview fills it in; you can also edit it by hand:

```json
{
  "projects": [
    {"name": "App", "path": "~/code/app", "purpose": "the web app",
     "watch": ["failing tests"], "notes": "skills: release"}
  ],
  "agents": [
    {"name": "reviewer", "project": "App",
     "file": "/absolute/path/to/app/.claude/agents/reviewer.md",
     "model": "sonnet", "purpose": "reviews changes"}
  ]
}
```

The rule is **connect, don't copy**. Helpers use a project's agent and skill files, its CLAUDE.md or AGENTS.md, its files and your CLI credentials where they already are. A project's own MCP servers, settings and hooks apply only when you open that project directly in Claude Code.

## Updating

```sh
git pull && ./scripts/install.sh
```

Re-run install after every pull, and after moving the folder: the installed files contain the folder's path.

## What install changes

- `~/.claude/agents/jarvis.md`: the agent. Install will not overwrite a `jarvis.md` it did not create.
- `~/.claude/skills/{brief,memory,new-agent,visualizer,theme}/`: five skills, each marked with a `.jarvis` file. A skill folder of yours with the same name is skipped, never overwritten.
- `~/.claude/settings.json`: narrow allow rules, so Jarvis can start and keep its notes without prompts: read the Jarvis folder, run its context script, and edit its own files in `me/` (so setup answers, state and memories always save).
- `~/.local/bin/jarvis`: a link to `bin/jarvis` (skipped if something else has that name).
- Backups, made the first time only: `settings.json.jarvis.bak`, and `.bak` copies of installed files that differ.

## Privacy

Your files live in `me/` (profile, state, memory, connections, personal agents) and the voice in `.voice/`; both are gitignored. If you commit changes to this repo, the commits carry your git name and email.

## Uninstall

```sh
./scripts/install.sh --uninstall
```

Removes the agent, the marked skills, the allow rules and the `jarvis` link. It leaves `me/`, `.voice/` and any backups; delete them yourself to remove everything.

## Layout

```
bin/jarvis        the jarvis command
agent/jarvis.md   the agent (install fills in the folder path)
playbooks/        setup interview, delegation
skills/           brief, memory, new-agent, visualizer, theme
ui/               the visualizer page and its local server
templates/        starting copies of the me/ files
scripts/          install, context loader, settings merge, voice
me/               your data (gitignored, created by install)
```

A fan-made homage; not affiliated with or endorsed by Marvel or Disney.
