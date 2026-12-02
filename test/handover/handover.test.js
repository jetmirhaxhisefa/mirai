import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { buildPrompt, preflight, runBuild } from '../../src/agent/build.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { reviewPrompt, runReview } from '../../src/agent/review.js';
import { setUpHooks } from '../../src/cli/commands/init.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { main } from '../../src/cli/main.js';
import { acceptedPaths } from '../../src/handover/handover.js';
import { ownerWorkInputs } from '../../src/handover/inputs.js';
import { PACKAGE_ROOT } from '../../src/install/parts.js';
import { prePushCheck } from '../../src/hooks/pre-push.js';
import { branchKeys } from '../../src/sign/keys.js';
import { BY_HAND, deriveTicketState } from '../../src/status/derive.js';
import { TAKE_OVER_FROM, TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { lookupBranch } from '../../src/store/branches.js';
import { handoverAt, handoverPath, ownerCommitsAt, ownerCommitsPath } from '../../src/store/handover-record.js';
import { openStore } from '../../src/store/home.js';
import { checkEvent, readJournal } from '../../src/store/journal.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { claudeWith, done, passed, passing, watch } from '../proofs/fixture.js';
import { tempDir } from '../tests/run-fixture.js';
import { needsTest } from '../helpers/needs.js';

// Unit 46, T5 and T6: `mirai handover` and `mirai handback`, through the real commands, real git,
// a bare repo standing in for the host, and stand-in agents and test runs (no model, no Docker).
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');
const LAUNCHER = join(PACKAGE_ROOT, 'bin', 'launch.js');
const AWS = `AKIA${'Q7'.repeat(8)}`;
const gitEnv = (home) => ({ PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });
const failing = async ({ name }) => ({ outcome: 'fail', id: `t-${name}`, tests: { total: 3, passed: 2, failed: 1, errors: 0, skipped: 0 }, failing: [{ id: 'tests/Unit/NewTest.php::it breaks', message: 'boom' }] });

// The fixture's ticket, reviewed and proved, with a bare repo for its host, MIRAI's hooks, and a
// stand-in host over that bare repo.
async function setUp() {
  const f = await passed();
  const rec = await f.record();
  assert.equal(rec.outcome, 'recorded', rec.why);
  const bare = join(tempDir('bare'), 'b.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', bare]);
  f.git('push', '-q', bare, 'main');
  const h = await setUpHooks({ cwd: f.root, env: f.env, stdout: { write: () => {} }, stderr: { write: () => {} } }, f.root, { node: process.execPath, launcher: LAUNCHER });
  assert.equal(h.installed, true);
  const tip = (b) => {
    const r = spawnSync('/usr/bin/git', ['ls-remote', bare, `refs/heads/${b}`], { encoding: 'utf8' });
    return r.stdout.split('\t')[0] || null;
  };
  const host = { name: 'github', pushUrl: bare, helper: null, checkAuth() {}, branchTip: tip };
  const push = (...args) => {
    const r = spawnSync('/usr/bin/git', ['push', bare, ...args], { cwd: f.root, env: gitEnv(f.home), encoding: 'utf8' });
    return { code: r.status, err: `${r.stderr}${r.stdout}` };
  };
  const cmd = async (argv, answers, extra = {}) => {
    let out = '';
    let err = '';
    const stdin = Readable.from([`${answers.join('\n')}\n`]);
    stdin.isTTY = true;
    const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: f.env, cwd: f.root, hostOf: () => host, testRun: passing, ...extra });
    return { code, out, err };
  };
  const branch = f.git('rev-parse', '--abbrev-ref', 'HEAD');
  const store = openStore(f.io);
  const state = () => readTicketStatus(store, 'PMT-31').status.state;
  const events = () => readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) }).events;
  const commit = (path, text, message, ...flags) => {
    mkdirSync(join(f.root, path, '..'), { recursive: true });
    writeFileSync(join(f.root, path), text);
    f.git('add', '-A');
    f.git('commit', '-qm', message, ...flags);
    return f.git('rev-parse', 'HEAD');
  };
  return { ...f, bare, tip, push, cmd, branch, store, state, events, commit };
}

const keysOf = (store) => branchKeys(store.checkout, store.branch, store.gitEnv);

