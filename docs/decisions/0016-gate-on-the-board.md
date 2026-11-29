---
decision: 0016
status: accepted
date: 2026-11-29
---

# 0016. The board carries the gate as its script decides it, and a merged task without its steps gets them afterwards

## Context

The Dybs app shows a task's gate (W15). It runs no project script
(decision 0011) and can only read what the gate step wrote in `gate.md`,
which goes stale as soon as code changes. The router already asks the
gate script for each task, but kept only the decision word.

Separately, a full-lane task was merged without its test plan, review and
gate (Dybs app, `work-2-task-front-to-back`). `dybs-done` rightly refused
to close it, but no skill said how to get there afterwards.

## Decision

- **Each board row has `gate`**: `null` without a `gate.md`; otherwise
  `computed` (false when the gate script is not installed), the script's
  `decision` (null when it gives none), `stale` (its reason, or null),
  `stats` (`p0`, `p1`, `overall` in percent, `items`) and its `fail`,
  `concerns` and `problems` lines. The board asks the script once per task
  and `next` uses the same answer. The field is added to version 1: a
  reader of version 1 that ignores it is unaffected.
- **A merged task without its steps gets them afterwards.** `dybs-done`
  sends it through the missing steps in order, starting with
  `dybs-test-plan`, whose new section "When the code is already built"
  says how: a scenario an existing test covers is `existing` (it ran and
  passed, but nobody saw it fail); the rest stay `planned`. The router
  sends `planned` to `dybs-build`, then `existing` to `dybs-tests`, which
  proves each by breaking the code and sets it `proven`, before the
  review; the gate does not count `existing` as evidence. The order is in
  the router, not only in the skill text. The task is done only when its
  gate holds for what was merged.

## Consequences

- The app can show the gate's current verdict and coverage, and say when
  it is stale, without running anything.
- Skipping the full lane is visible and recoverable, never silently
  forgiven.
