import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { gateBlockFor, planChecks, planGateBlock } from '../../src/run/gate-block.js';

// Unit 51i (pilot F95): one fixed block at a gate; checks from the plan itself.

const plan = (rows, map) => `---\nticket: BKT-59\n---\n\n## Test list\n\n| Test | Test ID | AC | Level | Kind |\n|---|---|---|---|---|\n${rows.join('\n')}\n\n## Code map\n\n| Path | Change | Why |\n|---|---|---|\n${map.join('\n')}\n`;

test('51i: the plan block has every part, in order, each command on its own line', () => {
  const text = plan(['| year | `backend/tests/HolidayIndexTest.php::test_year` | AC-BKT-59.1 | unit | red |'], ['| backend/app/Year.php | add | helper |']);
  const block = planGateBlock({ ticket: 'BKT-59', planPath: '/Users/x/Library/Application Support/mirai/plan.md', planText: text, checkout: '/Users/x/thudos' });
  const at = (s) => block.findIndex((l) => l.startsWith(s));
  assert.ok(at('What this is:') < at('Read:') && at('Read:') < at('Check:') && at('Check:') < at('Approve if') && at('Approve if') < at('In your terminal') && at('In your terminal') < at('After your approval'));
  assert.match(block[at('Read:')], /file:\/\/\/Users\/x\/Library\/Application%20Support\/mirai\/plan\.md/);
  assert.ok(block.includes('  1.  cd /Users/x/thudos'));
  assert.ok(block.includes('  2.  mirai approve BKT-59 --plan'));
});

test('51i: a red test in a file the code step also changes is called out (F99)', () => {
  const text = plan(['| year | `backend/tests/HolidayIndexTest.php::test_year` | AC-BKT-59.1 | unit | red |'], ['| backend/tests/HolidayIndexTest.php | change | old tests |']);
  assert.ok(planChecks(text).some((l) => l.startsWith('- Watch: red tests go into backend/tests/HolidayIndexTest.php')));
});

test('51i, 55-20: a plan with no red test says nothing will be seen failing (F104), the rows counted', () => {
  const text = plan(['| window | `frontend/src/test/window.test.tsx` | AC-BKT-56.1 | frontend-unit | after |'], ['| frontend/src/test/window.test.tsx | add | tests |', '| frontend/src/window.ts | change | the window |']);
  assert.ok(planChecks(text).some((l) => l.startsWith('- nothing in this plan is seen failing first')));
});

test('51k: a test-only plan says so (F110), not "no red test"; the block shows your last note (F111)', () => {
  const text = plan(['| older tests | `backend/tests/Feature/HolidayIndexTest.php::test_a` | AC-BKT-59.1 | unit | after: test-only |'], ['| backend/tests/Feature/HolidayIndexTest.php | change | years |', '| backend/tests/Support/CurrentYear.php | add | helper |', '| backend/app/Http/HolidayController.php | read | the rule |']);
  const checks = planChecks(text);
  assert.ok(checks.some((l) => l.startsWith('- Test-only: it changes no production code')), checks.join('\n'));
  assert.ok(!checks.some((l) => l.startsWith('- nothing in this plan is seen failing first')));
  const block = planGateBlock({ ticket: 'BKT-59', planPath: '/p/plan.md', planText: text, note: 'NO red rows: all after' });
  const at = (s) => block.findIndex((l) => l.startsWith(s));
  assert.ok(at('Your note for this plan: "NO red rows: all after"') > at('Read:') && at('Your note for this plan') < at('Check:'));
  assert.ok(!planGateBlock({ ticket: 'BKT-59', planPath: '/p/plan.md', planText: text }).some((l) => l.startsWith('Your note')));
  // gateBlockFor passes the note it's given.
  assert.match(gateBlockFor({ kind: 'gate-plan' }, 'BKT-59', { store: { dir: '/s', checkout: '/c' }, readText: () => text, note: 'shape it so' }), /Your note for this plan: "shape it so"/);
});

test('51i: other stops get no block', () => {
  assert.equal(gateBlockFor({ kind: 'needs-you' }, 'BKT-1', { store: { dir: '/s', checkout: '/c' }, readText: () => null }), '');
  assert.match(gateBlockFor({ kind: 'gate-qa' }, 'BKT-1', { store: { dir: '/s', checkout: '/c' }, readText: () => null }), /mirai approve BKT-1 --qa/);
});

