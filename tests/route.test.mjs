import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, lstatSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, relative, sep } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { score, route, logLine, taskInfo, findings, next, gateItems, gateTables, gateDecision, testLocations, scenarios, board, saveBoard, BOARD_FILE, BOARD_VERSION, MAX_BUILDS, STEPS, SKILLS, LEVELS, MODELS, EFFORTS, ROUTES, MAX_ROUNDS } from '../skills/dybs-task/scripts/dybs-route.mjs';
import { SKILLS_SRC, QUALITY } from '../src/update.mjs';

const SCRIPT = join(SKILLS_SRC, 'dybs-task/scripts/dybs-route.mjs');
const run = (...args) => spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8' });

const plan = ({ files = ['src/a.js'], scenarios = 3, level = 'unit', risk = 4, p0 = 1, extra = '' } = {}) => `---
task: t
status: draft
updated: 2026-11-14
${extra}---

# Test plan: t

## Scope

In scope: ${files.map((f) => `\`${f}\``).join(', ')}.
Out of scope: \`other/never.js\`, \`other/counted.js\`.

## Acceptance criteria

${Array.from({ length: p0 }, (_, i) => `- **AC${i + 1}** (P0, R1): given a, when b, then c`).join('\n')}

## Risks

| Risk | Category | P | I | Score | Mitigation | Owner | Status |
|---|---|---|---|---|---|---|---|
| it breaks | data | 2 | 2 | ${risk} | t-UNIT-01 | dev | open |

## Edge cases

## Seams

- the exported functions

## Scenarios

| Id | Priority | Level | Seam | Given / when / then | Covers | Test | Status |
|---|---|---|---|---|---|---|---|
${Array.from({ length: scenarios }, (_, i) => `| t-UNIT-${i + 1} | P1 | ${level} | exports | given a \\| b | AC1 | | planned |`).join('\n')}
`;

// A project with dybs/work/t/test-plan.md and the files the plan names.
function project(opts = {}, sizes = {}) {
  const root = mkdtempSync(join(tmpdir(), 'dybs-route-'));
  const dir = join(root, 'dybs/work/t');
  mkdirSync(dir, { recursive: true });
  for (const f of opts.files ?? ['src/a.js']) {
    // Never write outside the temporary project, whatever a plan names.
    if (!resolve(root, f).startsWith(root + sep)) continue;
    mkdirSync(join(root, f, '..'), { recursive: true });
    writeFileSync(join(root, f), 'x\n'.repeat(sizes[f] ?? 10));
  }
  writeFileSync(join(dir, 'test-plan.md'), plan(opts));
  return { root, dir };
}

test('the routing table names a known model and effort for every step and complexity', () => {
  assert.deepEqual(Object.keys(ROUTES).sort(), [...STEPS].sort());
  for (const s of STEPS) for (const l of LEVELS) {
    const [m, e] = ROUTES[s][l];
    assert.ok(MODELS.includes(m) && EFFORTS.includes(e), `${s} ${l}`);
  }
});

test('a stronger model is never routed to a simpler task than to a harder one', () => {
  for (const s of STEPS) for (let i = 1; i < LEVELS.length; i++) {
    assert.ok(MODELS.indexOf(ROUTES[s][LEVELS[i]][0]) >= MODELS.indexOf(ROUTES[s][LEVELS[i - 1]][0]), `${s} ${LEVELS[i]}`);
  }
});

test('a small plan is S; the same plan always scores the same', () => {
  const a = score(plan());
  assert.equal(a.complexity, 'S');
  assert.deepEqual(score(plan()), a);
});

test('what the plan only judges adds one point at most, so it never moves a small task past S', () => {
  const s = score(plan({ risk: 9, p0: 6 }));
  assert.equal(s.points, 1);
  assert.equal(s.complexity, 'S');
});

test('breadth and test level raise the complexity', () => {
  const many = Array.from({ length: 9 }, (_, i) => `mod${i}/src/f${i}.js`);
  assert.equal(score(plan({ files: many, scenarios: 12, level: 'integration' })).complexity, 'L');
  const wide = Array.from({ length: 21 }, (_, i) => `mod${i}/src/f${i}.js`);
  assert.equal(score(plan({ files: wide, scenarios: 21, level: 'end-to-end', risk: 9 })).complexity, 'XL');
});

test('files named as out of scope do not count', () => {
  assert.ok(!score(plan()).reasons.some((r) => /files in scope/.test(r)));
});

test('with the project at hand, only files that exist count, and their size does', () => {
  const { dir } = project({ files: ['src/a.js', 'src/gone.js'] }, { 'src/a.js': 2000 });
  execFileSync('rm', [join(dir, '../../../src/gone.js')]);
  const out = JSON.parse(run('score', dir, '--json').stdout);
  assert.ok(out.reasons.some((r) => /\+2 200[01] lines/.test(r)), out.reasons.join('; '));
  assert.equal(out.complexity, 'M');
});

test('a file named outside the project is not read', () => {
  // A large file beside the project, named with a path that climbs out of it.
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  writeFileSync(join(outside, 'big.js'), 'x\n'.repeat(6000));
  const { root, dir } = project({ files: ['src/a.js'] });
  const climb = `${relative(root, outside)}/big.js`;
  assert.ok(climb.startsWith('..'));
  writeFileSync(join(dir, 'test-plan.md'), plan({ files: [climb, 'src/a.js'] }));
  const out = JSON.parse(run('score', dir, '--json').stdout);
  assert.equal(out.complexity, 'S');
  assert.ok(!out.reasons.some((r) => /lines in those files/.test(r)), out.reasons.join('; '));
});

test("the human's complexity in the frontmatter wins over the computed one", () => {
  const s = score(plan({ extra: 'complexity: XL\n' }));
  assert.equal(s.complexity, 'XL');
  assert.equal(s.computed, 'S');
  assert.equal(score(plan({ extra: 'complexity: huge\n' })).complexity, 'S');
});

