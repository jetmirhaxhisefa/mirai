import { MAX_NEW_PLANS, readBuild } from '../store/attempt.js';
import { planCheckLines } from '../agent/plan-check.js';
import { attemptsOf, attemptWords } from './set-aside.js';
import { autoApprovalOf, autoApprovalWords } from './autonomy.js';
import { testReplacedWords, testsReplaced } from '../agent/replace-tests.js';
import { ticketFileOf } from '../ship/ship.js';
import { cutShortPatches } from '../agent/cut-short.js';
import { existsSync, readFileSync } from 'node:fs';

import { seeHandMerges } from '../handover/host-merge.js';
import { planApproval, planPath, readPlanLint } from '../agent/plan.js';
import { readDisputes, reviewsOf } from '../agent/review.js';
import { latestQa, qaReportPath } from '../agent/qa-records.js';
import { e2eRecords } from '../agent/e2e-records.js';
import { PROOF_NAME, RECORDS_DIR, requiredProofs } from '../proofs/records.js';
import { ROUND_DEFAULTS, readLoop } from '../loop/guard.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { approvalHash } from '../lint/frozen.js';
import { contentHash } from '../sign/sign.js';
import { branchKeys } from '../sign/keys.js';
import { blobAt, commitOf, lsTree } from '../store/git.js';
import { openStore } from '../store/home.js';
import { parkWay } from './session-retry.js';
import { needsLine } from './needs.js';
import { readJournal, ticketFacts } from '../store/journal.js';
import { readTicketStatus } from '../store/tickets.js';
import { BY_HAND, deriveTicketState } from '../status/derive.js';
import { plain } from '../status/text.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { hostWords } from '../ship/words.js';

// `mirai show <ticket>` (unit 28, decision 7; D-29, Q9): one ticket's page from the store, never
// committed, never written. Every value an agent or a file could have written is escaped (`plain`).

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