// Unit 51n (pilot F117): a plan that fails the lint can only be rejected; step 2 says so.
test('51n F117: step 2 at a lint-failing plan says answer r, a is refused', () => {
  const text = plan(['| year | `backend/tests/HolidayIndexTest.php::test_year` | AC-BKT-59.1 | unit | red |'], ['| backend/app/Year.php | add | helper |']);
  const bad = planGateBlock({ ticket: 'BKT-59', planPath: '/p/plan.md', planText: text, lintProblems: 8 });
  assert.ok(bad.includes('      answer r (this plan fails the lint: 8 problem(s); a is refused) and give your line'), bad.join('\n'));
  assert.ok(!bad.some((l) => l.includes('answer a to approve')));
  assert.ok(planGateBlock({ ticket: 'BKT-59', planPath: '/p/plan.md', planText: text }).includes('      answer a to approve, or r to reject and give your line'));
  assert.match(gateBlockFor({ kind: 'gate-plan' }, 'BKT-59', { store: { dir: '/s', checkout: '/c' }, readText: () => text, note: null, lintProblems: () => 3 }), /answer r \(this plan fails the lint: 3 problem\(s\); a is refused\)/);
});

// Unit 51n (pilot F119): the no-test rows are counted and each is named with its reason.
test('51n F119: the Tests line counts no-test rows; one line per row; all no-test is a Watch', () => {
  const text = plan([
    '| older tests | `backend/tests/Feature/HolidayIndexTest.php::test_a` | AC-BKT-59.2 | unit | after: test-only |',
    '| only one file | | AC-BKT-59.6 | no-test: diff fact; the build refuses any file outside the Code map | |',
  ], ['| backend/tests/Feature/HolidayIndexTest.php | change | years |']);
  const checks = planChecks(text);
  assert.match(checks[0], /1 after, 1 no-test\./);
  assert.ok(checks.includes('- No test for AC-BKT-59.6: diff fact; the build refuses any file outside the Code map. Approve only if it is a fact the review or the build checks (the diff, a search), not behaviour.'), checks.join('\n'));
  assert.ok(!checks.some((l) => l.startsWith('- Watch: no AC has a test')));
  const all = plan(['| only one file | | AC-BKT-59.6 | no-test: diff fact | |'], ['| docs/x.md | change | words |']);
  const allChecks = planChecks(all);
  assert.ok(allChecks.includes('- Watch: no AC has a test: check that none is behaviour.'), allChecks.join('\n'));
  assert.ok(!allChecks.some((l) => l.startsWith('- nothing in this plan is seen failing first')), 'no "no red test" when no row is a test');
  assert.ok(!planChecks(all.replace('ticket: BKT-59', 'ticket: BKT-59\ntests: optional')).some((l) => l.startsWith('- Watch: no AC')));
  const none = plan(['| year | `backend/tests/HolidayIndexTest.php::test_year` | AC-BKT-59.1 | unit | red |'], ['| backend/app/Year.php | add | helper |']);
  assert.ok(!planChecks(none).some((l) => l.includes('no-test') || l.startsWith('- No test for')));
});