test('46 T5: the states a handover starts from, and taking it back', () => {
  assert.deepEqual(TAKE_OVER_FROM, ['in-progress', 'in-review', 'blocked', 'built']);
  for (const from of TICKET.states) {
    const allowed = TAKE_OVER_FROM.includes(from) && from !== 'built';
    if (allowed) assert.equal(move(TICKET, from, 'taken-over', { by: 'human', item: 'T-1' }).state, 'taken-over', from);
    else if (from !== 'built') assert.throws(() => move(TICKET, from, 'taken-over', { by: 'human', item: 'T-1' }), undefined, from);
    // Never MIRAI's own move.
    if (TAKE_OVER_FROM.includes(from)) assert.throws(() => move(TICKET, from, 'taken-over', { by: 'script', item: 'T-1' }), /needs a human/);
  }
  assert.equal(move(TICKET, 'built', 'taken-over', { by: 'human', item: 'T-1' }).state, 'taken-over');
  assert.equal(move(TICKET, 'taken-over', 'in-progress', { by: 'human', item: 'T-1', choice: 'kai' }).state, 'in-progress');
  assert.equal(move(TICKET, 'taken-over', 'in-review', { by: 'human', item: 'T-1', choice: 'rex-only' }).state, 'in-review');
  assert.throws(() => move(TICKET, 'taken-over', 'in-review', { by: 'script', item: 'T-1', choice: 'rex-only' }), /needs a human/);
});

test('46 T5: a ticket you took over: written while its MR is open, done when it\'s merged ("by hand")', () => {
  const status = { ticket: 'T-1', state: 'taken-over', seq: 9 };
  assert.deepEqual(deriveTicketState(status, { mr: 'open', pushSeq: 5, proofsValidAtHead: true }), { state: 'taken-over', source: 'written', why: 'written after the latest push' });
  const merged = deriveTicketState(status, { mr: 'merged', mergedInto: 'integration' });
  assert.equal(merged.state, 'done');
  assert.equal(merged.byHand, true);
  assert.match(merged.why, new RegExp(BY_HAND));
  assert.equal(deriveTicketState({ ...status, state: 'in-review' }, { mr: 'merged', mergedInto: 'integration' }).byHand, undefined);
});

