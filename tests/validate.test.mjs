import { test } from 'node:test';
import { unprivileged, UNPRIVILEGED_SKIP } from './unprivileged.mjs';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, cpSync, writeFileSync, rmSync, existsSync, symlinkSync, mkdirSync, chmodSync, statSync, renameSync, readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DOCS, ORDER, MANUAL_RULES, validateDoc, validateProject, depthFor, acceptDoc, acceptedHash, nextStep, main, headings, setSettings } from '../skills/dybs-start/scripts/dybs-validate.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE = join(ROOT, 'tests/fixtures/sample-project');

// Where each doc's template lives. Keeps templates and the validator contract in step.
const TEMPLATES = {
  project: 'skills/dybs-start/assets/project.md',
  map: 'skills/dybs-discover/map-template.md',
  sketch: 'skills/dybs-discover/sketch-template.md',
  decide: 'skills/dybs-discover/decide-template.md',
  prd: 'skills/dybs-prd/template.md',
  scope: 'skills/dybs-scope/template.md',
  domain: 'skills/dybs-domain/template.md',
  architecture: 'skills/dybs-architecture/template.md',
  ux: 'skills/dybs-ux/template.md',
  ui: 'skills/dybs-ui/template.md',
  working: 'skills/dybs-working/template.md',
};

function copySample() {
  const dir = mkdtempSync(join(tmpdir(), 'dybs-'));
  cpSync(SAMPLE, dir, { recursive: true });
  return dir;
}

function edit(dir, file, fn) {
  const p = join(dir, 'dybs', file);
  writeFileSync(p, fn(readFileSync(p, 'utf8')));
}

test('every doc in ORDER has a template', () => {
  assert.deepEqual(Object.keys(TEMPLATES).sort(), [...ORDER].sort());
});

for (const name of ORDER) {
  test(`template for ${name} has every required section and fits the cap`, () => {
    const text = readFileSync(join(ROOT, TEMPLATES[name]), 'utf8');
    const r = validateDoc(name, text);
    const sectionErrors = r.errors.filter((e) => e.startsWith('missing section') || e.includes('words, cap'));
    assert.deepEqual(sectionErrors, []);
    assert.ok(r.warnings.some((w) => w.includes('placeholder')), 'a fresh template should still flag placeholders');
  });
}

test('sample project passes', () => {
  const report = validateProject(SAMPLE);
  assert.equal(report.ok, true, JSON.stringify(report.results, null, 2));
});

test('missing dybs folder is fatal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dybs-'));
  const report = validateProject(dir);
  assert.equal(report.ok, false);
  assert.match(report.fatal, /dybs-start/);
  rmSync(dir, { recursive: true });
});

test('missing section is an error', () => {
  const dir = copySample();
  edit(dir, 'context/scope.md', (t) => t.replace('## Out', '## Excluded'));
  const r = validateProject(dir).results.find((x) => x.name === 'scope');
  assert.ok(r.errors.some((e) => e.includes('"## Out"')));
  rmSync(dir, { recursive: true });
});

test('over the word cap is an error', () => {
  const dir = copySample();
  edit(dir, 'context/scope.md', (t) => t + '\n' + 'word '.repeat(DOCS.scope.maxWords.quick));
  const r = validateProject(dir).results.find((x) => x.name === 'scope');
  assert.ok(r.errors.some((e) => e.includes('cap is')));
  rmSync(dir, { recursive: true });
});

test('HTML comments do not count toward the cap', () => {
  const dir = copySample();
  edit(dir, 'context/scope.md', (t) => t + `\n<!-- ${'guidance '.repeat(DOCS.scope.maxWords.thorough)} -->\n`);
  const r = validateProject(dir).results.find((x) => x.name === 'scope');
  assert.deepEqual(r.errors, []);
  rmSync(dir, { recursive: true });
});

test('accepted without an accepted date is an error', () => {
  const dir = copySample();
  edit(dir, 'context/prd.md', (t) => t.replace(/^accepted: .*\n/m, ''));
  const r = validateProject(dir).results.find((x) => x.name === 'prd');
  assert.ok(r.errors.some((e) => e.includes('accepted: YYYY-MM-DD')));
  rmSync(dir, { recursive: true });
});

test('placeholder is a warning in a draft and an error once accepted', () => {
  const dir = copySample();
  edit(dir, 'context/ui.md', (t) => t + '\nTODO pick a font\n');
  edit(dir, 'context/ux.md', (t) => t + '\nTBD\n');
  const results = validateProject(dir).results;
  const ui = results.find((x) => x.name === 'ui');
  const ux = results.find((x) => x.name === 'ux');
  assert.deepEqual(ui.errors, []);
  assert.ok(ui.warnings.some((w) => w.includes('placeholder')));
  assert.ok(ux.errors.some((e) => e.includes('placeholder')));
  rmSync(dir, { recursive: true });
});

test('wrong doc name in frontmatter is an error', () => {
  const dir = copySample();
  edit(dir, 'context/ux.md', (t) => t.replace('doc: ux', 'doc: ui'));
  const r = validateProject(dir).results.find((x) => x.name === 'ux');
  assert.ok(r.errors.some((e) => e.includes('"doc" must be "ux"')));
  rmSync(dir, { recursive: true });
});

test('skipped docs are not required', () => {
  const dir = copySample();
  rmSync(join(dir, 'dybs/context/ui.md'));
  edit(dir, 'project.md', (t) => t.replace(/^skip:.*$/m, 'skip: ui'));
  const r = validateProject(dir).results.find((x) => x.name === 'ui');
  assert.equal(r.status, 'skipped');
  assert.equal(existsSync(join(dir, 'dybs/context/ui.md')), false);
  rmSync(dir, { recursive: true });
});

test('missing doc is reported as missing, not as an error', () => {
  const dir = copySample();
  rmSync(join(dir, 'dybs/context/domain.md'));
  const report = validateProject(dir);
  assert.equal(report.results.find((x) => x.name === 'domain').status, 'missing');
  assert.equal(report.ok, true);
  rmSync(dir, { recursive: true });
});

test('packaged README stays in step with the validator order', () => {
  const readme = readFileSync(join(ROOT, 'skills/dybs-start/assets/README.md'), 'utf8');
  assert.match(readme, new RegExp(ORDER.join(', ')));
});

test('depth: unset means quick; project depth and per-doc lists override', () => {
  assert.equal(depthFor('prd', {}), 'quick');
  assert.equal(depthFor('prd', { depth: 'thorough' }), 'thorough');
  assert.equal(depthFor('ui', { depth: 'thorough', quick: 'ui, ux' }), 'quick');
  assert.equal(depthFor('architecture', { depth: 'quick', thorough: 'architecture' }), 'thorough');
  assert.equal(depthFor('prd', { depth: 'nonsense' }), 'quick');
});

test('thorough depth allows a longer doc than quick', () => {
  const dir = copySample();
  const extra = 'word '.repeat(DOCS.scope.maxWords.quick);
  edit(dir, 'context/scope.md', (t) => t + '\n' + extra);
  const quick = validateProject(dir).results.find((x) => x.name === 'scope');
  assert.ok(quick.errors.some((e) => e.includes('quick cap')));
  edit(dir, 'project.md', (t) => t.replace(/^skip:.*$/m, 'skip:\nthorough: scope'));
  // The project setting alone does not raise the cap: the doc must say it
  // was written at thorough depth.
  const requested = validateProject(dir).results.find((x) => x.name === 'scope');
  assert.equal(requested.requestedDepth, 'thorough');
  assert.ok(requested.errors.some((e) => e.includes('quick cap')));
  edit(dir, 'context/scope.md', (t) => t.replace('status: accepted', 'status: accepted\ndepth: thorough'));
  const thorough = validateProject(dir).results.find((x) => x.name === 'scope');
  assert.deepEqual(thorough.errors, []);
  rmSync(dir, { recursive: true });
});

test('an invalid depth in a doc is an error', () => {
  const dir = copySample();
  edit(dir, 'context/prd.md', (t) => t.replace('status: accepted', 'status: accepted\ndepth: deep'));
  const r = validateProject(dir).results.find((x) => x.name === 'prd');
  assert.ok(r.errors.some((e) => e.includes('"depth"')));
  rmSync(dir, { recursive: true });
});

// Each manual rule is broken on its own in an otherwise valid doc; the
// validator must report exactly that rule. This is what keeps checking by
// hand and the validator equivalent, not just similar text.
const VALID_PRD = readFileSync(join(SAMPLE, 'dybs/context/prd.md'), 'utf8');
const VALID_PROJECT = readFileSync(join(SAMPLE, 'dybs/project.md'), 'utf8');
// Rules that only apply to project.md are broken there instead.
const BREAK_PROJECT = {
  'doc-lists': (t) => t.replace(/^skip:.*$/m, 'skip:\nthorough: archtecture'),
  'checkins': (t) => t.replace('checkins: each-doc', 'checkins: en'),
  'mode': (t) => t.replace('checkins: each-doc', 'checkins: each-doc\nmode: engineer'),
};
const VALID_WORKING = readFileSync(join(SAMPLE, 'dybs/context/working.md'), 'utf8');
// Rules that only apply to working.md are broken there.
const BREAK_WORKING = {
  'working-settings': (t) => t.replace('pull-requests: per-task', 'pull-requests: always'),
};
const BREAK = {
  ...BREAK_WORKING,
  'frontmatter': (t) => t.replace(/^---[\s\S]*?---\n/, ''),
  'doc-name': (t) => t.replace('doc: prd', 'doc: scope'),
  'status': (t) => t.replace('status: accepted', 'status: done'),
  'updated': (t) => t.replace(/updated: .*/, 'updated: yesterday'),
  'accepted-date': (t) => t.replace(/^accepted: .*\n/m, ''),
  'sections': (t) => t.replace('## Goals', '## Aims'),
  'depth': (t) => t.replace('status: accepted', 'status: accepted\ndepth: deep'),
  'cap': (t) => t + '\n' + 'word '.repeat(DOCS.prd.maxWords.quick),
  'accepted-hash': (t) => t.replace('status: accepted', 'status: accepted\naccepted-hash: 000000000000'),
  'html': (t) => t + '\n<div>\nhidden\n</div>\n',
  'placeholder': (t) => t + '\nTODO\n',
  'advice': (t) => t + '\n## Worth adding\n\n- **Frontend?** Only the service is described.\n- **Database design?** No tables yet.\n- **Where does it run?** Nothing on deploys.\n- **Backups?** Nothing on restores.\n',
  'waiting': (t) => t + '\n- **Waiting on Anna** (since 2026-11-18): May we keep salaries? Ask: does finance allow it?\n',
  ...BREAK_PROJECT,
};

test('every manual rule has a breaking fixture, and the fixtures cover nothing else', () => {
  assert.deepEqual(Object.keys(BREAK).sort(), MANUAL_RULES.map((r) => r.id).sort());
});

for (const rule of MANUAL_RULES) {
  test(`validator enforces manual rule "${rule.id}"`, () => {
    const [doc, valid] = rule.id in BREAK_PROJECT ? ['project', VALID_PROJECT] : rule.id in BREAK_WORKING ? ['working', VALID_WORKING] : ['prd', VALID_PRD];
    assert.deepEqual(validateDoc(doc, valid).rules, [], 'baseline must be valid');
    const r = validateDoc(doc, BREAK[rule.id](valid));
    if (rule.id === 'frontmatter') assert.ok(r.rules.includes('frontmatter'));
    else assert.deepEqual(r.rules, [rule.id]);
  });
}

test('validate reports ok, complete and accepted separately', () => {
  const report = validateProject(SAMPLE);
  assert.equal(report.ok, true);
  assert.equal(report.complete, true);
  assert.equal(report.accepted, false); // ui.md is still a draft
  const dir = copySample();
  rmSync(join(dir, 'dybs/context/ui.md'));
  const partial = validateProject(dir);
  assert.equal(partial.ok, true);
  assert.equal(partial.complete, false);
  rmSync(dir, { recursive: true });
});

// --- review findings on PR #2 ---

test('a quick doc in a thorough project needs deepening and is not reported as thorough', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace(/^skip:.*$/m, 'skip:\ndepth: thorough'));
  edit(dir, 'context/prd.md', (t) => t.replace('status: accepted', 'status: accepted\ndepth: quick'));
  const report = validateProject(dir);
  const prd = report.results.find((x) => x.name === 'prd');
  assert.equal(prd.requestedDepth, 'thorough');
  assert.equal(prd.documentDepth, 'quick');
  assert.equal(prd.needsDeepening, true);
  assert.equal(report.atRequestedDepth, false);
  assert.ok(report.deepen.includes('prd'));
  // project.md's own depth key is the setting, never a doc to deepen
  assert.equal(report.results.find((x) => x.name === 'project').needsDeepening, false);
  rmSync(dir, { recursive: true });
});

test('a doc without a written depth is not assumed thorough', () => {
  const r = validateDoc('prd', readFileSync(join(SAMPLE, 'dybs/context/prd.md'), 'utf8'), 'thorough');
  assert.equal(r.documentDepth, null);
  assert.equal(r.needsDeepening, true);
});

test('the word cap follows the depth the doc was written at', () => {
  const long = (depth) => readFileSync(join(SAMPLE, 'dybs/context/scope.md'), 'utf8')
    .replace('status: accepted', `status: accepted\ndepth: ${depth}`) + '\n' + 'word '.repeat(DOCS.scope.maxWords.quick);
  // deepened doc in a quick project: thorough cap applies, no error
  assert.deepEqual(validateDoc('scope', long('thorough'), 'quick').rules, []);
  // quick doc in a thorough project: quick cap still applies
  assert.deepEqual(validateDoc('scope', long('quick'), 'thorough').rules, ['cap']);
});

test('deepening a single doc: listed under thorough, written thorough, nothing left to deepen', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace(/^skip:.*$/m, 'skip:\nthorough: prd'));
  edit(dir, 'context/prd.md', (t) => t.replace('status: accepted', 'status: draft\ndepth: thorough'));
  const prd = validateProject(dir).results.find((x) => x.name === 'prd');
  assert.equal(prd.requestedDepth, 'thorough');
  assert.equal(prd.needsDeepening, false);
  rmSync(dir, { recursive: true });
});

test('acceptance lifecycle: accepted, changed, back to draft, accepted again', () => {
  const dir = copySample();
  const read = () => readFileSync(join(dir, 'dybs/context/prd.md'), 'utf8');
  const result = () => validateProject(dir).results.find((x) => x.name === 'prd');
  assert.equal(acceptDoc(dir, 'prd', '2026-10-04').ok, true);
  assert.match(read(), /^accepted-hash: [0-9a-f]{12}$/m);
  assert.deepEqual(result().errors, []);
  edit(dir, 'context/prd.md', (t) => t.replace('without having to nag', 'and get reminded'));
  assert.deepEqual(result().rules, ['accepted-hash']);
  edit(dir, 'context/prd.md', (t) => t.replace('status: accepted', 'status: draft').replace(/^accepted.*\n/gm, ''));
  assert.equal(result().status, 'draft');
  assert.deepEqual(result().errors, []);
  assert.equal(acceptDoc(dir, 'prd', '2026-10-05').ok, true);
  assert.equal(result().status, 'accepted');
  assert.deepEqual(result().errors, []);
  rmSync(dir, { recursive: true });
});

test('--accept refuses a doc that would not validate as accepted', () => {
  const dir = copySample();
  edit(dir, 'context/ui.md', (t) => t + '\nTODO pick a font\n');
  const r = acceptDoc(dir, 'ui');
  assert.equal(r.ok, false);
  assert.match(readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8'), /status: draft/);
  rmSync(dir, { recursive: true });
});

test('acceptedHash ignores line endings and bookkeeping, not depth', () => {
  assert.equal(acceptedHash({}, 'a\r\nb\n'), acceptedHash({ status: 'draft', updated: '2026-01-01' }, 'a\nb\n'));
  assert.notEqual(acceptedHash({ depth: 'thorough' }, 'a'), acceptedHash({ depth: 'quick' }, 'a'));
});

// --- Codex review findings on PR #2 ---

test('a doc with no written depth gets the quick cap, even in a thorough project', () => {
  const long = VALID_PRD + '\n' + 'word '.repeat(DOCS.prd.maxWords.quick);
  assert.deepEqual(validateDoc('prd', long, 'thorough').rules, ['cap']);
});

test('changing the depth of an accepted doc breaks its acceptance', () => {
  const dir = copySample();
  edit(dir, 'context/prd.md', (t) => t.replace('status: accepted', 'status: draft\ndepth: thorough'));
  assert.equal(acceptDoc(dir, 'prd', '2026-10-04').ok, true);
  const result = () => validateProject(dir).results.find((x) => x.name === 'prd');
  assert.deepEqual(result().errors, []);
  edit(dir, 'context/prd.md', (t) => t.replace('depth: thorough', 'depth: quick'));
  assert.deepEqual(result().rules, ['accepted-hash']);
  rmSync(dir, { recursive: true });
});

test('project.md lists only known docs, and none as both quick and thorough', () => {
  const project = (extra) => validateDoc('project', VALID_PROJECT.replace(/^skip:.*$/m, `skip:\n${extra}`));
  assert.deepEqual(project('thorough: architecture, prd').rules, []);
  assert.deepEqual(validateDoc('project', VALID_PROJECT.replace(/^skip:.*$/m, 'skip: uix')).rules, ['doc-lists']);
  assert.deepEqual(project('quick: project').rules, ['doc-lists']);
  assert.deepEqual(project('quick: prd\nthorough: prd').rules, ['doc-lists']);
});

test('a flag without its doc name is a usage error, not a plain validation', () => {
  const quiet = (fn) => { const e = console.error; const l = console.log; console.error = () => {}; console.log = () => {}; try { return fn(); } finally { console.error = e; console.log = l; } };
  assert.equal(quiet(() => main(['node', 'v', SAMPLE, '--accept'])), 2);
  assert.equal(quiet(() => main(['node', 'v', SAMPLE, '--accept', '--json'])), 2);
  assert.equal(quiet(() => main(['node', 'v', SAMPLE, '--doc'])), 2);
  assert.equal(quiet(() => main(['node', 'v', SAMPLE, '--doc', 'prd'])), 0);
});

test('with check-ins at the end or none, drafts do not stop the route', () => {
  const results = [
    { name: 'project', status: 'draft', errors: [] },
    { name: 'prd', status: 'missing', errors: [] },
  ];
  assert.equal(nextStep(results, 'each-doc'), 'dybs-start'); // project.md belongs to dybs-start
  assert.equal(nextStep(results, 'end'), 'prd');
  assert.equal(nextStep(results, 'none'), 'prd');
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace('checkins: each-doc', 'checkins: end'));
  assert.equal(validateProject(dir).checkins, 'end');
  rmSync(dir, { recursive: true });
});

// --- Codex review round 2 on PR #2 ---

const capture = (fn) => {
  const out = [];
  const { log, error } = console;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => out.push(a.join(' '));
  try { return { code: fn(), out: out.join('\n') }; } finally { console.log = log; console.error = error; }
};

test('project.md can never skip itself', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace(/^skip:.*$/m, 'skip: project'));
  const report = validateProject(dir);
  const project = report.results.find((x) => x.name === 'project');
  assert.notEqual(project.status, 'skipped');
  assert.deepEqual(project.rules, ['doc-lists']);
  assert.equal(report.ok, false);
  rmSync(dir, { recursive: true });
});

test('the acceptance hash covers every frontmatter setting, not the bookkeeping', () => {
  const dir = copySample();
  assert.equal(acceptDoc(dir, 'project', '2026-10-04').ok, true);
  const result = () => validateProject(dir).results.find((x) => x.name === 'project');
  assert.deepEqual(result().errors, []);
  edit(dir, 'project.md', (t) => t.replace('updated: 2026-10-04', 'updated: 2026-10-05'));
  assert.deepEqual(result().errors, []);
  edit(dir, 'project.md', (t) => t.replace('checkins: each-doc', 'checkins: end'));
  assert.deepEqual(result().rules, ['accepted-hash']);
  rmSync(dir, { recursive: true });
});

test('with checkins none, a doc that needs deepening does not block the final report', () => {
  const results = [{ name: 'prd', status: 'draft', errors: [], needsDeepening: true }];
  assert.equal(nextStep(results, 'none'), null);
  assert.equal(nextStep(results, 'end'), 'prd');
  assert.equal(nextStep(results, 'each-doc'), 'prd');
});

test('deferred drafts are never reported as accepted', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace('checkins: each-doc', 'checkins: end'));
  const { out } = capture(() => main(['node', 'v', dir]));
  assert.doesNotMatch(out, /All Getting Started docs accepted/);
  assert.match(out, /Awaiting acceptance: ui/);
  rmSync(dir, { recursive: true });
});

test('--accept on a doc without frontmatter fails cleanly', () => {
  const dir = copySample();
  edit(dir, 'context/ui.md', (t) => t.replace(/^---[\s\S]*?---\n/, ''));
  const r = acceptDoc(dir, 'ui');
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /frontmatter/);
  assert.equal(capture(() => main(['node', 'v', dir, '--accept', 'ui'])).code, 1);
  rmSync(dir, { recursive: true });
});

test('--accept never writes through a symbolic link', () => {
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  const target = join(outside, 'ui.md');
  const original = readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8');
  writeFileSync(target, original);
  rmSync(join(dir, 'dybs/context/ui.md'));
  symlinkSync(target, join(dir, 'dybs/context/ui.md'));
  const r = acceptDoc(dir, 'ui');
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /symbolic link/);
  assert.equal(readFileSync(target, 'utf8'), original);
  // a linked folder on the way is refused too
  const dir2 = copySample();
  const ctx = join(outside, 'context');
  cpSync(join(dir2, 'dybs/context'), ctx, { recursive: true });
  rmSync(join(dir2, 'dybs/context'), { recursive: true });
  symlinkSync(ctx, join(dir2, 'dybs/context'));
  const before = readFileSync(join(ctx, 'prd.md'), 'utf8');
  assert.equal(acceptDoc(dir2, 'prd').ok, false);
  assert.equal(readFileSync(join(ctx, 'prd.md'), 'utf8'), before);
  for (const d of [dir, dir2, outside]) rmSync(d, { recursive: true });
});

// --- Codex review round 3 on PR #2 ---

test('--doc also validates project.md, whose settings it uses', () => {
  const dir = copySample();
  assert.equal(acceptDoc(dir, 'project', '2026-10-04').ok, true);
  edit(dir, 'project.md', (t) => t.replace('checkins: each-doc', 'checkins: end'));
  const report = validateProject(dir, 'prd');
  assert.deepEqual(report.results.map((r) => r.name), ['project', 'prd']);
  assert.equal(report.ok, false);
  rmSync(dir, { recursive: true });
});

test('a placeholder left in frontmatter is caught like one in the body', () => {
  const draft = VALID_PROJECT.replace('status: accepted', 'status: draft').replace('kind: greenfield', 'kind: greenfield\ntype: {{web app | api}}');
  assert.ok(validateDoc('project', draft).warnings.some((w) => w.includes('placeholder')));
  const accepted = VALID_PROJECT.replace('kind: greenfield', 'kind: greenfield\ntype: {{web app | api}}');
  assert.deepEqual(validateDoc('project', accepted).rules, ['placeholder']);
});

test('a parked kickoff routes back to the kickoff, not to a doc', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace('status: accepted', 'status: draft\nkickoff: parked'));
  const report = validateProject(dir);
  assert.equal(report.parked, true);
  const { out } = capture(() => main(['node', 'v', dir, '--json']));
  assert.equal(JSON.parse(out).next, 'kickoff');
  rmSync(dir, { recursive: true });
});

test('--accept keeps the doc\'s permissions', () => {
  const dir = copySample();
  const path = join(dir, 'dybs/context/prd.md');
  chmodSync(path, 0o600);
  assert.equal(acceptDoc(dir, 'prd', '2026-10-04').ok, true);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  rmSync(dir, { recursive: true });
});

// --- Codex review round 4 on PR #2 ---

