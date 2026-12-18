import { test } from 'node:test';
import assert from 'node:assert/strict';

import { queueEndWords } from '../../src/run/queue-words.js';

// Unit 55 (55-42): the end words of a queue run: needs you (a line and its command each), ready,
// the rest, the stop reason and the effective preset, one Next: line. Unit 56 (56-8, K7): a queue
// run now ends with the report's text view; 55's words stay only for a run whose report can't be
// built at all, and 55's cases are kept below for the text view (the second half of this file).

const RUN = {
  runId: 'r-20261212-101500-abcd', outcome: 'finished', stopReason: 'nothing-ready', preset: 'autonomous', autoApproved: 2, notes: [],
  tickets: { 'SAMPLE-91': { state: 'finished', landed: true }, 'SAMPLE-95': { state: 'finished', mr: 'https://github.com/o/r/pull/9' }, 'SAMPLE-92': { state: 'stopped' }, 'SAMPLE-93': { state: 'stopped' }, 'SAMPLE-94': { state: 'stopped' } },
  waits: [
    { ticket: 'SAMPLE-92', kind: 'gate-plan', why: 'plan of SAMPLE-92: waiting: a high-risk ticket' },
    { ticket: 'SAMPLE-93', kind: 'parked', why: 'SAMPLE-93 is parked (disputed)' },
    { ticket: 'SAMPLE-94', kind: 'needs-you', condition: 'merge-method', why: 'abc123 host said no' },
  ],
  skipped: [{ ticket: 'SAMPLE-97', code: 'ticket-busy', why: 'SAMPLE-97 is in progress on another machine (feature/SAMPLE-97-x): skipped' }],
};