test('a template row with a placeholder is not a scenario', () => {
  const t = readFileSync(join(SKILLS_SRC, 'dybs-test-plan/template.md'), 'utf8');
  assert.equal(score(t).complexity, 'S');
  assert.ok(score(t).reasons.length === 0);
});

test('without a test plan the task is routed as a middle case', () => {
  const { dir } = project();
  execFileSync('rm', [join(dir, 'test-plan.md')]);
  assert.equal(run('route', dir, 'test-plan', '--flags').stdout.trim(), '--model sonnet --effort medium');
});

test('escalating moves one tier up and never past the strongest', () => {
  assert.deepEqual(route('tests', 'S', { escalate: true }), { model: 'opus', effort: 'high' });
  assert.deepEqual(route('tests', 'XL', { escalate: true }), { model: 'fable', effort: 'high' });
});

test('route --flags prints flags a shell can pass on as they are', () => {
  const { dir } = project();
  assert.match(run('route', dir, 'gate', '--flags').stdout, /^--model [a-z]+ --effort [a-z]+\n$/);
});

test('log appends one line per run and never rewrites earlier lines', () => {
  const { dir } = project();
  run('log', dir, 'tests', 'done', '--ran-on', 'claude-sonnet-5-5');
  const first = readFileSync(join(dir, 'log.md'), 'utf8');
  run('log', dir, 'review', 'done', '--note', 'two findings');
  const both = readFileSync(join(dir, 'log.md'), 'utf8');
  assert.ok(both.startsWith(first));
  assert.equal(both.split('\n').filter((l) => l.startsWith('- ')).length, 2);
  assert.match(both, /\| tests \| done \| complexity S \| routed sonnet medium \| ran on claude-sonnet-5-5\n/);
});

test('a note cannot add a second line or a column to the log', () => {
  const l = logLine({ step: 'tests', event: 'done', complexity: 'S', model: 'sonnet', effort: 'low', note: 'a\n- fake | line', now: new Date(0) });
  assert.equal(l, '- 1970-01-01T00:00Z | tests | done | complexity S | routed sonnet low | a - fake line\n');
});

test('stuck names the stronger model to run the step on', () => {
  const { dir } = project();
  assert.match(run('log', dir, 'tests', 'stuck').stdout, /Escalate: run this step again with --model opus --effort high\./);
});

test('an unknown step, event or task folder is refused and nothing is logged', () => {
  const { dir, root } = project();
  assert.equal(run('log', dir, 'deploy', 'done').status, 2);
  assert.equal(run('log', dir, 'tests', 'finished').status, 2);
  assert.equal(run('route', join(root, 'nope'), 'tests').status, 2);
  mkdirSync(join(root, 'dybs/work/$(x)'));
  assert.equal(run('log', join(root, 'dybs/work/$(x)'), 'tests', 'done').status, 2);
  assert.throws(() => readFileSync(join(dir, 'log.md')));
});

test('every quality skill tells the agent to log its run, and quality.md says how', () => {
  for (const s of QUALITY) {
    const t = readFileSync(join(SKILLS_SRC, s, 'SKILL.md'), 'utf8');
    assert.match(t, /log the run/, s);
  }
  const q = readFileSync(join(SKILLS_SRC, 'dybs-test-plan/quality.md'), 'utf8');
  assert.ok(q.includes('## Model, effort and the run log') && q.includes('dybs-route.mjs'));
  for (const s of STEPS) assert.ok(q.includes(`\`${s}\``), s);
});

// --- The work loop: lanes, findings, what a task needs next ---

const task = ({ status = 'open', files = ['src/a.js'], criteria = 2, rule = '', extra = '' } = {}) => `---
task: t
status: ${status}
${extra}---

# T

## Ask

Make it work${rule}.

## Acceptance

${Array.from({ length: criteria }, (_, i) => `- it does thing ${i + 1}`).join('\n')}

## Touches

${files.map((f) => `- \`${f}\``).join('\n')}

## Out of scope

- \`other/not-this.js\`
`;
const review = ({ open = 0, fixed = 0, human = 0, round = 1, status = 'current' } = {}) => [
  '---', 'task: t', `round: ${round}`, `status: ${status}`, '---', '', '## Verification', '',
  ...Array.from({ length: open }, (_, i) => `- [ ] **V${i + 1}** a behaviour no test would catch`),
  ...Array.from({ length: fixed }, (_, i) => `- [x] **P${i + 1}** done, test/a.test.js:${i + 1}`),
  ...Array.from({ length: human }, (_, i) => `- [ ] **S${i + 1}** rename the module (needs human: a design question)`),
  '',
].join('\n');
const gateMd = (d) => `---\ntask: t\n---\n\n## Decision\n\nDecision: ${d}\n`;
const logMd = (...ev) => ev.map(([s, e]) => `- 2026-11-14T10:00Z | ${s} | ${e} | complexity S | routed sonnet medium`).join('\n') + '\n';
const donePlan = plan({ scenarios: 2 }).replaceAll('| planned |', '| green |');
const step = (files) => { const n = next(files); return n.kind === 'run' ? n.step : `${n.kind}:${n.reason ?? ''}`; };

test('every step has a skill and a route', () => {
  assert.deepEqual(Object.keys(SKILLS).sort(), [...STEPS].sort());
});

test('a small task goes the fast lane; size, criteria, a domain rule or a missing file list send it the full one', () => {
  assert.equal(taskInfo(task()).lane, 'fast');
  assert.equal(taskInfo(task({ files: ['a.js', 'b.js', 'c.js'] })).lane, 'full');
  assert.equal(taskInfo(task({ criteria: 4 })).lane, 'full');
  assert.equal(taskInfo(task({ rule: ' and keep D2' })).lane, 'full');
  assert.equal(taskInfo(task({ files: [] })).lane, 'full');
  assert.equal(taskInfo(task({ criteria: 0 })).lane, 'full');
});

test('files named as out of scope do not push a task out of the fast lane', () => {
  assert.equal(taskInfo(task({ files: ['a.js', 'b.js'] })).lane, 'fast');
});

