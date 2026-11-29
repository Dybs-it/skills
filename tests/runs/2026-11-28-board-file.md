# 2026-11-28 the saved board (dybs/work/.board.json), read by the Dybs app

A machine run, not the human field run `tests/PROTOCOL.md` asks for, like
`2026-11-16-validation-save.md`. It covers the one workflow this change
adds: every `log` saves the board, and the Dybs app reads it instead of
running the project's scripts (decisions 0011 and 0015). No interview runs
in it, so the per-step table of the protocol does not apply. The human
field run (a real task built with the agent, start to finish from the app)
is still to come.

Project: a git repository made from `tests/fixtures/sample-project`, one
full-lane task `nudge-1-overdue` with `src/overdue.js`. Each step wrote what
its skill writes and committed it, then ran this branch's
`dybs-route.mjs log`. After each step the Dybs app's own reader
(`dybs:work` in `main/ipc/dybs.js`, Dybs-it/dybs-desktop-app branch
`claude/beautiful-curie-vk9akf`) read the board in Node.

| Step | Did | Router `next` | The app showed | Rail at |
|---|---|---|---|---|
| 1 | dybs-task wrote task.md, logged | test-plan | Next: test-plan (sonnet medium) | test-plan |
| 2 | test plan written, logged | build | Next: build (sonnet medium) | build |
| 3 | build green, status review, logged | review | Next: review (sonnet medium) | review |
| 4 | review: one finding marked needs human, logged | stop: findings | You: findings | review |
| 5 | the human ticked the finding in review.md (no step ran) | gate | You: findings (board not saved since) | review |
| 6 | `status 'dybs/work' --save` (the app's Save the board) | gate | Next: gate (sonnet low) | gate |
| 7 | gate computed PASS, logged; gate run again after the log | pr | Next: pr (sonnet low); gate still PASS | pr |
| 8 | pr.md written, logged | stop: merge | You: merge | done |
| 9 | merged; dybs-done set status done, logged | done | Done | (all done) |

Verdict: the app showed the router's answer at every step where a step ran.

## Findings

1. **Codex review, PR 5 (P1): the board made a passed gate stale.** Every
   log writes `dybs/work/.board.json`, which the gate counted as uncommitted
   evidence, so step 7 read STALE before and after the log with the gate
   from `main`. Fixed in this PR: the gate treats the board as output, like
   `gate.md`, `pr.md` and `log.md`, in all six places it checks (dirty tree,
   hidden files, inputs, special and linked files, the evidence commit, the
   diff since that commit). `dybs-gate` and `dybs-pr` say so. Tests:
   `tests/gate.test.mjs` (two, both red without the fix).
2. **A decision written by hand is not on the board until something saves
   it** (step 5). Expected: the board follows the end of a step, and the
   human's tick is not one. The app shows when the board was saved and
   offers Save the board and Read it again; its "Talk it through" message
   ends with `status --save`. No change.

**Change for next version:** none planned. If step 5 confuses people in the
human field run, `dybs-task`'s help for a stop could save the board after
recording the decision (the app's message already asks for it).