launchTest('46 T5: mirai handover: signed, committed, pushed; gate check accepts it; pre-push: no trailer beyond at_sha, the scan still runs; a forged or moved record refused', async () => {
  const f = await setUp();
  const at = f.git('rev-parse', 'HEAD');
  const store = f.store;
  assert.equal(lookupBranch(store, f.branch).length, 1);
  // No terminal: refused.
  const piped = await main(['handover', 'PMT-31'], { stdin: Readable.from(['\n']), stdout: { write: () => {} }, stderr: { write: () => {} }, env: f.env, cwd: f.root });
  assert.equal(piped, EXIT.NEEDS_HUMAN);
  // The key not typed back: nothing written.
  let r = await f.cmd(['handover', 'PMT-31'], ['', 'nope']);
  assert.equal(r.code, EXIT.FAILURE, r.err);
  assert.equal(f.git('rev-parse', 'HEAD'), at);
  assert.equal(f.state(), 'in-review');

  r = await f.cmd(['handover', 'PMT-31'], ['finishing the copy by hand', 'PMT-31']);
  assert.equal(r.code, EXIT.OK, `${r.out}${r.err}`);
  assert.match(r.out, /handed over: PMT-31 is taken-over/);
  assert.match(r.out, /pushed: /);
  const handSha = f.git('rev-parse', 'HEAD');
  assert.equal(f.git('rev-parse', 'HEAD^'), at);
  assert.equal(f.tip(f.branch), handSha, 'pushed to the host');
  assert.equal(f.state(), 'taken-over');
  assert.deepEqual(lookupBranch(store, f.branch), [], 'the branch left the registry');
  // The record, signed by your key, where it sits.
  const hand = handoverAt({ root: store.checkout, env: store.gitEnv, ticket: 'PMT-31', head: 'HEAD', keys: keysOf(store), repoId: store.repoId, branch: f.branch });
  assert.equal(hand.ok, true, hand.reason);
  assert.equal(hand.record.at_sha, at);
  assert.equal(hand.sha, handSha);
  const line = f.events().filter((e) => e.type === 'ticket_handed_over').at(-1);
  assert.equal(line.by, 'human');
  assert.ok(line.signature, 'signed');
  assert.deepEqual({ ticket: line.ticket, branch: line.branch, at_sha: line.at_sha, handover_sha: line.handover_sha, record_hash: line.record_hash, from_state: line.from_state }, { ticket: 'PMT-31', branch: f.branch, at_sha: at, handover_sha: handSha, record_hash: hand.hash, from_state: 'in-review' });
  // Again: it isn't in a state a handover starts from.
  r = await f.cmd(['handover', 'PMT-31'], ['', 'PMT-31']);
  assert.equal(r.code, EXIT.BLOCKED);
  assert.match(r.err, /taken-over: a handover starts from/);

  // gate check accepts the record (no bad-record): the proofs still match the code.
  const g = f.check('HEAD');
  assert.equal(g.outcome, 'pass', JSON.stringify(g.bad));
  assert.equal(g.records.handover.sha, handSha);

  // Your commit after it: no trailer, and the push passes (only the secret scan).
  f.commit('notes.txt', 'by hand\n', 'by hand');
  let p = f.push(f.branch);
  assert.equal(p.code, 0, p.err);
  assert.match(p.err, /PMT-31: handed over to you at [0-9a-f]{12}: beyond it only the secret scan applies/);
  // A merge commit of yours is fine too, beyond the handover.
  // The secret scan still runs.
  const mine = f.git('rev-parse', 'HEAD');
  f.commit('keys.txt', `aws = "${AWS}"\n`, 'oops');
  p = f.push(f.branch);
  assert.notEqual(p.code, 0);
  assert.match(p.err, /blocked \(secret\)/);
  assert.ok(!p.err.includes(AWS));
  f.git('reset', '-q', '--hard', mine);

  // A forged record: edited after its commit.
  const path = handoverPath('PMT-31');
  const text = readFileSync(join(f.root, path), 'utf8');
  writeFileSync(join(f.root, path), text.replace(/"handed_at": "[^"]+"/, '"handed_at": "2020-01-01T00:00:00.000Z"'));
  // (the pre-commit hook refuses it: a record whose signature doesn't verify; skipped here.)
  f.git('commit', '-qam', 'edited\n\nMirai-Ticket: PMT-31', '--no-verify');
  const pre = (sha) => prePushCheck({ cwd: f.root, env: f.env, remote: 'origin', updates: [{ localRef: `refs/heads/${f.branch}`, localSha: sha, remoteRef: `refs/heads/${f.branch}`, remoteSha: '0'.repeat(40) }], checkHooks: false }).refs[0];
  let ref = pre(f.git('rev-parse', 'HEAD'));
  assert.equal(ref.outcome, 'bad-record', ref.why);
  assert.match(ref.why, /signature does not match|isn't the one its commit added/);
  assert.equal(f.check('HEAD').outcome, 'bad-record');
  f.git('reset', '-q', '--hard', mine);

  // A moved record: the same signed bytes, committed somewhere else (not right after at_sha).
  f.git('checkout', '-q', '-b', 'moved', at);
  f.commit('app/extra.txt', 'x\n', 'x\n\nMirai-Ticket: PMT-31');
  writeFileSync(join(f.root, path), text);
  f.git('add', '-A');
  f.git('commit', '-qm', 'handover\n\nMirai-Ticket: PMT-31');
  f.commit('notes.txt', 'by hand\n', 'by hand');
  ref = prePushCheck({ cwd: f.root, env: f.env, remote: 'origin', updates: [{ localRef: 'refs/heads/moved', localSha: f.git('rev-parse', 'HEAD'), remoteRef: `refs/heads/${f.branch}`, remoteSha: '0'.repeat(40) }], checkHooks: false }).refs[0];
  assert.equal(ref.outcome, 'bad-record', ref.why);
  assert.match(ref.why, /was moved/);
  assert.equal(f.check('HEAD').outcome, 'bad-record');
  // A handover record on a branch MIRAI never handed over (another branch name): refused too.
  f.git('checkout', '-q', '-b', 'copy', mine);
  ref = prePushCheck({ cwd: f.root, env: f.env, remote: 'origin', updates: [{ localRef: 'refs/heads/copy', localSha: mine, remoteRef: 'refs/heads/copy', remoteSha: '0'.repeat(40) }], checkHooks: false }).refs[0];
  assert.equal(ref.outcome, 'bad-record', ref.why);
  assert.match(ref.why, /is for /);
  f.git('checkout', '-q', f.branch);
  // Building on it is refused while it's yours.
  assert.equal(existsSync(join(f.root, ownerCommitsPath('PMT-31'))), false);
});

launchTest('46 T6: handback --rex-only: your range signed, registered again; the reviewer, proofs and the push as any ticket; commits after the record need the trailer again', async () => {
  const f = await setUp();
  let r = await f.cmd(['handover', 'PMT-31'], ['', 'PMT-31']);
  assert.equal(r.code, EXIT.OK, `${r.out}${r.err}`);
  const handSha = f.git('rev-parse', 'HEAD');
  // A flag is needed, one of the two.
  r = await f.cmd(['handback', 'PMT-31'], []);
  assert.equal(r.code, EXIT.USAGE);
  r = await f.cmd(['handback', 'PMT-31', '--kai', '--rex-only'], []);
  assert.equal(r.code, EXIT.USAGE);
  // You finish it by hand and push.
  const c1 = f.commit('app/Team.php', `${readFileSync(join(f.root, 'app/Team.php'), 'utf8')}// by hand\n`, 'finish by hand');
  assert.equal(f.push(f.branch).code, 0);
  r = await f.cmd(['handback', 'PMT-31', '--rex-only'], ['all done', 'PMT-31']);
  assert.equal(r.code, EXIT.OK, `${r.out}${r.err}`);
  assert.match(r.out, new RegExp(`${c1.slice(0, 12)} finish by hand`));
  assert.match(r.out, /taken back: PMT-31 is in-review/);
  assert.equal(f.state(), 'in-review');
  const recSha = f.git('rev-parse', 'HEAD');
  assert.equal(f.git('rev-parse', 'HEAD^'), c1);
  const store = f.store;
  const hand = handoverAt({ root: store.checkout, env: store.gitEnv, ticket: 'PMT-31', head: 'HEAD', keys: keysOf(store), repoId: store.repoId });
  const own = ownerCommitsAt({ root: store.checkout, env: store.gitEnv, ticket: 'PMT-31', head: 'HEAD', keys: keysOf(store), repoId: store.repoId, handover: hand });
  assert.equal(own.ok, true, own.reason);
  assert.deepEqual([...own.commits], [c1]);
  assert.equal(own.record.handover_sha, handSha);
  assert.equal(lookupBranch(store, f.branch).length, 1, 'registered again');
  const line = f.events().filter((e) => e.type === 'ticket_handed_back').at(-1);
  assert.deepEqual({ by: line.by, mode: line.mode, commits: line.commits, acs: line.acs, head_sha: line.head_sha, record_sha: line.record_sha, note: line.note }, { by: 'human', mode: 'rex-only', commits: 1, acs: [], head_sha: c1, record_sha: recSha, note: 'all done' });
  assert.ok(line.signature);
  // The gate check reads both records; the proofs are for older code now.
  assert.equal(f.check('HEAD').outcome, 'stale');
  // The reviewer reviews the whole branch, your commit in it; the proofs; then the push passes.
  const rex = claudeWith([{ verdict: 'pass', findings: [] }]);
  const rv = await runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: watch(rex) });
  assert.equal(rv.outcome, 'pass', rv.why);
  const rec = await f.record();
  assert.equal(rec.outcome, 'recorded', rec.why);
  let p = f.push(f.branch);
  assert.equal(p.code, 0, p.err);
  assert.match(p.err, /PMT-31: the review, gate and qa proofs match/);
  // A commit after the record without the trailer: a mix again.
  f.commit('later.txt', 'later\n', 'later by hand');
  p = f.push(f.branch);
  assert.notEqual(p.code, 0);
  assert.match(p.err, /blocked \(trailer-mix\)/);
});