test("the human's lane wins either way, and an unknown lane is ignored", () => {
  assert.equal(taskInfo(task({ files: ['a.js', 'b.js', 'c.js'], extra: 'lane: fast\n' })).lane, 'fast');
  assert.equal(taskInfo(task({ extra: 'lane: full\n' })).lane, 'full');
  assert.equal(taskInfo(task({ extra: 'lane: express\n' })).lane, 'fast');
});

test('with the project at hand, large files send a two-file task the full lane', () => {
  const { root, dir } = project({ files: ['src/a.js'] }, { 'src/a.js': 700 });
  writeFileSync(join(dir, 'task.md'), task());
  execFileSync('rm', [join(dir, 'test-plan.md')]);
  const out = JSON.parse(run('next', dir, '--json').stdout);
  assert.equal(out.step, 'test-plan', JSON.stringify(out));
  assert.ok(root);
});

test('findings are counted from checklist items: open, fixed, and questions for the human', () => {
  assert.deepEqual(findings(review({ open: 2, fixed: 3, human: 1, round: 2 })), { total: 6, fixed: 3, open: 2, human: 1, stale: false, round: 2, maxRounds: 3 });
  assert.equal(findings(review({ status: 'stale' })).stale, true);
  assert.equal(findings('- [ ] **V1** {{what}}').total, 0);
  assert.equal(findings('<!--\n- [ ] **V1** hidden\n-->').total, 0);
});

test('the fast lane runs build, review, pr, and then waits for the merge', () => {
  const f = {};
  assert.equal(step(f), 'task');
  f.task = task();
  assert.equal(step(f), 'build');
  f.task = task({ status: 'building' });
  assert.equal(step(f), 'build');
  f.task = task({ status: 'review' });
  assert.equal(step(f), 'review');
  f.review = review();
  assert.equal(step(f), 'pr');
  f.pr = '# PR';
  assert.equal(step(f), 'stop:merge');
  f.task = task({ status: 'done' });
  assert.deepEqual(next(f), { kind: 'done' });
});

test('the full lane adds the test plan and the gate', () => {
  const f = { task: task({ criteria: 5 }) };
  assert.equal(step(f), 'test-plan');
  f.testPlan = plan({ scenarios: 2 });
  assert.equal(step(f), 'build');
  f.testPlan = plan({ scenarios: 2 }).replaceAll('| planned |', '| green |');
  f.task = task({ criteria: 5, status: 'review' });
  assert.equal(step(f), 'review');
  f.review = review();
  assert.equal(step(f), 'gate');
  f.gate = gateMd('not computed (no gate script)');
  assert.equal(step(f), 'gate');
  f.gate = gateMd('PASS');
  assert.equal(step(f), 'pr');
});

test('a task marked review still builds while a scenario is planned', () => {
  assert.equal(step({ task: task({ criteria: 5, status: 'review' }), testPlan: plan({ scenarios: 1 }) }), 'build');
});

test('a gate FAIL stops for the human and never reaches the PR', () => {
  const f = { task: task({ criteria: 5, status: 'review' }), testPlan: donePlan, review: review(), gate: gateMd('FAIL') };
  assert.equal(step(f), 'stop:gate-fail');
});

test('open findings send the task back to build; a stale review is reviewed again', () => {
  const f = { task: task({ status: 'review' }), review: review({ open: 2 }) };
  assert.equal(step(f), 'build');
  f.review = review({ fixed: 2, status: 'stale' });
  assert.equal(step(f), 'review');
  f.review = review({ fixed: 2, round: 2 });
  assert.equal(step(f), 'pr');
});

test('findings that are questions stop for the human once the fixable ones are closed', () => {
  assert.equal(step({ task: task({ status: 'review' }), review: review({ open: 1, human: 1 }) }), 'build');
  assert.equal(step({ task: task({ status: 'review' }), review: review({ fixed: 1, human: 1 }) }), 'stop:findings');
});

test('the fix loop ends: findings still open after the last round go to the human', () => {
  assert.equal(step({ task: task({ status: 'review' }), review: review({ open: 1, round: MAX_ROUNDS }) }), 'stop:review-rounds');
  assert.equal(step({ task: task({ status: 'review' }), review: review({ fixed: 1, round: MAX_ROUNDS, status: 'stale' }) }), 'stop:review-rounds');
});

test('a step that gave up runs once more one tier up, then goes to the human', () => {
  const f = { task: task() };
  assert.deepEqual(next({ ...f, log: logMd(['build', 'stuck']) }), { kind: 'run', step: 'build', skill: 'dybs-build', escalate: true });
  assert.equal(step({ ...f, log: logMd(['build', 'stuck'], ['build', 'stuck']) }), 'stop:stuck');
});

test('a stopped task is never started again by the loop', () => {
  assert.equal(step({ task: task({ status: 'stopped' }) }), 'stop:stopped');
});

test('status prints the board from the task folders and stores nothing', () => {
  const { root, dir } = project();
  writeFileSync(join(dir, 'task.md'), task({ status: 'review' }));
  execFileSync('rm', [join(dir, 'test-plan.md')]);
  mkdirSync(join(root, 'dybs/work/empty'));
  const b = JSON.parse(run('status', join(root, 'dybs/work'), '--json').stdout);
  assert.deepEqual(b.map((r) => [r.task, r.status, r.next]), [['empty', 'no task.md', 'task'], ['t', 'review', 'review']]);
  assert.match(run('status', join(root, 'dybs/work')).stdout, /\| t \| review \| fast \| S \| review \|/);
});

test('status prints the board without --save and writes nothing', () => {
  const { root, dir } = project();
  writeFileSync(join(dir, 'task.md'), task({ status: 'review' }));
  run('status', join(root, 'dybs/work'), '--json');
  assert.equal(existsSync(join(root, 'dybs/work', BOARD_FILE)), false);
});

