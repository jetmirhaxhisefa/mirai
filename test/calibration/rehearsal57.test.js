import { test } from 'node:test';
import assert from 'node:assert/strict';

import { bothWays, handWork, runAgain, sessionAsk } from '../probes/rehearsal57/r2.mjs';
import { r2Checks, usageOf } from '../probes/rehearsal57/checks.mjs';
import { doneLine, TICKETS } from '../probes/rehearsal57/config.mjs';
import { isProbeHome } from '../probes/rehearsal-r7/config.mjs';

// Unit 57's rehearsal scripts (spec A.4): their pure parts. No launch, no network.

test('57 R2: two tickets, A a UI story with e2e, an owner edit and a host merge; B a bug', () => {
  assert.deepEqual(TICKETS.map((t) => [t.slot, Boolean(t.e2e), Boolean(t.edit), Boolean(t.host)]), [['A', true, true, true], ['B', false, false, false], ['B2', false, false, false]]);
  assert.equal(doneLine('ok\nR57-DONE: merged\n'), 'merged');
  assert.ok(isProbeHome('/Users/x/.mirai-probes-u57-r2-abcdef'));
  assert.equal(isProbeHome('/Users/x/.mirai-probes-u57-r1-abcdef'), false);
});

test('57 R2 (F193): the edited head\'s refusal names both ways on, never review-mr alone', () => {
  const ok = 'refused: the pull request\'s head abc isn\'t what MIRAI pushed\nMIRAI merges only what it pushed. Two ways on: merge it on the host as an edited ticket (your next MIRAI command asks why), or mirai send-back SAMPLE-80\n';
  assert.ok(bothWays(ok));
  assert.equal(bothWays('refused: someone pushed after MIRAI\nNext: in your terminal: mirai review-mr SAMPLE-80\n'), false);
});

test('57 R2 (F192): the minutes refusal names the command to run again; hand-written ticket files and pushes are caught', () => {
  assert.ok(runAgain("SAMPLE-80 was merged and your minutes aren't in yet: they are your own number\nin your terminal: mirai judge --time SAMPLE-80; then run it again: mirai ticket log-format"));
  assert.equal(runAgain("SAMPLE-80 was merged and your minutes aren't in yet\nin your terminal: mirai judge --time SAMPLE-80"), false);
  const ev = (name, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
  assert.deepEqual(handWork([ev('Write', { file_path: '/r/docs/mirai/x/tickets/SAMPLE-81.md' }), ev('Bash', { command: 'git push origin r57/integration' }), ev('Read', { file_path: '/r/docs/mirai/x/tickets/SAMPLE-81.md' })]), ['Write /r/docs/mirai/x/tickets/SAMPLE-81.md', 'Bash git push']);
  assert.deepEqual(handWork([ev('Bash', { command: "cat > docs/mirai/x/interview.md <<'EOF'\n---" }), ev('Bash', { command: "cat > docs/mirai/x/tickets/SAMPLE-81.md <<'EOF'\n---" }), ev('Bash', { command: 'cat docs/mirai/x/tickets/SAMPLE-81.md' })]), ['Bash writes docs/mirai/x/tickets/SAMPLE-81.md']);
});

test('57 R2: the checks over a passing shape; the usage sums the launches\' measured share', () => {
  const slots = {
    A: { key: 'SAMPLE-80', hand_edit: { ok: true }, edited_refusal: { code: 4, both_ways: true }, host_merge: { ok: true }, terminal: [{ command: 'mirai review-mr SAMPLE-80', code: 4 }], hand_work: [], needs_jet: [] },
    B: { key: 'SAMPLE-81', run_again: [{ turn: 1 }], terminal: [{ command: 'mirai judge --time SAMPLE-80', code: 0 }, { command: 'mirai inbox', code: 0 }], hand_work: [], needs_jet: [] },
  };
  const events = [{ type: 'judged_time', ticket: 'SAMPLE-80', asked: 'next-command' }, { type: 'judged_edit', ticket: 'SAMPLE-80' }];
  const report = { tickets: [{ ticket: 'SAMPLE-80', result: 'fail', m1: 'edited', edit: 'style', merged: true }, { ticket: 'SAMPLE-81', result: 'pass', merged: true }] };
  const checks = r2Checks({ report, events, lines: [], slots, logs: { questions: ["SAMPLE-80: your hands-on minutes (plan read, approve, review, merge)? MIRAI's estimate: 6:"], inbox: ['SAMPLE-81  a lone ticket written and checked: it waits for your approval (read it first: docs/mirai/x/tickets/SAMPLE-81.md)'] } });
  assert.deepEqual(checks.filter((c) => !c.ok).map((c) => c.name), []);
  assert.deepEqual(usageOf([{ event: 'agent_run', limit_share: 0.4 }, { event: 'agent_run', limit_share_source: 'unknown' }, { event: 'checks' }]), { launches: 2, limit_share: 0.4, unmeasured: 1 });
});

test('57 R2: the /mirai command the session asks you to type is typed as the next message', () => {
  assert.equal(sessionAsk('Please run this in your session:\n\n`/mirai run SAMPLE-70`\n\nMIRAI tries a fresh try'), '/mirai run SAMPLE-70');
  assert.equal(sessionAsk('Next: in your session: /mirai run SAMPLE-70 · in your terminal: mirai run SAMPLE-70'), '/mirai run SAMPLE-70');
  assert.equal(sessionAsk('TERMINAL: mirai review-mr SAMPLE-70'), null);
});
