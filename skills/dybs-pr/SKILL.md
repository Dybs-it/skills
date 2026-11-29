---
name: dybs-pr
description: Write a pull request description a reviewer can take in at a glance - a visual summary of what changed, before-and-after evidence that it works, the gate result, and the merge danger (one-way or two-way door, blast radius). Writes dybs/work/<task>/pr.md and uses it as the PR body. Use when the user says "write the PR", "PR description", "open a PR", "dybs pr".
---

# dybs-pr

Lead persona: **Noor** (product lead, see `dybs/team.md` when it exists).
`quality.md` in this skill's folder explains the gate and what counts as
proof.

Parts are adapted from MIT-licensed work by Matt Pocock and BMad Code, LLC;
their copyright notices are in the header of `quality.md` in this folder.

**Reads:** the diff, `dybs/work/<task>/` (task, test plan, review, gate)
when present, and `dybs/context/domain.md` for the project's words.
**Writes:** `dybs/work/<task>/pr.md` from `template.md`, and the PR body
from it when the human asks to open or update the PR.

Keep it short. No preamble, no restating the diff line by line. Use the
glossary's terms.

## Summary

One or two sentences on what changes for the user or the system, with the
requirement ids (`R3`, `D2`). Then **one** small picture of the change,
whichever shows it fastest:

- a short call tree or pseudocode for logic and control flow
- a shallow file tree for a refactor or new files
- a component tree for a UI change
- a small Mermaid diagram for how parts talk to each other
- a `diff`-style sketch of that tree when the point is what changed in an
  existing shape

Only the parts that matter to the reviewer. Never paste real code the
reviewer will see in the diff anyway.

## Evidence

Before and after, as concrete as the environment allows:

- a screenshot pair for a visible change (best)
- the test that failed before and passes now, or command output (good)
- the gate decision with its coverage numbers: run the gate script on
  `gate.md` again now and quote what it prints. Only the script decides
  whether the gate is fresh. In a git repository it reports `STALE` itself
  (exit 3) when the evidence is not the committed state `commit:` names:
  code, tests or a gate input changed since or left uncommitted, or
  `commit: uncommitted`. When it is fresh it prints the decision and
  `evidence: commit <id>`. Never work freshness out by hand with `git log`
  or `git status`: which changes are evidence is the rule in `quality.md`
  (this task's outputs, the board and other tasks' folders are not, but a
  folder that holds a test this gate cites is), and a hand-made check can
  disagree with the script. On `STALE`, say so and suggest running
  `dybs-gate` again rather than quoting the old decision. A changed
  `review.md`, `test-plan.md`, `task.md` or context doc is a gate input:
  re-running the script only recounts the tables already in `gate.md`, it
  does not rebuild them from those inputs

Say plainly what was **not** verified.

## Merge danger

- **Door:** one-way (hard to undo: data migrations, deleted data, public
  API or contract changes, anything sent to users) or two-way (a revert
  undoes it).
- **Blast radius:** one word, then what could break and for whom: other
  parts of the system, consumers of an API, mobile layouts, existing data.

## Check in

Show the human the PR text before opening or updating the PR. Opening a PR
is outward-facing: do it only on their word, or where
`dybs/context/working.md` says under **Pull requests** that an agent may
open one, and then exactly as it says (a draft, when it says a draft). With
`pull-requests: none` there, write no PR text: say so and stop.

Last, log the run (see "Model, effort and the run log" in `quality.md`).

## If something is not installed

These skills install one by one (`npx skills add Dybs-it/skills --skill <name>`),
so do not assume the others are present.

- **No `dybs/context/`:** work without it. Say in the check-in which context
  was missing (requirements, domain rules, architecture boundaries, UX
  rules), because findings that depend on it could not be made.
- **No test plan** in `dybs/work/<task>/`: a task in the fast lane has none
  by design (see "Lanes" in `quality.md`). Otherwise `dybs-test-plan` writes it (when
  you are `dybs-test-plan`, that is your job now). Any other quality skill
  suggests `dybs-test-plan`; if it is not installed, agree the acceptance
  criteria, risks and seams with the human in one round and write them to
  `dybs/work/<task>/test-plan.md`, using the sections `quality.md` describes.
  With `checkins: none` in `dybs/project.md`, ask nothing: take the criteria
  and risks from the task and its context, use the existing seams only, and
  say so in the plan.
- **No gate script, or no Node:** the gate is not decided. Write
  `Decision: not computed (no gate script)`, list what looks blocking against
  the rules in `quality.md`, and say it must be computed before merging. It
  never counts as PASS.
- **No routing script** (`dybs-task/scripts/dybs-route.mjs`), or no Node: skip
  the run log and say so. Take the next step from the order in `quality.md`,
  and stay on the model you are.
- **No `dybs/team.md`:** work without a persona; the rules here still apply.