test('55-42: each part, in order, with this run\'s facts', () => {
  const t = queueEndWords(RUN, { setting: 'Settings > General > Pull Requests: allow merge commits' });
  const at = (s) => t.indexOf(s);
  assert.match(t, /run r-20261212-101500-abcd: ended: nothing ready; preset autonomous \(yours; the project allows it\); 2 plans approved automatically/);
  assert.match(t, /needs you:\n  SAMPLE-92 waits for your plan approval: a high-risk ticket\n    mirai approve SAMPLE-92 --plan/);
  assert.match(t, /SAMPLE-93 is parked: SAMPLE-93 is parked \(disputed\)\n    mirai show SAMPLE-93/);
  assert.match(t, /SAMPLE-94 waits for you: the host doesn't allow merge commits\n    mirai run SAMPLE-94/);
  assert.doesNotMatch(t, /abc123/, 'a land\'s why stays out');
  assert.match(t, /the host's setting: Settings > General/);
  assert.match(t, /landed in their epic branch: SAMPLE-91/);
  assert.match(t, /merge request open: SAMPLE-95 \(https:\/\/github.com\/o\/r\/pull\/9\)/);
  assert.match(t, /the rest:\n  SAMPLE-97 skipped: SAMPLE-97 is in progress on another machine/);
  assert.ok(at('needs you:') < at('ready:') && at('ready:') < at('the rest:') && at('the rest:') < at('Next:'));
  assert.match(t, /\nNext: mirai approve SAMPLE-92 --plan\n$/);
  assert.equal((t.match(/^Next:/gm) ?? []).length, 1);
});

test('55-42: a stop (red team stale) says why and its command; a supervised run says so', () => {
  const t = queueEndWords({ runId: 'r-20261212-101500-abcd', outcome: 'stopped', stopReason: 'redteam-stale', preset: 'supervised', tickets: {}, waits: [], skipped: [], stop: { kind: 'redteam-stale', why: 'the red team is stale (changed: claude_code)', next: 'mirai redteam run --kept in your terminal, then mirai resume' } });
  assert.match(t, /stopped: the red team is stale; preset supervised/);
  assert.match(t, /stopped: the red team is stale \(changed: claude_code\)\n  mirai redteam run --kept in your terminal, then mirai resume/);
  assert.match(t, /Next: mirai redteam run --kept in your terminal/);
});

test('55-42: landed tickets name their epic\'s review-mr command, in the host\'s words, and Next names it', async () => {
  const { queueEndWords: words } = await import('../../src/run/queue-words.js');
  const { hostWords } = await import('../../src/ship/words.js');
  const r = { runId: 'r-1', outcome: 'finished', stopReason: 'nothing-ready', preset: 'autonomous', autoApproved: 3, tickets: { 'SAMPLE-91': { state: 'finished', landed: true }, 'SAMPLE-92': { state: 'finished', landed: true } }, waits: [], skipped: [] };
  const t = words(r, { words: hostWords('github'), epicOf: { 'SAMPLE-91': 'SAMPLE-E1', 'SAMPLE-92': 'SAMPLE-E1' } });
  assert.match(t, /landed in their epic branch: SAMPLE-91, SAMPLE-92 \(the epic's pull request is yours: mirai review-mr SAMPLE-E1\)/);
  assert.match(t, /3 plans approved automatically/);
  assert.match(t, /Next: mirai review-mr SAMPLE-E1\n$/);
});

test('55-42 (R1/R2): tickets that waited before this run are named under needs you, and Next names the first', () => {
  const r = { runId: 'r-2', outcome: 'finished', stopReason: 'nothing-ready', preset: 'autonomous', tickets: {}, waits: [], skipped: [] };
  const t = queueEndWords(r, { earlier: [{ ticket: 'SAMPLE-94', kind: 'gate-plan', why: null }, { ticket: 'SAMPLE-91', kind: 'needs-you', why: 'build of SAMPLE-91: needs-you: unit: fewer tests ran' }] });
  assert.match(t, /needs you:\n  SAMPLE-94 waits for your plan approval \(from before this run\)\n    mirai approve SAMPLE-94 --plan\n  SAMPLE-91 waits for you: build of SAMPLE-91: needs-you: unit: fewer tests ran \(from before this run\)\n    mirai show SAMPLE-91/);
  assert.match(t, /\nNext: mirai approve SAMPLE-94 --plan\n$/);
  // A ticket this run stopped at is named once, with this run's words.
  const once = queueEndWords({ ...r, waits: [{ ticket: 'SAMPLE-94', kind: 'gate-plan', why: 'plan of SAMPLE-94: waiting: a high-risk ticket' }] }, { earlier: [{ ticket: 'SAMPLE-94', kind: 'gate-plan' }] });
  assert.equal((once.match(/SAMPLE-94 waits/g) ?? []).length, 1);
});

// ---- Unit 56 (56-8, K7): the text view ends a queue run; 55's facts are in it. ----

const NOW56 = new Date('2026-12-13T14:05:00Z');
async function view(over) {
  const { buildModel } = await import('../../src/reports/model.js');
  const { renderText } = await import('../../src/reports/views/text.js');
  const { facts } = await import('../helpers/report-facts.js');
  return renderText(buildModel(facts(over), { now: NOW56 }));
}

test('56-8: 55\'s cases in the text view: earlier waits named, the epic in its review command, the host\'s words, the merge setting', async () => {
  const t = await view({ setting: 'Settings > General > Pull Requests: allow merge commits', waits: [...(await import('../helpers/report-facts.js')).facts().waits, { ticket: 'SAMPLE-98', kind: 'needs-you', condition: 'merge-method', step: 'land', thisRun: true, age: 60 }] });
  assert.match(t, /SAMPLE-94 waits for your plan approval \(high risk\) \(from before this run\)/);
  assert.match(t, /SAMPLE-98 waits for you: the host doesn't allow merge commits\n {4}mirai run SAMPLE-98/);
  assert.match(t, /the host's setting: Settings > General > Pull Requests: allow merge commits/);
  assert.match(t, /SAMPLE-E1: 3 of 3 landed · 2 not reviewed by you[^\n]*\n {4}https:\/\/github.com\/o\/r\/pull\/5 \(diff: https:\/\/github.com\/o\/r\/pull\/5\/files\)\n {4}mirai review-mr SAMPLE-E1/);
  assert.match(t, /PRs merged via MIRAI this week/);
  assert.match(t, /SAMPLE-95: its PR is built/);
  assert.match(t, /preset autonomous \(yours; the project allows it\); 1 plan approved automatically/);
  const at = (s) => t.indexOf(s);
  assert.ok(at('\nNeeds you\n') < at('\nReady to merge\n') && at('\nReady to merge\n') < at('\nThe rest\n') && at('\nThe rest\n') < at('\nNext:'));
  assert.equal((t.match(/^Next:/gm) ?? []).length, 1);
  const ready = await view({ waits: [], mrs: [] });
  assert.match(ready, /\nNext: mirai review-mr SAMPLE-E1\n$/);
  const gl = await view({ host: 'gitlab', short: 'MR', long: 'merge request', originHost: 'gitlab.com' });
  assert.match(gl, /SAMPLE-95: its MR is built/);
});

test('56-8: mirai run of a queue ends with the text view, the page\'s link and one Next', async () => {
  const { threeTickets, GREEN } = await import('../helpers/report-run.js');
  const { tty } = await import('../proofs/fixture.js');
  const { STEPS } = await import('../../src/run/drive.js');
  const { writeEndReport } = await import('../../src/reports/save.js');
  const f = await threeTickets();
  const { installHooks } = await import('../../src/hooks/install.js');
  const { openStore } = await import('../../src/store/home.js');
  const { fileURLToPath } = await import('node:url');
  installHooks({ store: openStore(f.io), env: f.env, node: process.execPath, launcher: fileURLToPath(new URL('../../bin/launch.js', import.meta.url)) });
  const runSteps = { ...STEPS, probeUsage: null, writeRunReport: (o) => writeEndReport({ ...o, redTeam: GREEN, team: null }), runPlan: async () => ({ outcome: 'waiting', path: null, gate: { gate: 'human', why: [], waits: [] } }) };
  const r = await tty(['run', 'PMT-31', 'PMT-32'], f.io, [], { runSteps, preflight: null, usage: () => ({ go: true }), doctorNight: async () => ({ outcome: 'go', notes: [] }), notify: () => null, caffeinate: () => ({ stop: () => {} }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null, recheck: async () => ({ ok: true }), redTeamStatus: GREEN, reportTeam: null });
  assert.ok(r.out.length, `code ${r.code} err ${r.err}`);
  // The stand-in plan step writes no plan file, so no plan link (the model links a plan only when it exists).
  assert.match(r.out, /\nNeeds you\n {2}PMT-31 waits for your plan approval\n {4}mirai approve PMT-31 --plan\n/);
  assert.match(r.out, /\nReady to merge\n {2}nothing ready to merge/);
  assert.match(r.out, /the page: file:\/\/\/.*\/reports\/r-[0-9a-f-]+\.html/);
  assert.equal((r.out.match(/^Next:/gm) ?? []).length, 1);
  assert.match(r.out, /^Next: mirai approve PMT-31 --plan$/m);
  assert.doesNotMatch(r.out, /\nneeds you:\n/, '55\'s interim words are gone');
});

test('56-9 (K14): a session-started queue\'s end report takes the model\'s commands, its Next and the page\'s link', async () => {
  const { facts } = await import('../helpers/report-facts.js');
  const { buildModel } = await import('../../src/reports/model.js');
  const { sessionQueueEnd } = await import('../../src/cli/commands/run.js');
  const qa = { ticket: 'SAMPLE-97', kind: 'gate-qa', step: 'qa', thisRun: true, age: 5 };
  const model = buildModel(facts({ waits: [qa] }), { now: new Date('2026-12-11T14:02:00Z') });
  const r = { outcome: 'finished', runId: 'r-1', stopReason: 'nothing-ready', waits: [qa], skipped: [], tickets: { 'SAMPLE-97': { state: 'waiting' } } };
  const end = sessionQueueEnd(r, model, 'file:///s/reports/r-1.html');
  assert.deepEqual(end.you.map((y) => y.command), model.needs_you.map((n) => n.command).filter(Boolean).slice(0, 5));
  assert.ok(end.you.some((y) => y.command === 'mirai approve SAMPLE-97 --qa'), JSON.stringify(end.you));
  assert.equal(end.next, `Next: ${model.next.line}`);
  assert.equal(end.read, 'file:///s/reports/r-1.html');
  assert.equal(end.outcome, 'waiting');
  const none = sessionQueueEnd(r, null, null);
  assert.deepEqual(none.you, [{ say: 'in your terminal', command: 'mirai show SAMPLE-97' }]);
  assert.equal(none.read, undefined);
});