// The page's data (also `--json`). `askHost` (`mirai show` only, K-2): a taken-over ticket's MR is
// asked of the host first, so one you merged there by hand shows `done`; a host that can't be
// asked is `host_note`, never a failure. Reports and other callers stay offline.
export function showData({ cwd, env, ticket, askHost = false, hostOf = null }) {
  const store = openStore({ cwd, env });
  const seen = askHost ? seeHandMerges({ cwd, env, store, only: ticket, hostOf }) : { recorded: [], notes: [] };
  const status = readTicketStatus(store, ticket)?.status ?? null;
  let trust = null;
  let config = {};
  try {
    trust = snapshot({ cwd, env });
    config = trustedConfig(trust);
  } catch {
    trust = null;
  }
  const docsRoot = config.docs?.root ?? 'docs/mirai';
  let title = null;
  if (trust) {
    try {
      const text = blobAt(store.checkout, trust.baseSha, ticketFileOf(readJournal(store).events, ticket, docsRoot), store.gitEnv)?.toString('utf8') ?? '';
      title = /^#[ \t]+(.+)$/m.exec(text.replace(/^---\n[^]*?\n---\n/, ''))?.[1]?.trim() ?? null;
    } catch {
      title = null;
    }
  }
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const planText = existsSync(planPath(store, ticket)) ? readFileSync(planPath(store, ticket), 'utf8') : null;
  let planFm = null;
  try {
    planFm = planText ? readFrontmatter(planText)?.value ?? null : null;
  } catch {
    planFm = null;
  }
  const approvals = readJournal(store).events.filter((e) => e.type === 'approval' && e.kind === 'plan' && e.item === ticket);
  // The last decision on this plan's text: a rejection of an earlier round doesn't describe a
  // re-plan waiting at the gate (30c P1: round 5 showed "rejected by you").
  const planHash = planText === null ? null : approvalHash(planText) ?? contentHash(Buffer.from(planText));
  const lastApproval = approvals.filter((e) => e.content_hash === planHash).at(-1) ?? null;
  const build = readBuild(store, ticket);
  const head = build?.branch ? commitOf(store.checkout, `refs/heads/${build.branch}`, store.gitEnv) : null;
  const reviews = reviewsOf(store, ticket).map(({ n, record }) => ({
    n, outcome: record.outcome ?? null, why: record.why ?? null, at: record.at ?? null, commit: record.commit ?? null, risk: record.risk ?? null, complete: record.complete === true,
    blocking: (record.findings ?? []).filter((f) => f.severity === 'blocking').map(({ id, file, line, claim, category }) => ({ id, file, line, claim, category })),
    followups: (record.followups ?? []).map((f) => (typeof f === 'string' ? { id: f } : { id: f.id, claim: f.claim ?? null })),
    findings: record.findings ?? [],
  }));
  // Unit 50 (Scope 8): the last QA run, each criterion with its result and evidence references.
  let qa = null;
  try {
    const q = latestQa(store, ticket);
    if (q) {
      qa = {
        n: q.n, outcome: q.record.outcome ?? null, why: q.record.why ?? null, at: q.record.at ?? null, commit: q.record.commit ?? null, rerun: q.record.rerun ?? 0, report: qaReportPath(store, ticket),
        acs: (q.record.verdict?.acs ?? []).map((a) => ({ ac: a.ac, surface: a.surface, result: a.result, evidence: a.evidence.map((e) => `${e.kind}: ${e.ref}`), ...(a.cause ? { cause: a.cause, proposal: a.proposal ?? null } : {}) })),
        findings: (q.record.findings ?? []).map(({ id, symbol, claim }) => ({ id, symbol, claim })),
      };
    }
  } catch (err) {
    qa = { unreadable: String(err.message).slice(0, 200) };
  }
  // Unit 51 (Scope 8): Ivy's E2E runs (result, files, tests), shown before the review rows, and the
  // QA proof's state at the head (when it has one, or the branch needs one).
  let e2e = [];
  try {
    e2e = e2eRecords(store, ticket).map(({ n, record }) => ({ n, result: record.result ?? null, why: record.why ?? null, at: record.at ?? null, files: record.files ?? [], tests: (record.tests ?? []).map((t) => t.name), findings: (record.findings ?? []).map(({ id, kind, claim }) => ({ id, kind, claim })), why_text: record.why_text ?? null }));
  } catch (err) {
    e2e = [{ unreadable: String(err.message).slice(0, 200) }];
  }
  let qaProof = null;
  if (head) {
    try {
      const names = (lsTree(store.checkout, head, `${RECORDS_DIR}/${ticket}/`, store.gitEnv) ?? []).map((e) => e.path.split('/').pop());
      const qaFiles = names.filter((x) => PROOF_NAME.exec(x)?.[1] === 'qa');
      const branchRecord = blobAt(store.checkout, head, `${RECORDS_DIR}/${ticket}/branch.json`, store.gitEnv);
      const created = branchRecord ? JSON.parse(branchRecord.toString('utf8')).created_at ?? null : null;
      const needed = requiredProofs(created).includes('qa');
      if (qaFiles.length || needed) qaProof = { minted: qaFiles.sort().at(-1) ?? null, needed };
    } catch {
      qaProof = null;
    }
  }
  const loop = readLoop(store, ticket);
  const risk = planFm?.risk ?? reviews.at(-1)?.risk ?? null;
  const rounds = (risk === 'high' ? config.loop?.rounds_high_risk ?? ROUND_DEFAULTS.rounds_high_risk : config.loop?.rounds ?? ROUND_DEFAULTS.rounds) + (loop.granted ?? 0);
  const events = readJournal(store).events;
  const facts = ticketFacts(events, ticket);
  let disputes = [];
  try {
    disputes = readDisputes(store, ticket) ?? [];
  } catch {
    disputes = [];
  }
  // The state `mirai status` shows: derived from the journal where it can be (built, done).
  const derived = status ? deriveTicketState(status, facts) : null;
  const effective = derived?.state ?? null;
  return {
    ticket, title, state: effective ?? status?.state ?? null, by_hand: derived?.byHand === true, host_note: seen.notes[0]?.text ?? null, park_reason: status?.park_reason ?? null, park_way: effective === 'blocked' ? parkWay(store, ticket, status)?.text ?? null : null, note: status?.note ?? null, risk,
    plan_lint: effective === 'blocked' && status?.park_reason === 'bad-plan' ? readPlanLint(store, ticket, planText) : null,
    // Unit 58i (58i-19 (6), F282): the ticket an `after-missing` park waits for (kept in the store).
    needs: needsLine({ store, ticket, stateOf: (k) => { try { return deriveTicketState(readTicketStatus(store, k)?.status ?? null, ticketFacts(events, k)).state; } catch { return null; } } }),
    branch: build?.branch ?? null, head,
    // Unit 52 (52-14): the patches a launch cut short by an environment fault left in the store.
    cut_short: cutShortPatches(store, ticket),
    // Unit 56c (56c-5, F171): the locked red tests MIRAI's re-plan replaced.
    tests_replaced: testsReplaced(events, ticket),
    plan: planText === null ? null : { round: planFm?.round ?? 1, approved: planApproval(store, ticket, keys).ok, auto: autoApprovalWords(autoApprovalOf(readJournal(store).events, ticket)), decision: lastApproval?.decision ?? null, at: lastApproval?.ts ?? null, key_id: lastApproval?.signature?.key_id ?? null, text: planText },
    // Unit 58j (P4): the fresh agent's check of this plan, one line per question.
    plan_check: planCheckLines(store, ticket, planText),
    build: build ? { outcome: build.outcome ?? null, why: build.why ?? null, at: build.at ?? null, launch: build.launch ?? null, tests: (build.tests?.runs ?? []).map((t) => ({ name: t.name, verdict: t.verdict })) } : null,
    e2e,
    reviews,
    qa,
    qa_proof: qaProof,
    disputes,
    mr: facts.mr === 'none' ? null : { state: facts.mr, url: facts.url ?? null, head: facts.head ?? null, proofs_at_head: facts.proofsValidAtHead === true && facts.head === head },
    attempts: attemptsOf(events, ticket),
    rounds: { used: loop.rounds_used, of: rounds, replans: loop.replans_used, replans_of: MAX_NEW_PLANS },
    // Unit 30c: every park so far, by reason.
    parks: [...events.filter((e) => e.type === 'status_written' && e.ticket === ticket && e.state === 'blocked' && typeof e.park_reason === 'string').reduce((m, e) => m.set(e.park_reason, (m.get(e.park_reason) ?? 0) + 1), new Map())].map(([reason, count]) => ({ reason, count })),
    usage: { turns: loop.budget.turns, tokens: loop.budget.tokens + loop.budget.tokens_cached, minutes: Math.round(loop.budget.minutes * 10) / 10 },
    // Unit 29a: your feedback on the ticket, yours (signed) or your session's.
    feedback: events.filter((e) => e.type === 'feedback' && e.ticket === ticket).map((e) => ({ by: e.by === 'human' ? 'you' : e.by === 'script' ? 'your terminal' : 'your session', at: e.ts ?? null, text: e.text })),
  };
}

