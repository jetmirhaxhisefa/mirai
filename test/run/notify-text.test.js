import { test } from 'node:test';
import assert from 'node:assert/strict';

import { keyWords, LAND_WORDS, runEndedLine, STOP_WORDS, TEST_LINE, waitLine } from '../../src/run/notify-text.js';

// Unit 55 (55-24): the one line, from keys, counts and fixed words only.

test('55-24 the spec\'s examples, word for word', () => {
  assert.equal(runEndedLine({ reason: 'nothing-ready', landed: 3, waits: [{ ticket: 'SAMPLE-94', kind: 'gate-plan' }] }), 'MIRAI: run ended: nothing ready. 3 landed, SAMPLE-94 waits for your plan approval');
  assert.equal(waitLine({ ticket: 'SAMPLE-94', kind: 'gate-plan', reasons: ['high-risk'] }), 'MIRAI: SAMPLE-94 waits for your plan approval (high risk)');
  assert.equal(runEndedLine({ reason: 'redteam-stale' }), 'MIRAI: run stopped: red team stale. mirai redteam run --kept, then mirai resume');
  assert.equal(waitLine({ ticket: 'SAMPLE-94', kind: 'needs-you', step: 'land', condition: 'merge-method' }), 'MIRAI: SAMPLE-94 waits for you: the host doesn\'t allow merge commits');
  assert.equal(TEST_LINE, 'MIRAI: test');
});

test('55-24 each event: gate-plan with several reasons, gate-qa, needs-you, a park; each stop reason has words', () => {
  assert.equal(waitLine({ ticket: 'BKT-50', kind: 'gate-plan', reasons: ['test-change', 'no-red', 'install-scripts'] }), 'MIRAI: BKT-50 waits for your plan approval (changes existing tests, nothing seen failing first, install scripts)');
  assert.equal(waitLine({ ticket: 'BKT-50', kind: 'gate-qa' }), 'MIRAI: BKT-50 waits for your QA approval');
  assert.equal(waitLine({ ticket: 'BKT-50', kind: 'needs-you', step: 'review' }), 'MIRAI: BKT-50 waits for you (at review)');
  assert.equal(waitLine({ ticket: 'BKT-50', kind: 'parked', parkReason: 'no-progress' }), 'MIRAI: BKT-50 is parked (no-progress)');
  for (const reason of ['nothing-ready', 'usage-reserve', 'usage-week-max', 'usage-night-max', 'breaker', 'max-hours', 'redteam-stale', 'interrupted', 'limit', 'refused', 'fault', 'power']) {
    assert.ok(STOP_WORDS[reason], reason);
    assert.ok(runEndedLine({ reason }).startsWith(`MIRAI: ${STOP_WORDS[reason]}`), reason);
  }
  assert.equal(runEndedLine({ reason: 'max-hours', landed: 1, mrs: 2, parked: 1, skipped: 1 }), 'MIRAI: run ended: run.max_hours reached. 1 landed, 2 MRs open, 1 parked, 1 skipped');
  assert.equal(runEndedLine({ reason: 'breaker' }), 'MIRAI: run stopped: environment faults in a row. mirai resume');
});

test('55-24 each land condition → its fixed words; the land\'s why (SHAs, host text) never appears', () => {
  const why = 'mirai-verify red at 3f2a9c1d: host says "Required status check" for feature/sample-e1 (src/app/secret.js)';
  for (const [condition, words] of [...Object.entries(LAND_WORDS), ['own-files', 'the land was refused'], ['epic-chain', 'the land was refused']]) {
    const line = waitLine({ ticket: 'SAMPLE-91', kind: 'needs-you', step: 'land', condition, why });
    assert.equal(line, `MIRAI: SAMPLE-91 waits for you: ${words}`);
    assert.ok(!line.includes('3f2a9c1d') && !line.includes('feature/') && !line.includes('src/'));
  }
  assert.equal(LAND_WORDS['mirai-verify'], 'mirai-verify is red');
  assert.equal(LAND_WORDS['ci-failed'], 'CI failed');
  assert.equal(LAND_WORDS['ci-pending'], 'CI still running');
});