test('each board row carries the title, the idea and the whole next answer with its route', () => {
  const { root, dir } = project();
  execFileSync('rm', [join(dir, 'test-plan.md')]);
  writeFileSync(join(dir, 'task.md'), task().replace('---\n', '---\nidea: the-nudge\n'));
  const [row] = board(join(root, 'dybs/work'));
  assert.equal(row.title, 'T');
  assert.equal(row.idea, 'the-nudge');
  assert.deepEqual(row.step, { kind: 'run', step: 'build', skill: 'dybs-build', escalate: false, model: 'sonnet', effort: 'medium' });
  writeFileSync(join(dir, 'task.md'), task({ status: 'stopped' }));
  assert.deepEqual(board(join(root, 'dybs/work'))[0].step.kind, 'stop');
});

test('status --save writes dybs/work/.board.json, version 1, the same rows as --json', () => {
  const { root, dir } = project();
  writeFileSync(join(dir, 'task.md'), task({ status: 'review' }));
  const rows = JSON.parse(run('status', join(root, 'dybs/work'), '--json', '--save').stdout);
  const saved = JSON.parse(readFileSync(join(root, 'dybs/work', BOARD_FILE), 'utf8'));
  assert.equal(saved.version, BOARD_VERSION);
  assert.equal(saved.version, 1);
  assert.match(saved.at, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(saved.tasks, rows);
  assert.deepEqual(readdirSync(join(root, 'dybs/work')).filter((n) => n.endsWith('.tmp')), []);
});

test('every log refreshes the saved board, so it follows the step that just ended', () => {
  const { root, dir } = project();
  writeFileSync(join(dir, 'task.md'), task({ status: 'building' }));
  assert.equal(run('log', dir, 'build', 'done').status, 0);
  let saved = JSON.parse(readFileSync(join(root, 'dybs/work', BOARD_FILE), 'utf8'));
  assert.equal(saved.tasks[0].status, 'building');
  writeFileSync(join(dir, 'task.md'), task({ status: 'done' }));
  assert.equal(run('log', dir, 'done', 'done').status, 0);
  saved = JSON.parse(readFileSync(join(root, 'dybs/work', BOARD_FILE), 'utf8'));
  assert.deepEqual(saved.tasks[0].step, { kind: 'done' });
});

test('a link at the board name is replaced, never written through', () => {
  const { root } = project();
  const outside = join(mkdtempSync(join(tmpdir(), 'dybs-outside-')), 'victim.txt');
  writeFileSync(outside, 'keep me');
  symlinkSync(outside, join(root, 'dybs/work', BOARD_FILE));
  saveBoard(join(root, 'dybs/work'));
  assert.equal(readFileSync(outside, 'utf8'), 'keep me');
  assert.equal(lstatSync(join(root, 'dybs/work', BOARD_FILE)).isFile(), true);
});

test('a board that cannot be written warns and never fails the log', () => {
  const { root, dir } = project();
  mkdirSync(join(root, 'dybs/work', BOARD_FILE));
  const r = run('log', dir, 'build', 'start');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /warn: \.board\.json was not updated/);
  assert.match(readFileSync(join(dir, 'log.md'), 'utf8'), /build \| start/);
});

// --- The gate's items table, built from the plan ---

const gatePlan = (scen) => `---
task: t
---

## Acceptance criteria

- **AC1** (P1, R3, D2): given a, when b, then c
- **AC2** (P2, R3): given a, when b, then d
- **AC3** (R4): given a, when b, then e

## Risks

| Risk | Category | P | I | Score | Mitigation | Owner | Status |
|---|---|---|---|---|---|---|---|
| **risk-1** it \`leaks\` \\| badly &amp; [often] | security | 3 | 3 | 9 | t-UNIT-01 | dev | open |

## Scenarios

| Id | Priority | Level | Seam | Given / when / then | Covers | Test | Status |
|---|---|---|---|---|---|---|---|
${scen.map(([covers, test, status, prio], i) => `| t-UNIT-0${i + 1} | ${prio ?? 'P2'} | unit | exports | g | ${covers} | ${test} | ${status} |`).join('\n')}
`;
const row = (g, id) => g.items.find((i) => i.item === id);

test('an item is FULL only when every scenario covering it is proven and names its test', () => {
  const g = gateItems(gatePlan([['AC1', 'test/a.test.js:3', 'green'], ['AC1', 'test/a.test.js:9', 'proven'], ['AC2', 'test/a.test.js:20', 'planned'], ['AC2', '`test/a.test.js:30`', 'green']]));
  assert.deepEqual(row(g, 'AC1'), { item: 'AC1', priority: 'P1', coverage: 'FULL', evidence: ['test/a.test.js:3', 'test/a.test.js:9'] });
  assert.equal(row(g, 'AC2').coverage, 'PARTIAL');
  assert.deepEqual(row(g, 'AC2').evidence, ['test/a.test.js:30']);
});

test('a green scenario without a test location proves nothing', () => {
  const g = gateItems(gatePlan([['AC1', '', 'green'], ['AC2', 'somewhere in tests', 'proven']]));
  assert.equal(row(g, 'AC1').coverage, 'NONE');
  assert.equal(row(g, 'AC2').coverage, 'NONE');
});

test('priority is the item\'s own, raised by a covering scenario, and P0 when nothing gives one', () => {
  const g = gateItems(gatePlan([['AC2', 'test/a.test.js:1', 'green', 'P0'], ['AC1', 'test/a.test.js:2', 'green', 'P3']]));
  assert.equal(row(g, 'AC2').priority, 'P0');
  assert.equal(row(g, 'AC1').priority, 'P1');
  assert.equal(row(g, 'AC3').priority, 'P0');
  assert.equal(row(g, 'AC3').coverage, 'NONE');
});

test('a requirement or rule is as covered as the criteria that cite it', () => {
  const g = gateItems(gatePlan([['AC1', 'test/a.test.js:3', 'green'], ['AC2', 'test/a.test.js:5', 'planned']]));
  assert.equal(row(g, 'D2').coverage, 'FULL');
  assert.equal(row(g, 'R3').coverage, 'PARTIAL');
  assert.equal(row(g, 'R3').priority, 'P1');
  assert.equal(row(g, 'R4').coverage, 'NONE');
  assert.deepEqual(g.items.map((i) => i.item), ['AC1', 'AC2', 'AC3', 'R3', 'D2', 'R4']);
});

