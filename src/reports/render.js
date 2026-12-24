import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compileSchema } from '../findings/schema.js';
import { checkQaVerdict } from '../findings/verdicts.js';
import { scanMarkdown } from '../lint/markdown.js';
import { linkHasCredential, hasTokenShape, tokenShapes } from '../config/credentials.js';
import { escapeInvisible } from '../status/text.js';
import { agentNamer, personaOf } from '../agent/names.js';
import { hostWords } from '../ship/words.js';
import { reviewTimeText } from '../review/review-time.js';

// The report renderers (unit 09b): the QA report and the run report (in the store), and the MR
// description (on the git host). A template's ## headings are its sections, in order; the
// renderer fills each from checked data, and refuses a template whose sections it doesn't know.
// The report templates are fixed: unit 37's overlays don't change them.
//
// Every value is untrusted text (from an agent, a ticket or a command). It's checked against an
// input schema, then made inert for Markdown and for the git host:
// - markup characters are backslash-escaped, and a line can't start a heading, quote, list or
//   a GitLab quick action (a leading "/");
// - anything a host turns into a link or a reference even when escaped (a URL, an email, an
//   @mention, #12, GH-12, !12, %milestone, ~label, a commit SHA, $math$, an :emoji: code; and
//   GitLab's ^alert#12, *iteration:, [[_TOC_]] or [TOC], [issue:12]-style references (27b)) is
//   shown as a code span, which hosts never link (checked against GitHub's renderer in review).
// The MR description takes no finding objects (Q9, D-29), refuses a follow-up that cites a
// file or a line, and carries command output only as a redacted tail, within the host's size
// limit.

export const TEMPLATE_DIR = fileURLToPath(new URL('../../registry/templates/', import.meta.url));
export const HOSTS = Object.freeze({
  github: { budget: 60_000, ref: (n) => `#${n}` },
  gitlab: { budget: 500_000, ref: (n) => `!${n}` },
});
export const MR_MARKER = '<!-- mirai:mr-description@v1 -->';

export class ReportError extends Error {
  constructor(message, problems = []) {
    super(message);
    this.name = 'ReportError';
    this.problems = problems;
  }
}

// ---- Making text inert --------------------------------------------------------------------

const CONTROLS = /[\u0000-\u001f\u007f-\u009f]/g;
const clean = (text) => escapeInvisible(String(text)).replace(CONTROLS, ' ').trim();

// Markup characters, escaped where they aren't part of a reference word.
const INLINE = /[\\`*_[\]<>|~&$@#!%]/g;
// A word a host would link or render, even when escaped.
const REFERENCE = new RegExp([
  '[A-Za-z][A-Za-z0-9+.-]{0,31}:\\/\\/', 'www\\.', '(?:mailto|xmpp|tel|sms|data|javascript):',
  '@', '#\\S', '\\bGH-\\d', '![0-9]', '%\\S', '~\\S', '&[#\\w]', '\\$', ':[A-Za-z0-9_+-]+:',
  '\\^', '\\*iteration:', '\\[\\[?_?toc', '\\[[a-z_]+:',
  '\\b(?=[0-9a-f]*\\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\\b',
].join('|'), 'i');

// A code span: the fence is longer than any run of backticks inside it. In a table cell,
// pipes are escaped (GFM splits cells on them, even inside code).
export function codeSpan(text, { cell = false } = {}) {
  let s = clean(text);
  if (cell) s = s.replace(/\|/g, '\\|');
  const longest = Math.max(0, ...(s.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(longest + 1);
  const pad = s.startsWith('`') || s.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${s}${pad}${fence}`;
}

// One line of untrusted text, inert inside a paragraph, a list item or a table cell. `start`
// says whether it may begin a line; `cell` that it's in a table.
// Unit 56 (56-36, F26): `spans: true` (the MR description) keeps the text's own code spans whole,
// each shown as a code span, and a reference word keeps its brackets and trailing punctuation
// outside its span: "(@storybook/addon-docs," reads "(`@storybook/addon-docs`,", never one span
// with the comma in it.
export function inline(text, { start = true, cell = false, spans = false } = {}) {
  const parts = spans ? spanParts(clean(text)) : [{ text: clean(text) }];
  let first = true;
  return parts.map((part) => {
    if (part.span !== undefined) {
      first = false;
      return codeSpan(part.span, { cell });
    }
    const words = part.text.split(/(\s+)/);
    const out = words.map((w, i) => {
      if (i % 2 === 1 || w === '') return w;
      const lead = first && i === 0;
      if (REFERENCE.test(w)) return spans ? referenceWord(w, { cell }) : codeSpan(w, { cell });
      let s = w.replace(INLINE, (c) => `\\${c}`);
      if (start && lead) s = s.replace(/^([>+=/-])/, '\\$1').replace(/^(\d+)([.)])/, '$1\\$2');
      return s;
    });
    if (part.text !== '') first = false;
    return out.join('');
  }).join('');
}