// Unit 55 (55-25, F95's rest): every gate's block has 51i's parts, in order.
test('55-25: the plan, QA, ticket-approval, merge and own-MR blocks share the parts, in order', async () => {
  const { blockPartIndexes, BLOCK_PARTS, mergeGateBlock, ownMrGateBlock, qaGateBlock, ticketApprovalBlock } = await import('../../src/run/gate-block.js');
  const text = plan(['| year | `backend/tests/HolidayIndexTest.php::test_year` | AC-BKT-59.1 | unit | red |'], ['| backend/app/Year.php | add | helper |']);
  const blocks = {
    plan: planGateBlock({ ticket: 'BKT-59', planPath: '/p/plan.md', planText: text, checkout: '/c' }),
    qa: qaGateBlock({ ticket: 'BKT-59', checkout: '/c' }),
    tickets: ticketApprovalBlock({ initiative: 'notes', tickets: [{ key: 'SAMPLE-91' }, { key: 'SAMPLE-92', after: ['SAMPLE-91'] }], epics: [{ key: 'SAMPLE-E1', path: '/c/docs/epic.md', branches: 'epic' }], folder: '/c/docs/tickets', checkout: '/c', approve: 'mirai approve SAMPLE-E1 --file docs/epic.md' }),
    ticketMerge: mergeGateBlock({ kind: 'direct', key: 'SAMPLE-97', mr: { ref: '#4', url: 'https://github.com/o/r/pull/4' }, integration: 'main', checkout: '/c', proofs: 'valid at its head abc1234', verify: 'on the host green, here green', protectedPaths: [] }),
    epicMerge: mergeGateBlock({ kind: 'epic', key: 'SAMPLE-E1', integration: 'main', checkout: '/c', unreviewed: ['SAMPLE-92'] }),
    ownMr: ownMrGateBlock({ kind: 'key', number: 5, ref: '#5', integration: 'main', checkout: '/c', keys: [{ label: 'ann', keyId: 'k-1', kind: 'human', fingerprint: 'SHA256:abc' }] }),
  };
  assert.equal(BLOCK_PARTS.length, 6);
  for (const [name, lines] of Object.entries(blocks)) {
    const at = blockPartIndexes(lines);
    assert.ok(at.every((i) => i >= 0), `${name}: every part (${JSON.stringify(at)})\n${lines.join('\n')}`);
    assert.ok(at.every((i, n) => n === 0 || i > at[n - 1]), `${name}: in order (${JSON.stringify(at)})`);
    // Each terminal command on its own line, numbered, after "In your terminal".
    assert.ok(lines.slice(at[4]).some((l) => /^ {2}2\. {2}mirai /.test(l)), `${name}: the command line`);
    assert.ok(lines.some((l) => l.includes('you should see:')), `${name}: the line you should see`);
  }
});

// Unit 55 (55-27): the ticket-approval block for a seeded initiative.
test('55-27: the ticket-approval block: n tickets in m epics, the folder and epic links, the checks, the approve command, then mirai run --plan', async () => {
  const { ticketApprovalBlock } = await import('../../src/run/gate-block.js');
  const b = ticketApprovalBlock({ initiative: 'holidays', tickets: [{ key: 'SAMPLE-91' }, { key: 'SAMPLE-92', after: ['SAMPLE-91'] }, { key: 'SAMPLE-93', after: ['SAMPLE-92'] }], epics: [{ key: 'SAMPLE-E1', path: '/Users/x/app/docs/mirai/epic.md', branches: 'epic' }], folder: '/Users/x/app/docs/mirai/tickets', checkout: '/Users/x/app', approve: 'mirai approve SAMPLE-E1 --file docs/mirai/epic.md' });
  assert.equal(b[0], 'What this is: the ticket planner\'s tickets for holidays: 3 tickets in 1 epic. Nothing is planned or built until you approve them.');
  assert.ok(b.includes('Read: file:///Users/x/app/docs/mirai/tickets   (the tickets)'));
  assert.ok(b.some((l) => l.includes('file:///Users/x/app/docs/mirai/epic.md') && l.includes('the epic SAMPLE-E1')));
  assert.ok(b.includes('- The order: SAMPLE-92 after SAMPLE-91; SAMPLE-93 after SAMPLE-92. A ticket that needs another\'s code must name it in `after`.'), b.join('\n'));
  assert.ok(b.some((l) => l.startsWith('- SAMPLE-E1\'s branches: epic: MIRAI lands each proven ticket')));
  assert.ok(b.some((l) => l.startsWith('- Each acceptance criterion is testable')));
  assert.ok(b.some((l) => l.includes('looks already built') && l.includes('F104')));
  assert.ok(b.includes('  1.  cd /Users/x/app'));
  assert.ok(b.includes('  2.  mirai approve SAMPLE-E1 --file docs/mirai/epic.md'));
  assert.ok(b.some((l) => /each drop, merge or split asks its reason/.test(l)));
  assert.equal(b.at(-1), 'After your approval, the tickets are ready to run. Then: mirai run --plan SAMPLE-E1 to see the run (the order, each plan\'s gate, what it waits on).');
  const direct = ticketApprovalBlock({ initiative: 'x', tickets: [{ key: 'A-1' }], epics: [{ key: 'A-E', branches: 'direct' }] });
  assert.ok(direct.some((l) => l.startsWith('- A-E\'s branches: direct: each ticket gets its own MR')));
  assert.ok(direct.some((l) => l.includes('no ticket names an `after`')));
});