test('the same plan always prints the same tables, and the gate script accepts them', async () => {
  const text = gatePlan([['AC1', 'tests/a.test.js:3', 'green'], ['AC2', 'tests/a.test.js:5', 'green'], ['AC3', 'tests/a.test.js:7', 'proven']]);
  assert.equal(gateTables(text), gateTables(text));
  const { parseGate } = await import('../skills/dybs-gate/scripts/dybs-gate.mjs');
  const parsed = parseGate(`---\ntask: t\nupdated: 2026-11-14\ncommit: abc1234\n---\n\n# Gate: t\n\n${gateTables(text)}\n## Waivers\n\n| Item | Reason | Approved by | Approved | Expires |\n|---|---|---|---|---|\n\n## Decision\n`);
  assert.deepEqual(parsed.problems, []);
  assert.equal(parsed.items.length, 6);
  assert.equal(parsed.risks.length, 1);
  assert.match(gateTables(text), /\| risk-1 it leaks badly often \| security \| 3 \| 3 \| 9 \| open \|/);
});

test('items refuses a task folder without a test plan', () => {
  const { dir } = project();
  execFileSync('rm', [join(dir, 'test-plan.md')]);
  const r = run('items', dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no test-plan\.md/);
});

// --- Field run 2026-11-14: the gate step wrote "PASS. Coverage: ..." and the loop ran the gate three times ---

test('the decision is read however the gate step phrased it, and never from a gate that was not computed', () => {
  for (const d of ['Decision: PASS', '**Decision:** PASS (computed)', 'PASS. Coverage: 100% overall, P0 100%.', 'The script says: CONCERNS']) {
    assert.ok(['PASS', 'CONCERNS'].includes(gateDecision(`## Decision\n\n${d}\n`)), d);
  }
  assert.equal(gateDecision('## Decision\n\nDecision: not computed (no gate script). It would PASS.\n'), null);
  assert.equal(gateDecision('## Decision\n\nSTALE: uncommitted changes. Last time it said PASS.\n'), null);
  assert.equal(gateDecision('## Items\n\nPASS\n\n## Decision\n\n'), null);
});

test("the gate script's own answer wins over what gate.md says", () => {
  const f = { task: task({ criteria: 5, status: 'review' }), testPlan: donePlan, review: review(), gate: gateMd('PASS') };
  assert.equal(step({ ...f, gateDecision: 'FAIL' }), 'stop:gate-fail');
  assert.equal(step({ ...f, gateDecision: null }), 'gate');
  assert.equal(step({ ...f, gate: gateMd('FAIL'), gateDecision: 'PASS' }), 'pr');
});

test('a gate or PR step that ran twice without its result stops instead of running a third time', () => {
  const f = { task: task({ criteria: 5, status: 'review' }), testPlan: donePlan, review: review(), gate: gateMd('not computed') };
  assert.equal(step({ ...f, log: logMd(['gate', 'done']) }), 'gate');
  assert.equal(step({ ...f, log: logMd(['gate', 'done'], ['gate', 'done']) }), 'stop:no-progress');
  const g = { task: task({ status: 'review' }), review: review(), log: logMd(['pr', 'done'], ['pr', 'done']) };
  assert.equal(step(g), 'stop:no-progress');
});

test('next asks the installed gate script, so a stale gate is computed again and a real PASS moves on', async () => {
  const { committedGate } = await import('./gate-repo.mjs');
  const gateText = `---\ntask: t\nupdated: 2026-11-14\n---\n\n# Gate: t\n\n## Items\n\n| Item | Priority | Coverage | Evidence | Security |\n|---|---|---|---|---|\n| AC1 | P0 | FULL | tests/a.test.js:3 | no |\n\n## Risks\n\n| Risk | Category | P | I | Score | Status |\n|---|---|---|---|---|---|\n\n## Waivers\n\n| Item | Reason | Approved by | Approved | Expires |\n|---|---|---|---|---|\n\n## Decision\n\nIt went fine.\n`;
  const files = { 'tests/a.test.js': 'test\n'.repeat(60), 'dybs/work/t/task.md': task({ criteria: 5, status: 'review' }), 'dybs/work/t/test-plan.md': donePlan, 'dybs/work/t/review.md': review() };
  const { repo } = committedGate(gateText, files);
  const dir = join(repo, 'dybs/work/t');
  assert.equal(JSON.parse(run('next', dir, '--json').stdout).step, 'pr');
  writeFileSync(join(repo, 'tests/a.test.js'), 'changed\n'.repeat(60));
  assert.equal(JSON.parse(run('next', dir, '--json').stdout).step, 'gate');
});

// --- Codex review on the Dybs app's copy of this rule, 2026-11-14: both held here too ---

test('a gate FAIL stops for the human even while a scenario is still planned', () => {
  const f = { task: task({ criteria: 5, status: 'review' }), testPlan: plan({ scenarios: 2 }), review: review(), gate: gateMd('FAIL') };
  assert.equal(step(f), 'stop:gate-fail');
  assert.equal(step({ ...f, task: task({ criteria: 5, status: 'building' }) }), 'stop:gate-fail');
});

test('a test plan without a single scenario is planned again, once, and never built from', () => {
  const f = { task: task({ criteria: 5 }), testPlan: '# Test plan: t\n\nNothing yet.\n' };
  assert.equal(step(f), 'test-plan');
  assert.equal(step({ ...f, log: logMd(['test-plan', 'done'], ['test-plan', 'done']) }), 'stop:no-progress');
});

// --- Codex review of PR 9, 2026-11-14 ---

test('a recorded FAIL still stops when the gate can no longer be computed', () => {
  // The evidence changed after the FAIL, so the gate script gives no decision (null).
  const f = { task: task({ criteria: 5, status: 'review' }), testPlan: plan({ scenarios: 2 }), review: review({ open: 1 }), gate: gateMd('FAIL') };
  assert.equal(step({ ...f, gateDecision: null }), 'stop:gate-fail');
  assert.equal(step({ ...f, testPlan: donePlan, review: review(), gateDecision: null }), 'stop:gate-fail');
  // A new computed verdict replaces it; a stale gate that never failed is computed again.
  assert.equal(step({ ...f, testPlan: donePlan, review: review(), gateDecision: 'PASS' }), 'pr');
  assert.equal(step({ ...f, testPlan: donePlan, review: review(), gate: gateMd('PASS'), gateDecision: null }), 'gate');
});

