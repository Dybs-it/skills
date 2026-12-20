#!/usr/bin/env node
// Validates a project's dybs/ folder against the Getting Started contract.
// Usage: node dybs-validate.mjs [projectRoot] [--doc <name>] [--json] [--save]
// Exit code 0 = no errors (warnings allowed), 1 = errors, 2 = usage problem.
//
// This file is the single home for the doc contract (required sections and
// length caps). Templates and skills must agree with DOCS below.

import { readFileSync, writeFileSync, appendFileSync, existsSync, statSync, lstatSync, renameSync, rmSync, realpathSync, linkSync, copyFileSync, openSync, closeSync, fstatSync, fchmodSync, fchownSync, constants as fsConstants } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join, resolve, basename, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DOCS = {
  project: {
    file: 'project.md',
    maxWords: { quick: 250, thorough: 350 },
    sections: ['Why', 'Who', 'Now'],
  },
  // Discovery: understand the problem, explore solutions, choose a
  // direction, before requirements are written. One skill, dybs-discover,
  // writes all three.
  map: {
    file: 'discovery/map.md',
    maxWords: { quick: 700, thorough: 1400 },
    sections: ['Goal', 'Users', 'Journey', 'Questions', 'Target'],
  },
  sketch: {
    file: 'discovery/sketch.md',
    maxWords: { quick: 900, thorough: 1800 },
    sections: ['Research', 'Concepts'],
  },
  decide: {
    file: 'discovery/decide.md',
    maxWords: { quick: 700, thorough: 1400 },
    sections: ['Decision', 'Rejected', 'Storyboard', 'To validate', 'Prototype scope'],
  },
  prd: {
    file: 'context/prd.md',
    maxWords: { quick: 900, thorough: 1800 },
    sections: ['Problem', 'Users', 'Goals', 'Requirements', 'Success measures', 'Open questions'],
  },
  scope: {
    file: 'context/scope.md',
    maxWords: { quick: 450, thorough: 800 },
    sections: ['In', 'Out', 'Later', 'Constraints'],
  },
  domain: {
    file: 'context/domain.md',
    maxWords: { quick: 700, thorough: 1500 },
    sections: ['Glossary', 'Rules'],
  },
  architecture: {
    file: 'context/architecture.md',
    maxWords: { quick: 900, thorough: 1800 },
    sections: ['Shape', 'Decisions', 'Boundaries', 'Quality bars'],
  },
  ux: {
    file: 'context/ux.md',
    maxWords: { quick: 700, thorough: 1400 },
    sections: ['Principles', 'Key flows', 'Behaviour rules', 'Accessibility'],
  },
  ui: {
    file: 'context/ui.md',
    maxWords: { quick: 700, thorough: 1400 },
    sections: ['Tone', 'Tokens', 'Components', 'Do and don\'t'],
  },
  // How the work is done, not what is built: the answers the work loop and
  // a launcher read (tests, GitHub, pull requests, agents and runtime).
  working: {
    file: 'context/working.md',
    maxWords: { quick: 450, thorough: 900 },
    sections: ['Testing', 'Source control', 'Pull requests', 'Agents and runtime'],
  },
};

export const ORDER = ['project', 'map', 'sketch', 'decide', 'prd', 'scope', 'domain', 'architecture', 'ux', 'ui', 'working'];
// The skill that writes each doc, when it is not dybs-<doc>.
export const SKILL_FOR = { map: 'dybs-discover', sketch: 'dybs-discover', decide: 'dybs-discover' };
// Docs every project needs, whatever it is: the work loop reads them.
export const NEVER_SKIP = ['working'];
// The settings in working.md that scripts and the app act on, and the values
// each may hold. `issues` names a place, so it is free text (see SETTING_TEXT).
export const WORKING_SETTINGS = {
  github: ['yes', 'no'],
  // per-idea (one pull request for all of an idea's tasks) is not offered
  // until the work loop can route it: an offered value must be honoured.
  'pull-requests': ['per-task', 'none'],
  runtime: ['none', 'herdr'],
};
export const SETTING_TEXT = { issues: /^[\p{L}\p{N}][^\n\r:#{}|`]{0,79}$/u };
export const STATUSES = ['draft', 'accepted'];
export const DEPTHS = ['quick', 'thorough'];
export const CHECKINS = ['each-doc', 'end', 'none'];
// Where the intake starts: product runs the whole intake, engineering goes
// to the work loop with a short PRD, the architecture and How we work.
// Absent means product, the intake of before.
export const MODES = ['product', 'engineering'];
// The same rules in words, for an agent checking a doc by hand when the
// validator is not installed. Every id here is enforced in validateDoc, and
// tests keep the skills' standalone sections in step with this list.
export const MANUAL_RULES = [
  { id: 'frontmatter', text: 'The doc starts with a frontmatter block between two `---` lines; every line in it is one `key: value`, and no key appears twice.' },
  { id: 'doc-name', text: 'Frontmatter `doc` is exactly this doc\'s name (for example `doc: prd`).' },
  { id: 'status', text: 'Frontmatter `status` is `draft` or `accepted`, nothing else.' },
  { id: 'updated', text: 'Frontmatter `updated` is a date written as YYYY-MM-DD.' },
  { id: 'accepted-date', text: 'An `accepted` doc also has `accepted: YYYY-MM-DD`, set only on the human\'s word.' },
  { id: 'sections', text: 'Every required `##` section is present (see the template or the doc contract).' },
  { id: 'depth', text: 'Frontmatter `depth`, when present, is `quick` or `thorough`.' },
  { id: 'cap', text: 'The doc is under the word cap for the depth it was written at (its own `depth`; quick when it has none), counting the text as it renders: HTML comments, code blocks, link destinations and titles, and reference definitions do not count.' },
  { id: 'accepted-hash', text: 'An accepted doc is not changed, neither its content nor its frontmatter settings (anything but `status`, `updated`, `accepted` and `accepted-hash`), not even for a typo. Any change sets `status: draft` and removes `accepted` and `accepted-hash`, and the human accepts again. (`accepted-hash` is written by the validator\'s `--accept` and lets it detect a change. Checking by hand cannot recompute it: report such a doc as accepted but not verified, and a doc accepted without `accepted-hash` the same way.)' },
  { id: 'doc-lists', text: 'In project.md, `quick:`, `thorough:` and `skip:` name only known docs (map, sketch, decide, prd, scope, domain, architecture, ux, ui, working), no doc is both `quick` and `thorough`, and `skip:` keeps what a remaining doc needs (sketch needs map; decide needs sketch; scope, domain, architecture and ux need prd; ui needs ux). `working` is never skipped: every project says how its work is tested and merged.' },
  { id: 'working-settings', text: 'In working.md, `github` is `yes` or `no`, `pull-requests` is `per-task` or `none`, and `runtime` is `none` or `herdr`, each when present. Scripts and the app act on these values, so nothing else is read.' },
  { id: 'mode', text: 'In project.md, `mode`, when present, is `product` or `engineering`. Without it the project is in product mode.' },
  { id: 'checkins', text: 'In project.md, `checkins`, when present, is `each-doc`, `end` or `none`. With `none`, every doc that is not skipped is quick (no `depth: thorough` that applies, nothing under `thorough:`): thorough needs answers.' },
  { id: 'html', text: 'No raw HTML outside code: no HTML tag such as `<pre>`, `<div>` or `<details>` anywhere in the text as it renders, and nothing starting with `<?`, `<!` or `<![CDATA[`. It changes what renders in ways a reader of the source cannot see. HTML comments, autolinks (`<https://…>`), and link destinations and titles and reference definitions (`[docs](<details>)`, `[docs]: <details>`) are fine.' },
  { id: 'placeholder', text: 'No `{{...}}`, TODO or TBD in the text as it renders: HTML comments, link destinations and titles, and reference definitions do not count (a URL that holds TODO is fine). In a draft this is a warning; in an accepted doc it is an error.' },
  { id: 'advice', text: 'Tips on what a doc leaves out go in an optional `## Worth adding` section: at most three list items, each exactly `- **<what is missing>** <why it helps, or a question>`, or the one line `None.` when nothing is worth adding. A tip is advice, never required to accept, and never a percentage or score: no `%` and no mark out of 10 or 100 where it renders. One such section per doc, and it is never empty.' },
  { id: 'waiting', text: 'A question the human sent to someone else is written in the doc\'s open questions as one list item, exactly `- **Waiting on <who>** (since YYYY-MM-DD): <question> Ask: <what to ask>`, with a real date; any other line that starts `**Waiting on` is an error. A doc with such a line is not accepted: it stays a draft until the question is answered and the line removed. The agent\'s own *(assumption)* items do not block acceptance.' },
];

// Bounded by letters and digits, not by \b: `_TODO_` renders as an
// emphasized TODO, and `_` is a word character to \b.
// A line with its code spans and backslash escapes removed, read the way
// CommonMark reads it, left to right: an escaped character is text, a
// backtick run opens a span only when a run of exactly the same length
// follows, and inside a span a backslash is literal. A span that continues
// onto another line is not followed: its tag is then judged as raw, which
// can only refuse more.
export function textOutsideCodeSpans(line) {
  let out = '';
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === '\\' && /[!-\/:-@[-`{-~]/.test(line[i + 1] ?? '')) { out += 'x'; i += 2; continue; }
    if (c !== '`') { out += c; i += 1; continue; }
    let n = i;
    while (line[n] === '`') n += 1;
    const run = n - i;
    let close = -1;
    for (let j = n; j < line.length;) {
      if (line[j] !== '`') { j += 1; continue; }
      let k = j;
      while (line[k] === '`') k += 1;
      if (k - j === run) { close = k; break; }
      j = k;
    }
    if (close === -1) { out += line.slice(i, n); i = n; continue; }
    i = close;
  }
  return out;
}

// A line with `fn` applied only outside its code spans, which render as
// written (`[a][b]`, `](url)` and `&amp;` inside code are text). Escaped
// punctuation is protected from `fn` and comes back as written. null when a
// backtick run stays open: the span may go on to the next line, so nothing
// on it can be judged as outside code.
function outsideCode(line, fn) {
  let out = '';
  let text = '';
  const flush = () => {
    out += fn(text).replace(/[\ue000-\ue07f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xe000));
    text = '';
  };
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === '\\' && /[!-\/:-@[-`{-~]/.test(line[i + 1] ?? '')) { text += c + String.fromCharCode(0xe000 + line.charCodeAt(i + 1)); i += 2; continue; }
    if (c !== '`') { text += c; i += 1; continue; }
    let n = i;
    while (line[n] === '`') n += 1;
    const run = n - i;
    let close = -1;
    for (let j = n; j < line.length;) {
      if (line[j] !== '`') { j += 1; continue; }
      let k = j;
      while (line[k] === '`') k += 1;
      if (k - j === run) { close = k; break; }
      j = k;
    }
    if (close === -1) return null;
    flush();
    out += line.slice(i, close);
    i = close;
  }
  flush();
  return out;
}

// Character references decoded the way a reader sees them, for the
// placeholder check: `T&#79;DO` renders as TODO. Numeric references are
// decoded in full; of the named ones, those that can spell a placeholder
// (the braces, and any letter or digit written as a reference). Decoding
// inside code too can only find more, never less.
// Of the named ones: the braces, and the common ones a doc may use in a
// heading or prose (`&apos;`, `&nbsp;`, dashes, quotes). The full HTML5
// table is not carried; an unknown name stays as written (counts more).
const NAMED = {
  lbrace: '{', lcub: '{', rbrace: '}', rcub: '}', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  nbsp: '\u00a0', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', lsquo: '\u2018', rsquo: '\u2019',
  ldquo: '\u201c', rdquo: '\u201d', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', middot: '\u00b7', bull: '\u2022',
};
export function decodeReferences(text) {
  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9A-Fa-f]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));/g, (m, dec, hex, name) => {
    if (dec || hex) {
      const cp = dec ? Number(dec) : parseInt(hex, 16);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '\uFFFD';
    }
    return NAMED[name] ?? m;
  });
}

const PLACEHOLDER = /\{\{[^}]*\}\}|(?<![\p{L}\p{N}])(?:TODO|TBD)(?![\p{L}\p{N}])/u;

