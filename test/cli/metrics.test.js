import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { EXIT } from '../../src/cli/exit-codes.js';
import { metricsModel, RAW_FIELDS, TICKET_FIELDS, veraMisses, documentStages, toolsText } from '../../src/metrics/metrics.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, withSeq } from '../../src/store/journal.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 56 (56-16..56-23, 56-26): `mirai metrics`. A seeded store (PMT-31 built, merged and
// reviewed; OLD-1 from January), run-log lines written as the run writes them, and the model's
// metrics over seeded journal lines. Runs on Ubuntu: no Docker, no launch, no macOS.

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const RUN = 'r-20261210-100000-abcd';
const L1 = '20261210100000-0000000a';
const L2 = '20261210100500-0000000b';
const SECRET = 'AKIAIOSFODNN7EXAMPLE';

async function seeded() {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const head = f.git('rev-parse', 'HEAD');
  const ev = (e) => appendEvent(store, { by: 'script', ...e });
  const rl = (line) => withSeq(store, ({ take, runLine }) => runLine(RUN, take(), line));
  const launch = (extra) => ({ item: 'PMT-31', event: 'agent_run', role: 'developer', round: 1, tier: 'standard', model: 'sonnet', tokens_in: 5, tokens_out: 6, turns: 3, minutes: 1.5, limit_share: 1.2, limit_share_source: 'measured', verdict: 'pass', ...extra });
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined));
  rl({ item: 'run', event: 'run_started', preset: 'supervised', plan: 'max-20x' });
  rl(launch({ launch_id: L1, step: 'build', turns: 114 }));
  rl({ item: 'PMT-31', event: 'agent_tools', launch_id: L1, calls: [{ i: 1, tool: 'Read', target: 'app/Team.php' }, { i: 2, tool: 'Grep', target: null }, { i: 3, tool: 'Bash', target: null }, { i: 4, tool: 'Edit', target: 'app/Team.php' }, { i: 5, tool: 'run_tests', target: 'unit' }] });
  rl({ item: 'PMT-31', event: 'checks', tdd: 'auto', tdd_applied: 'first', tests_policy: 'required', tests: { passed: 3, failed: 0, skipped: 0 }, named: [] });
  rl(clean(launch({ launch_id: L2, step: 'review-high-risk', role: 'reviewer', tier: 'deep', model: 'opus', model_used: 'claude-sonnet-4-5', limit_share: undefined, limit_share_source: 'unknown' })));
  rl({ item: 'PMT-31', event: 'agent_tools', launch_id: L2, calls: [{ i: 1, tool: 'Read', target: 'app/Team.php', sub: true }] });
  rl({ item: 'PMT-31', event: 'finding', id: 'F-1', round: 1, severity: 'blocking', category: 'correctness', file: 'app/Team.php', fingerprint: 'a'.repeat(64), text_ref: { ref: 'tickets/PMT-31/review-r1.md', sha256: 'b'.repeat(64) } });
  rl({ item: 'PMT-31', event: 'finding', id: 'F-2', round: 1, severity: 'nit', category: 'unnecessary', kind: 'unused', file: null, fingerprint: 'c'.repeat(64), text_ref: { ref: 'tickets/PMT-31/review-r1.md', sha256: 'b'.repeat(64) } });
  rl({ item: 'run', event: 'queue_skip', ticket: 'PMT-31', code: 'epic-busy' });
  rl({ item: 'run', event: 'run_finished', tickets_done: 1, tickets_parked: 0, limit_share: 1.2 });
  ev({ type: 'pushed', ticket: 'PMT-31', branch: 'feature/PMT-31', sha: head, proofs: 'pass' });
  ev({ type: 'mr_opened', ticket: 'PMT-31', head, target: 'main', number: 1, url: 'https://github.com/a/b/pull/1' });
  ev({ type: 'review_time', ticket: 'PMT-31', head, active_seconds: 300, idle_seconds: 0, keys: 4, idle_minutes: 5, ended: 'merge' });
  ev({ type: 'mr_merged', ticket: 'PMT-31', target: 'integration', head });
  ev({ type: 'ci_bypass', ticket: 'PMT-31', head, rule: 'proofs' });
  ev({ type: 'template_gap', item: 'checkout', template: 'prd', section: 'Scope', message: 'no question on mock data' });
  ev({ type: 'escape', item: 'PMT-31', ticket: 'PMT-31', found_by: 'you', doc: 'prd', note: `one line ${SECRET}`, source: 'terminal' });
  // OLD-1: pushed and opened in January (its lines' times set back; MIRAI's lines aren't signed).
  ev({ type: 'pushed', ticket: 'OLD-1', branch: 'feature/OLD-1', sha: head, proofs: 'pass' });
  ev({ type: 'mr_opened', ticket: 'OLD-1', head, target: 'main', number: 2, url: 'https://github.com/a/b/pull/2' });
  const journal = join(store.dir, 'journal.jsonl');
  writeFileSync(journal, readFileSync(journal, 'utf8').split('\n').map((l) => (l.includes('"OLD-1"') ? l.replace(/"ts":"[^"]+"/, '"ts":"2026-01-05T10:00:00.000Z"') : l)).join('\n'));
  return { f, store, head };
}

test('56-16, 56-20: --json holds every raw field of design/13 §2 for the seeded run (the guard list); --since excludes older tickets', async () => {
  const { f } = await seeded();
  const r = await tty(['metrics', '--json'], f.io);
  assert.equal(r.code, EXIT.OK, r.err);
  const model = JSON.parse(r.out);
  assert.equal(model.schema, 'metrics/1');
  assert.equal(model.marks, null);
  assert.deepEqual(model.tickets.map((t) => t.ticket), ['OLD-1', 'PMT-31']);
  // The guard: every row of design/13 §2's table has its fields, and every field is in each ticket.
  const doc = readFileSync(join(ROOT, 'design', '13-evaluation.md'), 'utf8');
  const section = doc.slice(doc.indexOf('## 2. What the MVP must log'), doc.indexOf('## 3.'));
  const rows = section.split('\n').filter((l) => /^\| [^-|]/.test(l) && !l.startsWith('| Data ')).map((l) => l.split('|')[1].trim());
  assert.deepEqual(rows, ['Unnecessary code', 'Ticket decisions', 'Park cause', "Vera's misses", 'Agent tool calls', 'Decision questions', 'Store kind', 'Cost']);
  for (const row of rows) assert.ok(RAW_FIELDS[row]?.length, `13 §2's row "${row}" has its fields`);
  for (const t of model.tickets) for (const k of TICKET_FIELDS) assert.ok(Object.hasOwn(t, k), `${t.ticket} has ${k}`);
  const t = model.tickets.find((x) => x.ticket === 'PMT-31');
  assert.equal(t.store_kind, 'repo');
  assert.equal(t.tdd, 'on');
  assert.equal(t.size.acs > 0, true, 'the ticket file\'s ACs are counted');
  assert.deepEqual(t.steps.map((s) => [s.step, s.turns, s.limit_share, s.incomplete]), [['build', 114, 1.2, false], ['review-high-risk', 3, 0, true]]);
  assert.deepEqual(t.usage, { launches: 2, turns: 117, tokens: 22, minutes: 3, limit_share: 1.2, incomplete: true });
  assert.deepEqual(t.unnecessary, [{ kind: 'unused', count: 1, agree: 0, disagree: 0, unmarked: 1 }]);
  assert.deepEqual(t.tool_calls, [{ launch_id: L1, calls: 5 }, { launch_id: L2, calls: 1 }]);
  assert.deepEqual(t.escapes, [{ found_by: 'you', doc: 'prd' }]);
  assert.equal(t.ci_bypass, 1);
  assert.deepEqual(t.queue_skips, [{ code: 'epic-busy', count: 1 }]);
  assert.deepEqual(t.plan_auto_approved, { count: 0, current: false, on_behalf_of: [] });
  // C10: the high-risk review's model against the tier it ran on (deep): a Sonnet is outside it.
  assert.equal(t.judgement.length, 1);
  assert.match(t.judgement[0].family_note, /claude-sonnet-4-5 is outside the deep tier's usual family/);
  assert.equal(t.m1, 'as-is');
  assert.deepEqual(t.review_time, { seconds: 300, sessions: 1 });
  assert.deepEqual(model.metrics.m1, { as_is: 1, edited: 0, handed_back: 0, closed: 0, unknown: 0, merged: 1, rate: 1, mrs: 1 });
  assert.deepEqual(model.metrics.m2, { escapes: 1, merged_tickets: 1, per_merged_ticket: 1, by_found_by: { qa: 0, you: 1, production: 0 } });
  assert.deepEqual(model.metrics.m9, { bypasses: 1, by_rule: [{ rule: 'proofs', count: 1 }] });
  assert.deepEqual(model.template_gaps, [{ template: 'prd', section: 'Scope', count: 1 }]);
  assert.ok(!r.out.includes(SECRET), 'the escape\'s note is never in the metrics');

  const since = JSON.parse((await tty(['metrics', '--json', '--since', '2026-06-01'], f.io)).out);
  assert.deepEqual(since.tickets.map((x) => x.ticket), ['PMT-31'], 'OLD-1 is older than --since');
  assert.equal(since.window.source, 'since');
  const week = JSON.parse((await tty(['metrics', '--json', '--week'], f.io)).out);
  assert.equal(week.window.source, '168h', 'no ledger reading: the last 168 hours');
  assert.equal((await tty(['metrics', '--since', '2026-13-01'], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['metrics', '--week', '--all'], f.io)).code, EXIT.USAGE);
});

test('56-16: the text view: one block per metric, its definition and its counts; --m1 and --qa print what report --m1 and --qa print', async () => {
  const { f } = await seeded();
  const r = await tty(['metrics'], f.io);
  assert.equal(r.code, EXIT.OK, r.err);
  for (const id of ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9']) assert.match(r.out, new RegExp(`^${id} `, 'm'), `${id}'s block`);
  assert.match(r.out, /^M1 Human acceptance rate: how often output is approved without changes\n {2}1 of 1 merged as is \(100%\)/m);
  assert.match(r.out, /1 escape over 1 merged ticket \(1 per merged ticket\) · found by QA 0, you 1, production 0/);
  assert.match(r.out, /incomplete \(a launch unmeasured\): PMT-31/);
  assert.match(r.out, /5 min per MR \(1 of 1 timed, 0 not timed\)/);
  assert.match(r.out, /prd · Scope: 1/);
  assert.ok(!r.out.includes(SECRET));
  for (const flag of ['--m1', '--qa']) {
    const a = await tty(['metrics', flag], f.io);
    const b = await tty(['report', flag], f.io);
    assert.equal(a.code, EXIT.OK, a.err);
    assert.equal(a.out, b.out, `metrics ${flag} prints report ${flag}'s text`);
    assert.equal((await tty(['metrics', flag, '--json'], f.io)).out, (await tty(['report', flag, '--json'], f.io)).out);
  }
});

test('56-26: --tools lists a launch\'s calls in order with no content; --tools <ticket> one block per launch', async () => {
  const { f, store } = await seeded();
  const r = await tty(['metrics', '--tools', L1], f.io);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.equal(r.out, `launch ${L1} (PMT-31): 5 calls\n   1 Read app/Team.php\n   2 Grep\n   3 Bash\n   4 Edit app/Team.php\n   5 run_tests unit\n`);
  const t = await tty(['metrics', '--tools', 'PMT-31'], f.io);
  assert.equal(t.out.split('\n\n').length, 2, 'one block per launch');
  assert.match(t.out, /launch 20261210100500-0000000b \(PMT-31\): 1 call\n {3}1 Read app\/Team\.php \(subagent\)/);
  assert.match((await tty(['metrics', '--tools', 'NOPE-1'], f.io)).out, /no tool calls on record for NOPE-1/);
  // The run log holds no command, pattern or content: only names, paths and levels.
  const log = readFileSync(join(store.dir, 'runs', `${RUN}.jsonl`), 'utf8');
  assert.ok(!/"command"|"pattern"|"content"|old_string/.test(log));
  assert.equal(toolsText([], L1), null);
});

// The computed metrics over seeded journal and run-log lines (no store needed).
const blk = (id, fp, ticket = 'T-1') => ({ seq: 1, ts: '2026-12-10T10:00:00.000Z', event: 'finding', item: ticket, id, severity: 'blocking', category: 'correctness', fingerprint: fp.repeat(64) });

test('56-18 M5: blocking findings judged real or not; the unmarked counted apart', () => {
  const lines = [blk('F1', 'a'), blk('F2', 'b'), blk('F3', 'c'), blk('F4', 'd'), blk('F5', 'e'), { seq: 2, event: 'finding_outcome', item: 'T-1', id: 'F3', outcome: 'fixed' }, { seq: 3, event: 'finding_outcome', item: 'T-1', id: 'F4', outcome: 'false' }];
  const events = [
    { seq: 10, type: 'finding_mark', ticket: 'T-1', finding: 'F1', fingerprint: 'a'.repeat(64), mark: 'agree' },
    { seq: 11, type: 'park_ruling', ticket: 'T-1', choice: 'retry', dispute_cause: 'reviewer-wrong', findings: [{ id: 'F2', fingerprint: 'b'.repeat(64), first_round: 1, ruling: 'reviewer-wrong' }] },
  ];
  const m = metricsModel({ events, lines, types: ['prd'] }).metrics.m5;
  assert.deepEqual(m, { blocking: 5, marked: 4, unmarked: 1, real: 2, precision: 0.5 });
});

test('56-19 M7: one of each source on one PRD is counted once per document; escape --doc prd counts under the PRD row', () => {
  const at = '2026-12-10T10:00:00.000Z';
  const events = [
    { seq: 1, ts: at, type: 'approval', by: 'human', kind: 'ticket', item: 'T-1', path: 'docs/mirai/checkout/tickets/T-1.md', decision: 'accepted' },
    { seq: 2, ts: at, type: 'approval', by: 'human', kind: 'prd', item: 'checkout', path: 'docs/mirai/checkout/prd.md', decision: 'accepted', verifier: `sha256:${'1'.repeat(64)}` },
    { seq: 3, ts: at, type: 'approval', by: 'human', kind: 'prd', item: 'billing', path: 'docs/mirai/billing/prd.md', decision: 'accepted', verifier: `sha256:${'2'.repeat(64)}` },
    { seq: 4, ts: at, type: 'verifier_miss', item: 'checkout', kind: 'prd', path: 'docs/mirai/checkout/prd.md', note: 'x' },
    { seq: 5, ts: at, type: 'template_gap', item: 'checkout', template: 'prd', section: 'Scope', message: 'x' },
    { seq: 6, ts: at, type: 'park_ruling', ticket: 'T-1', choice: 'replan', dispute_cause: 'spec-unclear', findings: [{ id: 'F1', fingerprint: 'a'.repeat(64), first_round: 1, ruling: 'answered', document_at_fault: 'docs/mirai/checkout/prd.md#Scope' }] },
    { seq: 7, ts: at, type: 'escape', ticket: 'T-1', found_by: 'you', doc: 'prd', source: 'terminal' },
  ];
  assert.deepEqual(veraMisses({ events, types: ['brief', 'prd', 'story'] }), [{ type: 'prd', passed: 2, missed: 1, not_passed_with_problem: 0, sources: { verifier_miss: 1, template_gap: 1, park_ruling: 1, escape: 1 } }]);
  // Only the escape: still under the PRD row.
  assert.deepEqual(veraMisses({ events: [events[0], events[6]], types: ['prd'] })[0].sources.escape, 1);
});

test('56-23 Documents: each stage\'s time from Vera\'s pass to your approval (an upper bound), its rounds and decision questions', () => {
  const t = (min) => new Date(Date.parse('2026-12-10T10:00:00.000Z') + min * 60_000).toISOString();
  const events = [
    { seq: 1, ts: t(0), type: 'nora_run', item: 'checkout', run_id: 'r-20261210-100000-aaaa', state: 'done', document: 'brief' },
    { seq: 2, ts: t(10), type: 'approval', by: 'human', kind: 'brief', item: 'checkout', path: 'docs/mirai/checkout/brief.md', decision: 'accepted', answered_after_s: 30 },
    { seq: 3, ts: t(20), type: 'decision_question', item: 'checkout', initiative: 'checkout', version: 1, question_id: 'Q-1', decision_type: 'scope' },
    { seq: 4, ts: t(30), type: 'nora_run', item: 'checkout', run_id: 'r-20261210-103000-aaaa', state: 'done', document: 'prd' },
    { seq: 5, ts: t(40), type: 'approval', by: 'human', kind: 'prd', item: 'checkout', path: 'docs/mirai/checkout/prd.md', decision: 'rejected', reason: 'x', answered_after_s: 20 },
    { seq: 6, ts: t(60), type: 'nora_run', item: 'checkout', run_id: 'r-20261210-110000-aaaa', state: 'done', document: 'prd' },
    { seq: 7, ts: t(65), type: 'approval', by: 'human', kind: 'prd', item: 'checkout', path: 'docs/mirai/checkout/prd.md', decision: 'accepted', answered_after_s: 40 },
    { seq: 8, ts: t(70), type: 'design_run', item: 'checkout', run_id: 'r-20261210-111000-aaaa', state: 'done', document: 'tech-note' },
    { seq: 9, ts: t(100), type: 'approval', by: 'human', kind: 'tech-note', item: 'checkout', path: 'docs/mirai/checkout/tech-note.md', decision: 'accepted', answered_after_s: 50 },
    { seq: 10, ts: t(110), type: 'tess_run', item: 'checkout', run_id: 'r-20261210-115000-aaaa', state: 'done', mode: 'set' },
    { seq: 11, ts: t(130), type: 'approval', by: 'human', kind: 'epic', item: 'E-1', path: 'docs/mirai/checkout/epic.md', decision: 'accepted', answered_after_s: 60 },
  ];
  assert.deepEqual(documentStages({ events }).map((d) => [d.document, d.upper_bound_seconds, d.from, d.rounds, d.decision_questions]), [
    ['brief', 600, 'vera-pass', 0, 0],
    ['prd', 300, 'vera-pass', 1, 1],
    ['tech-note', 1800, 'vera-pass', 0, 1],
    ['tickets', 1200, 'vera-pass', 0, 1],
  ]);
  const m = metricsModel({ events, lines: [], types: ['brief', 'prd'] });
  assert.equal(m.documents.length, 4);
});

test('56 R8: from your session, mirai metrics\' end record names the window and M1\'s and M6\'s lines; the definitions say the host\'s word', async () => {
  const { sessionMetricsEnd } = await import('../../src/cli/commands/metrics.js');
  const text = 'MIRAI metrics (metrics/1) · 2026-12-10 to 2026-12-14 (the subscription week) · 9 tickets\n\nM1 Human acceptance rate: …\n  3 of 5 merged as is (60%) · 1 edited\n\nM6 Human review time: minutes you spend per merged PR\n  43 s per PR (3 of 3 timed, 0 not timed)\n';
  const end = sessionMetricsEnd(text);
  assert.match(end.state, /^done: MIRAI metrics \(metrics\/1\) · 2026-12-10 to 2026-12-14/);
  assert.equal(end.happened, 'M1: 3 of 5 merged as is (60%) · 1 edited; M6: 43 s per PR (3 of 3 timed, 0 not timed)');
  const { metricsText, DEFINITIONS } = await import('../../src/metrics/metrics.js');
  assert.match(DEFINITIONS.M6, /per merged MR/);
  void metricsText;
});

// Unit 57 (57-10, 57-12, 57-15): the per-launch and declared fields, and `mirai metrics --cost-review`.

test('57-10: each ticket carries launches[] (weighted tokens, run_tests, cycles), its declared size, type and e2e, judged and recoveries', async () => {
  const { f, store } = await seeded();
  appendEvent(store, { type: 'dispute_judged', by: 'script', item: 'PMT-31', ticket: 'PMT-31', finding: 'QA-1', fingerprint: 'a'.repeat(64), source: 'qa', ruling: 'dropped', decided_by: 'agent', launch: '20270101010101-0123abcd', why: 'older routes do the same' });
  const model = JSON.parse((await tty(['metrics', '--json'], f.io)).out);
  const t = model.tickets.find((x) => x.ticket === 'PMT-31');
  assert.deepEqual(t.launches.map((l) => [l.launch_id, l.step, l.turns, l.weighted_tokens, l.run_tests]), [[L1, 'build', 114, 11, 1], [L2, 'review-high-risk', 3, 11, 0]]);
  assert.deepEqual(t.launches[0].cycles, []);
  assert.equal(t.judged, null, 'not marked judged');
  assert.ok(Object.hasOwn(t, 'size_declared') && Object.hasOwn(t, 'ticket_type') && Object.hasOwn(t, 'e2e'));
  assert.deepEqual(t.recoveries, { red_test_wrong: 0, again: [], disputes_judged: [{ ruling: 'dropped', count: 1 }], qa_screen_reruns: 0 });
});

test('57-12, 57-15: --cost-review writes cost-review-<date>.md to the store\'s reports folder and prints its path; --from reads an export; --set is checked', async () => {
  const { f, store } = await seeded();
  const r = await tty(['metrics', '--cost-review'], f.io);
  assert.equal(r.code, EXIT.OK, r.err);
  const path = r.out.match(/^written: (.+)$/m)[1];
  assert.ok(path.startsWith(join(store.dir, 'reports', 'cost-review-')));
  const doc = readFileSync(path, 'utf8');
  assert.match(doc, /^# Cost review, \d{4}-\d{2}-\d{2}$/m);
  assert.match(doc, /No ticket is judged: every ticket with a launch, 1, 1 counted/);
  assert.ok(!doc.includes(SECRET));
  // --from: the same numbers from a metrics/1 export (sections 2–8 match).
  const exp = join(f.io.cwd, '..', 'm.json');
  writeFileSync(exp, (await tty(['metrics', '--json'], f.io)).out);
  const r2 = await tty(['metrics', '--cost-review', '--from', exp], f.io);
  assert.equal(r2.code, EXIT.OK, r2.err);
  const doc2 = readFileSync(r2.out.match(/^written: (.+)$/m)[1], 'utf8');
  assert.equal(doc2.slice(doc2.indexOf('## 2.')), doc.slice(doc.indexOf('## 2.')));
  assert.match(doc2, /not in an export/);
  // A bad marks file, a stray flag, a window: refused.
  const bad = join(f.io.cwd, '..', 'bad.toml');
  writeFileSync(bad, 'schema_version = 1\n[[marks]]\nkey = "PMT-31"\ncounted = "no"\n');
  const r3 = await tty(['metrics', '--cost-review', '--set', bad], f.io);
  assert.equal(r3.code, EXIT.USAGE);
  assert.match(r3.err, /names its reason/);
  const ok = join(f.io.cwd, '..', 'ok.toml');
  writeFileSync(ok, 'schema_version = 1\n[[marks]]\nkey = "PMT-31"\ncounted = "no"\nexcluded_because = { code = "harness", findings = ["F1"] }\n');
  const r4 = await tty(['metrics', '--cost-review', '--set', ok], f.io);
  assert.equal(r4.code, EXIT.OK, r4.err);
  assert.match(r4.out, /0 of 1 ticket counted/);
  assert.equal((await tty(['metrics', '--set', ok], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['metrics', '--cost-review', '--week'], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['metrics', '--cost-review', '--judged'], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['metrics', '--cost-review', '--from', bad], f.io)).code, EXIT.USAGE);
});
