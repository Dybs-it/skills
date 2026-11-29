# 2026-11-29 two tasks on one branch made each other's gate stale

A real-work run of this PR's gate change in the Dybs app
(Dybs-it/dybs-desktop-app, at `9f3468bc`, working tree clean, nothing
changed or committed there). Two tasks share its branch:
`work-2-task-front-to-back` and `work-3-review-and-gate`, both gated PASS.
After each gate, a commit in another task's folder followed: the work-2
`pr.md` commit (`f618a07d`), the work-3 gate commit (`f4c08690`) and a
work-4 `task.md` commit (`9f3468bc`). Each touches only
`dybs/work/<other-task>/` (and the board).

The installed script is 0.9.1 (identical to `origin/main`).

| Gate | `commit:` | 0.9.1 (installed) | this PR |
|---|---|---|---|
| work-2 | `584e0a82` | `STALE: ... the evidence is at 9f3468b` (work-4's task.md) | `Decision: PASS`, evidence `584e0a8` |
| work-3 | `f618a07d` | `STALE: ... the evidence is at 9f3468b` | `STALE: ... the evidence is at 2fad938` |

work-3's gate names `f618a07d`, the work-2 `pr.md` commit, because 0.9.1
counted that commit as evidence when the gate was written. This PR names
its own last change, review round 6 (`2fad938`), as the evidence.

To see the ping-pong end, in a scratch clone of the app (not the app):
set work-3's `commit:` to `2fad938` and commit that gate, as the gate step
would.

| After work-3's gate commit | 0.9.1 | this PR |
|---|---|---|
| work-2 | `STALE: ... the evidence is at 93a75f6` (work-3's gate commit) | `Decision: PASS` |
| work-3 | `STALE: ... the evidence is at 9f3468b` (work-4's task.md) | `Decision: PASS` |

With 0.9.1, regating work-3 makes work-2 stale, and regating work-2 would
make work-3 stale again. With this PR both hold.

## Verdict

The change does what it says on the branch that found it: a commit in
another task's folder no longer makes a gate stale, so two (here three)
tasks on one branch each keep a decided gate. work-3 must be regated once
at `2fad938` in the app, because its `commit:` was set under the old rule.