test('acceptance is stamped with the local date, not the UTC one', () => {
  // Run in a zone west of UTC, where 23:30 local is already tomorrow in UTC,
  // so the test means the same on a machine set to UTC.
  const script = `import { localDate } from ${JSON.stringify(pathToFileURL(join(ROOT, 'skills/dybs-start/scripts/dybs-validate.mjs')).href)};
    console.log(localDate(new Date(2026, 9, 4, 23, 30)), localDate(new Date(2026, 9, 4, 0, 30)));`;
  const out = execFileSync('node', ['--input-type=module', '-e', script], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' });
  assert.equal(out.trim(), '2026-10-04 2026-10-04');
});

test('--accept refuses while project.md, whose settings it uses, does not validate', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace('checkins: each-doc', 'checkins: en'));
  const before = readFileSync(join(dir, 'dybs/context/prd.md'), 'utf8');
  const r = acceptDoc(dir, 'prd', '2026-10-04');
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /project\.md: "checkins"/);
  assert.equal(readFileSync(join(dir, 'dybs/context/prd.md'), 'utf8'), before);
  rmSync(dir, { recursive: true });
});

test('an accepted doc without a fingerprint is flagged as not verifiable', () => {
  const r = validateDoc('prd', VALID_PRD);
  assert.ok(r.warnings.some((w) => w.includes('without a fingerprint')));
  const dir = copySample();
  acceptDoc(dir, 'prd', '2026-10-04');
  const after = validateProject(dir).results.find((x) => x.name === 'prd');
  assert.ok(!after.warnings.some((w) => w.includes('without a fingerprint')));
  rmSync(dir, { recursive: true });
});

// --- Codex review round 5 on PR #2 ---

test('a frontmatter key that appears twice is an error, so --accept cannot be fooled', () => {
  const twice = VALID_PRD.replace('status: accepted', 'status: draft\nstatus: draft').replace(/^accepted: .*\n/m, '');
  assert.deepEqual(validateDoc('prd', twice).rules, ['frontmatter']);
  const dir = copySample();
  edit(dir, 'context/prd.md', (t) => t.replace('status: accepted', 'status: draft\nstatus: draft'));
  assert.equal(acceptDoc(dir, 'prd', '2026-10-04').ok, false);
  rmSync(dir, { recursive: true });
});

test('--accept checks project.md at its own requested depth', () => {
  const dir = copySample();
  // 300 words: over the quick cap (250), within the thorough cap (350)
  edit(dir, 'project.md', (t) => t.replace('checkins: each-doc', 'checkins: each-doc\ndepth: thorough') + '\n' + 'word '.repeat(300 - validateDoc('project', t).words));
  assert.deepEqual(validateProject(dir).results.find((x) => x.name === 'project').errors, []);
  assert.equal(acceptDoc(dir, 'prd', '2026-10-04').ok, true);
  rmSync(dir, { recursive: true });
});

test('the validator runs when called through a linked skill folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dybs-link-'));
  symlinkSync(join(ROOT, 'skills/dybs-start'), join(dir, 'dybs-start'));
  let out = '';
  try {
    out = execFileSync('node', [join(dir, 'dybs-start/scripts/dybs-validate.mjs'), SAMPLE], { encoding: 'utf8' });
  } catch (e) { out = e.stdout; }
  assert.match(out, /prd\.md/);
  rmSync(dir, { recursive: true });
});

// --- Codex review round 6 on PR #2 ---

test('a draft that keeps accepted or accepted-hash fails', () => {
  const draft = VALID_PRD.replace('status: accepted', 'status: draft');
  assert.deepEqual(validateDoc('prd', draft).rules, ['accepted-hash']);
  assert.deepEqual(validateDoc('prd', draft.replace(/^accepted: .*\n/m, '')).rules, []);
});

test('--accept with --json answers in JSON', () => {
  const dir = copySample();
  const ok = capture(() => main(['node', 'v', dir, '--accept', 'prd', '--json']));
  assert.equal(ok.code, 0);
  assert.deepEqual(JSON.parse(ok.out), { schema: 2, accept: 'prd', ok: true, errors: [], warnings: [] });
  edit(dir, 'context/ui.md', (t) => t + '\nTODO\n');
  const bad = capture(() => main(['node', 'v', dir, '--accept', 'ui', '--json']));
  assert.equal(bad.code, 1);
  assert.equal(JSON.parse(bad.out).ok, false);
  rmSync(dir, { recursive: true });
});

// --- Codex review round 7 on PR #2 ---

test('--accept refuses a doc while project.md is missing', () => {
  const dir = copySample();
  rmSync(join(dir, 'dybs/project.md'));
  const r = acceptDoc(dir, 'prd', '2026-10-04');
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /project\.md is missing/);
  rmSync(dir, { recursive: true });
});

test('a section heading inside a comment or a code fence does not count', () => {
  const hidden = (wrap) => VALID_PRD.replace('## Goals', wrap('## Goals'));
  assert.deepEqual(validateDoc('prd', hidden((h) => `<!--\n${h}\n-->`)).rules, ['sections']);
  assert.deepEqual(validateDoc('prd', hidden((h) => '```\n' + h + '\n```')).rules, ['sections']);
  assert.deepEqual(validateDoc('prd', VALID_PRD).rules, []);
});

test('a missing method README routes to dybs-start, not to a doc', () => {
  const dir = copySample();
  rmSync(join(dir, 'dybs/README.md'));
  const { out } = capture(() => main(['node', 'v', dir, '--json']));
  assert.equal(JSON.parse(out).next, 'dybs-start');
  rmSync(dir, { recursive: true });
});

test('a frontmatter line that is not key: value is an error, so no setting hides from the fingerprint', () => {
  const multi = VALID_PROJECT.replace(/^skip:.*$/m, 'skip:\nquick:\n  - prd');
  assert.deepEqual(validateDoc('project', multi).rules, ['frontmatter']);
});

test('project.md can never be skipped', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace(/^skip:.*$/m, 'skip: project'));
  assert.notEqual(validateProject(dir).results.find((x) => x.name === 'project').status, 'skipped');
  rmSync(dir, { recursive: true });
});

// --- Codex review round 8 on PR #2 ---

test('--accept never replaces an edit saved while it ran', () => {
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  const r = acceptDoc(dir, 'ui', '2026-10-04', { beforeReplace: () => writeFileSync(path, readFileSync(path, 'utf8') + '\nedited meanwhile\n') });
  assert.equal(r.ok, false);
  assert.match(readFileSync(path, 'utf8'), /edited meanwhile/);
  assert.match(readFileSync(path, 'utf8'), /status: draft/);
  rmSync(dir, { recursive: true });
});

test('leading or trailing whitespace is part of the accepted content', () => {
  assert.notEqual(acceptedHash({}, '# PRD\n'), acceptedHash({}, '    # PRD\n'));
});

test('a four-backtick block may hold triple backticks without hiding what follows', () => {
  const withBlock = VALID_PRD.replace('## Goals', '````\n```\nexample\n```\n````\n\n## Goals');
  assert.deepEqual(validateDoc('prd', withBlock).rules, []);
  // ...and a heading after the inner ``` is still inside the block.
  assert.deepEqual(headings('````\n```\n## Hidden\n````\n\n## Shown\n'), ['Shown']);
});

test('--accept works on a filesystem without hard links', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = mod.fsOps.link;
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  try {
    const dir = copySample();
    assert.equal(mod.acceptDoc(dir, 'prd', '2026-10-04').ok, true);
    assert.match(readFileSync(join(dir, 'dybs/context/prd.md'), 'utf8'), /accepted-hash:/);
    rmSync(dir, { recursive: true });
  } finally {
    mod.fsOps.link = real;
  }
});

// --- Codex review round 9 on PR #2 ---

test('~~~ code blocks do not count toward the word cap', () => {
  const block = '\n~~~mermaid\n' + 'node '.repeat(DOCS.prd.maxWords.quick) + '\n~~~\n';
  assert.deepEqual(validateDoc('prd', VALID_PRD + block).rules, []);
});

test('--doc gives no project-wide next step', () => {
  const dir = copySample();
  rmSync(join(dir, 'dybs/context/scope.md'));
  const json = capture(() => main(['node', 'v', dir, '--doc', 'ui', '--json'])); // ui is a draft
  assert.equal(JSON.parse(json.out).next, null);
  const text = capture(() => main(['node', 'v', dir, '--doc', 'prd']));
  assert.doesNotMatch(text.out, /All docs written|Next:/);
  rmSync(dir, { recursive: true });
});

test('skip: must keep what a remaining doc needs', () => {
  const project = (skip) => validateDoc('project', VALID_PROJECT.replace(/^skip:.*$/m, `skip: ${skip}`));
  assert.deepEqual(project('ui').rules, []);
  assert.deepEqual(project('ux').rules, ['doc-lists']);
  assert.deepEqual(project('ux, ui').rules, []);
  assert.deepEqual(project('prd').rules, ['doc-lists']);
});

test('--accept puts the doc back when the final placement fails', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = mod.fsOps.link;
  mod.fsOps.link = () => { throw Object.assign(new Error('disk gone'), { code: 'EIO' }); };
  const dir = copySample();
  const path = join(dir, 'dybs/context/prd.md');
  const before = readFileSync(path, 'utf8');
  try {
    assert.throws(() => mod.acceptDoc(dir, 'prd', '2026-10-04'), /disk gone/);
  } finally { mod.fsOps.link = real; }
  assert.equal(readFileSync(path, 'utf8'), before);
  rmSync(dir, { recursive: true });
});

test('without hard links, accept places the doc with an exclusive copy and refuses a target that appeared', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  const dir = mkdtempSync(join(tmpdir(), 'dybs-place-'));
  try {
    writeFileSync(join(dir, 'from'), 'new');
    mod.placeNoClobber(join(dir, 'from'), join(dir, 'to'));
    assert.equal(readFileSync(join(dir, 'to'), 'utf8'), 'new');
    // The source stays until the caller has recorded the placement.
    assert.equal(readFileSync(join(dir, 'from'), 'utf8'), 'new');
    rmSync(join(dir, 'from'));
    writeFileSync(join(dir, 'from'), 'newer');
    assert.throws(() => mod.placeNoClobber(join(dir, 'from'), join(dir, 'to')), (e) => e.code === 'EEXIST');
    assert.equal(readFileSync(join(dir, 'to'), 'utf8'), 'new');
  } finally {
    Object.assign(mod.fsOps, real);
    rmSync(dir, { recursive: true });
  }
});

test('indented code blocks are left out of the word count, list continuations are not', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('Intro words here.\n\n    alpha beta gamma delta\n    epsilon zeta\n\nAfter.'), 4);
  assert.equal(wordCount('Para line\n    continued here'), 4);
  assert.equal(wordCount('- item one\n\n    more of item\n'), 5);
});

test('placeholders after an unclosed HTML comment are ignored', () => {
  const dir = copySample();
  edit(dir, 'context/prd.md', (t) => t + '\n<!-- guidance that never closes\nTODO fill this in\n');
  const r = validateProject(dir).results.find((x) => x.name === 'prd');
  assert.ok(!r.warnings.some((w) => w.includes('placeholder')) && !r.errors.some((e) => e.includes('placeholder')));
  rmSync(dir, { recursive: true });
});

test('--accept refuses a doc whose required input is missing or invalid', () => {
  const dir = copySample();
  assert.equal(acceptDoc(dir, 'ui').ok, true, 'the sample ui doc is acceptable while ux.md is there');
  edit(dir, 'context/ui.md', (t) => t.replace('status: accepted', 'status: draft').replace(/^accepted.*\n/gm, ''));
  rmSync(join(dir, 'dybs/context/ux.md'));
  const r = acceptDoc(dir, 'ui');
  assert.equal(r.ok, false);
  assert.match(r.errors.join('\n'), /ux\.md is missing/);
  assert.match(readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8'), /status: draft/);
  rmSync(dir, { recursive: true });
  const bad = copySample();
  writeFileSync(join(bad, 'dybs/context/ux.md'), 'no frontmatter\n');
  assert.equal(acceptDoc(bad, 'ui').ok, false);
  rmSync(bad, { recursive: true });
});

test('validate refuses unknown options and a second folder', () => {
  const quiet = (fn) => { const e = console.error; const l = console.log; console.error = () => {}; console.log = () => {}; try { return fn(); } finally { console.error = e; console.log = l; } };
  const dir = copySample();
  assert.equal(quiet(() => main(['node', 'v', dir, '--accpet', 'ui'])), 2);
  assert.equal(quiet(() => main(['node', 'v', dir, dir])), 2);
  assert.equal(quiet(() => main(['node', 'v', dir, '-x'])), 2);
  assert.equal(quiet(() => main(['node', 'v', dir, '--verbose'])), 2);
  assert.equal(quiet(() => main(['node', 'v', '--jsno'])), 2);
  assert.match(readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8'), /status: draft/);
  assert.equal(quiet(() => main(['node', 'v', dir, '--json'])), 0);
  rmSync(dir, { recursive: true });
});

test('dybs-start repairs a partial setup before routing', () => {
  const skill = readFileSync(join(ROOT, 'skills/dybs-start/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(skill, /No `dybs\/project\.md`: the kickoff never finished/);
  assert.match(skill, /No `dybs\/README\.md` or `dybs\/team\.md`: copy the missing one from `assets\/`/);
});

test('tilde fences and indented code blocks are left out of the word count', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('one two\n\n~~~\nthree four five\n~~~\n'), 2);
  assert.equal(wordCount('one two\n\n    three four five\n'), 2);
});

test('a literal <!-- inside code is text, not a comment that hides the rest', async () => {
  const { wordCount, headings } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const fenced = '## A\n\n```html\n<!-- start\n```\n\n## B\n\nafter words here';
  assert.deepEqual(headings(fenced), ['A', 'B']);
  assert.equal(wordCount(fenced), 5);
  const span = '## A\n\nUse `<!--` to open a comment.\n\n## B\n';
  assert.deepEqual(headings(span), ['A', 'B']);
  const real = '## A\n\n<!-- hidden\n## Hidden\n-->\n## B\n';
  assert.deepEqual(headings(real), ['A', 'B']);
});

test('frontmatter dates must exist in the calendar', () => {
  const dir = copySample();
  edit(dir, 'context/prd.md', (t) => t.replace(/^updated: .*$/m, 'updated: 2026-99-99'));
  const r = validateProject(dir).results.find((x) => x.name === 'prd');
  assert.ok(r.rules.includes('updated'));
  edit(dir, 'context/prd.md', (t) => t.replace(/^updated: .*$/m, 'updated: 2026-10-01').replace(/^accepted: .*$/m, 'accepted: 2026-02-31'));
  const r2 = validateProject(dir).results.find((x) => x.name === 'prd');
  assert.ok(r2.rules.includes('accepted-date'));
  rmSync(dir, { recursive: true });
});

test('placeholders after a literal <!-- in code still count; placeholders in code count too', () => {
  const dir = copySample();
  edit(dir, 'context/prd.md', (t) => t + '\n```html\n<!-- example\n```\n\nTODO decide this\n');
  const r = validateProject(dir).results.find((x) => x.name === 'prd');
  assert.ok(r.rules.includes('placeholder'));
  const dir2 = copySample();
  edit(dir2, 'context/prd.md', (t) => t + '\n```\nTODO in code\n```\n');
  assert.ok(validateProject(dir2).results.find((x) => x.name === 'prd').rules.includes('placeholder'));
  rmSync(dir, { recursive: true });
  rmSync(dir2, { recursive: true });
});

test('--accept --json reports an operational failure as JSON', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = mod.fsOps.link;
  mod.fsOps.link = () => { throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' }); };
  const dir = copySample();
  const logs = [];
  const l = console.log; const e = console.error;
  console.log = (m) => logs.push(m); console.error = () => {};
  let code;
  try { code = main(['node', 'v', dir, '--accept', 'ui', '--json']); } finally { console.log = l; console.error = e; mod.fsOps.link = real; }
  assert.equal(code, 1);
  const out = JSON.parse(logs.join('\n'));
  assert.equal(out.ok, false);
  assert.equal(out.accept, 'ui');
  assert.match(out.errors.join(' '), /EIO/);
  // The failed accept left the doc as it was. With links failing, the
  // original cannot even be moved aside, so nothing changed at all.
  assert.match(readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8'), /status: draft/);
  const { readdirSync } = await import('node:fs');
  assert.deepEqual(readdirSync(join(dir, 'dybs/context')).filter((n) => n.includes('.dybs-')), []);
  rmSync(dir, { recursive: true });
});

test('--accept never reuses the name of a kept old version', async () => {
  const dir = copySample();
  const kept = join(dir, 'dybs/context', `ui.md.dybs-${process.pid}.old`);
  writeFileSync(kept, 'an edit kept by an earlier run');
  assert.equal(acceptDoc(dir, 'ui', '2026-10-04').ok, true);
  assert.equal(readFileSync(kept, 'utf8'), 'an edit kept by an earlier run');
  rmSync(dir, { recursive: true });
});

test('a failure removing the temporary copy after placement is rolled back', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const before = readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8');
  const real = mod.fsOps.rm;
  mod.fsOps.rm = () => { throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' }); };
  try {
    assert.throws(() => acceptDoc(dir, 'ui', '2026-10-04'), /EBUSY/);
  } finally { mod.fsOps.rm = real; }
  assert.equal(readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8'), before);
  rmSync(dir, { recursive: true });
});

test('dybs-start carries the generated manual contract for checking without Node', async () => {
  const { rulesBlock, checklistsBlock, contractBlock } = await import('../scripts/sync-rules.mjs');
  const skill = readFileSync(join(ROOT, 'skills/dybs-start/SKILL.md'), 'utf8');
  assert.ok(skill.includes(rulesBlock()));
  assert.ok(skill.includes(checklistsBlock()));
  // The sections and caps the rules refer to, for every doc.
  assert.ok(skill.includes(contractBlock()));
  for (const n of ORDER) assert.ok(skill.includes(`| \`${n}\` | \`dybs/${DOCS[n].file}\` | ${DOCS[n].sections.join(', ')} |`), n);
  assert.match(skill, /without\s+Node, check every doc against \*\*Checking by hand\*\*/);
});

test('fences in a block quote or a list item are code; an unclosed comment hides its placeholder', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('one two\n\n> ```\n> three four five\n> ```\n'), 2);
  assert.equal(wordCount('one two\n\n- ```js\n  three four five\n  ```\n'), 2);
  const dir = copySample();
  edit(dir, 'context/prd.md', (t) => t + '\n<!-- TODO never closed\n');
  const r = validateProject(dir).results.find((x) => x.name === 'prd');
  assert.ok(!r.rules.includes('placeholder'));
  rmSync(dir, { recursive: true });
});

test('an escaped <!-- is visible text, so its words count', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('one \\<!-- two three --> four'), 4);
  assert.equal(wordCount('one <!-- two three --> four'), 2);
  assert.equal(wordCount('one \\\\<!-- two three --> four'), 2);
});

test('checkins: none refuses any thorough doc', () => {
  const project = (extra) => {
    const dir = copySample();
    edit(dir, 'project.md', (t) => t.replace('checkins: each-doc', `checkins: none${extra}`));
    const r = validateProject(dir).results.find((x) => x.name === 'project');
    rmSync(dir, { recursive: true });
    return r;
  };
  assert.ok(!project('').rules.includes('checkins'), project('').errors.join('; '));
  assert.ok(project('\nthorough: prd').rules.includes('checkins'));
  assert.ok(project('\ndepth: thorough').rules.includes('checkins'));
  assert.ok(!project('\ndepth: thorough\nquick: map, sketch, decide, prd, scope, domain, architecture, ux, ui, working').rules.includes('checkins'));
  // The working doc counts like any other: left thorough, `none` is refused.
  assert.ok(project('\ndepth: thorough\nquick: map, sketch, decide, prd, scope, domain, architecture, ux, ui').rules.includes('checkins'));
});

test('--doc and --accept may each appear once, and not together', () => {
  const quiet = (fn) => { const e = console.error; const l = console.log; console.error = () => {}; console.log = () => {}; try { return fn(); } finally { console.error = e; console.log = l; } };
  const dir = copySample();
  assert.equal(quiet(() => main(['node', 'v', dir, '--accept', 'ui', '--accept', 'prd'])), 2);
  assert.equal(quiet(() => main(['node', 'v', dir, '--doc', 'ui', '--doc', 'prd'])), 2);
  assert.equal(quiet(() => main(['node', 'v', dir, '--doc', 'prd', '--accept', 'ui'])), 2);
  assert.match(readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8'), /status: draft/);
  rmSync(dir, { recursive: true });
});

test('dybs-start recovers a missing log before routing', () => {
  const skill = readFileSync(join(ROOT, 'skills/dybs-start/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(skill, /No `dybs\/log\.md`: the decisions behind the docs are gone/);
  assert.match(skill, /never route on without it/);
});

test('a closing run of # is not part of a heading', async () => {
  const { headings } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.deepEqual(headings('## Goals ##\n\n## Now #\n\n## C# basics\n'), ['Goals', 'Now', 'C# basics']);
});

test('--json reports a read failure as JSON', async () => {
  const { main } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { mkdirSync } = await import('node:fs');
  const dir = copySample();
  rmSync(join(dir, 'dybs/project.md'));
  mkdirSync(join(dir, 'dybs/project.md'));
  const logs = [];
  const l = console.log; const e = console.error;
  console.log = (m) => logs.push(m); console.error = () => {};
  let code;
  try { code = main(['node', 'v', dir, '--json']); } finally { console.log = l; console.error = e; }
  assert.equal(code, 1);
  const out = JSON.parse(logs.join('\n'));
  assert.equal(out.ok, false);
  // A folder where a doc should be is reported as that doc's error, in JSON.
  assert.match(JSON.stringify(out.results), /project\.md is not a regular file/);
  rmSync(dir, { recursive: true });
});

test('the validator runs when called through a linked skill folder', async () => {
  const { execFileSync } = await import('node:child_process');
  const { symlinkSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'dybs-link-'));
  symlinkSync(join(ROOT, 'skills/dybs-start'), join(dir, 'dybs-start'));
  let out = '';
  try {
    out = execFileSync('node', [join(dir, 'dybs-start/scripts/dybs-validate.mjs'), join(ROOT, 'tests/fixtures/sample-project')], { encoding: 'utf8' });
  } catch (e) { out = e.stdout; }
  assert.match(out, /prd\.md/);
  rmSync(dir, { recursive: true });
});

test('a code span across lines keeps <!-- literal, so a TODO in it still counts', () => {
  const dir = copySample();
  edit(dir, 'context/prd.md', (t) => t + '\nSee `example <!-- TODO -->\ncontinued` here.\n');
  const r = validateProject(dir).results.find((x) => x.name === 'prd');
  assert.ok(r.rules.includes('placeholder'));
  rmSync(dir, { recursive: true });
});

test('a comment that starts a line ends the paragraph, so a code span cannot reach past it', () => {
  // CommonMark (and GitHub): an HTML comment block interrupts a paragraph,
  // so this renders `See \`example`, a comment, then `continued\` here.`.
  const dir = copySample();
  edit(dir, 'context/prd.md', (t) => t + '\nSee `example\n<!-- TODO -->\ncontinued` here.\n');
  const r = validateProject(dir).results.find((x) => x.name === 'prd');
  assert.ok(!r.rules.includes('placeholder'));
  rmSync(dir, { recursive: true });
});

test('a backtick never closed in its paragraph is literal, so a later comment still hides', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('one ` two\n\n<!-- three four -->\nfive `'), 3);
  assert.equal(wordCount('one ` two <!-- hidden -->\n\nthree `'), 3);
});

test('raw HTML blocks are refused; comments, code and autolinks are fine', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t + '\n<pre>\n## Why\n</pre>\n');
  const r = validateProject(dir).results.find((x) => x.name === 'project');
  assert.ok(r.rules.includes('html'));
  const ok = copySample();
  edit(ok, 'project.md', (t) => t + '\n<!-- note -->\n\n```html\n<div>x</div>\n```\n\nSee <https://dybs.it>.\n');
  assert.ok(!validateProject(ok).results.find((x) => x.name === 'project').rules.includes('html'));
  rmSync(dir, { recursive: true });
  rmSync(ok, { recursive: true });
});