// Unit 56 (56-36): the text split into its code spans (a run of backticks, closed by a run of the
// same length) and the text between them. An unclosed backtick stays text, and is escaped.
const SPAN = /(?<!`)(`+)(?!`)([^]*?[^`])\1(?!`)/g;
function spanParts(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(SPAN)) {
    const inner = m[2].replace(/\s+/g, ' ').trim();
    if (inner === '') continue;
    out.push({ text: text.slice(at, m.index) }, { span: inner });
    at = m.index + m[0].length;
  }
  out.push({ text: text.slice(at) });
  return out;
}

// A reference word with an opening bracket before it or punctuation after it: those stay outside
// the code span when what's left is still a reference; else the whole word is the span.
function referenceWord(w, { cell }) {
  const m = /^([([]*)(.*?)([)\],;.]*)$/.exec(w);
  if (!m || (!m[1] && !m[3]) || !m[2] || !REFERENCE.test(m[2])) return codeSpan(w, { cell });
  const before = m[1].replace(/\[/g, '\\[');
  return `${before}${codeSpan(m[2], { cell })}${m[3].replace(/\]/g, '\\]')}`;
}

// Text for the terminal: no Markdown escaping, only control and invisible characters made
// visible, so nothing reaches the terminal raw.
export const plain = (text) => clean(text);

// Command output, made safe to post: terminal escapes stripped; token shapes, NAME=secret
// values and credentials in URLs masked; the repo root and home shown as <repo> and ~. A token
// shape that survives refuses the render (renderMrDescription).
const SECRET_NAME = /(?:pass(?:word|wd)?|secret|token|api[-_]?key|private[-_]?key|access[-_]?key|_key|auth|credential|session|cookie|signature)/i;
export function redact(text, { root, home } = {}) {
  let s = String(text).replace(/\r\n?/g, '\n').replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '').replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '');
  if (root) s = s.split(root).join('<repo>');
  if (home) s = s.split(home).join('~');
  s = s.replace(tokenShapes(), '<redacted>');
  s = s.replace(/\b([A-Za-z_][A-Za-z0-9_.-]{0,63})(\s*[=:]\s*)("[^"\n]*"|'[^'\n]*'|[^\s"']+)/g, (m, name, sep, value) => (SECRET_NAME.test(name) ? `${name}${sep}<redacted>` : m));
  s = s.replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+(?::[^\s/@]*)?@/gi, '$1<redacted>@');
  return s;
}

// A fenced block for command output: redacted, its last `lines` lines, invisible and control
// characters shown escaped, and a fence that can't be closed from inside.
export function codeBlock(text, { lines = 20, ...where } = {}) {
  let s = redact(text, where);
  const all = s.split('\n');
  let cut = '';
  if (all.length > lines) {
    s = all.slice(-lines).join('\n');
    cut = `… (the first ${all.length - lines} lines are in the store)\n`;
  }
  s = escapeInvisible(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const longest = Math.max(0, ...(s.match(/`{3,}|~{3,}/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${cut}${fence}text\n${s}\n${fence}`;
}

const cellText = (text) => inline(text, { start: false, cell: true });
const table = (head, rows, cell = cellText) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
const list = (items) => items.map((x) => `- ${x}`).join('\n');
// A list item's text starts a block of its own, so it gets the line-start escapes too.
const item = (x) => inline(x);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---- Templates ----------------------------------------------------------------------------

const templates = new Map();
function templateOf(name) {
  if (!templates.has(name)) {
    const text = readFileSync(join(TEMPLATE_DIR, `${name}.md`), 'utf8');
    const headings = scanMarkdown(text).headings;
    const title = headings.find((h) => h.level === 1);
    const sections = headings.filter((h) => h.level === 2).map((h) => h.text);
    if (!title?.text.includes('{title}')) throw new ReportError(`the ${name} template's # title must hold {title}`);
    if (new Set(sections).size !== sections.length) throw new ReportError(`the ${name} template names a section twice`);
    templates.set(name, { title: title.text, sections });
  }
  return templates.get(name);
}

// Fills a template: `title` (already escaped for the format) replaces {title}; `sections` maps
// each ## heading to its body. `format: "text"` gives the terminal form: the same sections,
// with plain underlined headings.
function fill(name, title, sections, { format = 'markdown', head = [] } = {}) {
  const t = templateOf(name);
  const known = Object.keys(sections);
  const missing = t.sections.filter((s) => !known.includes(s));
  const extra = known.filter((s) => !t.sections.includes(s));
  if (missing.length || extra.length) throw new ReportError(`the ${name} template and its renderer disagree on sections`, [...missing, ...extra]);
  const titleText = t.title.replace('{title}', () => title);
  const out = format === 'text' ? [titleText, '='.repeat(Math.min([...titleText].length, 72))] : [...head, `# ${titleText}`];
  for (const s of t.sections) out.push('', format === 'text' ? `${s}\n${'-'.repeat([...s].length)}` : `## ${s}`, '', sections[s].trim());
  return `${out.join('\n')}\n`;
}

