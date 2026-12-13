---
name: theme
description: Switch or list Jarvis visualizer themes (core, matrix, synthwave, hive, villain, halo). Use for /theme or 'change the theme to …'.
---

# Theme

The visualizer's theme is one word in `{{JARVIS_HOME}}/me/theme`. A missing
file means `core`. An open visualizer picks up a change within about five
seconds; nothing needs restarting.

| Theme | Vibe |
| --- | --- |
| `core` | cool cyan hologram |
| `matrix` | green digital rain |
| `synthwave` | neon retro sunset |
| `hive` | busy agent swarm |
| `villain` | ominous red menace |
| `halo` | calm golden light |

## With no argument

Read `{{JARVIS_HOME}}/me/theme` and list the six themes with their vibe, one
per line, marking the current one.

## With a theme name

1. Match the name against the table, ignoring case. If it is not one of the
   six, say so and list the valid names; change nothing.
2. Write just the name (lower case, one line) to `{{JARVIS_HOME}}/me/theme`.
3. Confirm in one line, for example: "Theme set to synthwave: neon retro
   sunset."

"Next theme" or "surprise me" means the one after the current in the table
order, or any other than the current.