test('a fence in a multi-digit list item closes at the item indent', async () => {
  const { headings, wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const text = '## A\n\n10. ```\n    code here\n    ```\n\n## B\n\nafter words';
  assert.deepEqual(headings(text), ['A', 'B']);
  assert.equal(wordCount(text), 4);
  // At the top level a closing fence indented four spaces is code, not a close.
  assert.deepEqual(headings('```\nx\n    ```\n## Hidden\n'), []);
});

test('processing instructions, declarations and CDATA are raw HTML too', () => {
  for (const opener of ['<?hidden', '<!DOCTYPE x', '<![CDATA[']) {
    const dir = copySample();
    edit(dir, 'project.md', (t) => t + `\n${opener}\n## Why\n`);
    assert.ok(validateProject(dir).results.find((x) => x.name === 'project').rules.includes('html'), opener);
    rmSync(dir, { recursive: true });
  }
});

test('--accept never writes through a folder swapped for a link after its checks', () => {
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  cpSync(join(dir, 'dybs/context'), outside, { recursive: true });
  const before = readFileSync(join(outside, 'ui.md'), 'utf8');
  const beforeReplace = () => {
    rmSync(join(dir, 'dybs/context'), { recursive: true });
    symlinkSync(outside, join(dir, 'dybs/context'));
  };
  assert.throws(() => acceptDoc(dir, 'ui', '2026-10-04', { beforeReplace }), /changed while it was being accepted/);
  assert.equal(readFileSync(join(outside, 'ui.md'), 'utf8'), before);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('an indented code block inside a list item is code', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('- item\n\n      code one two three\n\nafter'), 2);
  // At the item's own content indent it is a paragraph of the item.
  assert.equal(wordCount('- item\n\n  more words\n'), 3);
});

test('raw HTML in a block quote or list item is refused too', () => {
  for (const line of ['> <div>', '- <pre>', '> > <?x']) {
    const dir = copySample();
    edit(dir, 'project.md', (t) => t + `\n${line}\n`);
    assert.ok(validateProject(dir).results.find((x) => x.name === 'project').rules.includes('html'), line);
    rmSync(dir, { recursive: true });
  }
});

test('a fence at a list item content indent, and indented HTML in a quote', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('10. item\n\n    ```\n    code one two\n    ```\n\nafter'), 3);
  const dir = copySample();
  edit(dir, 'project.md', (t) => t + '\n>   <div>\n');
  assert.ok(validateProject(dir).results.find((x) => x.name === 'project').rules.includes('html'));
  rmSync(dir, { recursive: true });
});

test('--accept refuses a temporary copy edited in place before placement', () => {
  const dir = copySample();
  const before = readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8');
  assert.throws(() => acceptDoc(dir, 'ui', '2026-10-04', { beforePlace: (tmp) => writeFileSync(tmp, 'tampered') }), /changed before it was placed/);
  assert.equal(readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8'), before);
  rmSync(dir, { recursive: true });
});

test('--accept never replaces a dangling link that appeared at the doc path', async () => {
  const { lstatSync: lst, readdirSync: ls } = await import('node:fs');
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  const before = readFileSync(path, 'utf8');
  assert.throws(() => acceptDoc(dir, 'ui', '2026-10-04', { beforePlace: () => symlinkSync('/nonexistent/target', path) }), /original is kept at/);
  assert.ok(lst(path).isSymbolicLink());
  const kept = ls(join(dir, 'dybs/context')).find((n) => n.startsWith('ui.md.dybs-') && n.endsWith('.old'));
  assert.equal(readFileSync(join(dir, 'dybs/context', kept), 'utf8'), before);
  rmSync(dir, { recursive: true });
});

test('--json names the check as the next step once every doc is written', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace('checkins: each-doc', 'checkins: end'));
  const logs = [];
  const l = console.log; console.log = (m) => logs.push(m);
  try { main(['node', 'v', dir, '--json']); } finally { console.log = l; }
  assert.equal(JSON.parse(logs.join('\n')).next, 'check');
  rmSync(dir, { recursive: true });
});

test('an indented code block inside a block quote is code', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('> quoted words\n>\n>     code one two three\n\nafter'), 3);
});

test('frontmatter quotes must form a matching pair', () => {
  for (const bad of ['status: "draft\'', 'status: "draft', "status: draft'"]) {
    const r = validateDoc('prd', VALID_PRD.replace('status: accepted', bad));
    assert.ok(r.rules.includes('frontmatter'), bad);
  }
  const ok = validateDoc('prd', VALID_PRD.replace(/^updated: (.*)$/m, 'updated: "$1"'));
  assert.ok(!ok.rules.includes('frontmatter'));
});

test('a missing or failing project.md routes to dybs-start', () => {
  assert.equal(nextStep([{ name: 'project', status: 'missing', errors: [] }]), 'dybs-start');
  assert.equal(nextStep([{ name: 'project', status: 'draft', errors: ['bad'] }], 'none'), 'dybs-start');
});

test('--accept restores the original without overwriting a save that appeared', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = mod.fsOps.link;
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  const realOpen = mod.fsOps.open;
  let calls = 0;
  // The placement of the accepted copy fails after an editor saved a new
  // version at the path; the restore must not overwrite that save.
  // (The placing copy opens the temporary file.)
  mod.fsOps.open = (from) => { if (String(from).endsWith('.tmp') && ++calls === 1) { writeFileSync(path, 'saved meanwhile'); throw Object.assign(new Error('EIO'), { code: 'EIO' }); } return realOpen(from); };
  try {
    assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04'), /original is kept at/);
  } finally { mod.fsOps.link = real; mod.fsOps.open = realOpen; }
  assert.equal(calls, 1);
  assert.equal(readFileSync(path, 'utf8'), 'saved meanwhile');
  rmSync(dir, { recursive: true });
});

test('--accept cleanup never deletes through a folder swapped for a link', async () => {
  const { renameSync: mv } = await import('node:fs');
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  const before = readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8');
  let decoy;
  const beforeCleanup = (old) => {
    const name = old.slice(join(dir, 'dybs/context').length + 1);
    mkdirSync(join(outside, 'context'));
    decoy = join(outside, 'context', name);
    writeFileSync(decoy, before);
    mv(join(dir, 'dybs'), join(dir, 'dybs.moved'));
    symlinkSync(outside, join(dir, 'dybs'));
  };
  const r = acceptDoc(dir, 'ui', '2026-10-04', { beforeCleanup });
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some((w) => /kept at/.test(w)));
  assert.equal(readFileSync(decoy, 'utf8'), before);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('a fence indented inside a block quote is code', async () => {
  const { wordCount, headings } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const text = '## A\n\n>  ```\n>  ## Hidden\n>  code words\n>  ```\n\n## B\n';
  assert.deepEqual(headings(text), ['A', 'B']);
  assert.equal(wordCount(text), 2);
});

test('--doc on a missing doc is a failure, a project-wide run is not', () => {
  const dir = copySample();
  rmSync(join(dir, 'dybs/context/ui.md'));
  assert.equal(validateProject(dir, 'ui').ok, false);
  assert.equal(validateProject(dir).ok, true);
  rmSync(dir, { recursive: true });
});

test('log recovery follows the check-in setting', () => {
  const skill = readFileSync(join(ROOT, 'skills/dybs-start/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(skill, /`end`: do not ask now; list the recovered lines in `dybs-check`/);
  assert.match(skill, /`none`: ask nothing; list the recovered lines in the final report/);
});

test('--doc also checks project.md, which holds the settings', () => {
  const dir = copySample();
  assert.equal(validateProject(dir, 'prd').ok, true);
  edit(dir, 'project.md', (t) => t.replace('doc: project', 'doc: nope'));
  assert.equal(validateProject(dir, 'prd').ok, false);
  rmSync(join(dir, 'dybs/project.md'));
  const r = validateProject(dir, 'prd');
  assert.equal(r.ok, false);
  assert.ok(r.results.find((x) => x.name === 'project').errors.some((e) => e.includes('does not exist yet')));
  rmSync(dir, { recursive: true });
});

test('a fence ends with its block quote or list item; a bare ``` then opens a new one', async () => {
  const { headings } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.deepEqual(headings('## A\n\n> ```\n> code\n```\n## Hidden\n```\n\n## B\n'), ['A', 'B']);
  assert.deepEqual(headings('## A\n\n- ```\n  code\n```\n## Hidden\n```\n\n## B\n'), ['A', 'B']);
  assert.deepEqual(headings('## A\n\n- item\n\n  ```\n  ## in code\n  ```\n\n## B\n'), ['A', 'B']);
});

test('a code span does not carry into a block quote or list item that interrupts it', async () => {
  const { visibleText } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(visibleText('ordinary unmatched `\n> # quote <!-- TODO -->\n> close `\n', { keepCode: true }), 'ordinary unmatched `\n> # quote \n> close `\n');
  assert.equal(visibleText('plain `\n> quoted <!-- TODO -->\n> close `\n', { keepCode: true }), 'plain `\n> quoted \n> close `\n');
  assert.equal(visibleText('a `\n- item <!-- TODO -->\nclose `\n', { keepCode: true }), 'a `\n- item \nclose `\n');
  assert.equal(visibleText('a `code\nstill <!-- x --> code` end\n', { keepCode: true }), 'a `code\nstill <!-- x --> code` end\n');
});

test('--accept rollback never moves an outside file reached through a swapped folder', async () => {
  const { renameSync, readdirSync: ls } = await import('node:fs');
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const before = readFileSync(join(ctx, 'ui.md'), 'utf8');
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  let decoy;
  assert.throws(() => acceptDoc(dir, 'ui', '2026-10-04', {
    beforePlace: (tmp) => {
      decoy = join(outside, tmp.slice(ctx.length + 1).replace(/\.tmp$/, '.old'));
      writeFileSync(decoy, 'someone else');
      renameSync(ctx, `${ctx}.moved`);
      symlinkSync(outside, ctx);
    },
  }), /original was not put back/);
  assert.equal(readFileSync(decoy, 'utf8'), 'someone else');
  assert.deepEqual(ls(outside), [decoy.slice(outside.length + 1)]);
  const kept = ls(`${ctx}.moved`).find((n) => n.endsWith('.old'));
  assert.equal(readFileSync(join(`${ctx}.moved`, kept), 'utf8'), before);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('a dybs/README.md that is not a file is an error', async () => {
  const { mkdirSync } = await import('node:fs');
  const dir = copySample();
  rmSync(join(dir, 'dybs/README.md'));
  mkdirSync(join(dir, 'dybs/README.md'));
  const r = validateProject(dir);
  assert.equal(r.ok, false);
  assert.ok(r.results.find((x) => x.name === 'readme').errors[0].includes('not a file'));
  rmSync(dir, { recursive: true });
});

test('a thematic break ends a code span like any other block', async () => {
  const { visibleText } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(visibleText('open `\n***\n<!-- TODO -->\nclose `\n', { keepCode: true }), 'open `\n***\n\nclose `\n');
  assert.equal(visibleText('open `\n___\n<!-- TODO -->\nclose `\n', { keepCode: true }), 'open `\n___\n\nclose `\n');
});

test('an indented code block may follow a heading or a closed fence directly', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('## Heading\n    code one two three\n\nafter'), 2);
  assert.equal(wordCount('```\nx\n```\n    code a b\n'), 0);
  assert.equal(wordCount('para one\n    still para\n'), 4);
});

test('with checkins: none, a doc may not declare itself thorough', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace('checkins: each-doc', 'checkins: none'));
  assert.equal(validateProject(dir).results.find((x) => x.name === 'ui').errors.length, 0);
  edit(dir, 'context/ui.md', (t) => t.replace('status: draft', 'status: draft\ndepth: thorough'));
  const r = validateProject(dir);
  assert.equal(r.ok, false);
  assert.ok(r.results.find((x) => x.name === 'ui').rules.includes('checkins'));
  assert.equal(acceptDoc(dir, 'ui', '2026-10-04').ok, false);
  rmSync(dir, { recursive: true });
});

test('a fence in a nested list item ends where that item ends', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('10. outer\n    - nested\n      ```\n      code here\n    back to outer content\n'), 7);
  assert.equal(wordCount('- a\n  - b\n    ```\n    hidden words\n    ```\n  after\n'), 3);
});

test('an indented code block may follow a heading inside a block quote', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('> ## Example\n>     generated words here\n'), 1);
});

test('a dybs/README.md that cannot be read is an error', async (t) => {
  const { chmodSync: chmod, mkdtempSync: mk, cpSync: cp } = await import('node:fs');
  const { execFileSync: run } = await import('node:child_process');
  // Root reads anything, so the check runs as an unprivileged user there.
  const dir = mk(join(tmpdir(), 'dybs-unreadable-'));
  cp(SAMPLE, dir, { recursive: true });
  chmod(dir, 0o755);
  chmod(join(dir, 'dybs/README.md'), 0o000);
  const script = join(ROOT, 'skills/dybs-start/scripts/dybs-validate.mjs');
  const cmd = unprivileged([script, dir, '--json']);
  if (!cmd) return t.skip(UNPRIVILEGED_SKIP);
  let out;
  try { out = run(cmd[0], cmd[1], { encoding: 'utf8' }); } catch (e) { out = e.stdout; }
  const r = JSON.parse(out);
  assert.equal(r.ok, false);
  assert.match(r.results.find((x) => x.name === 'readme').errors[0], /cannot be read/);
  rmSync(dir, { recursive: true });
});

test('a tag on a line inside a multiline code span is code, not raw HTML', () => {
  const r = validateDoc('project', VALID_PROJECT + '\nSee `\n<span>\n` example.\n');
  assert.ok(!r.rules.includes('html'));
  const bad = validateDoc('project', VALID_PROJECT + '\nSee this.\n<span>\nnot code.\n');
  assert.ok(bad.rules.includes('html'));
});

test('quotes and lists: nested quote closers, quote exits, quoted ordered lists, headings that end a list', async () => {
  const { wordCount, visibleText } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('> > ```\n> > code\n>  > ```\n> > after words\n'), 2);
  assert.equal(visibleText('> unmatched `\n<!-- TODO -->\nclose `\n', { keepCode: true }), '> unmatched `\n\nclose `\n');
  assert.equal(wordCount('> 10. item\n>\n>     continuation prose\n'), 4);
  assert.equal(wordCount('- item\n# Heading\n    example code\n'), 2);
  // A lazy continuation line keeps the quoted paragraph, and the span, open.
  assert.equal(visibleText('> a `x\nb <!-- c --> d`\n', { keepCode: true }), '> a `x\nb <!-- c --> d`\n');
  // Inside a quoted list item, code sits four past the item's content.
  assert.equal(wordCount('> - item\n>\n>       code here\n'), 1);
});

test('an unclosed comment ends with the block quote or list item it opened in', async () => {
  const { headings, wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.deepEqual(headings('> <!-- note\n\n## A\n\n## B\n'), ['A', 'B']);
  assert.deepEqual(headings('- <!-- note\n  still comment\n\n## A\n'), ['A']);
  // A comment at top level after a list is not in the list: it runs on.
  assert.equal(wordCount('- a\n\n<!-- x\nhidden words\n-->\nshown\n'), 2);
});

test('an HTML block that interrupts a paragraph ends a code span', async () => {
  const { visibleText } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(visibleText('open `\n<div>\nx <!-- TODO --> y\nclose `\n', { keepCode: true }), 'open `\n<div>\nx  y\nclose `\n');
  // An inline tag (type 7) cannot interrupt a paragraph: the span holds.
  assert.equal(visibleText('open `\n<span>\nx <!-- TODO --> y\nclose `\n', { keepCode: true }), 'open `\n<span>\nx <!-- TODO --> y\nclose `\n');
});

test('--accept writes nothing through a folder swapped for a link before the write', async () => {
  const { renameSync, readdirSync: ls } = await import('node:fs');
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  assert.throws(() => acceptDoc(dir, 'ui', '2026-10-04', {
    beforeWrite: () => { renameSync(ctx, `${ctx}.moved`); symlinkSync(outside, ctx); },
    // Swapped back before the next check: only the pin taken before the
    // write can notice, and nothing may be left outside.
    beforeReplace: () => { rmSync(ctx); renameSync(`${ctx}.moved`, ctx); },
  }), /changed while it was being accepted/);
  assert.deepEqual(ls(outside), []);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('text after a comment on the same line is never a heading', async () => {
  const { headings, wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.deepEqual(headings('<!-- note -->## Problem\n\n## Real\n'), ['Real']);
  assert.deepEqual(headings('<!--\nx\n--> ## Problem\n\n## Real\n'), ['Real']);
  assert.equal(wordCount('<!-- note -->two words\n'), 2);
  const dir = copySample();
  edit(dir, 'project.md', (t) => t + '\n<!-- x --><div>\n');
  assert.ok(validateProject(dir).results.find((x) => x.name === 'project').rules.includes('html'));
  rmSync(dir, { recursive: true });
});

test('only an ordered list starting at 1 interrupts a paragraph', async () => {
  const { visibleText } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(visibleText('ordinary `open\n2. still <!-- TODO -->\nclose`\n', { keepCode: true }), 'ordinary `open\n2. still <!-- TODO -->\nclose`\n');
  assert.equal(visibleText('ordinary `open\n1. item <!-- TODO -->\nclose`\n', { keepCode: true }), 'ordinary `open\n1. item \nclose`\n');
});

test('a block quote that opens with indented code interrupts the paragraph before it', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('paragraph\n>     alpha beta\n'), 1);
  // Inside the same quote, an indented line still continues the paragraph.
  assert.equal(wordCount('> paragraph\n>     still prose\n'), 3);
});

test('frontmatter quotes count only as a matching pair', async () => {
  const { parseFrontmatter } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // Never quietly cleaned up into a valid value.
  assert.notEqual(parseFrontmatter("---\nstatus: 'accepted\n---\n").data.status, 'accepted');
  assert.notEqual(parseFrontmatter('---\ndoc: "project\'\n---\n').data.doc, 'project');
  assert.equal(parseFrontmatter('---\nstatus: "accepted"\n---\n').data.status, 'accepted');
});

test('--doc reports only the doc it checked, never "all accepted"', async () => {
  const { main } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const logs = [];
  const l = console.log; console.log = (m) => logs.push(String(m));
  try { main(['node', 'v', dir, '--doc', 'project']); } finally { console.log = l; }
  assert.ok(!logs.join('\n').includes('All Getting Started docs accepted'));
  assert.match(logs.join('\n'), /project\.md passes/);
  rmSync(dir, { recursive: true });
});

test('more CommonMark boundaries: ordered fences, comment blocks after lists, setext headings', async () => {
  const { headings, wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.deepEqual(headings('para\n2. ```\n## Visible\n'), ['Visible']);
  assert.deepEqual(headings('para\n2. ```\n   ## Visible\n'), ['Visible']);
  assert.deepEqual(headings('\n2. ```\n## Hidden\n'), ['Hidden']);
  assert.equal(wordCount('- item\n<!-- note -->\n    code words\n'), 1);
  assert.equal(wordCount('Heading\n===\n    code words\n'), 1);
  assert.equal(wordCount('Heading\n--\n    code words\n'), 1);
});

test('--accept: a write through the temporary name after placement never reaches the doc', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  let wrote = false;
  // A watcher writes through the temporary name after placement and before
  // that name is gone: the placement is a copy, a file of its own.
  const afterPlace = (tmp) => { writeFileSync(tmp, 'a watcher wrote this'); wrote = true; };
  const r = mod.acceptDoc(dir, 'ui', '2026-10-04', { afterPlace });
  assert.ok(wrote);
  assert.equal(r.ok, true);
  assert.match(readFileSync(path, 'utf8'), /status: accepted/);
  rmSync(dir, { recursive: true });
});

test('a heading opening a list item, and a short setext underline, are block boundaries', async () => {
  const { wordCount, visibleText } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('- ## Example\n      code words here\n'), 1);
  assert.equal(visibleText('open `\n--\ntext <!-- TODO -->\nclose `\n', { keepCode: true }), 'open `\n--\ntext \nclose `\n');
});

test('--accept never deletes a file that replaces its temporary name after the look', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { renameSync } = await import('node:fs');
  const dir = copySample();
  let replaced;
  mod.testHooks.afterLook = (p) => {
    if (replaced || !p.endsWith('.tmp')) return;
    replaced = p;
    writeFileSync(`${p}.x`, 'someone else');
    renameSync(`${p}.x`, p);
  };
  try { mod.acceptDoc(dir, 'ui', '2026-10-04'); } catch { /* either outcome is fine */ } finally { mod.testHooks.afterLook = null; }
  assert.ok(replaced);
  assert.equal(readFileSync(replaced, 'utf8'), 'someone else');
  rmSync(dir, { recursive: true });
});

test('an indented code block in a list item ends at its own code column', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('- item\n\n      code\n    ordinary prose\n'), 3);
  assert.equal(wordCount('- item\n\n      code\n      more code\n'), 1);
});

test('--accept never replaces a file that appears at the .old name', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  const before = readFileSync(path, 'utf8');
  let foreign;
  assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04', {
    beforeMoveAside: (old) => { foreign = old; writeFileSync(old, 'someone else'); },
  }), /something appeared at/);
  assert.equal(readFileSync(foreign, 'utf8'), 'someone else');
  assert.equal(readFileSync(path, 'utf8'), before);
  rmSync(dir, { recursive: true });
});

test('without hard links, --accept reserves the .old name and still works', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  const dir = copySample();
  try { assert.equal(mod.acceptDoc(dir, 'ui', '2026-10-04').ok, true); } finally { Object.assign(mod.fsOps, real); }
  assert.match(readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8'), /status: accepted/);
  rmSync(dir, { recursive: true });
});

test('dybs-check checks readiness only for docs that are not skipped', () => {
  const t = readFileSync(join(ROOT, 'skills/dybs-check/SKILL.md'), 'utf8');
  const step = t.slice(t.indexOf('6. **Readiness.**'), t.indexOf('7. **Depth.**'));
  assert.match(step, /does not list under `skip:`/);
});

test('indented code inside a nested list item starts four past the innermost item', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('10. outer\n    - nested\n\n        visible prose here\n'), 6);
  assert.equal(wordCount('10. outer\n    - nested\n\n          code here\n'), 3);
});

test('without hard links, --accept never loses an edit made while moving the doc aside', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  const dir = copySample();
  let err;
  try {
    mod.acceptDoc(dir, 'ui', '2026-10-04', { beforeAside: (p) => writeFileSync(p, 'edited after the copy') });
  } catch (e) { err = e; } finally { Object.assign(mod.fsOps, real); }
  assert.ok(err);
  // Back at its own name when that is still free, else kept where the error
  // says: either way the edit is where the user can find it.
  const kept = /back at its own name/.test(err.message) ? join(dir, 'dybs/context/ui.md') : err.message.match(/your version is kept at (\S+?)(;|$)/)?.[1];
  assert.ok(kept, err.message);
  assert.equal(readFileSync(kept, 'utf8'), 'edited after the copy');
  rmSync(dir, { recursive: true });
});

test('--accept refuses a project.md that is a link to a file elsewhere', async () => {
  const { renameSync } = await import('node:fs');
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  renameSync(join(dir, 'dybs/project.md'), join(outside, 'project.md'));
  symlinkSync(join(outside, 'project.md'), join(dir, 'dybs/project.md'));
  const r = acceptDoc(dir, 'ui', '2026-10-04');
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /refusing to accept/);
  assert.match(readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8'), /status: draft/);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('fence closers measured from the container; quotes inside list items; quotes ending lists', async () => {
  const { wordCount, headings } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // A closer may be indented at most three past its container, so this fence never closes.
  assert.deepEqual(headings('  ```\n     ```\n## Hidden\n'), []);
  // A quote inside a list item keeps its fence across continuation lines.
  assert.equal(wordCount('- > ```\n  > code words\n  > ```\n'), 0);
  assert.equal(wordCount('10. > ```\n    > code words\n    > ```\n'), 0);
  // A top-level quote ends the list, so a later indented block is code.
  assert.equal(wordCount('- item\n> quote\n\n    code here\n'), 2);
  // Unchanged: fences in a list item and in a quoted list item still close.
  assert.deepEqual(headings('- ```\n  x\n  ```\n## Shown\n'), ['Shown']);
  assert.deepEqual(headings('> - ```\n>   x\n>   ```\n## Shown\n'), ['Shown']);
});

