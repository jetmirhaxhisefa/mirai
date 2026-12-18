import { readJournal } from '../store/journal.js';
import { autoApprovalOf, autoApprovalWords } from '../run/autonomy.js';
import { reviewsOf } from '../agent/review.js';
import { readPlan } from '../agent/plan.js';
import { noTestRows, testRows } from '../agent/tdd.js';
import { readUnlocks } from '../agent/unlock.js';
import { testsReplacedOf } from '../agent/replace-tests.js';
import { readInstall } from '../agent/install.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { CITES_CODE } from '../reports/render.js';
import { blobAt } from '../store/git.js';
import { latestQa, qaPassOf } from '../agent/qa-records.js';
import { readFileSync } from 'node:fs';
import { buildRecordPath } from '../agent/build.js';
import { codeFiles } from '../proofs/hash.js';
import { e2ePathsOf } from '../config/e2e.js';
import { e2eCommitted, filesAgainstPlan } from '../review/code-map.js';

// The MR description's data (unit 27a; Jet's decision 3), for renderMrDescription: never a
// finding object, only text written for the MR.
//   - title and why: the ticket file at the shipped commit (its # heading, the first paragraph of
//     its Description);
//   - what changed: the plan's Tasks, one line each (the checkbox dropped);
//   - review: the latest review's round, and its non-blocking findings' claims as one-line
//     follow-ups; one that names a file or a line is left out and counted (review detail stays
//     local, D-29);
//   - risk: the plan's (or the ticket's); links: the ticket file's path.
// Returns { data, title, leftOut }.

const MAX_FOLLOWUPS = 10;
// One line of plain text, for the title: code spans lose their backticks, whitespace runs become
// one space.
const plainLine = (text, max) => String(text ?? '').replace(/`+([^`]*)`+/g, '$1').replace(/\s+/g, ' ').trim().slice(0, max);

// Unit 56 (56-36, F26): one line of text for the MR, its code spans kept (the renderer shows each
// as a code span; 27a stripped them, and the renderer then made "(@storybook/addon-docs," one span).
// Over `max`, it's cut at a word boundary, never inside a code span, and ends with "…" and where
// the full text is (`pointer`, e.g. "the plan, `mirai show BKT-12`").
const SPAN = /(?<!`)(`+)(?!`)[^]*?[^`]\1(?!`)/g;
// The words of a line: split at its spaces, but never at one inside a code span.
function wordsOf(line) {
  const inSpan = new Set();
  for (const m of line.matchAll(SPAN)) for (let i = m.index; i < m.index + m[0].length; i++) inSpan.add(i);
  const out = [];
  let word = '';
  for (let i = 0; i < line.length; i++) {
    if (line[i] === ' ' && !inSpan.has(i)) {
      if (word) out.push(word);
      word = '';
    } else word += line[i];
  }
  if (word) out.push(word);
  return out;
}
export function cutLine(text, max, pointer = null) {
  const whole = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (whole.length <= max) return whole;
  const tail = `… (full text: ${pointer ?? 'the store'})`;
  const room = max - tail.length;
  let out = '';
  for (const w of wordsOf(whole)) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > room) break;
    out = next;
  }
  // A first word (or code span) longer than the room: the plain text up to its last space.
  if (!out) out = plainLine(whole, Math.max(0, room)).replace(/\s+\S*$/, '');
  return `${out.replace(/[\s,;:.\-–—]+$/, '')}${tail}`.slice(0, max);
}
const oneLine = (text, max, pointer) => cutLine(text, max, pointer);