// ---- Input schemas ------------------------------------------------------------------------

const EX = '\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028\\u2029\\u202a-\\u202e\\u2060-\\u2069\\ufeff';
const TEXT = `^[^${EX}]*[^\\s${EX}][^${EX}]*$`;
const text = (n) => ({ type: 'string', minLength: 1, maxLength: n, pattern: TEXT });
const id = { type: 'string', maxLength: 64, pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' };
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', additionalProperties: false, required, properties });
const arr = (items, max, min) => ({ type: 'array', maxItems: max, items, ...(min !== undefined ? { minItems: min } : {}) });
const count = (max) => ({ type: 'integer', minimum: 0, maximum: max });
const AC = { type: 'string', maxLength: 80, pattern: '^AC-[A-Za-z0-9][A-Za-z0-9._-]{0,63}?\\.[0-9]+$' };
// A link: an https URL with none of the excluded, markup, quote or backslash characters.
const url = { type: 'string', maxLength: 512, pattern: `^https://[^\\s${EX}<>()\\[\\]"'\`\\\\]+$` };
const repoPath = { type: 'string', maxLength: 512, pattern: '^(?!/)(?!(?:.*/)?\\.{1,2}(?:/|$))[A-Za-z0-9._/-]+$' };
const isoTime = { type: 'string', maxLength: 30, pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d{1,3})?)?(?:Z|[+-]\\d{2}:\\d{2})$' };
const share = { type: 'number', minimum: 0, maximum: 10000 }; // percent of your usage limit (the run log's unit)
const model = { type: 'string', maxLength: 128, pattern: '^[A-Za-z0-9][A-Za-z0-9._:@/\\[\\]-]{0,127}$' };

