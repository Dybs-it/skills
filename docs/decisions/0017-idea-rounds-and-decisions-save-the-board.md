---
decision: 0017
status: accepted
date: 2026-11-29
---

# 0017. Idea grilling writes the round file; a recorded decision saves the board

## Context

Two more gaps found building the Dybs app's Work screens:

- The app shows the intake's question rounds from `dybs/.round.json`
  (decision 0012, which left rounds outside the intake for later). The
  Work canvas draws an idea's grilling the same way (W6), but `dybs-idea`
  asked its rounds only in the session.
- The board (`dybs/work/.board.json`, decision 0015) is saved by every
  step's `log`. A human's decision recorded in a task's files (a review
  finding, a waiver, a lane) is not a step, so the board kept saying the
  task waits on them.

## Decision

- **`dybs-idea` writes each grilling round to `dybs/.round.json`**, version
  1 as in decision 0012, with `stage: "Idea"` and `doc` the idea's slug,
  and reads the answers in the same forms (also from the app). With
  `checkins: none` nothing is asked and no round is written.
- **Whoever records a human's decision in a task's files runs
  `dybs-route.mjs status 'dybs/work' --save` right after** (`quality.md`,
  every quality skill). A human editing by hand can run it too, or press
  Save the board in the app.

## Consequences

- The app can show an idea's grilling with the round screen it already has.
- The board follows decisions as well as steps. A hand edit without a save
  still leaves it behind; the app shows when the board was saved.