// Unit 55 (55-28): the merge block's optional parts, rendered when given.
test('55-28: the merge block names files Rex didn\'t read, automatic plan approvals, unreviewed tickets and protected paths when given', async () => {
  const { mergeGateBlock } = await import('../../src/run/gate-block.js');
  const t = mergeGateBlock({ kind: 'direct', key: 'SAMPLE-97', mr: { ref: '#4', url: 'https://github.com/o/r/pull/4' }, integration: 'main', checkout: '/c', proofs: 'valid at its head abc1234', verify: 'on the host green, here green', unread: ['app/b.js'], autoApprovals: [{ ticket: 'SAMPLE-97', label: 'jet' }], protectedPaths: ['.github/workflows/ci.yml'] });
  assert.equal(t[0], 'What this is: SAMPLE-97\'s MR (#4) waits for your merge into main. Your merge is the gate: nothing reaches main without it.');
  assert.ok(t.includes('Read: https://github.com/o/r/pull/4   and the whole diff: mirai review-mr SAMPLE-97 --diff'));
  assert.ok(t.includes('- The proofs at the head: valid at its head abc1234.'));
  assert.ok(t.includes('- mirai-verify: on the host green, here green; red here or on the host refuses the merge.'));
  assert.ok(t.includes('- Rex didn\'t read: app/b.js. Read those files yourself before you merge.'));
  assert.ok(t.some((l) => l.startsWith('- SAMPLE-97\'s plan was approved automatically for jet: no person read that plan.')));
  assert.ok(t.includes('- Protected paths changed: .github/workflows/ci.yml. Read each change line by line.'));
  assert.ok(t.includes('  2.  mirai merge SAMPLE-97'));
  assert.ok(t.some((l) => /send it back \(mirai send-back SAMPLE-97\)/.test(l)));
  const plainOne = mergeGateBlock({ kind: 'direct', key: 'SAMPLE-97' });
  assert.ok(!plainOne.some((l) => /Rex didn't read|approved automatically/.test(l)));
  const e = mergeGateBlock({ kind: 'epic', key: 'SAMPLE-E1', integration: 'main', unreviewed: ['SAMPLE-92', 'SAMPLE-93'] });
  assert.ok(e[0].startsWith('What this is: SAMPLE-E1\'s epic MR waits for your merge into main.'));
  assert.ok(e.includes('- Tickets you haven\'t reviewed: SAMPLE-92, SAMPLE-93 (the merge asks you to type their number).'));
  assert.ok(e.at(-1).includes('the epic\'s tickets are done'));
  assert.ok(mergeGateBlock({ kind: 'epic', key: 'SAMPLE-E1', unreviewed: [] }).includes('- You reviewed every landed ticket.'));
});

test('55-18: under your autonomous preset, the plan block starts with why it still waits', async () => {
  const { planGateBlock: block, gateBlockFor } = await import('../../src/run/gate-block.js');
  const b = block({ ticket: 'SAMPLE-94', planPath: '/p/plan.md', planText: '', autonomousWhy: ['a high-risk ticket', 'it declares protected paths'] });
  assert.equal(b[0], 'Under your autonomous preset this plan still waits for you because: a high-risk ticket; it declares protected paths.');
  assert.ok(block({ ticket: 'SAMPLE-94', planPath: '/p/plan.md', planText: '' })[0].startsWith('What this is:'), 'supervised: no such line');
  const store = { dir: '/s', checkout: '/c', branch: 'main', gitEnv: {} };
  const viaStop = gateBlockFor({ kind: 'gate-plan', autonomousWhy: ['no machine key here: mirai key new --machine, then mirai key publish (it proposes the key for review)'] }, 'SAMPLE-94', { store, readText: () => '', note: null });
  assert.match(viaStop, /^\nUnder your autonomous preset this plan still waits for you because: no machine key here: mirai key new --machine/);
});
