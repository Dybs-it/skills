# 2026-11-29 a task merged without its full-lane steps, taken through them afterwards

A real-work run of this PR's changes (decisions 0016, 0017) in the Dybs app
(Dybs-it/dybs-desktop-app), on its task `work-2-task-front-to-back`: the
Work board and the task page, about 1700 lines over 35 files, merged as PR
#378 without a test plan, review or gate. `dybs-done` refused to close it,
which is right; this run takes it through the missing steps. Each step ran
in its own fresh agent session, following the installed skill and, where
this PR changes it, the text of this PR. The human (Jos) answered every
question that was his.

The run is not finished: its gate needs this PR's router installed (the
`max-rounds` raise after review round 3), so the gate result follows in a
second record after this PR is merged. Gap 4 (idea grilling writes the
round file) is not covered here: no idea was grilled; it gets its own run.

| Step | What happened | Found in the skills |
|---|---|---|
| test plan (after the build) | 31 scenarios: 25 covered by existing tests that ran and passed, 6 planned. Seams marked as assumptions (Jos not in the step). | Existing tests could only be `green`, never seen failing; nothing sent them to be proven. Became `existing` and the router order (fixed here, Codex round 3). |
| build | The 6 planned scenarios, each red then green; one was a real mismatch with the acceptance (the agent's message did not start with `/dybs-<step> <task>`). | `dybs-build`: no rule to set a risk `mitigated`; nothing for a task already at `review` (fixed here). |
| tests (proof) | All 31 proven by breaking the code. **3 existing tests could not fail** and were fixed: a filter the fixture hid, a count that passed by coincidence, a check that read only part of the request. | An e2e of the built app stays green until rebuilt; plan locations go stale (fixed here). |
| review 1 | 18 findings on five axes (none on security); 3 for the human. | Reviewer had no sub-agents: the skill's one-axis-at-a-time fallback held. |
| build (fixes) | 15 closed, each test seen failing first. | |
| review 2 | All 15 confirmed by reverting each fix in a throwaway copy; 4 new small findings. | No rule for how to check a closed finding (fixed here: revert in a throwaway copy). |
| build, review 3 | The 4 closed; round 3 clean apart from the human's questions. | |
| the human's decisions | Jos answered all four (boards drawn and approved, an old-skills line, keep JS). | After the round cap the human could not let the loop go on: `max-rounds` (fixed here, gap 12). |

## Verdict

The changed steps did what they say on real work: the plan written after
the build kept unproven tests out of the evidence, and proving them caught
three tests that proved nothing. Every gap found along the way is fixed in
this PR with a test, except the gate itself, which is still to run.

## Next

After this PR is merged and the app's skills are updated: review round 4
(allowed by `max-rounds: 4`), the gate, `dybs-done`, and a second record
with the gate's result and the board as the app showed it.