test('doc skills stop without the method README and fingerprint each acceptance', () => {
  for (const doc of ['prd', 'scope', 'domain', 'architecture', 'ux', 'ui']) {
    const t = readFileSync(join(ROOT, `skills/dybs-${doc}/SKILL.md`), 'utf8');
    assert.match(t, /\*\*No `dybs\/README\.md`, or one that cannot be read:\*\*[\s\S]*?stop/, doc);
    assert.match(t, /\*\*Accepting:\*\*[\s\S]*?`--accept <name>`/, doc);
    assert.ok(t.includes(`when the human accepts, \`--accept ${doc}\``), doc);
  }
});

test('--accept undoes an acceptance whose required input changed while it ran', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  for (const [hook, input] of [['beforeWrite', 'dybs/context/ux.md'], ['beforePlacedCheck', 'dybs/project.md']]) {
    const dir = copySample();
    const path = join(dir, 'dybs/context/ui.md');
    const before = readFileSync(path, 'utf8');
    assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04', {
      [hook]: () => writeFileSync(join(dir, input), 'not a valid doc any more'),
    }), new RegExp(`${input} changed while`));
    // The acceptance does not stand: the doc is back as it was.
    assert.equal(readFileSync(path, 'utf8'), before, hook);
    rmSync(dir, { recursive: true });
  }
});

test('--accept rollback never deletes a save that replaces the placed doc', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { renameSync } = await import('node:fs');
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  let saved = false;
  let failing = false;
  // An editor saves atomically (temp file + rename) after the rollback has
  // checked the placed doc and before it is removed.
  mod.testHooks.afterLook = (p) => {
    if (saved || !failing || p !== path) return;
    saved = true;
    writeFileSync(`${p}.x`, 'the editor saved this');
    renameSync(`${p}.x`, p);
  };
  try {
    assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04', {
      beforePlacedCheck: () => { failing = true; throw new Error('fail after placement'); },
    }), /fail after placement/);
  } finally { mod.testHooks.afterLook = null; }
  assert.ok(saved);
  assert.equal(readFileSync(path, 'utf8'), 'the editor saved this');
  rmSync(dir, { recursive: true });
});

test('an unclosed <!-- in a paragraph is literal text, not a comment to the end', async () => {
  const { visibleText } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // Never closed: CommonMark shows everything after it (checked against commonmark.js).
  assert.match(visibleText('ordinary <!-- never closes\nTODO visible\n'), /TODO visible/);
  assert.match(visibleText('ordinary <!-- a\n\nTODO later\n-->\n'), /TODO later/);
  // Closed later in the same paragraph, or opening a block: hidden.
  assert.doesNotMatch(visibleText('ordinary <!-- a\nTODO hidden\n-->\n'), /TODO/);
  assert.doesNotMatch(visibleText('<!-- a\n\nTODO hidden\n'), /TODO/);
});

test('without hard links, --accept re-checks the folders right before moving the doc aside', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { renameSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const real = { ...mod.fsOps };
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  mkdirSync(join(outside, 'context'));
  writeFileSync(join(outside, 'context/ui.md'), 'someone else');
  let swapped = false;
  try {
    // After the copy, dybs/ becomes a link to an outside folder with its own ui.md.
    assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04', {
      beforeAside: () => {
        swapped = true;
        renameSync(join(dir, 'dybs'), join(dir, 'dybs.moved'));
        symlinkSync(outside, join(dir, 'dybs'));
      },
    }), /changed/);
  } finally { Object.assign(mod.fsOps, real); }
  assert.ok(swapped);
  assert.equal(readFileSync(join(outside, 'context/ui.md'), 'utf8'), 'someone else', 'the outside doc keeps its name');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('--accept reports a previous version it could not remove instead of claiming a clean success', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  mod.fsOps.rename = (from, to) => {
    if (from.endsWith('.old')) throw Object.assign(new Error('locked'), { code: 'EPERM' });
    return real.rename(from, to);
  };
  let r;
  try { r = mod.acceptDoc(dir, 'ui', '2026-10-04'); } finally { Object.assign(mod.fsOps, real); }
  assert.equal(r.ok, true);
  assert.match((r.warnings || []).join(' '), /kept at \S+\.old/);
  rmSync(dir, { recursive: true });
});

test('a heading inside an unclosed comment in a list item never counts as present', async () => {
  const { headings } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // CommonMark: `- <!--` opens an HTML block in the item, to the end (checked against commonmark.js).
  assert.deepEqual(headings('- <!--\n  ## Problem\n'), []);
  assert.deepEqual(headings('10. <!--\n    ## Problem\n'), []);
  assert.deepEqual(headings('## Goal\n'), ['Goal']);
});

test('list indentation is measured in tab-expanded columns, and a lazy line keeps its paragraph open', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // `-\t` puts the content at column four: six spaces is prose, not code
  // (checked against commonmark.js).
  assert.equal(wordCount('-\titem\n\n      six words\n'), 3);
  // A line that drops out of the quote lazily continues its paragraph, so
  // the re-quoted indented line is prose too.
  assert.equal(wordCount('> q\nlazy\n>       deep words\n'), 4);
  // A real indented block is still code.
  assert.equal(wordCount('-\titem\n\n        code words\n'), 1);
});

test('--doc checks the docs the named doc cannot be written without', () => {
  const dir = copySample();
  const ux = join(dir, 'dybs/context/ux.md');
  rmSync(ux);
  let r = validateProject(dir, 'ui');
  assert.equal(r.ok, false);
  assert.match(r.results.find((x) => x.name === 'ux').errors.join(' '), /ui cannot be written without it/);
  writeFileSync(ux, 'not a valid doc');
  r = validateProject(dir, 'ui');
  assert.equal(r.ok, false);
  assert.ok(r.results.find((x) => x.name === 'ux').errors.length);
  rmSync(dir, { recursive: true });
});

test('--accept re-checks the folders right before linking the doc aside', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { renameSync, readdirSync } = await import('node:fs');
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  mkdirSync(join(outside, 'context'));
  writeFileSync(join(outside, 'context/ui.md'), 'someone else');
  assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04', {
    beforeMoveAside: () => {
      renameSync(join(dir, 'dybs'), join(dir, 'dybs.moved'));
      symlinkSync(outside, join(dir, 'dybs'));
    },
  }), /changed/);
  // Nothing was created or removed outside the project.
  assert.deepEqual(readdirSync(join(outside, 'context')), ['ui.md']);
  assert.equal(readFileSync(join(outside, 'context/ui.md'), 'utf8'), 'someone else');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('only paragraph text takes a setext underline, and 2. or a fence with a backtick in its info never interrupts one', async () => {
  const { wordCount, visibleText } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // Each case is checked against commonmark.js.
  // `==` after a heading starts a paragraph; the indented line continues it.
  assert.equal(wordCount('# Title\n==\n    many words\n'), 3);
  // A lazy `==` is paragraph text, not an underline.
  assert.equal(wordCount('> q\ntext\n==\n    code words\n'), 4);
  // `2. <!--` after paragraph text is more of that paragraph: the opener is literal.
  assert.match(visibleText('ordinary\n2. <!--\n   TODO x\n', { keepCode: true }), /TODO x/);
  // ```` ``` bad` ```` is no fence, so it does not end the open code span.
  assert.match(visibleText('open ``\n``` bad`\ntext <!-- TODO -->\n``\n', { keepCode: true }), /TODO/);
});

test('emphasized placeholders and inline HTML anywhere in a line are caught', () => {
  for (const p of ['_TODO_', '*TBD*', '__TODO__']) {
    assert.ok(validateDoc('prd', VALID_PRD + `\nStill ${p} here.\n`).rules.includes('placeholder'), p);
  }
  // `TODOs` is a word, not the placeholder.
  assert.ok(!validateDoc('prd', VALID_PRD + '\nNo TODOs left.\n').rules.includes('placeholder'));
  const hidden = VALID_PRD.replace('## Goals', 'intro <details>\n\n## Goals') + '\ntext </details>\n';
  assert.ok(validateDoc('prd', hidden).rules.includes('html'));
  // Code spans, escapes and autolinks are not raw HTML.
  for (const ok of ['use `<details>` here', 'a \\<div> b', 'see <https://example.com>']) {
    assert.ok(!validateDoc('prd', VALID_PRD + `\n${ok}\n`).rules.includes('html'), ok);
  }
});

test('--accept refuses a doc swapped for a link to the same text, on both move-aside paths', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  for (const noLinks of [false, true]) {
    const dir = copySample();
    const path = join(dir, 'dybs/context/ui.md');
    const theirs = join(dir, 'their-ui.md');
    writeFileSync(theirs, readFileSync(path, 'utf8'));
    if (noLinks) mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
    try {
      assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04', {
        beforeMoveAside: () => { rmSync(path); symlinkSync(theirs, path); },
      }), /no longer a regular file/);
    } finally { Object.assign(mod.fsOps, real); }
    const { lstatSync } = await import('node:fs');
    assert.ok(lstatSync(path).isSymbolicLink(), `the user's link stays (noLinks=${noLinks})`);
    rmSync(dir, { recursive: true });
  }
});

test('--accept stops without a readable method README', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  for (const breakIt of [(p) => rmSync(p), (p) => { rmSync(p); mkdirSync(p); }]) {
    const dir = copySample();
    const path = join(dir, 'dybs/context/ui.md');
    const before = readFileSync(path, 'utf8');
    breakIt(join(dir, 'dybs/README.md'));
    const r = mod.acceptDoc(dir, 'ui', '2026-10-04');
    assert.equal(r.ok, false);
    assert.match(r.errors.join(' '), /README\.md/);
    assert.equal(readFileSync(path, 'utf8'), before);
    rmSync(dir, { recursive: true });
  }
});

test('--accept cleanup re-checks the folders right before removing the old version', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { renameSync, linkSync, existsSync: exists } = await import('node:fs');
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  mkdirSync(join(outside, 'context'));
  let kept = null;
  // After the cleanup's check, dybs/ becomes a link to an outside folder
  // holding another name for the very same old file.
  mod.testHooks.afterLook = (p) => {
    if (kept || !p.endsWith('.old')) return;
    kept = join(outside, 'context', p.split('/').at(-1));
    linkSync(p, kept);
    renameSync(join(dir, 'dybs'), join(dir, 'dybs.moved'));
    symlinkSync(outside, join(dir, 'dybs'));
  };
  try { mod.acceptDoc(dir, 'ui', '2026-10-04'); } catch { /* either outcome is fine */ } finally { mod.testHooks.afterLook = null; }
  assert.ok(kept, 'the hook ran on the old version');
  assert.ok(exists(kept), 'the outside name must survive');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('2. followed by a heading after paragraph text is more of that paragraph', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // commonmark.js: one paragraph, so the indented line is prose.
  assert.equal(wordCount('ordinary\n2. ## fake\n    many words\n'), 5);
});

test('without hard links, a placement copy that fails halfway leaves nothing behind', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  mod.fsOps.write = (fd) => { real.write(fd, 'partial'); throw Object.assign(new Error('no space left'), { code: 'ENOSPC' }); };
  const dir = mkdtempSync(join(tmpdir(), 'dybs-place-'));
  try {
    writeFileSync(join(dir, 'from'), 'new');
    assert.throws(() => mod.placeNoClobber(join(dir, 'from'), join(dir, 'to')), (e) => e.code === 'ENOSPC');
    assert.ok(!existsSync(join(dir, 'to')), 'the partial copy is removed');
  } finally { Object.assign(mod.fsOps, real); rmSync(dir, { recursive: true }); }
});

test('--accept names the real place of a previous version it could not remove', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  // The final unlink of the old version fails after its private move.
  mod.fsOps.rm = (p, ...rest) => {
    if (/\.old\.[0-9a-f-]{36}\.rm$/.test(p)) throw Object.assign(new Error('locked'), { code: 'EPERM' });
    return real.rm(p, ...rest);
  };
  let r;
  try { r = mod.acceptDoc(dir, 'ui', '2026-10-04'); } finally { Object.assign(mod.fsOps, real); }
  assert.equal(r.ok, true);
  const kept = (r.warnings || []).join(' ').match(/kept at (\S+)$/)?.[1];
  assert.ok(kept && existsSync(kept), `reported ${kept}`);
  rmSync(dir, { recursive: true });
});

test('HTML right after a code span that closes on a later line is still refused', () => {
  assert.ok(validateDoc('prd', VALID_PRD + '\ntext `code\nstill code` <div>\n').rules.includes('html'));
  assert.ok(!validateDoc('prd', VALID_PRD + '\ntext `code\nstill <div> code` after\n').rules.includes('html'));
});

test('without hard links, --accept never moves a save made after the copy', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { renameSync } = await import('node:fs');
  const real = { ...mod.fsOps };
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  try {
    assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04', {
      beforeAside: (p) => { writeFileSync(`${p}.x`, 'saved by the editor'); renameSync(`${p}.x`, p); },
    }), /changed while it was being moved aside/);
  } finally { Object.assign(mod.fsOps, real); }
  assert.equal(readFileSync(path, 'utf8'), 'saved by the editor');
  rmSync(dir, { recursive: true });
});

