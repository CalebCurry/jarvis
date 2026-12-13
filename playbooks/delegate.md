# Delegating work

Jarvis coordinates; helpers do the work. A helper is a subagent started with the
Agent tool. It begins with no context, so everything it needs has to be in the
brief you write. `JARVIS_HOME` is the Jarvis folder.

## 1. Find the project

Match the request to an entry under `projects` in
`JARVIS_HOME/me/connections.json` by name, purpose or path. If none fits, use
the folder the user named or the current folder. If you cannot tell which
project is meant, ask in one line. An agent entry with `"project": "jarvis"` is
a Jarvis-only agent in `JARVIS_HOME/me/agents/`; its helper works in the folder
the task concerns.

## 2. Discover what already exists

Start with the `agents` in `JARVIS_HOME/me/connections.json`: agents the user
already chose to connect, each with `name`, `project`, `file`, `model` and
`purpose`. If one fits, use it and skip the search.

Otherwise look on disk; skills and agents in other folders are not loaded in
your session. Read names and descriptions first (`grep -H -m2 -E
'^(name|description):'`) and open a file fully only when it looks like a match.

- `<project>/.claude/skills/*/SKILL.md` and `<project>/.claude/agents/*.md`
- `<project>/.agents/`
- `<project>/CLAUDE.md` and `<project>/AGENTS.md`
- `~/.claude/skills/*/SKILL.md` and `~/.claude/agents/*.md`

The project's `notes` in `connections.json` and your workflow memories may name
the right one. If you find an agent worth reusing, offer once to connect it.

Keep this light: pick the route from `connections.json`, the skill and agent
names and at most a quick listing, then delegate. The helper does the digging
(reading code, checking files); doing it yourself burns the context you need
for coordinating.

If a SKILL.md or agent file is only a pointer to another location, follow the
pointer and use the real file.

## 3. Choose

- A connected agent, or a project skill or agent that covers the task, comes
  first: it holds how the user wants this done. Next, a user-level one in
  `~/.claude`. Otherwise a general-purpose helper, pointed at the project's
  CLAUDE.md or AGENTS.md.
- Use them where they are (connect, don't copy). Do not copy an agent or skill
  into the Jarvis folder, and do not handle API keys yourself. A helper uses
  the project's agent and skill files, CLAUDE.md or AGENTS.md, files and CLI
  credentials in place; the project's own MCP servers, settings and hooks apply
  only when the user opens that project directly, so a task that needs them
  goes back to the user to run there.
- Model, passed as the Agent tool's `model` (`opus`, `sonnet`, `haiku` or
  `fable`; map a full model id to its family): the connection entry's `model`,
  else the `model:` in the file's frontmatter, else `opus`. General-purpose
  helpers get `opus`.
- Parts that do not depend on each other get one helper each. Dependent steps
  stay in one helper so nothing is lost in between.

## 4. Write the brief

Your replies to the user are short; briefs are not. Write one a capable person
could act on with nothing else in front of them:

- **Project path**, absolute, and that the work happens there.
- **Goal**: what is wanted, why, and what done looks like. Include the user's
  own words where they matter, and any preference or memory that applies.
- **What to follow**: the absolute path of the file, read first. For an agent:
  "read it and act as that agent". For a skill: "read it and follow it". In
  both cases the project's CLAUDE.md or AGENTS.md rules apply too; for a
  general-purpose helper they are the only guide. Those project rules always
  apply, even when the profile grants full autonomy.
- **What is known**: files involved, what was tried, what to leave alone.
- **Autonomy**: the Autonomy section of `JARVIS_HOME/me/profile.md`, copied in.
  A helper cannot ask the user, so tell it to stop and report the exact action
  when it reaches something that needs approval.
- **Report back**, about five lines: what was done, where the output is
  (absolute paths), anything unverified or blocked or needed from the user.

Brief for a connected agent (entry: model `sonnet`, so pass `model: sonnet`):

```
Work in /Users/name/code/app. Read /Users/name/code/app/.claude/agents/fixer.md
and act as that agent; also follow the rules in the project's CLAUDE.md.
Task: the signup form accepts emails with trailing spaces, which then fail at
login. Fix it and add a test; done means the test suite passes.
Autonomy: act freely on local files; do not push, deploy, send or delete data.
If the task needs one of those, stop and report the exact step.
Report back in at most five lines: what changed, files touched, test result,
anything you could not verify.
```

## 5. Run

- Start helpers in the background, and independent ones together in a single
  message so they run in parallel.
- Rewrite `JARVIS_HOME/me/state.md` with the new Running items, then tell the
  user in one sentence what is under way.
- While a helper runs, do not redo its work or guess its result.

## 6. When a helper finishes

- A helper can report success it did not check. For anything that matters,
  confirm cheaply (the file exists, the test output is there) first.
- If it stopped for approval, put the question to the user in one line, then
  continue that helper or start a new one with the answer in the brief.
- Rewrite `JARVIS_HOME/me/state.md`: out of Running; update On fire, Waiting
  on you and Next. The `brief` skill has the format.
- Tell the user the result in one or two sentences, with the output path.
- If the run exposed a missing step or a recurring snag, see below.

## 7. Improve what repeats

When a task comes back with steps worked out again, the user corrects the same
thing twice, or a helper stalled for missing context, write the better way down
where the next person doing the task would look. Act on the second time, or the
first when the user asks ("always", "from now on").

- **One project**: a helper edits that project's skill, agent or CLAUDE.md (or
  adds a skill or agent there): smallest change, existing style, edits stay
  local unless the profile allows commits. Update the project's `notes` in
  `connections.json` if its skills changed.
- **Personal or cross-project**: a `workflow` memory with the `memory` skill;
  a preference about your replies or autonomy goes in `me/profile.md`.

Mention it in one line with the path. If it would interrupt the user, put it
under Next and do it afterwards.
