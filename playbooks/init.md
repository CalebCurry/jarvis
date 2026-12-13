# Init interview

Goal: in a few minutes, learn enough to be useful, then write the user's
personal files. `JARVIS_HOME` below means the Jarvis folder (the parent of this
`playbooks/` folder); all personal files are in `JARVIS_HOME/me/`.

## Before you start

- If `JARVIS_HOME/me/` is missing, run `bash JARVIS_HOME/scripts/install.sh`
  first. It creates the folder from templates and never overwrites files.
- Read `JARVIS_HOME/me/profile.md` and `JARVIS_HOME/me/connections.json`. If the
  profile no longer has the line `<!-- jarvis:uninitialized -->`, setup was done
  before: ask whether to update specific parts or redo it all, and keep what is
  still right.
- Tell the user in one sentence what is coming: about five short questions.

## The questions

Ask one at a time, a sentence or two each. Accept short answers and "skip",
and do not re-ask what an earlier answer already covered.

1. **Who.** What should I call you, and what do you do?
2. **Work and goals.** What are you working on right now, and what do you want
   to get done over the next few weeks?
3. **Projects.** Which folders should I oversee? Ask for paths and a line on
   what each is for (for example "the app repo", "my writing folder").
   After checking them (below), list the agents you found in one short message
   and ask which to connect.
4. **Autonomy.** How much should I do without asking? Offer the two usual
   choices: the default (act freely on local files; ask before publishing,
   sending, deploying, pushing, payments or deleting data) or full autonomy.
   Record any exceptions they name in their own words.
5. **Style.** Replies are one or two sentences by default. Anything to change:
   tone, language, when they want more detail, how they like to be briefed?

## Checking the projects (after question 3)

For each folder the user names:

- Expand `~` and confirm the folder exists (`ls -d`). If it does not, say which
  one and ask for the right path; never record a path you have not verified.
- Skim `CLAUDE.md` and `AGENTS.md` at its root if present, enough to write a
  one-line purpose and to notice anything worth watching.
- List what it offers: `.claude/skills/*/SKILL.md`, `.claude/agents/*.md` and
  `.agents/`. Read only names, descriptions and, for agents, the `model:` line.

## Write the files

Write these once the questions are answered. Do not print them back in full.

**`JARVIS_HOME/me/profile.md`** — remove the `<!-- jarvis:uninitialized -->`
line and the template's placeholder text. Keep its headings (such as Goals,
Preferences and Autonomy). Write short bullets in the user's own terms; the
style answer goes under Preferences, which overrides the default reply length.
The Autonomy section should read as a rule a stranger could follow, because it
is copied into every helper's brief.

**`JARVIS_HOME/me/connections.json`** — the one registry: an entry under
`projects` per verified folder, and an entry under `agents` per agent the user
chose to connect. Record where an agent is; never copy its file.

```json
{"projects": [
  {"name": "App", "path": "~/code/app", "purpose": "one line",
   "watch": ["what to keep an eye on"],
   "notes": "skills: release, triage"}
],
 "agents": [
  {"name": "reviewer", "project": "App",
   "file": "/abs/path/app/.claude/agents/reviewer.md",
   "model": "sonnet", "purpose": "one line", "notes": "optional"}
]}
```

Put the skill names you found in a project's `notes`, so later delegation
starts from a hint. `watch` comes from what the user said matters; leave it
empty rather than inventing items. An agent's `project` is a project `name`
(or `jarvis` for a Jarvis-only agent in `me/agents/`), `file` is absolute, and `model` comes from the agent's frontmatter (`opus` if
it names none). Check that the file is valid JSON after writing.

**`JARVIS_HOME/me/state.md`** — a first state page in the `brief` skill's
format: `Updated:` stamp, Focus today from answer 2, On fire and Waiting on you
only if they came up, nothing Running, Next with two or three concrete steps.

**Memories** — only if something clearly useful and lasting came up that does
not belong in the profile, such as a recurring workflow or a firm decision.
Use the `memory` skill (frontmatter `name`, `created`, `updated`, `tags`, plus
an index line). Zero memories is a fine result.

## Finish

- Run `bash JARVIS_HOME/scripts/context.sh` and check that it no longer reports
  "not initialized" and that the projects and connections show up.
- If the user chose full autonomy, mention once that permission prompts follow
  their normal Claude Code permission mode; for hands-off use they can start
  Jarvis with `claude --agent jarvis --permission-mode auto`.
- Close in two sentences: what you now know, and one suggested first step.