test('a comment opened in a quote inside a list item ends when a line leaves that quote', async () => {
  const { visibleText, wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // Each case is checked against commonmark.js.
  assert.match(visibleText('- > <!--\n  TODO visible outside quote\n', { keepCode: true }), /TODO visible/);
  // A deeper quote under plain text starts its own paragraph: `===` there
  // underlines nothing, and the indented line after it is prose.
  assert.equal(wordCount('ordinary\n> ===\n>     hidden words\n'), 3);
  // A quote outside the list item is not the paragraph inside it: the
  // indented line stays prose (CommonMark counts 2 words; never fewer).
  assert.ok(wordCount('- > <!--\n  > more\n> ===\n>     hidden words\n') >= 2);
});

test('--accept never removes its temporary copy through a folder swapped for a link', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { renameSync, linkSync } = await import('node:fs');
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  mkdirSync(join(outside, 'context'));
  let kept = null;
  mod.testHooks.afterLook = (p) => {
    if (kept || !p.endsWith('.tmp')) return;
    kept = join(outside, 'context', p.split('/').at(-1));
    linkSync(p, kept);
    renameSync(join(dir, 'dybs'), join(dir, 'dybs.moved'));
    symlinkSync(outside, join(dir, 'dybs'));
  };
  try { mod.acceptDoc(dir, 'ui', '2026-10-04'); } catch { /* either outcome is fine */ } finally { mod.testHooks.afterLook = null; }
  assert.ok(kept, 'the hook ran on the temporary copy');
  assert.ok(existsSync(kept), 'the outside name must survive');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('without hard links, a move-aside copy in --accept that fails halfway leaves nothing behind', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { readdirSync } = await import('node:fs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  const before = readFileSync(path, 'utf8');
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  mod.fsOps.write = (fd, data) => {
    if (String(data) === before) { real.write(fd, 'partial'); throw Object.assign(new Error('no space left'), { code: 'ENOSPC' }); }
    return real.write(fd, data);
  };
  try { assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04'), /no space left/); } finally { Object.assign(mod.fsOps, real); }
  assert.equal(readFileSync(path, 'utf8'), before);
  assert.deepEqual(readdirSync(join(dir, 'dybs/context')).filter((n) => n.includes('.old')), []);
  rmSync(dir, { recursive: true });
});

test('placeholders written with character references are still placeholders', () => {
  for (const p of ['T&#79;DO', 'T&#x42;D', '&lbrace;&lbrace;name&rbrace;&rbrace;', '&#123;&#123;x}}']) {
    assert.ok(validateDoc('prd', VALID_PRD + `\nStill ${p} here.\n`).rules.includes('placeholder'), p);
  }
  assert.ok(!validateDoc('prd', VALID_PRD + '\nFish &amp; chips.\n').rules.includes('placeholder'));
});

test('a heading inside a list item keeps the item, so its indented prose still counts', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // commonmark.js: an h2 and a paragraph, both inside the item.
  assert.equal(wordCount('- item\n  ## Details\n    many words\n'), 4);
});

test('--doc without a doc name is refused, never a whole-project pass', async () => {
  const err = console.error; const log = console.log;
  console.error = () => {}; console.log = () => {};
  try {
    const { main } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
    // A second `--doc` is refused, not silently dropped.
    for (const args of [['--doc'], ['--doc', ''], ['--doc', '--json'], ['--doc', 'project', '--doc', 'prd']]) {
      assert.equal(main(['node', 'dybs-validate.mjs', SAMPLE, ...args]), 2, args.join(' '));
    }
  } finally { console.error = err; console.log = log; }
});

test('without hard links, --accept checks the folders before a fallback copy writes anything', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { renameSync } = await import('node:fs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  mkdirSync(join(outside, 'context'));
  let swapped = false;
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  mod.fsOps.open = (from) => {
    if (!swapped && from.endsWith('.tmp')) {
      swapped = true;
      writeFileSync(join(outside, 'context', from.split('/').at(-1)), 'staged elsewhere');
      renameSync(join(dir, 'dybs'), join(dir, 'dybs.moved'));
      symlinkSync(outside, join(dir, 'dybs'));
    }
    return real.open(from);
  };
  try { assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04'), /changed/); } finally { Object.assign(mod.fsOps, real); }
  assert.ok(swapped);
  assert.ok(!existsSync(join(outside, 'context/ui.md')), 'nothing is written outside');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('compact comments <!--> and <!---> close at once', async () => {
  const { visibleText } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // commonmark.js: a complete comment, then an ordinary paragraph.
  assert.match(visibleText('<!-->\nTODO after\n', { keepCode: true }), /TODO after/);
  assert.match(visibleText('<!--->\nTODO after\n', { keepCode: true }), /TODO after/);
});

test('--doc on a doc under skip: is not reported as passing', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace(/^skip:.*$/m, 'skip: ui'));
  rmSync(join(dir, 'dybs/context/ui.md'));
  const r = validateProject(dir, 'ui');
  assert.equal(r.ok, false);
  assert.match(r.results.find((x) => x.name === 'ui').errors.join(' '), /under skip/);
  rmSync(dir, { recursive: true });
});

test('a tag on the opening line of a multi-line code span is code, not raw HTML', () => {
  assert.ok(!validateDoc('prd', VALID_PRD + '\nSee `<span>\ncontinued` here.\n').rules.includes('html'));
  // Prose before the opening run is still judged.
  assert.ok(validateDoc('prd', VALID_PRD + '\n<div> see `<span>\ncontinued` here.\n').rules.includes('html'));
});

test('a folder swapped during the --accept move-aside link leaves no name outside the project', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { renameSync, readdirSync } = await import('node:fs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  mkdirSync(join(outside, 'context'));
  writeFileSync(join(outside, 'context/ui.md'), 'theirs');
  let swapped = false;
  mod.fsOps.link = (from, to) => {
    if (!swapped && to.endsWith('.old')) {
      swapped = true;
      renameSync(join(dir, 'dybs'), join(dir, 'dybs.moved'));
      symlinkSync(outside, join(dir, 'dybs'));
    }
    return real.link(from, to);
  };
  try { assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04'), /changed/); } finally { Object.assign(mod.fsOps, real); }
  assert.ok(swapped);
  assert.deepEqual(readdirSync(join(outside, 'context')).filter((n) => n.endsWith('.old')), []);
  assert.equal(readFileSync(join(outside, 'context/ui.md'), 'utf8'), 'theirs');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('a placeholder written with character references in frontmatter is still a placeholder', () => {
  const t = VALID_PRD.replace(/^---\n/, '---\nnote: T&#79;DO\n');
  assert.ok(validateDoc('prd', t).rules.includes('placeholder'));
});

test('--doc accepts only real doc names, and stray arguments are refused', async () => {
  const { main } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const err = console.error; const log = console.log;
  console.error = () => {}; console.log = () => {};
  try {
    for (const args of [['--doc', 'toString'], ['--doc', 'constructor'], ['/not/the/project'], ['--bogus']]) {
      assert.equal(main(['node', 'dybs-validate.mjs', SAMPLE, ...args]), 2, args.join(' '));
    }
  } finally { console.error = err; console.log = log; }
});

test('--accept accepts only real doc names', async () => {
  const { main } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const err = console.error; const log = console.log;
  console.error = () => {}; console.log = () => {};
  try {
    for (const name of ['toString', 'constructor', '__proto__']) {
      assert.equal(main(['node', 'dybs-validate.mjs', SAMPLE, '--accept', name]), 2, name);
    }
  } finally { console.error = err; console.log = log; }
});

test('--accept refuses a doc the project skips', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace(/^skip:.*$/m, 'skip: ui'));
  const path = join(dir, 'dybs/context/ui.md');
  const before = readFileSync(path, 'utf8');
  const r = acceptDoc(dir, 'ui', '2026-10-04');
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /under skip/);
  assert.equal(readFileSync(path, 'utf8'), before);
  rmSync(dir, { recursive: true });
});

test('without hard links, --accept keeps the doc mode whatever the umask', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  chmodSync(path, 0o644);
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  const old = process.umask(0o077);
  try { assert.equal(mod.acceptDoc(dir, 'ui', '2026-10-04').ok, true); } finally { process.umask(old); Object.assign(mod.fsOps, real); }
  assert.equal(statSync(path).mode & 0o777, 0o644);
  rmSync(dir, { recursive: true });
});

test('a folder swapped during the --accept placement leaves no new name outside the project', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { renameSync, readdirSync } = await import('node:fs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  mkdirSync(join(outside, 'context'));
  let swapped = null;
  mod.fsOps.open = (from) => {
    if (!swapped && from.endsWith('.tmp') && from.includes('ui.md')) {
      swapped = from.split('/').at(-1);
      writeFileSync(join(outside, 'context', swapped), 'theirs');
      renameSync(join(dir, 'dybs'), join(dir, 'dybs.moved'));
      symlinkSync(outside, join(dir, 'dybs'));
    }
    return real.open(from);
  };
  try { assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04'), /changed/); } finally { Object.assign(mod.fsOps, real); }
  assert.ok(swapped);
  assert.ok(!existsSync(join(outside, 'context/ui.md')), 'the placed name is removed again');
  assert.equal(readFileSync(join(outside, 'context', swapped), 'utf8'), 'theirs');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('dybs-start has a recovery step for a method README that cannot be read', () => {
  const t = readFileSync(join(ROOT, 'skills/dybs-start/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(t, /is a file that cannot be read \(its permissions\), stop and ask the human to fix its permissions or move it aside/);
});

test('a list item opening with indented code, and lines leaving that item, are read as CommonMark does', async () => {
  const { visibleText, wordCount, headings } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // `-     <!--`: five spaces after the marker make the rest indented code.
  for (const d of ['-     <!-- TODO\n', '1.     <!-- TODO\n', '> -     <!-- TODO\n']) {
    assert.match(visibleText(d, { keepCode: true }), /TODO/, d);
    assert.ok(!validateDoc('prd', VALID_PRD + '\n' + d).ok, d);
  }
  // Left of the item's content and after an HTML block: indented code.
  assert.match(visibleText('-    <!-- x\n    <!-- TODO\nTODO -->\n', { keepCode: true }), /TODO\nTODO/);
  // A lazy line outside the list's quote is measured from the margin.
  assert.match(visibleText('> - y\n    <!-- TODO\n', { keepCode: true }), /TODO/);
  // A quote closed by a blank line takes its list with it.
  assert.match(visibleText('> - y\n\n    <!-- TODO\nTODO -->\n', { keepCode: true }), /<!-- TODO/);
  // An inline comment that closes keeps its paragraph going.
  assert.equal(wordCount('text\n    <!-- TODO\nTODO -->\n    <!-- TODO\n'), 2);
  // A fence outside the list's quote opens at the margin and holds `## H`.
  assert.deepEqual(headings('> - y\n   ```\n## H\n'), []);
  assert.deepEqual(headings('> - y\n    <!-- TODO\n   ```\n## H\n'), []);
  // `    <!--` at the item's content column opens an HTML block there, so
  // the inline comment above it never closes.
  assert.match(visibleText('- a\n      <!-- TODO\n    <!--\n-->\n', { keepCode: true }), /TODO/);
});

test('a missing method README routes to dybs-start, never to a "readme" phase', async () => {
  const { main } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  rmSync(join(dir, 'dybs/README.md'));
  const logs = [];
  const l = console.log; const e = console.error;
  console.log = (m) => logs.push(m); console.error = () => {};
  try { main(['node', 'v', dir, '--json']); } finally { console.log = l; console.error = e; }
  assert.equal(JSON.parse(logs.join('\n')).next, 'dybs-start');
  logs.length = 0;
  console.log = (m) => logs.push(m); console.error = () => {};
  try { main(['node', 'v', dir]); } finally { console.log = l; console.error = e; }
  assert.ok(!logs.join('\n').includes('Next: readme'));
  rmSync(dir, { recursive: true });
});

test('--accept project refuses checkins: none while a doc it governs is thorough', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace('checkins: each-doc', 'checkins: none'));
  edit(dir, 'context/prd.md', (t) => t.replace('doc: prd\n', 'doc: prd\ndepth: thorough\n'));
  // Whole-project validation already says so; acceptance must agree.
  assert.equal(validateProject(dir).ok, false);
  const before = readFileSync(join(dir, 'dybs/project.md'), 'utf8');
  const r = acceptDoc(dir, 'project', '2026-10-04');
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /prd\.md: "checkins: none"/);
  assert.equal(readFileSync(join(dir, 'dybs/project.md'), 'utf8'), before);
  // Skipped, the doc no longer binds it.
  edit(dir, 'project.md', (t) => t.replace('skip:\n', 'skip: prd, scope, domain, architecture, ux, ui\n'));
  assert.equal(acceptDoc(dir, 'project', '2026-10-04').ok, true);
  rmSync(dir, { recursive: true });
});

test('list items, quotes and formatting cannot hide a placeholder or raw HTML (round 9)', async () => {
  const { visibleText } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // `  2. ` inside an item's paragraph continues it; no comment opens.
  assert.match(visibleText('- ordinary\n  2. <!--\n     TODO\n', { keepCode: true }), /TODO/);
  // Formatting that splits a placeholder still shows it whole.
  for (const x of ['T**O**DO', '[TO](x)DO', 'T`O`DO', '{**{x}**}']) {
    assert.ok(validateDoc('prd', VALID_PRD + '\n' + x + '\n').rules.includes('placeholder'), x);
  }
  // A blank line ends the quote and its fence: the next quote is read.
  assert.ok(validateDoc('prd', VALID_PRD + '\n> ```\n\n> <div>visible</div>\n').rules.includes('html'));
  assert.match(visibleText('- > ```\n>\n  > TODO\n'), /TODO/);
  // `- - <!--`: the comment sits in the inner item, which `  TODO` leaves.
  assert.match(visibleText('- - <!--\n  TODO visible\n', { keepCode: true }), /TODO visible/);
});

test('every list marker on one line counts: `- - item` content sits at column 4', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // commonmark.js: "more words here" is a paragraph in the inner item.
  assert.equal(wordCount('- - item\n\n      more words here\n'), 4);
});

test('--accept rollback never restores the doc outside the project through a swapped folder', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { renameSync, linkSync, symlinkSync, mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  let failing = false;
  let swapped = false;
  mod.fsOps.link = (from, to) => {
    if (failing && !swapped && String(from).endsWith('.old') && to === join(ctx, 'prd.md')) {
      swapped = true;
      // The replacement folder shows the original under its moved-aside name.
      linkSync(from, join(outside, String(from).split('/').at(-1)));
      renameSync(ctx, `${ctx}.moved`);
      symlinkSync(outside, ctx);
    }
    return real.link(from, to);
  };
  let r;
  try {
    r = mod.acceptDoc(dir, 'prd', '2026-10-04', { beforePlace: () => { failing = true; throw new Error('injected failure'); } });
  } catch (e) { r = { ok: false, errors: [e.message] }; } finally { Object.assign(mod.fsOps, real); }
  assert.ok(swapped);
  assert.equal(r.ok, false);
  assert.ok(!existsSync(join(outside, 'prd.md')), 'no doc restored outside the project');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('--accept never removes a file that replaced the placed doc right after placement', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const doc = join(dir, 'dybs/context/prd.md');
  let replaced = false;
  // The placing copy writes the accepted text; right after, another writer
  // renames its own file over the doc.
  mod.fsOps.write = (fd, data) => {
    const r = real.write(fd, data);
    if (!replaced && /status: accepted/.test(String(data))) {
      replaced = true;
      writeFileSync(`${doc}.x`, 'theirs');
      renameSync(`${doc}.x`, doc);
    }
    return r;
  };
  let r;
  try { r = mod.acceptDoc(dir, 'prd', '2026-10-04'); } catch (e) { r = { ok: false, errors: [e.message] }; } finally { Object.assign(mod.fsOps, real); }
  assert.ok(replaced);
  assert.equal(r.ok, false);
  assert.equal(readFileSync(doc, 'utf8'), 'theirs', 'their file is kept');
  rmSync(dir, { recursive: true });
});

test('--accept reports a lookup that fails during rollback instead of taking it for "already removed"', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  let failing = false;
  mod.fsOps.lstat = (p, o) => {
    if (failing && String(p).endsWith('.tmp')) throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
    return real.lstat(p, o);
  };
  let message = '';
  try {
    const r = mod.acceptDoc(dir, 'prd', '2026-10-04', { beforePlace: () => { failing = true; throw new Error('injected failure'); } });
    message = (r.errors || []).join(' ');
  } catch (e) { message = e.message; } finally { Object.assign(mod.fsOps, real); }
  assert.match(message, /EIO/);
  rmSync(dir, { recursive: true });
});

test('--accept never removes a file at the moved-aside name that it did not link there', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { linkSync, mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  let theirs = null;
  mod.fsOps.link = (from, to) => {
    const r = real.link(from, to);
    if (!theirs && String(to).endsWith('.old')) {
      // Right after the move-aside link, the folder is swapped for one
      // holding someone's own file under that same name.
      theirs = join(outside, String(to).split('/').at(-1));
      writeFileSync(theirs, 'theirs');
      renameSync(ctx, `${ctx}.moved`);
      symlinkSync(outside, ctx);
    }
    return r;
  };
  let r;
  try { r = mod.acceptDoc(dir, 'prd', '2026-10-04'); } catch (e) { r = { ok: false, errors: [e.message] }; } finally { Object.assign(mod.fsOps, real); }
  assert.ok(theirs);
  assert.equal(r.ok, false);
  assert.equal(readFileSync(theirs, 'utf8'), 'theirs', 'their file is kept');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('--accept never puts a replacement back outside the project through a swapped folder', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { linkSync, mkdtempSync, readdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  let replaced = null;
  let swapped = false;
  // Replaced after the in-folder identity check, right before the rename:
  // earlier, acceptance refuses before moving anything.
  mod.testHooks.inFolder = (p) => {
    if (replaced || !p.endsWith('.tmp')) return;
    replaced = p;
    writeFileSync(`${p}.x`, 'someone else');
    renameSync(`${p}.x`, p);
  };
  mod.fsOps.link = (from, to) => {
    if (replaced && !swapped && String(from).startsWith(`${replaced}.`) && String(from).endsWith('.rm') && to === replaced) {
      swapped = true;
      linkSync(from, join(outside, String(from).split('/').at(-1)));
      renameSync(ctx, `${ctx}.moved`);
      symlinkSync(outside, ctx);
    }
    return real.link(from, to);
  };
  try { mod.acceptDoc(dir, 'ui', '2026-10-04'); } catch { /* either outcome */ } finally { mod.testHooks.inFolder = null; Object.assign(mod.fsOps, real); }
  assert.ok(swapped);
  assert.deepEqual(readdirSync(outside).filter((f) => f.endsWith('.tmp')), [], 'nothing put back outside the project');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('balanced link destinations and empty list items read as CommonMark does', async () => {
  const { wordCount, visibleText } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // `](foo(bar))` is one destination: the link text and what follows read `TODO`.
  assert.ok(validateDoc('prd', VALID_PRD + '\nT[O](foo(bar))DO\n').rules.includes('placeholder'));
  // `-` alone takes its one space: content at column 2, so five spaces are
  // three inside the item, a paragraph (commonmark.js: `<li>more words here</li>`).
  assert.equal(wordCount('-\n     more words here\n'), 3);
  // ...and `      <!--` under it is four past that, indented code, not a comment.
  assert.match(visibleText('-\n      <!--\n   TODO\n-->\n', { keepCode: true }), /TODO/);
  // An empty item ends at a blank line: what follows is read from the margin.
  assert.match(visibleText('  - \n\n     <!-- x\n    code TODO\n', { keepCode: true }), /TODO/);
  // A bare `-` right after paragraph text is its setext underline, no item:
  // `     <!--` below the heading is indented code.
  assert.match(visibleText('-->\n-\n     <!--\n   TODO\n', { keepCode: true }), /TODO/);
});

test('quoted link titles and inline comments holding `--` cannot hide a placeholder', () => {
  // `"x)"` is the link's title: the destination closes after it, so the text reads TODO.
  assert.ok(validateDoc('prd', VALID_PRD + '\nT[O](foo "x)")DO\n').rules.includes('placeholder'));
  // Inside a paragraph, a comment holding `--` is literal text on the older
  // grammar GitHub renders with, so its TODO is visible there.
  assert.ok(validateDoc('prd', VALID_PRD + '\nordinary <!-- TODO -- bad --> text\n').rules.includes('placeholder'));
  assert.ok(validateDoc('prd', VALID_PRD + '\nordinary <!-- TODO\nstill -- bad --> text\n').rules.includes('placeholder'));
  // A well-formed inline comment, and any block comment, still hide.
  assert.ok(!validateDoc('prd', VALID_PRD + '\nordinary <!-- TODO --> text\n').rules.includes('placeholder'));
  assert.ok(!validateDoc('prd', VALID_PRD + '\n<!-- TODO -- block -->\n').rules.includes('placeholder'));
});

test('items opening with code, link destinations, escapes and escaped title quotes read as CommonMark does', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // `-\t\tfoo`: one column of padding, the rest indented code (CommonMark example 7).
  assert.equal(wordCount('-\t\tfoo bar\n'), 0);
  assert.ok(!validateDoc('prd', VALID_PRD + '\n-     <div>code</div>\n').rules.includes('html'));
  // A link destination in angle brackets is no raw HTML.
  assert.ok(!validateDoc('prd', VALID_PRD + '\nSee [the details](<details>).\n').rules.includes('html'));
  // `\{\{x\}\}` renders as `{{x}}`.
  assert.ok(validateDoc('prd', VALID_PRD + '\n\\{\\{product\\}\\}\n').rules.includes('placeholder'));
  // An escaped quote does not close a link title.
  assert.ok(validateDoc('prd', VALID_PRD + '\nT[O](foo "x\\")")DO\n').rules.includes('placeholder'));
});

test('--accept falls back to copies where link() answers EISDIR (Windows exFAT)', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  mod.fsOps.link = () => { throw Object.assign(new Error('EISDIR: illegal operation on a directory, link'), { code: 'EISDIR' }); };
  let r;
  try { r = mod.acceptDoc(dir, 'prd', '2026-10-04'); } finally { Object.assign(mod.fsOps, real); }
  assert.equal(r.ok, true, (r.errors || []).join(' '));
  rmSync(dir, { recursive: true });
});

test('a reference definition with an angle-bracketed destination is no raw HTML', () => {
  assert.ok(!validateDoc('prd', VALID_PRD + '\nSee [the details].\n\n[the details]: <details>\n').rules.includes('html'));
  // A real tag on its own line still is.
  assert.ok(validateDoc('prd', VALID_PRD + '\n<details>\n').rules.includes('html'));
});

test('link metadata is no prose, formatted headings count, and a FIFO doc never hangs the check', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // Destinations, titles and reference definitions are not shown (commonmark.js).
  assert.equal(wordCount('[hello](https://example.com/a-long-path)\n'), 1);
  assert.equal(wordCount('x [a](<b c> "t t") y\n'), 3);
  assert.equal(wordCount('text\n\n[r]: http://x "a title"\n'), 1);
  // Malformed ones are text, and count.
  assert.equal(wordCount('text [b](c d e)\n'), 5);
  assert.equal(wordCount('[r]: s t\n'), 3);
  // `## **Goals**` renders as Goals.
  const formatted = VALID_PRD.replace(/^## (.+)$/gm, '## **$1**');
  assert.ok(!validateDoc('prd', formatted).rules.includes('sections'), 'formatted headings satisfy the sections');
  // A FIFO at a doc's name: an error, not a hang.
  const dir = copySample();
  rmSync(join(dir, 'dybs/context/prd.md'));
  execFileSync('mkfifo', [join(dir, 'dybs/context/prd.md')]);
  const r = validateProject(dir);
  assert.equal(r.ok, false);
  assert.match(r.results.find((x) => x.name === 'prd').errors.join(' '), /not a regular file/);
  rmSync(dir, { recursive: true });
});

test('--accept never hangs on a FIFO where a doc it reads should be', () => {
  const dir = copySample();
  rmSync(join(dir, 'dybs/context/prd.md'));
  execFileSync('mkfifo', [join(dir, 'dybs/context/prd.md')]);
  // ux requires prd: the FIFO is refused, not read.
  const r = acceptDoc(dir, 'ux', '2026-10-04');
  assert.equal(r.ok, false);
  rmSync(dir, { recursive: true });
});

test('a malformed link never hides raw HTML from the check', () => {
  // Unescaped whitespace makes this no link: `<details>` is rendered raw HTML.
  assert.ok(validateDoc('prd', VALID_PRD + '\n[x](bad destination <details>)\n').rules.includes('html'));
  // A well-formed one is still fine.
  assert.ok(!validateDoc('prd', VALID_PRD + '\n[x](<details>)\n').rules.includes('html'));
});

test('only a well-formed reference definition is left out of the HTML scan, the headings and the word count', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // Trailing text makes this no definition: `<details>` is rendered raw HTML.
  assert.ok(validateDoc('prd', VALID_PRD + '\n[x]: <details> garbage\n').rules.includes('html'));
  // Inside a paragraph it is no definition either.
  assert.ok(validateDoc('prd', VALID_PRD + '\ntext\n[x]: <details>\n').rules.includes('html'));
  // A well-formed one, also with a title, is still fine.
  assert.ok(!validateDoc('prd', VALID_PRD + '\n[x]: <details> "a title"\n').rules.includes('html'));
  // `## [Goals](bad destination)` renders the brackets and the destination.
  const broken = VALID_PRD.replace('## Goals', '## [Goals](bad destination)');
  assert.ok(validateDoc('prd', broken).rules.includes('sections'));
  const linked = VALID_PRD.replace('## Goals', '## [Goals](https://example.com/goals "t")');
  assert.ok(!validateDoc('prd', linked).rules.includes('sections'));
  // A reference link renders its text only when the label is defined.
  const undefinedRef = VALID_PRD.replace('## Goals', '## [Goals][g]');
  assert.ok(validateDoc('prd', undefinedRef).rules.includes('sections'));
  assert.ok(!validateDoc('prd', undefinedRef + '\n[g]: https://example.com\n').rules.includes('sections'));
  // A title on the line after the destination is not shown.
  assert.equal(wordCount('text\n\n[r]: /url\n  "a long title here"\n'), 1);
  assert.equal(wordCount('text\n\n[r]: /url\n(a long title)\n'), 1);
  // Only directly after a definition without a title of its own.
  assert.equal(wordCount('text\n\n[r]: /url "t"\n"shown words"\n'), 3);
  // A label of only whitespace defines nothing.
  assert.equal(wordCount("[ ]: /u\n"), 1);
});

test('a destination is stripped only after a link opener, and headings are compared as rendered', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // No `[` opener: `](<details>)` is text and `<details>` raw HTML.
  assert.ok(validateDoc('prd', VALID_PRD + '\nRaw ](<details>) content\n').rules.includes('html'));
  // An escaped opener is none either.
  assert.ok(validateDoc('prd', VALID_PRD + '\n\\[a](<details>)\n').rules.includes('html'));
  // A link inside link text makes the outer one text (CommonMark).
  assert.ok(validateDoc('prd', VALID_PRD + '\n[a [b](c)](<details>)\n').rules.includes('html'));
  assert.ok(!validateDoc('prd', VALID_PRD + '\n[a](<details>)\n').rules.includes('html'));
  assert.equal(wordCount('Raw ](https://example.com/x) y\n'), 6);
  // `## Wh&#121;` renders as Why.
  const ref = VALID_PRD.replace('## Goals', '## Go&#97;ls');
  assert.ok(!validateDoc('prd', ref).rules.includes('sections'));
});

test('acceptance reports the doc\'s warnings, such as nearing its cap', () => {
  const dir = copySample();
  const result = () => validateProject(dir).results.find((x) => x.name === 'prd');
  edit(dir, 'context/prd.md', (t) => t.replace('status: accepted', 'status: draft').replace(/^accepted.*\n/gm, ''));
  assert.deepEqual(result().warnings, []);
  // Pad the doc until it nears its cap: still valid, now with a warning.
  for (let i = 0; i < 400 && !result().warnings.length; i++) edit(dir, 'context/prd.md', (t) => t + '\nword word word word word\n');
  const mid = result();
  assert.deepEqual(mid.errors, []);
  assert.match(mid.warnings.join(' '), /close to the/);
  const r = acceptDoc(dir, 'prd', '2026-10-04');
  assert.equal(r.ok, true);
  assert.deepEqual(r.warnings, mid.warnings);
  rmSync(dir, { recursive: true });
});

test('headings are read as rendered: inside a list or quote, and with escapes', () => {
  // `- ## Problem` and `> ## Users` render as H2s.
  const contained = VALID_PRD.replace('## Problem', '- ## Problem').replace('## Users', '> ## Users');
  assert.ok(!validateDoc('prd', contained).rules.includes('sections'));
  // A list cannot start at 2 inside a paragraph: there it is text.
  const lazy = VALID_PRD.replace('## Problem', 'text\n2. ## Problem');
  assert.ok(validateDoc('prd', lazy).rules.includes('sections'));
  // Five spaces after the marker make indented code.
  const code = VALID_PRD.replace('## Problem', '-     ## Problem');
  assert.ok(validateDoc('prd', code).rules.includes('sections'));
  // `\'` renders as `'`; an escaped marker stays literal.
  const VALID_UI = readFileSync(join(SAMPLE, 'dybs/context/ui.md'), 'utf8');
  assert.ok(!validateDoc('ui', VALID_UI).rules.includes('sections'));
  const escaped = VALID_UI.replace("## Do and don't", "## Do and don\\'t");
  assert.notEqual(escaped, VALID_UI);
  assert.ok(!validateDoc('ui', escaped).rules.includes('sections'));
  const literal = VALID_PRD.replace('## Goals', '## Go\\*als');
  assert.ok(validateDoc('prd', literal).rules.includes('sections'));
  // An escaped `&` starts no character reference.
  assert.ok(validateDoc('prd', VALID_PRD.replace('## Goals', '## Go\\&#97;ls')).rules.includes('sections'));
});

test('a context folder that cannot be searched fails validation, not "missing"', (t) => {
  const dir = copySample();
  chmodSync(dir, 0o755);
  chmodSync(join(dir, 'dybs/context'), 0o000);
  const cmd = unprivileged([join(ROOT, 'skills/dybs-start/scripts/dybs-validate.mjs'), dir, '--json']);
  if (!cmd) { chmodSync(join(dir, 'dybs/context'), 0o755); rmSync(dir, { recursive: true }); return t.skip(UNPRIVILEGED_SKIP); }
  let out; let code = 0;
  try { out = execFileSync(cmd[0], cmd[1], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { out = e.stdout; code = e.status; }
  chmodSync(join(dir, 'dybs/context'), 0o755);
  assert.notEqual(code, 0, out);
  assert.match(out, /EACCES/);
  rmSync(dir, { recursive: true });
});

test('--accept removes a temporary copy written through a swapped folder', () => {
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  // As if dybs/context had been swapped before the open: the temporary copy
  // now sits in a folder outside the project, under its only name.
  const beforeReplace = () => {
    renameSync(join(dir, 'dybs/context'), join(outside, 'context'));
    symlinkSync(join(outside, 'context'), join(dir, 'dybs/context'));
  };
  assert.throws(() => acceptDoc(dir, 'ui', '2026-10-04', { beforeReplace }), /changed while it was being accepted/);
  assert.deepEqual(readdirSync(join(outside, 'context')).filter((n) => n.includes('.dybs-')), [], 'no temporary copy left outside');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('--accept never strands a folder that replaced a file in the last instant before its removal', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  let hit = null;
  // The cleanup of the moved-aside original meets a user's folder at its name.
  mod.testHooks.beforeMove = (p) => {
    if (hit || !/\.old$/.test(p)) return;
    hit = p;
    rmSync(p);
    mkdirSync(p);
    writeFileSync(join(p, 'notes.md'), 'the user\'s folder');
  };
  let r;
  try { r = acceptDoc(dir, 'ui', '2026-10-04'); } finally { mod.testHooks.beforeMove = null; }
  assert.ok(hit);
  assert.equal(r.ok, true);
  assert.equal(readFileSync(join(hit, 'notes.md'), 'utf8'), 'the user\'s folder');
  assert.deepEqual(readdirSync(ctx).filter((n) => n.endsWith('.rm')), [], 'nothing stranded aside');
  rmSync(dir, { recursive: true });
});

test('headings, placeholders and counts follow CommonMark for nesting, escapes, emphasis and reference labels', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // Recursively balanced destinations are one link.
  assert.ok(!validateDoc('prd', VALID_PRD.replace('## Goals', '## [Goals](foo(bar(baz)))')).rules.includes('sections'));
  assert.equal(wordCount('x [a](foo(bar(baz(qux)))) y\n'), 3);
  // Escaped asterisks render literally: `T*O*DO` is no TODO.
  assert.ok(!validateDoc('prd', VALID_PRD + '\nT\\*O\\*DO\n').rules.includes('placeholder'));
  assert.ok(validateDoc('prd', VALID_PRD + '\nT*O*DO\n').rules.includes('placeholder'));
  // Single tildes are text in CommonMark; only real emphasis is read through.
  // Code span content is literal: no emphasis read through inside it.
  for (const literal of ['G~o~als', 'Goals_', 'Go_al_s', '*Goals', 'G``o***al***s``']) {
    assert.ok(validateDoc('prd', VALID_PRD.replace('## Goals', `## ${literal}`)).rules.includes('sections'), literal);
  }
  for (const formatted of ['*Goals*', '_Goals_', 'G*oa*ls', '***Goals***', '`Goals`']) {
    assert.ok(!validateDoc('prd', VALID_PRD.replace('## Goals', `## ${formatted}`)).rules.includes('sections'), formatted);
  }
  // A full reference link shows its text, not its label.
  assert.equal(wordCount('[shown][three hidden words]\n\n[three hidden words]: /u\n'), 1);
  // Not after an escaped opener: then the label is a link of its own, shown.
  assert.equal(wordCount('\\[x][three hidden words]\n\n[three hidden words]: /u\n'), 4);
});

test('character references are counted as the text they render', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('A &amp; B\n'), 2);
  assert.equal(wordCount('Fran&#231;ais\n'), 1);
  // In code, and after an escaped `&`, a reference is shown as written.
  assert.equal(wordCount('`A &amp; B`\n'), 3);
  assert.equal(wordCount('A \\&amp; B\n'), 3);
  // A code span that may continue on the next line keeps its paragraph raw.
  assert.equal(wordCount('x `open\n&amp; y`\n'), 4);
});

test('a heading in a quote inside a list item counts', () => {
  assert.ok(!validateDoc('prd', VALID_PRD.replace('## Goals', '- > ## Goals')).rules.includes('sections'));
  assert.ok(!validateDoc('prd', VALID_PRD.replace('## Goals', '> - > ## Goals')).rules.includes('sections'));
});

test('project.md is validated from the same snapshot its settings came from', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const projectPath = join(dir, 'dybs/project.md');
  // Saved between the settings read and its own validation: this run judges
  // the old project.md, never a mix of the two.
  mod.validateHooks.afterSettings = () => writeFileSync(projectPath, readFileSync(projectPath, 'utf8').replace(/^doc: project$/m, 'doc: wrong'));
  let r;
  try { r = validateProject(dir); } finally { mod.validateHooks.afterSettings = null; }
  assert.deepEqual(r.results.find((x) => x.name === 'project').errors, []);
  rmSync(dir, { recursive: true });
});

test('--accept puts back an edit written in place just before a removal, never deletes it', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  let hit = false;
  // The moved-aside original was checked; an editor still holding it open
  // writes once more before the unlink.
  mod.testHooks.afterLook = (p) => {
    if (hit || !/\.old$/.test(p)) return;
    hit = true;
    writeFileSync(p, 'EDITED in place', { flag: 'r+' });
  };
  let r;
  try { r = acceptDoc(dir, 'ui', '2026-10-04'); } finally { mod.testHooks.afterLook = null; }
  assert.ok(hit);
  assert.equal(r.ok, true);
  assert.match(r.warnings.join(' '), /kept at/);
  assert.equal(readdirSync(ctx).filter((n) => { try { return readFileSync(join(ctx, n), 'utf8').startsWith('EDITED'); } catch { return false; } }).length, 1);
  rmSync(dir, { recursive: true });
});

test('--accept removes the private name of a file put back only while it is that file', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  let oldAt = null;
  let replaced = false;
  // Replaced after the in-folder identity check, right before the rename:
  // earlier, acceptance refuses before moving anything.
  mod.testHooks.inFolder = (p) => {
    if (oldAt || !/\.old$/.test(p)) return;
    oldAt = p;
    writeFileSync(`${p}.x`, 'first user file');
    renameSync(`${p}.x`, p);
  };
  mod.fsOps.link = (from, to) => {
    const r = real.link(from, to);
    if (!replaced && to === oldAt && /\.rm$/.test(from)) {
      replaced = true;
      writeFileSync(`${from}.y`, 'second user file');
      renameSync(`${from}.y`, from);
    }
    return r;
  };
  try { acceptDoc(dir, 'ui', '2026-10-04'); } finally { mod.testHooks.inFolder = null; Object.assign(mod.fsOps, real); }
  assert.ok(replaced);
  const texts = readdirSync(ctx).map((n) => { try { return readFileSync(join(ctx, n), 'utf8'); } catch { return ''; } });
  assert.ok(texts.includes('first user file'));
  assert.ok(texts.includes('second user file'), 'the file at the private name survives');
  rmSync(dir, { recursive: true });
});