const ago = (iso) => (iso ? String(iso).replace('T', ' ').slice(0, 16) : '');

// The page as text. `full`: every finding's text, the plan, and the parking note whole.
export function showText(d, { full = false, words = hostWords(null) } = {}) {
  const out = [];
  const built = d.mr?.state === 'open' && d.mr.proofs_at_head;
  out.push(`${d.ticket}: ${plain(d.title ?? '(no title)')}          ${built ? 'built' : d.state ?? 'unknown'}${d.mr?.url ? ` · ${words.short} ${plain(d.mr.url)}` : ''}`);
  // A merged MR: the proofs did their job; "not at head" would read like a problem.
  out.push(`  ${d.branch ? `branch ${plain(d.branch)}${d.head ? ` at ${d.head.slice(0, 7)}` : ''}` : 'no branch yet'}${d.mr?.state === 'open' ? ` · proofs ${d.mr.proofs_at_head ? 'valid at head' : 'not at head'}` : ''} · ${d.risk ?? 'normal'} risk`);
  if (d.by_hand) out.push(`  ${BY_HAND}`);
  if (d.host_note) out.push(`  note: ${plain(d.host_note)}`);
  out.push('');
  const row = (k, v) => out.push(`${k.padEnd(11)}${v}`);
  // Unit 52 (52-14): saved, never applied: `git apply` puts it back.
  for (const p of (d.cut_short ?? []).slice(-3)) out.push(`  cut short: ${plain(p)} (the work a launch cut short by an environment fault, or a step that ended blocked, left; git apply puts it back)`);
  if ((d.cut_short ?? []).length) out.push('');
  row('Plan', d.plan ? `round ${d.plan.round}, ${d.plan.approved && d.plan.auto ? plain(d.plan.auto) : d.plan.approved ? `approved by you ${ago(d.plan.at)}${d.plan.key_id ? ` (${d.plan.key_id.slice(0, 6)}…)` : ''}` : d.plan.decision === 'rejected' ? 'rejected by you' : 'waits for your approval'}` : 'not yet');
  for (const l of d.plan_check ?? []) out.push(`  check: ${plain(l).slice(0, full ? 400 : 160)}`);
  row('Build', d.build ? `${d.build.outcome}${d.build.at ? ` ${ago(d.build.at)}` : ''}${d.build.tests.length ? ` · tests: ${d.build.tests.map((t) => `${plain(t.name)} ${t.verdict}`).join(', ')}` : ''}${d.build.why ? ` · ${plain(d.build.why).slice(0, 200)}` : ''}` : 'not yet');
  for (const r of d.tests_replaced ?? []) out.push(`  ${plain(testReplacedWords(d.ticket, r.files, r.reason))}${r.kept_as ? ` (the old test is on ${plain(r.kept_as)})` : ''}`);
  for (const x of d.e2e ?? []) {
    if (x.unreadable) {
      row('E2E', `its record can't be read: ${plain(x.unreadable)}`);
      continue;
    }
    row(`E2E ${x.n}`, `${String(x.result ?? 'incomplete').toUpperCase()}${x.at ? ` ${ago(x.at)}` : ''}${x.why ? ` · ${plain(x.why)}` : ''}${x.files.length ? ` · ${x.files.slice(0, full ? 30 : 3).map(plain).join(', ')}` : ''}${x.why_text ? ` · ${plain(x.why_text).slice(0, 200)}` : ''}`);
    for (const t of x.tests.slice(0, full ? 50 : 3)) out.push(`  test  ${plain(t).slice(0, 200)}`);
    for (const f of x.findings) out.push(`  ${plain(f.id)} ${plain(f.kind ?? 'qa')}  ${plain(f.claim ?? '').slice(0, full ? 2000 : 120)}`);
  }
  for (const r of d.reviews) {
    row(`Review ${r.n}`, `${String(r.outcome ?? 'incomplete').toUpperCase()}${r.blocking.length ? ` · ${r.blocking.length} blocking` : ''}${r.followups.length ? ` · ${r.followups.length} follow-up${r.followups.length === 1 ? '' : 's'}` : ''}${r.why ? ` · ${plain(r.why).slice(0, 200)}` : ''}`);
    for (const f of r.blocking) out.push(`  ${plain(f.id)} blocking  ${plain(f.file ?? '')}${f.line ? `:${f.line}` : ''}  ${plain(f.claim ?? '').slice(0, full ? 4000 : 100)}`);
    if (full) for (const f of r.findings.filter((x) => x.severity !== 'blocking')) out.push(`  ${plain(f.id)} ${f.severity}  ${plain(f.file ?? '')}${f.line ? `:${f.line}` : ''}  ${plain(f.claim ?? '')}`);
  }
  if (d.disputes.length) row('Disputes', `${d.disputes.length}`);
  row(words.short, d.mr ? `${d.mr.state}${d.mr.url ? ` ${plain(d.mr.url)}` : ''}` : 'not yet');
  if (d.attempts?.length) row('Attempts', d.attempts.map(attemptWords).join(' · '));
  row('Rounds', `${d.rounds.used} of ${d.rounds.of} used · new plans by MIRAI ${d.rounds.replans} of ${d.rounds.replans_of}${d.parks.length ? ` · parks: ${d.parks.map((p) => `${plain(p.reason)} ×${p.count}`).join(', ')}` : ' · no parks'}`);
  row('Usage', `${d.usage.turns} turns · ${d.usage.tokens >= 1e6 ? `${(d.usage.tokens / 1e6).toFixed(1)} M` : `${Math.round(d.usage.tokens / 1000)} k`} tokens · ${d.usage.minutes} min`);
  row('Parked', d.state === 'blocked' ? `${plain(d.park_reason ?? '')}${d.note ? `: ${plain(d.note).slice(0, full ? 2000 : 200)}` : ''} · then: ${d.park_reason === 'after-missing' ? 'nothing: it wakes by itself' : plain(d.park_way ?? '')}` : '—');
  if (d.needs) row('Waits for', plain(d.needs));
  // A bad plan's lint problems: what Kai's plan got wrong, so you can judge it.
  const lint = d.plan_lint ?? [];
  for (const p of lint.slice(0, full ? lint.length : 5)) out.push(`  plan.md${p.line ? `:${p.line}` : ''}  ${plain(p.reason)}${full && p.hint ? ` (${plain(p.hint)})` : ''}`);
  if (!full && lint.length > 5) out.push(`  … ${lint.length - 5} more: mirai show ${d.ticket} --full`);
  const fb = d.feedback ?? [];
  row('Feedback', fb.length ? `${fb.length}` : '—');
  for (const f of fb.slice(full ? 0 : -3)) out.push(`  from ${f.by}${f.at ? ` ${ago(f.at)}` : ''}: ${plain(f.text).slice(0, full ? 2000 : 160)}`);
  const q = d.qa ?? null;
  if (!q) row('QA', 'not yet');
  else if (q.unreadable) row('QA', `its record can't be read: ${plain(q.unreadable)}`);
  else {
    row(`QA ${q.n}`, `${String(q.outcome ?? 'incomplete').toUpperCase()}${q.at ? ` ${ago(q.at)}` : ''}${q.rerun ? ` · re-run ${q.rerun}` : ''}${q.why ? ` · ${plain(q.why).slice(0, 200)}` : ''}`);
    for (const a of q.acs) out.push(`  ${plain(a.ac)} ${a.surface} ${a.result}${a.evidence.length ? `  ${a.evidence.slice(0, full ? 20 : 3).map(plain).join(', ')}` : ''}${a.cause ? `  (${a.cause}: ${plain(String(a.proposal ?? '').replace(/\r?\n/g, ' ⏎ ')).slice(0, full ? 2000 : 160)})` : ''}`);
    if (full) for (const f of q.findings) out.push(`  ${plain(f.id)} qa  ${plain(f.symbol ?? '')}  ${plain(f.claim ?? '')}`);
    if (q.acs.length) out.push(`  report: ${plain(q.report)}`);
  }
  if (d.qa_proof) row('QA proof', d.qa_proof.minted ? `minted at the head (${plain(d.qa_proof.minted)})` : 'none at the head: needed for this branch (mirai run, after QA passes)');
  if (full && d.plan?.text) out.push('', '--- plan ---', ...String(d.plan.text).split('\n').map(plain));
  return `${out.join('\n')}\n`;
}
