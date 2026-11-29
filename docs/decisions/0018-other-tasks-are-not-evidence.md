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
  Each other folder is excluded with a trailing `/`, so only the files
  beneath it are left out, never a regular file of the same name.
  `quality.md` states the rule; `dybs-gate`, `dybs-pr` and the router ask
  the script and work out no evidence commit by hand, since a hand-made
  exclusion list missed the cited-folder exception (Codex review, PR #8).

## Consequences

- Tasks can share a branch and each keep a decided gate.
- A test kept inside another task's folder is only evidence for the gate
  that cites it; for other tasks that folder is still not evidence.
