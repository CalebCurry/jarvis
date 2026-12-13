---
name: brief
description: Quick status from the user's Jarvis state page, and updates to it. Use when the user says "brief me", "what's on fire", "what's next", "where are we", "what am I waiting on", or gives a status update to record ("status update: ...", "that's done", "now blocked on ...", "focus today is ...").
---

# Brief

The state page is `{{JARVIS_HOME}}/me/state.md`. Read that file and nothing
else: no project folders, no memory, no git. The page is the brief's only
source, which is what keeps this fast.

## Giving the brief

Reply with these three short lines:

- **On fire**: what is urgent or broken, or "nothing".
- **Waiting on you**: decisions or actions only the user can take, or "nothing".
- **Do next**: exactly one thing, the first line under Next.

Add nothing else, except one short line after them when the `Updated:` stamp
is more than a day old (no stamp: use the file's modification time) saying how
old the page is. Mention Running only if asked. If the file is missing, say so.

## Taking an update

When the user, or Jarvis, gives new status, rewrite the page straight away
without asking; it is a small local file meant to follow what they say.

- Rewrite the whole file from what is true now. Never append, and drop anything
  done or outdated: no history, no log.
- One page, about 40 lines, one line per item: what, which project, and for
  Running who is doing it.
- Set `Updated:` to the current local time (`date "+%Y-%m-%d %H:%M"`).
- Confirm in a few words, for example "Updated. Next: review the draft."

## Format

```markdown
# State
Updated: 2026-01-15 09:30

## Focus today
- Ship the signup fix
## On fire
- [App] Checkout failing for some users since this morning
## Waiting on you
- [Site] Pick a headline for the launch page
## Running
- [App] Fixing the signup bug (helper, bugfix skill)
## Next
- [App] Review the signup fix
- [Site] Draft the pricing section
```

Keep all five headings, with `- (nothing)` under an empty one. Order Next by
usefulness; its first line is the one thing to do next.
