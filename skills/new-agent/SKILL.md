---
name: new-agent
description: Create a new Claude Code agent for any purpose, inside a project or for Jarvis itself. Use when the user says "new agent", "new_agent", "create an agent for ...", "make me an agent that ...", or "set up a subagent for ...".
---

# New agent

## 1. Decide where it lives

- **It serves one project** (its code, content or workflow): write it to
  `<project>/.claude/agents/<name>.md`. It then works when the user opens that
  project directly, with or without Jarvis.
- **It is only for Jarvis** (personal or cross-project): write it to
  `{{JARVIS_HOME}}/me/agents/<name>.md`. That folder is personal and not
  committed.

Projects are listed under `projects` in `{{JARVIS_HOME}}/me/connections.json`.
Do not put a project's agent in the Jarvis folder or copy an existing agent;
register the existing one instead (step 3). If the purpose or the project is unclear, ask
one short question, at most; otherwise proceed and state your assumptions.

## 2. Write the file

First read the project's `CLAUDE.md` or `AGENTS.md` and one existing agent in
`.claude/agents/`, and match their conventions, including the model they use;
with none to follow, use `opus`. If an agent with that purpose already exists,
improve it instead of adding another.

```markdown
---
name: release-notes
description: Drafts release notes from merged changes. Use when preparing a release or when asked what changed since the last version.
model: opus
---
You write release notes for this project. ...
```

- `name`: lowercase with hyphens, same as the file name.
- `description`: what it does and when to use it; this is how it gets picked.
- Body: the agent's role, how the job is done in this project (commands, paths,
  conventions), what done looks like, what to report. Plain, direct
  instructions with brief reasons.

## 3. Register it

Add an entry to the `agents` list in `{{JARVIS_HOME}}/me/connections.json`
(create the file as `{"projects": [], "agents": []}` if missing) and check it
is still valid JSON. For a Jarvis-only agent, `project` is `"jarvis"` and
`file` is under `{{JARVIS_HOME}}/me/agents/`:

```json
{"name": "release-notes", "project": "<a project name from the same file>",
 "file": "/abs/path/.claude/agents/release-notes.md",
 "model": "opus", "purpose": "one line", "notes": "optional"}
```

## 4. Report

One or two sentences: the file's path, what the agent is for, how to call it.
Leave committing the file in the project to the user unless told otherwise.
