---
name: memory
description: The user's long-term Jarvis memory - save, update, forget and look up preferences, facts, workflows and decisions. Use when the user says "remember ...", "remember that ...", "save this for later", "from now on ...", "recall ...", "what did I say about ...", "what do you remember about ...", "what did we decide about ...", "how do I usually ...", "forget ...", or corrects a saved memory. Also used by Jarvis when something will clearly matter in a later session.
---

# Memory

Memories are small markdown files in `{{JARVIS_HOME}}/me/memory/`, listed one
per line in `{{JARVIS_HOME}}/me/memory/index.md`. Create the folder and the
index if they do not exist. Get today's date from `date +%F`.

## Look up

1. Read the index and pick the lines whose title, hook or tags match.
2. Also search the files, since the index may not use the user's words:
   `grep -ril "<word>" {{JARVIS_HOME}}/me/memory/`. Try a synonym or two.
3. Open the matches (usually one to three) and answer in a sentence or two
   with the memory's name and `updated` date, for example: "You release on
   Tuesdays (Release schedule, 2026-01-15)."

If nothing matches, say so; never present a guess as remembered. If two
memories disagree, go with the newer one and offer to fix the other. If an old
memory decides something important, say how old it is.

## Save

1. Look for an existing memory on the topic (index, then grep). If one exists,
   edit it and set `updated` to today instead of adding a second file.
2. Otherwise write `{{JARVIS_HOME}}/me/memory/<short-kebab-name>.md`:

   ```markdown
   ---
   name: Weekly review
   created: 2026-01-15
   updated: 2026-01-15
   tags: [workflow, planning]
   ---
   Every Friday: collect open items from each project, list what shipped, pick
   three priorities for next week. Wanted as a five-line summary.
   ```

3. Add or fix its index line:
   `- [Weekly review](weekly-review.md) — Friday planning routine · workflow, planning · 2026-01-15`
4. Confirm in a few words, such as "Saved."

Write so it makes sense months later to someone who was not there: full names,
absolute paths, the reason behind a preference or decision. One subject per
file, usually under 20 lines. Tags: two to four lowercase words, including the
kind (`preference`, `fact`, `workflow` or `decision`) and the project when it
applies. The hook says when the memory matters. Never store passwords, keys or
other secrets. What is only true today belongs on the state page, not here.

## Update or forget

To correct, edit the file, set `updated` and fix its index line. To forget,
delete the file and its index line; a wrong memory is worse than none.
Keep the index under about 60 lines by merging related memories.