test('--accept without hard links puts a changed doc back without replacing a new save', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  const beforeAside = () => writeFileSync(path, 'edited in place', { flag: 'r+' });
  mod.testHooks.beforePutBack = (p) => writeFileSync(p, 'a new save');
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  let r = null;
  let err = null;
  try { r = acceptDoc(dir, 'ui', '2026-10-04', { beforeAside }); } catch (e) { err = e; } finally { mod.testHooks.beforePutBack = null; Object.assign(mod.fsOps, real); }
  assert.match(err?.message ?? r?.errors?.join(' ') ?? '', /changed while it was being moved aside/);
  assert.equal(readFileSync(path, 'utf8'), 'a new save');
  const ctx = dirname(path);
  assert.ok(readdirSync(ctx).some((n) => { try { return readFileSync(join(ctx, n), 'utf8').startsWith('edited in place'); } catch { return false; } }), 'the edited doc is kept');
  rmSync(dir, { recursive: true });
});

test('--doc refuses a doc reached through a link, as --accept does', () => {
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  const doc = join(dir, 'dybs/context/ui.md');
  writeFileSync(join(outside, 'ui.md'), readFileSync(doc, 'utf8'));
  rmSync(doc);
  symlinkSync(join(outside, 'ui.md'), doc);
  const r = validateProject(dir, 'ui');
  assert.equal(r.ok, false);
  assert.match(r.results.find((x) => x.name === 'ui').errors.join(' '), /symbolic link/);
  assert.equal(acceptDoc(dir, 'ui', '2026-10-04').ok, false);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('--accept keeps the private name when a put-back landed outside through a folder swapped and restored', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  let oldAt = null;
  let swapped = false;
  // Replaced after the in-folder identity check, right before the rename:
  // earlier, acceptance refuses before moving anything.
  mod.testHooks.inFolder = (p) => {
    if (oldAt || !/\.old$/.test(p)) return;
    oldAt = p;
    writeFileSync(`${p}.x`, 'a user file');
    renameSync(`${p}.x`, p);
  };
  mod.fsOps.link = (from, to) => {
    if (swapped || to !== oldAt || !/\.rm$/.test(from)) return real.link(from, to);
    swapped = true;
    real.link(from, join(outside, from.split('/').at(-1)));
    renameSync(ctx, `${ctx}.moved`);
    symlinkSync(outside, ctx);
    try { return real.link(from, to); } finally { rmSync(ctx); renameSync(`${ctx}.moved`, ctx); }
  };
  try { acceptDoc(dir, 'ui', '2026-10-04'); } finally { mod.testHooks.inFolder = null; Object.assign(mod.fsOps, real); }
  assert.ok(swapped);
  assert.ok(readdirSync(ctx).some((n) => { try { return readFileSync(join(ctx, n), 'utf8') === 'a user file'; } catch { return false; } }), 'the user file is still in dybs/context');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('a malformed link is no placeholder, and an ordered item after a quoted heading starts a list', () => {
  // `(bad destination)` is no link destination: the text is not TODO.
  assert.ok(!validateDoc('prd', VALID_PRD + '\nT[O](bad destination)DO\n').rules.includes('placeholder'));
  assert.ok(validateDoc('prd', VALID_PRD + '\nT[O](good)DO\n').rules.includes('placeholder'));
  // After a heading inside the same quote, `2.` may start a list.
  const quoted = VALID_PRD.replace('## Goals', '> ## Intro\n> 2. ## Goals');
  assert.ok(!validateDoc('prd', quoted).rules.includes('sections'));
  assert.ok(validateDoc('prd', VALID_PRD.replace('## Goals', '> text\n> 2. ## Goals')).rules.includes('sections'));
});

test('code spans keep link syntax as text, defined references can split a placeholder, and a break ends a block', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // Inline code renders as written: all four words count.
  assert.equal(wordCount('`[shown][three hidden words]`\n\n[three hidden words]: /u\n'), 4);
  assert.equal(wordCount('`[a](http://x/y)` z\n'), 5);
  // `T[O][r]DO` renders TODO when `r` is defined.
  assert.ok(validateDoc('prd', VALID_PRD + '\nT[O][r]DO\n\n[r]: /url\n').rules.includes('placeholder'));
  assert.ok(validateDoc('prd', VALID_PRD + '\nT[O][]DO\n\n[o]: /url\n').rules.includes('placeholder'));
  // A thematic break ends the block before it: `2.` may start a list.
  assert.ok(!validateDoc('prd', VALID_PRD.replace('## Goals', '***\n2. ## Goals')).rules.includes('sections'));
});

test('a linked project.md is rejected without ever being opened', (t) => {
  const dir = copySample();
  chmodSync(dir, 0o755);
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  chmodSync(outside, 0o755);
  const target = join(outside, 'project.md');
  writeFileSync(target, readFileSync(join(dir, 'dybs/project.md'), 'utf8'));
  // Unreadable: opening it would fail, so only a clean rejection passes.
  chmodSync(target, 0o000);
  rmSync(join(dir, 'dybs/project.md'));
  symlinkSync(target, join(dir, 'dybs/project.md'));
  const cmd = unprivileged([join(ROOT, 'skills/dybs-start/scripts/dybs-validate.mjs'), dir, '--doc', 'project', '--json']);
  if (!cmd) { rmSync(dir, { recursive: true }); rmSync(outside, { recursive: true }); return t.skip(UNPRIVILEGED_SKIP); }
  let out; let code = 0;
  try { out = execFileSync(cmd[0], cmd[1], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { out = `${e.stdout}${e.stderr}`; code = e.status; }
  assert.notEqual(code, 0);
  assert.match(out, /symbolic link/, out);
  assert.doesNotMatch(out, /EACCES/);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('a doc swapped for a link right before it is read is never read through the link', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { symlinkSync } = await import('node:fs');
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  const doc = join(dir, 'dybs/context/ui.md');
  writeFileSync(join(outside, 'ui.md'), readFileSync(doc, 'utf8'));
  mod.validateHooks.beforeRead = (p) => {
    if (p !== doc) return;
    rmSync(doc);
    symlinkSync(join(outside, 'ui.md'), doc);
  };
  let r;
  try { r = validateProject(dir, 'ui'); } finally { mod.validateHooks.beforeRead = null; }
  assert.equal(r.ok, false);
  assert.notDeepEqual(r.results.find((x) => x.name === 'ui').errors, []);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('a folder swapped for a link around a doc read fails --doc', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  const ctx = join(dir, 'dybs/context');
  mod.validateHooks.beforeRead = (p) => {
    if (p !== join(ctx, 'ui.md')) return;
    renameSync(ctx, join(outside, 'context'));
    symlinkSync(join(outside, 'context'), ctx);
  };
  let r;
  try { r = validateProject(dir, 'ui'); } finally { mod.validateHooks.beforeRead = null; }
  assert.equal(r.ok, false);
  assert.match(r.results.find((x) => x.name === 'ui').errors.join(' '), /symbolic link/);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('destinations allow only punctuation escapes and one line ending; labels fold case; a destination may follow its label line', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // `\ ` escapes nothing in a destination: no link, so `<details>` is raw.
  assert.ok(validateDoc('prd', VALID_PRD + '\n[x](foo\\ <details>)\n').rules.includes('html'));
  // One line ending inside the target is allowed: `T[O](\nurl)DO` reads TODO.
  assert.ok(validateDoc('prd', VALID_PRD + '\nT[O](\nurl)DO\n').rules.includes('placeholder'));
  // A definition whose destination is on the next line.
  assert.ok(validateDoc('prd', VALID_PRD + '\nT[O][r]DO\n\n[r]:\n /url\n').rules.includes('placeholder'));
  assert.equal(wordCount('[r]:\n/url\n'), 0);
  // An underline after `[r]:` makes a heading, not a definition.
  assert.equal(wordCount('[r]:\n===\n'), 1);
  // `ẞ` folds to `ss`.
  assert.ok(validateDoc('prd', VALID_PRD + '\nT[O][ẞ]DO\n\n[ss]: /url\n').rules.includes('placeholder'));
});

test('a dybs/ folder that is a link is rejected before its README is opened', (t) => {
  const dir = copySample();
  chmodSync(dir, 0o755);
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  chmodSync(outside, 0o755);
  renameSync(join(dir, 'dybs'), join(outside, 'dybs'));
  symlinkSync(join(outside, 'dybs'), join(dir, 'dybs'));
  // Unreadable: opening it would fail, so only a clean rejection passes.
  chmodSync(join(outside, 'dybs/README.md'), 0o000);
  const cmd = unprivileged([join(ROOT, 'skills/dybs-start/scripts/dybs-validate.mjs'), dir, '--json']);
  if (!cmd) { chmodSync(join(outside, 'dybs/README.md'), 0o644); rmSync(dir, { recursive: true }); rmSync(outside, { recursive: true }); return t.skip(UNPRIVILEGED_SKIP); }
  let out; let code = 0;
  try { out = execFileSync(cmd[0], cmd[1], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { out = `${e.stdout}${e.stderr}`; code = e.status; }
  chmodSync(join(outside, 'dybs/README.md'), 0o644);
  assert.notEqual(code, 0);
  assert.match(out, /symbolic link/, out);
  assert.doesNotMatch(out, /EACCES/);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('only the outermost ordered marker must start at 1 to interrupt a paragraph', () => {
  assert.ok(!validateDoc('prd', VALID_PRD.replace('## Goals', 'text\n1. 2. ## Goals')).rules.includes('sections'));
  assert.ok(!validateDoc('prd', VALID_PRD.replace('## Goals', 'text\n- 2. ## Goals')).rules.includes('sections'));
  assert.ok(validateDoc('prd', VALID_PRD.replace('## Goals', 'text\n2. 1. ## Goals')).rules.includes('sections'));
});

test('--accept never undoes a permission change made during acceptance', () => {
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  chmodSync(path, 0o644);
  // Tightened after acceptance captured the mode, before the copy is placed.
  const beforePlace = () => chmodSync(path.replace(/ui\.md$/, readdirSync(dirname(path)).find((n) => n.startsWith('ui.md.dybs-') && n.endsWith('.old'))), 0o600);
  assert.throws(() => acceptDoc(dir, 'ui', '2026-10-04', { beforePlace }), /permissions changed/);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  rmSync(dir, { recursive: true });
});

test('--accept reports a temporary name that another file replaced', () => {
  const dir = copySample();
  let tmpAt = null;
  const afterPlace = (tmp) => {
    tmpAt = tmp;
    writeFileSync(`${tmp}.x`, 'someone else');
    renameSync(`${tmp}.x`, tmp);
  };
  const r = acceptDoc(dir, 'ui', '2026-10-04', { afterPlace });
  assert.equal(r.ok, true);
  assert.match(r.warnings.join(' '), /replaced by another file/);
  assert.equal(readFileSync(tmpAt, 'utf8'), 'someone else');
  rmSync(dir, { recursive: true });
});

test('a definition that opens a list after prose counts, and intraword underscores are text', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // `- [r]: /url` interrupts the paragraph: a definition, document-wide.
  assert.ok(validateDoc('prd', VALID_PRD + '\ntext\n- [r]: /url\n\nT[O][r]DO\n').rules.includes('placeholder'));
  assert.equal(wordCount('text\n- [r]: /url\n'), 1);
  // `T_O_DO` renders as written; `T*O*DO` and code spans still read TODO.
  assert.ok(!validateDoc('prd', VALID_PRD + '\nT_O_DO\n').rules.includes('placeholder'));
  assert.ok(validateDoc('prd', VALID_PRD + '\nT*O*DO\n').rules.includes('placeholder'));
  assert.ok(validateDoc('prd', VALID_PRD + '\nT`O`DO\n').rules.includes('placeholder'));
});

test('the common named references count as the characters they render', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // As written they would glue into one longer word; rendered, they split.
  assert.equal(wordCount('A&nbsp;B\n'), wordCount('A\u00a0B\n'));
  assert.equal(wordCount('A&mdash;B\n'), wordCount('A\u2014B\n'));
  assert.equal(wordCount('Don&apos;t &ldquo;stop&rdquo;\n'), wordCount('Don\'t \u201cstop\u201d\n'));
});

test('a placeholder hidden by markup CommonMark reads through is still found', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  // Delimiter runs longer than three are nested emphasis.
  assert.ok(flagged('\nT****O****DO\n'));
  // A label may hold escaped brackets.
  assert.ok(flagged('\nT[O][a\\]b]DO\n\n[a\\]b]: /url\n'));
  // Block quotes and list items in any order around a definition.
  assert.ok(flagged('\n- > [r]: /url\n\nT[O][r]DO\n'));
  // An ordered item starting at 2 opens a block right after a heading.
  assert.ok(flagged('\n## Why\n2. [r]: /url\n\nT[O][r]DO\n'));
  // Undefined labels show as written.
  assert.ok(!flagged('\nT[O][nowhere]DO\n'));
});

test('definition containers and block starts follow CommonMark', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  // After a definition the paragraph continues: `2.` there is text.
  assert.equal(wordCount('[a]: /u\n2. [r]: /u\n'), 3);
  // `===` with no paragraph above is text, not a block end.
  assert.equal(wordCount('===\n2. [r]: /u\n'), 3);
  // A thematic break ends the block before it.
  assert.equal(wordCount('***\n2. [r]: /u\n'), 0);
  assert.equal(wordCount('> - [r]: /u\n- > [r]: /u\n'), 0);
});

test('--accept refuses when the method rules go missing while it runs', () => {
  const dir = copySample();
  const ui = join(dir, 'dybs/context/ui.md');
  const before = readFileSync(ui, 'utf8');
  assert.throws(() => acceptDoc(dir, 'ui', '2026-10-04', {
    beforeWrite: () => rmSync(join(dir, 'dybs/README.md')),
  }), /README\.md changed while/);
  assert.equal(readFileSync(ui, 'utf8'), before);
  rmSync(dir, { recursive: true });
});

test('--accept never drops a doc whose aside name was replaced right after the link', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const ui = join(dir, 'dybs/context/ui.md');
  const before = readFileSync(ui, 'utf8');
  const real = mod.fsOps.link;
  let aside = null;
  mod.fsOps.link = (from, to) => {
    const r = real(from, to);
    if (!aside && from === ui && /\.old$/.test(to)) { aside = to; rmSync(to); writeFileSync(to, 'someone else'); }
    return r;
  };
  try { assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04'), /something replaced/); } finally { mod.fsOps.link = real; }
  assert.ok(aside);
  assert.equal(readFileSync(ui, 'utf8'), before);
  assert.equal(readFileSync(aside, 'utf8'), 'someone else');
  rmSync(dir, { recursive: true });
});

test('--accept project with checkins: none refuses a context folder it cannot search', async (t) => {
  const { chmodSync: chmod, mkdtempSync: mk, cpSync: cp } = await import('node:fs');
  const { execFileSync: run } = await import('node:child_process');
  const dir = mk(join(tmpdir(), 'dybs-unsearchable-'));
  cp(SAMPLE, dir, { recursive: true });
  edit(dir, 'project.md', (t2) => t2.replace('checkins: each-doc', 'checkins: none'));
  chmod(dir, 0o755);
  chmod(join(dir, 'dybs'), 0o777);
  chmod(join(dir, 'dybs/project.md'), 0o666);
  chmod(join(dir, 'dybs/context'), 0o000);
  const script = join(ROOT, 'skills/dybs-start/scripts/dybs-validate.mjs');
  const cmd = unprivileged([script, dir, '--accept', 'project', '--json']);
  if (!cmd) { chmod(join(dir, 'dybs/context'), 0o755); rmSync(dir, { recursive: true }); return t.skip(UNPRIVILEGED_SKIP); }
  const before = readFileSync(join(dir, 'dybs/project.md'), 'utf8');
  let out;
  try { out = run(cmd[0], cmd[1], { encoding: 'utf8' }); } catch (e) { out = `${e.stdout}`; }
  chmod(join(dir, 'dybs/context'), 0o755);
  assert.match(out, /cannot be checked/);
  assert.equal(readFileSync(join(dir, 'dybs/project.md'), 'utf8'), before);
  rmSync(dir, { recursive: true });
});

test('--accept never waits on a FIFO swapped in for the placed doc', () => {
  const dir = copySample();
  const ui = join(dir, 'dybs/context/ui.md');
  const script = `
    import * as mod from ${JSON.stringify(join(ROOT, 'skills/dybs-start/scripts/dybs-validate.mjs'))};
    import { rmSync } from 'node:fs';
    import { execFileSync } from 'node:child_process';
    const beforePlacedCheck = (p) => { rmSync(p); execFileSync('mkfifo', [p]); };
    try { const r = mod.acceptDoc(${JSON.stringify(dir)}, 'ui', '2026-10-04', { beforePlacedCheck }); console.log('result ' + JSON.stringify(r)); } catch (e) { console.log('refused: ' + e.message); }
  `;
  let out = '';
  let signal = null;
  try { out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 10000 }); } catch (e) { out = `${e.stdout}`; signal = e.signal; }
  assert.equal(signal, null, 'never hangs');
  assert.match(out, /refused: .*changed while/);
  rmSync(ui, { force: true });
  rmSync(dir, { recursive: true });
});

test('--accept never installs a temporary file swapped only while it is placed', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const doc = join(dir, 'dybs/context/scope.md');
  const before = readFileSync(doc, 'utf8');
  let swapped = false;
  // For the length of a link from the temporary name to the doc, that name
  // holds someone else's file; it is back when link returns.
  mod.fsOps.link = (from, to) => {
    if (swapped || to !== doc || !String(from).endsWith('.tmp')) return real.link(from, to);
    swapped = true;
    renameSync(from, `${from}.mine`);
    writeFileSync(from, 'evil');
    try { return real.link(from, to); } finally { rmSync(from); renameSync(`${from}.mine`, from); }
  };
  let r;
  try { r = mod.acceptDoc(dir, 'scope', '2026-10-04'); } catch (e) { r = { ok: false, errors: [e.message] }; } finally { Object.assign(mod.fsOps, real); }
  const now = readFileSync(doc, 'utf8');
  assert.notEqual(now, 'evil');
  if (r.ok) assert.match(now, /status: accepted/);
  else assert.equal(now, before);
  rmSync(dir, { recursive: true });
});

test('brackets that form no link stay, so they never complete a placeholder', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  assert.ok(!flagged('\nT[O]DO here\n'));
  assert.ok(!flagged('\nT[O][nowhere]DO\n'));
  // A link that resolves still shows only its text.
  assert.ok(flagged('\nT[O](/u)DO\n'));
  assert.ok(flagged('\nT[O]DO\n\n[O]: /x\n'));
});

test('a definition title or destination never crosses into a new block', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const rules = (extra) => validateDoc('prd', accepted + extra).rules;
  // One more `>` opens a block quote: its raw tag is checked.
  assert.ok(rules('\n[r]: /url\n> "<details>"\n').includes('html'));
  // An HTML block start interrupts the paragraph: not a destination.
  assert.ok(rules('\n[r]:\n<details>\n').includes('html'));
  // A lazy title line (fewer quotes) still belongs to the definition.
  assert.ok(!rules('\n> [r]: /url\n"<details>"\n').includes('html'));
});

test('a definition right after a closed fence starts its own block', () => {
  const doc = VALID_PRD.replace('## Problem', 'Some words.\n```\ncode\n```\n[p]: /url\n\n## [Problem][p]');
  assert.ok(!validateDoc('prd', doc).rules.includes('sections'));
});

test('a reference label longer than 999 characters defines nothing', () => {
  const long = 'x'.repeat(1000);
  assert.ok(validateDoc('prd', VALID_PRD + `\n[${long}]: <details>\n`).rules.includes('html'));
  assert.ok(!validateDoc('prd', VALID_PRD + `\n[${'x'.repeat(999)}]: <details>\n`).rules.includes('html'));
});

test('--accept stops when the original cannot be asked for its permissions', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const doc = join(dir, 'dybs/context/ui.md');
  const before = readFileSync(doc, 'utf8');
  let failing = false;
  const beforePlace = () => { failing = true; };
  mod.fsOps.lstat = (p, o) => {
    if (failing && String(p).endsWith('.old')) { failing = false; throw Object.assign(new Error('I/O error'), { code: 'EIO' }); }
    return real.lstat(p, o);
  };
  try { assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04', { beforePlace }), /could not be checked/); } finally { Object.assign(mod.fsOps, real); }
  assert.equal(readFileSync(doc, 'utf8'), before);
  rmSync(dir, { recursive: true });
});

test('--accept stops when the moved-aside original was replaced', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const beforePlace = () => {
    const old = readdirSync(ctx).find((n) => n.endsWith('.old'));
    rmSync(join(ctx, old));
    writeFileSync(join(ctx, old), 'someone else', { mode: 0o600 });
  };
  assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04', { beforePlace }), /was replaced during acceptance/);
  // Nothing accepted was written; the replacement is not put back as the doc.
  assert.ok(!existsSync(join(ctx, 'ui.md')) || !/status: accepted/.test(readFileSync(join(ctx, 'ui.md'), 'utf8')));
  rmSync(dir, { recursive: true });
});

test('NOTICE.md carries every upstream MIT license in full', () => {
  const notice = readFileSync(join(ROOT, 'NOTICE.md'), 'utf8');
  const sections = [
    ['### BMad Method', 'Copyright (c) 2025 BMad Code, LLC'],
    ['### Matt Pocock\'s skills', 'Copyright (c) 2026 Matt Pocock'],
    ['### BMad Test Architect module', 'Copyright (c) 2025 BMad Code, LLC'],
  ];
  for (const [heading, holder] of sections) {
    const section = notice.indexOf(heading);
    assert.ok(section >= 0, `${heading}: section present`);
    const at = notice.indexOf(`MIT License\n\n${holder}`, section);
    assert.ok(at >= 0, `${holder}: license text present`);
    const text = notice.slice(at, notice.indexOf('```', at));
    assert.match(text, /Permission is hereby granted, free of charge/);
    assert.match(text, /The above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software\./);
    assert.match(text, /THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND/);
  }
});

test('the repository is MIT-licensed and says so', () => {
  const license = readFileSync(join(ROOT, 'LICENSE'), 'utf8');
  assert.match(license, /^MIT License\n\nCopyright \(c\) 2026 Jos Koomen\n/);
  assert.equal(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).license, 'MIT');
  assert.doesNotMatch(readFileSync(join(ROOT, 'NOTICE.md'), 'utf8'), /not chosen yet/);
});

