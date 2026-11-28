---
decision: 0015
status: accepted
date: 2026-11-28
---

# 0015. The router writes the board to a file the app reads

## Context

The Dybs app takes a task from its first step to its last (Jos, 2026-11-28:
"so that I can carry a task from front to back"). It must show what each
task needs next, and that answer is code in `dybs-route.mjs` (`next`). The
app runs none of a project's scripts (decision 0011), and a copy of the
rules in the app would drift from the script.

## Decision

- **`dybs-route.mjs status <dybs/work> --save`** writes the board to
  `dybs/work/.board.json`, and **every `log`** refreshes it. Every step
  already logs once at its end, so the file follows each step at no extra
  turn.
- **The shape is version 1:** `version`, `at` (ISO time) and `tasks`, one
  row per task folder as `status --json` prints it: `task`, `title`, `idea`,
  `status`, `lane`, `complexity`, `next` (the table's short form) and
  `step`, the whole answer of `next`: `{ kind: 'run', step, skill,
  escalate, model, effort }`, `{ kind: 'stop', reason, detail }` or
  `{ kind: 'done' }`.
- The file is written through a new file renamed over the old one, so a
  reader never sees half a board and a link at the name is replaced, not
  followed. A board that cannot be written never fails the log.
- **The app reads, never writes.** It shows the file's `at`, so a board
  older than a change made by hand is visible as such.

## Consequences

- The app shows the router's own answer, never a guess.
- A change to the shape is a new `version`, made in the skills and the app
  together.
- Without Node the board is not saved; the app then says it has no board
  yet and shows the tasks from their own files.
