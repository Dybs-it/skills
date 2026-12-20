# Field run: Worth adding on Dybs-it/skills (2026-12-20)

Combination: existing code, engineering mode, quick, `checkins: none`
(unattended, mode given). The project: a copy of this repository at the
commit that adds `## Worth adding` to dybs-prd, dybs-architecture and
dybs-working, so every tip could be checked against the code.

## What ran

- project.md with `mode: engineering`, `quick: prd`, `checkins: none` and
  `skip: map, sketch, decide, scope, domain, ux, ui`.
- prd, architecture and working from their templates, each line taken from
  README.md, AGENTS.md, package.json, the CI workflow or docs/ROADMAP.md
  tagged `*(read: <file>)*`, the rest `*(assumption)*`. Each ends with
  `## Worth adding`.
- The validator: all kept docs passed on the first run, no advice errors.
  Next step `check`.
- One tip answered: the operating systems tip in architecture.md. The
  answer went under Quality bars as `*(assumption)*`, the tip came out, and
  the validator passed again with two tips left.
- A second pass found decision 0015 already says a change to the board's
  shape is a new `version`. The JSON tip was narrowed to the saved
  validation, which 0011 leaves open. The skill lists ADR docs to read for
  existing code; the first draft skipped them.

## Checks

| Check | Result |
|---|---|
| Questions | none (checkins: none), as set |
| Depth respected | all quick |
| Validator | all kept docs pass; no advice errors in the real docs |
| Accuracy | 1 false claim found and fixed: "Dybs desktop app" in prd, the files say "the Dybs app" |
| Assumptions marked | yes: users beyond the maintainer, the PR policy, agents and runtime, the answered tip |
| Tips grounded (7 of 7) | all name a real gap in the files read; 1 was half answered by a decision record and was narrowed |
| No score | yes: no `%`, no grade |
| Answered tip taken out | yes, and the answer is in Quality bars |

Lines taken from a file: prd 10 of 12, architecture 14 of 15, working 8 of 14.

## Tips, verbatim

prd.md:

- **Who the users are beyond the maintainer** No file names a user group or how many people use it. Is the target solo developers, teams, or agencies running client work?
- **A measure of success outside field runs** The only measure is the field test per phase. Would installs, accepted docs per project, or merged tasks tell you it works?

architecture.md (before the answer):

- **Model routing outside Claude Code** The route table names only Claude models, while the README says the skills install into 18+ agents. What should `route` give on Codex or Cursor?
- **Operating systems** CI runs only on ubuntu-24.04, yet `src/update.mjs` has Windows fallbacks. Is macOS or Windows supported, and how is that checked?
- **Compatibility of the saved validation** Decision 0015 says a change to the board's shape is a new `version`; decision 0011 says nothing like it for `dybs/.validation.json`. Does the same rule hold there?

working.md:

- **Who merges, and is review required** No file says whether a pull request needs a review before merging. Is the maintainer the only one who merges?
- **How a release is cut** `package.json` and `plugin.json` both say 0.11.0, and there is no release workflow. Who bumps the version, and when does the CLI go to npm?

The routing and release tips were the most useful: both point at a claim
in the README the code does not back yet. The two prd tips are real but
close to generic.

## The advice rule, probed

Edge cases run against `validateDoc` with a scratch architecture.md:

- A second `## Worth adding` section is not checked. One holding
  `80% done` and four tips passed. Looks like a bug: a score slips past.
- An empty section (the heading, nothing under it) passes. The skill says
  tips or `None.`.
- `7/10 complete` passes: only `%` is caught.
- A `%` inside a code span is refused (`c8 --lines 80%`).
- The section is not required to be last.
- A `###` heading inside the section is reported as a malformed tip.

## Not covered

An attended run, where a person answers tips in the interview, and the
Dybs app showing the tips from `advice` in the saved validation.

## Validator gaps the run found, fixed in the same pull request

Run directly against `validateDoc`: a second `## Worth adding` went
unchecked, an empty section passed, "7/10 complete" passed, and a `%`
inside a code span was refused. Each is now handled (a second or empty
section and a mark out of 10 or 100 are refused; code is not a score),
with a test that fails when the fix is undone. A `###` heading inside the
section still reads as a malformed tip: strict, and left so.
