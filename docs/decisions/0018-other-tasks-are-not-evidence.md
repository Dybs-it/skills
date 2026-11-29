---
decision: 0018
status: accepted
date: 2026-11-29
---

# 0018. Another task's folder is not this task's evidence

## Context

The gate decides only on committed evidence: `commit:` must name the last
commit that changed anything besides the task's own outputs (`gate.md`,
`pr.md`, `log.md`) and the board. With two tasks on one branch (the Dybs
app, work-2 and work-3), each task's gate commit touched only its own
folder, yet made the other task's gate stale. Regating that one made the
first stale again, without end. Jos decided to fix it (gap 18).

## Decision

- A change (committed or not) that touches only other tasks' folders
  `dybs/work/<other-task>/` and the board is not evidence for this task, so
  it never makes this gate stale.
- `<other-task>` is a folder directly under the same `dybs/work/` named by
  the rule in `quality.md`. Its name is compared with this task's without
  case or Unicode form, so this task's own folder is never taken for
  another one on a filesystem that ignores case.
- Everything else still counts: code, tests, this task's own inputs
  (`task.md`, `test-plan.md`, `review.md`), the context docs, any other file
  under `dybs/work/`, a folder there named against the rule, and a folder
  that holds a test this gate cites.
- The rule lives in `dybs-gate.mjs` (`otherTask`), for the uncommitted
  check, the evidence commit and the last comparison with the tree alike.
  `dybs-gate` and `dybs-pr` say it in their text; the router asks the
  script and has no copy.

## Consequences

- Tasks can share a branch and each keep a decided gate.
- A test kept inside another task's folder is only evidence for the gate
  that cites it; for other tasks that folder is still not evidence.
