---
name: dybs-idea
description: Capture one idea and test it before anyone builds it. Writes dybs/ideas/<slug>.md with the problem, who it is for and what it serves, questions it against the project's context one round at a time with recommended answers, and collects each persona's advice (go, change, park or drop). The human decides. Use when the user says "I have an idea", "what if we", "should we build", "grill this idea", "dybs idea", or wants a feature thought through before it becomes work.
---

# dybs-idea

Lead persona: **Bas** (the skeptic, see `dybs/team.md` when it exists).
Agents advise here; the human decides. Never write a decision for them.

The questioning in rounds with recommended answers is adapted from Matt
Pocock's `grilling` skill (https://github.com/mattpocock/skills), MIT License,
Copyright (c) 2026 Matt Pocock.

**Reads:** what the human says, `dybs/context/` when present (PRD goals and
requirements, scope, domain rules, architecture boundaries), the other files
in `dybs/ideas/`, and the code where a question can be answered by looking.
**Writes:** `dybs/ideas/<slug>.md` from `template.md`. No code, no task.

## 1. Capture

Write the idea down as it was said, in a few lines: the problem, who has
it, and what would be different. No solution detail the human did not give.
Name the file with two to four words in kebab-case (`revoke-invites`).

Say what it serves: a goal or requirement in the PRD (`R#`), or that it is
new. An idea that the scope lists under **Out** is still captured: say so in
the first line of the advice, it is the human's call to change the scope.

If an idea file on the same subject exists, edit that one.

An idea found in meeting notes by `dybs-ideas` has **Mentions**: quotes
with who said them and when. Read them as the evidence for the problem, and
never edit them.

## 2. Grill

Test the idea against what the project already says. Look up what can be
looked up; ask only what the human alone knows. One numbered round at a
time, at most five questions, each with your recommended answer:

```
**Q1. <short title>**
<the question, with options where that helps>
→ Recommended: <your answer, and why in one line>
```

Ask about, most important first:

- **The problem:** who has it today, how often, and what they do instead.
- **The smallest version** that would show whether it works.
- **What it breaks or bends:** a domain rule, a boundary, a scope line, an
  existing flow. Name the rule.
- **What it costs later:** data to migrate, a contract to keep, something
  hard to undo.
- **How we would know it worked.**

Stop when another round would not change the advice. With `checkins: none`
in `dybs/project.md`, ask nothing: write each question with your
recommended answer, marked *(assumption)*.

**The round file.** Before asking a round in the session, write it to
`dybs/.round.json` as well, replacing the round before it, so the Dybs app
can show it on screen; set its `status` to `answered` once you read the
answers. The shape is the one the Getting Started rounds use (version 1,
decision 0012), with `stage` `Idea` and `doc` the idea's slug:

```json
{
  "version": 1,
  "id": "idea-late-fees-1",
  "stage": "Idea", "doc": "late-fees", "round": 1,
  "title": "Late fees: round 1 of the grilling",
  "asker": "Noor", "skeptic": { "name": "Bas", "remark": "Nobody asked for this." },
  "questions": [
    { "n": 1, "title": "The smallest version", "question": "What is the least that would show a late fee works?", "recommended": "Mention the fee in the second reminder, without charging it.", "why": "Charging money is out of scope; a mention tests the reaction first." }
  ],
  "status": "open",
  "next": "round"
}
```

`id` is `idea-<slug>-<round>`, new for every round. `next` is `round`
while another round could change the advice, else `summary`. The answers
come in the same forms as everywhere (`Q1: accept`, `Q2: <answer>`,
`unclear Q3`, `ask Q4: <who>: <what to ask>`), also from the app as one
message headed `Answers to round <id> (from Dybs):`; read it as if the
human typed it. With `checkins: none` no round is asked, so none is
written. When Node and the validator are there, run it and fix only what
it reports under `.round.json`.

Record every question and answer under **Grilling** in the file, one line
each. Edit in place; never rewrite the file from memory.

## 3. Advise

An idea big enough to change the product's direction (a new audience, a
new problem, a pivot) deserves more than a grilling: recommend a new round
of `dybs-discover`, which reopens the map and explores concepts before
anyone decides.


Each persona the idea touches gives one line of advice: **go**, **change**
(to what), **park** (until what) or **drop**, with the reason and what would
change their mind. Bas always speaks. Leave out a persona with nothing to
add; four voices saying the same is noise.

Then one recommendation of your own, in one line. Advice that is all "go"
on a first pass deserves a second look: say what the strongest objection
would be.

## 4. The human decides

Ask for the decision: **accepted**, **parked** or **dropped**, with a line
why. Write it under **Decision** only in their words, and set `status:` and
`decided:` in the frontmatter. Until then the status stays `grilled`.
Silence is not a decision.

## Check in

Brief: the idea in one line, what the grilling changed, the advice, and what
the human is asked to decide. For an accepted idea, the next step is
`dybs-roadmap` to place it, or `dybs-task` to turn it into work.

## If something is not installed

These skills install one by one (`npx skills add Dybs-it/skills --skill <name>`),
so do not assume the others are present.

- **No `dybs/` folder:** create `dybs/ideas/` and work without the context.
  Say in the check-in that nothing could be checked against requirements,
  scope or domain rules, and suggest `dybs-start`.
- **No `dybs/team.md`:** give the advice as yourself, under the same four
  words (go, change, park, drop).
- **No `dybs-task`:** an accepted idea still becomes work; the human writes
  the task, or installs it with `npx skills add Dybs-it/skills --skill dybs-task`.
