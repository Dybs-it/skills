---
name: dybs-review
description: Review a change against a fixed point (commit, branch or main) on separate axes that are never ranked against each other - standards (the repo's rules plus a code-smell baseline), spec (does it do what was asked), context (the project's domain rules, architecture boundaries and UX rules), security (what the change newly exposes) and verification (changed behaviour no test would catch). Runs the axes as parallel sub-agents and writes dybs/work/<task>/review.md. Use when the user says "review", "code review", "review this branch", "dybs review", or before a PR.
---

# dybs-review

Lead persona: **Bas** (the skeptic, see `dybs/team.md` when it exists). The
meaning of proof and of a good test is in `quality.md` in this skill's
folder.

Parts are adapted from MIT-licensed work by Matt Pocock and BMad Code, LLC;
their copyright notices are in the header of `quality.md` in this folder.

**Reads:** the diff, the task and test plan in `dybs/work/<task>/` when
present, the repo's own standards, and `dybs/context/` when present.
**Writes:** `dybs/work/<task>/review.md` from `template.md`. Findings only:
fix nothing unless the human asks.

## 1. Pin the change

Ask for the fixed point if the human did not give one (a commit, branch,
tag or `main`). Before anything else, resolve it to a commit id with the name
in single quotes, so the shell never expands it (a branch name may hold `$(`
or `;`): `git rev-parse --verify --end-of-options '<point>^{commit}'`. A name
that holds a single quote is not used: ask for the commit id instead. From
then on use only that id (`<id>`), never the name. Review the change as it is
now, committed or not: find the merge base first, `git merge-base <id> HEAD`,
as its own command. When it prints no commit (unrelated histories, such as an
orphan branch), stop and ask the human which commit to compare against: never
run the diff without one, since a bare `git diff` compares with the index and
can be empty while every committed file differs. Then diff the working tree
against that commit (`<base>`), `git diff <base>`, which includes staged and
unstaged edits, and list new untracked files with
`git status --short --untracked-files=all` and read them too. The change is
empty only when both the diff and the untracked list are empty: a change made
only of new files is still a change. `git log <id>..HEAD --oneline` lists the
commits so far.

## 2. Gather the sources

- **Spec:** `dybs/work/<task>/task.md`, issue references in the commits, or
  a spec file the human names. If there is none, the spec axis reports "no
  spec available" and is skipped.
- **Standards:** files that say how code is written here (`CONTRIBUTING.md`,
  `AGENTS.md`, `CLAUDE.md`, a style guide). Skip what linters already
  enforce.
- **Context:** `dybs/context/domain.md` (glossary and rules),
  `architecture.md` (boundaries and quality bars), `ux.md`, `ui.md`.

## 3. Run the axes in parallel

Give each axis its own sub-agent with the diff command, the commit list and
only the sources it needs, so one axis cannot colour another. Each returns
at most 400 words, quoting the line or rule behind each finding. Without
sub-agents, run the axes one after another and write each down before
starting the next.

**Standards.** Every place the diff breaks a written repo standard (cite
file and rule), plus these smells as judgement calls, never as hard
violations. A written repo standard always overrides the baseline:

- a name that does not say what the thing does or holds
- the same logic in more than one place in the change
- a function that works mostly on another object's data
- the same few values always passed around together (a missing type)
- a plain string or number standing in for a domain concept
- the same switch on the same type in several places
- one change that forces edits scattered over many files
- one file changed for several unrelated reasons
- hooks, options or abstractions the spec does not need
- long chains of calls through other objects
- a layer that only passes calls on
- a subclass that ignores most of what it inherits

**Spec.** Requirements missing or partly done; behaviour nobody asked for;
requirements that look done but look wrong. Quote the spec line each time.

**Context.** Terms that contradict the glossary; domain rules (`D#`) the
change breaks or bypasses; calls across a boundary `architecture.md`
forbids; UX behaviour rules (loading, empty, error, destructive actions) the
change ignores. Skip this axis when `dybs/context/` does not exist, and say
so.

**Security.** Only what the diff changes or newly exposes, each with the
input that triggers it: input that reaches a query, a command, a path, a
template or HTML without being checked or escaped; a check for who may do
this that is missing, comes after the action, or trusts a value the caller
controls; a secret, token or personal data written to a log, an error, a
URL or the repository; a new dependency, or one loaded from a place that can
change under you; a default that is open (a debug flag, a wide permission,
a disabled check). No finding without a concrete path from input to harm.
Say so when the change touches none of this.

**Verification.** For each behaviour the change alters (output, error,
side effect, default, contract), name the smallest realistic way it could
break where it is used, then find the test that would catch that. A finding
is a changed behaviour no test would catch, a place that should use the new
behaviour but does not, or a test that looks like it covers the change but
cannot fail (see "What counts as proof" in `quality.md`). Read a test before
claiming what it covers; search the whole repo before claiming none exists.
Say how far you looked. Unchanged legacy code without tests is not a
finding.

## 4. Write the review

One section per axis, findings as the sub-agent gave them, lightly cleaned.
Each finding is one checklist item with an id, `- [ ] **V1** ...`, where the
letter is the axis (`S`, `P`, `C`, `X`, `V`): see "Lanes" in `quality.md`. A
finding that is a design question rather than a fix ends with
`(needs human: <why>)`.

When `review.md` already exists this is a later round: keep the ticked
findings as they are, check that each one really is closed (untick it and
say why if not), add new findings with new ids, add one to `round:` in the
frontmatter and set `status: current`. "Really closed" is checked, not
read: in a throwaway copy of the tree (never the working tree), revert
that one fix and run the test the finding names. It must fail; restore
nothing in the real tree, since it was never touched. A finding closed
without a test (a doc, a style fix) is checked by reading the change. Say
in the Verification section how each one was checked.
**Do not merge or rerank across axes:** code can follow every standard and
still do the wrong thing, or do the right thing against every convention,
and one axis must not hide the other. End with one line: the number of
findings per axis and the most serious one within each axis.

## Check in

Brief: the summary line, then what needs the human (findings that are
design questions rather than fixes). Hand fixes to the person or agent doing
the work; with the human's go, fix them and run `dybs-review` again.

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
