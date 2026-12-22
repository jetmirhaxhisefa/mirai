import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EPIC, FORCED, FORCED_CODE, HIGH, SIZE, doneLine, isProbeHome } from '../probes/rehearsal58h/config.mjs';
import { ADR_IDS, forcedEdit, seedFiles, shape, ticketDoc } from '../probes/rehearsal58h/docs.mjs';
import { FALLBACK, START, runLoop, sessionAsk, storeFacts } from '../probes/rehearsal58h/run.mjs';
import { LENS_NAMES, checks58h, showsRefusal } from '../probes/rehearsal58h/checks.mjs';
import { setupSteps } from '../probes/rehearsal58h/setup.mjs';

// Unit 58h's rehearsal scripts (spec "Done when" 2): their pure parts. No home, no launch, no network.

test('58h: the seeded epic is Thudos-sized, synthetic, and the same on every run', () => {
  const files = seedFiles();
  const s = shape(files);
  assert.equal(s.documents, SIZE.documents);
  assert.ok(s.adrs >= 7 && s.adrs === SIZE.adrs);
  assert.equal(s.conventions_added, 4);
  assert.equal(s.tickets, 2);
  assert.ok(s.documents_kib > 300, `${s.documents_kib} KiB`);
  assert.deepEqual(seedFiles(), files);
  // The high-risk ticket is governed by every ADR (so every lens but the blind hunter is past 32 files).
  assert.match(ticketDoc(HIGH), /^risk: high$/m);
  assert.match(ticketDoc(HIGH), new RegExp(`^governed_by: \\[${ADR_IDS.join(', ')}\\]$`, 'm'));
  assert.match(ticketDoc(HIGH), new RegExp(`^epic: ${EPIC}$`, 'm'));
  assert.match(ticketDoc(FORCED), new RegExp(`^after: \\[${HIGH}\\]$`, 'm'));
  // Never Thudos's words.
  assert.equal(Object.values(files).some((t) => /thudos|BKT-/i.test(t)), false);
  assert.ok(isProbeHome('/Users/x/.mirai-probes-u58h-aB3dE9'));
});