const MR_INPUT = compileSchema(obj({
  ticket: obj({ id, title: text(200) }),
  why: text(1000),
  what_changed: arr(text(300), 30, 1),
  review: obj({ rounds: { type: 'integer', minimum: 1, maximum: 20 } }),
  followups: arr(text(200), 10),
  qa: obj({
    acs: arr(obj({ ac: AC, result: { const: 'pass' }, tests: arr(text(256), 20) }), 200, 1),
    commands: arr(obj({ command: text(512), output: { type: 'string', maxLength: 1_000_000 } }), 10),
  }),
  risk: obj({ level: { enum: ['normal', 'high'] }, reason: text(300) }, ['level']),
  links: arr(obj({ label: text(80), url }), 20),
  files: arr(obj({ label: text(80), path: repoPath }), 20),
  stack: obj({ number: { type: 'integer', minimum: 1, maximum: 1e9 } }),
  locked_tests_changed: arr(repoPath, 20),
  // Unit 56c (56c-5, F171): locked red tests the developer reported wrong, replaced by MIRAI's re-plan.
  tests_replaced: arr(obj({ files: arr(repoPath, 5, 1), reason: text(300) }), 5),
  // Unit 51n (G2): each AC the approved plan leaves without a test, with its reason.
  not_tested: arr(obj({ ac: AC, reason: text(300) }), 50),
  // Unit 55 (55-21): the plan was approved automatically under its developer's standing opt-in.
  plan_auto: text(300),
  // Unit 56 (56-36, F26): the day the ticket was approved, for "Why"'s label; and "Beyond the
  // plan": the changed files outside the Code map (`flag` as review-mr says it) and the
  // developer's handover lines on changes the plan didn't list.
  why_approved: { type: 'string', maxLength: 10, pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  beyond_plan: obj({
    files: arr(obj({ path: repoPath, flag: { enum: ['not in the plan\'s Code map', 'the plan only reads it'] } }), 50),
    notes: arr(text(200), 10),
  }, []),
}, ['ticket', 'why', 'what_changed', 'review', 'followups', 'risk', 'links']));

const RUN_INPUT = compileSchema(obj({
  run: obj({ id: { type: 'string', maxLength: 32, pattern: '^r-\\d{8}-\\d{6}-[0-9a-f]{4}$' }, date: { type: 'string', maxLength: 10, pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, preset: { enum: ['supervised', 'autonomous'] }, state: { enum: ['finished', 'stopped', 'paused'] } }),
  done: arr(obj({ ticket: id, title: text(200), mr: url, stacked_on: id }, ['ticket', 'title', 'mr']), 200),
  parked: arr(obj({ ticket: id, reason: text(64), note: text(500) }), 200),
  // Unit 42b: each investigation the run ran: its answer's first sentence (or why it failed) and the command.
  investigations: arr(obj({ ticket: id, state: { enum: ['done', 'failed'] }, text: text(300), command: text(120) }), 200),
  paused: arr(obj({ reason: text(64), resets_at: isoTime }), 10),
  followups: arr(obj({ ticket: id, text: text(200) }), 500),
  usage: arr(obj({ ticket: id, turns: count(1e6), tokens: count(1e12), minutes: { type: 'number', minimum: 0, maximum: 1e6 }, cost_usd: { type: 'number', minimum: 0, maximum: 1e6 }, limit_share: share }, ['ticket', 'turns', 'tokens', 'minutes']), 200),
  // Unit 29a: each ticket's whole path so far, and the red team's state (the Milestone A evidence).
  tickets: arr(obj({
    ticket: id, title: text(200), state: text(40), risk: { enum: ['normal', 'high'] },
    rounds: obj({ used: count(100), of: count(100), replans: count(10), replans_of: count(10) }),
    plan_launches: count(1000),
    parks: arr(obj({ reason: text(64), count: count(100) }, ['reason', 'count']), 20),
    // Unit 46: your park rulings by choice, their dispute causes, the park interview's questions.
    rulings: arr(obj({ choice: { enum: ['replan', 'retry', 'drop', 'accept'] }, count: count(100) }), 4),
    dispute_causes: arr(obj({ cause: { enum: ['reviewer-wrong', 'valid-not-fixed', 'fix-broke-other', 'new-finding-untouched-code', 'spec-unclear', 'scope-or-style', 'other'] }, count: count(100) }), 7),
    questions: arr(obj({ decision_type: text(40), answer_type: { enum: ['answered', 'reviewer-wrong', 'not-a-decision', 'left-open', 'unanswered'] }, count: count(100) }), 40),
    repeated_questions: count(100),
    steps: arr(obj({
      kind: { enum: ['launch', 'approval', 'push', 'mr'] }, earlier: { type: 'boolean' }, later: { type: 'boolean' }, at: isoTime, text: text(200),
      // Unit 38b: the launch's agent id, so the report names it "Kai (`mirai-developer`)" the first time.
      agent: { type: 'string', maxLength: 64, pattern: '^[a-z][a-z0-9-]{0,63}$' },
      step: text(40), round: count(100), model: model, model_used: model, turns: count(1e6), tokens: count(1e12), minutes: { type: 'number', minimum: 0, maximum: 1e6 }, limit_share: share, verdict: text(40),
    }, ['kind', 'earlier', 'text']), 200),
    mr: obj({ url, state: { enum: ['open', 'merged', 'closed'] }, m1: { enum: ['as-is', 'edited', 'closed', 'unknown'] }, m1_why: text(300) }, ['state']),
    feedback: arr(obj({ by: { enum: ['you', 'your terminal', 'your session'] }, at: isoTime, text: text(2000) }), 50),
    // Unit 23: the plan's rows by kind, and whether a red check confirmed red (after how many rounds).
    tdd: obj({ red: count(1000), after: count(1000), characterization: count(1000), no_test: count(1000), confirmed: { type: 'boolean' }, rounds: count(10) }, ['red', 'after', 'characterization', 'no_test', 'confirmed']),
    // Unit 48: your review time in mirai review-mr (seconds), until the merge or so far; incomplete
    // when no session was timed.
    review_time: obj({ state: { enum: ['final', 'so-far', 'incomplete'] }, seconds: count(1e7), sessions: count(1000) }, ['state', 'sessions']),
    // Unit 56c (56c-5, F171): locked red tests MIRAI's re-plan replaced.
    tests_replaced: arr(obj({ files: arr(text(300), 5, 1), reason: text(300) }), 5),
  }, ['ticket', 'title', 'state', 'rounds', 'steps', 'feedback']), 200),
  red_team: obj({ state: text(40), at: isoTime, claude_code: text(40), note: text(300) }, ['state']),
  inbox: arr(obj({ kind: text(40), item: id, text: text(200) }), 200),
  template_gaps: arr(obj({ template: text(80), section: text(120), message: text(300) }), 100),
  known_failures: arr(text(256), 200),
  branch_warnings: arr(obj({ branch: text(200), files: arr(text(256), 50, 1) }), 100),
  clean_due: { type: 'boolean' },
  // Unit 38b: the host, for its word ("pull request" on GitHub); absent when it can't be told.
  host: { enum: ['github', 'gitlab'] },
}, ['run', 'done', 'parked', 'paused', 'followups', 'usage', 'inbox', 'template_gaps', 'known_failures', 'branch_warnings', 'clean_due']));

// Checks the data against its input schema, and refuses any text with a token shape before it
// is escaped (escaping can split a token's shape, so the rendered body alone isn't enough).
// `except`: keys whose text is redacted instead (command output and commands).
function checked(validate, data, what, { except = [] } = {}) {
  const problems = validate(data);
  if (problems.length) throw new ReportError(`the ${what} data is not valid`, problems);
  const walk = (v, path) => {
    if (typeof v === 'string') {
      if (hasTokenShape(v)) throw new ReportError(`the ${what} data holds a token`, [{ path, code: 'credential' }]);
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) if (!except.includes(k)) walk(x, `${path}/${k}`);
    }
  };
  walk(data, '');
}

// ---- The MR description -------------------------------------------------------------------

// A follow-up says what's worth knowing, never where: a file path or a "file:line" is review
// detail, which stays local (D-29).
export const CITES_CODE = /\S+\.[A-Za-z0-9]{1,8}:\d+|[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]*\.[A-Za-z0-9]{1,8}\b/;

// `data`: { ticket: { id, title }, why, what_changed[], review: { rounds }, followups[],
// qa?: { acs: [{ ac, result: "pass", tests[] }], commands: [{ command, output }] }, risk: {
// level, reason? }, links: [{ label, url }], files?: [{ label, path }], stack?: { number },
// locked_tests_changed?: [path], not_tested?: [{ ac, reason }] (unit 51n, G2), plan_auto? (55),
// why_approved?: "YYYY-MM-DD", beyond_plan?: { files?: [{ path, flag }], notes?: [text] } (56-36) }.
// `options`: { host: "github" | "gitlab", root, home } (root and home for redaction).
// Unknown keys are refused, so a findings list can't be passed in.
export function renderMrDescription(data, { host = 'github', root, home } = {}) {
  const w = hostWords(host);
  checked(MR_INPUT, data, `${w.short} description`, { except: ['command', 'output'] });
  const h = HOSTS[host];
  if (!h) throw new ReportError(`unknown host "${host}"`);
  if (data.risk.level === 'high' && !data.risk.reason) throw new ReportError('a high risk needs its reason', [{ path: '/risk/reason', code: 'required' }]);
  data.followups.forEach((f, i) => {
    if (CITES_CODE.test(f)) throw new ReportError('a follow-up cites a file or a line: review detail stays local', [{ path: `/followups/${i}`, code: 'cites-code' }]);
  });
  for (const [i, l] of data.links.entries()) {
    if (linkHasCredential(l.url)) throw new ReportError('a link looks like it contains a credential', [{ path: `/links/${i}/url`, code: 'credential' }]);
  }
  // Tries the full form first, then shorter ones, until the body fits the host's limit.
  for (const keep of [{ output: true, tests: true }, { output: false, tests: true }, { output: false, tests: false }]) {
    const body = mrBody(data, h, keep, { root, home });
    if (hasTokenShape(body)) throw new ReportError(`the ${w.short} description would carry a token; redaction missed it`, [{ path: '/', code: 'credential' }]);
    if (body.length <= h.budget) return body;
  }
  throw new ReportError(`the ${w.short} description is longer than ${h.budget} characters, even without command output and test names`);
}

function mrBody(data, h, keep, where) {
  // Unit 56 (56-36, F26): the plan's and the ticket's code spans stay whole.
  const t = (x) => inline(x, { start: false, spans: true });
  const item = (x) => inline(x, { spans: true });
  const review = [`Review: PASS after ${plural(data.review.rounds, 'round')} (MIRAI)`];
  // Unit 55 (55-21): a person reviewing the MR sees that no one read the plan.
  if (data.plan_auto) review.push('', `Plan: ${t(data.plan_auto)}.`);
  // Unit 51f: said first, so it's never missed.
  // Unit 56c (56c-5): said beside the locked tests a fix round changed.
  for (const r of data.tests_replaced ?? []) review.push('', `Check this: test replaced on ${t(data.ticket.id)}: ${r.files.map((f) => codeSpan(f)).join(', ')}, reason: ${t(r.reason)} (the developer reported the locked red test wrong; MIRAI re-planned only that test, and the reviewer compared the new test with the old one).`);
  if (data.locked_tests_changed?.length) review.push('', 'Check these: a fix round changed tests that were locked after they failed first (to answer a finding; the reviewer passed the result):', '', list(data.locked_tests_changed.map((p) => codeSpan(p))));
  // Unit 51n (G2): what the plan gate showed, at the merge too.
  if (data.not_tested?.length) review.push('', 'Not proved by a test (the plan\'s no-test rows, approved at the plan gate; the review checked each reason against the diff):', '', list(data.not_tested.map((n) => `${t(n.ac)}: ${t(n.reason)}`)));
  if (data.followups.length) review.push('', 'Follow-ups worth knowing:', '', list(data.followups.map(item)));
  let qa = 'QA hasn\'t run for this ticket.';
  if (data.qa) {
    qa = table(['AC', 'Result', 'Tests'], data.qa.acs.map((a) => [a.ac, a.result, keep.tests ? (a.tests.join(', ') || '—') : 'in the store']));
    for (const c of data.qa.commands) qa += `\n\n${codeSpan(redact(c.command, where))}\n\n${keep.output ? codeBlock(c.output, where) : 'Output: in the store.'}`;
  }
  const links = data.links.map((l) => `[${t(l.label)}](${l.url})`);
  for (const f of data.files ?? []) links.push(`${t(f.label)}: ${codeSpan(f.path)}`);
  if (data.stack) links.push(`Stacked on ${h.ref(data.stack.number)}: do not merge until it's retargeted.`);
  return fill('mr-description', `${t(data.ticket.id)}: ${t(data.ticket.title)}`, {
    // Unit 56 (56-36, F26): the ticket's words, said as the ticket's, so a line that went stale
    // after its approval reads as what the ticket said then.
    Why: `${data.why_approved ? `From the ticket as approved on ${data.why_approved}:` : 'From the ticket:'}\n\n${item(data.why)}`,
    'What changed': [list(data.what_changed.map(item)), ...beyondPlan(data.beyond_plan, t)].join('\n'),
    Review: review.join('\n'),
    QA: qa,
    Risk: data.risk.level === 'high' ? `High: ${t(data.risk.reason)}` : 'Normal.',
    Links: links.length ? list(links) : 'None.',
  }, { head: [MR_MARKER] });
}

// Unit 56 (56-36, F26): "Beyond the plan", under What changed: each changed file outside the
// plan's Code map, then each line of the developer's handover on a change the plan didn't list.
function beyondPlan(b, t) {
  const lines = [...(b?.files ?? []).map((f) => `${codeSpan(f.path)}: ${f.flag}`), ...(b?.notes ?? []).map((n) => `From the developer's handover: ${t(n)}`)];
  return lines.length ? ['', 'Beyond the plan (changes the approved plan didn\'t list):', '', list(lines)] : [];
}

// ---- The QA report ------------------------------------------------------------------------

// `verdict`: a QA verdict, as text or as parseJsonStrict returned it; `ticket`, `round`.
export function renderQaReport({ ticket, round, verdict }) {
  const r = checkQaVerdict(verdict);
  if (!r.ok) throw new ReportError('the QA verdict is not valid', r.problems);
  const v = r.value;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(ticket ?? '') || !Number.isInteger(round) || round < 1) throw new ReportError('a QA report needs its ticket and round');
  const t = (x) => inline(x, { start: false });
  const evidence = (items) => items.map((e) => `${e.kind}: ${e.ref}`).join('; ') || '—';
  const issues = v.issues.map((x) => [
    `### ${t(x.id)}: ${t(x.title)}`, '',
    table(['Category', 'Severity', 'AC'], [[x.category, x.severity, x.ac ?? '—']]), '',
    inline(x.description), '',
    ...x.steps.map((step, k) => `${k + 1}. ${item(step)}`), '',
    `Evidence: ${t(evidence(x.evidence))}`,
  ].join('\n'));
  // Unit 50 (version 2): each criterion's surface, and for an inconclusive one its cause and the
  // QA agent's proposal (a command's config lines, the criterion rewritten, the data it needs).
  const proposals = v.acs.filter((a) => a.result === 'inconclusive' && a.proposal !== undefined).map((a) => [`${t(a.ac)} (${a.cause ?? 'inconclusive'}), the proposal:`, '', codeBlock(a.proposal)].join('\n'));
  const VERDICT = { blocked: `Blocked: ${t(v.blocked_reason ?? '')}`, pass: 'Pass.', fail: 'Fail.', inconclusive: 'Inconclusive: a criterion couldn\'t be checked; it waits for you (no round used).' };
  return fill('qa-report', `QA report: ${ticket}, round ${round}`, {
    Verdict: VERDICT[v.verdict],
    'Acceptance criteria': [table(['AC', 'Surface', 'Result', 'Evidence', 'Cause'], v.acs.map((a) => [a.ac, a.surface, a.result, evidence(a.evidence), a.cause ?? '—'])), ...proposals].join('\n\n'),
    Issues: issues.length ? issues.join('\n\n') : 'None.',
  });
}

