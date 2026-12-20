---
name: dybs-architecture
description: Write or revise dybs/context/architecture.md, the shape of the system and the few decisions that keep separately built parts consistent, with one decision record per significant choice in dybs/context/decisions/. Use when the user says "dybs architecture", "architecture doc", "record a decision", or dybs-start routes here.
---

# dybs-architecture

Lead persona: **Tess** (architect). Run the interview in `interview.md` (in this skill's folder) at the depth
`dybs/project.md` sets for this doc. Follow the rules in `dybs/README.md`. If `project.md` lists
`architecture` under `skip:`, say so and stop.

The three tests for a decision record are adapted from Matt Pocock's
`domain-modeling` skill (https://github.com/mattpocock/skills), MIT License,
Copyright (c) 2026 Matt Pocock.

**Reads:** `project.md`, `discovery/map.md`, `discovery/sketch.md`, `discovery/decide.md` (when
discovery ran), `context/prd.md`, `context/scope.md`,
`context/domain.md`, `log.md`. **Writes:** `dybs/context/architecture.md` from
`template.md` (cap: 900 words quick, 1800 thorough) and decision records in
`dybs/context/decisions/` from `decision-template.md`, and appends each round's
answers and any **Needs you** items to `dybs/log.md`.

This is not a design for every module. It records what an agent building any
one part must know so its part fits the rest.

## Read first

**Start from what is there.** Before asking anything, read the project's
own files: the README, the agent instructions the probe lists (AGENTS.md,
CLAUDE.md and the like, plus any file they import), the package manifest
and the CI config. They are the project's files, never Dybs's own. Write
each line taken from one with its origin naming the file,
`*(read: AGENTS.md)*`, and ask only what no file answers. What you infer is
`*(assumption)*`. Where two files disagree, ask which one holds. Reading
never changes them. This holds in both modes.

**Worth adding.** Once the draft says what the files say, name at most three
gaps that matter, as tips in a last `## Worth adding` section, one list item
each: `- **<what is missing>** <why it helps, or a question>`. Name what is
missing from what is there: the frontend when only a backend is described,
the database design when a client is used but no tables are. A tip is
advice, never a requirement to accept, and never a score: no percentage, no
"80% done". Found nothing worth adding: the section is the one line `None.`
When the human answers a tip, write the answer into the doc where it
belongs and take the tip out.

Existing project: manifests and lockfiles (languages, frameworks, versions),
entry points, folder layout, data stores, external services, build and test
commands, CI config, existing architecture or ADR docs. Describe what **is**.
Gaps between code and docs are questions for the human.

Greenfield: for each choice, give two options with one-line trade-offs and a
recommendation. Choices that are cheap to change later are left to the work.

## Readiness checklist

**core**
- [ ] Language, runtime and main framework, each with the reason
- [ ] Where data lives
- [ ] The main parts and how they talk to each other
- [ ] How code is verified: test, lint and CI commands
- [ ] Constraints from scope that limit the architecture

**thorough**
- [ ] Every decision that passes the three tests below has a decision record
- [ ] Which part owns which data and rules, and what may call what
- [ ] Authentication and permissions
- [ ] Every external service: what happens when it is slow or down
- [ ] Security and privacy measures for the data the PRD handles
- [ ] Performance and scale targets, with numbers
- [ ] Environments and how code reaches production
- [ ] Logging and monitoring: how you notice something broke
- [ ] Existing project: what must stay compatible, and any migrations

Write a decision record only when all three hold: **hard to reverse**,
**surprising** to a future reader without context, and the result of a
**real trade-off** between alternatives.

Every record you write is `status: proposed`, also when the decision was
already made and you only found it in the code or the docs. Only the human's
word makes it `accepted`.

## Write

- **Shape:** the main parts and how they connect. A short list or a small
  Mermaid diagram, named with glossary terms.
- **Decisions:** one line each, linking its record where one exists.
- **Boundaries:** ownership, what may call what, what must never cross.
- **Quality bars:** testable non-functional needs, plus how code is verified.
- **Commands** (optional): build, run, test.

Decision records are numbered `NNNN-short-title.md`, never renumbered or
deleted: a reversed decision gets a new record that supersedes it.

## Check in

With `checkins: end` or `none`, do not ask now: follow **5. Check in** in
`interview.md` and log the items below as `needs-you` lines. With `each-doc`:

Validate (`--doc architecture`; when the human accepts, `--accept architecture`, see **Accepting** below). Under **Needs you**, list each
recommendation the human has not explicitly confirmed and every place where
the code and the existing docs disagree.

## If something is not installed

These skills install one by one (`npx skills add Dybs-it/skills --skill <name>`),
so do not assume the others are present.

- **No `dybs/` folder, or no `dybs/project.md`:** the project is not set up;
  stop and suggest `dybs-start`. If that skill is not
  installed, the human can add it with
  `npx skills add Dybs-it/skills --skill dybs-start`.
- **No `dybs/README.md`, or one that cannot be read:** the method rules
  (safety stops, editing accepted docs, the check-in format) are missing;
  stop and suggest `dybs-start`, which restores it. Do not go on without it.
- **Accepting:** when the human accepts a doc in their own words, run the
  validator with `--accept <name>` if it is installed (it sets the status,
  the date and the `accepted-hash` fingerprint, and refuses a doc that does
  not validate). Without it, set `status: accepted` and `accepted:` by hand
  and say the acceptance is not fingerprinted.
- **Validating:** if `dybs-start/scripts/dybs-validate.mjs` exists in the
  same skills folder as this skill and Node is available, run it from the
  project root: `node <path> . --save` for the whole project (it also saves
  the result for the Dybs app), or `--doc <name>` for one doc. Otherwise
  check every rule below by hand. Say in the check-in which way you
  validated.

<!-- rules:start (generated by scripts/sync-rules.mjs, do not edit) -->
1. The doc starts with a frontmatter block between two `---` lines; every line in it is one `key: value`, and no key appears twice.
2. Frontmatter `doc` is exactly this doc's name (for example `doc: prd`).
3. Frontmatter `status` is `draft` or `accepted`, nothing else.
4. Frontmatter `updated` is a date written as YYYY-MM-DD.
5. An `accepted` doc also has `accepted: YYYY-MM-DD`, set only on the human's word.
6. Every required `##` section is present (see the template or the doc contract).
7. Frontmatter `depth`, when present, is `quick` or `thorough`.
8. The doc is under the word cap for the depth it was written at (its own `depth`; quick when it has none), counting the text as it renders: HTML comments, code blocks, link destinations and titles, and reference definitions do not count.
9. An accepted doc is not changed, neither its content nor its frontmatter settings (anything but `status`, `updated`, `accepted` and `accepted-hash`), not even for a typo. Any change sets `status: draft` and removes `accepted` and `accepted-hash`, and the human accepts again. (`accepted-hash` is written by the validator's `--accept` and lets it detect a change. Checking by hand cannot recompute it: report such a doc as accepted but not verified, and a doc accepted without `accepted-hash` the same way.)
10. In project.md, `quick:`, `thorough:` and `skip:` name only known docs (map, sketch, decide, prd, scope, domain, architecture, ux, ui, working), no doc is both `quick` and `thorough`, and `skip:` keeps what a remaining doc needs (sketch needs map; decide needs sketch; scope, domain, architecture and ux need prd; ui needs ux). `working` is never skipped: every project says how its work is tested and merged.
11. In working.md, `github` is `yes` or `no`, `pull-requests` is `per-task` or `none`, and `runtime` is `none` or `herdr`, each when present. Scripts and the app act on these values, so nothing else is read.
12. In project.md, `mode`, when present, is `product` or `engineering`. Without it the project is in product mode.
13. In project.md, `checkins`, when present, is `each-doc`, `end` or `none`. With `none`, every doc that is not skipped is quick (no `depth: thorough` that applies, nothing under `thorough:`): thorough needs answers.
14. No raw HTML outside code: no HTML tag such as `<pre>`, `<div>` or `<details>` anywhere in the text as it renders, and nothing starting with `<?`, `<!` or `<![CDATA[`. It changes what renders in ways a reader of the source cannot see. HTML comments, autolinks (`<https://…>`), and link destinations and titles and reference definitions (`[docs](<details>)`, `[docs]: <details>`) are fine.
15. No `{{...}}`, TODO or TBD in the text as it renders: HTML comments, link destinations and titles, and reference definitions do not count (a URL that holds TODO is fine). In a draft this is a warning; in an accepted doc it is an error.
16. Tips on what a doc leaves out go in an optional `## Worth adding` section: at most three list items, each exactly `- **<what is missing>** <why it helps, or a question>`, or the one line `None.` when nothing is worth adding. A tip is advice, never required to accept, and never a percentage or score: no `%` and no mark out of 10 or 100 where it renders. One such section per doc, and it is never empty.
17. A question the human sent to someone else is written in the doc's open questions as one list item, exactly `- **Waiting on <who>** (since YYYY-MM-DD): <question> Ask: <what to ask>`, with a real date; any other line that starts `**Waiting on` is an error. A doc with such a line is not accepted: it stays a draft until the question is answered and the line removed. The agent's own *(assumption)* items do not block acceptance.
<!-- rules:end -->