test('a placeholder behind entity labels, multi-line labels or overlapping runs is found', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  // The same entity-spelled label on both sides matches as written.
  assert.ok(flagged('\n[f&#111;o]: /url\n\nT[O][f&#111;o]DO\n'));
  // A label may span lines; its whitespace collapses.
  assert.ok(flagged('\n[foo\n bar]: /url\n\nT[O][foo bar]DO\n'));
  // Emphasis around strong emphasis, runs of different lengths.
  assert.ok(flagged('\n*T**O***DO\n'));
  // Escaped markers stay literal.
  assert.ok(!flagged('\nTO\\*DO\n'));
});

test('a label that a new block interrupts defines nothing', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.equal(wordCount('[foo\n> bar]: /u\n'), 3);
  assert.equal(wordCount('[foo\nbar]: /u\n'), 0);
});

test('a placeholder split by a padded code span or a deeply nested link is found', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  // One space on each side of a code span is not shown.
  assert.ok(flagged('\nT` O `DO\n'));
  assert.ok(!flagged('\nT`  O  `DO\n'));
  // Balanced parentheses nest up to cmark's limit of 32.
  assert.ok(flagged(`\nT[O](x${'('.repeat(9)}y${')'.repeat(9)})DO\n`));
  assert.ok(flagged(`\nT[O](x${'('.repeat(32)}y${')'.repeat(32)})DO\n`));
});

test('link metadata and labels matched as written never make a placeholder', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  // Destinations, titles and definition lines are not shown.
  assert.ok(!flagged('\nSee [tracking](https://example.test/TODO/item).\n'));
  assert.ok(!flagged('\nSee [tracking](/u "TODO").\n'));
  assert.ok(!flagged('\n[r]: https://example.test/TODO\n'));
  assert.ok(!flagged('\n[r]: /u "TBD"\n'));
  // A label spelled differently is another label: the brackets stay.
  assert.ok(!flagged('\n[foo]: /url\n\nT[O][f&#111;o]DO\n'));
  // Shown text still counts, references decoded.
  assert.ok(flagged('\nTO&#68;O\n'));
});

// --- Codex review on PR #2 (e2ff4c7): a URL shown as text may hold TODO ---
test('a URL shown as text may hold TODO, but never an unfilled {{...}}', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  assert.ok(!flagged('\n<https://example.test/TODO/123>\n'));
  assert.ok(!flagged('\nSee https://example.test/TBD/1 for it.\n'));
  assert.ok(!flagged('\n<mailto:todo@example.test>\n'));
  // Text beside the address still counts.
  assert.ok(flagged('\nSee https://example.test/a TODO\n'));
  assert.ok(flagged('\n<https://example.test/{{id}}>\n'));
  assert.ok(flagged('\nTODO: https://example.test\n'));
});

test('a block quote that interrupts prose and a code span across lines are read as rendered', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  // A quote opened under a paragraph starts a block: its definition counts.
  assert.ok(flagged('\nordinary paragraph\n> [r]: /url\n\nT[O][r]DO\n'));
  assert.equal(wordCount('ordinary paragraph\n> [r]: /url\n'), 2);
  // After a lazy line the quote's paragraph goes on: no new block there.
  assert.equal(wordCount('> [r]: /u\nlazy words\n> [r]: /u\n'), 4);
  // The line ending in a code span is a space, then the padding goes.
  assert.ok(flagged('\nT` O\n`DO\n'));
});

test('--accept keeps an original whose mode changed before cleanup', async () => {
  const { chmodSync: chmod, statSync: st } = await import('node:fs');
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  chmod(join(ctx, 'ui.md'), 0o644);
  let old = null;
  const beforeCleanup = (p) => { old = p; chmod(p, 0o600); };
  const r = acceptDoc(dir, 'ui', '2026-10-04', { beforeCleanup });
  assert.equal(r.ok, true);
  assert.ok(old && existsSync(old), 'the original is kept');
  assert.equal(st(old).mode & 0o777, 0o600);
  assert.ok(r.warnings.some((w) => /kept at/.test(w)));
  rmSync(dir, { recursive: true });
});

test('--accept reports an aside link stranded in a folder swapped and restored', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const doc = join(ctx, 'ui.md');
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  writeFileSync(join(outside, 'ui.md'), 'theirs');
  let swapped = false;
  mod.fsOps.link = (from, to) => {
    if (swapped || from !== doc || !String(to).endsWith('.old')) return real.link(from, to);
    swapped = true;
    renameSync(ctx, `${ctx}.moved`);
    symlinkSync(outside, ctx);
    try { return real.link(join(outside, 'ui.md'), to); } finally { rmSync(ctx); renameSync(`${ctx}.moved`, ctx); }
  };
  try { assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04'), /may have been created in a folder swapped in/); } finally { Object.assign(mod.fsOps, real); }
  assert.ok(swapped);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('--accept never reads the method rules again through a swapped dybs folder', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { realpathSync } = await import('node:fs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  const outsideReal = realpathSync(outside);
  const opened = [];
  mod.fsOps.open = (p) => { try { if (realpathSync(p).startsWith(outsideReal)) opened.push(p); } catch { /* not there */ } return real.open(p); };
  // Right after the guarded read, dybs/ becomes a link to a copy outside.
  mod.validateHooks.afterReadme = () => {
    cpSync(join(dir, 'dybs'), join(outside, 'dybs'), { recursive: true });
    renameSync(join(dir, 'dybs'), join(dir, 'dybs.moved'));
    symlinkSync(join(outside, 'dybs'), join(dir, 'dybs'));
  };
  let r;
  try { r = mod.acceptDoc(dir, 'ui', '2026-10-04'); } catch (e) { r = { ok: false, errors: [e.message] }; } finally { Object.assign(mod.fsOps, real); mod.validateHooks.afterReadme = null; }
  assert.equal(r.ok, false);
  assert.deepEqual(opened, [], 'nothing outside was opened');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

test('--accept and --doc need every prerequisite, not only the direct one', async () => {
  const { requiredBy } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  assert.deepEqual(requiredBy('ui'), ['prd', 'ux']);
  const dir = copySample();
  rmSync(join(dir, 'dybs/context/prd.md'));
  const before = readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8');
  const r = acceptDoc(dir, 'ui', '2026-10-04');
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /prd\.md is missing/);
  assert.equal(readFileSync(join(dir, 'dybs/context/ui.md'), 'utf8'), before);
  // `--doc ui` checks the same chain, so it never passes what --accept refuses.
  assert.ok(validateProject(dir, 'ui').results.some((x) => x.name === 'prd'));
  rmSync(dir, { recursive: true });
});

test('a link title may run over several lines, never across a blank one', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  assert.ok(flagged("\n[foo]: /url '\ntitle\n'\n\nT[O][foo]DO\n"));
  assert.ok(flagged("\n[foo]: /url\n'title\nmore'\n\nT[O][foo]DO\n"));
  assert.ok(flagged('\nT[O](/u "a\nb")DO\n'));
  assert.equal(wordCount("[foo]: /url '\ntitle\n'\n"), 0);
  // A blank line ends the title, and with it the definition.
  assert.ok(!flagged("\n[foo]: /url 'title\n\nwith blank'\n\nT[O][foo]DO\n"));
});

test('--accept rollback keeps the original when its restored name is removed first', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const doc = join(ctx, 'ui.md');
  const before = readFileSync(doc, 'utf8');
  let removed = false;
  mod.testHooks.beforeMove = (p) => {
    if (removed || !/\.old$/.test(p)) return;
    removed = true;
    rmSync(doc);
  };
  const beforePlacedCheck = () => { throw new Error('stop here'); };
  try { mod.acceptDoc(dir, 'ui', '2026-10-04', { beforePlacedCheck }); } catch { /* reported */ } finally { mod.testHooks.beforeMove = null; }
  assert.ok(removed);
  assert.ok(readdirSync(ctx).some((n) => { try { return readFileSync(join(ctx, n), 'utf8') === before; } catch { return false; } }), 'the original still has a name');
  rmSync(dir, { recursive: true });
});

test('link syntax inside a code span stays literal for the placeholder check', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  assert.ok(!flagged('\nT`[O](x)`DO\n'));
  assert.ok(!flagged('\nT`*O*`DO here\n'));
  // A span never crosses a blank line.
  assert.ok(!flagged('\n`DO\n\nT` O\n'));
  assert.ok(flagged('\n`TODO`\n'));
});

test('an image description and a long multi-line title are read as rendered', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  assert.ok(flagged('\nT![O](x)DO\n'));
  assert.ok(flagged('\n[r]: /u\n\nT![O][r]DO\n'));
  // An escaped `!` is text.
  assert.ok(!flagged('\nT\\![O](x)DO\n'));
  // A title of any length, up to a blank line.
  assert.ok(flagged(`\n[r]: /url "\n${'title line\n'.repeat(30)}"\n\nT[O][r]DO\n`));
});

test('without hard links, a save through an open file during --accept survives', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { openSync: open, writeSync: write, closeSync: close } = await import('node:fs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const doc = join(ctx, 'ui.md');
  // An editor holds the original open for the whole acceptance.
  const fd = open(doc, 'r+');
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  const beforeCleanup = () => { write(fd, 'EDITED', 0); };
  let r;
  try { r = mod.acceptDoc(dir, 'ui', '2026-10-04', { beforeCleanup }); } finally { Object.assign(mod.fsOps, real); close(fd); }
  assert.equal(r.ok, true);
  assert.ok(readdirSync(ctx).some((n) => { try { return readFileSync(join(ctx, n), 'utf8').startsWith('EDITED'); } catch { return false; } }), 'the save has a name');
  assert.ok(r.warnings.some((w) => /original was changed/.test(w)));
  rmSync(dir, { recursive: true });
});

test('--accept rollback keeps a placed doc whose permissions were changed', async () => {
  const { chmodSync: chmod, statSync: st } = await import('node:fs');
  const dir = copySample();
  const doc = join(dir, 'dybs/context/ui.md');
  chmod(doc, 0o644);
  // Right after placement the doc is tightened, then an input changes.
  const afterPlace = () => { chmod(doc, 0o600); edit(dir, 'project.md', (t) => `${t}\nChanged meanwhile.\n`); };
  assert.throws(() => acceptDoc(dir, 'ui', '2026-10-04', { afterPlace }), /changed while/);
  assert.equal(st(doc).mode & 0o777, 0o600);
  assert.match(readFileSync(doc, 'utf8'), /status: accepted/);
  rmSync(dir, { recursive: true });
});

test('--accept keeps a CRLF document CRLF', async () => {
  const { setFrontmatter } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const crlf = '---\r\ndoc: ui\r\nstatus: draft\r\n---\r\n# UI\r\n\r\nBody.\r\n';
  const out = setFrontmatter(crlf, { status: 'accepted', accepted: '2026-10-04' });
  assert.equal(out, '---\r\ndoc: ui\r\nstatus: accepted\r\naccepted: 2026-10-04\r\n---\r\n# UI\r\n\r\nBody.\r\n');
  assert.equal(setFrontmatter('---\ndoc: ui\n---\nx\n', { status: 'accepted' }), '---\ndoc: ui\nstatus: accepted\n---\nx\n');
});

test('--accept never writes into a look-alike tree the project root was swapped for', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  const twin = join(outside, 'project');
  // After the first checks, the project folder becomes a link to a copy.
  mod.validateHooks.afterReadme = () => {
    cpSync(dir, twin, { recursive: true });
    renameSync(dir, `${dir}.moved`);
    symlinkSync(twin, dir);
  };
  const twinDoc = join(twin, 'dybs/context/ui.md');
  let r;
  try { r = mod.acceptDoc(dir, 'ui', '2026-10-04'); } catch (e) { r = { ok: false, errors: [e.message] }; } finally { mod.validateHooks.afterReadme = null; }
  const twinText = readFileSync(twinDoc, 'utf8');
  rmSync(dir);
  renameSync(`${dir}.moved`, dir);
  assert.equal(r.ok, false);
  assert.doesNotMatch(twinText, /status: accepted/);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

// --- Codex review on PR #2 (fa28627): the original's mode, not the snapshot's ---
test('without hard links, a mode change on the original moved aside stops --accept', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const path = join(ctx, 'ui.md');
  chmodSync(path, 0o644);
  const before = readFileSync(path, 'utf8');
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  let aside = null;
  let r;
  try {
    r = (() => { try { return mod.acceptDoc(dir, 'ui', '2026-10-04', {
      beforePlace: () => {
        aside = readdirSync(ctx).find((n) => n.startsWith('ui.md.') && n.endsWith('.rm'));
        chmodSync(join(ctx, aside), 0o600);
      },
    }); } catch (e) { return { ok: false, errors: [e.message] }; } })();
  } finally { Object.assign(mod.fsOps, real); }
  assert.ok(aside, 'the no-hard-link path moved the original aside');
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /permissions changed/);
  // Nothing new at the doc's name with the stale 0644.
  assert.equal(readFileSync(path, 'utf8'), before);
  rmSync(dir, { recursive: true });
});

// --- Codex review on PR #1 (74f1095): an image around a link ---
test('an image whose description holds a link is read as rendered', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  // CommonMark: <img alt="O"> between T and DO.
  assert.ok(flagged('\nT![[O](u)](v)DO\n'));
  assert.ok(flagged('\nT![![O](u)](v)DO\n'));
  assert.ok(flagged('\n[r]: /u\n\nT![[O](u)][r]DO\n'));
  // A link may not hold another: `T[[O](u)](v)DO` shows `T[O](v)DO`.
  assert.ok(!flagged('\nT[[O](u)](v)DO\n'));
  // An escaped `!` is no image.
  assert.ok(!flagged('\nT\\![[O](u)](v)DO\n'));
  // A link may hold an image (its alt text reads), never another link.
  assert.ok(flagged('\nT[![O](u)](v)DO\n'));
  assert.ok(!flagged('\n[r]: /u\n\nT[[O](u)][r]DO\n'));
});

// --- Codex review on PR #2 (ccc6a0f): settings and body cannot trade places ---
test('a setting moved into the body changes the acceptance fingerprint', async () => {
  const { acceptedHash } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const body = '# Project\n\nText.\n';
  assert.notEqual(acceptedHash({ type: 'web' }, body), acceptedHash({}, `type:web\n${body}`));
  assert.notEqual(acceptedHash({ a: 'b\nc:d' }, body), acceptedHash({ a: 'b', c: 'd' }, body));
  assert.equal(acceptedHash({ type: 'web', status: 'accepted' }, body), acceptedHash({ type: 'web' }, body.replace(/\n/g, '\r\n')));
});

// --- Codex review on PR #2 (ccc6a0f): nothing is read through a swapped folder ---
test('a folder swapped for a link before a doc is opened has none of its bytes read', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  const ctx = join(dir, 'dybs/context');
  const doc = join(ctx, 'ui.md');
  const read = [];
  mod.validateHooks.beforeRead = (p) => {
    if (p !== doc) return;
    renameSync(ctx, join(outside, 'context'));
    symlinkSync(join(outside, 'context'), ctx);
  };
  mod.validateHooks.beforeBytes = (p) => { read.push(p); };
  let r;
  try { r = validateProject(dir, 'ui'); } finally { mod.validateHooks.beforeRead = null; mod.validateHooks.beforeBytes = null; }
  assert.equal(r.ok, false);
  assert.match(r.results.find((x) => x.name === 'ui').errors.join(' '), /keep the docs as real files/);
  assert.ok(!read.includes(doc), 'the outside file is refused before its bytes are read');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

// --- Codex review on PR #2 (63a6284): acceptance cleanup renames inside the checked folder ---
test('--accept cleanup through a folder swapped for a link moves no outside file', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  let swapped = null;
  // Right before a cleanup move, after every check, dybs/context becomes a
  // link to an outside folder holding a file of the same name.
  mod.testHooks.beforeMove = (p) => {
    if (swapped || dirname(p) !== ctx) return;
    swapped = basename(p);
    writeFileSync(join(outside, swapped), 'an unrelated outside file');
    renameSync(ctx, `${ctx}.moved`);
    symlinkSync(outside, ctx);
  };
  try { mod.acceptDoc(dir, 'ui', '2026-10-04'); } catch { /* refused is fine */ } finally {
    mod.testHooks.beforeMove = null;
    if (swapped) { rmSync(ctx); renameSync(`${ctx}.moved`, ctx); }
  }
  assert.ok(swapped, 'a cleanup move was reached');
  assert.equal(readFileSync(join(outside, swapped), 'utf8'), 'an unrelated outside file', 'the outside file keeps its name');
  assert.deepEqual(readdirSync(outside), [swapped], 'nothing was moved or left in the outside folder');
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

// --- Codex review on PR #2 (4a3c211): one delimiter rule, and the no-hard-link move inside the folder ---
test('setFrontmatter accepts every opener the parser accepts', async () => {
  const { setFrontmatter, parseFrontmatter } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const out = setFrontmatter('---  \ndoc: prd\n---\n# T\n', { status: 'accepted' });
  assert.equal(parseFrontmatter(out).data.status, 'accepted');
  assert.ok(out.startsWith('---  \ndoc: prd\nstatus: accepted\n---\n# T'), JSON.stringify(out));
  assert.ok(setFrontmatter('---\r\ndoc: prd\r\n---\r\n# T\r\n', { a: 'b' }).startsWith('---\r\ndoc: prd\r\na: b\r\n---\r\n'));
});

test('without hard links, an --accept folder swapped right before the move aside moves no outside file', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const real = { ...mod.fsOps };
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const doc = join(ctx, 'ui.md');
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
  let swapped = false;
  mod.testHooks.beforeMove = (p) => {
    if (swapped || p !== doc) return;
    swapped = true;
    writeFileSync(join(outside, 'ui.md'), 'an unrelated outside file');
    renameSync(ctx, `${ctx}.moved`);
    symlinkSync(outside, ctx);
  };
  try { mod.acceptDoc(dir, 'ui', '2026-10-04'); } catch { /* refused is fine */ } finally {
    mod.testHooks.beforeMove = null;
    Object.assign(mod.fsOps, real);
    if (swapped) { rmSync(ctx); renameSync(`${ctx}.moved`, ctx); }
  }
  assert.ok(swapped);
  assert.equal(readFileSync(join(outside, 'ui.md'), 'utf8'), 'an unrelated outside file');
  assert.deepEqual(readdirSync(outside), ['ui.md']);
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

// --- Codex review on PR #3 (e4804a1): an accepted doc keeps its owner ---
test('--accept keeps the doc owner, with and without hard links', async (t) => {
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) return t.skip('needs root to change owners');
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { chownSync, statSync } = await import('node:fs');
  for (const noLinks of [false, true]) {
    const dir = copySample();
    const doc = join(dir, 'dybs/context/ui.md');
    chownSync(doc, 65534, 65534);
    const real = { ...mod.fsOps };
    if (noLinks) mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
    let r;
    try { r = mod.acceptDoc(dir, 'ui', '2026-10-04'); } finally { Object.assign(mod.fsOps, real); }
    assert.equal(r.ok, true, JSON.stringify(r));
    const st = statSync(doc);
    assert.deepEqual([st.uid, st.gid], [65534, 65534], `noLinks=${noLinks}`);
    rmSync(dir, { recursive: true });
  }
});

test('--accept stops when the doc cannot be given its owner', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { statSync } = await import('node:fs');
  const dir = copySample();
  const doc = join(dir, 'dybs/context/ui.md');
  const before = readFileSync(doc, 'utf8');
  const real = { ...mod.fsOps };
  const ownUid = statSync(doc).uid;
  // The temporary file comes out owned by someone else, and the change refused.
  mod.fsOps.fchown = () => { throw Object.assign(new Error('not permitted'), { code: 'EPERM' }); };
  const { chownSync } = await import('node:fs');
  let r;
  try {
    if (process.getuid?.() === 0) chownSync(doc, ownUid + 1, ownUid + 1);
    else return;
    try { r = mod.acceptDoc(dir, 'ui', '2026-10-04'); } catch (e) { r = { ok: false, errors: [e.message] }; }
  } finally { Object.assign(mod.fsOps, real); }
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /could not be given its owner/);
  assert.equal(readFileSync(doc, 'utf8'), before);
  rmSync(dir, { recursive: true });
});

// --- Codex review on PR #1 (363dcdf): an image heading reads as its alt text ---
test('a required section written as an image heading is present', () => {
  const doc = VALID_PRD.replace('## Problem', '## ![Problem](x)');
  assert.notEqual(doc, VALID_PRD);
  assert.ok(!validateDoc('prd', doc).rules.includes('sections'));
  const byRef = VALID_PRD.replace('## Problem', '[p]: /url\n\n## ![Problem][p]');
  assert.ok(!validateDoc('prd', byRef).rules.includes('sections'));
  // An escaped `!` is text: the heading reads `!Problem`.
  assert.ok(validateDoc('prd', VALID_PRD.replace('## Problem', '## \\![Problem](x)')).rules.includes('sections'));
});

// --- Codex review on PR #2 (faa2fdc): literal private-use characters stay in a heading ---
test('a heading holding private-use characters is not read as the required one', () => {
  for (const c of ['\ue0f0', '\ue0f1', '\ue200', '\ue201']) {
    const doc = VALID_PRD.replace('## Problem', `## ${c}Problem${c}`);
    assert.ok(validateDoc('prd', doc).rules.includes('sections'), JSON.stringify(c));
  }
  // The image heading still reads as its alt text.
  assert.ok(!validateDoc('prd', VALID_PRD.replace('## Problem', '## ![Problem](x)')).rules.includes('sections'));
});

// --- Codex review on PR #2 (faa2fdc): acceptance keeps owner changes like mode changes ---
test('an owner change on the original during --accept stops it', async (t) => {
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) return t.skip('needs root to change owners');
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { chownSync } = await import('node:fs');
  for (const noLinks of [false, true]) {
    const dir = copySample();
    const ctx = join(dir, 'dybs/context');
    const before = readFileSync(join(ctx, 'ui.md'), 'utf8');
    const real = { ...mod.fsOps };
    if (noLinks) mod.fsOps.link = () => { throw Object.assign(new Error('no hard links'), { code: 'EPERM' }); };
    // The original, moved aside (its .old link, or its private .rm name), is re-owned.
    const beforePlace = () => {
      const n = readdirSync(ctx).find((x) => x.startsWith('ui.md.') && (noLinks ? x.endsWith('.rm') : x.endsWith('.old')));
      chownSync(join(ctx, n), 65534, 65534);
    };
    let r;
    try { r = mod.acceptDoc(dir, 'ui', '2026-10-04', { beforePlace }); } catch (e) { r = { ok: false, errors: [e.message] }; } finally { Object.assign(mod.fsOps, real); }
    assert.equal(r.ok, false, `noLinks=${noLinks}`);
    assert.match(r.errors.join(' '), /owner changed during acceptance/, `noLinks=${noLinks}`);
    assert.ok(readdirSync(ctx).some((n) => { try { return readFileSync(join(ctx, n), 'utf8') === before; } catch { return false; } }));
    rmSync(dir, { recursive: true });
  }
});