test('58h: the forced edit changes FORCED\'s file, and only an AC line of it', () => {
  const before = ticketDoc(FORCED);
  const after = forcedEdit(before);
  assert.notEqual(after, before);
  assert.deepEqual(after.split('\n').filter((l, i) => l !== before.split('\n')[i]), ['  - Then the task\'s answer carries reopened_at, the time of the reopen, in UTC']);
  assert.throws(() => forcedEdit('nothing to edit'), /doesn't have the line/);
});

test('58h: setup\'s steps, in order: the baseline after every commit, the server last', () => {
  assert.deepEqual(setupSteps('/w').map((s) => s.name), ['verify-app', 'approve-map', 'commit-map', 'approve-high', 'approve-forced', 'forced-edit', 'baseline', 'session-server']);
});

test('58h: the store\'s facts: HIGH landed, the run refused at FORCED, the week\'s share', () => {
  const runs = [{ id: 'r-1', lines: [{ event: 'agent_run', limit_share: 0.4 }, { event: 'run_finished' }] }, { id: 'r-2', lines: [{ event: 'agent_run', limit_share: 0.25 }, { event: 'run_finished', stop_code: FORCED_CODE, stop_why: `plan of ${FORCED}: changed`, stop_next: 'approve it' }] }];
  assert.deepEqual(storeFacts({ events: [{ type: 'landed', ticket: HIGH }], runs }), { landed: true, refusal: { run: 'r-2', code: FORCED_CODE, why: `plan of ${FORCED}: changed`, next: 'approve it' }, share: 0.65 });
  assert.deepEqual(storeFacts({}), { landed: false, refusal: null, share: 0 });
  assert.equal(sessionAsk(`Type \`/mirai run ${EPIC}\` to go on.`), `/mirai run ${EPIC}`);
  assert.equal(sessionAsk('run `mirai approve X`'), null);
  assert.equal(doneLine('x\nR58H-DONE: stopped at SAMPLE-582\n'), 'stopped at SAMPLE-582');
});

// A scripted session: replies in order; the store's facts change after the given wait.
function script(replies, factsAfter) {
  let n = 0;
  let waits = 0;
  const req = (id) => [{ type: 'user', message: { content: [{ type: 'tool_result', content: JSON.stringify({ request: id }) }] } }];
  return {
    turn: async () => {
      const r = replies[Math.min(n++, replies.length - 1)];
      return { events: r.req ? req(r.req) : [], reply: r.reply, code: 0, seconds: 1, endedAt: '2026-12-22T10:00:00Z' };
    },
    terminal: async (argv) => ({ code: 0, text: `ran ${argv.join(' ')}` }),
    wait: async (ids) => Object.fromEntries(ids.map((id) => [id, { state: 'done', outcome: `w${++waits}` }])),
    facts: async () => factsAfter(waits),
  };
}
const REFUSAL = { run: 'r-20261222-100000-1234', code: FORCED_CODE, why: `plan of ${FORCED}: ${FORCED} on the integration branch isn't the file you approved`, next: `on the integration branch, read it and approve it as merged: mirai approve ${FORCED} --file x.md` };

test('58h: the loop starts the run as Jet does, approves the plan, types /mirai run again, then asks for the run end and both reports', async () => {
  const s = script([
    { reply: 'OK' },
    { reply: 'running', req: 'q-20261222090000-aaaaaaaa' },
    { reply: `TERMINAL: mirai approve ${HIGH} --plan` },
    { reply: `Type \`/mirai run ${EPIC}\`` },
    { reply: 'running', req: 'q-20261222093000-bbbbbbbb' },
    { reply: `stopped: ${REFUSAL.why} (the rule: ${FORCED_CODE})\nNext: ${REFUSAL.next}` },
    { reply: `the report: ${REFUSAL.why} (the rule: ${FORCED_CODE})` },
  ], (w) => (w >= 2 ? { landed: true, refusal: REFUSAL, share: 1 } : { landed: false, refusal: null, share: 0.2 }));
  const ran = [];
  const res = await runLoop({ ...s, terminal: async (argv) => { ran.push(argv.join(' ')); return { code: 0, text: `ran ${argv.join(' ')}` }; } });
  assert.equal(res.done, 'the refusal shown in the session and in mirai report');
  assert.deepEqual(res.typed, [START, `/mirai run ${EPIC}`, `/mirai report ${REFUSAL.run}`]);
  assert.deepEqual(ran, [`approve ${HIGH} --plan`, `report ${REFUSAL.run}`]);
  assert.match(res.session_run_end, /the rule: ticket-changed/);
  assert.deepEqual(showsRefusal(res.session_run_end, REFUSAL), { why: true, rule: true, next: true });
});

test('58h: the loop stops for Jet, for the usage cap, and starts FORCED itself once when the queue didn\'t', async () => {
  const jet = await runLoop(script([{ reply: 'OK' }, { reply: 'TERMINAL: mirai drop SAMPLE-581' }], () => ({ landed: false, refusal: null, share: 0 })));
  assert.match(jet.needs_jet[0], /needs Jet \(not on 56d's allowed list\): mirai drop SAMPLE-581/);
  const usage = await runLoop({ ...script([{ reply: 'OK' }, { reply: 'running', req: 'q-20261222090000-aaaaaaaa' }], () => ({ landed: false, refusal: null, share: 9.5 })), maxShare: 8 });
  assert.match(usage.stopped_for, /usage: the launches used 9.5% of the week/);
  const fb = await runLoop({ ...script([{ reply: 'OK' }, { reply: 'running', req: 'q-20261222090000-aaaaaaaa' }, { reply: 'R58H-DONE: finished' }, { reply: 'R58H-DONE: finished' }], () => ({ landed: true, refusal: null, share: 1 })), maxTurns: 5 });
  assert.equal(fb.fallback, true);
  assert.equal(fb.typed.filter((x) => x === FALLBACK).length, 1);
});

test('58h: the checks pass on a full run and name what is missing on a short one', () => {
  const said = `stopped: ${REFUSAL.why} (the rule: ${REFUSAL.code})\nNext: ${REFUSAL.next}`;
  const full = {
    preview: { ok: true, shape: { documents: 29, adrs: 14 }, lenses: {} },
    contextFiles: Array.from({ length: 10 }, (_, i) => `c${i}`),
    requests: [{ id: 'q-1', args: { command: 'run', ticket: EPIC } }],
    events: [{ type: 'approval', kind: 'plan', item: HIGH, decision: 'accepted' }, { type: 'qa_run', ticket: HIGH, round: 1, verdict: 'pass' }, { type: 'landed', by: 'machine', ticket: HIGH, epic: EPIC }],
    review: { passes: Object.fromEntries(LENS_NAMES.map((n) => [n, { state: 'returned' }])) },
    runs: [{ id: REFUSAL.run, lines: [{ event: 'run_finished', stop_code: REFUSAL.code, stop_why: REFUSAL.why, stop_next: REFUSAL.next }] }],
    run: { refusal: REFUSAL, session_run_end: JSON.stringify({ text: said }), session_report: said, cli_report: said },
  };
  assert.deepEqual(checks58h(full).filter((x) => !x.ok).map((x) => x.name), []);
  const short = { ...full, review: { passes: { ...full.review.passes, 'edge-cases': { state: 'failed', why: 'bad-inputs: a launch takes at most 32 input files' } } }, run: { ...full.run, cli_report: 'stopped: a step was refused' } };
  const bad = checks58h(short).filter((x) => !x.ok);
  assert.deepEqual(bad.map((x) => x.name), ['lenses', 'noRefusedLaunch', 'refusedReport']);
  assert.match(bad[0].detail, /edge-cases \(failed: bad-inputs/);
});