test('55-24 a title, a path and an agent message seeded into the inputs → absent from the line', () => {
  const title = 'Add the secret admin page';
  const path = 'frontend/src/pages/admin.tsx';
  const agent = 'I could not finish because the token ghp_abcdefghijklmnopqrstuvwxyz0123456789 expired';
  const lines = [
    waitLine({ ticket: 'SAMPLE-94', kind: 'gate-plan', reasons: ['high-risk', title, path], title, path, why: agent, message: agent }),
    waitLine({ ticket: 'SAMPLE-94', kind: 'parked', parkReason: agent }),
    waitLine({ ticket: 'SAMPLE-94', kind: 'needs-you', step: path }),
    runEndedLine({ reason: agent, landed: 2, title, waits: [{ ticket: 'SAMPLE-94', kind: 'gate-plan', reasons: [agent], why: agent }] }),
  ];
  for (const l of lines) for (const bad of [title, path, 'ghp_', 'token', 'admin']) assert.ok(!l.includes(bad), `${bad} in ${l}`);
});

test('55-24 a key that fails the pattern → "a ticket"', () => {
  for (const k of ['frontend/package.json', 'feature/sample-e1', '$(id)', 'SAMPLE', 'a b-1', '../x-1', '', null, 'x'.repeat(30) + '-1']) assert.equal(keyWords(k), 'a ticket', String(k));
  for (const k of ['SAMPLE-94', 'SAMPLE-E1', 'BKT-50']) assert.equal(keyWords(k), k);
  assert.equal(waitLine({ ticket: 'feature/x', kind: 'gate-qa' }), 'MIRAI: a ticket waits for your QA approval');
});

test('55-24 more than three waits: three named, the rest counted; parks are counted, not listed', () => {
  const waits = ['S-1', 'S-2', 'S-3', 'S-4', 'S-5'].map((ticket) => ({ ticket, kind: 'gate-plan' }));
  const l = runEndedLine({ reason: 'nothing-ready', waits: [...waits, { ticket: 'S-9', kind: 'parked' }], parked: 1 });
  assert.equal(l, 'MIRAI: run ended: nothing ready. 1 parked, S-1 waits for your plan approval, S-2 waits for your plan approval, S-3 waits for your plan approval, 2 more wait for you');
  assert.ok(l.length <= 300);
});

test('55-24: every always-wait code has its fixed words', async () => {
  const { WAIT_REASON_WORDS } = await import('../../src/run/notify-text.js');
  const { alwaysWait } = await import('../../src/agent/always-wait.js');
  const src = (await import('node:fs')).readFileSync(new URL('../../src/agent/always-wait.js', import.meta.url), 'utf8');
  const codes = [...src.matchAll(/code: '([a-z-]+)'/g)].map((m) => m[1]);
  assert.ok(codes.length >= 9 && typeof alwaysWait === 'function');
  for (const c of new Set(codes)) assert.ok(WAIT_REASON_WORDS[c], `words for ${c}`);
});

// Unit 56 (56-47, K6, K10): the counts are the report's; a land that stopped is a wait.
test('56-47: one lone MR and one land stopped ci-failed → "1 MR open", the CI wait named, no "ready for your review"', () => {
  const l = runEndedLine({ reason: 'nothing-ready', landed: 0, mrs: 1, waits: [{ ticket: 'SAMPLE-91', kind: 'needs-you', step: 'land', condition: 'ci-failed' }] });
  assert.equal(l, 'MIRAI: run ended: nothing ready. 1 MR open, SAMPLE-91 waits for you: CI failed');
  assert.ok(!l.includes('ready for your review'));
  assert.equal(runEndedLine({ reason: 'nothing-ready', mrs: 2, short: 'PR' }), 'MIRAI: run ended: nothing ready. 2 PRs open');
});

test('56-47 (K10): one stop-word table: every stop_reason value has words; fault with docker-down is Docker\'s', async () => {
  const { STOP_WORDS, stopWords } = await import('../../src/run/notify-text.js');
  const src = (await import('node:fs')).readFileSync(new URL('../../src/store/run-log.js', import.meta.url), 'utf8');
  const pattern = /stop_reason: \{ type: 'string', pattern: \/\^\(([^)]+)\)\$/.exec(src)[1];
  for (const r of pattern.split('|').filter((x) => !x.includes('['))) assert.ok(STOP_WORDS[r], r);
  assert.equal(stopWords('fault', 'docker-down'), 'run stopped: Docker is down');
  assert.equal(stopWords('fault', 'disk-full'), 'run stopped: an environment fault');
  assert.equal(runEndedLine({ reason: 'fault', faultCode: 'docker-down' }), 'MIRAI: run stopped: Docker is down. start Docker, then mirai resume');
});