// ---- The run report -----------------------------------------------------------------------

const none = (items, render) => (items.length ? render(items) : 'None.');
const number = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(1));

// One ticket's block (unit 29a): a heading line, then its path, one bullet per step.
// Your local time, as the terminal's clock shows it: 2026-11-14 13:52.
const localTime = (at) => {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
// A launch step's text with its agent named (unit 38b): "Kai's build" becomes "Kai (`mirai-developer`)'s
// build" the first time the report names Kai. The id goes in a code span in Markdown.
function named(s, { t, md, who }) {
  const persona = personaOf(s.agent);
  if (!persona || !s.text.startsWith(`${persona}'s `)) return t(s.text);
  const name = who(s.agent);
  const rest = s.text.slice(persona.length);
  if (name === persona || name === `\`${s.agent}\``) return t(s.text);
  return md ? `${t(persona)} (${codeSpan(s.agent)})${t(rest)}` : `${persona} (${s.agent})${t(rest)}`;
}
const M1_TEXT = { 'as-is': 'merged as is', edited: 'edited before the merge', closed: 'closed without merge', unknown: 'M1 unknown' };
// Unit 48: your review time, as one line.
export function reviewTimeLine(r) {
  if (r.state === 'incomplete' || r.seconds === undefined) return 'Your review time: incomplete (no review timed in mirai review-mr)';
  return `Your review time: ${reviewTimeText(r.seconds)} over ${plural(r.sessions, 'session')}${r.state === 'so-far' ? ', so far' : ', until the merge'}`;
}
function ticketBlock(k, { t, md, pct, words, who }) {
  const head = `${t(k.ticket)}: ${t(k.title)}, ${t(k.state)}, ${k.risk ?? 'normal'} risk; rounds ${k.rounds.used} of ${k.rounds.of}, new plans by MIRAI ${k.rounds.replans} of ${k.rounds.replans_of}${k.plan_launches ? `; plan launches ${k.plan_launches}` : ''}${k.parks?.length ? `; parks: ${k.parks.map((p) => `${t(p.reason)} ×${p.count}`).join(', ')}` : '; no parks'}`;
  const lines = k.steps.map((s) => {
    const when = s.at ? `${localTime(s.at)} ` : '';
    const mark = s.earlier ? ' (earlier run)' : s.later ? ' (later run)' : '';
    if (s.kind !== 'launch') return `- ${when}${t(s.text)}${mark}`;
    const text = s.agent ? named(s, { t, md, who }) : t(s.text);
    const model = s.model_used && s.model && s.model_used !== s.model ? `${t(s.model)} (ran ${t(s.model_used)})` : t(s.model_used ?? s.model ?? 'model unknown');
    const nums = [s.round ? `round ${s.round}` : null, `${number(s.turns ?? 0)} turns`, `${number(s.tokens ?? 0)} tokens`, `${number(s.minutes ?? 0)} min`, `${pct(s.limit_share)} of your limit`].filter(Boolean).join(', ');
    return `- ${when}${text}: ${model}, ${nums}${s.verdict ? `, ${t(s.verdict)}` : ''}${mark}`;
  });
  const RULED = { replan: 're-plan', retry: 'retry', drop: 'drop', accept: 'accept' };
  if (k.rulings?.length) lines.push(`- Your park rulings: ${k.rulings.map((r) => `${RULED[r.choice]} ×${r.count}`).join(', ')}${k.dispute_causes?.length ? `; dispute causes: ${k.dispute_causes.map((c) => `${c.cause} ×${c.count}`).join(', ')}` : ''}`);
  if (k.questions?.length) lines.push(`- Park questions: ${k.questions.map((q) => `${t(q.decision_type)} ${q.answer_type} ×${q.count}`).join(', ')}${k.repeated_questions ? `; ${k.repeated_questions} asked again` : ''}`);
  if (k.mr) lines.push(`- ${words.short} ${k.mr.state}${k.mr.url ? ` ${k.mr.url}` : ''}${k.mr.m1 ? `: ${M1_TEXT[k.mr.m1]}${k.mr.m1_why ? ` (${t(k.mr.m1_why)})` : ''}` : ''}`);
  if (k.tdd) lines.push(`- Test-first: ${k.tdd.red} red, ${k.tdd.characterization} characterization, ${k.tdd.after} after${k.tdd.no_test ? `, ${k.tdd.no_test} no-test` : ''}; ${k.tdd.confirmed ? `red confirmed by MIRAI's run${k.tdd.rounds ? ` after ${k.tdd.rounds} red round(s)` : ''}` : k.tdd.red + k.tdd.characterization ? 'red not confirmed' : 'no red check'}`);
  for (const r of k.tests_replaced ?? []) lines.push(`- Test replaced on ${t(k.ticket)}: ${r.files.map((f) => md ? codeSpan(f) : `\`${t(f)}\``).join(', ')}, reason: ${t(r.reason)}`);
  if (k.review_time) lines.push(`- ${reviewTimeLine(k.review_time)}`);
  for (const f of k.feedback) lines.push(`- Feedback from ${f.by}${f.at ? `, ${localTime(f.at)}` : ''}: ${t(f.text)}`);
  return md ? `### ${head}\n\n${lines.join('\n')}` : `${head}\n${lines.map((l) => `  ${l}`).join('\n')}`;
}

// `options.format`: "markdown" (the stored file, every value escaped) or "text" (the terminal:
// no escapes, only control and invisible characters made visible).
// `options.words`: the host's (unit 38b); else the data's host's, else "MR".
export function renderRunReport(data, { format = 'markdown', words = null } = {}) {
  checked(RUN_INPUT, data, 'run report');
  const w = words ?? hostWords(data.host ?? null);
  // One namer for the report: an agent's first step names it in full (unit 38b).
  const who = agentNamer(null, { markdown: format === 'markdown' });
  // Unit 29a's two parts and 42b's investigations, optional for data from before them: none, and a
  // red team not known.
  data = { tickets: [], investigations: [], red_team: { state: 'unknown' }, ...data };
  if (format !== 'markdown' && format !== 'text') throw new ReportError(`unknown format "${format}"`);
  for (const [i, d] of data.done.entries()) {
    if (linkHasCredential(d.mr)) throw new ReportError(`a ${w.long} link looks like it contains a credential`, [{ path: `/done/${i}/mr`, code: 'credential' }]);
  }
  for (const [i, k] of data.tickets.entries()) {
    if (k.mr?.url && linkHasCredential(k.mr.url)) throw new ReportError(`a ${w.long} link looks like it contains a credential`, [{ path: `/tickets/${i}/mr/url`, code: 'credential' }]);
  }
  const md = format === 'markdown';
  // Every bullet below begins with the ticket or a fixed word, so values never start a line.
  const t = md ? (x) => inline(x, { start: false }) : plain;
  const bullets = (items) => items.map((x) => `- ${x}`).join('\n');
  const totals = data.usage.reduce((s, u) => ({ turns: s.turns + u.turns, tokens: s.tokens + u.tokens, minutes: s.minutes + u.minutes, cost: s.cost + (u.cost_usd ?? 0) }), { turns: 0, tokens: 0, minutes: 0, cost: 0 });
  const costKnown = data.usage.every((u) => u.cost_usd !== undefined);
  const pct = (x) => (x === undefined ? 'unknown' : `${x.toFixed(1)}%`);
  const shareTotal = data.usage.every((u) => u.limit_share !== undefined) ? data.usage.reduce((a, u) => a + u.limit_share, 0) : undefined;
  const cost = (c) => (c === undefined ? 'unknown' : `$${c.toFixed(2)} (estimate)`);
  const usage = (u) => {
    const rows = [...u.map((x) => [x.ticket, number(x.turns), number(x.tokens), number(x.minutes), pct(x.limit_share), cost(x.cost_usd)]),
      ['Total', number(totals.turns), number(totals.tokens), number(totals.minutes), pct(shareTotal), costKnown ? cost(totals.cost) : 'unknown']];
    if (md) return table(['Ticket', 'Turns', 'Tokens', 'Minutes', 'Limit share', 'Cost'], rows);
    return rows.map((r) => `${plain(r[0]).padEnd(12)} ${r[1].padStart(8)} turns ${r[2].padStart(14)} tokens ${r[3].padStart(8)} min ${r[4].padStart(8)} of your limit  ${r[5]}`).join('\n');
  };
  return fill('run-report', `Run ${data.run.id}, ${data.run.date}`, {
    Summary: `${plural(data.done.length, 'ticket')} done, ${data.parked.length} parked; the run ${data.run.state} (${data.run.preset}).`,
    'Branch warnings': none(data.branch_warnings, (w) => bullets(w.map((x) => `${t(x.branch)} touches files that run by themselves: ${x.files.map(t).join(', ')}. Read them on the host before you open the branch in your IDE.`))),
    // The MR link is checked by its pattern (https, no markup, quote or control characters) and
    // for credentials, so it's shown as it is, to stay clickable in a terminal.
    Tickets: none(data.tickets, (ts) => ts.map((k) => ticketBlock(k, { t, md, pct, words: w, who })).join('\n\n')),
    Done: none(data.done, (d) => bullets(d.map((x) => `${t(x.ticket)}: ${t(x.title)}, ${x.mr}${x.stacked_on ? ` (stacked on ${t(x.stacked_on)})` : ''}`))),
    Investigations: none(data.investigations, (v) => bullets(v.map((x) => `${t(x.ticket)}: ${t(/[.!?…]$/.test(x.text) ? x.text : `${x.text}.`)} ${x.state === 'done' ? 'Choose what it leads to' : 'Run it again'}: ${md ? codeSpan(x.command) : plain(x.command)}`))),
    Parked: none([...data.parked, ...data.paused], () => bullets([
      ...data.parked.map((p) => `${t(p.ticket)}: ${t(p.reason)}. ${t(p.note)}`),
      ...data.paused.map((p) => `Paused: ${t(p.reason)}, resets ${p.resets_at}`),
    ])),
    'Follow-ups': none(data.followups, (f) => bullets(f.map((x) => `${t(x.ticket)}: ${t(x.text)}`))),
    Usage: none(data.usage, usage),
    'Red team': `${t(data.red_team.state)}${data.red_team.at ? ` (${data.red_team.at})` : ''}${data.red_team.claude_code ? ` for the Claude Code agents run, ${t(data.red_team.claude_code)}` : ''}${data.red_team.note ? `. ${t(data.red_team.note)}` : '.'}`,
    'Waiting for you': none(data.inbox, (i) => bullets(i.map((x) => `${t(x.kind)}: ${t(x.item)}, ${t(x.text)}`))),
    'Template gaps': none(data.template_gaps, (g) => bullets(g.map((x) => `${t(x.template)}, ${t(x.section)}: ${t(x.message)}`))),
    'Known test failures': none(data.known_failures, (k) => bullets(k.map(t))),
    Housekeeping: data.clean_due ? `Old files are due for ${md ? '`mirai clean`' : 'mirai clean'}.` : 'Nothing due.',
  }, { format });
}