test('the lane counts every file the task names, also the ones it will create', () => {
  const { dir } = project({ files: ['src/a.js'] });
  execFileSync('rm', [join(dir, 'test-plan.md')]);
  writeFileSync(join(dir, 'task.md'), task({ files: ['src/a.js', 'src/new-one.js', 'src/new-two.js'] }));
  assert.equal(JSON.parse(run('next', dir, '--json').stdout).step, 'test-plan');
  writeFileSync(join(dir, 'task.md'), task({ files: ['src/a.js', 'src/new-one.js'] }));
  assert.equal(JSON.parse(run('next', dir, '--json').stdout).step, 'build');
});

test('a planned P3 scenario is not pending work: the task moves on without it', () => {
  const lines = plan({ scenarios: 2 }).split('\n');
  const rowsAt = lines.map((l, i) => (l.startsWith('| t-UNIT-') ? i : -1)).filter((i) => i >= 0);
  lines[rowsAt[0]] = lines[rowsAt[0]].replace('| planned |', '| green |');
  lines[rowsAt[1]] = lines[rowsAt[1]].replace('| P1 |', '| P3 |');
  const p3 = lines.join('\n');
  const sc = scenarios(p3);
  assert.equal(sc.planned + sc.optional, 1, JSON.stringify(sc));
  assert.equal(sc.optional, 1);
  assert.equal(step({ task: task({ criteria: 5, status: 'review' }), testPlan: p3 }), 'review');
});

test('a build that keeps reporting done without getting ready for review stops', () => {
  const f = { task: task({ criteria: 5, status: 'review' }), testPlan: plan({ scenarios: 1 }) };
  const done = (n) => logMd(...Array.from({ length: n }, () => ['build', 'done']));
  assert.equal(step({ ...f, log: done(MAX_BUILDS - 1) }), 'build');
  assert.equal(step({ ...f, log: done(MAX_BUILDS) }), 'stop:no-progress');
});

test('a test path in a code span is one location, spaces and commas included, and is printed back in its span', async () => {
  assert.deepEqual(testLocations('`tests/api cases.test.js:2`, tests/b.test.js:9; `tests/a,b.test.js:4`'), ['tests/api cases.test.js:2', 'tests/a,b.test.js:4', 'tests/b.test.js:9']);
  assert.deepEqual(testLocations('cases.test.js see line 2'), []);
  const text = gatePlan([['AC1', '`tests/api cases.test.js:2`', 'green'], ['AC2', 'tests/b.test.js:5', 'green'], ['AC3', 'tests/b.test.js:7', 'proven']]);
  const g = gateItems(text);
  assert.deepEqual(row(g, 'AC1').evidence, ['tests/api cases.test.js:2']);
  assert.match(gateTables(text), /\| AC1 \| P1 \| FULL \| `tests\/api cases\.test\.js:2` \| no \|/);
  // The gate script reads the printed cell as the same single location.
  const { locations } = await import('../skills/dybs-gate/scripts/dybs-gate.mjs');
  assert.deepEqual(locations('`tests/api cases.test.js:2`'), ['tests/api cases.test.js:2']);
});

// --- Codex review of PR 9, round 2 ---

test('files without an extension count: a Dockerfile, a dotfile, a folder path, a lone list item', () => {
  assert.equal(taskInfo(task({ files: ['Dockerfile', 'Makefile', 'src/a.js'] })).lane, 'full');
  assert.equal(taskInfo(task({ files: ['.gitignore', 'bin/run', 'src/a.js'] })).lane, 'full');
  assert.equal(taskInfo(task({ files: ['Dockerfile', 'src/a.js'] })).lane, 'fast');
});

test('a function name in a code span is not a file', () => {
  const t = task({ files: ['src/a.js'] }).replace('## Touches\n', '## Touches\n\nChange `revokeInvite(id, userId)` and `redeemInvite`, keep `_reset` as it is.\n');
  assert.equal(taskInfo(t).lane, 'fast');
  const p = plan({ files: ['src/a.js'] }).replace('In scope:', 'In scope: `createInvite`, `redeemInvite`, `revokeInvite`, `_reset` in');
  assert.ok(!score(p).reasons.some((r) => /files in scope/.test(r)), score(p).reasons.join('; '));
});

test('an extensionless file that exists in the project counts, with its lines', () => {
  const { dir, root } = project({ files: ['src/a.js'] });
  mkdirSync(join(root, 'scripts'), { recursive: true });
  writeFileSync(join(root, 'deploy'), 'x\n'.repeat(700));
  execFileSync('rm', [join(dir, 'test-plan.md')]);
  writeFileSync(join(dir, 'task.md'), task({ files: ['src/a.js'] }).replace('## Touches\n', '## Touches\n\nAlso the `deploy` script.\n'));
  assert.equal(JSON.parse(run('next', dir, '--json').stdout).step, 'test-plan');
});

test('the gate may run again after the evidence changed, however often it ran before', () => {
  const f = { task: task({ criteria: 5, status: 'review' }), testPlan: donePlan, review: review({ round: 3 }), gate: gateMd('PASS'), gateDecision: null };
  const earlier = [['gate', 'done'], ['gate', 'done'], ['build', 'done'], ['review', 'done']];
  assert.equal(step({ ...f, log: logMd(...earlier) }), 'gate');
  assert.equal(step({ ...f, log: logMd(...earlier, ['gate', 'done']) }), 'gate');
  assert.equal(step({ ...f, log: logMd(...earlier, ['gate', 'done'], ['gate', 'done']) }), 'stop:no-progress');
});