export function parseFrontmatter(text) {
  // Both delimiters are `---` lines: `---` alone, and only trailing spaces or
  // tabs (which nobody sees) allowed after it, on the opener and the closer
  // alike. The block ends at the first line that starts with `---`, and that
  // line must be such a line: `---oops` is not a closer, and the block is then
  // not frontmatter at all (never extended to a later `---`).
  const m = text.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n(---[^\r\n]*)(?:\r?\n|$)/);
  if (!m || !/^---[ \t]*$/.test(m[2])) return { data: null, body: text };
  const data = {};
  const duplicates = [];
  const unparsed = [];
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    // Every setting is one `key: value` line. Anything else (an indented
    // continuation, a list) would be invisible to the checks and the
    // acceptance fingerprint, so it is reported rather than skipped.
    if (!kv) { if (line.trim()) unparsed.push(line.trim()); continue; }
    if (kv[1] in data) duplicates.push(kv[1]);
    // Quotes count only as a matching pair around the whole value; a lone or
    // mismatched quote (`"draft'`) is malformed, never quietly stripped.
    const raw = kv[2].trim();
    const quoted = raw.match(/^(["'])(.*)\1$/);
    if (!quoted && /^["']|["']$/.test(raw)) { unparsed.push(line.trim()); continue; }
    data[kv[1]] = quoted ? quoted[2] : raw;
  }
  return { data, body: text.slice(m[0].length), duplicates, unparsed };
}

// A real calendar date in YYYY-MM-DD, not just the right shape.
export function isDate(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

// A closing backtick run of exactly `run`'s length.
const closer = (run) => new RegExp(`(?<!\`)${run}(?!\`)`);

// One line with HTML comments removed, except inside inline code spans,
// where `<!--` is literal text. A code span may continue onto later lines of
// the same paragraph: `st.span` carries its open run from line to line, and
// `closesLater(run)` says whether a later line of the paragraph closes it
// (an opener that is never closed is a literal backtick, not a span). `open`
// is true when a comment starts here and does not close on this line.
// An unclosed `<!--` hides what follows only where CommonMark lets it: as
// the opener of an HTML block (`block`, a line that starts with it), or as
// an inline comment that a later line of the same paragraph closes
// (`commentClosesLater`). Anywhere else it is literal text.
// With `hideUnclosed`, every unclosed opener hides the rest (the reading
// that can only hide more): used where showing too much is the unsafe error,
// such as finding the required headings.
function stripComments(line, st, closesLater, block = false, commentClosesLater = () => false, hideUnclosed = false) {
  let out = '';
  let i = 0;
  if (st.span) {
    const close = line.search(closer(st.span));
    if (close < 0) return { text: line, open: false };
    i = close + st.span.length;
    out = line.slice(0, i);
    st.span = null;
  }
  while (i < line.length) {
    if (line[i] === '`') {
      const run = line.slice(i).match(/^`+/)[0];
      const close = line.slice(i + run.length).search(closer(run));
      if (close >= 0) {
        const endAt = i + run.length + close + run.length;
        out += line.slice(i, endAt);
        i = endAt;
      } else if (closesLater(run)) {
        st.span = run;
        st.spanAt = out.length;
        return { text: out + line.slice(i), open: false };
      } else {
        out += run;
        i += run.length;
      }
      continue;
    }
    // `\<!--` is an escaped `<`: literal text, not a comment.
    if (line[i] === '\\') {
      out += line.slice(i, i + 2);
      i += 2;
      continue;
    }
    // `<!-->` and `<!--->` are complete comments in CommonMark.
    if (line.startsWith('<!-->', i)) { i += 5; continue; }
    if (line.startsWith('<!--->', i)) { i += 6; continue; }
    if (line.startsWith('<!--', i)) {
      const end = line.indexOf('-->', i + 4);
      // Only container markers (`>`, `-`, `1.`) may precede a block opener.
      const opensBlock = block && /^(?:[ \t]|>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))*$/.test(out);
      // Inside a paragraph, renderers on the older grammar (GitHub's among
      // them) refuse a comment whose text holds `--` and show it literally,
      // so it is read as visible: that can only find more, never less.
      if (!opensBlock && line.slice(i + 4, end < 0 ? line.length : end).includes('--')) {
        out += '<!--';
        i += 4;
        continue;
      }
      if (end < 0) {
        if (opensBlock || hideUnclosed || commentClosesLater()) return { text: out, open: true };
        out += '<!--';
        i += 4;
        continue;
      }
      i = end + 3;
      continue;
    }
    out += line[i++];
  }
  return { text: out, open: false };
}

// The HTML blocks that may interrupt a paragraph (CommonMark types 1 to 6):
// a code span never reaches past one of these.
const HTML_BLOCK_TAGS = 'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul';
const HTML_INTERRUPT = new RegExp(`^ {0,3}(?:<(?:script|pre|style|textarea)(?:[\\s>]|$)|<!--|<\\?|<![A-Za-z]|<!\\[CDATA\\[|</?(?:${HTML_BLOCK_TAGS})(?:[\\s/>]|$))`, 'i');

// How many block quotes a line sits in (`> > x` is two).
function quoteDepth(line) {
  const prefix = line.match(/^(?: {0,3}>[ \t]?)+/);
  return prefix ? (prefix[0].match(/>/g) || []).length : 0;
}

// What a reader sees: HTML comments and code blocks dropped, by Markdown's
// rules, in one pass so each construct is judged where it actually occurs:
// `<!--` inside a fence, an indented block or a code span is text, not a
// comment. A fence closes only with the same character, at least as long as
// it opened, so a ```` block may hold ``` lines; an unclosed comment or fence
// runs to the end. An indented code block (four spaces or a tab) starts only
// after a blank line and outside a list, since an indented line there
// continues a paragraph or a list item instead.
// With `keepCode`, code stays in (only comments are dropped): placeholders in
// code still count, as the rule exempts HTML comments alone.
// The quote and list markers that open a line, with each list marker
// replaced by spaces of its width, so a list item's first line and its
// continuation lines compare equal.
function containerPrefix(line) {
  const m = line.match(/^(?:[ \t]|>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))*/)[0];
  return m.replace(/[-*+]|\d{1,9}[.)]/g, (x) => ' '.repeat(x.length));
}

// The content column of every list item a line opens, outermost first:
// `- - item` opens two, at columns 2 and 4.
function markerCols(line, first) {
  // A marker with nothing after it (`-` alone) still takes its one space:
  // its content column is two, as if the space were there.
  const cols = [first[0].length + (/[ \t]$/.test(first[0]) ? 0 : 1)];
  let rest = line.slice(first[0].length);
  let m;
  while ((m = rest.match(/^ {0,3}(?:[-*+]|\d{1,9}[.)])(?: {1,4}(?! )| )(?=\S)/))) {
    cols.push(cols.at(-1) + m[0].length);
    rest = rest.slice(m[0].length);
  }
  return cols;
}

function expandTabs(line) {
  if (!line.includes('\t')) return line;
  let out = '';
  for (const ch of line) out += ch === '\t' ? ' '.repeat(4 - (out.length % 4)) : ch;
  return out;
}

// Code that is not kept leaves an empty line, never nothing: it still ends
// the block before it (a definition right after a fence starts a block).
export function visibleText(body, { keepCode = false, hideSpanLines = false, hideUnclosed = false } = {}) {
  const out = [];
  let fence = null;
  let indented = false;
  let inList = false;
  // Where a list item's content starts (2 under `- `, 4 under `10. `): an
  // indented code block inside it sits four columns past that.
  let listIndent = 0;
  // The content column of every open list item, outermost first: a nested
  // item (`    - x` under `10. `) is tracked too, so a fence opened in it
  // ends where that item ends, not where the outer one does.
  const items = [];
  // The quote depth the current list sits in: a line outside that quote
  // is measured from the margin, not from the list's items.
  let listQuote = 0;
  // An item opened with nothing on its line (`-` alone) ends at a blank
  // line that comes before any content: it can start with one blank line
  // at most, so what follows is outside it.
  let emptyItem = false;
  let prevBlank = true;
  // The deepest quote the open paragraph has reached: a line that drops out
  // of the quote lazily continues that paragraph, so re-entering the quote
  // afterwards does not start a new block (and so no indented code).
  let paraQuote = 0;
  // Whether the line before was paragraph text: only paragraph text takes a
  // setext underline, and only then can `2. ` fail to interrupt it. In
  // doubt this is false, which can only count more words, never fewer.
  let para = false;
  let paraPrefix = '';
  // A heading, a thematic break or a closed fence is not a paragraph, so an
  // indented code block may follow it with no blank line in between. So may
  // the first line of a new block quote, which interrupts a paragraph.
  let afterBlock = false;
  let inComment = false;
  const st = { span: null };
  // Block structure is measured in columns, with tab stops every four
  // (CommonMark): `-\titem` puts the content at column four, not two.
  const lines = body.split(/\r?\n/).map(expandTabs);
  for (let n = 0; n < lines.length; n++) {
    let line = lines[n];
    // A code span stays inside its paragraph: a blank line, a fence, a
    // heading, a list item or a deeper block quote ends the paragraph, and
    // with it any chance to close. Each is judged after the line's `>`
    // markers, so a quoted heading ends it too.
    const laterInParagraph = (found) => {
      const depth = quoteDepth(lines[n]);
      for (let k = n + 1; k < lines.length; k++) {
        const rest = lines[k].replace(/^(?: {0,3}>[ \t]?)+/, '');
        // A deeper quote ends the paragraph; a shallower line is a lazy
        // continuation of it (CommonMark), unless it starts a block, such
        // as an HTML comment, a heading or a list item, checked below.
        if (rest.trim() === '' || quoteDepth(lines[k]) > depth) return false;
        // Inside a list item, a block starts at the item's content column
        // (`    <!--` under `- a` opens an HTML block in the item).
        const ind = rest.match(/^ */)[0].length;
        const rel = rest.slice(inList && quoteDepth(lines[k]) >= listQuote ? (items.filter((c) => c <= ind).at(-1) ?? 0) : 0);
        if (HTML_INTERRUPT.test(rest) || HTML_INTERRUPT.test(rel)) return false;
        if (/^ {0,3}(<!--|`{3,}[^`]*$|~{3,}|#{1,6}([ \t]|$)|[-*+][ \t]+\S|1[.)][ \t]+\S|([-*_=])([ \t]*\3){2,}[ \t]*$|=+[ \t]*$|-+[ \t]*$)/.test(rest)) return false;
        if (/^ {0,3}(<!--|`{3,}[^`]*$|~{3,}|#{1,6}([ \t]|$)|[-*+][ \t]+\S|1[.)][ \t]+\S)/.test(rel)) return false;
        if (found(lines[k])) return true;
      }
      return false;
    };
    const closesLater = (run) => laterInParagraph((l) => closer(run).test(l));
    // The same older grammar for a comment that closes on a later line: any
    // `--` before its `-->` leaves it visible text.
    const commentClosesLater = () => {
      let dashes = false;
      const closes = laterInParagraph((l) => {
        const e = l.indexOf('-->');
        if (l.slice(0, e < 0 ? l.length : e).includes('--')) dashes = true;
        return e >= 0;
      });
      return closes && !dashes;
    };
    // A comment opened in a block quote or list item ends with it: a line
    // outside that container (a blank line ends a quote) is read afresh.
    if (inComment && (quoteDepth(line) < inComment.quote || (line.trim() !== '' && line.replace(/^(?: {0,3}>[ \t]?)+/, '').match(/^ */)[0].length < inComment.col))) inComment = false;
    // Text on the line a comment ends is never block Markdown: after a
    // block comment it is the rest of that HTML block (CommonMark), and
    // after an inline one it continues a paragraph.
    let htmlTail = false;
    // After an inline comment the line goes on with the paragraph.
    let inlineTail = false;
    if (inComment) {
      const end = line.indexOf('-->');
      if (end < 0) { para = false; continue; }
      inlineTail = !inComment.block;
      inComment = false;
      line = line.slice(end + 3);
      htmlTail = true;
    }
    // Inside a block quote, blankness and indentation are judged after the
    // `>` markers: `>` alone is a blank line, `>     x` is indented code.
    const inner = line.replace(/^(?: {0,3}>[ \t]?)+/, '');
    const blank = inner.trim() === '';
    if (blank) st.span = null;
    const isIndented = /^( {4}|\t)/.test(inner);
    // An indented block continues only at its own code column: inside a
    // list item that is four past the item's content (`listIndent + 4`).
    if (indented) {
      if (blank || inner.match(/^ */)[0].length >= indented || /^\t/.test(inner)) { prevBlank = blank; para = false; out.push(keepCode ? line : ''); continue; }
      indented = false;
    }
    // A fence may sit in a block quote or start a list item (`> ```` or
    // `- ```js`); the container prefix does not hide it.
    // Inside a list item, the item's content indent comes first (four
    // spaces under `10. `), then the usual up-to-three.
    const lead0 = line.match(/^ */)[0].length;
    const body0 = inList ? line.slice(Math.min(lead0, listIndent)) : line;
    // After each quote or list marker the fence may again be indented up
    // to three spaces (`>  ```` is a fence inside a quote).
    let m = body0.match(/^ {0,3}(?:(?:>[ \t]?|[-*+][ \t]+|\d{1,9}[.)][ \t]+) {0,3})*(`{3,}|~{3,})(.*)$/);
    // Only an ordered list starting at 1 may interrupt a paragraph: after
    // paragraph text, `2. ```` is more of that paragraph, not a fence.
    const ordered = body0.match(/^ {0,3}(?:>[ \t]?)*\s*(\d{1,9})[.)][ \t]/);
    // Inside a list item too: `  2. ` at the item's content continues its
    // paragraph (`- ordinary` / `  2. x`); only left of it is a new item.
    const inItemText = inList && line.replace(/^(?: {0,3}>[ \t]?)+/, '').match(/^ */)[0].length >= (items.at(-1) ?? listIndent);
    if (m && !fence && ordered && Number(ordered[1]) !== 1 && !prevBlank && !afterBlock && (!inList || inItemText)) m = null;
    // A fence lives in the container it opened in: a line outside that
    // block quote or list item ends the container, and the fence with it
    // (no lazy continuation for code), so the line is read afresh: a bare
    // ``` after `> ```` opens a new fence rather than closing the quoted one.
    // When the list item holds the quote (`- > ````), the item's column is
    // measured before the `>` markers and the quote depth after it.
    // A blank line without the `>` markers ends a block quote, and a fence
    // inside it: `> ```` / (blank) / `> text` is a second quote, not code.
    if (fence && blank && quoteDepth(line) < fence.quote) fence = null;
    // In a list item a bare `>` is not blank: left of the item's content it
    // ends the item (`- > ```` / `>`), and the fence with it.
    if (fence && (!blank || (fence.listFirst && line.trim() !== ''))) {
      const rawLead = line.match(/^ */)[0].length;
      const depth = fence.listFirst ? quoteDepth(line.slice(Math.min(rawLead, fence.col))) : quoteDepth(line);
      const lead = fence.listFirst ? rawLead : inner.match(/^ */)[0].length;
      if (depth < fence.quote || lead < fence.col) fence = null;
    }
    if (fence) {
      // Inside a list item the closing fence sits at the item's content
      // indent (four spaces under `10. `), so it may be indented up to three
      // spaces past where the opening fence started.
      // Each quote marker may be followed by up to three spaces before the
      // next one, as for the opener (`>  > ````).
      const c = line.match(/^( *)((?:>[ \t]?(?: {0,3}(?=>))?)*) {0,3}(`{3,}|~{3,})[ \t]*$/);
      // A closer may be indented at most three spaces past its container's
      // content column, not past the opener's own indentation.
      if (c && c[1].length <= (fence.listFirst ? fence.col : 0) + 3 && (fence.listFirst ? quoteDepth(line.slice(Math.min(c[1].length, fence.col))) : quoteDepth(line)) === fence.quote && c[3][0] === fence.ch && c[3].length >= fence.len) { fence = null; afterBlock = true; }
      para = false;
      out.push(keepCode ? line : '');
      continue;
    }
    if (m && !(m[1][0] === '`' && m[2].includes('`'))) {
      const at = line.length - m[1].length - m[2].length;
      // The column where the fence's list item content starts, past its
      // quote markers: the last list marker before the fence, or the
      // current item's indent when the fence continues one.
      const pre = line.slice(0, at).replace(/^(?: {0,3}>[ \t]?)+/, '');
      const marks = [...pre.matchAll(/(?:[-*+]|\d{1,9}[.)])[ \t]+/g)];
      const col = marks.length ? marks.at(-1).index + marks.at(-1)[0].length : inList && quoteDepth(line) >= listQuote ? (items.filter((c) => c <= at).at(-1) ?? 0) : 0;
      const prefix = line.slice(0, at);
      fence = { ch: m[1][0], len: m[1].length, quote: (prefix.match(/>/g) || []).length, col, listFirst: /^\s*(?:[-*+]|\d{1,9}[.)])[ \t]/.test(prefix) || (inList && quoteDepth(line) >= listQuote && !/^ {0,3}>/.test(line) && col > 0) };
      prevBlank = false;
      para = false;
      out.push(keepCode ? line : '');
      continue;
    }
    // Measured after the `>` markers, where a quoted list item's content is.
    const lead = inner.match(/^ */)[0].length;
    // Left of the outermost item's content, a line that is not a lazy
    // paragraph continuation has left the list, indented or not: after
    // `-    <!-- x`, `    <!-- TODO` is indented code outside the item.
    if (inList && !blank && !para && (lead < (items[0] ?? listIndent) || quoteDepth(line) < listQuote) && !/^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(inner)) { inList = false; items.length = 0; }
    const codeAt = inList ? (items.at(-1) ?? listIndent) + 4 : 4;
    if (!blank && (isIndented && !inList || inList && lead >= codeAt) && (prevBlank || afterBlock || !para || quoteDepth(line) > paraQuote)) {
      indented = codeAt;
      paraQuote = 0;
      prevBlank = false;
      para = false;
      out.push(keepCode ? line : '');
      continue;
    }
    // A line that starts inside a code span continued from the line above
    // is code at its start: with `hideSpanLines` it is left out, so a tag
    // there is never read as raw HTML.
    const inSpan = Boolean(st.span);
    const spanRun = st.span;
    // A line that starts with a comment is an HTML block to its end, also
    // as the first block of a list item (`- <!--`) or at a list item's
    // content column.
    // A marker followed by five or more spaces opens its item with one:
    // the rest is indented code there (`-     <!--` is code, not a comment).
    const afterMarkers = line.replace(/^(?:(?: {0,3}>[ \t]?)|(?: {0,3}(?:[-*+]|\d{1,9}[.)])(?: {1,4}(?! )| )))+/, '');
    const markerLead = afterMarkers.match(/^ */)[0].length;
    // As for a fence, `2. <!--` after paragraph text is more of that
    // paragraph: only a list starting at 1 may interrupt one.
    const lateOrdered = /^ {0,3}(?:>[ \t]?)*\s*(\d{1,9})[.)][ \t]/.exec(line);
    // A paragraph inside a quote is not continued by a line outside it.
    const interrupts = !(lateOrdered && Number(lateOrdered[1]) !== 1 && para && (!inList || inItemText) && quoteDepth(line) >= paraQuote);
    const blockComment = !st.span && interrupts && /^ *<!--/.test(afterMarkers) && (afterMarkers !== line.replace(/^(?: {0,3}>[ \t]?)+/, '') ? markerLead < 4 : markerLead - (inList && quoteDepth(line) >= listQuote ? (items.filter((c) => c <= markerLead).at(-1) ?? 0) : 0) < 4);
    // Where the comment itself starts: after `- > ` it is inside the item.
    const commentLead = Math.max(0, line.replace(/^(?: {0,3}>[ \t]?)+/, '').indexOf('<!--'));
    if (blockComment) htmlTail = true;
    // `-     x` opens its item with indented code: no comment starts there,
    // and no paragraph that a later line could continue.
    const codeItem = interrupts && !st.span && afterMarkers !== inner && markerLead >= 4 && afterMarkers.trim() !== '';
    const stripped = codeItem ? { text: line, open: false } : stripComments(line, st, closesLater, blockComment, commentClosesLater, hideUnclosed);
    // Remember the container the comment opened in (see above).
    if (stripped.open) {
      const q = line.replace(/^(?: {0,3}>[ \t]?)+/, '');
      // Every marker on the line counts: `- - <!--` sits in the inner item.
      const mk = q.match(/^ *(?:(?:[-*+]|\d{1,9}[.)])(?: {1,4}(?! )| ))+/);
      const itemCol = inList && quoteDepth(line) >= listQuote ? (items.filter((c) => c <= q.match(/^ */)[0].length).at(-1) ?? 0) : 0;
      // Quotes after a list marker count too (`- > <!--`): the comment
      // ends where a line leaves that quote, as in CommonMark.
      const pre = line.slice(0, Math.max(0, line.indexOf('<!--')));
      const quote = /^[ \t>*+\-\d.)]*$/.test(pre) ? (pre.match(/>/g) || []).length : quoteDepth(line);
      inComment = { quote, col: mk ? mk[0].length : itemCol, block: blockComment };
    } else inComment = false;
    line = stripped.text;
    // A span that opens here and continues: with `hideSpanLines`, only the
    // text before its opening run is judged (what follows is code).
    if (hideSpanLines && !inSpan && st.span) line = line.slice(0, st.spanAt);
    // Marked so it is still counted as text but never read as a heading,
    // a list item or a fence. U+0001 is not a word character.
    // Placed after any list markers too, so `- <!--` still opens its item.
    if (htmlTail && line.replace(/^(?: {0,3}>[ \t]?)+/, '').trim() !== '') line = line.replace(/^((?: {0,3}>[ \t]?| {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+)*)/, '$1\u0001');
    // List markers are read after the `>` markers too (`> 10. item`).
    const qline = line.replace(/^(?: {0,3}>[ \t]?)+/, '');
    // An empty item (`-` alone) cannot interrupt a paragraph: right after
    // paragraph text, in the same container, it is more of that paragraph
    // or its setext underline. Left of a list item's content it is a new item.
    const bareAfterText = para && !prevBlank && (!inList || inItemText) && /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]*$/.test(qline);
    const nowBlank = qline.trim() === '' && !inlineTail;
    // The list item the previous line belonged to, before this line can end it.
    const itemColBefore = inList ? (items.at(-1) ?? listIndent) : 0;
    let newItem = false;
    // A heading or a thematic break interrupts a list, blank line or not.
    // So does a block quote that starts left of the item's content.
    // Only left of the item's content: `  ## Details` under `- item` is a
    // heading inside the item, and the item goes on.
    const breaksList = (/^ {0,3}(#{1,6}([ \t]|$)|([-*_])([ \t]*\3){2,}[ \t]*$)/.test(qline)
        && !(inList && qline.match(/^ */)[0].length >= (items.at(-1) ?? listIndent)))
      || (inList && /^ {0,3}>/.test(line) && line.match(/^ */)[0].length < (items.at(-1) ?? listIndent));
    if (!nowBlank && !/^( {4}|\t)/.test(qline)) {
      // `2. x` after paragraph text continues the paragraph: no list starts.
      const item = breaksList || !interrupts || bareAfterText ? null : qline.match(/^ {0,3}(?:[-*+]|\d{1,9}[.)])(?: {1,4}(?! )| |$)/);
      if (item) listIndent = markerCols(qline, item).at(-1);
      // A line left of the item's content stays in it only as a lazy
      // continuation of a paragraph: after a comment block or code it is
      // outside the list.
      // After a blank line, only a line at the item's content column
      // continues it.
      const at = Math.max(line.match(/^ */)[0].length, qline.match(/^ */)[0].length);
      inList = Boolean(item) || (inList && !breaksList && (prevBlank ? at >= itemColBefore : (para || at >= itemColBefore)));
      newItem = Boolean(item);
    }
    if (!nowBlank) {
      const at = qline.match(/^ */)[0].length;
      const marker = breaksList || !interrupts || bareAfterText ? null : qline.match(/^ *(?:[-*+]|\d{1,9}[.)])(?: {1,4}(?! )| |$)/);
      if (marker && at < (items.at(-1) ?? 0) + 4) {
        while (items.length && items.at(-1) > at) items.pop();
        const cols = markerCols(qline, marker);
        items.push(...cols);
        listQuote = quoteDepth(line);
        emptyItem = qline.slice(cols.at(-1)).trim() === '';
      } else if (prevBlank) {
        // After a blank line, a less indented line has left those items.
        while (items.length && items.at(-1) > at) items.pop();
      }
    }
    // A comment block left of the list's content ends the list (an HTML
    // block interrupts it, blank line or not).
    if (blockComment && inList && commentLead < listIndent) inList = false;
    if (!nowBlank && !(inList && items.length && emptyItem && newItem)) emptyItem = false;
    if (nowBlank && emptyItem && inList) {
      emptyItem = false;
      items.pop();
      if (items.length) listIndent = items.at(-1); else inList = false;
    }
    if (!inList) items.length = 0;
    const wasBlank = prevBlank;
    prevBlank = nowBlank;
    // The quote depth of the paragraph this line may underline, before
    // this line updates it: a deeper quote starts a new paragraph.
    const prevParaQuote = paraQuote;
    paraQuote = nowBlank ? 0 : Math.max(wasBlank ? 0 : paraQuote, quoteDepth(lines[n]));
    // Judged after the `>` markers, like blankness and indentation.
    // Only the part inside the span is hidden: when it closes on this line,
    // what follows the closing run is ordinary text and is still judged.
    if (hideSpanLines && inSpan) {
      afterBlock = false;
      const at = st.span ? -1 : line.search(closer(spanRun));
      out.push(at >= 0 ? line.slice(at + spanRun.length) : '');
      continue;
    }
    // A setext underline (`===` or `---` under paragraph text) completes a
    // heading too.
    // A heading that opens a list item (`- ## Example`) counts as well.
    // Not after `2. ` that continues a paragraph: `2. ## x` is paragraph text.
    const block = interrupts ? qline.replace(/^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+(?=#)/, '') : qline;
    afterBlock = /^ {0,3}(#{1,6}([ \t]|$)|([-*_])([ \t]*\3){2,}[ \t]*$)/.test(block)
      || (!wasBlank && para && /^ {0,3}(=+|-+)[ \t]*$/.test(qline)
        // A setext underline is never a lazy line: outside the quote or the
        // list item that holds the paragraph, it is paragraph text.
        && quoteDepth(lines[n]) === prevParaQuote
        // And under exactly the containers of the line above (list markers
        // read as their width): `  > more` / `> ===` are not one paragraph.
        // In doubt this is no underline, which can only count more words.
        // (A bare `-` here is no marker: see bareAfterText.)
        && (bareAfterText || containerPrefix(lines[n]) === paraPrefix)
        && !(inList && qline.match(/^ */)[0].length < (items.at(-1) ?? listIndent)));
    // The containers a paragraph opened in, from its first line: a lazy
    // line after it does not move the paragraph.
    const wasPara = para;
    para = !nowBlank && !afterBlock && (!htmlTail || inlineTail);
    // A marker with nothing after it (`-` alone) opens no paragraph.
    if (newItem && emptyItem) para = false;
    // A new list item starts a new paragraph too, in its own containers.
    if (para && (!wasPara || newItem)) {
      paraPrefix = containerPrefix(lines[n]);
      paraQuote = quoteDepth(lines[n]);
    }
    if (codeItem) {
      para = false;
      indented = inner.length - afterMarkers.length + 4;
      // The code is shown only where code is kept, as for any code block.
      if (!keepCode) line = line.slice(0, line.length - afterMarkers.length);
    }
    out.push(line);
  }
  return out.join('\n');
}

// Headings a reader sees: none inside HTML comments or fenced examples.
// An optional closing run of `#` (`## Goals ##`) is not part of the text.
// An H2, also inside block quotes and list items in any nesting (`> ## X`,
// `- ## X`, `- > ## X`). After
// a list marker the heading starts within four spaces (five make indented
// code), and an ordered item other than `1.` cannot interrupt a paragraph,
// so it needs a blank line (or a block quote line) before it.
const ATX_H2 = /^((?: {0,3}>[ \t]?| {0,3}(?:[-*+]|\d{1,9}[.)]) {1,4})*)( {0,3})##[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
export function headings(body) {
  // A heading counts only if no reading of an unclosed comment hides it.
  const lines = visibleText(body, { hideUnclosed: true }).split('\n');
  const found = [];
  lines.forEach((l, i) => {
    const m = ATX_H2.exec(l);
    if (!m) return;
    const [, prefix, indent, text] = m;
    // Right after a list marker the heading starts within its four spaces.
    if (/(?:[-*+]|\d[.)]) {1,4}$/.test(prefix) && indent) return;
    const markers = prefix;
    // Only the outermost list marker can interrupt the paragraph before it;
    // a list nested in that new item is its first block and may start at 2.
    const first = /(?:^|[ \t>])(?:[-*+]|(\d{1,9})[.)]) /.exec(markers);
    // Inside the same block quotes: the line before, read without its `>`.
    const before = i === 0 ? '' : lines[i - 1].replace(/^(?: {0,3}>[ \t]?)*/, '');
    // A blank line, a heading or a thematic break (`---`, `***`, `___`; as a
    // setext underline it ends a paragraph just the same) ends the block.
    const afterBlank = i === 0 || /^[ \t]*$/.test(before) || /^ {0,3}#{1,6}(?:[ \t]|$)/.test(before) || /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(before);
    if (first?.[1] !== undefined && Number(first[1]) !== 1 && !afterBlank) return;
    found.push(text);
  });
  return found;
}

export function wordCount(body) {
  // Count prose only: what a reader sees, without HTML comments (template
  // guidance) or fenced code (``` or ~~~), by the same rules as headings.
  // Link destinations and titles, and reference definitions (`[x]: url`),
  // are never shown either (see definitions()).
  const lines = visibleText(body).split('\n');
  const defs = definitions(lines);
  // A full reference link (`[shown][label]`) with a defined label shows
  // only its text; after an escaped opener the label is a link of its own.
  const labels = new Set([...defs.values()].filter(Boolean));
  const dropLabels = (l) => l.replace(/(?<!\\)(\[(?:[^\[\]\\\n]|\\.)*\])\[((?:[^\[\]\\\n]|\\.)+)\]/g, (m, text, l2) => (labels.has(label(l2)) ? text : m));
  // Link targets, defined labels and references are read as rendered, but
  // only outside code spans; in a paragraph where a code span may be open
  // across lines the raw text is counted (more).
  let openSpan = false;
  const prose = lines.map((l, i) => {
    if (/^(?: {0,3}>[ \t]?)*[ \t]*$/.test(l)) openSpan = false;
    if (defs.has(i)) return '';
    const shown = openSpan ? null : outsideCode(l, (t) => decodeReferences(dropLabels(dropValidLinkTargets(t))));
    if (shown === null) { openSpan = true; return l; }
    return shown;
  }).join('\n');
  return (prose.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
}

function list(raw) {
  return new Set((raw || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
}

// What each doc cannot be written without. A doc that something still in
// the route requires cannot be skipped; other inputs are optional (a skill
// works without a skipped one and notes what it would have answered).
export const REQUIRES = { sketch: ['map'], decide: ['sketch'], scope: ['prd'], domain: ['prd'], architecture: ['prd'], ux: ['prd'], ui: ['ux'] };
// Every doc a doc cannot be written without, its requirements' own
// included (ui needs ux, and ux needs prd), deepest first.
export function requiredBy(name, seen = new Set()) {
  const out = [];
  for (const dep of REQUIRES[name] || []) {
    if (seen.has(dep)) continue;
    seen.add(dep);
    out.push(...requiredBy(dep, seen), dep);
  }
  return out;
}

// Docs that project.md's `quick:`, `thorough:` and `skip:` may name.
export const LISTABLE = ORDER.filter((n) => n !== 'project');

// project.md sets `depth: quick|thorough` for every doc; `quick:` and
// `thorough:` list docs that differ from it. Unset means quick.
export function depthFor(name, projectData) {
  if (list(projectData?.thorough).has(name)) return 'thorough';
  if (list(projectData?.quick).has(name)) return 'quick';
  return DEPTHS.includes(projectData?.depth) ? projectData.depth : 'quick';
}

function skipped(projectData) {
  // project.md may declare `skip: ui, ux` for docs that do not apply.
  return list(projectData?.skip);
}

// Frontmatter that records the acceptance itself rather than the content.
const BOOKKEEPING = new Set(['status', 'updated', 'accepted', 'accepted-hash']);

// Fingerprint of what the human accepted: the content plus every frontmatter
// setting (depth, and in project.md the routing: checkins, skip, quick,
// thorough, kind...). Only the bookkeeping fields are left out. Stored as
// `accepted-hash` when the human accepts, so a later edit is detectable.
export function acceptedHash(data, body) {
  const meaning = Object.keys(data || {}).filter((k) => !BOOKKEEPING.has(k)).sort()
    .map((k) => [k, String(data[k])]);
  // Only line endings are normalised: leading or trailing whitespace can
  // change what Markdown shows (an indented title becomes code).
  // Settings and body are encoded as a structure, never concatenated: a
  // setting moved into the start of the body must change the fingerprint.
  return createHash('sha256').update(JSON.stringify([meaning, body.replace(/\r\n/g, '\n')])).digest('hex').slice(0, 12);
}

// For counting, only a well-formed inline destination is left out
// (`](url)`, `](<a b>)`, `](url "title")`): `[b](c d e)` is no link and its
// words are shown. Leaving a malformed one in can only count more.
// Parentheses in a bare destination nest when balanced (`foo(bar(baz))`):
// up to eight levels are read, a deeper one is left as text (counts more).
// A backslash escapes only ASCII punctuation: `foo\ <x>` is no destination.
const ESCAPED = String.raw`\\[!-\/:-@\[-\`{-~]`;
const BALANCED = (depth) => (depth === 0
  ? String.raw`(?:[^\s()\\]|${ESCAPED})*`
  : String.raw`(?:[^\s()\\]|${ESCAPED}|\(${BALANCED(depth - 1)}\))*`);
// Up to 32 nested parentheses in a destination: cmark (GitHub's renderer)
// stops there; commonmark.js has no limit, and no real doc goes deeper.
const LINK_DEST = String.raw`(?:<[^<>\n]*>|${BALANCED(32)})`;
// A title may run over several lines, never across a blank one.
const TITLE_NL = String.raw`\n(?![ \t]*(?:\n|$))`;
const LINK_TITLE = String.raw`(?:"(?:[^"\\\n]|\\.|${TITLE_NL})*"|'(?:[^'\\\n]|\\.|${TITLE_NL})*'|\((?:[^()\\\n]|\\.|${TITLE_NL})*\))`;
// Up to one line ending is allowed in each gap (`](\nurl)`), as CommonMark does.
const GAP = String.raw`[ \t]*(?:\n[ \t]*)?`;
const INLINE_TARGET = String.raw`\(${GAP}${LINK_DEST}(?:(?:[ \t]+(?:\n[ \t]*)?|\n[ \t]*)${LINK_TITLE})?${GAP}\)`;
// Only after an unescaped `[` opener, with no brackets in the link text: a
// bare `](x)` is text, and so is `[a [b](c)](x)`'s outer part (a link holds
// no link). One pass only, so a stripped link never forms a new one.
// Link text may hold balanced brackets (`[shown [note]](/u)`), but never
// a link or a reference: a bracket pair followed by `(` or `[` is left as
// written, so the outer brackets stay text, as CommonMark has them.
const INLINE_LINK = String.raw`(?<!\\)\[((?:[^\[\]\\\n]|\\.|(?<!\\)\[(?:[^\[\]\\\n]|\\.)*\](?![(\[]))*)\]${INLINE_TARGET}`;
function dropValidLinkTargets(text) {
  return text.replace(new RegExp(INLINE_LINK, 'g'), '[$1]');
}

// A reference definition (`[x]: url "title"`) is never shown. Only a whole
// well-formed line counts (`[x]: <details> garbage` is a paragraph), it
// cannot interrupt a paragraph (so only after a blank line or another
// definition), and its title may sit alone on the next line. Returns line
// index -> normalized label (null for a title line). Missing a definition
// only counts more words and refuses more HTML.
const DEF_DEST = String.raw`(?:<[^<>\n]*>|(?:[^\s()\\<]|${ESCAPED}|\(${BALANCED(31)}\))${BALANCED(32)})`;
// A label may hold escaped brackets (`[a\]b]`), never a bare one, and
// needs one character that is not a space.
const LABEL_CHAR = String.raw`(?:[^\[\]\\\n]|${ESCAPED}|\\(?![!-\/:-@\[-\`{-~]))`;
const LABEL = String.raw`\[(${LABEL_CHAR}*(?:[^\s\[\]\\]|${ESCAPED})${LABEL_CHAR}*)\]`;
// Block quotes and list items in any order (`- > [r]: /url`); right after a
// list marker the content starts at once, else up to three spaces.
const CONTAINERS = String.raw`(?: {0,3}>[ \t]?| {0,3}(?:[-*+]|\d{1,9}[.)]) {1,4})*(?<![-*+.)] {1,4})(?: {0,3})|(?: {0,3}>[ \t]?| {0,3}(?:[-*+]|\d{1,9}[.)]) {1,4})*(?<=[-*+.)] {1,4})`;
const DEF_LINE = new RegExp(String.raw`^(?:${CONTAINERS})${LABEL}:[ \t]*${DEF_DEST}([ \t]+${LINK_TITLE})?[ \t]*$`);
const DEF_TITLE_LINE = new RegExp(String.raw`^(?: {0,3}>[ \t]?)*[ \t]*${LINK_TITLE}[ \t]*$`);
// A label alone (`[r]:`), its destination on the next line. That line is
// never a setext underline or a thematic break, which end the paragraph.
const DEF_OPEN = new RegExp(String.raw`^(?:${CONTAINERS})${LABEL}:[ \t]*$`);
const DEF_REST = new RegExp(String.raw`^(?: {0,3}>[ \t]?)*[ \t]*${DEF_DEST}([ \t]+${LINK_TITLE})?[ \t]*$`);
const BLOCK_END = /^(?: {0,3}>[ \t]?)* {0,3}(?:=+|-+|(?:([-*_])(?:[ \t]*\1){2,}))[ \t]*$/;
// Labels match case-insensitively by Unicode case folding: `ẞ` matches
// `ss`. Lower then upper case, as commonmark.js does it.
const label = (l) => l.trim().replace(/\s+/g, ' ').toLowerCase().toUpperCase();
// A label may span lines (`[foo` / `bar]: /url`): its first line, a middle
// line, and the line that closes it with the destination.
const LABEL_OPEN = new RegExp(String.raw`^(?:${CONTAINERS})\[(${LABEL_CHAR}*)$`);
const LABEL_MID = new RegExp(String.raw`^(?: {0,3}>[ \t]?)*[ \t]*(${LABEL_CHAR}*)$`);
const LABEL_TAIL = new RegExp(String.raw`^(?: {0,3}>[ \t]?)*[ \t]*(${LABEL_CHAR}*)\]:[ \t]*${DEF_DEST}([ \t]+${LINK_TITLE})?[ \t]*$`);
// A line that ends a paragraph instead of continuing a label.
const INTERRUPTS = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|`{3,}|~{3,}|[-*+][ \t]|1[.)][ \t]|([-*_])(?:[ \t]*\1){2,}[ \t]*$)/;

// How many block quotes a line opens, counting `>` markers among list
// markers too (`- > x` is one; quoteDepth() reads leading quotes only). A
// definition's title or destination on the next line belongs to it only
// within the same quotes or fewer (a lazy line): one more `>` opens a new
// block quote instead.
const containerQuotes = (l) => (/^(?: {0,3}>[ \t]?| {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+)*/.exec(l)[0].match(/>/g) || []).length;
// The start of a definition line, label and colon.
const DEF_HEAD = new RegExp(String.raw`^(?:${CONTAINERS})${LABEL}:`);
function definitions(lines) {
  const defs = new Map();
  // Continuation lines are read without their quote markers, up to a blank
  // line or a deeper quote and no further. Only a line that could close a
  // title (holding `"`, `'` or `)`) is tried, so a long paragraph stays cheap.
  const strip = (x) => x.replace(/^(?: {0,3}>[ \t]?)*/, '');
  const spanEnd = (i, fits) => {
    let joined = lines[i];
    for (let j = i + 1; j < lines.length; j++) {
      if (strip(lines[j]).trim() === '' || containerQuotes(lines[j]) > containerQuotes(lines[i])) return -1;
      joined += `\n${strip(lines[j])}`;
      if (/["')]/.test(lines[j]) && fits(joined)) return j;
    }
    return -1;
  };
  let titleMayFollow = false;
  let depth = 0;
  // The quotes each line's paragraph is in: a lazy line (fewer `>`, still
  // the same paragraph) keeps the depth of the paragraph it continues.
  const inQuotes = [];
  for (let i = 0, cur = null; i < lines.length; i++) {
    if (lines[i].replace(/^(?: {0,3}>[ \t]?)*/, '').trim() === '') { cur = null; inQuotes.push(0); continue; }
    const d = containerQuotes(lines[i]);
    if (cur === null || d >= cur) cur = d;
    inQuotes.push(cur);
  }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (titleMayFollow && containerQuotes(l) <= depth && DEF_TITLE_LINE.test(l)) {
      defs.set(i, null);
      titleMayFollow = false;
      continue;
    }
    // A title on its own lines, over several of them.
    const titleEnd = titleMayFollow && containerQuotes(l) <= depth ? spanEnd(i, (joined) => DEF_TITLE_LINE.test(joined)) : -1;
    if (titleEnd > i) {
      for (let k = i; k <= titleEnd; k++) defs.set(k, null);
      titleMayFollow = false;
      i = titleEnd;
      continue;
    }
    // A list item opens a new block even right after prose: a bullet, or an
    // ordered item starting at 1 (others cannot interrupt a paragraph).
    const opensItem = /^(?: {0,3}>[ \t]?)* {0,3}(?:[-*+]|1[.)]) {1,4}\S/.test(l);
    // So does anything after a line that always ends its block: an ATX
    // heading or a thematic break. (`===` or `--` is text where no paragraph
    // stands above it, so a setext underline is not counted: missing a
    // definition only counts more.)
    const ended = i > 0 && /^(?: {0,3}>[ \t]?)* {0,3}(?:#{1,6}(?:[ \t].*)?|([-*_])(?:[ \t]*\1){2,}[ \t]*)$/.test(lines[i - 1]);
    // After a definition the paragraph goes on: an ordered item that cannot
    // interrupt one (`2.`) is text there, not a new block.
    const continues = !opensItem && /^(?: {0,3}>[ \t]?)* {0,3}\d{1,9}[.)]/.test(l);
    // A block quote opened on this line interrupts the paragraph before it.
    const opensQuote = i > 0 && containerQuotes(l) > inQuotes[i - 1];
    const blockStart = i === 0 || (defs.has(i - 1) && !continues) || opensItem || opensQuote || ended || /^(?: {0,3}>[ \t]?)*[ \t]*$/.test(lines[i - 1]);
    // A label holds at most 999 characters; a longer one is no label, and
    // the line is ordinary text.
    const m = DEF_LINE.exec(l);
    if (m && blockStart && m[1].length <= 999) {
      defs.set(i, label(m[1]));
      titleMayFollow = !m[2];
      depth = containerQuotes(l);
      continue;
    }
    // A definition whose title runs over the next lines.
    const defEnd = blockStart && DEF_HEAD.test(l) ? spanEnd(i, (joined) => { const mm = DEF_LINE.exec(joined); return Boolean(mm) && mm[1].length <= 999 && Boolean(mm[2]); }) : -1;
    if (defEnd > i) {
      defs.set(i, label(DEF_LINE.exec(lines.slice(i, defEnd + 1).map((x, k) => (k ? strip(x) : x)).join('\n'))[1]));
      for (let k = i + 1; k <= defEnd; k++) defs.set(k, null);
      titleMayFollow = false;
      depth = containerQuotes(l);
      i = defEnd;
      continue;
    }
    const open = DEF_OPEN.exec(l);
    const rest = open && open[1].length <= 999 && blockStart && i + 1 < lines.length && !BLOCK_END.test(lines[i + 1]) && containerQuotes(lines[i + 1]) <= containerQuotes(l)
      // An HTML block start (`<details>`) interrupts the paragraph: it is never
      // the destination, however much it looks like `<url>`.
      && !HTML_INTERRUPT.test(lines[i + 1].replace(/^(?: {0,3}>[ \t]?)*/, '')) ? DEF_REST.exec(lines[i + 1]) : null;
    if (rest) {
      defs.set(i, label(open[1]));
      defs.set(i + 1, null);
      titleMayFollow = !rest[1];
      depth = containerQuotes(l);
      i += 1;
      continue;
    }
    const head = blockStart ? LABEL_OPEN.exec(l) : null;
    if (head) {
      const parts = [head[1]];
      let tail = null;
      let j = i + 1;
      for (; j < lines.length; j++) {
        const ln = lines[j];
        const inner = ln.replace(/^(?: {0,3}>[ \t]?)*/, '');
        if (inner.trim() === '' || containerQuotes(ln) > containerQuotes(l) || INTERRUPTS.test(inner) || HTML_INTERRUPT.test(inner)) break;
        tail = LABEL_TAIL.exec(ln);
        if (tail) break;
        const mid = LABEL_MID.exec(ln);
        if (!mid) break;
        parts.push(mid[1]);
      }
      const whole = tail ? [...parts, tail[1]].join('\n') : '';
      if (tail && whole.length <= 999 && /\S/.test(whole)) {
        for (let k = i + 1; k <= j; k++) defs.set(k, null);
        defs.set(i, label(whole));
        titleMayFollow = !tail[2];
        depth = containerQuotes(l);
        i = j;
        continue;
      }
    }
    titleMayFollow = false;
  }
  return defs;
}

// "Anna (1 question), Bas (2 questions)", in the order they appear.
export function waitingSummary(waiting) {
  const by = new Map();
  for (const w of waiting) by.set(w.who, (by.get(w.who) || 0) + 1);
  return [...by].map(([who, n]) => `${who} (${n} question${n === 1 ? '' : 's'})`).join(', ');
}
export const WAITING_FORM = '- **Waiting on <who>** (since YYYY-MM-DD): <question> Ask: <what to ask>';
const WAITING_LINE = /^\*\*Waiting on ([^*\n]*[^*\s])\*\* \(since (\S+)\):\s+(.+?)\s+Ask:\s+(.+)$/;
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/;
// What ends a wrapped list item besides a blank line: a new item, a heading,
// a quote or a thematic break. Any other line (`#42`, a lone `|` row) is
// lazy continuation text, as Markdown renders it.
const ITEM_END = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]|^ {0,3}(?:#{1,6}(?:[ \t]|$)|>)|^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

// A question the human sent to someone else ("ask Q4: Anna: ..."), as the
// interview writes it in the doc's open questions:
//   - **Waiting on Anna** (since 2026-11-18): <question> Ask: <what to ask>
// Read from the text as it renders (comments and code do not count). A list
// item may wrap, and may be nested: its continuation lines are read with it.
// Anything else that starts with bold "Waiting on" (any case, `__` too, in a
// checkbox, a quote or a plain line) is reported as malformed, so a reader
// (the app) never silently misses a waiting question.
export function parseWaiting(text) {
  const { data, body } = parseFrontmatter(text);
  const lines = visibleText(data ? body : text).split('\n');
  const waiting = [];
  const malformed = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const unquoted = line.replace(/^(?:\s*>)+/, '');
    const item = LIST_ITEM.test(unquoted);
    const unlisted = unquoted.replace(LIST_ITEM, '');
    const isCheckbox = /^\s*\[[ xX]\]\s+/.test(unlisted);
    const content = unlisted.replace(/^\s*\[[ xX]\]\s+/, '').trim();
    if (!/^(?:\*\*|__)[*_]?\s*waiting on/i.test(content)) continue;
    // The exact form: a list item, not quoted, not a checkbox.
    const exact = item && unquoted === line && !isCheckbox;
    let whole = content;
    while (i + 1 < lines.length && lines[i + 1].trim() && !ITEM_END.test(lines[i + 1])) {
      whole += ` ${lines[++i].trim()}`;
    }
    whole = whole.replace(/\s+/g, ' ');
    const m = exact && whole.match(WAITING_LINE);
    if (m && isDate(m[2])) waiting.push({ who: m[1].trim(), question: m[3].trim(), since: m[2], ask: m[4].trim() });
    else malformed.push(whole);
  }
  return { waiting, malformed };
}

// At most three tips on what a doc leaves out, written by the skill that
// drafted it from what is there (the frontend when only the backend is
// described). Advice, never a score: no tip is required to accept, and a
// doc never says how complete it is. In an optional `## Worth adding`
// section, one list item per tip:
//   - **Database design?** I see a Postgres client, but no tables described.
// or the one line `None.` when the skill looked and found no gap worth naming.
export const ADVICE_MAX = 3;
export const ADVICE_FORM = '- **<what is missing>** <why it helps, or a question>';
const ADVICE_HEAD = /^ {0,3}##[ \t]+worth adding[ \t]*#*[ \t]*$/i;
const ADVICE_ITEM = /^[-*+][ \t]+\*\*([^*\n]*[^*\s])\*\*[ \t]+(\S.*)$/;
// A tip is never a score: no percentage and no mark out of 10 or 100, where
// it renders (a link's destination, `%20`, and code are not a score).
export function isScore(text) {
  const shown = textOutsideCodeSpans(dropValidLinkTargets(text));
  return /%|\b\d+\s*\/\s*(?:10|100)\b|\b\d+\s+out\s+of\s+(?:10|100)\b/i.test(shown);
}
export function parseAdvice(text) {
  const { data, body } = parseFrontmatter(text);
  const lines = visibleText(data ? body : text).split('\n');
  // Reference definitions (`[x]: url`) are never shown, so they are no tip
  // and no stray line (Codex review, PR 12).
  const defs = definitions(lines);
  const at = lines.findIndex((l) => ADVICE_HEAD.test(l));
  if (at < 0) return { present: false, none: false, tips: [], malformed: [] };
  const tips = [];
  const malformed = [];
  let none = false;
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^ {0,3}#{1,2}(?:[ \t]|$)/.test(line)) break;
    if (!line.trim() || defs.has(i)) continue;
    let whole = line.trim();
    while (i + 1 < lines.length && lines[i + 1].trim() && !defs.has(i + 1) && !ITEM_END.test(lines[i + 1])) whole += ` ${lines[++i].trim()}`;
    whole = whole.replace(/\s+/g, ' ');
    const m = /^[-*+][ \t]/.test(line) ? ADVICE_ITEM.exec(whole) : null;
    if (m && !isScore(whole)) tips.push({ head: m[1].trim(), body: m[2].trim() });
    else if (/^none\.?$/i.test(whole)) none = true;
    else malformed.push(whole);
  }
  if (none && tips.length) malformed.push('None.');
  // The section says something: a tip, or `None.` (field run 2026-12-20).
  if (!none && !tips.length && !malformed.length) malformed.push('an empty "## Worth adding"');
  // One section: a second one would go unchecked.
  if (lines.slice(at + 1).some((l) => ADVICE_HEAD.test(l))) malformed.push('a second "## Worth adding"');
  return { present: true, none: none && !tips.length, tips, malformed };
}

// requestedDepth is what project.md asks for this doc; documentDepth is what
// the doc says it was written at. The cap follows the doc. A doc written at
// quick depth where thorough is requested needs deepening; it is never
// reported as thorough just because the project setting changed.
export function validateDoc(name, text, requestedDepth = 'quick', checkins = undefined) {
  const spec = DOCS[name];
  const errors = [];
  const warnings = [];
  const rules = new Set();
  const fail = (id, msg) => { rules.add(id); errors.push(msg); };
  const { data, body, duplicates = [], unparsed = [] } = parseFrontmatter(text);

  if (!data) {
    fail('frontmatter', 'missing frontmatter (--- block at the top)');
  } else {
    // One key, one value: a second `status:` would make tools disagree on
    // which one counts.
    if (unparsed.length) fail('frontmatter', `frontmatter lines must be "key: value"; not understood: ${unparsed[0]}`);
    if (duplicates.length) fail('frontmatter', `frontmatter key(s) ${[...new Set(duplicates)].join(', ')} appear more than once`);
    if (data.doc !== name) fail('doc-name', `frontmatter "doc" must be "${name}" (found "${data.doc ?? ''}")`);
    if (!STATUSES.includes(data.status)) fail('status', `frontmatter "status" must be one of ${STATUSES.join('|')}`);
    if (!isDate(data.updated)) fail('updated', 'frontmatter "updated" must be a real date, YYYY-MM-DD');
    if (data.depth !== undefined && !DEPTHS.includes(data.depth)) {
      fail('depth', `frontmatter "depth" must be one of ${DEPTHS.join('|')}`);
    }
    if (data.status === 'accepted' && !isDate(data.accepted)) {
      fail('accepted-date', 'accepted docs need frontmatter "accepted: YYYY-MM-DD" (set only on the human\'s word)');
    }
    if (name === 'project') {
      for (const key of ['quick', 'thorough', 'skip']) {
        const unknown = [...list(data[key])].filter((n) => !LISTABLE.includes(n));
        if (unknown.length) fail('doc-lists', `"${key}:" names unknown doc(s) ${unknown.join(', ')}. Known: ${LISTABLE.join(', ')}`);
      }
      const skipList = list(data.skip);
      for (const n of NEVER_SKIP) if (skipList.has(n)) fail('doc-lists', `"skip:" lists ${n}, which every project needs: the work loop reads it`);
      for (const [doc, needs] of Object.entries(REQUIRES)) {
        if (skipList.has(doc)) continue;
        for (const n of needs) if (skipList.has(n)) fail('doc-lists', `"skip:" lists ${n}, but ${doc} needs it; skip ${doc} too or keep ${n}`);
      }
      const both = [...list(data.quick)].filter((n) => list(data.thorough).has(n));
      if (both.length) fail('doc-lists', `${both.join(', ')} listed under both "quick:" and "thorough:"`);
      if (data.mode !== undefined && !data.mode.includes('{{') && !MODES.includes(data.mode)) {
        fail('mode', `"mode" must be one of ${MODES.join('|')} (found "${data.mode}")`);
      }
      if (data.checkins !== undefined && !CHECKINS.includes(data.checkins)) {
        fail('checkins', `"checkins" must be one of ${CHECKINS.join('|')} (found "${data.checkins}")`);
      }
      // No questions means no thorough docs: thorough needs answers.
      if (data.checkins === 'none') {
        const thorough = LISTABLE.filter((n) => !skipList.has(n) && depthFor(n, data) === 'thorough');
        if (thorough.length) fail('checkins', `"checkins: none" asks nothing, so every doc must be quick; thorough here: ${thorough.join(', ')}`);
      }
    }
    if (name === 'working') {
      for (const [key, allowed] of Object.entries(WORKING_SETTINGS)) {
        const v = data[key];
        // A template placeholder is the placeholder rule's to report.
        if (v === undefined || v.includes('{{')) continue;
        if (!allowed.includes(v)) fail('working-settings', `"${key}" must be one of ${allowed.join('|')} (found "${v}")`);
      }
    }
    // A draft keeps no trace of an earlier acceptance: that acceptance was
    // for another version.
    if (data.status === 'draft' && (data.accepted !== undefined || data['accepted-hash'] !== undefined)) {
      fail('accepted-hash', 'a draft must not keep accepted or accepted-hash: remove them (the acceptance was for an earlier version)');
    }
    if (data.status === 'accepted' && !data['accepted-hash']) {
      warnings.push('accepted without a fingerprint, so a later change cannot be detected: run --accept again to record it');
    }
    if (data.status === 'accepted' && data['accepted-hash'] && data['accepted-hash'] !== acceptedHash(data, body)) {
      fail('accepted-hash', 'changed after it was accepted: set status: draft, remove accepted and accepted-hash, and ask the human to accept again');
    }
  }
  // In project.md, `depth` is the project's setting, not how deep project.md
  // itself was written, so project.md never needs deepening.
  const documentDepth = name !== 'project' && DEPTHS.includes(data?.depth) ? data.depth : null;
  // With `checkins: none` nothing is asked, so no doc can have been written
  // thorough, whatever its own frontmatter claims.
  if (checkins === 'none' && documentDepth === 'thorough') {
    fail('checkins', '"checkins: none" in project.md asks nothing, so this doc must be quick: set depth: quick');
  }
  // A doc that does not say how deep it was written gets the quick cap: a
  // project setting alone never raises a doc's allowance.
  const depth = name === 'project' ? requestedDepth : documentDepth ?? 'quick';
  const needsDeepening = name !== 'project' && requestedDepth === 'thorough' && documentDepth !== 'thorough';

  // Raw HTML blocks hide or show Markdown (a heading inside <pre> is not a
  // heading), so they are refused rather than interpreted.
  // Every CommonMark raw-block opener: a tag, a processing instruction
  // (`<?`), a declaration (`<!DOCTYPE`) or CDATA. Comments are already gone.
  // A block quote or list item does not hide one (`> <div>`, `- <pre>`), and
  // neither does the indentation of a list item's content.
  // Anywhere in a line, not only at its start: inline HTML stays raw, and
  // `intro <details>` ... `</details>` collapses the sections between.
  // A link destination (`[x](<details>)`) is never raw HTML: it is left out.
  // A well-formed reference definition (`[x]: <details>`) is no HTML either.
  const htmlLines = visibleText(body, { hideSpanLines: true }).split('\n');
  const htmlDefs = definitions(htmlLines);
  const html = htmlLines.find((l, i) => !htmlDefs.has(i) && /<\/?[A-Za-z][A-Za-z0-9-]*(?=[\s/>]|$)|<\?|<![A-Za-z]|<!\[CDATA\[/.test(dropValidLinkTargets(textOutsideCodeSpans(l))));
  if (html !== undefined) fail('html', `raw HTML is not allowed (found: ${html.trim().slice(0, 40)}); use Markdown`);

  const found = headings(body);
  // `## **Goals**` and `## `Goals`` render as Goals: inline markup is
  // read through when matching a required section, but only paired markup
  // that forms emphasis or code (`_` not inside a word). A lone or unpaired
  // marker, and `~` (CommonMark has no strikethrough), is text.
  // A link shows its text only when it is one: a well-formed inline
  // destination, or a reference whose label is defined.
  const defined = definitions(visibleText(body).split('\n'));
  const labels = new Set([...defined.values()].filter(Boolean));
  // `## Wh&#121;` renders as Why: references are decoded last, as text.
  // `don\'t` renders as don't, and an escaped marker (`\*`) stays literal:
  // escapes are set aside first and put back as the bare character.
  const ESC = 0xe000;
  const CODE = 0xe100;
  // A label is matched as written, its escapes included.
  const raw = (l) => l.replace(/[-]/g, (c) => `\\${String.fromCharCode(c.charCodeAt(0) - ESC)}`);
  const plain = (h) => {
    // Code spans first: their content is literal (no escapes, emphasis or
    // links inside), so it is set aside whole and put back last. An opener
    // after a backslash is no opener.
    const code = [];
    let t = h.replace(/(?<![`\\])(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g, (m, ticks, c) => {
      code.push(/^ [\s\S]* $/.test(c) && /[^ ]/.test(c) ? c.slice(1, -1) : c);
      return String.fromCharCode(CODE + code.length - 1);
    });
    // A resolved link or image shows its text; an image (`## ![Why](x)`)
    // loses its `!` too, as its alt text is what renders. Marked first, so
    // only a `!` right before a resolved one goes (an escaped `\!` is text).
    // The marks are two characters the heading itself does not hold, so a
    // literal private-use character is never taken for one and dropped.
    let open = 0xe200;
    while (t.includes(String.fromCharCode(open)) || t.includes(String.fromCharCode(open + 1))) open += 2;
    const [O, C] = [String.fromCharCode(open), String.fromCharCode(open + 1)];
    t = t.replace(/\\([!-/:-@[-`{-~])/g, (m, c) => String.fromCharCode(ESC + c.charCodeAt(0)))
      .replace(new RegExp(INLINE_LINK, 'g'), `${O}$1${C}`)
      .replace(/\[([^\[\]\n]*)\]\[([^\[\]\n]*)\]/g, (m, x, l) => (labels.has(label(raw(l || x))) ? `${O}${x}${C}` : m))
      .replace(/\[([^\[\]\n]+)\](?!\[)/g, (m, x) => (labels.has(label(raw(x))) ? `${O}${x}${C}` : m));
    // Again around what was just resolved, until nothing changes, as the
    // placeholder check does: an image may hold links and images
    // (`## ![[Why](u)](v)` reads Why), a link may hold images, never a link.
    const holdsLink = (x) => new RegExp(`(?:^|[^!])${O}`).test(x);
    for (let prev = null; prev !== t;) {
      prev = t;
      t = t.replace(new RegExp(INLINE_LINK, 'g'), (m, x, ...rest) => {
        if (typeof rest[rest.length - 1] === 'object') rest.pop();
        const whole = rest.pop();
        const at = rest.pop();
        const image = at > 0 && whole[at - 1] === '!';
        return (image || !holdsLink(x)) && x.includes(O) ? `${O}${x}${C}` : m;
      }).replace(/(!?)\[([^\[\]\n]*)\]\[([^\[\]\n]+)\]/g, (m, bang, x, l) => ((bang || !holdsLink(x)) && x.includes(O) && labels.has(label(raw(l))) ? `${bang}${O}${x}${C}` : m));
    }
    t = t
      .replace(new RegExp(`!(?=${O})`, 'g'), '')
      .split(O).join('').split(C).join('')
      .replace(/(\*+)(?![\s*])([^*]+?)(?<![\s*])\1/g, '$2')
      .replace(/(?<![\p{L}\p{N}_])(_+)(?![\s_])([^_]+?)(?<![\s_])\1(?![\p{L}\p{N}_])/gu, '$2');
    return decodeReferences(t)
      .replace(/[-]/g, (c) => String.fromCharCode(c.charCodeAt(0) - ESC))
      .replace(/[-]/g, (c) => code[c.charCodeAt(0) - CODE] ?? c)
      .trim();
  };
  // The reading above uses private-use characters as markers, so a heading
  // that already holds one is matched only as written: a literal marker
  // must never decode into text the heading does not show.
  const missing = spec.sections.filter((s) => !found.some((h) => h.toLowerCase() === s.toLowerCase() || (!/[\ue000-\uf8ff]/.test(h) && plain(h).toLowerCase() === s.toLowerCase())));
  for (const s of missing) fail('sections', `missing section "## ${s}"`);

  const words = wordCount(body);
  const cap = spec.maxWords[depth];
  if (words > cap) {
    fail('cap', `${words} words, ${depth} cap is ${cap}. Cut, or move the why to dybs/log.md or context/decisions/`);
  } else if (words > cap * 0.9) {
    warnings.push(`${words} words, close to the ${depth} cap of ${cap}`);
  }

  // Inline formatting can split a placeholder that still reads whole
  // (`T**O**DO`, `[TO](x)DO`), so it is also checked with emphasis, code
  // and link markup removed. That can only find more, never fewer.
  // Only what renders is scanned: definition lines (and their titles) go
  // here, link destinations and titles below, so a TODO in a URL is not
  // a placeholder. Labels are matched as written (`[f&#111;o]` is not
  // `[foo]`), and character references are decoded only at the end, as
  // text. Code that is not kept leaves an empty line, so the lines of both
  // readings line up.
  const kept = visibleText(body, { keepCode: true }).split('\n');
  const bare = visibleText(body).split('\n');
  const aligned = kept.length === bare.length;
  // Code spans and code blocks are literal: set aside whole (a private
  // character each) and put back last, so no link or emphasis rule reads
  // into them (`T[O](x)DO` in a code block shows no TODO). A block line is
  // one that only the reading with code kept has.
  const codes = [];
  const aside = (c) => { codes.push(c); return String.fromCharCode(0xe100 + codes.length - 1); };
  const rendered = (aligned ? kept.map((l, i) => (defined.has(i) ? '' : bare[i] === '' && l !== '' ? aside(l) : l)) : kept).join('\n');
  // Backslash escapes of punctuation (`\{\{x\}\}`) render as the bare character.
  // An escaped marker (`T\*O\*DO`) is text, not formatting: escapes are set
  // aside before the markup is removed and come back as the bare character.
  // Only a well-formed link loses its destination: `T[O](bad destination)DO`
  // is no link, and shows no TODO.
  // A full or collapsed reference link with a defined label shows its text
  // only: `T[O][r]DO` reads TODO.
  // Only brackets of a link that resolves go (marked here, dropped below):
  // `T[O]DO` with no destination and no defined label shows its brackets.
  const LINK = (t) => `\ue0f0${t}\ue0f1`;
  // Whether resolved text holds a link (an opening marker not after `!`).
  const holdsLink = (t) => /(?:^|[^!])\ue0f0/.test(t);
  // Code spans first: their content is literal (no links, escapes or
  // emphasis inside), so it is set aside whole and put back last. A span
  // turns its line endings into spaces, then loses one space on each side
  // when both are there and it is not all spaces (`` ` O ` `` shows `O`).
  let linked = rendered
    .replace(/(?<![`\\])(`+)(?!`)((?:[^\n]|\n(?![ \t>]*(?:\n|$)))*?[^`])\1(?!`)/g, (m, ticks, raw) => {
      const c = raw.replace(/\n/g, ' ');
      return aside(/^ [\s\S]* $/.test(c) && /[^ ]/.test(c) ? c.slice(1, -1) : c);
    })
    .replace(new RegExp(INLINE_LINK, 'g'), (m, t) => LINK(t))
    .replace(/(?<!\\)(!?)(\[(?:[^\[\]\\\n]|\\.)*\])\[((?:[^\[\]\\\n]|\\.)*)\]/g, (m, bang, t, l) => ((bang || !holdsLink(t)) && labels.has(label(l || t.slice(1, -1))) ? `${bang}${LINK(t.slice(1, -1))}` : m))
    .replace(/(?<!\\)\[((?:[^\[\]\\\n]|\\.)+)\](?!\[(?:[^\[\]\\\n]|\\.)*\])/g, (m, x) => (!holdsLink(x) && labels.has(label(x)) ? LINK(x) : m));
  // Resolved again, around what was just resolved, until nothing changes:
  // an image may hold links and images (`T![[O](u)](v)DO` reads TODO), a
  // link may hold images (`T[![O](u)](v)DO` too) but never another link
  // (`T[[O](u)][r]DO` shows its brackets).
  for (let prev = null; prev !== linked;) {
    prev = linked;
    linked = linked
      .replace(new RegExp(INLINE_LINK, 'g'), (m, t, ...rest) => {
        if (typeof rest[rest.length - 1] === 'object') rest.pop();
        const whole = rest.pop();
        const at = rest.pop();
        const image = at > 0 && whole[at - 1] === '!' && (at < 2 || whole[at - 2] !== '\\');
        return (image || !holdsLink(t)) && /\ue0f0/.test(t) ? LINK(t) : m;
      })
      .replace(/(?<!\\)(!?)(\[(?:[^\[\]\\\n]|\\.)*\])\[((?:[^\[\]\\\n]|\\.)+)\]/g, (m, bang, t, l) => ((bang || !holdsLink(t)) && /\ue0f0/.test(t) && labels.has(label(l)) ? `${bang}${LINK(t.slice(1, -1))}` : m));
  }
  const flatMarked = linked
    // An image shows its description as text (`T![O](x)DO` reads TODO): the
    // `!` of a resolved image goes with its brackets.
    .replace(/(?<!\\)!(?=\ue0f0)/g, '')
    .replace(/\\([!-/:-@[-`{-~])/g, (m, c) => String.fromCharCode(0xe000 + c.charCodeAt(0)))
    // Only markup that renders as such is read through: paired `*`
    // emphasis, and `_` emphasis at word boundaries (`T_O_DO` stays as
    // written). Resolved link brackets go; `~` is text in CommonMark.
    .replace(/(\*+)(?![\s*])([^*]+?)(?<![\s*])\1/g, '$2')
    .replace(/(?<![\p{L}\p{N}_])(_+)(?![\s_])([^_]+?)(?<![\s_])\1(?![\p{L}\p{N}_])/gu, '$2')
    .replace(/[\ue0f0\ue0f1]/g, '');
  // References decode while escapes are still set aside (`\&amp;` stays).
  const unescape = (t) => decodeReferences(t).replace(/[\ue000-\ue07f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xe000))
    .replace(/[\ue100-\uf8ff]/g, (c) => codes[c.charCodeAt(0) - 0xe100] ?? c);
  const flat = unescape(flatMarked);
  // Delimiter runs that overlap (`*T**O***DO` is emphasis around strong
  // emphasis) are not paired above; with every unescaped `*` gone, such a
  // placeholder still shows. A literal `*` inside a placeholder word is
  // all this could misread, which no doc writes.
  const loose = unescape(flatMarked.replace(/\*+/g, ''));
  // A URL shown as text (an autolink, or a bare `scheme://` address) may
  // hold TODO or TBD as part of the address, as a link destination may:
  // only a `{{...}}` in it still counts, since no real address holds one.
  const URL_TEXT = /<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*>|[A-Za-z][A-Za-z0-9+.-]{1,31}:\/\/[^\s<>]*/g;
  const scan = (t) => PLACEHOLDER.test(t.replace(URL_TEXT, (u) => (/\{\{[^}]*\}\}/.test(u) ? u : ' ')));
  // A frontmatter value that is a URL is a destination, like a link's: the
  // same rule holds (TODO in its path is fine, a `{{...}}` is not).
  const frontmatterValues = Object.values(data || {})
    .map((v) => (/^[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*$/.test(v) && !/\{\{[^}]*\}\}/.test(v) ? '' : v)).join('\n');
  if (scan(flat) || scan(loose) || PLACEHOLDER.test(decodeReferences(frontmatterValues))) {
    const msg = 'unfilled placeholder ({{...}}, TODO or TBD)';
    if (data?.status === 'accepted') fail('placeholder', msg);
    else warnings.push(msg);
  }

  // A question waiting on someone is not answered yet, so the doc is not
  // done: it is completed in the flow, never accepted around it.
  const { waiting, malformed } = parseWaiting(text);
  for (const w of malformed) fail('waiting', `a waiting question must read exactly "${WAITING_FORM}", with a real date (found: ${w.slice(0, 60)})`);
  if (data?.status === 'accepted' && waiting.length) {
    fail('waiting', `not accepted while a question waits on someone: ${waitingSummary(waiting)}. Set status: draft and remove accepted and accepted-hash; accept once they answered`);
  }

  // Tips are advice: at most three, each in the one form, never a score.
  const advice = parseAdvice(text);
  for (const a of advice.malformed) fail('advice', `a tip under "## Worth adding" reads "${ADVICE_FORM}", with no percentage or score, or the section is the one line "None." (found: ${a.slice(0, 60)})`);
  if (advice.tips.length > ADVICE_MAX) fail('advice', `at most ${ADVICE_MAX} tips under "## Worth adding" (found ${advice.tips.length}): keep the ones that matter most`);

  return {
    name, file: spec.file, status: data?.status ?? null,
    requestedDepth, documentDepth, needsDeepening,
    waiting,
    advice: advice.tips,
    // Accepted through --accept: a later edit is detectable (and then fails).
    fingerprinted: data?.status === 'accepted' && !!data['accepted-hash'],
    words, errors, warnings, rules: [...rules],
  };
}

// The method rules must be a readable file: a folder (or anything else) at
// that name is present but holds no rules for the skills to follow. One
// home for the check, used by validation and by acceptance alike.
function readmeProblem(root, snapshot = {}) {
  const readme = join(root, 'dybs', 'README.md');
  if (!existsSync(readme)) return 'missing dybs/README.md (the method rules). Run dybs-start to restore it.';
  if (!statSync(readme).isFile()) return 'dybs/README.md is not a file, so the method rules cannot be read. Move it aside and run dybs-start to restore it.';
  // Never read through a link on the way (`dybs/` itself included): asked
  // before the read and again after it, as for the docs.
  const linked = () => {
    const unsafe = unsafePath(root, 'dybs/README.md');
    return unsafe ? `${unsafe}: keep dybs/ and its method rules as real files, then run dybs-start to restore them` : null;
  };
  const before = linked();
  if (before) return before;
  // A file the skills cannot read is as good as missing.
  // The bytes read here, between the two link checks, are the snapshot
  // acceptance keeps: never a second read outside them.
  try { snapshot.text = readRegular(readme, root); if (snapshot.text === null) return 'dybs/README.md is not a file, so the method rules cannot be read. Move it aside and run dybs-start to restore it.'; } catch (e) {
    if (e.code === 'EUNSAFE') return `${e.message}: keep dybs/ and its method rules as real files, then run dybs-start to restore them`;
    if (e.code === 'ECHANGED') return e.message;
    return `dybs/README.md cannot be read (${e.code || e.message}), so the method rules are unavailable. Fix its permissions.`;
  }
  return linked();
}

// Reads a file only if it is a regular file. Opened without blocking, so a
// FIFO or a device at a doc's name never hangs the check, and judged on the
// open descriptor, not on a separate look at the name. Never through a
// link at its own name (O_NOFOLLOW), and only while the opened file is what
// the name itself is (same device and inode, not a link). null otherwise.
// With `root`, the folders on the way are asked again between the open and
// the read: O_NOFOLLOW guards only the name, so a folder swapped for a link
// for the whole call would otherwise have its outside file read in full
// (however large) before the check after the read refuses it.
// With `out`, `out.sha256` is the hash of the very bytes the text came from,
// so a saved verdict is never paired with bytes it did not see.
function readRegular(p, root, out) {
  let fd;
  try { fd = fsOps.open(p); } catch (e) {
    if (e.code === 'ELOOP' || e.code === 'EMLINK') return null;
    throw e;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) return null;
    const own = lstatSync(p);
    if (own.isSymbolicLink() || own.dev !== st.dev || own.ino !== st.ino) return null;
    if (root !== undefined) {
      const unsafe = unsafePath(root, relative(root, p).split(sep).join('/'));
      if (unsafe) throw Object.assign(new Error(unsafe), { code: 'EUNSAFE' });
    }
    validateHooks.beforeBytes?.(p);
    const bytes = readFileSync(fd);
    const text = bytes.toString('utf8');
    // A save that replaced the file while it was read leaves these bytes
    // describing a file the name no longer holds: never pass on them.
    let now = null;
    try { now = lstatSync(p); } catch {}
    if (!now || now.isSymbolicLink() || now.dev !== st.dev || now.ino !== st.ino) {
      throw Object.assign(new Error(`${p} changed while it was read; run the check again`), { code: 'ECHANGED' });
    }
    if (out) out.sha256 = createHash('sha256').update(bytes).digest('hex');
    return text;
  } finally { closeSync(fd); }
}
// The same for a doc that was already checked to be a regular file: one
// swapped since is an error, never a read that can hang.
function readDoc(p, root) {
  const t = readRegular(p, root);
  if (t === null) throw new Error(`${p} is not a regular file`);
  return t;
}

// Whether a path is there: only ENOENT and ENOTDIR mean "missing". Any
// other failure (a folder that cannot be searched, an I/O error) is
// returned as its code, so an unreadable tree is never a passing "missing".
function lookup(p) {
  try { statSync(p); return 'present'; } catch (e) {
    return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? 'missing' : (e.code || e.message);
  }
}

// Test seams: right after project.md is read for its settings, right
// before each doc is read, and (in --accept) right after the method rules
// were read under their link checks.
export const validateHooks = { afterSettings: null, beforeRead: null, afterReadme: null, beforeBytes: null };

export function validateProject(root, only) {
  const dir = join(root, 'dybs');
  const results = [];
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    return { ok: false, complete: false, accepted: false, fatal: `no dybs/ folder in ${root}. Run the dybs-start skill first.`, results };
  }
  const readme = readmeProblem(root);
  if (readme) results.push({ name: 'readme', file: 'README.md', status: null, words: 0, errors: [readme], warnings: [] });

  const projectPath = join(dir, DOCS.project.file);
  // A linked project.md is never opened: the loop below reports it.
  let projectText = null;
  // A project.md replaced while it was read gives no settings to trust.
  let projectChanged = null;
  const projectRead = {};
  try { projectText = lookup(projectPath) === 'present' && !unsafePath(root, `dybs/${DOCS.project.file}`) ? readRegular(projectPath, root, projectRead) : null; } catch (e) {
    if (e.code === 'ECHANGED') projectChanged = e.message;
    else if (e.code !== 'EUNSAFE') throw e;
  }
  const projectData = projectText === null ? null : parseFrontmatter(projectText).data;
  validateHooks.afterSettings?.();
  const skip = skipped(projectData);

  for (const name of ORDER) {
    // project.md holds the settings every doc is checked against, so it is
    // validated with any single doc too.
    // So are the docs it cannot be written without: `--doc ui` must not pass
    // a doc that `--accept ui` would then refuse for a missing ux.md.
    const required = only && requiredBy(only).includes(name);
    if (only && name !== only && name !== 'project' && !required) continue;
    const spec = DOCS[name];
    const path = join(dir, spec.file);
    // project.md holds the settings, so it can never skip itself.
    if (skip.has(name) && name !== 'project') {
      // A doc asked for by name is never reported as passing unchecked.
      const errors = only === name ? [`${spec.file} is under skip: in project.md, so it is not validated; remove it from skip: to check it`] : [];
      results.push({ name, file: spec.file, status: 'skipped', words: 0, errors, warnings: [] });
      continue;
    }
    const where = lookup(path);
    if (where !== 'present' && where !== 'missing') {
      results.push({ name, file: spec.file, status: null, words: 0, errors: [`${spec.file} cannot be reached (${where}): fix the permissions of dybs/ and its folders`], warnings: [] });
      continue;
    }
    if (where === 'missing') {
      // A doc asked for by name must exist: `--doc` passing is the check
      // before a check-in, and "it is not there" is not a pass.
      const errors = only && (only === name || name === 'project') ? [`${spec.file} does not exist yet`]
        : required ? [`${spec.file} does not exist yet: ${only} cannot be written without it`] : [];
      results.push({ name, file: spec.file, status: 'missing', words: 0, errors, warnings: [] });
      continue;
    }
    // Judged by the rules --accept uses: a doc reached through a link (at
    // its name or a folder on the way) never passes, or --doc would pass a
    // doc that cannot be accepted.
    const unsafe = unsafePath(root, `dybs/${spec.file}`);
    if (unsafe) {
      results.push({ name, file: spec.file, status: null, words: 0, errors: [`${unsafe}: keep the docs as real files in dybs/`], warnings: [] });
      continue;
    }
    // project.md is validated from the very bytes its settings came from:
    // a save in between would otherwise mix two versions in one result.
    if (!(name === 'project' && projectText !== null)) validateHooks.beforeRead?.(path);
    let text;
    let swapped = null;
    const read = name === 'project' && projectText !== null ? projectRead : {};
    try {
      if (name === 'project' && projectChanged) throw Object.assign(new Error(projectChanged), { code: 'ECHANGED' });
      text = name === 'project' && projectText !== null ? projectText : readRegular(path, root, read);
    } catch (e) {
      if (e.code === 'ECHANGED') {
        results.push({ name, file: spec.file, status: null, words: 0, errors: [e.message], warnings: [] });
        continue;
      }
      if (e.code !== 'EUNSAFE') throw e;
      text = null;
      swapped = e.message;
    }
    // The name itself is read without following a link; a folder on the way
    // swapped for one around the read is caught by asking again after it.
    swapped = swapped || (text !== null && unsafePath(root, `dybs/${spec.file}`));
    if (swapped) {
      results.push({ name, file: spec.file, status: null, words: 0, errors: [`${swapped}: keep the docs as real files in dybs/`], warnings: [] });
      continue;
    }
    if (text === null) {
      results.push({ name, file: spec.file, status: null, words: 0, errors: [`${spec.file} is not a regular file, so it cannot be read`], warnings: [] });
      continue;
    }
    // The hash of the bytes this verdict is about, for --save.
    results.push({ ...validateDoc(name, text, depthFor(name, projectData), projectData?.checkins), sha256: read.sha256 || null });
  }
  // ok: no rule is broken (missing and draft docs are allowed).
  // complete: every doc that is not skipped exists and is ok.
  // atRequestedDepth: no doc still needs deepening.
  // accepted: complete, and the human accepted every doc.
  // None of these says the interview was good; only a human can judge that.
  const ok = results.every((r) => r.errors.length === 0);
  const docs = results.filter((r) => r.status !== 'skipped' && r.name !== 'readme');
  const complete = ok && !only && docs.every((r) => r.status !== 'missing');
  const atRequestedDepth = docs.every((r) => !r.needsDeepening);
  const accepted = complete && docs.every((r) => r.status === 'accepted');
  const deepen = docs.filter((r) => r.needsDeepening && r.status !== 'missing').map((r) => r.name);
  const checkins = CHECKINS.includes(projectData?.checkins) ? projectData.checkins : 'each-doc';
  // `kickoff: parked` means the human parked the kickoff before choosing a
  // route: nothing is routed until they choose (dybs-start, step 3).
  const parked = projectData?.kickoff === 'parked';
  // The question round is checked with the whole project, never with one
  // doc: it is not a doc, and a round in progress must not block --doc.
  const round = only ? null : checkRoundFile(root);
  const out = { ok: ok && !round?.errors.length, complete, atRequestedDepth, accepted, deepen, checkins, parked, results };
  if (round) out.round = round;
  return out;
}

/** The question round a skill is asking, for the Dybs app (decision 0012). */
export const ROUND_FILE = 'dybs/.round.json';
export const ROUND_STATUSES = ['open', 'answered'];
export const ROUND_NEXT = ['round', 'summary'];
export const ROUND_MAX_QUESTIONS = 7;
// Where a statement came from, as the skills tag it: *(heard)*,
// *(read: source)*, *(researched: link)*, *(interview N)*, *(assumption)*.
// The one list of them; a test keeps dybs-discover's text in step.
export const SOURCE_TAGS = ['heard', 'read', 'researched', 'interview', 'assumption'];

function checkRoundFile(root) {
  const p = join(root, ROUND_FILE);
  if (lookup(p) === 'missing') return { file: ROUND_FILE, present: false, errors: [] };
  const done = (errors) => ({ file: ROUND_FILE, present: true, errors });
  // Read by the rules the docs are read by: a real file in dybs/, never
  // through a link.
  const unsafe = unsafePath(root, ROUND_FILE);
  if (unsafe) return done([`${unsafe}: keep ${ROUND_FILE} a real file in dybs/`]);
  let text;
  try { text = readRegular(p, root); } catch (e) {
    return done([e.code === 'EUNSAFE' ? `${e.message}: keep ${ROUND_FILE} a real file in dybs/` : `${ROUND_FILE} cannot be read (${e.code || e.message})`]);
  }
  if (text === null) return done([`${ROUND_FILE} is not a regular file, so it cannot be read`]);
  let data;
  try { data = JSON.parse(text); } catch (e) {
    // The parser quotes the input it choked on: never pass the file's control
    // characters on to the terminal of whoever runs this.
    const why = e.message.replace(/[\u0000-\u001f\u007f-\u009f]/g, '?');
    return done([`${ROUND_FILE} is not valid JSON (${why}); write the whole round again`]);
  }
  return done(validateRound(data));
}

/** The rule violations of one parsed round, as messages naming the field. */
export function validateRound(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['the round must be one JSON object'];
  const errors = [];
  if (!('version' in data)) errors.push('version is missing; it must be 1');
  else if (data.version !== 1) errors.push(`version must be 1, got ${JSON.stringify(data.version)}`);
  const text = (v) => typeof v === 'string' && v.trim() !== '';
  const need = (obj, f, where = '') => { if (!text(obj?.[f])) errors.push(`${where}${f} is missing; it must be a non-empty text`); };
  for (const f of ['id', 'stage', 'doc', 'title']) need(data, f);
  if (!Number.isInteger(data.round) || data.round < 1) errors.push(`round must be a whole number from 1, got ${'round' in data ? JSON.stringify(data.round) : 'nothing'}`);
  if ('asker' in data && !text(data.asker)) errors.push('asker must be a non-empty text when given');
  if ('intro' in data && !text(data.intro)) errors.push('intro must be a non-empty text when given');
  if ('skeptic' in data) {
    if (!data.skeptic || typeof data.skeptic !== 'object' || Array.isArray(data.skeptic)) errors.push('skeptic must be an object with name and remark when given');
    else for (const f of ['name', 'remark']) need(data.skeptic, f, 'skeptic.');
  }
  if (!Array.isArray(data.questions)) errors.push(`questions is missing; it must be a list of 1 to ${ROUND_MAX_QUESTIONS} questions`);
  else if (data.questions.length === 0) errors.push('questions is empty; a round asks at least one question');
  else if (data.questions.length > ROUND_MAX_QUESTIONS) errors.push(`questions has ${data.questions.length} questions; a round asks at most ${ROUND_MAX_QUESTIONS}`);
  else {
    const k = data.questions.length;
    const seen = new Set();
    data.questions.forEach((q, i) => {
      const n = q?.n;
      const order = `number the questions 1 to ${k} in order`;
      if (seen.has(n)) errors.push(`Q${i + 1}: n is ${JSON.stringify(n)} more than once; ${order}`);
      else if (n !== i + 1) errors.push(`Q${i + 1}: n must be ${i + 1}, got ${n === undefined ? 'nothing' : JSON.stringify(n)}; ${order}`);
      seen.add(n);
      for (const f of ['title', 'question', 'recommended', 'why']) need(q, f, `Q${i + 1}: `);
    });
  }
  if ('settled' in data) {
    if (!Array.isArray(data.settled)) errors.push('settled must be a list when given');
    else data.settled.forEach((s, i) => {
      need(s, 'text', `settled ${i + 1}: `);
      const use = `use ${SOURCE_TAGS.slice(0, -1).join(', ')} or ${SOURCE_TAGS.at(-1)}`;
      if (s?.tag === undefined) errors.push(`settled ${i + 1}: tag is missing; ${use}`);
      else if (!SOURCE_TAGS.includes(s.tag)) errors.push(`settled ${i + 1}: tag ${JSON.stringify(s.tag)} is not a source tag; ${use}`);
    });
  }
  const got = (f) => (f in data ? JSON.stringify(data[f]) : 'nothing');
  if (!ROUND_STATUSES.includes(data.status)) errors.push(`status must be ${ROUND_STATUSES.join(' or ')}, got ${got('status')}`);
  if (!ROUND_NEXT.includes(data.next)) errors.push(`next must be ${ROUND_NEXT.join(' or ')}, got ${got('next')}`);
  return errors;
}

/**
 * The file a saved validation lives in, relative to the project root. Apps (the
 * Dybs app) read it instead of running this script, because a project's own
 * scripts must not run just because the project was opened.
 */
export const VALIDATION_FILE = 'dybs/.validation.json';
const VALIDATION_NAME = '.validation.json';

// Test seams for the save: after dybs/ was opened and before the process
// enters it, before the temporary file is created, before it is written and
// before it is renamed into place.
export const saveHooks = { afterOpenDir: null, beforeCreate: null, beforeWrite: null, beforeRename: null };

/** sha256 of this script, so a reader can tell which validator wrote a report. */
function validatorSha256() {
  try { return createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex'); } catch { return null; }
}

/** The next step for the whole project, as both the save and --json give it. */
function printRefresh(refreshed) {
  if (refreshed.saved) console.log(`Updated ${refreshed.saved}.`);
  if (refreshed.saveError) console.log(`warn: ${VALIDATION_FILE} was not updated (${refreshed.saveError}); run the validator with --save`);
}

export function projectNext(report) {
  if (report.parked) return 'kickoff';
  const next = nextStep(report.results, report.checkins);
  if (next) return next;
  return report.accepted && report.atRequestedDepth ? null : 'check';
}

/**
 * Write the result of a whole-project validation to dybs/.validation.json,
 * with the sha256 of every doc as it was validated, so a reader can tell
 * which verdicts still hold (the bytes still match) and which are stale.
 *
 * Every verdict also depends on project.md (depth, check-ins) and on the
 * validator itself: `basis` records both, and a reader treats the whole
 * report as stale when either differs.
 *
 * The write happens INSIDE dybs/: the folder is opened without following a
 * link, the process enters it, and that it entered the very folder it opened
 * is checked by device and inode. From then on every name is relative to
 * that folder, so swapping dybs/ for a link to somewhere else changes
 * nothing about where the file lands. A fresh temporary file is renamed into
 * place, and removed again whenever the write or the rename fails.
 * @returns {string} the path written, relative to the project root
 */
export function saveValidationReport(root, report, next) {
  const dir = join(root, 'dybs');
  let dirId;
  let dirFd = null;
  try {
    const st = lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('dybs/ is not a plain folder; the report was not saved');
  } catch (err) {
    if (err.code) throw new Error('no dybs/ folder to save the report in');
    throw err;
  }
  try {
    dirFd = openSync(dir, fsConstants.O_RDONLY | (fsConstants.O_DIRECTORY || 0) | (fsConstants.O_NOFOLLOW || 0));
    const st = fstatSync(dirFd);
    if (!st.isDirectory()) throw new Error('dybs/ is not a plain folder; the report was not saved');
    dirId = { dev: st.dev, ino: st.ino };
  } catch (err) {
    if (dirFd !== null) closeSync(dirFd);
    dirFd = null;
    // A folder cannot be opened on Windows: there the identity comes from the
    // check above, taken again right here.
    if (process.platform !== 'win32' || !err.code) throw err.code ? new Error(`dybs/ could not be opened (${err.code}); the report was not saved`) : err;
    const st = lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('dybs/ is not a plain folder; the report was not saved');
    dirId = { dev: st.dev, ino: st.ino };
  }
  const docs = report.results.map((r) => ({
    name: r.name,
    file: `dybs/${r.file}`,
    status: r.status,
    valid: r.errors.length === 0,
    errors: r.errors.length,
    warnings: r.warnings.length,
    needsDeepening: !!r.needsDeepening,
    // Questions the human sent to someone else, still unanswered: the app
    // shows "Waiting for an answer from Anna (1 question)".
    waiting: r.waiting || [],
    // Accepted through --accept and unchanged since: the fingerprint it
    // recorded still matches. This is not proof that a person accepted it
    // (anyone can write a fingerprint), and a hand-written acceptance has
    // none (method rule accepted-hash: "accepted but not verified").
    acceptedUnchanged: r.status === 'accepted' && r.errors.length === 0 && !!r.fingerprinted,
    // Never a second read: a doc edited after it was validated would get
    // the new bytes' hash next to the old verdict (Codex review, PR 11).
    sha256: r.status === 'missing' ? null : (r.sha256 || null),
  }));
  const project = docs.find((d) => d.name === 'project');
  const body = {
    kind: 'dybs-validation',
    schema: 1,
    generatedAt: new Date().toISOString(),
    basis: { 'dybs/project.md': project ? project.sha256 : null, validator: validatorSha256() },
    // About the docs only: the round file changes between runs, so a saved
    // verdict on it would be stale at once; the app checks it itself.
    ok: docs.every((d) => d.valid),
    complete: report.complete,
    accepted: report.accepted,
    atRequestedDepth: report.atRequestedDepth,
    next: next || null,
    docs,
  };
  const back = process.cwd();
  try {
    saveHooks.afterOpenDir?.(dir);
    process.chdir(dir);
    const here = statSync('.');
    if (here.dev !== dirId.dev || here.ino !== dirId.ino) throw new Error('dybs/ changed while the report was being saved; nothing was saved, run it again');
    try {
      const t = lstatSync(VALIDATION_NAME);
      if (!t.isFile()) throw new Error(`${VALIDATION_FILE} exists and is not a regular file; the report was not saved`);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    saveHooks.beforeCreate?.(dir);
    const tmp = `.validation.${randomUUID()}.tmp`;
    const fd = openSync(tmp, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW || 0), 0o644);
    try {
      try {
        saveHooks.beforeWrite?.(dir);
        writeFileSync(fd, JSON.stringify(body, null, 2) + '\n');
      } finally {
        closeSync(fd);
      }
      saveHooks.beforeRename?.(dir);
      renameSync(tmp, VALIDATION_NAME);
    } catch (err) {
      try { rmSync(tmp); } catch { /* best effort */ }
      throw err;
    }
  } finally {
    process.chdir(back);
    if (dirFd !== null) closeSync(dirFd);
  }
  return VALIDATION_FILE;
}

/**
 * Refresh an existing saved report after --accept or --set changed a doc, so
 * the doc just accepted is not shown as stale. Creates nothing when there is
 * no saved report yet. Returns {saved} or {saveError} or {}.
 */
export function refreshSavedReport(root) {
  try {
    if (!lstatSync(join(root, VALIDATION_FILE)).isFile()) return {};
  } catch { return {}; }
  try {
    const report = validateProject(root);
    if (report.fatal) return { saveError: report.fatal };
    return { saved: saveValidationReport(root, report, projectNext(report)) };
  } catch (err) {
    return { saveError: err.message };
  }
}

// With `checkins: end` or `none` a draft waits for the review point the
// human chose, so it does not stop the route. With `none` nothing is asked,
// so a doc that needs deepening waits too; the final report lists it.
export function nextStep(results, checkins = 'each-doc') {
  const draftsWait = checkins === 'end' || checkins === 'none';
  const deepeningWaits = checkins === 'none';
  // A missing dybs/README.md is repaired by dybs-start, not by a doc skill.
  if (results.some((r) => r.name === 'readme' && r.errors.length)) return 'dybs-start';
  const pending = results.find((r) => r.status === 'missing' || r.errors.length
    || (r.needsDeepening && !deepeningWaits)
    || (r.status === 'draft' && !draftsWait));
  // project.md has no skill of its own: dybs-start writes, repairs and
  // checks in on it.
  if (pending?.name === 'project') return 'dybs-start';
  return pending ? pending.name : null;
}

// Sets frontmatter keys in place (null removes a key), leaving every other
// line as it was.
export function setFrontmatter(text, updates) {
  // The opener the parser accepts (trailing blanks allowed): it is kept as
  // written, so only the keys change.
  const m = text.match(/^(---[ \t]*)(\r?\n)([\s\S]*?)\r?\n---/);
  // The same block parseFrontmatter reads, or none at all.
  if (!m || !parseFrontmatter(text).data) throw new Error('no frontmatter');
  const lines = m[3].split(/\r?\n/);
  for (const [key, value] of Object.entries(updates)) {
    const i = lines.findIndex((l) => l.startsWith(`${key}:`));
    if (value === null) { if (i >= 0) lines.splice(i, 1); continue; }
    if (i >= 0) lines[i] = `${key}: ${value}`;
    else lines.push(`${key}: ${value}`);
  }
  // The file's own line ending: a CRLF doc stays CRLF throughout.
  const eol = m[2];
  return `${m[1]}${eol}${lines.join(eol)}${eol}---` + text.slice(m[0].length);
}

// Why `root/rel` is not a regular file reached through real folders, or null.
// Nothing below the project root is followed: accepting a doc must never
// write through a link to a file somewhere else.
export function unsafePath(root, rel) {
  const parts = rel.split('/');
  let p = root;
  for (let i = 0; i < parts.length; i++) {
    p = join(p, parts[i]);
    let st;
    try { st = lstatSync(p); } catch { return `${parts.slice(0, i + 1).join('/')} does not exist`; }
    if (st.isSymbolicLink()) return `${parts.slice(0, i + 1).join('/')} is a symbolic link`;
    if (i < parts.length - 1 && !st.isDirectory()) return `${parts.slice(0, i + 1).join('/')} is not a folder`;
    if (i === parts.length - 1 && !st.isFile()) return `${rel} is not a regular file`;
  }
  return null;
}

// Device and inode of each folder from the project root down to `rel`'s
// folder, all real folders (not links); null when one is not.
function folderChain(root, rel) {
  const ids = [];
  let p = root;
  for (const part of ['', ...rel.split('/').slice(0, -1)]) {
    p = part ? join(p, part) : p;
    let st;
    try { st = part ? lstatSync(p, BIG) : statSync(p, BIG); } catch { return null; }
    if (!st.isDirectory()) return null;
    ids.push(idOf(st));
  }
  return ids.join('/');
}

// Device, inode and birth time, from a bigint stat: a freed inode number is
// reused at once (ext4), so device and inode alone can make a later file
// look like one this run created and removed.
const idOf = (st) => `${st.dev}:${st.ino}:${st.birthtimeNs ?? ''}`;
const BIG = { bigint: true };
function isRegularFile(p) {
  try { return lstatSync(p).isFile(); } catch { return false; }
}
function pathId(p) {
  try { return idOf(lstatSync(p, BIG)); } catch { return null; }
}
// The text of exactly the file `id` at `p`, or null: opened without
// following a link at the name, type and identity checked on the open
// descriptor, and that descriptor read. A check of the name followed by a
// read of the name could read whatever replaced it in between.
function readById(p, id) {
  let fd;
  try { fd = fsOps.open(p); } catch (e) {
    if (['ELOOP', 'EMLINK', 'ENOENT', 'ENOTDIR'].includes(e.code)) return null;
    throw e;
  }
  try {
    const st = fstatSync(fd, BIG);
    return st.isFile() && idOf(st) === id && stillAtName(p, st) ? readFileSync(fd, 'utf8') : null;
  } finally { closeSync(fd); }
}
// Where open() has no O_NOFOLLOW (Windows), a link at the name is followed.
// So the opened file must also be what the name itself is (no link
// followed): the same identity, and not a link.
function stillAtName(p, st) {
  try {
    const own = fsOps.lstat(p, BIG);
    return !own.isSymbolicLink() && idOf(own) === idOf(st);
  } catch { return false; }
}

// Removes `p` only while it is still the file we created.
// Moved first to a name only this run knows, then checked there: what is
// verified is exactly what gets deleted, even if something replaces `p` in
// between. One that is not ours goes back, never over anything.
// With `sole`, the file must also have no other name: one this run created
// but someone has since linked elsewhere is not removed. With `expect` (the
// text it must hold), it must also still hold it once under its private
// name: an editor writing through an open file keeps the identity, so only
// the content can tell, and an edited file is put back, not removed.
export const testHooks = { afterLook: null, beforeMove: null, inFolder: null, beforePutBack: null, beforePlacedMeta: null };
// Renames `from` to `to` (same folder) only as the very file `id`. Node has
// no renameat(), so a check by path and a rename by path can resolve through
// different folders (one swapped for a link in between). The process steps
// into the folder instead: its working directory stays bound to that folder
// whatever happens to the path, so the file checked by its bare name there
// is the very file the bare-name rename moves. Through a folder swapped
// before the step, the name holds another file, and nothing moves.
function renameInFolder(from, to, id) {
  const back = process.cwd();
  process.chdir(dirname(from));
  try {
    if (pathId(basename(from)) !== id) return false;
    testHooks.inFolder?.(from);
    fsOps.rename(basename(from), basename(to));
    return true;
  } finally { try { process.chdir(back); } catch { /* the caller's folder is gone; nothing of ours depends on it */ } }
}

function rmIfOurs(p, id, check, { sole = false, shared = false, expect = null, mode = null, owner = null } = {}) {
  // Gone is gone; a lookup that fails for another reason (a folder that
  // became unsearchable, I/O) is an error, never "already removed".
  try { fsOps.lstat(p); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return; throw e; }
  if (!id) return;
  // Another file at the name is not ours: it stays, and the caller learns of
  // it (a temporary name someone replaced is never silently left behind).
  const at = pathId(p);
  if (at === null) return;
  if (at !== id) throw Object.assign(new Error(`${p} is not the file this run wrote; it was left in place`), { keptAt: p, notOurs: true });
  testHooks.afterLook?.(p);
  check?.();
  testHooks.beforeMove?.(p);
  const aside = `${p}.${randomUUID()}.rm`;
  // Only a name that is already gone counts as removed; any other failure
  // (permissions, a lock) is the caller's to report or roll back. The move
  // happens inside the very folder of the file checked (renameInFolder).
  try {
    if (!renameInFolder(p, aside, id)) throw Object.assign(new Error(`${p} is not the file this run wrote; it was left in place`), { keptAt: p, notOurs: true });
  } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  let st = null;
  try { st = fsOps.lstat(aside, BIG); } catch { st = null; }
  // `shared`: only a second name of a file that still has another one, so
  // a put-back whose restored name was removed meanwhile never loses its
  // last name here.
  let disposable = Boolean(st) && idOf(st) === id && (!sole || st.nlink === 1n) && (!shared || st.nlink >= 2n);
  if (disposable && expect !== null) {
    let x = null;
    try { x = readById(aside, id); } catch { x = null; }
    disposable = x === expect;
  }
  // The permissions too, under the private name: a mode changed through an
  // open file up to this instant is someone's work, and the file is kept.
  if (disposable && mode !== null) disposable = (Number(st.mode) & 0o7777) === mode;
  // And its owner: a chown made meanwhile is someone's work, kept the same way.
  if (disposable && owner) disposable = Number(st.uid) === owner.uid && Number(st.gid) === owner.gid;
  if (disposable) {
    // A failed unlink leaves the file under its private name: say where.
    try { fsOps.rm(aside); } catch (e) { e.message += `; ${p} is kept at ${aside}`; e.keptAt = aside; throw e; }
    return;
  }
  // A folder that replaced the file in the last instant cannot be linked
  // or copied back, and a rename back could take the place of an empty
  // folder that appeared at the name since: it stays at its private name.
  if (st?.isDirectory()) {
    throw Object.assign(new Error(`${p} changed while it was being removed; it is a folder now, kept at ${aside}`), { keptAt: aside });
  }
  // Put back without overwriting anything: by link where the filesystem
  // has them, else as an exclusive copy (a snapshot, so the file itself is
  // then kept aside too, and named).
  // Pinned right before the put-back and checked right after: through a
  // folder swapped in between, the name would land somewhere else, and is
  // then removed again when provably the same file (or the copy just made).
  const theirs = pathId(aside);
  let how;
  const copied = {};
  try { check?.(); how = placeNoClobber(aside, p, check, theirs, copied); } catch {
    throw Object.assign(new Error(`${p} changed while it was being removed; it is kept at ${aside}`), { keptAt: aside });
  }
  try { check?.(); } catch {
    const now = pathId(p);
    if (now !== null && now === (how === 'copy' ? copied.id : pathId(aside))) { try { rmIfOurs(p, now); } catch { /* named below */ } }
    throw Object.assign(new Error(`${p} changed while it was being removed, and a folder on the way changed while it was put back; it is kept at ${aside}`), { keptAt: aside });
  }
  // The name must now be the very file put back (or the copy just made): a
  // folder swapped for a link and restored around the link passes the pins
  // while the name landed outside. Then the private name is all that is
  // left inside, and it stays.
  if (pathId(p) !== (how === 'copy' ? copied.id : theirs)) {
    throw Object.assign(new Error(`${p} changed while it was being removed, and it could not be put back at its name; it is kept at ${aside}`), { keptAt: aside });
  }
  if (how === 'copy') throw Object.assign(new Error(`${p} changed while it was being removed; it was put back as a copy, the file itself is kept at ${aside}`), { keptAt: aside });
  // The private name goes only as the very file just put back: one that
  // replaced it in the meantime is someone's and stays.
  // `shared`: only while the name just put back still holds it too, so a
  // name removed in between never makes this its last one.
  try { rmIfOurs(aside, theirs, check, { shared: true }); } catch {
    throw Object.assign(new Error(`${p} changed while it was being removed; it is back, and also kept at ${aside}`), { keptAt: aside });
  }
  // Back at its name: the caller learns it was not removed, and reports it.
  throw Object.assign(new Error(`${p} changed while it was being removed; it is kept there`), { keptAt: p });
}

// Today as the person running the command sees it (local time, not UTC), so
// an acceptance at 23:30 is not stamped with tomorrow's date.
export function localDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Marks a doc accepted on the human's word: status, date and a fingerprint of
// its content. Refuses a doc that would not validate as accepted.
// Filesystem calls acceptDoc uses for no-clobber placement; a test swaps
// `link` to act like a filesystem without hard links.
// Gives a file this run created (open as `fd`) the owner `owner`, before its
// mode is set (a change of owner can clear permission bits). One that cannot
// be given it stops the caller: a doc its user cannot edit is never placed.
function giveOwner(fd, made, owner, p) {
  if (Number(made.uid) === owner.uid && Number(made.gid) === owner.gid) return;
  try { fsOps.fchown(fd, owner.uid, owner.gid); } catch (e) {
    throw new Error(`${basename(p)} could not be given its owner ${owner.uid}:${owner.gid} (${e.code || e.message}); run --accept as that user`);
  }
}
export const fsOps = { fchown: fchownSync, lstat: lstatSync, open: (p) => openSync(p, fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0) | (fsConstants.O_NOFOLLOW ?? 0)), link: linkSync, copyFile: copyFileSync, rm: rmSync, rename: renameSync, write: writeFileSync };

// Puts `from` at `to` without overwriting anything there: link() where the
// filesystem has hard links, an exclusive copy (COPYFILE_EXCL, O_EXCL) where
// it does not. Either refuses a file or link that appears at `to` at any
// moment; a check followed by rename() would replace one that appeared in
// between.
// `from` is left in place: the caller records the placement first and only
// then removes it, so a failure in that removal is still undone.
// `out.id`, when `out` is given, is set to a copy's identity: the only
// proof afterwards that a file at `to` is the one this call created.
// The errors a filesystem without hard links answers link() with. Windows
// exFAT reports EISDIR (nodejs/node#65817).
const NO_HARD_LINKS = ['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EMLINK', 'ENOSYS', 'EXDEV', 'EISDIR'];

export function placeNoClobber(from, to, check, fromId, out) {
  try {
    fsOps.link(from, to);
    return 'link';
  } catch (err) {
    if (!NO_HARD_LINKS.includes(err.code)) throw err;
    const id = copyExclusive(from, to, check, fromId);
    if (out) out.id = id;
    return 'copy';
  }
}

// Copies `from` to a new file `to`, created exclusively (O_EXCL, so nothing
// already there is ever replaced) and identified before any byte goes in. A
// copy that fails halfway (disk full) leaves a partial file only this call
// can prove is its own, so it is removed here, by identity and after
// `check`, and never blocks putting the original back. Returns its identity.
function copyExclusive(from, to, check, fromId) {
  // The folders are checked before anything is read or created, not only
  // when a partial copy has to be cleaned up.
  check?.();
  // The source is opened without following a link at its name, and only
  // the very file expected (`fromId`, when given) is copied.
  let src;
  try { src = fsOps.open(from); } catch (e) {
    if (e.code === 'ELOOP' || e.code === 'EMLINK') throw new Error(`${from} is no longer a regular file; nothing was copied`);
    throw e;
  }
  let data;
  let mode;
  let owner;
  try {
    const st = fstatSync(src, BIG);
    if (!st.isFile() || (fromId && idOf(st) !== fromId) || !stillAtName(from, st)) throw new Error(`${from} changed before it was copied; nothing was copied`);
    mode = Number(st.mode) & 0o7777;
    owner = { uid: Number(st.uid), gid: Number(st.gid) };
    data = readFileSync(src);
  } finally { closeSync(src); }
  let id = null;
  try {
    const fd = openSync(to, 'wx', mode);
    try {
      const made = fstatSync(fd, BIG);
      id = idOf(made);
      fsOps.write(fd, data);
      giveOwner(fd, made, owner, to);
      // The mode exactly as the source had it: open() applies the umask.
      fchmodSync(fd, mode);
    } finally { closeSync(fd); }
  } catch (e) {
    if (id) {
      try { rmIfOurs(to, id, check); } catch (e2) { e.message += `; the partial copy is kept: ${e2.message}`; }
    }
    throw e;
  }
  return id;
}

// `beforeReplace` is a test hook: it runs after validation, just before the
// doc is replaced, so a test can act like a concurrent editor.
export function acceptDoc(root, name, today = localDate(), { beforeWrite, beforeReplace, beforeMoveAside, beforeAside, beforePlace, afterPlace, beforePlacedCheck, beforeCleanup } = {}) {
  const rel = `dybs/${DOCS[name].file}`;
  // The folders on the way, the project root itself included, are pinned
  // before anything is read: a root swapped for a link to a look-alike tree
  // after this is noticed at the first write, never validated and written
  // there.
  const dirs = folderChain(root, rel);
  if (!dirs) return { ok: false, errors: [`refusing to accept: a folder on the way to ${rel} is not a real folder`] };
  const unsafe = unsafePath(root, rel);
  if (unsafe) return { ok: false, errors: [`refusing to accept: ${unsafe}`] };
  // No acceptance without the method rules: every skill stops here too.
  const readmeSnapshot = {};
  const readme = readmeProblem(root, readmeSnapshot);
  if (readme) return { ok: false, errors: [readme] };
  validateHooks.afterReadme?.();
  // What this acceptance was validated against (project.md and the required
  // docs), checked again right before and right after the doc is placed: an
  // input edited meanwhile undoes the acceptance instead of standing behind it.
  const inputs = [];
  // The method rules are an input too: removed or made unreadable meanwhile,
  // the acceptance is undone rather than left standing without them. The
  // bytes are the ones read under readmeProblem()'s link checks.
  inputs.push(['dybs/README.md', readmeSnapshot.text]);
  const inputsUnchanged = () => {
    for (const [r, t] of inputs) {
      let same = false;
      try { same = !unsafePath(root, r) && readDoc(join(root, r), root) === t; } catch { same = false; }
      if (!same) throw new Error(`${r} changed while ${rel} was being accepted; run --accept again`);
    }
  };
  // A doc is accepted under project.md's settings (its depth and cap), so
  // those settings must themselves be valid first. They are read once: the
  // validated bytes decide, never a second read a concurrent edit could
  // change and restore before the inputs are checked again.
  let settings = null;
  if (name !== 'project') {
    const projectPath = join(root, 'dybs', DOCS.project.file);
    if (!existsSync(projectPath)) return { ok: false, errors: ['dybs/project.md is missing: its depth and settings decide how this doc is accepted. Run dybs-start first.'] };
    // The settings come from the project's own file, never through a link.
    const projectUnsafe = unsafePath(root, 'dybs/project.md');
    if (projectUnsafe) return { ok: false, errors: [`refusing to accept: ${projectUnsafe}`] };
    {
      const projectText = readDoc(projectPath, root);
      inputs.push(['dybs/project.md', projectText]);
      const project = validateDoc('project', projectText, depthFor('project', parseFrontmatter(projectText).data));
      if (project.errors.length) return { ok: false, errors: project.errors.map((e) => `project.md: ${e}`) };
      // A doc is never accepted without the docs it cannot be written
      // without: each must exist and validate.
      const projectData = parseFrontmatter(projectText).data;
      settings = projectData;
      // A doc the project skips is not accepted: its skill stops, and
      // `--doc` refuses it too.
      if (skipped(projectData).has(name)) return { ok: false, errors: [`${DOCS[name].file} is under skip: in project.md; remove it from skip: before accepting it`] };
      for (const dep of requiredBy(name)) {
        const depRel = `dybs/${DOCS[dep].file}`;
        const depPath = join(root, depRel);
        if (!existsSync(depPath)) return { ok: false, errors: [`${depRel} is missing: ${name} cannot be written without it. Write ${dep} first.`] };
        const depUnsafe = unsafePath(root, depRel);
        if (depUnsafe) return { ok: false, errors: [`refusing to accept: ${depUnsafe}`] };
        const depText = readDoc(depPath, root);
        const r = validateDoc(dep, depText, depthFor(dep, projectData), projectData?.checkins);
        if (r.errors.length) return { ok: false, errors: r.errors.map((e) => `${DOCS[dep].file}: ${e}`) };
        inputs.push([depRel, depText]);
      }
    }
  }
  const path = join(root, rel);
  const text = readDoc(path, root);
  const { data, body } = parseFrontmatter(text);
  if (!data) return { ok: false, errors: validateDoc(name, text).errors };
  // project.md's check-ins bind the other docs too: `checkins: none` is not
  // accepted while a doc that is not skipped was written thorough (whole-
  // project validation would fail at once). Those docs are inputs as well.
  if (name === 'project' && data.checkins === 'none') {
    const skip = skipped(data);
    for (const other of LISTABLE) {
      if (skip.has(other)) continue;
      const otherRel = `dybs/${DOCS[other].file}`;
      // Only a doc that is provably not there is skipped: a folder that
      // cannot be searched never passes as "no such doc".
      const there = lookup(join(root, otherRel));
      if (there === 'missing') continue;
      if (there !== 'present') return { ok: false, errors: [`${otherRel} cannot be checked (${there}), so "checkins: none" cannot be confirmed for it. Fix its permissions and run --accept again.`] };
      const otherUnsafe = unsafePath(root, otherRel);
      if (otherUnsafe) return { ok: false, errors: [`refusing to accept: ${otherUnsafe}`] };
      const otherText = readDoc(join(root, otherRel), root);
      const r = validateDoc(other, otherText, depthFor(other, data), data.checkins);
      if (r.rules.includes('checkins')) return { ok: false, errors: [`${DOCS[other].file}: "checkins: none" asks nothing, so it must be quick: set depth: quick there first`] };
      inputs.push([otherRel, otherText]);
    }
  }
  const next = setFrontmatter(text, { status: 'accepted', updated: today, accepted: today, 'accepted-hash': acceptedHash(data, body) });
  // project.md is accepted under its own settings: the doc itself.
  const projectData = name === 'project' ? data : settings;
  const check = validateDoc(name, next, depthFor(name, projectData), projectData?.checkins);
  if (check.errors.length) return { ok: false, errors: check.errors };
  // Write beside it and rename into place: rename replaces whatever is at
  // the path, it never follows a link that appeared in the meantime.
  // Keep the doc's permissions: a 0600 doc must not come back as 0644.
  // The doc is moved aside first and compared with what was validated: an
  // edit saved meanwhile is never replaced by the stale accepted version.
  // The folders on the way are pinned by identity and checked again around
  // every write and rename, so a folder swapped for a link after the checks
  // above is noticed and undone rather than written through. (Node has no
  // directory-relative calls, so this detects a swap; it cannot prevent one.)
  // (`dirs` was taken before the first read, above.)
  const pinned = () => {
    if (!dirs || folderChain(root, rel) !== dirs) throw new Error(`a folder on the way to ${rel} changed while it was being accepted; run --accept again`);
  };
  // Every placement: pinned right before, and checked right after for both
  // the folders and the identity actually placed. A name that went wrong is
  // removed only when provably this run's (a link to the very source, or
  // the copy just made); anything else is left in place and named.
  const placeChecked = (from, to, fromId, copyOnly = false) => {
    pinned();
    const copied = {};
    const how = copyOnly ? (copied.id = copyExclusive(from, to, pinned, fromId), 'copy') : placeNoClobber(from, to, pinned, fromId, copied);
    const now = pathId(to);
    if (folderChain(root, rel) !== dirs || now !== (how === 'copy' ? copied.id : fromId)) {
      const ours = now !== null && now === (how === 'copy' ? copied.id : pathId(from));
      let note = ours ? '' : `; ${to} is not provably this run's file and was left in place`;
      if (ours) { try { rmIfOurs(to, now); } catch (e) { note = `; ${e.message}`; } }
      throw Object.assign(new Error(`${rel} or a folder on the way changed while it was being placed; run --accept again${note}`), { placeFailed: true });
    }
    return { how, id: now };
  };
  // Names unique to this run: a kept `.old` from an earlier run (or a
  // reused process id) is never overwritten.
  const run = `${process.pid}-${randomUUID()}`;
  const tmp = `${path}.dybs-${run}.tmp`;
  const old = `${path}.dybs-${run}.old`;
  const was = lstatSync(path);
  const mode = was.mode & 0o7777;
  // The doc's owner too: run as another user (root on a developer's
  // checkout), the accepted doc must still be its owner's to edit.
  const owner = { uid: Number(was.uid), gid: Number(was.gid) };
  const ownedBy = (st) => Number(st.uid) === owner.uid && Number(st.gid) === owner.gid;
  let tmpId = null;
  let moved = false;
  let placed = false;
  let placedId = null;
  let placedMode = null;
  let placedOwner = null;
  let tmpMeta = null;
  // Without hard links: the original itself, under a private name, kept
  // until the very end (an editor may still be writing to it).
  let origAside = null;
  // The original goes only while it is still what was validated, bytes and
  // mode; otherwise it is kept and named. Returns a note, or ''.
  const dropOrigAside = () => {
    if (!origAside) return '';
    let same = false;
    try { const st = fsOps.lstat(origAside.path, BIG); same = folderChain(root, rel) === dirs && readById(origAside.path, origAside.id) === text && (Number(st.mode) & 0o7777) === mode && ownedBy(st); } catch { same = false; }
    if (!same) return `the original was changed (an edit through an open file) or could not be confirmed; it is kept at ${origAside.path}`;
    try { rmIfOurs(origAside.path, origAside.id, pinned, { expect: text, mode, owner }); return ''; } catch (e) { return e.message; }
  };
  let tmpWarning = null;
  let oldId = null;
  // No valid pin, no write: the temporary copy is never created through a
  // folder that is already a link.
  beforeWrite?.();
  pinned();
  try {
    const fd = openSync(tmp, 'wx', mode);
    try {
      const made = fstatSync(fd, BIG);
      tmpId = idOf(made);
      writeFileSync(fd, next);
      giveOwner(fd, made, owner, tmp);
      fchmodSync(fd, mode);
      // What the accepted copy ended up with: the placed doc's expected mode
      // and owner, should the look at it after placing fail.
      const written = fstatSync(fd, BIG);
      tmpMeta = { mode: Number(written.mode) & 0o7777, owner: { uid: Number(written.uid), gid: Number(written.gid) } };
    } finally { closeSync(fd); }
    beforeReplace?.();
    // Written through a folder swapped in before the open, the temporary
    // copy is outside the project, where the cleanup (which needs the
    // pinned folders) cannot reach it. This run created it, so it is
    // removed by that identity at once, while it has no other name.
    let swap = null;
    try { pinned(); } catch (e) { swap = e; }
    if (swap || pathId(tmp) !== tmpId) {
      const err = swap || new Error(`the temporary copy of ${rel} is not where it was written; run --accept again`);
      try { rmIfOurs(tmp, tmpId, null, { sole: true }); } catch (e) { err.message += `; ${e.message}`; }
      throw err;
    }
    // The doc's identity is taken before it moves (a rename keeps it), so
    // a rollback can tell our original from a same-named file reached
    // through a folder swapped right after the rename.
    oldId = pathId(path);
    beforeMoveAside?.(old);
    // Only the regular file that was validated may be moved aside: a link
    // put in its place keeps its own identity through link() and rename(),
    // while every read follows it to bytes that may match.
    const notRegular = () => new Error(`${rel} is no longer a regular file; nothing was changed, run --accept again`);
    if (!isRegularFile(path)) throw notRegular();
    // Moved aside without ever replacing what is at the new name: rename()
    // would silently overwrite a file that appeared there. A link refuses
    // one (EEXIST); then the doc's own name is dropped only while it is
    // still the same file. Without hard links the name is reserved first
    // with an exclusive empty file, and only that reservation is replaced.
    try {
      // Pinned right before the link and again inside the removal: through
      // a folder swapped for a link, either would act outside the project.
      pinned();
      fsOps.link(path, old);
      // A folder swapped in the instant of the link would put the new name
      // outside the project: the name just created there is removed again
      // (only a second name, the file itself is untouched) and acceptance
      // stops with nothing changed.
      // Our name only while it is the very file it was linked from (one file
      // under both names); a file that replaced it since is left, and named.
      const dropLinked = (check) => {
        const linked = pathId(old);
        // The link succeeded, so a name missing here now was made in a
        // folder swapped in for the call and since put back: it cannot be
        // reached to remove, so it is named.
        if (linked === null) return lookup(old) === 'missing' ? `; a second name for ${rel}, ${basename(old)}, may have been created in a folder swapped in during the accept; it could not be reached to remove it` : `; ${old} could not be checked and may be left in place`;
        if (linked !== pathId(path)) return `; ${old} is not provably this run's and was left in place`;
        try { rmIfOurs(old, linked, check); return ''; } catch (e2) { return `; ${e2.message}`; }
      };
      if (folderChain(root, rel) !== dirs) {
        const note = dropLinked();
        throw new Error(`a folder on the way to ${rel} changed while it was being accepted; nothing was changed, run --accept again${note}`);
      }
      if (!isRegularFile(old)) {
        const note = dropLinked(pinned);
        throw Object.assign(notRegular(), { message: notRegular().message + note });
      }
      // The doc's own name is dropped only while the aside name is still the
      // very same file: one swapped in after the link would make this the
      // document's last name.
      if (pathId(old) !== oldId) throw new Error(`something replaced ${old} during the accept; nothing was changed, ${rel} is untouched and ${old} was left in place, run --accept again`);
      moved = true;
      rmIfOurs(path, oldId, pinned);
    } catch (e) {
      if (e.code === 'EEXIST') throw new Error(`something appeared at ${old} during the accept; nothing was changed, run --accept again`);
      if (moved || !NO_HARD_LINKS.includes(e.code)) throw e;
      // No hard links: an exclusive copy (COPYFILE_EXCL never replaces
      // anything), then the doc's own name is moved to a name only this run
      // knows and dropped only while it is the same file with the same
      // bytes. No rename ever targets a name someone else could use.
      if (!isRegularFile(path)) throw notRegular();
      let copyId;
      try {
        copyId = copyExclusive(path, old, pinned, oldId);
      } catch (e2) {
        if (e2.code === 'EEXIST') throw new Error(`something appeared at ${old} during the accept; nothing was changed, run --accept again`);
        throw e2;
      }
      moved = true;
      // From here the copy is the original the rollback restores. Its
      // identity comes from the descriptor it was written through, never
      // from a later look at the name.
      const origId = oldId;
      oldId = copyId;
      beforeAside?.(path);
      // Re-pinned right before the move: through a folder swapped for a
      // link, the rename would take someone else's doc off its name.
      pinned();
      // A save made over the doc since the copy is never moved: acceptance
      // stops while it is still at its own name.
      if (pathId(path) !== origId || !isRegularFile(path)) throw new Error(`${rel} changed while it was being moved aside; nothing was changed, run --accept again`);
      const aside = `${path}.${randomUUID()}.rm`;
      // Inside the very folder checked (renameInFolder), and only as the
      // original itself: through a folder swapped for a link it moves nothing.
      testHooks.beforeMove?.(path);
      if (!renameInFolder(path, aside, origId)) throw new Error(`${rel} changed while it was being moved aside; nothing was changed, run --accept again`);
      let same = false;
      try { const a = readById(aside, origId); const o = readById(old, oldId); same = a !== null && o !== null && a === o; } catch { same = false; }
      if (!same) {
        // Changed in the last instant: put back at its own name without
        // ever replacing a file saved there meanwhile (an exclusive copy,
        // as there are no hard links here), and the file itself is kept.
        testHooks.beforePutBack?.(path);
        let back = false;
        try { pinned(); placeNoClobber(aside, path, pinned, origId, {}); back = true; } catch { back = false; }
        throw new Error(back
          ? `${rel} changed while it was being moved aside; it is back at its own name as a copy, and the file itself is kept at ${aside}; run --accept again`
          : `${rel} changed while it was being moved aside; your version is kept at ${aside}`);
      }
      // The original itself stays under its private name until the end: an
      // editor still holding it open may save to it, and that save must
      // survive. It goes at cleanup only while unchanged (bytes and mode).
      origAside = { path: aside, id: origId };
    }
    pinned();
    const oldText = readById(old, oldId);
    if (oldText === null) throw new Error(`${rel} is not where it was moved aside; run --accept again`);
    if (oldText !== text) {
      // A link puts the very file back; a copy is only a snapshot, so the
      // original itself (which an editor may still be writing) is kept.
      const { how } = placeChecked(old, path, oldId);
      moved = false;
      if (how === 'link') rmIfOurs(old, oldId, pinned, { shared: true });
      rmIfOurs(tmp, tmpId, pinned);
      const kept = how === 'link' ? '' : `; it was put back as a copy, the file itself is kept at ${old}`;
      return { ok: false, errors: [`the doc changed while it was being accepted; nothing was written, run --accept again${kept}`] };
    }
    // Identity cannot show an edit made in place, so the bytes are checked
    // too, right before the copy is placed.
    beforePlace?.(tmp);
    if (readById(tmp, tmpId) !== next) {
      throw new Error(`the temporary copy of ${rel} changed before it was placed; nothing was kept, run --accept again`);
    }
    inputsUnchanged();
    // The copy carries the doc's permissions as seen when it was written:
    // tightened since (0644 to 0600), the original (moved aside, the very
    // file) says so, and acceptance stops rather than undo it.
    // Only the very original answers: a lookup that fails (EIO, EACCES) or
    // finds another file there stops acceptance. One that is provably gone
    // has no permissions left to keep, and the validated copy goes in.
    let modeNow = null;
    try {
      const st = fsOps.lstat(old, BIG);
      if (idOf(st) !== oldId) throw new Error(`the original of ${rel} was replaced during acceptance; nothing was written, run --accept again`);
      modeNow = Number(st.mode) & 0o7777;
      if (!ownedBy(st)) throw new Error(`${rel} had its owner changed during acceptance; nothing was written, run --accept again`);
    } catch (e) {
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e.code ? new Error(`the permissions of ${rel} could not be checked (${e.code}); nothing was written, run --accept again`) : e;
    }
    if (modeNow !== null && modeNow !== mode) throw new Error(`${rel} had its permissions changed during acceptance; nothing was written, run --accept again`);
    // Without hard links `old` is only a snapshot: the original itself sits
    // under its private name, and an edit through an open descriptor (a
    // chmod to 0600) lands there, so its mode is asked too.
    if (origAside) {
      let asideMode = null;
      try {
        const st = fsOps.lstat(origAside.path, BIG);
        if (idOf(st) !== origAside.id) throw new Error(`the original of ${rel} was replaced during acceptance; nothing was written, run --accept again`);
        asideMode = Number(st.mode) & 0o7777;
        if (!ownedBy(st)) throw new Error(`${rel} had its owner changed during acceptance; nothing was written, run --accept again`);
      } catch (e) {
        if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e.code ? new Error(`the permissions of ${rel} could not be checked (${e.code}); nothing was written, run --accept again`) : e;
      }
      if (asideMode !== null && asideMode !== mode) throw new Error(`${rel} had its permissions changed during acceptance; nothing was written, run --accept again`);
    }
    // What was actually placed, checked at once (see placeChecked). Copied
    // from a descriptor checked to be the temporary file, never linked:
    // link() takes whatever the name holds at that instant, and a file
    // swapped in only for the call would land at the doc's name, not ours
    // to remove, with the original stranded aside.
    const placedNow = placeChecked(tmp, path, tmpId, true).id;
    placed = true;
    placedId = placedNow;
    // Its permissions as placed: a rollback removes it only while they hold.
    // A failed look leaves the metadata the copy was written with, so a
    // rollback can still tell the accepted copy is ours and remove it.
    placedMode = tmpMeta?.mode ?? null;
    placedOwner = tmpMeta?.owner ?? null;
    testHooks.beforePlacedMeta?.(path);
    try { const st = fsOps.lstat(path, BIG); placedMode = Number(st.mode) & 0o7777; placedOwner = { uid: Number(st.uid), gid: Number(st.gid) }; } catch { /* the written metadata stands */ }
    afterPlace?.(tmp);
    pinned();
    try { rmIfOurs(tmp, tmpId, pinned); } catch (e) {
      if (!e.notOurs) throw e;
      tmpWarning = `${basename(tmp)} was replaced by another file during acceptance; that file was left in place`;
    }
    // Until that unlink, a link placement left two names for one file, and a
    // write through the temporary name would land in the doc. So the doc is
    // read once more now that it is the only name.
    beforePlacedCheck?.(path);
    pinned();
    if (readById(path, placedId) !== next) {
      throw new Error(`${rel} changed while it was being accepted; run --accept again`);
    }
    inputsUnchanged();
    // The original is deleted only while it is provably ours: reached
    // through the pinned folders, the very file we moved aside, and still
    // holding what was validated. Otherwise it is kept and reported.
    beforeCleanup?.(old);
    let ours = false;
    let keptAt = old;
    try { ours = folderChain(root, rel) === dirs && readById(old, oldId) === text; } catch { ours = false; }
    if (ours) {
      // Re-pinned inside the removal, right before its move: a folder
      // swapped for a link since the check above is never acted through.
      try { rmIfOurs(old, oldId, pinned, { expect: text, mode, owner }); } catch (e) { ours = false; keptAt = e.keptAt ?? old; }
    }
    const done = [...check.warnings, ...(tmpWarning ? [tmpWarning] : [])];
    if (!ours) done.push(`the previous version changed or could not be confirmed during acceptance; kept at ${keptAt}`);
    const origNote = dropOrigAside();
    if (origNote) done.push(origNote);
    if (done.length > check.warnings.length) return { ok: true, warnings: done };
  } catch (err) {
    // Undo through the same paths: a file that went through a swapped link
    // comes back the same way. Only what is provably ours is removed.
    if (placed) {
      let ours = false;
      try {
        const st = fsOps.lstat(path, BIG);
        ours = folderChain(root, rel) === dirs && readById(path, placedId) === next && placedMode !== null && (Number(st.mode) & 0o7777) === placedMode && Number(st.uid) === placedOwner?.uid && Number(st.gid) === placedOwner?.gid;
      } catch { ours = false; }
      // Removed by identity through a private name, never by a separate
      // look followed by an unlink: a save that replaces the doc in between
      // is kept, and the original is then not put back over it.
      if (ours) {
        try { rmIfOurs(path, placedId, pinned, { expect: next, mode: placedMode, owner: placedOwner }); } catch (e) { err.message += `; ${e.message}`; }
      }
    }
    try { rmIfOurs(tmp, tmpId, pinned); } catch (e) { err.message += `; ${e.message}`; }
    // Never leave the doc stranded under its temporary name.
    // lstat, not exists: a dangling link that appeared at the doc's path is
    // someone's entry too, and is never replaced. Then the original stays
    // at its temporary name, and the error says where.
    const taken = (p) => { try { lstatSync(p); return true; } catch { return false; } };
    // Restored with the same no-clobber placement as everything else: a
    // save that lands at the path in the meantime is never overwritten.
    // Only our own original is put back: reached through the pinned
    // folders and the very file we moved aside. A same-named file shown
    // through a swapped folder is never moved or deleted.
    let restored = false;
    if (moved && (oldId === null || folderChain(root, rel) !== dirs || (taken(old) && pathId(old) !== oldId))) {
      err.message += `; a folder on the way changed, so the original was not put back: it was moved aside to ${old} in the folder as it was`;
    } else if (moved && taken(old)) {
      let how = null;
      try {
        try { how = placeChecked(old, path, oldId).how; } catch (e) {
          // The failure that brought us here may be the link itself: fall
          // back to an exclusive copy, still never over an existing entry,
          // and checked the same way.
          if (e.code === 'EEXIST' || e.placeFailed) throw e;
          how = placeChecked(old, path, oldId, true).how;
        }
        restored = true;
      } catch { restored = false; }
      // A copy is a snapshot: the original itself is kept, since an editor
      // may still be writing to it.
      if (restored && how === 'link') {
        try { rmIfOurs(old, oldId, pinned, { shared: true }); } catch (e) { err.message += `; ${e.message}`; }
      }
      else if (restored) err.message += `; the doc was put back as a copy, the file itself is kept at ${old}`;
      else err.message += `; something appeared at ${rel} meanwhile, the original is kept at ${old}`;
    }
    // The original itself (no hard links) goes only once a copy is back at
    // its name, and only while unchanged; otherwise it is kept and named.
    if (origAside) {
      if (restored) { const note = dropOrigAside(); if (note) err.message += `; ${note}`; }
      else err.message += `; the original itself is kept at ${origAside.path}`;
    }
    throw err;
  }
  return { ok: true, warnings: [...check.warnings, ...(tmpWarning ? [tmpWarning] : [])] };
}

// Changes settings in a doc's frontmatter for the app's settings screen:
// today only working.md's github, issues, pull-requests and runtime. The
// prose is never touched; dybs-working brings it in line on its next run.
// A changed doc is a draft, as every doc is after a change. When it was
// accepted before, the human's click is their word, so it is accepted again
// through acceptDoc and its checks. Every change is appended to dybs/log.md.
// Returns { ok, changed, accepted, errors, warnings }.
export function setSettings(root, name, updates, today = localDate()) {
  const out = { ok: false, changed: {}, accepted: false, errors: [], warnings: [] };
  const refuse = (m) => { out.errors.push(m); return out; };
  if (name !== 'working') return refuse(`only working has settings to change; ${name} is changed by its own skill`);
  const entries = Object.entries(updates || {});
  if (!entries.length) return refuse('nothing to set: give key=value, for example pull-requests=none');
  for (const [k, v] of entries) {
    if (WORKING_SETTINGS[k]) { if (!WORKING_SETTINGS[k].includes(v)) refuse(`"${k}" must be one of ${WORKING_SETTINGS[k].join('|')} (got "${v}")`); }
    else if (SETTING_TEXT[k]) { if (!SETTING_TEXT[k].test(v)) refuse(`"${k}" must be plain text on one line, at most 80 characters`); }
    else refuse(`unknown setting "${k}". Known: ${[...Object.keys(WORKING_SETTINGS), ...Object.keys(SETTING_TEXT)].join(', ')}`);
  }
  if (out.errors.length) return out;
  const rel = `dybs/${DOCS[name].file}`;
  const unsafe = unsafePath(root, rel);
  if (unsafe) return refuse(`refusing to change settings: ${unsafe}`);
  const path = join(root, rel);
  if (!existsSync(path)) return refuse(`${rel} is missing: run dybs-working first`);
  const text = readDoc(path, root);
  const { data } = parseFrontmatter(text);
  if (!data) return refuse(`${rel} has no frontmatter to change`);
  const changed = Object.fromEntries(entries.filter(([k, v]) => data[k] !== v));
  const wasAccepted = data.status === 'accepted';
  if (!Object.keys(changed).length) return { ...out, ok: true, accepted: wasAccepted };
  const next = setFrontmatter(text, { ...changed, status: 'draft', updated: today, accepted: null, 'accepted-hash': null });
  const check = validateDoc(name, next);
  if (check.errors.length) return refuse(`${rel} would not validate: ${check.errors.join('; ')}`);
  // Written beside the doc and renamed into place, with its mode and owner.
  // The doc is read again right before the rename: an edit saved meanwhile
  // is never replaced.
  const was = lstatSync(path);
  const tmp = `${path}.dybs-${process.pid}-${randomUUID()}.tmp`;
  try {
    const fd = openSync(tmp, 'wx', was.mode & 0o7777);
    try {
      writeFileSync(fd, next);
      fchmodSync(fd, was.mode & 0o7777);
      try { fchownSync(fd, Number(was.uid), Number(was.gid)); } catch { /* not ours to give: keep the writer's */ }
    } finally { closeSync(fd); }
    if (unsafePath(root, rel) || readDoc(path, root) !== text) throw new Error(`${rel} changed while the setting was being written; nothing was changed, try again`);
    renameSync(tmp, path);
  } catch (e) {
    try { rmSync(tmp, { force: true }); } catch { /* best effort */ }
    return refuse(e.message);
  }
  out.ok = true;
  out.changed = changed;
  const logRel = 'dybs/log.md';
  if (existsSync(join(root, logRel)) && !unsafePath(root, logRel)) {
    appendFileSync(join(root, logRel), Object.entries(changed).map(([k, v]) => `- ${today} ${name}: ${k} set to ${v} in the app's settings (was ${data[k] ?? 'unset'})\n`).join(''));
  } else out.warnings.push('dybs/log.md is missing, so the change is not logged; dybs-start recovers the log');
  if (wasAccepted) {
    const r = acceptDoc(root, name, today);
    if (r.ok) out.accepted = true;
    else out.warnings.push(`saved, but not accepted again, so ${rel} is a draft: ${(r.errors || []).join('; ')}`);
    out.warnings.push(...(r.warnings || []));
  }
  return out;
}

export function main(argv) {
  const args = argv.slice(2);
  // Unknown options and a second folder are refused: a misspelled
  // `--accpet prd` must not quietly run a plain validation that exits 0.
  {
    const positionals = [];
    const seenFlags = new Set();
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--doc' || a === '--accept' || a === '--set') {
        // Each at most once, and not together: a second one would be
        // silently ignored, and automation would believe it ran.
        if (seenFlags.has(a)) { console.error(`${a} given more than once; run one doc at a time`); return 2; }
        seenFlags.add(a);
        i++;
        // --set takes key=value pairs after the doc name.
        if (a === '--set') while (i + 1 < args.length && /^[a-z][a-z-]*=/.test(args[i + 1])) i++;
        continue;
      }
      if (a === '--json' || a === '--save') continue;
      if (a.startsWith('-') && a !== '-') { console.error(`unknown option ${a}. Options: --doc <name>, --accept <doc>, --set <doc> key=value..., --json, --save`); return 2; }
      positionals.push(a);
    }
    if (positionals.length > 1) { console.error(`one project folder at most, got: ${positionals.join(' ')}`); return 2; }
    if (seenFlags.size > 1) { console.error('use one of --doc, --accept and --set'); return 2; }
    // --save records a whole-project validation; a one-doc check, an accept or
    // a setting change is not one, and a report saying otherwise would lie.
    if (args.includes('--save') && seenFlags.size) { console.error('--save goes with a plain validation of the whole project, not with --doc, --accept or --set'); return 2; }
  }
  const json = args.includes('--json');
  // A flag that takes a doc name must get one: a bare `--accept` that
  // silently ran a plain validation would look like it had accepted.
  const operand = (flag) => {
    const i = args.indexOf(flag);
    if (i < 0) return { given: false };
    const v = args[i + 1];
    return { given: true, value: v && !v.startsWith('--') ? v : undefined };
  };
  const doc = operand('--doc');
  const acc = operand('--accept');
  const set = operand('--set');
  for (const [flag, o] of [['--doc', doc], ['--accept', acc], ['--set', set]]) {
    if (o.given && !o.value) { console.error(`${flag} needs a doc name. Known: ${ORDER.join(', ')}`); return 2; }
  }
  const only = doc.value;
  if (only && !ORDER.includes(only)) {
    console.error(`unknown doc "${only}". Known: ${ORDER.join(', ')}`);
    return 2;
  }
  const accept = acc.value;
  const setAt = args.indexOf('--set');
  const pairs = [];
  if (setAt >= 0) for (let j = setAt + 2; j < args.length && /^[a-z][a-z-]*=/.test(args[j]); j++) pairs.push(j);
  const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--doc' && args[i - 1] !== '--accept' && args[i - 1] !== '--set' && !pairs.includes(i));
  const root = resolve(positional[0] || '.');
  if (set.value) {
    const updates = Object.fromEntries(pairs.map((j) => { const [k, ...v] = args[j].split('='); return [k, v.join('=')]; }));
    let r;
    try { r = setSettings(root, set.value, updates); } catch (err) {
      if (!json) throw err;
      r = { ok: false, changed: {}, accepted: false, errors: [err.message], warnings: [] };
    }
    // The doc changed, so a saved report would show it as stale: refresh it.
    const refreshed = r.ok ? refreshSavedReport(root) : {};
    if (json) {
      console.log(JSON.stringify({ schema: 2, set: set.value, ...r, ...refreshed }, null, 2));
      return r.ok ? 0 : 1;
    }
    if (!r.ok) { console.error(`not changed:\n  ${r.errors.join('\n  ')}`); return 1; }
    const what = Object.entries(r.changed).map(([k, v]) => `${k} set to ${v}`).join(', ');
    console.log(what ? `${set.value}: ${what}${r.accepted ? '; accepted again.' : '; it is a draft.'}` : `${set.value}: nothing changed.`);
    for (const w of r.warnings) console.log(`warn: ${w}`);
    printRefresh(refreshed);
    return 0;
  }
  if (accept) {
    if (!ORDER.includes(accept)) { console.error(`unknown doc "${accept}". Known: ${ORDER.join(', ')}`); return 2; }
    let r;
    try {
      r = acceptDoc(root, accept);
    } catch (err) {
      // An operational failure (a leftover temp file, permissions) is still
      // reported in the requested format, never as a bare exception.
      if (!json) throw err;
      r = { ok: false, errors: [err.message] };
    }
    // Accepting rewrites the doc, so a saved report would show it as stale.
    const refreshed = r.ok ? refreshSavedReport(root) : {};
    if (json) {
      console.log(JSON.stringify({ schema: 2, accept, ok: r.ok, errors: r.errors || [], warnings: r.warnings || [], ...refreshed }, null, 2));
      return r.ok ? 0 : 1;
    }
    if (!r.ok) { console.error(`not accepted, fix first:\n  ${r.errors.join('\n  ')}`); return 1; }
    console.log(`${accept} accepted.`);
    for (const w of r.warnings || []) console.log(`warn: ${w}`);
    printRefresh(refreshed);
    return 0;
  }
  let report;
  try {
    report = validateProject(root, only);
  } catch (err) {
    // A read failure (a folder where a doc should be, permissions) is still
    // reported in the requested format, never as a bare exception.
    if (!json) throw err;
    report = { ok: false, complete: false, accepted: false, fatal: `could not read the project: ${err.message}`, results: [] };
  }

  // With --doc only that doc (and project.md) was read, so there is no
  // project-wide next step to give. Once every doc is written but not all
  // are accepted at the requested depth, the next step is the check.
  const projectWideNext = only || report.fatal ? null : projectNext(report);
  let saved = null;
  let saveError = null;
  if (args.includes('--save') && !report.fatal) {
    try {
      saved = saveValidationReport(root, report, projectWideNext);
    } catch (err) {
      saveError = err.message;
      report = { ...report, ok: false, saveError };
    }
  }

  if (json) {
    // schema 2: depth split into requestedDepth/documentDepth/needsDeepening.
    // The per-doc hash and fingerprint flag are for the saved report only.
    // Every doc has `waiting` ([] when none), also one that is missing or skipped.
    const results = report.results.map(({ sha256, fingerprinted, ...rest }) => ({ ...rest, waiting: rest.waiting || [] }));
    console.log(JSON.stringify({ schema: 2, ...report, results, next: projectWideNext, ...(saved ? { saved } : {}) }, null, 2));
    return report.ok ? 0 : 1;
  }
  if (report.fatal) {
    console.error(report.fatal);
    return 1;
  }
  for (const r of report.results) {
    const tag = r.errors.length ? 'FAIL' : r.status === 'missing' || r.status === 'skipped' ? r.status.toUpperCase() : r.status?.toUpperCase();
    const depthNote = r.name === 'project' ? `, project depth ${r.requestedDepth}`
      : r.requestedDepth ? `, ${r.documentDepth ?? 'depth not set'}${r.needsDeepening ? `, needs ${r.requestedDepth}` : ''}`
      : '';
    console.log(`${tag.padEnd(9)} ${r.file}${r.words ? `  (${r.words} words${depthNote})` : ''}`);
    for (const e of r.errors) console.log(`          error: ${e}`);
    for (const w of r.warnings) console.log(`          warn:  ${w}`);
    for (const w of r.waiting || []) console.log(`          waiting: ${w.who} (since ${w.since}): ${w.question} Ask: ${w.ask}`);
  }
  if (report.round?.present) {
    console.log(`${(report.round.errors.length ? 'FAIL' : 'OK').padEnd(9)} ${report.round.file.replace(/^dybs\//, '')}`);
    for (const e of report.round.errors) console.log(`          error: ${e}`);
  }
  // `--doc` checks one doc (and project.md): it says nothing about the rest.
  if (only) {
    if (report.ok) console.log(`\n${DOCS[only].file} passes.`);
    return report.ok ? 0 : 1;
  }
  const next = report.parked ? 'kickoff' : nextStep(report.results, report.checkins);
  const docs = report.results.filter((r) => r.status !== 'skipped' && r.name !== 'readme');
  const waiting = docs.filter((r) => r.status === 'draft').map((r) => r.name);
  if (report.parked) console.log('\nKickoff parked: say "dybs start" to choose a route.');
  else if (next) console.log(`\nNext: ${next}`);
  else if (report.accepted && report.atRequestedDepth) console.log('\nAll Getting Started docs accepted at the requested depth.');
  else {
    console.log(`\nAll docs written (checkins: ${report.checkins}), not all accepted yet.`);
    if (waiting.length) console.log(`Awaiting acceptance: ${waiting.join(', ')}`);
    if (report.deepen.length) console.log(`Needs thorough depth: ${report.deepen.join(', ')}`);
    console.log('Next: check (dybs-check reviews them with you).');
  }
  const onSomeone = docs.filter((r) => r.waiting?.length);
  if (onSomeone.length) console.log(`Waiting on someone: ${onSomeone.map((r) => `${r.name}: ${waitingSummary(r.waiting)}`).join('; ')}. Not accepted until answered.`);
  if (saved) console.log(`Saved ${saved}.`);
  // The verdict above is shown first, so a failed save never hides it.
  if (saveError) console.error(`not saved: ${saveError}`);
  return report.ok ? 0 : 1;
}

// Run when called directly, also through a linked skill folder: Node gives
// import.meta.url as the real path, argv[1] as the path that was typed.
function calledDirectly() {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}

if (calledDirectly()) {
  process.exit(main(process.argv));
}
