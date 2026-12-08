import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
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
  assert.throws(() => mergeChecks({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf }), (e) => e.code === 'mr-head-moved');
  // And the host's own pin: merging the old head is refused (GitHub's 409), nothing merged.
  const h = f.hostOf({ config: {}, remoteUrl: REMOTE, store: f.store, env: f.env, root: f.root });
  assert.throws(() => h.mergeMr(1, { head }), (e) => e.code === 'mr-head-moved');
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