test('an escalated build is told to take up the stuck scenarios', () => {
  const t = readFileSync(join(SKILLS_SRC, 'dybs-build', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(t, /Stuck from an earlier run:\*\* scenarios with Status `stuck`/);
  assert.match(t, /set the scenario back to `planned` and take it up again/);
});

test('the quality harness still ships the task its spec axis reads', () => {
  const t = readFileSync(join(SKILLS_SRC, '..', 'tests/harness/invites/dybs/work/revoke-invite/task.md'), 'utf8');
  assert.match(t, /## Acceptance/);
  assert.match(readFileSync(join(SKILLS_SRC, '..', 'tests/harness/loop.sh'), 'utf8'), /rm -rf "\$W\/dybs\/work\/\$task"/);
});

// --- The project's own way of working (dybs/context/working.md) ---

test('a project without pull requests goes from the gate to the merge, with no PR step', () => {
  const f = { task: task({ status: 'review' }), review: review() };
  assert.equal(step({ ...f, pullRequests: 'per-task' }), 'pr');
  assert.equal(step({ ...f, pullRequests: 'none' }), 'stop:merge');
  assert.match(next({ ...f, pullRequests: 'none' }).detail, /no pull requests/);
  // The gate still comes first in the full lane.
  assert.equal(step({ task: task({ criteria: 5, status: 'review' }), testPlan: donePlan, review: review(), pullRequests: 'none' }), 'gate');
});

test('next reads the pull request policy from working.md, and works without the doc', () => {
  const { root, dir } = project();
  execFileSync('rm', [join(dir, 'test-plan.md')]);
  writeFileSync(join(dir, 'task.md'), task({ status: 'review' }));
  writeFileSync(join(dir, 'review.md'), review());
  assert.equal(JSON.parse(run('next', dir, '--json').stdout).step, 'pr');
  mkdirSync(join(root, 'dybs/context'), { recursive: true });
  writeFileSync(join(root, 'dybs/context/working.md'), '---\ndoc: working\npull-requests: None\n---\n\n# How we work\n');
  assert.equal(JSON.parse(run('next', dir, '--json').stdout).reason, 'merge');
});

test('a full-lane task merged without its plan, review or gate is closed by running them, never by skipping', () => {
  const read = (p) => readFileSync(join(SKILLS_SRC, p), 'utf8').replace(/\s+/g, ' ');
  const done = read('dybs-done/SKILL.md');
  assert.match(done, /A full-lane task merged without its test plan, review or gate is the same case/);
  assert.match(done, /The task is done only when its gate holds for what was merged\./);
  const plan = read('dybs-test-plan/SKILL.md');
  assert.match(plan, /## When the code is already built/);
  assert.match(plan, /Status `existing`, only after you ran the test and saw it pass\. Never from reading it alone\./);
  assert.match(plan, /A scenario no test proves stays `planned`\. Do not write the test here/);
  assert.match(plan, /and to `dybs-tests` for what is `existing`/);
  assert.match(read('dybs-tests/SKILL.md'), /A scenario with Status `existing`/);
});

test('a human decision written into a task saves the board, though no step logs it', () => {
  for (const s of QUALITY) {
    const q = readFileSync(join(SKILLS_SRC, s, 'quality.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(q, /A decision is not a step, so no `log` saves the board after it\./, s);
    assert.match(q, /status 'dybs\/work' --save` right after/, s);
  }
});

test('dybs-build marks a covered risk mitigated and takes up a task already in review', () => {
  const b = readFileSync(join(SKILLS_SRC, 'dybs-build/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(b, /set that risk's Status to `mitigated`: the gate counts every risk still `open`/);
  assert.match(b, /If it says `review` \(a fix round after a review, or a plan written after the build\), set it to `building` too/);
});

// --- A plan written after the build (decision 0016): existing tests are proven by the router's order ---

test('a plan written after the build: existing tests go to dybs-tests before the review', () => {
  const retro = plan({ scenarios: 2 }).replaceAll('| planned |', '| existing |');
  assert.equal(step({ task: task({ status: 'review' }), testPlan: retro }), 'tests');
  assert.equal(next({ task: task({ status: 'review' }), testPlan: retro }).skill, 'dybs-tests');
  // Proven: on to the review as usual.
  assert.equal(step({ task: task({ status: 'review' }), testPlan: retro.replaceAll('| existing |', '| proven |') }), 'review');
});

test('planned work is built first, then the existing tests are proven', () => {
  const mixed = plan({ scenarios: 2 }).replace('| planned |', '| existing |');
  assert.equal(step({ task: task({ status: 'review' }), testPlan: mixed }), 'build');
  assert.equal(step({ task: task({ status: 'review' }), testPlan: mixed.replaceAll('| planned |', '| green |') }), 'tests');
});

test('dybs-tests that keeps leaving existing tests unproven stops for the human', () => {
  const retro = plan({ scenarios: 2 }).replaceAll('| planned |', '| existing |');
  const twice = ['- 2026-11-29T10:00Z | tests | done', '- 2026-11-29T10:10Z | tests | done'].join('\n');
  assert.equal(step({ task: task({ status: 'review' }), testPlan: retro, log: twice }), 'stop:no-progress');
});

test('an existing test is not evidence for the gate until it is proven', () => {
  const retro = ['## Acceptance criteria', '', '- **AC1** (P0, R1): given a, when b, then c', '', '## Scenarios', '',
    '| Id | Priority | Level | Seam | Given / when / then | Covers | Test | Status |', '|---|---|---|---|---|---|---|---|',
    '| t-UNIT-1 | P1 | unit | x | g | AC1 | `tests/a.test.js:1` | existing |', ''].join('\n');
  assert.match(gateTables(retro), /\| AC1 \| P0 \| NONE \|/);
  assert.match(gateTables(retro.replace('| existing |', '| proven |')), /\| AC1 \| P0 \| FULL \| tests\/a\.test\.js:1 \|/);
});

test("dybs-tests rebuilds when a test runs built output, and keeps the plan's test locations current", () => {
  const t = readFileSync(join(SKILLS_SRC, 'dybs-tests/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(t, /rebuild after breaking the code, or the test stays green for the wrong reason/);
  assert.match(t, /bring every `path:line` in the Test column up to date: the gate reads them as evidence/);
});

test("a later review round checks each closed finding by reverting its fix in a throwaway copy", () => {
  const r = readFileSync(join(SKILLS_SRC, 'dybs-review/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(r, /in a throwaway copy of the tree \(never the working tree\), revert that one fix and run the test the finding names\. It must fail/);
});

test('after the round cap, the human can allow more rounds for one task with max-rounds', () => {
  const capped = review({ open: 2, round: 3 });
  assert.equal(step({ task: task({ status: 'review' }), review: capped }), 'stop:review-rounds');
  assert.match(next({ task: task({ status: 'review' }), review: capped }).detail, /set max-rounds in review\.md's frontmatter/);
  const raised = capped.replace('round: 3', 'round: 3\nmax-rounds: 4');
  assert.equal(step({ task: task({ status: 'review' }), review: raised }), 'build');
  // The fixes make the review stale: the fourth round runs, a fifth does not.
  assert.equal(step({ task: task({ status: 'review' }), review: raised.replace('status: current', 'status: stale') }), 'review');
  const round4 = raised.replace('round: 3', 'round: 4');
  assert.equal(step({ task: task({ status: 'review' }), review: round4 }), 'stop:review-rounds');
});

test('max-rounds never lowers the cap and never passes the limit', () => {
  assert.equal(findings(review({ round: 1 }).replace('round: 1', 'round: 1\nmax-rounds: 2')).maxRounds, 3);
  assert.equal(findings(review({ round: 1 }).replace('round: 1', 'round: 1\nmax-rounds: 99')).maxRounds, 6);
  assert.equal(findings(review({ round: 1 }).replace('round: 1', 'round: 1\nmax-rounds: lots')).maxRounds, 3);
});

test('an existing P3 is optional: it does not hold the task once the rest is proven', () => {
  const p3 = plan({ scenarios: 2 }).replace('| t-UNIT-1 | P1 |', '| t-UNIT-1 | P3 |').replace('| planned |', '| existing |').replace('| planned |', '| proven |');
  assert.equal(scenarios(p3).existing, 0);
  assert.equal(scenarios(p3).optional, 1);
  assert.equal(step({ task: task({ status: 'review' }), testPlan: p3 }), 'review');
});

test('dybs-tests marks an existing review stale when it changed a test', () => {
  const t = readFileSync(join(SKILLS_SRC, 'dybs-tests/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(t, /A test you changed is new evidence: when the task already has a `review\.md`, set `status: stale`/);
});

test("a plan has a place for the human's open questions, and a decided change to an asserted behaviour is never quiet", () => {
  const q = readFileSync(join(SKILLS_SRC, 'dybs-test-plan/quality.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(q, /\*\*Open questions:\*\* what only the human can answer/);
  assert.match(readFileSync(join(SKILLS_SRC, 'dybs-test-plan/template.md'), 'utf8'), /^## Open questions$/m);
  const b = readFileSync(join(SKILLS_SRC, 'dybs-build/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(b, /a human decision that changes behaviour an existing test asserts: change that assertion to the decided behaviour, name the decision in the test and in the plan/);
});

// --- Comments are read as Markdown reads them (gap 16) ---

test('a comment marker inside a code span or a sentence hides nothing', async () => {
  const { visible } = await import('../skills/dybs-task/scripts/dybs-route.mjs');
  const p = plan({ scenarios: 2 })
    .replace('## Risks', 'A decision holding `<!--` must not hide what follows.\n\n## Risks')
    + '\nA later note on `-->` in a code span.\n';
  assert.match(p, /`<!--`/);
  assert.equal(scenarios(p).total, 2);
  assert.equal(scenarios(p).planned, 2);
  assert.match(visible('text <!-- not a comment --> more'), /not a comment/);
});

test('a real comment still hides its lines: one line, several, indented, never closed', async () => {
  const { visible } = await import('../skills/dybs-task/scripts/dybs-route.mjs');
  assert.equal(visible('<!-- one line -->\nkept').trim(), 'kept');
  assert.equal(visible('a\n<!-- start\n- [ ] **V1** hidden\nend -->\nb').replace(/\n+/g, ' ').trim(), 'a b');
  assert.equal(visible('   <!-- three spaces in -->\nkept').trim(), 'kept');
  assert.equal(visible('kept\n<!-- never closed\n- [ ] **V1** hidden').trim(), 'kept');
  const rv = ['## Spec', '', '- [ ] **P1** open, cites `<!--`', '- [ ] **P2** also open `-->`', ''].join('\n');
  assert.equal(findings(rv).open, 2);
});

test('the template comments are still hidden, so a fresh plan counts no scenarios', () => {
  const tpl = readFileSync(join(SKILLS_SRC, 'dybs-test-plan/template.md'), 'utf8');
  assert.equal(scenarios(tpl).total, 0);
});

test('a fence marker inside a comment opens nothing; a comment marker inside a fence is code', async () => {
  const { visible } = await import('../skills/dybs-task/scripts/dybs-route.mjs');
  const fenceInComment = ['<!-- an example:', '```', '-->', 'kept', '```js', 'code', '```', 'after'].join('\n');
  assert.deepEqual(visible(fenceInComment).split('\n').filter(Boolean), ['kept', 'after']);
  const commentInFence = ['```', '<!--', '```', 'kept'].join('\n');
  assert.deepEqual(visible(commentInFence).split('\n').filter(Boolean), ['kept']);
  const p = plan({ scenarios: 1 }).replace('## Risks', '<!-- e.g.\n```\n-->\n\n## Risks') + '\n```\nexample\n```\n';
  assert.equal(scenarios(p).total, 1);
});

test('next says a step that gave up runs one tier up, not one model up', () => {
  const { dir } = project();
  execFileSync('rm', [join(dir, 'test-plan.md')]);
  writeFileSync(join(dir, 'task.md'), task());
  writeFileSync(join(dir, 'log.md'), logMd(['build', 'stuck']));
  const out = run('next', dir).stdout;
  assert.match(out, /^Next: dybs-build \(one tier up: it gave up once\)/);
  assert.doesNotMatch(out, /model up/);
});