// The lines under a `## name` heading, up to the next heading of level 1 or 2; fenced code skipped.
export function section(body, name) {
  const out = [];
  let inside = false;
  let fence = null;
  for (const line of body.split('\n')) {
    const f = /^(```+|~~~+)/.exec(line);
    if (f) {
      if (fence === null) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      continue;
    }
    if (fence !== null) continue;
    if (/^#{1,2}\s/.test(line)) {
      inside = line.replace(/^##\s+/, '').trim() === name && line.startsWith('## ');
      continue;
    }
    if (inside && !/^\s*<!--.*-->\s*$/.test(line)) out.push(line);
  }
  return out;
}

const firstParagraph = (lines) => {
  const out = [];
  for (const l of lines) {
    if (l.trim() === '') {
      if (out.length) break;
      continue;
    }
    out.push(l.trim());
  }
  return out.join(' ');
};

function qaSection(store, ticket, head) {
  if (!qaPassOf(store, ticket, head)) return null;
  const acs = (latestQa(store, ticket)?.record.verdict?.acs ?? [])
    .filter((a) => a.result === 'pass' && /^AC-[A-Za-z0-9][A-Za-z0-9._-]{0,63}?\.[0-9]+$/.test(a.ac))
    .slice(0, 200)
    // A screenshot by its file name, a test by its name; a run id says nothing to a reader.
    .map((a) => ({ ac: a.ac, result: 'pass', tests: [...new Set((a.evidence ?? []).map((e) => (e.kind === 'screenshot' ? `screenshot ${String(e.ref).split('/').pop()}` : /^t-/.test(String(e.ref)) ? `${e.kind} run` : plainLine(e.ref, 200))))].slice(0, 20) }));
  return acs.length ? { acs, commands: [] } : null;
}

// Unit 51n (G2): the plan's no-test rows as [{ ac, reason }], one per AC, in order.
export function notTestedOf(plan) {
  const out = [];
  for (const n of noTestRows(testRows(plan ?? ''))) {
    for (const ac of n.acs) if (/^AC-[A-Za-z0-9][A-Za-z0-9._-]{0,63}?\.[0-9]+$/.test(ac) && !out.some((x) => x.ac === ac)) out.push({ ac, reason: plainLine(n.reason || 'no reason given', 300) });
  }
  return out.slice(0, 50);
}

// Unit 56 (56-36): the day you approved the ticket (its own approval, or its epic's that lists
// its file), "YYYY-MM-DD", or null.
export function ticketApprovedOn(events, ticket, ticketPath) {
  const e = events.filter((x) => x.type === 'approval' && x.by === 'human' && x.decision !== 'rejected'
    && ((x.kind === 'ticket' && x.item === ticket) || (x.kind === 'epic' && (x.files ?? []).some((f) => f?.path === ticketPath)))).at(-1);
  return typeof e?.ts === 'string' && /^\d{4}-\d{2}-\d{2}/.test(e.ts) ? e.ts.slice(0, 10) : null;
}

const readBuild = (store, ticket) => {
  try {
    return JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8'));
  } catch {
    return null;
  }
};

// Unit 56 (56-36, F26): "Beyond the plan": the changed files outside the Code map, by the same
// function as review-mr's flag (Ivy's e2e files exempt, 56-37), and the build handover's
// `beyond_plan` lines. Null when there is neither.
export function beyondPlanOf({ files, planText, e2ePaths = [], e2eFiles = null, notes = [] }) {
  const flagged = filesAgainstPlan({ files, planText, e2ePaths, e2eFiles }).filter((f) => f.flag).slice(0, 50).map((f) => ({ path: f.path, flag: f.flag }));
  const lines = (Array.isArray(notes) ? notes : []).filter((n) => typeof n === 'string').map((n) => plainLine(n.replace(/[\u0000-\u001f\u007f]/g, ' '), 200)).filter(Boolean).slice(0, 10);
  if (!flagged.length && !lines.length) return null;
  return { ...(flagged.length ? { files: flagged } : {}), ...(lines.length ? { notes: lines } : {}) };
}

// `base` and `config` (unit 56, 56-36): where the ticket's changes start and the trusted config
// (its code_paths and e2e_paths), for "Beyond the plan"; without a base, the build record's.
export function describeTicket({ store, ticket, head, ticketPath, base = null, config = null }) {
  const bytes = blobAt(store.checkout, head, ticketPath, store.gitEnv, { maxBytes: 256 * 1024 });
  if (bytes === null) throw Object.assign(new Error(`${ticketPath} isn't in the shipped commit`), { code: 'no-ticket-file' });
  const fm = readFrontmatter(bytes);
  const body = fm ? fm.body : bytes.toString('utf8');
  const heading = body.split('\n').find((l) => /^#\s+\S/.test(l));
  const titleText = plainLine(heading ? heading.replace(/^#\s+/, '') : ticket, 200);
  const why = oneLine(firstParagraph(section(body, 'Description')) || titleText, 1000, `the ticket, \`mirai show ${ticket}\``);

  const plan = readPlan(store, ticket) ?? '';
  const planFm = (() => {
    try {
      return readFrontmatter(plan);
    } catch {
      return null;
    }
  })();
  const tasks = section(planFm ? planFm.body : plan, 'Tasks')
    .filter((l) => /^\s*[-*]\s+/.test(l))
    .map((l) => oneLine(l.replace(/^\s*[-*]\s+(\[[ xX]\]\s+)?/, ''), 300, `the plan, \`mirai show ${ticket}\``))
    .filter(Boolean)
    .slice(0, 30);
  const installed = readInstall(store, ticket);
  // Unit 30b: the packages MIRAI installed after your approval, and the rebuild you owe your images.
  const deps = installed ? [plainLine(`Adds ${installed.rows.join(', ')} (installed by MIRAI after the plan's approval; ${installed.added?.length ?? 0} packages added to the locks). After merging, rebuild your images: docker compose build`, 600)] : [];
  const what = [...(tasks.length ? tasks : ['See the commits on this branch.']), ...deps];

  const review = reviewsOf(store, ticket).at(-1)?.record ?? {};
  const byId = new Map((review.findings ?? []).map((f) => [f.id, f]));
  const followups = [];
  let leftOut = 0;
  for (const id of review.followups ?? []) {
    const claim = oneLine(byId.get(id)?.claim, 200, `the review, \`mirai show ${ticket}\``);
    if (!claim) continue;
    if (CITES_CODE.test(claim) || followups.length >= MAX_FOLLOWUPS) {
      leftOut++;
      continue;
    }
    followups.push(claim);
  }
  if (leftOut > 0 && followups.length < MAX_FOLLOWUPS) followups.push(`${leftOut} more note${leftOut === 1 ? '' : 's'} from the review stay local (they name files or lines).`);

  const risk = planFm?.value?.risk === 'high' || fm?.value?.risk === 'high' ? 'high' : 'normal';
  const data = {
    ticket: { id: ticket, title: titleText },
    why,
    what_changed: what,
    review: { rounds: Math.max(1, Number(review.loop_round ?? review.round ?? 1) || 1) },
    followups,
    risk: risk === 'high' ? { level: 'high', reason: 'the ticket or its plan is high risk' } : { level: 'normal' },
    links: [],
    files: [{ label: 'Ticket', path: ticketPath }],
  };
  // Unit 51f (rehearsal): the QA pass that covers this commit. Without it the description said QA
  // hadn't run when it had passed.
  const qa = qaSection(store, ticket, head);
  if (qa) data.qa = qa;
  // Unit 51f: a test locked by the red check that a fix round changed is yours to look at.
  const unlocked = [...new Set(readUnlocks(store, ticket).map((u) => u.path))].slice(0, 20);
  if (unlocked.length) data.locked_tests_changed = unlocked;
  // Unit 56c (56c-5, F171): the tests MIRAI's re-plan replaced.
  const replaced = testsReplacedOf(store, ticket).slice(-5).map((r) => ({ files: r.files.slice(0, 5), reason: r.reason }));
  if (replaced.length) data.tests_replaced = replaced;
  // Unit 51n (G2): the ACs the plan leaves without a test, each with its reason, under "Not proved by a test".
  const notTested = notTestedOf(plan);
  if (notTested.length) data.not_tested = notTested;
  // Unit 55 (55-21): an automatic plan approval, said in the MR.
  let events = [];
  try {
    events = readJournal(store).events;
    const words = autoApprovalWords(autoApprovalOf(events, ticket));
    if (words) data.plan_auto = words.slice(0, 300);
  } catch {
    // the journal's own reader says what's wrong
  }
  // Unit 56 (56-36, F26): "Why" says which approval of the ticket it is from.
  const approvedOn = ticketApprovedOn(events, ticket, ticketPath);
  if (approvedOn) data.why_approved = approvedOn;
  const build = readBuild(store, ticket);
  const from = base ?? build?.base ?? null;
  let files = [];
  try {
    if (from && head) files = codeFiles(store.checkout, from, head, config?.gate?.code_paths ?? ['**'], store.gitEnv);
  } catch {
    files = [];
  }
  const beyond = beyondPlanOf({ files, planText: plan, e2ePaths: e2ePathsOf(config), e2eFiles: e2eCommitted(store, ticket, head), notes: build?.handover?.beyond_plan });
  if (beyond) data.beyond_plan = beyond;
  return { data, title: `${ticket}: ${titleText}`.slice(0, 256), leftOut };
}
