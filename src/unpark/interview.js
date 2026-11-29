import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { MiraiError, UsageError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { buildRecordPath } from '../agent/build.js';
import { planPath } from '../agent/plan.js';
import { acceptDispute, acceptedFindings, acceptFinding, addOwnerAnswers, judgedReview, openDisputes, readDisputes, reviewsOf } from '../agent/review.js';
import { canonicalPath, findingFingerprint } from '../findings/findings.js';
import { changedLines } from '../store/git.js';
import { plain } from '../status/text.js';
import { DECISION_TYPES } from '../verify/findings.js';

// The park interview (unit 46, decision 2): before you choose what happens to a parked ticket,
// MIRAI lists what is still open and asks you, one question at a time, only what a script can't
// settle. No model: the sorting, the guesses and the suggestion are fixed rules, so the same park
// always gets the same questions.
//
// - Open items: the review's open findings (the disputes the developer raised, or the last judged
//   review's blocking findings you haven't accepted), the failing checks of the last step, and the
//   plan's `(open)` lines.
// - "Needs you": a disputed finding (two agents disagree: only you can settle it), a finding whose
//   fix changes what the ticket or the plan says (its category is about scope, or it cites an ADR),
//   a plan question. "Just fix it": a failing test, a finding nobody disputed.
// - Your answer to each question is one of 44's four, for code: your answer (it becomes a finding
//   the developer must apply, signed), the reviewer is wrong (dismissed, logged as his false
//   positive, as --accept does), not a decision (a finding he must fix), leave it open (accepted as
//   it is, logged).

export const ANSWER_TYPES = Object.freeze(['answered', 'reviewer-wrong', 'not-a-decision', 'left-open']);
// The parks whose open items include the last review's findings: the loop guard's, where a review
// may be what used the rounds up.
const FINDING_PARKS = Object.freeze(['cap', 'repeat', 'no-progress', 'bad-verdict', 'budget']);
// J-3 (design/13 §2): the parks that record a dispute cause, when a review finding is still open.
export const DISPUTE_PARKS = Object.freeze(['disputed', 'cap', 'repeat', 'bad-verdict']);
export const DISPUTE_CAUSES = Object.freeze(['reviewer-wrong', 'valid-not-fixed', 'fix-broke-other', 'new-finding-untouched-code', 'spec-unclear', 'scope-or-style', 'other']);
// The parks whose retry goes back to planning (unit 30c, 61): their "retry" is a new plan.
export const PLAN_PARKS = Object.freeze(['bad-plan', 'adr-conflict']);

const SCOPE_CATEGORY = /^(?:scope|spec|requirements?|design|plan|product|behaviou?r-change)$/;
const STYLE_CATEGORY = /^(?:style|naming|format(?:ting)?|readability|nit|conventions?|docs?|comments?)$/;
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

// The open items of a park: [{ source: dispute | finding | failure | plan, id, fingerprint, … }].
export function openItems(store, ticket, { parkReason }) {
  const items = [];
  const seen = new Set();
  const add = (item) => {
    if (seen.has(item.fingerprint)) return;
    seen.add(item.fingerprint);
    items.push(item);
  };
  if (parkReason === 'disputed') {
    const d = readDisputes(store, ticket);
    for (const x of openDisputes(d)) add({ source: 'dispute', id: x.id, fingerprint: x.fingerprint ?? findingFingerprint(x.finding ?? {}), finding: x.finding ?? {}, reason: x.reason ?? null, review: d.review ?? null });
  }
  if (FINDING_PARKS.includes(parkReason)) {
    const j = judgedReview(reviewsOf(store, ticket));
    const dropped = new Set(acceptedFindings(store, ticket).map((a) => a.fingerprint));
    if (j?.record.outcome === 'changes') {
      for (const f of j.record.findings) {
        const fingerprint = f.fingerprint ?? findingFingerprint(f);
        if (f.severity === 'blocking' && !dropped.has(fingerprint)) add({ source: 'finding', id: f.id, fingerprint, finding: f, review: j.n });
      }
    }
  }
  // The last step's failing checks, when it ended on them (MIRAI's own run, never the agent's word).
  const build = readJson(buildRecordPath(store, ticket));
  if (build?.outcome === 'checks-failed') {
    for (const run of build.tests?.runs ?? []) {
      if (run.verdict !== 'fail') continue;
      for (const f of (run.failing ?? []).slice(0, 50)) {
        const id = `${run.name}:${f.id ?? f.name ?? '?'}`;
        add({ source: 'failure', id, fingerprint: sha256(`failure\0${id}`), message: f.message ?? null });
      }
    }
  }
  // The plan's open questions: a line that says `(open)`, the mark 44 uses for a decision waiting
  // for its owner.
  let plan = null;
  try {
    plan = readFileSync(planPath(store, ticket), 'utf8');
  } catch {
    plan = null;
  }
  if (plan) {
    plan.split('\n').forEach((line, i) => {
      if (!/\(open\)/i.test(line)) return;
      const text = line.replace(/^[\s>*+|-]+/, '').trim().slice(0, 300);
      add({ source: 'plan', id: `plan-L${i + 1}`, fingerprint: sha256(`plan\0${text}`), text });
    });
  }
  return items;
}

// Which items only you can decide.
export function needsYou(item) {
  if (item.source === 'dispute' || item.source === 'plan') return true;
  if (item.source !== 'finding') return false;
  return item.finding?.basis?.kind === 'adr' || SCOPE_CATEGORY.test(item.finding?.category ?? '');
}
export function sortItems(items) {
  return { needs: items.filter(needsYou), fix: items.filter((x) => !needsYou(x)) };
}

// The question's decision type (44's DECISION_TYPES): what kind of decision it is, from the
// finding's basis and category.
export function decisionTypeOf(item) {
  if (item.source === 'plan') return 'other';
  const f = item.finding ?? {};
  if (SCOPE_CATEGORY.test(f.category ?? '')) return 'scope';
  const kind = f.basis?.kind;
  const type = kind === 'ac' ? 'scope' : kind === 'adr' ? 'conflict' : kind === 'rule' ? 'trade-off' : 'other';
  return DECISION_TYPES.includes(type) ? type : 'other';
}

// MIRAI's guess and its reason, by fixed rules (the mirai-interview format asks for both).
export function guessOf(item) {
  if (item.source === 'plan') return { letter: 'A', why: 'the plan waits for this answer, and only you can give it' };
  const f = item.finding ?? {};
  if (item.source === 'finding') return { letter: 'A', why: 'fixing it changes what the ticket or the plan says, which is yours to decide' };
  if (f.basis?.kind === 'ac' || f.basis?.kind === 'repro') return { letter: 'C', why: `it cites ${f.basis.kind === 'ac' ? f.basis.ref : 'a repro'}, which the approved ticket already decides: the fix is the developer's` };
  if (f.basis?.kind === 'adr' || f.basis?.kind === 'rule') return { letter: 'C', why: `it cites ${f.basis.ref}, a rule already accepted: the fix is the developer's` };
  return { letter: 'B', why: 'it cites no AC, ADR or rule, so nothing approved backs it' };
}

const LETTERS = { A: 'answered', B: 'reviewer-wrong', C: 'not-a-decision', D: 'left-open' };

// The questions for the "needs you" items, numbered Q-1, Q-2, …
export function questionsOf(items, { ticket, parkSeq, events = [], roundsUsed = 0 } = {}) {
  return items.map((item, i) => {
    const earlier = events.filter((e) => e.type === 'park_question' && e.ticket === ticket && e.fingerprint === item.fingerprint).at(-1);
    return {
      question_id: `Q-${i + 1}`, item, decision_type: decisionTypeOf(item), source: item.source === 'plan' ? 'plan' : item.source,
      guess: guessOf(item), rounds_used: roundsUsed, park_seq: parkSeq, ...(earlier ? { repeat_of: earlier.seq } : {}),
    };
  });
}

// One question as you read it: the item, its four options, the guess and its reason.
export function questionText(q, who) {
  const it = q.item;
  const rex = who('mirai-reviewer');
  const kai = who('mirai-developer');
  const head = it.source === 'plan'
    ? `${q.question_id} (${q.decision_type}): the plan leaves this open: ${plain(it.text)}`
    : `${q.question_id} (${q.decision_type}): ${plain(it.id)}: ${plain(it.finding?.claim ?? '')} (${plain(it.finding?.file ?? '?')}:${it.finding?.line ?? '?'})${it.finding?.basis ? `, citing ${plain(it.finding.basis.kind)} ${plain(it.finding.basis.ref)}` : ''}`;
  const lines = [head];
  if (it.source === 'dispute' && it.reason) lines.push(`  ${kai} disputes it: ${plain(it.reason)}`);
  if (q.repeat_of) lines.push(`  (asked before, at journal seq ${q.repeat_of})`);
  lines.push(
    '  A: your answer (you type it; it goes to the developer as a finding he must apply)',
    `  B: ${it.source === 'plan' ? 'the plan is wrong to ask it' : `${rex} is wrong`}`,
    '  C: not a decision, just fix it',
    '  D: leave it open and accept it',
    `  Guess: ${q.guess.letter}, because ${q.guess.why}`,
  );
  return `${lines.join('\n')}\n`;
}

// Asks each question in turn. Enter takes the guess; A asks for your words. Returns
// [{ ...question, answer_type, text? }].
export async function askQuestions(prompter, io, questions, who) {
  const out = [];
  for (const q of questions) {
    io.stdout.write(`\n${questionText(q, who)}`);
    let letter = null;
    for (let tries = 0; tries < 3 && !letter; tries++) {
      const a = (await prompter.ask(`answer (A, B, C or D; Enter takes the guess, ${q.guess.letter}): `)).toUpperCase();
      const pick = a === '' ? q.guess.letter : a;
      if (LETTERS[pick]) letter = pick;
      else io.stdout.write('  one of A, B, C or D\n');
    }
    if (!letter) throw new UsageError(`no answer to ${q.question_id}; nothing was written`, 'run it again and answer with a letter');
    const answer_type = LETTERS[letter];
    let text;
    if (answer_type === 'answered') {
      text = await prompter.ask('your answer (one line): ');
      if (!/\S/.test(text) || text.length > 1000) throw new UsageError(`your answer to ${q.question_id} is one line of at most 1000 characters; nothing was written`);
    }
    out.push({ ...q, answer_type, ...(text !== undefined ? { text } : {}) });
  }
  return out;
}

// MIRAI's suggestion from your answers (decision 4): re-plan when an answer changes an AC or the
// plan (and the ticket still has its re-plan); retry otherwise, with 1 round when every question
// got a clear answer, else the ticket's normal rounds. Rounds only for a loop-guard park.
export function suggest({ parkReason, answered = [], questions = [], loopParked = false, normalRounds = 2, replansLeft = true }) {
  const changes = answered.some((a) => a.answer_type === 'answered' && (a.source === 'plan' || a.decision_type === 'scope'));
  if (changes && replansLeft && !PLAN_PARKS.includes(parkReason)) {
    return { choice: 'replan', ...(loopParked ? { rounds: normalRounds } : {}), why: 'an answer changes an AC or the plan' };
  }
  if (PLAN_PARKS.includes(parkReason)) return { choice: 'retry', why: 'retry here is a new plan that reads your note' };
  const clear = questions.length > 0 && answered.length === questions.length && answered.every((a) => a.answer_type !== 'left-open') && !changes;
  const why = clear ? 'every open item got a clear answer' : questions.length ? 'an item stays open or changes scope' : 'nothing needed a decision';
  return { choice: 'retry', ...(loopParked ? { rounds: clear ? 1 : normalRounds } : {}), why };
}

// ---- The dispute cause (J-3; design/13 §2) ------------------------------------------------------

// The open review findings of a park that records a dispute cause, with their history:
// [{ id, fingerprint, first_round, lines_changed?, ruling, item }].
export function disputeFindings(store, ticket, items, answered = []) {
  const review = items.filter((x) => x.source === 'dispute' || x.source === 'finding');
  if (!review.length) return [];
  const reviews = reviewsOf(store, ticket);
  const first = reviews[0]?.record?.commit ?? null;
  const build = readJson(buildRecordPath(store, ticket));
  const head = build?.head ?? build?.commit ?? reviews.at(-1)?.record?.commit ?? null;
  let files = null;
  if (first && head && first !== head) {
    try {
      files = changedLines(store.checkout, first, head, store.gitEnv, { near: true }).files;
    } catch {
      files = null;
    }
  }
  return review.map((x) => {
    const raised = reviews.find((r) => (r.record.findings ?? []).some((f) => (f.fingerprint ?? findingFingerprint(f)) === x.fingerprint));
    const f = x.finding ?? {};
    let changed;
    if (first && head && first === head) changed = false;
    else if (files && typeof f.file === 'string' && Number.isInteger(f.line)) {
      const file = files.find((y) => canonicalPath(y.path) === canonicalPath(f.file));
      changed = Boolean(file && (file.added.includes(f.line) || file.near.has(f.line)));
    }
    const ruling = answered.find((a) => a.item.fingerprint === x.fingerprint)?.answer_type ?? 'not-a-decision';
    return { id: x.id, fingerprint: x.fingerprint, first_round: raised?.n ?? x.review ?? 1, ...(changed !== undefined ? { lines_changed: changed } : {}), ruling, item: x };
  });
}

// The script's pick of the cause, from the findings' history and your rulings, first match wins.
export function proposeCause(findings, answered = []) {
  if (!findings.length) return null;
  if (findings.some((f) => f.ruling === 'reviewer-wrong')) return 'reviewer-wrong';
  if (answered.some((a) => a.answer_type === 'answered' && a.decision_type === 'scope')) return 'spec-unclear';
  if (findings.every((f) => STYLE_CATEGORY.test(f.item.finding?.category ?? ''))) return 'scope-or-style';
  if (findings.some((f) => f.first_round === 1)) return 'valid-not-fixed';
  if (findings.some((f) => f.first_round > 1 && f.lines_changed === true)) return 'fix-broke-other';
  if (findings.some((f) => f.first_round > 1 && f.lines_changed === false)) return 'new-finding-untouched-code';
  return 'other';
}

// The cause and the per-finding fields in your terminal: the proposal accepted with Enter or
// changed; per finding, whether a test could have decided it (y/n) and the document at fault.
export async function askCause(prompter, io, findings, proposed) {
  io.stdout.write(`\nThe dispute's cause (for the review after the MVP), MIRAI's pick from the findings' history: ${proposed}\n  one of: ${DISPUTE_CAUSES.join(', ')}\n`);
  const typed = await prompter.ask(`cause (Enter accepts ${proposed}): `);
  const cause = typed === '' ? proposed : typed;
  if (!DISPUTE_CAUSES.includes(cause)) throw new UsageError(`"${plain(cause.slice(0, 40))}" isn't a dispute cause; nothing was written`, `one of ${DISPUTE_CAUSES.join(', ')}`);
  const out = [];
  for (const f of findings) {
    io.stdout.write(`  ${plain(f.id)}: first raised in round ${f.first_round}${f.lines_changed === undefined ? '' : `, its lines ${f.lines_changed ? 'changed' : 'didn\'t change'} since round 1`}; your ruling: ${f.ruling}\n`);
    const yn = (await prompter.ask(`  ${plain(f.id)}: could a test have decided it? (y/n): `)).toLowerCase();
    if (!['y', 'n', 'yes', 'no'].includes(yn)) throw new UsageError('answer y or n; nothing was written');
    const doc = await prompter.ask(`  ${plain(f.id)}: a document at fault (its path and section; Enter for none): `);
    if (doc.length > 300 || doc.startsWith('/') || /(?:^|\/)\.\.(?:\/|$)/.test(doc)) throw new UsageError('the document at fault is a path in the repo and a section, at most 300 characters; nothing was written');
    out.push({ ...f, test_could_decide: yn.startsWith('y'), document_at_fault: doc === '' ? 'none' : doc });
  }
  return { cause, findings: out, confirmed: true };
}

// The ruling's per-finding fields as the journal takes them.
export const findingFields = (list) => list.map(({ id, fingerprint, first_round, lines_changed, ruling, test_could_decide, document_at_fault }) => ({
  id, fingerprint, first_round, ruling, ...(lines_changed !== undefined ? { lines_changed } : {}), ...(test_could_decide !== undefined ? { test_could_decide } : {}), ...(document_at_fault !== undefined ? { document_at_fault } : {}),
}));

// ---- What your answers do, after your signed move ---------------------------------------------

// `answered`: the questions with their answers and the seq of each signed park_answer line.
export function applyAnswers(store, ticket, answered) {
  const kept = [];
  for (const a of answered) {
    const it = a.item;
    if (it.source === 'dispute') {
      if (a.answer_type === 'reviewer-wrong' || a.answer_type === 'left-open') {
        try {
          acceptDispute(store, ticket, it.id, { as: a.answer_type === 'left-open' ? 'left-open' : 'false-positive' });
        } catch (err) {
          if (err.code !== 'not-a-dispute') throw err;
        }
      }
    } else if (it.source === 'finding' && (a.answer_type === 'reviewer-wrong' || a.answer_type === 'left-open')) {
      acceptFinding(store, ticket, { review: it.review, id: it.id, fingerprint: it.fingerprint, as: a.answer_type === 'left-open' ? 'left-open' : 'false-positive' });
    }
    if (it.source !== 'plan' && (a.answer_type === 'answered' || a.answer_type === 'not-a-decision')) kept.push({ fingerprint: it.fingerprint, answer_type: a.answer_type, ...(a.text ? { text: a.text } : {}), seq: a.seq });
  }
  if (kept.length) addOwnerAnswers(store, ticket, kept);
}

// Whether a retry leaves nothing of the review standing: every review item you were asked about
// dismissed, none left unasked, and no failing check. Then the ticket goes back to review.
export function noneStand(items, answered) {
  const review = items.filter((x) => x.source === 'dispute' || x.source === 'finding');
  if (!review.length || items.some((x) => x.source === 'failure')) return false;
  return review.every((x) => {
    const a = answered.find((y) => y.item.fingerprint === x.fingerprint);
    return a && (a.answer_type === 'reviewer-wrong' || a.answer_type === 'left-open');
  });
}

export function replanRefused(ticket) {
  return Object.assign(new MiraiError(`${ticket} has had its one re-plan: drop or retry`, EXIT.BLOCKED), { code: 'replan-used', hint: `mirai unpark ${ticket} --retry, or --drop` });
}
