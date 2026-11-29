# 2026-11-29 a plan that mentions `<!--` sent a finished task back to the test plan

A real-work run of this PR's router change in the Dybs app
(Dybs-it/dybs-desktop-app), on its task `work-3-review-and-gate`: the review
and gate pages, with a test plan of 40 scenarios, all proven, and review
round 1 written. The plan mentions `<!--` in a code span on one line and
`-->` in a code span about 150 lines later (both describe the decision
words the app makes inert).

| Router | `dybs-route.mjs next dybs/work/work-3-review-and-gate` | Why |
|---|---|---|
| 0.9.0 (installed) | `Next: dybs-test-plan` | `visible()` hid everything from the first `<!--` to the next `-->`, Scenarios included, so `scenarios()` counted 0 |
| this PR | `Next: dybs-review` | a comment starts only where `<!--` begins a line, so the Scenarios are read; the plan's template comments are still hidden |

The same run on `work-2-task-front-to-back` (no marker in its files): both
routers give `Next: dybs-review`, so nothing else moved.

The Dybs app's own reader of review.md and task.md (`lib/dybs-work.js`)
had the same bug and follows the same rule now (app commit 37080089).

## Verdict

The change does what it says on the task that found it: the finished plan
counts again and the loop goes on to review. Codex's case (a fence marker
inside a comment) is handled by the single pass and has its own test.
