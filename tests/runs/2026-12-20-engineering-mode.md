# Field run: engineering mode on Dybs-it/skills (2026-12-20)

Combination: existing code, engineering mode, quick, `checkins: none`
(unattended, mode given). The project: a copy of this repository at the
commit that adds the mode, so the claims could be checked against the code.

## What ran

- `dybs-probe.mjs .` listed `AGENTS.md` under agent instructions and said
  `Suggested mode: engineering (code that already tells its agents how to
  work)`.
- project.md with `mode: engineering`, `quick: prd` and
  `skip: map, sketch, decide, scope, domain, ux, ui`.
- prd (quick), architecture and working, each line pre-filled from
  README.md, AGENTS.md, package.json and the CI workflow with
  `*(read: <file>)*`, the rest `*(assumption)*`.
- The validator: every kept doc written, the seven skipped docs reported
  SKIPPED, next step `check`.

## Checks

| Check | Result |
|---|---|
| Questions | none (checkins: none), as set |
| Depth respected | all quick |
| Log | not kept in this copy: a gap of this run, not of the skill |
| Accuracy | 0 false claims about the code found on a read-through |
| Assumptions marked | yes: users beyond the maintainer, the PR policy, the problem (discovery skipped) |
| Readable | the three docs read in under 4 minutes |

Lines taken from a file: prd 8 of 11, architecture 9 of 9, working 6 of 15.
How we work had the fewest: the repository says little about pull
requests and merging, so those are assumptions to ask about.

## Not covered

An attended run with `each-doc` check-ins, and a team with a named lead:
both wait for the maintainer's own trial with a team.
