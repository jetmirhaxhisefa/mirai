import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import mergeCmd from '../../src/cli/commands/merge.js';
import reviewMrCmd from '../../src/cli/commands/review-mr.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { COMMANDS, GATES } from '../../src/mcp/tools/commands.js';
import { codeMap, packetData, packetText } from '../../src/review/packet.js';
import { mergeChecks } from '../../src/review/merge.js';
import { ciState } from '../../src/ship/host.js';
import { branchKeys } from '../../src/sign/keys.js';
import { commitOf, symbolicBranch } from '../../src/store/git.js';
import { readJournal, ticketFacts } from '../../src/store/journal.js';
import { needsTest } from '../helpers/needs.js';
import { REMOTE, shipped, term } from './host-stand-in.js';

// Unit 30a: tests of macOS-only code, left out (and listed) where it can't run.
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

// Unit 29d: mirai review-mr and mirai merge. No network: a stand-in gh plays GitHub over a local
// bare repo (its branches), pull requests in a JSON file, and a merge that really merges, pinned to
// the head (another sha is refused, as GitHub's 409).


launchTest('29d: the packet: files against the Code map, tests, the review\'s depth, proofs at the head, CI, mergeable', async () => {
  const f = await shipped();
  const d = packetData({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf });
  assert.equal(d.mr.state, 'open');
  assert.equal(d.host.state, 'open');
  assert.equal(d.head_is_mirais, true);
  assert.equal(d.proofs.outcome, 'pass');
  assert.equal(d.host.mergeable, true);
  assert.equal(d.host.ci.state, 'none');
  assert.ok(d.files.length >= 1);
  assert.ok(d.review && d.review.outcome === 'pass');
  const text = packetText(d);
  assert.match(text, /^PMT-31 · PR #1 open · proofs valid at its head [0-9a-f]{7} · CI: none \(local-only\)$/m);
  assert.match(text, /^Merge {6}the host can merge it · M1 if you merge now: as is$/m);
  // A file the plan doesn't name is flagged.
  assert.ok(d.files.some((x) => x.flag === 'not in the plan\'s Code map') || d.files.every((x) => !x.flag));
  assert.deepEqual(codeMap('# p\n\n## Code map\n\n| Path | Symbols | Change |\n|---|---|---|\n| `app/A.php` | `A` | change |\n| `app/B.php` | `B` | read |\n'), [{ path: 'app/A.php', change: 'change' }, { path: 'app/B.php', change: 'read' }]);
  // CI states.
  assert.equal(ciState([]), 'none');
  assert.equal(ciState([{ state: 'passed' }, { state: 'pending' }]), 'pending');
  assert.equal(ciState([{ state: 'passed' }, { state: 'failed' }]), 'failed');
  assert.equal(ciState([{ state: 'passed' }]), 'passed');
  // From your session (no terminal): the packet and the terminal command, no decision.
  let out = '';
  assert.equal(await reviewMrCmd.run({ positionals: ['PMT-31'], values: {} }, { cwd: f.root, env: f.env, stdin: { isTTY: false }, stdout: { isTTY: false, write: (s) => (out += s) }, hostOf: f.hostOf }), EXIT.OK);
  assert.match(out, /to merge it, in your terminal: mirai merge PMT-31/);
  // Unit 55 (55-28): the merge block, before the terminal command.
  assert.match(out, /^What this is: PMT-31's PR \(#1\) waits for your merge into main\. Your merge is the gate/m);
  assert.match(out, /^- The proofs at the head: valid at its head [0-9a-f]{7}\.$/m);
  assert.match(out, /^ {2}2\. {2}mirai merge PMT-31$/m);
  assert.ok(out.indexOf('What this is:') < out.indexOf('to merge it, in your terminal'));
  // On the session list: review-mr read-only; merge a gate.
  assert.deepEqual(COMMANDS['review-mr'].argv({ ticket: 'PMT-31', diff: true }), ['review-mr', 'PMT-31', '--diff']);
  assert.match(GATES.merge({ ticket: 'PMT-31' }), /^mirai merge PMT-31/);
});

launchTest('29d: merge refuses: a head pushed after MIRAI, CI failing or pending, not mergeable, a wrong key typed, no terminal', async () => {
  const f = await shipped();
  // CI failing, then pending; not mergeable.
  f.gh.write((s) => { s.ci = [{ name: 'tests', status: 'completed', conclusion: 'failure' }]; });
  assert.throws(() => mergeChecks({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf }), (e) => e.code === 'ci-failed');
  f.gh.write((s) => { s.ci = [{ name: 'tests', status: 'in_progress', conclusion: null }]; });
  assert.throws(() => mergeChecks({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf }), (e) => e.code === 'ci-pending');
  f.gh.write((s) => { s.ci = []; s.mergeable = false; });
  assert.throws(() => mergeChecks({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf }), (e) => e.code === 'mr-not-mergeable');
  f.gh.write((s) => { s.mergeable = true; });
  // A wrong key typed: nothing merged, nothing signed.
  const wrong = await term(mergeCmd, f, ['PMT-31'], ['PMT-99']);
  assert.notEqual(wrong.code, EXIT.OK);
  assert.equal(readJournal(f.store).events.filter((e) => e.type === 'approval' && e.kind === 'merge').length, 0);
  assert.equal(f.gh.read().prs[0].state, 'OPEN');
  // No terminal.
  let out = '';
  await assert.rejects(mergeCmd.run({ positionals: ['PMT-31'], values: {} }, { cwd: f.root, env: f.env, stdin: { isTTY: false }, stdout: { isTTY: false, write: (s) => (out += s) } }), (e) => e.exitCode === EXIT.NEEDS_HUMAN);
  // A commit someone pushed to the MR's branch after MIRAI: refused before anything.
  const branch = f.gh.read().prs[0].headRefName;
  const head = f.bareGit('rev-parse', `refs/heads/${branch}`);
  const other = f.bareGit('commit-tree', '-p', head, '-m', 'by hand', `${head}^{tree}`);
  f.bareGit('update-ref', `refs/heads/${branch}`, other);
  // Unit 57 (57-57, F193): the refusal names both ways on, never review-mr alone.
  // F196: and it forgets the cached host read, so the next command sees your merge on the host.
  const hostCache = join(f.store.dir, 'judged', 'host.json');
  mkdirSync(join(f.store.dir, 'judged'), { recursive: true });
  writeFileSync(hostCache, `${JSON.stringify({ at: Date.now(), numbers: [1], merged: [] })}\n`);
  assert.throws(() => mergeChecks({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf }), (e) => e.code === 'mr-head-moved' && /merge it on the host as an edited ticket \(your next MIRAI command asks why\), or mirai send-back PMT-31/.test(e.hint) && !/review-mr/.test(e.hint));
  assert.equal(existsSync(hostCache), false);
  // The packet's line too.
  const pk = await term(reviewMrCmd, f, ['PMT-31'], ['q']);
  assert.match(pk.out, /someone pushed after MIRAI\. Two ways on: merge it on the host as an edited ticket \(your next MIRAI command asks why\), or mirai send-back PMT-31/);
  // And the host's own pin: merging the old head is refused (GitHub's 409), nothing merged; there the
  // head moved after your review, so it keeps "review it again".
  const h = f.hostOf({ config: {}, remoteUrl: REMOTE, store: f.store, env: f.env, root: f.root });
  assert.throws(() => h.mergeMr(1, { head }), (e) => e.code === 'mr-head-moved' && /review it again/.test(e.hint));
  assert.equal(f.gh.read().prs[0].state, 'OPEN');
});

launchTest('29d: merge from the review: signed, pinned to the head, a merge commit, the branch deleted, main fast-forwarded, the ticket done; again refused', async () => {
  const f = await shipped();
  const before = f.bareGit('rev-parse', 'refs/heads/main');
  const branch = f.gh.read().prs[0].headRefName;
  const head = f.bareGit('rev-parse', `refs/heads/${branch}`);
  const r = await term(reviewMrCmd, f, ['PMT-31'], ['m', 'PMT-31']);
  assert.equal(r.code, EXIT.OK, `${r.out}\n${r.err?.message ?? ''}`);
  assert.match(r.out, /Decide: \[m\]erge {2}\[s\]end back {2}\[l\]ater {2}\[q\]uit/);
  assert.match(r.out, /merged: PMT-31's pull request .* as [0-9a-f]{7} \(your merge, signed\); PMT-31 is done\n/);
  const pr = f.gh.read().prs[0];
  assert.equal(pr.state, 'MERGED');
  const mergeSha = pr.mergeCommit.oid;
  assert.deepEqual(f.bareGit('rev-list', '--parents', '-n', '1', mergeSha).split(' ').slice(1), [before, head], 'a merge commit of main and the reviewed head');
  assert.deepEqual(f.gh.read().deleted, [branch], 'the branch deleted on the host');
  // The journal: your signed approval of kind merge, then mr_merged with the head and merge commit.
  const events = readJournal(f.store, { keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv) }).events;
  const ap = events.filter((e) => e.type === 'approval' && e.kind === 'merge');
  assert.deepEqual(ap.map((e) => [e.by, Boolean(e.signature), e.path, e.decision]), [['human', true, 'mr/1', 'accepted']]);
  const merged = events.find((e) => e.type === 'mr_merged');
  assert.deepEqual([merged.head, merged.merge_sha], [head, mergeSha]);
  assert.equal(ticketFacts(events, 'PMT-31').mr, 'merged');
  // Your checkout: on main, at the merge.
  assert.equal(symbolicBranch(f.store.checkout, 'HEAD', f.store.gitEnv), 'main');
  assert.equal(commitOf(f.store.checkout, 'refs/heads/main', f.store.gitEnv), mergeSha);
  // Again: refused, it's done.
  const again = await term(mergeCmd, f, ['PMT-31'], ['PMT-31']);
  assert.notEqual(again.code, EXIT.OK);
  assert.match(again.err.message, /merged already/);
});

launchTest('29d: later and an empty send back change nothing; a dirty work tree: the host merges, your checkout is left, said', async () => {
  const f = await shipped();
  const later = await term(reviewMrCmd, f, ['PMT-31'], ['l']);
  assert.match(later.out, /left as it is/);
  // Unit 46: send back asks for your findings; none written and no comment ticked writes nothing.
  const send = await term(reviewMrCmd, f, ['PMT-31'], ['s', '']);
  assert.equal(send.code, EXIT.OK, send.err?.message);
  assert.match(send.out, /nothing to send back: no finding written and no comment ticked; nothing was written/);
  assert.equal(f.gh.read().prs[0].state, 'OPEN');
  const here = symbolicBranch(f.store.checkout, 'HEAD', f.store.gitEnv);
  writeFileSync(join(f.root, 'scratch.txt'), 'mine\n');
  const r = await term(mergeCmd, f, ['PMT-31'], ['PMT-31']);
  assert.equal(r.code, EXIT.OK, r.err?.message);
  assert.match(r.out, /^note: your work tree has 1 uncommitted change\(s\), so your checkout is left as it is/m);
  assert.equal(symbolicBranch(f.store.checkout, 'HEAD', f.store.gitEnv), here);
  assert.equal(f.gh.read().prs[0].state, 'MERGED');
});

// Unit 51n (G2): what the plan gate showed is shown again at the merge: each AC the approved plan
// leaves without a test, with its reason, under "Not proved by a test"; nothing when there is none.
test('51n G2: review-mr and the MR description list "Not proved by a test"; absent when there is none', async () => {
  const { notTestedOf } = await import('../../src/ship/describe.js');
  const { renderMrDescription } = await import('../../src/reports/render.js');
  const plan = '---\nid: S-1-plan\ntype: plan\n---\n## Test list\n\n| Test | Test ID | Symbol | AC | Level | Kind |\n|---|---|---|---|---|---|\n| older tests | `backend/tests/Feature/TaskApiTest.php::test_a` | `X` | AC-S-1.1 | unit | after: test-only |\n| only one file | | | AC-S-1.3 | no-test: diff fact; only `backend/tests/Feature/TaskApiTest.php` changes | |\n';
  const notTested = notTestedOf(plan);
  assert.deepEqual(notTested, [{ ac: 'AC-S-1.3', reason: 'diff fact; only backend/tests/Feature/TaskApiTest.php changes' }]);
  assert.deepEqual(notTestedOf(plan.replace(/\| only one file[^\n]*\n/, '')), []);
  const d = { ticket: 'S-1', mr: null, proofs: { outcome: 'no-head' }, host: null, files: [], tests: [], known_failures: [], review: null, not_tested: notTested };
  const text = packetText(d);
  assert.match(text, /^Not proved by a test \(the plan's no-test rows, approved at the plan gate; the review checked each reason against the diff\):\n {2}AC-S-1\.3: diff fact; only backend\/tests\/Feature\/TaskApiTest\.php changes$/m);
  assert.doesNotMatch(packetText({ ...d, not_tested: [] }), /Not proved by a test/);
  const data = { ticket: { id: 'S-1', title: 'clock-proof tests' }, why: 'The tests break on some dates.', what_changed: ['the older tests follow a frozen clock'], review: { rounds: 1 }, followups: [], risk: { level: 'normal' }, links: [] };
  const body = renderMrDescription({ ...data, not_tested: notTested });
  assert.match(body, /Not proved by a test \(the plan's no-test rows[^\n]*\n\n- AC-S-1\.3: diff fact; only backend\/tests\/Feature\/TaskApiTest\.php changes/);
  assert.doesNotMatch(renderMrDescription(data), /Not proved by a test/);
});

// Unit 54 (54-3, 54-27, 54-44, 54-51, 54-53, 54-57): mirai-verify, on the host and here, before the merge.
launchTest('54-27, 54-51, 54-44, 54-53: a red host check refuses (ci_checked + ci_bypass logged); a host error with a green local result merges with the note; a check on another head refuses; squash-only refuses before the key, no merge call; the packet line', async () => {
  const f = await shipped();
  const run = (conclusion, status = 'completed') => ({ id: 77, name: 'mirai-verify', status, conclusion, started_at: '2026-12-11T10:00:00Z' });
  const result = (head) => ({ title: 'mirai-verify result', message: JSON.stringify({ base: 'a'.repeat(40), head, verifier: '0.0.0 x' }) });
  const head = f.gh.read().prs[0].headRefOid ?? f.bareGit('rev-parse', `refs/heads/${f.gh.read().prs[0].headRefName}`);
  // Red on the host (the job's own marker).
  f.gh.write((s) => { s.ci = [run('failure')]; s.annotations = { 77: [{ title: 'mirai-verify red', message: 'secret a token in config.js' }, result(head)] }; });
  assert.throws(() => mergeChecks({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf }), (e) => e.code === 'mirai-verify' && /red on the host: secret/.test(e.message));
  let events = readJournal(f.store).events;
  assert.deepEqual(events.filter((e) => e.type === 'ci_checked').map((e) => [e.item, e.host, e.local, e.rule]), [['PMT-31', 'red', 'green', 'secret']]);
  assert.deepEqual(events.filter((e) => e.type === 'ci_bypass').map((e) => [e.ticket, e.rule]), [['PMT-31', 'secret']]);
  // A host error (cancelled): the local result decides, with the note.
  f.gh.write((s) => { s.ci = [run('cancelled')]; s.annotations = {}; });
  const c = mergeChecks({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf });
  assert.match(c.ci.notes.join('\n'), /mirai-verify couldn't run on the host \(.+\): your local result decides/);
  events = readJournal(f.store).events;
  assert.equal(events.filter((e) => e.type === 'ci_checked').at(-1).host, 'host-error');
  // Green, but on another head.
  f.gh.write((s) => { s.ci = [run('success')]; s.annotations = { 77: [result('b'.repeat(40))] }; });
  assert.throws(() => mergeChecks({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf }), (e) => e.code === 'mirai-verify' && /ran on bbbbbbbbbbbb, not on the head/.test(e.message));
  // Green on the head: through; the packet line.
  f.gh.write((s) => { s.annotations = { 77: [result(head)] }; });
  assert.equal(mergeChecks({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf }).ci.ok, true);
  assert.match(packetText(packetData({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf })), /^ {2}mirai-verify: green · here: green$/m);
  // Squash-only: refused before your key, no merge call.
  f.gh.write((s) => { s.allowMergeCommit = false; s.calls = []; });
  const r = await term(mergeCmd, f, ['PMT-31'], ['PMT-31']);
  assert.notEqual(r.code, EXIT.OK);
  assert.match(r.err.message, /MIRAI merges with merge commits: Settings → General → Pull Requests/);
  assert.ok(!f.gh.read().calls.some((x) => x.some((y) => /\/merge$/.test(y))), 'no merge call');
  assert.ok(!/passphrase|type PMT-31/.test(r.out), 'refused before the key');
});

// Unit 55 (55-31, F102): review-mr says which changed files Rex didn't read; nothing when it read
// them all, or when nobody can tell.
test('55-31: review-mr names the changed files Rex didn\'t read', () => {
  const review = { n: 1, round: 1, outcome: 'pass', commit: 'a'.repeat(40), blocking: 0, followups: [], depth: null, not_given: [], related_tests: 0 };
  const d = { ticket: 'S-1', mr: null, proofs: { outcome: 'no-head' }, host: null, files: [], tests: [], known_failures: [], not_tested: [], review: { ...review, unread: ['app/Big.php', 'app/Other.php'] } };
  assert.match(packetText(d), /^ {2}Rex didn't read: app\/Big\.php, app\/Other\.php \(a follow-up asked once; read them before you merge\)$/m);
  assert.doesNotMatch(packetText({ ...d, review: { ...review, unread: [] } }), /didn't read/);
  assert.doesNotMatch(packetText({ ...d, review: { ...review, unread: null } }), /didn't read/);
});

test('55-20, 55-21: the packet says a plan was approved automatically, and that nothing was seen failing first', async () => {
  const { packetText: text } = await import('../../src/review/packet.js');
  const d = { ticket: 'SAMPLE-94', mr: { state: 'open', number: 9, url: null }, proofs: { outcome: 'pass' }, head: 'a'.repeat(40), files: [], known_failures: [], tests: [], review: null, auto_approvals: [{ ticket: 'SAMPLE-94', words: 'plan approved automatically for its developer (standing opt-in of 2026-12-11, key k-0123456789abcdef) at 2026-12-12 03:14 UTC: no one read this plan' }], no_red: { words: 'nothing in this plan is seen failing first: its tests lock in behaviour that may already exist (F104); check that the ticket isn\'t already built', counts: '3 after' } };
  const t = text(d);
  assert.match(t, /Plan: plan approved automatically for its developer \(standing opt-in of 2026-12-11, key k-0123456789abcdef\) at 2026-12-12 03:14 UTC: no one read this plan/);
  assert.match(t, /Test-first: nothing in this plan is seen failing first: .*\(F104\); check that the ticket isn't already built \(3 after\)/);
});

// Unit 56 (56-37, F107): BKT-57's review-mr flagged Ivy's e2e file as "not in the plan's Code map",
// though the plan's e2e row gives frontend/e2e/ to her step. A file under [testing] e2e_paths on a
// ticket with an e2e row, committed by the e2e step (its record names it), is "Ivy's e2e test";
// with no record naming a commit, any file under e2e_paths counts. No e2e row: still flagged.
test('56-37: Ivy\'s e2e file is "Ivy\'s e2e test", not outside the plan; on a ticket with no e2e row it is still flagged', async () => {
  const { filesAgainstPlan } = await import('../../src/review/code-map.js');
  const plan = (rows) => `# p\n\n## Code map\n\n| Path | Symbols | Change |\n|---|---|---|\n| \`frontend/src/HolidayWidget.tsx\` | HolidayWidget | change |\n\n## Test list\n\n| Test | Test ID | Symbol | AC | Level | Kind |\n|---|---|---|---|---|---|\n| widget shows holidays | \`frontend/src/HolidayWidget.test.tsx::shows\` | \`HolidayWidget\` | AC-BKT-57.1 | unit | red |\n${rows}`;
  const e2eRow = '| the holiday journey | `frontend/e2e/holidays.spec.ts` | | AC-BKT-57.2 | e2e | e2e |\n';
  const files = ['frontend/src/HolidayWidget.tsx', 'frontend/e2e/holidays.spec.ts'];
  const e2ePaths = ['frontend/e2e/**'];
  const hers = filesAgainstPlan({ files, planText: plan(e2eRow), e2ePaths, e2eFiles: new Set(['frontend/e2e/holidays.spec.ts']) });
  assert.deepEqual(hers[1], { path: 'frontend/e2e/holidays.spec.ts', change: null, flag: null, by: 'e2e' });
  assert.equal(hers[0].flag, null);
  // No record names a commit: any file under e2e_paths on the e2e ticket.
  assert.equal(filesAgainstPlan({ files, planText: plan(e2eRow), e2ePaths }).at(1).by, 'e2e');
  // The record names other files: this one wasn't hers.
  assert.equal(filesAgainstPlan({ files, planText: plan(e2eRow), e2ePaths, e2eFiles: new Set(['frontend/e2e/other.spec.ts']) }).at(1).flag, 'not in the plan\'s Code map');
  // No e2e row: still flagged.
  const none = filesAgainstPlan({ files, planText: plan(''), e2ePaths });
  assert.equal(none[1].flag, 'not in the plan\'s Code map');
  // The packet's text: listed as hers, not counted outside the plan.
  const d = { ticket: 'BKT-57', mr: null, proofs: { outcome: 'no-head' }, host: null, files: hers, tests: [], known_failures: [], review: null, not_tested: [] };
  const text = packetText(d);
  assert.match(text, /^ {2}frontend\/e2e\/holidays\.spec\.ts: Ivy's e2e test$/m);
  assert.match(text, /2 code files changed, all in the plan's Code map/);
  assert.match(packetText({ ...d, files: none }), /frontend\/e2e\/holidays\.spec\.ts {2}← not in the plan's Code map/);
});

// Unit 56 (56-12, C5): 53's two review paths run unit 48's clock: an epic packet and a landed
// ticket's ok each end with one review_time line (the epic's key, the ticket's), from a fake clock.
test('56-12: an epic packet answered l after 90 s → one review_time line for the epic; a landed ticket\'s ok → one for the ticket', async () => {
  const { epicDone } = await import('../helpers/epic.js');
  const { checkEvent } = await import('../../src/store/journal.js');
  // An epic key such as SAMPLE-E1 passes the line's ticket pattern (the schema is unchanged).
  assert.doesNotThrow(() => checkEvent({ type: 'review_time', by: 'script', ticket: 'SAMPLE-E1', head: 'a'.repeat(40), active_seconds: 1, idle_seconds: 0, keys: 1, idle_minutes: 5, ended: 'later' }));
  const f = epicDone();
  let t = Date.parse('2026-12-13T09:00:00Z');
  const now = () => new Date(t);
  const answers = (list) => ({ ask: async () => { t += 90_000; return list.shift(); }, askHidden: async () => '', close() {} });
  const tty = (prompter) => {
    let out = '';
    return { io: { cwd: f.root, env: f.env, now, prompter, stdin: { isTTY: true }, stdout: { isTTY: true, write: (x) => (out += x) }, hostOf: () => f.host, ciGate: () => ({ decision: { ok: true, notes: [] } }) }, out: () => out };
  };
  const times = () => readJournal(f.store, { keys: f.keys() }).events.filter((e) => e.type === 'review_time');
  const epic = tty(answers(['l']));
  assert.equal(await reviewMrCmd.run({ positionals: ['BKT-50'], values: {} }, epic.io), EXIT.OK, epic.out());
  assert.deepEqual(times().map((e) => [e.ticket, e.mr, e.head, e.active_seconds, e.idle_seconds, e.keys, e.ended]), [['BKT-50', 40, f.tip, 90, 0, 1, 'later']]);
  // BKT-51, landed by MIRAI: your signed ok (the key typed to confirm); answered_after_s stays.
  const landed = tty(answers(['o', 'BKT-51']));
  assert.equal(await reviewMrCmd.run({ positionals: ['BKT-51'], values: {} }, landed.io), EXIT.OK, landed.out());
  const lines = times();
  assert.equal(lines.length, 2);
  assert.deepEqual([lines[1].ticket, lines[1].active_seconds, lines[1].keys, lines[1].ended], ['BKT-51', 90, 1, 'merge']);
  const ok = readJournal(f.store, { keys: f.keys() }).events.find((e) => e.type === 'ticket_reviewed' && e.ticket === 'BKT-51');
  assert.ok(ok && ok.answered_after_s >= 90, 'answered_after_s kept');
});

// ---- Unit 56d (56d-2, 56d-3; A.10): review-mr on a judged ticket ----

// PMT-31 judged; Rex's blocking findings in two rounds: B1 in review 1, B2 in review 2 (a copy of 1).
async function judgedShipped({ handedOver = false } = {}) {
  const { readFileSync: read } = await import('node:fs');
  const { reviewPath } = await import('../../src/agent/review.js');
  const { findingFingerprint } = await import('../../src/findings/findings.js');
  const { appendEvent } = await import('../../src/store/journal.js');
  const f = await shipped();
  appendEvent(f.store, { type: 'judged_marked', by: 'script', ticket: 'PMT-31', mode: 'mirai' });
  const finding = (id, line) => ({ id, severity: 'blocking', category: 'correctness', file: 'app/Team.php', line, claim: `${id}: the rename drops members.` });
  const r1 = JSON.parse(read(reviewPath(f.store, 'PMT-31', 1), 'utf8'));
  const b1 = { ...finding('B1', 1), fingerprint: findingFingerprint(finding('B1', 1)) };
  r1.findings = [...(r1.findings ?? []), b1];
  writeFileSync(reviewPath(f.store, 'PMT-31', 1), `${JSON.stringify(r1, null, 2)}\n`);
  const b2 = { ...finding('B2', 2), fingerprint: findingFingerprint(finding('B2', 2)) };
  writeFileSync(reviewPath(f.store, 'PMT-31', 2), `${JSON.stringify({ ...r1, round: 2, findings: [...r1.findings.filter((x) => x.id !== 'B1'), b2] }, null, 2)}\n`);
  if (handedOver) appendEvent(f.store, { type: 'ticket_handed_over', by: 'script', ticket: 'PMT-31', branch: 'feature/PMT-31', at_sha: 'a'.repeat(40), handover_sha: 'a'.repeat(40), record_hash: `sha256:${'c'.repeat(64)}` });
  return { f, b1, b2 };
}

launchTest('56d-3: a judged ticket: every blocking finding of every round asked r/f with no default; signed finding_verdict lines; then the minutes at the merge', async () => {
  const { f, b1, b2 } = await judgedShipped();
  // An empty answer and another key are ignored (no default); then r for B1, f for B2; merge; your minutes.
  const r = await term(reviewMrCmd, f, ['PMT-31'], ['', 'x', 'r', 'f', 'm', 'PMT-31', '', '14']);
  assert.equal(r.code, EXIT.OK, `${r.err?.message}\n${r.out}`);
  assert.match(r.out, /a judged ticket: mark each of the reviewer's 2 blocking findings \(every round\): \[r\]eal {2}\[f\]alse/);
  assert.match(r.out, /R1 B1 correctness {2}app\/Team\.php:1 {2}B1: the rename drops members\./);
  assert.match(r.out, /R2 B2 correctness {2}app\/Team\.php:2/);
  assert.equal((r.out.match(/R1 B1 correctness/g) ?? []).length, 3, 'asked again after the empty answer and the other key');
  assert.match(r.out, /PMT-31: your hands-on minutes \(plan read, approve, review, merge\)\? MIRAI's estimate: \d+: your minutes can't be skipped/);
  const events = readJournal(f.store, { keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv) }).events;
  const v = events.filter((e) => e.type === 'finding_verdict');
  assert.deepEqual(v.map((e) => [e.by, Boolean(e.signature), e.ticket, e.finding, e.fingerprint, e.review, e.round, e.category, e.verdict]), [
    ['human', true, 'PMT-31', 'B1', b1.fingerprint, 1, 1, 'correctness', 'real'],
    ['human', true, 'PMT-31', 'B2', b2.fingerprint, 2, 2, 'correctness', 'false'],
  ]);
  const merged = events.find((e) => e.type === 'mr_merged');
  assert.ok(v.every((e) => e.seq < merged.seq), 'signed with the merge\'s own confirmation, before it merges');
  assert.equal((r.out.match(/type PMT-31 to confirm/g) ?? []).length, 1, 'one confirmation');
  const time = events.find((e) => e.type === 'judged_time');
  assert.deepEqual([time.ticket, time.minutes, time.asked], ['PMT-31', 14, 'merge']);
  assert.ok(time.seq > merged.seq);
  assert.equal(events.some((e) => e.type === 'judged_edit'), false, 'merged as is: no reason asked');
  // Every key was a touch for the estimate.
  const { readTouches } = await import('../../src/judge/time.js');
  assert.ok(readTouches(f.store).filter((t) => t.command === 'review-mr' && t.at === 'key').length >= 5);
});

launchTest('56d-3: an edited ticket (M1 handed back) asks the reason code and one line after the minutes; a second review asks no verdict again', async () => {
  const { f } = await judgedShipped({ handedOver: true });
  const r = await term(reviewMrCmd, f, ['PMT-31'], ['r', 'r', 'm', 'PMT-31', '20', 'nope', 'tests', '', 'the test missed a team with no members']);
  assert.equal(r.code, EXIT.OK, `${r.err?.message}\n${r.out}`);
  assert.match(r.out, /PMT-31: M1 says handed back \(a person's code went in\); a judged ticket fails either way\. Why\?/);
  assert.match(r.out, /nope isn't one of them/);
  assert.match(r.out, /the line can't be empty/);
  const events = readJournal(f.store, { keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv) }).events;
  const e = events.find((x) => x.type === 'judged_edit');
  assert.deepEqual([e.by, e.ticket, e.code, e.line], ['script', 'PMT-31', 'tests', 'the test missed a team with no members']);
  assert.ok(e.seq > events.find((x) => x.type === 'judged_time').seq, 'after the minutes');
  const { unjudgedBlocking } = await import('../../src/judge/verdicts.js');
  assert.deepEqual(unjudgedBlocking(f.store, 'PMT-31', events), [], 'a later review-mr asks no verdict again');
});