launchTest('46 T6: handback --kai: the ticked ACs in the developer\'s input and the reviewer\'s instruction; a secret, a protected path, a failing test each stop it', async () => {
  const f = await setUp();
  let r = await f.cmd(['handover', 'PMT-31'], ['', 'PMT-31']);
  assert.equal(r.code, EXIT.OK, `${r.out}${r.err}`);
  const handSha = f.git('rev-parse', 'HEAD');
  const stopped = async (why, extra = {}) => {
    const res = await f.cmd(['handback', 'PMT-31', '--kai'], ['1', '', 'PMT-31'], extra);
    assert.equal(res.code, EXIT.BLOCKED, `${res.out}${res.err}`);
    assert.match(res.err, why);
    assert.equal(f.state(), 'taken-over');
    assert.equal(existsSync(join(f.root, ownerCommitsPath('PMT-31'))), false, 'nothing written');
    f.git('reset', '-q', '--hard', handSha);
  };
  // A secret in your commits.
  f.commit('keys.txt', `aws = "${AWS}"\n`, 'oops');
  await stopped(/a secret \(aws-access-key\) in keys\.txt/);
  // A protected path.
  f.commit('CLAUDE.md', '# rules\n', 'instructions');
  await stopped(/protected paths \(CLAUDE\.md in [0-9a-f]{12}\)/);
  // A failing test against the baseline.
  f.commit('app/Team.php', `${readFileSync(join(f.root, 'app/Team.php'), 'utf8')}// broken\n`, 'breaks a test');
  await stopped(/tests at your head aren't green/, { testRun: failing });
  // A change to MIRAI's records.
  // (its pre-commit hook refuses that file: you'd have to skip it.)
  f.commit('.mirai/records/PMT-31/extra.json', '{}\n', 'records', '--no-verify');
  await stopped(/MIRAI's records or keys/);

  // AC-1 by hand; taken back for the developer, with a note.
  const c1 = f.commit('app/Team.php', `${readFileSync(join(f.root, 'app/Team.php'), 'utf8')}// AC-1 by hand\n`, 'AC-1 by hand');
  r = await f.cmd(['handback', 'PMT-31', '--kai'], ['1', 'members stay; the redirect is left', 'PMT-31']);
  assert.equal(r.code, EXIT.OK, `${r.out}${r.err}`);
  assert.match(r.out, /1\. AC-PMT-31\.1\n {2}2\. AC-PMT-31\.2/);
  assert.equal(f.state(), 'in-progress');
  const line = f.events().filter((e) => e.type === 'ticket_handed_back').at(-1);
  assert.deepEqual([line.mode, line.acs, line.head_sha], ['kai', ['AC-PMT-31.1'], c1]);
  // The developer's input: the plan with your AC marked done, your commits, your note.
  const [work] = ownerWorkInputs(f.events(), 'PMT-31');
  assert.match(work.text, new RegExp(`- AC-PMT-31\\.1: done by the owner, commits ${handSha.slice(0, 12)}\\.\\.${c1.slice(0, 12)}`));
  assert.match(work.text, /members stay; the redirect is left/);
  assert.match(work.text, /raises a blocking finding/);
  const pre = preflight({ cwd: f.root, env: f.env, store: f.store, ticket: 'PMT-31', unattended: false });
  assert.equal(pre.given.inputs['owner-work.md'], work.text);
  assert.match(buildPrompt({ ticket: 'PMT-31', branch: f.branch, ownerWork: true }), /owner-work\.md lists the acceptance criteria/);
  assert.match(reviewPrompt({ ticket: 'PMT-31', round: 1, ownerWork: true }), /raise a blocking finding \(basis: that AC\) for each AC marked done that the owner's commits don't cover/);
  assert.doesNotMatch(reviewPrompt({ ticket: 'PMT-31', round: 1 }), /owner-work/);
  // The developer builds on the branch: your signed commits aren't foreign to it.
  const kai = claudeWith([done], ['printf "// the redirect\\n" >> app/Team.php']);
  const b = await runBuild({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: watch(kai), testRun: passing });
  assert.equal(b.outcome, 'handed-over', b.why);
});

// K-1 (Jet 2026-11-29, "C"): a protected path in your commits still refuses, naming the commits
// and the paths, unless you sign that path as yours by name; only the named paths pass, and they
// are kept in the signed record and the journal line. Never accepted silently.
launchTest('46 K-1: handback --accept-protected: the refusal names commits and paths; only the named paths pass; kept in the record and the journal', async () => {
  const f = await setUp();
  let r = await f.cmd(['handover', 'PMT-31'], ['', 'PMT-31']);
  assert.equal(r.code, EXIT.OK, `${r.out}${r.err}`);
  const handSha = f.git('rev-parse', 'HEAD');
  const c1 = f.commit('CLAUDE.md', '# rules\n', 'instructions');
  const c2 = f.commit('AGENTS.md', '# agents\n', 'agents');
  const notWritten = () => {
    assert.equal(f.state(), 'taken-over');
    assert.equal(existsSync(join(f.root, ownerCommitsPath('PMT-31'))), false, 'nothing written');
    assert.equal(f.git('rev-parse', 'HEAD'), c2);
  };
  // No flag: refused, each path with the commit that changes it, and the flag in the hint.
  r = await f.cmd(['handback', 'PMT-31', '--rex-only'], ['', 'PMT-31']);
  assert.equal(r.code, EXIT.BLOCKED, `${r.out}${r.err}`);
  assert.match(r.err, new RegExp(`protected paths \\(AGENTS\\.md in ${c2.slice(0, 12)}; CLAUDE\\.md in ${c1.slice(0, 12)}\\)`));
  assert.match(r.err, /--accept-protected AGENTS\.md,CLAUDE\.md/);
  notWritten();
  // One of the two named: the other still refuses.
  r = await f.cmd(['handback', 'PMT-31', '--rex-only', '--accept-protected', 'CLAUDE.md'], ['', 'PMT-31']);
  assert.equal(r.code, EXIT.BLOCKED, `${r.out}${r.err}`);
  assert.match(r.err, new RegExp(`protected paths \\(AGENTS\\.md in ${c2.slice(0, 12)}\\)`));
  assert.doesNotMatch(r.err, /CLAUDE\.md in/);
  notWritten();
  // A path your commits don't change as a protected path: refused, nothing accepted.
  r = await f.cmd(['handback', 'PMT-31', '--rex-only', '--accept-protected', 'CLAUDE.md,AGENTS.md,app/Team.php'], ['', 'PMT-31']);
  assert.equal(r.code, EXIT.USAGE, `${r.out}${r.err}`);
  assert.match(r.err, /names a path your commits don't change as protected paths \(app\/Team\.php\)/);
  notWritten();
  // Not a path in the repo: refused before anything.
  r = await f.cmd(['handback', 'PMT-31', '--rex-only', '--accept-protected', '../etc/passwd'], ['', 'PMT-31']);
  assert.equal(r.code, EXIT.USAGE, `${r.out}${r.err}`);
  notWritten();
  // Both named (repeated and comma-separated alike): shown before the key, signed, kept.
  r = await f.cmd(['handback', 'PMT-31', '--rex-only', '--accept-protected', 'CLAUDE.md', '--accept-protected', 'AGENTS.md,CLAUDE.md'], ['', 'PMT-31']);
  assert.equal(r.code, EXIT.OK, `${r.out}${r.err}`);
  assert.match(r.out, /protected paths you sign as yours \(--accept-protected\)/);
  assert.match(r.out, new RegExp(` {2}AGENTS\\.md in ${c2.slice(0, 12)}\\n {2}CLAUDE\\.md in ${c1.slice(0, 12)}\\n`));
  assert.ok(r.out.indexOf('protected paths you sign as yours') < r.out.indexOf('taken back:'));
  const store = f.store;
  const hand = handoverAt({ root: store.checkout, env: store.gitEnv, ticket: 'PMT-31', head: 'HEAD', keys: keysOf(store), repoId: store.repoId });
  const own = ownerCommitsAt({ root: store.checkout, env: store.gitEnv, ticket: 'PMT-31', head: 'HEAD', keys: keysOf(store), repoId: store.repoId, handover: hand });
  assert.equal(own.ok, true, own.reason);
  assert.deepEqual(own.record.accepted_protected, ['AGENTS.md', 'CLAUDE.md']);
  assert.equal(own.record.handover_sha, handSha);
  const line = f.events().filter((e) => e.type === 'ticket_handed_back').at(-1);
  assert.deepEqual(line.accepted_protected, ['AGENTS.md', 'CLAUDE.md']);
  assert.ok(line.signature);
  assert.equal(f.state(), 'in-review');
});

test('46 K-1: accepted_protected in the record and the journal line: a list of paths, each once, or absent', () => {
  const base = { type: 'ticket_handed_back', by: 'human', ticket: 'T-1', branch: 'mirai/T-1', mode: 'rex-only', handover_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), record_sha: 'c'.repeat(40), commits: 1, acs: [], record_hash: `sha256:${'d'.repeat(64)}` };
  assert.doesNotThrow(() => checkEvent(base));
  assert.doesNotThrow(() => checkEvent({ ...base, accepted_protected: ['CLAUDE.md', '.github/workflows/ci.yml'] }));
  assert.throws(() => checkEvent({ ...base, accepted_protected: [] }), /1 to 100 paths/);
  assert.throws(() => checkEvent({ ...base, accepted_protected: ['CLAUDE.md', 'CLAUDE.md'] }), /each path once/);
  assert.throws(() => checkEvent({ ...base, accepted_protected: ['../x'] }), /accepted_protected/);
  assert.throws(() => checkEvent({ ...base, accepted_protected: ['/etc/x'] }), /accepted_protected/);
  assert.equal(acceptedPaths(undefined).length, 0);
  assert.deepEqual(acceptedPaths(['a.md,b.md', ' a.md ', 'c/d.yml']), ['a.md', 'b.md', 'c/d.yml']);
  assert.throws(() => acceptedPaths(['a/../../b']), /paths in the repo/);
});