test('--accept rollback keeps a placed doc whose owner changed', async (t) => {
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) return t.skip('needs root to change owners');
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { chownSync, statSync } = await import('node:fs');
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  const doc = join(ctx, 'ui.md');
  const project = join(dir, 'dybs/project.md');
  // Placed, then re-owned; an input changes, so acceptance rolls back.
  const afterPlace = () => {
    chownSync(doc, 65534, 65534);
    writeFileSync(project, `${readFileSync(project, 'utf8')}\nchanged\n`);
  };
  let r;
  try { r = mod.acceptDoc(dir, 'ui', '2026-10-04', { afterPlace }); } catch (e) { r = { ok: false, errors: [e.message] }; }
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.ok(readdirSync(ctx).some((n) => { try { return statSync(join(ctx, n)).uid === 65534 && /status: accepted/.test(readFileSync(join(ctx, n), 'utf8')); } catch { return false; } }), 'the re-owned placed doc is kept');
  rmSync(dir, { recursive: true });
});

// --- Codex review on PR #1 (a74b7c6): nested images and links in a heading ---
test('a required section heading with nested images and links reads as rendered', () => {
  const has = (h) => !validateDoc('prd', VALID_PRD.replace('## Problem', h)).rules.includes('sections');
  // Checked against commonmark.js: an image may hold a link or an image, a link an image.
  assert.ok(has('## ![[Problem](u)](v)'));
  assert.ok(has('## [![Problem](u)](v)'));
  assert.ok(has('## ![![Problem](u)](v)'));
  assert.ok(has('[r]: /x\n\n## ![[Problem](u)][r]'));
  // A link never holds a link: `[[Problem](u)](v)` shows `[Problem](v)`.
  assert.ok(!has('## [[Problem](u)](v)'));
});

// --- Codex review on PR #2 (53638c2): log writes, URL metadata, a save during a read ---
test('every doc skill declares the decision log among what it writes', () => {
  for (const doc of ['prd', 'scope', 'domain', 'architecture', 'ux', 'ui']) {
    const t = readFileSync(join(ROOT, `skills/dybs-${doc}/SKILL.md`), 'utf8');
    const writes = t.split('**Writes:**')[1].split('\n\n')[0];
    assert.ok(writes.includes('`dybs/log.md`'), doc);
  }
});

test('a frontmatter value that is a URL may hold TODO, other values may not', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const withValue = (v) => validateDoc('prd', accepted.replace('status: accepted', `status: accepted\nsource: ${v}`)).rules.includes('placeholder');
  assert.ok(!withValue('https://example.test/TODO/123'));
  assert.ok(!withValue('"https://example.test/TBD"'));
  assert.ok(withValue('TODO'));
  assert.ok(withValue('see TODO later'));
  assert.ok(withValue('{{source_url}}'));
  assert.ok(withValue('https://example.test/{{id}}'));
});

test('a doc replaced while its bytes are read is reported, never passed', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  for (const name of ['prd', 'project']) {
    const dir = copySample();
    const file = name === 'project' ? 'dybs/project.md' : 'dybs/context/prd.md';
    const doc = join(dir, file);
    mod.validateHooks.beforeBytes = (p) => {
      if (p !== doc) return;
      writeFileSync(`${doc}.new`, 'INVALID');
      renameSync(`${doc}.new`, doc);
    };
    let r;
    try { r = validateProject(dir, 'prd'); } finally { mod.validateHooks.beforeBytes = null; }
    assert.equal(r.ok, false, name);
    assert.match(r.results.find((x) => x.name === name).errors.join(' '), /changed while it was read/, name);
    rmSync(dir, { recursive: true });
  }
});

// --- Codex review on PR #1 (e718cd5): the method README is read as the docs are ---
test('a method README that is a link is refused, never read through', async () => {
  const { symlinkSync, renameSync } = await import('node:fs');
  const dir = copySample();
  const outside = mkdtempSync(join(tmpdir(), 'dybs-outside-'));
  renameSync(join(dir, 'dybs/README.md'), join(outside, 'README.md'));
  symlinkSync(join(outside, 'README.md'), join(dir, 'dybs/README.md'));
  const r = validateProject(dir);
  assert.equal(r.ok, false);
  assert.ok(r.results.some((x) => x.name === 'readme' && x.errors.length), JSON.stringify(r.results.find((x) => x.name === 'readme')));
  rmSync(dir, { recursive: true });
  rmSync(outside, { recursive: true });
});

// --- Codex review on PR #1 (12a94c1): cap text, brackets in link text, code blocks ---
test('the hand-check cap rule names everything the word count leaves out', async () => {
  const { MANUAL_RULES, wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const cap = MANUAL_RULES.find((r) => r.id === 'cap').text;
  for (const part of ['HTML comments', 'code blocks', 'link destinations and titles', 'reference definitions']) assert.ok(cap.includes(part), part);
  // What the rule names is what the count leaves out.
  assert.equal(wordCount('[one](/a-long/path "a long title")\n\n[r]: /u "more words here"\n'), 1);
});

test('link text may hold balanced brackets, and its target is still metadata', async () => {
  const { wordCount } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const doc = VALID_PRD.replace('## Goals', '## Goals\n\nSee [shown [note]](/u "<div>") here.\n');
  assert.ok(!validateDoc('prd', doc).rules.includes('html'));
  assert.equal(wordCount('[shown [note]](/u "a b c d e f")\n'), 2);
  // A link inside link text keeps the outer brackets as text: its target shows.
  assert.equal(wordCount('[a [b](u) c](v w)\n'), wordCount('a b c](v w)\n') + 0);
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  assert.ok(!validateDoc('prd', `${accepted}\nSee [shown [x]](/TODO).\n`).rules.includes('placeholder'));
  assert.ok(validateDoc('prd', `${accepted}\nT[O [x]](/u)DO\n`).rules.includes('placeholder') === false);
});

test('a code block shows its text literally to the placeholder check', () => {
  const accepted = VALID_PRD.replace(/status: \w+/, 'status: accepted');
  const flagged = (extra) => validateDoc('prd', accepted + extra).rules.includes('placeholder');
  assert.ok(!flagged('\n```\nT[O](x)DO\n```\n'));
  // After a paragraph that ends the fixture's last list (indented under
  // the list it would continue the item, and render as a paragraph).
  assert.ok(!flagged('\nText.\n\n    T[O](x)DO\n'));
  assert.ok(!flagged('\n```\nT*O*DO\n```\n'));
  // Literal text in a block is still read: a TODO written there shows.
  assert.ok(flagged('\n```\nTODO\n```\n'));
  assert.ok(flagged('\nText.\n\n    TBD\n'));
});

// --- Codex review on PR #2 (a44a495): acceptance put-backs keep a last name, folders go back in place ---
test('acceptance: a file put back whose restored name is removed keeps its private name', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { readdirSync, unlinkSync } = await import('node:fs');
  const dir = copySample();
  const ctx = join(dir, 'dybs/context');
  let replaced = null;
  let removed = false;
  mod.testHooks.inFolder = (p) => {
    if (replaced || !p.endsWith('.tmp')) return;
    replaced = p;
    writeFileSync(`${p}.x`, 'someone else');
    renameSync(`${p}.x`, p);
  };
  mod.testHooks.beforeMove = (p) => {
    if (!replaced || removed || !String(p).startsWith(`${replaced}.`) || !String(p).endsWith('.rm')) return;
    removed = true;
    unlinkSync(replaced);
  };
  try { mod.acceptDoc(dir, 'ui', '2026-10-04'); } catch { /* reported */ } finally { mod.testHooks.inFolder = null; mod.testHooks.beforeMove = null; }
  assert.ok(removed, 'the restored name was removed');
  assert.ok(readdirSync(ctx).some((n) => { try { return readFileSync(join(ctx, n), 'utf8') === 'someone else'; } catch { return false; } }), 'their file still has a name');
  rmSync(dir, { recursive: true });
});

test('acceptance: a folder that took the staging name stays at its private name', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const { mkdirSync } = await import('node:fs');
  const dir = copySample();
  let replaced = null;
  mod.testHooks.inFolder = (p) => {
    if (replaced || !p.endsWith('.tmp')) return;
    replaced = p;
    rmSync(p);
    mkdirSync(p);
    writeFileSync(join(p, 'theirs.txt'), 'their folder');
  };
  let err = null;
  try { mod.acceptDoc(dir, 'ui', '2026-10-04'); } catch (e) { err = e; } finally { mod.testHooks.inFolder = null; }
  assert.ok(replaced, 'the folder took the staging name');
  const kept = err?.message.match(/it is a folder now, kept at (\S+?\.rm)/)?.[1];
  assert.ok(kept, err?.message);
  assert.equal(readFileSync(join(kept, 'theirs.txt'), 'utf8'), 'their folder');
  rmSync(dir, { recursive: true });
});

test('every doc skill reads every doc earlier in the order', async () => {
  const { ORDER, SKILL_FOR } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const docs = ORDER.filter((d) => d !== 'project');
  for (const [i, doc] of docs.entries()) {
    const skill = SKILL_FOR[doc] || `dybs-${doc}`;
    // A skill that writes several docs (dybs-discover) writes the earlier ones itself.
    const own = docs.filter((d) => (SKILL_FOR[d] || `dybs-${d}`) === skill);
    const t = readFileSync(join(ROOT, `skills/${skill}/SKILL.md`), 'utf8');
    const reads = t.split('**Reads:**')[1].split('**Writes:**')[0];
    const writes = t.split('**Writes:**')[1].split('\n\n')[0];
    for (const earlier of docs.slice(0, i)) {
      const file = DOCS[earlier].file;
      assert.ok(reads.includes(file) || (own.includes(earlier) && writes.includes(file)), `${doc} reads ${earlier}`);
    }
  }
});

// --- Codex review on PR #1 (6c331e7): the hand-check HTML rule names what the scan leaves out ---
test('the hand-check HTML rule names the link metadata the scan leaves out', async () => {
  const { MANUAL_RULES } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const html = MANUAL_RULES.find((r) => r.id === 'html').text;
  assert.ok(html.includes('link destinations and titles and reference definitions'));
  // What the rule allows, the validator allows.
  for (const ok of ['\nSee [docs](<details>).\n', '\n[docs]: <details>\n']) assert.ok(!validateDoc('prd', VALID_PRD + ok).rules.includes('html'), ok);
  assert.ok(validateDoc('prd', `${VALID_PRD}\nSee <details>.\n`).rules.includes('html'));
});

// --- Codex review on PR #2 (e2ff4c7): dybs-check compares only docs that are not skipped ---
test('dybs-check runs a cross-check only between docs that are not skipped', () => {
  const t = readFileSync(join(ROOT, 'skills/dybs-check/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(t, /A check that compares docs runs only between docs that are not under `skip:`; a skipped doc is the route the human chose, never a finding/);
  assert.match(t, /placed exactly once in scope \(In, Out or Later\), when scope is not skipped/);
  assert.match(t, /match the glossary, when domain is not skipped/);
  assert.match(t, /each pair only when neither of its docs is skipped/);
});

// --- Codex review on PR #1 (4284e1f): a literal private-use character in a heading ---
test('a heading that holds a private-use character is matched only as written', () => {
  // U+E047 is the marker the reading uses for an escaped `G`: written
  // literally, it renders as itself, so `## oals` is no Goals section.
  const r = validateDoc('prd', VALID_PRD.replace('## Goals', '## oals'));
  assert.ok(r.rules.includes('sections'), JSON.stringify(r.errors));
  assert.ok(!validateDoc('prd', VALID_PRD.replace('## Goals', '## Go&#97;ls')).rules.includes('sections'), 'a reference that renders Goals is still Goals');
});

// --- Codex review on PR #2 (e966470): the kickoff acceptance runs --accept project ---
test('dybs-start accepts project.md through the validator, never by hand', () => {
  const t = readFileSync(join(ROOT, 'skills/dybs-start/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(t, /When the human accepts it, run the validator with `--accept project` \(it sets the status, the date and `accepted-hash`\); never set those by hand/);
});

// --- Codex review on PR #2 (86aa64d): a failed look after placing still lets the rollback undo the acceptance ---
test('--accept undoes the acceptance even when the look at the placed doc failed', async () => {
  const mod = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const dir = copySample();
  const path = join(dir, 'dybs/context/ui.md');
  const before = readFileSync(path, 'utf8');
  const real = mod.fsOps.lstat;
  mod.testHooks.beforePlacedMeta = (p) => {
    mod.fsOps.lstat = (q, o) => { if (q === p) { mod.fsOps.lstat = real; throw Object.assign(new Error('I/O error'), { code: 'EIO' }); } return real(q, o); };
  };
  try {
    assert.throws(() => mod.acceptDoc(dir, 'ui', '2026-10-04', {
      beforePlacedCheck: () => writeFileSync(join(dir, 'dybs/project.md'), 'not a valid doc any more'),
    }), /changed while/);
  } finally { mod.testHooks.beforePlacedMeta = null; mod.fsOps.lstat = real; }
  assert.equal(readFileSync(path, 'utf8'), before, 'the doc is back as it was');
  rmSync(dir, { recursive: true });
});

test('working is never skipped: the work loop reads it', () => {
  const dir = copySample();
  edit(dir, 'project.md', (t) => t.replace(/^skip:.*$/m, 'skip: working'));
  const r = validateProject(dir).results.find((x) => x.name === 'project');
  rmSync(dir, { recursive: true });
  assert.ok(r.rules.includes('doc-lists'), r.errors.join('; '));
  assert.ok(r.errors.some((e) => /working, which every project needs/.test(e)));
});

// --- Settings the app changes: --set (decision 0009, option B) ---

const acceptedWorking = () => {
  const dir = copySample();
  // The sample's working.md was accepted without a fingerprint: accept it properly first.
  assert.equal(acceptDoc(dir, 'working', '2026-11-01').ok, true);
  return dir;
};
const working = (dir) => readFileSync(join(dir, 'dybs/context/working.md'), 'utf8');

test('--set changes a setting in an accepted working.md and accepts it again', () => {
  const dir = acceptedWorking();
  const body = working(dir).split('\n---\n')[1];
  const r = setSettings(dir, 'working', { 'pull-requests': 'none', runtime: 'herdr' }, '2026-11-15');
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.deepEqual(r.changed, { 'pull-requests': 'none', runtime: 'herdr' });
  assert.equal(r.accepted, true);
  const after = working(dir);
  assert.match(after, /^pull-requests: none$/m);
  assert.match(after, /^runtime: herdr$/m);
  assert.match(after, /^status: accepted$/m);
  assert.match(after, /^accepted: 2026-11-15$/m);
  assert.equal(after.split('\n---\n')[1], body, 'the prose is never touched');
  const report = validateProject(dir);
  assert.deepEqual(report.results.find((x) => x.name === 'working').errors, []);
  rmSync(dir, { recursive: true });
});

test('--set on a draft leaves it a draft: the click accepts a setting, not the doc', () => {
  const dir = copySample();
  writeFileSync(join(dir, 'dybs/context/working.md'), working(dir).replace('status: accepted', 'status: draft').replace(/^accepted: .*\n/m, ''));
  const r = setSettings(dir, 'working', { github: 'no' }, '2026-11-15');
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.equal(r.accepted, false);
  assert.match(working(dir), /^status: draft$/m);
  assert.match(working(dir), /^github: no$/m);
  rmSync(dir, { recursive: true });
});

test('every change is appended to the log, and an unchanged value changes nothing', () => {
  const dir = acceptedWorking();
  writeFileSync(join(dir, 'dybs/log.md'), '# Decision log\n\n- 2026-10-02 kickoff: started\n');
  const before = working(dir);
  assert.deepEqual(setSettings(dir, 'working', { github: 'yes' }, '2026-11-15').changed, {});
  assert.equal(working(dir), before);
  setSettings(dir, 'working', { github: 'no' }, '2026-11-15');
  const log = readFileSync(join(dir, 'dybs/log.md'), 'utf8');
  assert.ok(log.startsWith('# Decision log\n\n- 2026-10-02 kickoff: started\n'));
  assert.match(log, /- 2026-11-15 working: github set to no in the app's settings \(was yes\)\n$/);
  rmSync(dir, { recursive: true });
});

test('--set refuses an unknown setting, a wrong value and another doc, and changes nothing', () => {
  const dir = acceptedWorking();
  const before = working(dir);
  for (const [doc, u, msg] of [
    ['working', { 'pull-requests': 'always' }, /must be one of per-task\|none/],
    ['working', { model: 'opus' }, /unknown setting "model"/],
    ['working', { issues: 'see: https://x' }, /plain text on one line/],
    ['prd', { github: 'no' }, /only working has settings/],
    ['working', {}, /nothing to set/],
  ]) {
    const r = setSettings(dir, doc, u);
    assert.equal(r.ok, false);
    assert.match(r.errors.join(' '), msg);
  }
  assert.equal(working(dir), before);
  assert.deepEqual(readdirSync(join(dir, 'dybs/context')).filter((f) => f.includes('.tmp')), []);
  rmSync(dir, { recursive: true });
});

test('the CLI takes --set <doc> key=value pairs and reports in JSON', () => {
  const dir = acceptedWorking();
  const logs = [];
  const l = console.log; console.log = (m) => logs.push(m);
  let code;
  try { code = main(['node', 'v', dir, '--set', 'working', 'pull-requests=none', 'issues=GitHub issues', '--json']); } finally { console.log = l; }
  assert.equal(code, 0);
  const out = JSON.parse(logs.join('\n'));
  assert.deepEqual(out.changed, { 'pull-requests': 'none', issues: 'GitHub issues' });
  assert.equal(out.accepted, true);
  const quiet = (fn) => { const e = console.error; const lg = console.log; console.error = () => {}; console.log = () => {}; try { return fn(); } finally { console.error = e; console.log = lg; } };
  assert.equal(quiet(() => main(['node', 'v', dir, '--set', 'working', 'pull-requests=none', '--accept', 'prd'])), 2);
  assert.equal(quiet(() => main(['node', 'v', dir, '--set'])), 2);
  rmSync(dir, { recursive: true });
});

test('a pull request policy the loop cannot route is not offered', () => {
  // Codex review of PR 10: per-idea was offered, and every task still got its own PR.
  const dir = copySample();
  const r = setSettings(dir, 'working', { 'pull-requests': 'per-idea' });
  assert.equal(r.ok, false);
  assert.ok(validateDoc('working', VALID_WORKING.replace('pull-requests: per-task', 'pull-requests: per-idea')).rules.includes('working-settings'));
  rmSync(dir, { recursive: true });
});

test('engineering mode: project.md takes mode, and the docs it skips pass the skip rules', () => {
  const withMode = (mode, skip = '') => validateDoc('project', VALID_PROJECT.replace('checkins: each-doc', `checkins: each-doc\nmode: ${mode}`).replace(/^skip:.*$/m, `skip: ${skip}`));
  assert.deepEqual(withMode('product').rules, []);
  // Engineering keeps prd, architecture and working; domain is optional.
  assert.deepEqual(withMode('engineering', 'map, sketch, decide, scope, domain, ux, ui').rules, []);
  assert.deepEqual(withMode('engineering', 'map, sketch, decide, scope, ux, ui').rules, []);
  assert.deepEqual(withMode('Engineering').rules, ['mode']);
  assert.deepEqual(withMode('team').rules, ['mode']);
  // The template's placeholder is the placeholder rule's to report.
  assert.ok(!withMode('{{product | engineering}}').rules.includes('mode'));
  // Without mode: product, the intake of before.
  assert.deepEqual(validateDoc('project', VALID_PROJECT).rules, []);
});

test('an unattended kickoff in engineering mode takes its route, not "skipping nothing"', () => {
  const skill = readFileSync(join(ROOT, 'skills/dybs-start/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  const unattended = skill.slice(skill.indexOf('No route given'), skill.indexOf('No mode given'));
  assert.match(unattended, /In engineering mode, take its one route instead/);
  assert.match(unattended, /quick depth and `checkins: none`, with its docs skipped/);
});

// engmode-3-gap-advice: at most three tips on what a doc leaves out, never a score.
test('Worth adding: up to three tips in the one form are valid, and reported', async () => {
  const { parseAdvice } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const three = VALID_PRD + '\n## Worth adding\n\n- **Frontend?** Only the service is described.\n- **Database design?** I see a Postgres\n  client, but no tables.\n- **Where does it run?** Nothing on deploys.\n';
  const r = validateDoc('prd', three);
  assert.deepEqual(r.rules, []);
  assert.deepEqual(r.advice, [
    { head: 'Frontend?', body: 'Only the service is described.' },
    { head: 'Database design?', body: 'I see a Postgres client, but no tables.' },
    { head: 'Where does it run?', body: 'Nothing on deploys.' },
  ]);
  assert.deepEqual(parseAdvice(VALID_PRD), { present: false, none: false, tips: [], malformed: [] });
});

test('Worth adding: "None." says the skill looked; it cannot sit beside a tip', async () => {
  const { parseAdvice } = await import('../skills/dybs-start/scripts/dybs-validate.mjs');
  const none = VALID_PRD + '\n## Worth adding\n\nNone.\n';
  assert.deepEqual(validateDoc('prd', none).rules, []);
  assert.equal(parseAdvice(none).none, true);
  const both = VALID_PRD + '\n## Worth adding\n\nNone.\n\n- **Frontend?** Only the service.\n';
  assert.deepEqual(validateDoc('prd', both).rules, ['advice']);
});

test('Worth adding: a score, a loose line or a tip without its bold head is refused', () => {
  for (const bad of ['- **Coverage** 80% complete.', 'Consider the frontend.', '- Frontend? Only the service.']) {
    const r = validateDoc('prd', VALID_PRD + `\n## Worth adding\n\n${bad}\n`);
    assert.deepEqual(r.rules, ['advice'], bad);
  }
});

test('Worth adding: the section ends at the next heading, and a fence or comment hides a tip', () => {
  const after = VALID_PRD + '\n## Worth adding\n\n- **Frontend?** Only the service.\n\n## Notes\n\nPlain prose here, 80% sure.\n';
  assert.deepEqual(validateDoc('prd', after).rules, []);
  const hidden = VALID_PRD + '\n## Worth adding\n\n- **Frontend?** Only the service.\n\n```\n- **A** b\n- **C** d\n- **E** f\n```\n<!-- - **G** h -->\n';
  const r = validateDoc('prd', hidden);
  assert.deepEqual(r.advice.length, 1);
});

test('the doc skills that pre-fill name at most three gaps, never a score', () => {
  for (const s of ['dybs-prd', 'dybs-architecture', 'dybs-working']) {
    const t = readFileSync(new URL(`../skills/${s}/SKILL.md`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
    assert.match(t, /name at most three gaps that matter, as tips in a last `## Worth adding` section/, s);
    assert.match(t, /never a score: no percentage/, s);
    assert.match(t, /the section is the one line `None\.`/, s);
    assert.match(t, /When the human answers a tip, write the answer into the doc where it belongs and take the tip out\./, s);
  }
});

test('Worth adding: a reference definition after the tips, and a %20 in a link, are not refused (Codex review, PR 12)', () => {
  const doc = VALID_PRD + '\n## Worth adding\n\n- **Where does it run?** See the [deploy guide](https://example.org/deploy%20guide).\n- **Backups?** See [restores].\n\n[restores]: https://example.org/restore%20docs\n';
  const r = validateDoc('prd', doc);
  assert.deepEqual(r.rules, []);
  assert.equal(r.advice.length, 2);
  assert.deepEqual(validateDoc('prd', VALID_PRD + '\n## Worth adding\n\n- **Coverage** [80%](https://example.org) done.\n').rules, ['advice']);
});

test('Worth adding: a second or empty section, and a mark out of 10, are refused; a % in code is not a score (field run 2026-12-20)', () => {
  const second = VALID_PRD + '\n## Worth adding\n\n- **Frontend?** Only the service.\n\n## Notes\n\nx\n\n## Worth adding\n\n- **Coverage** 80% done.\n';
  assert.deepEqual(validateDoc('prd', second).rules, ['advice']);
  assert.deepEqual(validateDoc('prd', VALID_PRD + '\n## Worth adding\n').rules, ['advice']);
  for (const bad of ['- **Docs** 7/10 complete.', '- **Docs** 7 out of 10.']) assert.deepEqual(validateDoc('prd', VALID_PRD + `\n## Worth adding\n\n${bad}\n`).rules, ['advice'], bad);
  assert.deepEqual(validateDoc('prd', VALID_PRD + '\n## Worth adding\n\n- **Encoding** URLs use `%20` for a space.\n').rules, []);
});
