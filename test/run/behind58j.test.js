import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';

import { yourBranch } from '../../src/agent/plan-checkout.js';
import { main } from '../../src/cli/main.js';
import { mergeEpic } from '../../src/epic/merge.js';
import { init } from '../../src/install/init.js';
import { mergeTicket } from '../../src/review/merge.js';
import { catchUp } from '../../src/run/checkout.js';
import { startBaseline } from '../../src/run/drive.js';
import { acquireRunLock } from '../../src/store/global.js';
import { queueStartCheck } from '../../src/run/unattended.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { landCheckout } from '../../src/store/connectors/lone.js';
import { switchBranch } from '../../src/store/git.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { startRun, writeRunState } from '../../src/store/run.js';
import { snapshot } from '../../src/trust/snapshot.js';
import { gitIn, tempDir } from '../tests/run-fixture.js';

// Unit 58j (the trial's find): MIRAI merged the documents on the host, the local integration branch
// stayed behind, and the next `mirai run <epic>` refused with "pull them".

// `main` here, and origin's one commit further, already fetched.
function behind() {
  const [root, home, bare] = [join(tempDir('behind58j'), 'r'), tempDir('home58j'), join(tempDir('host58j'), 'app.git')];
  mkdirSync(root);
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', '-b', 'main', bare]);
  const f = { root, git: gitIn(root, home), env: { PATH: '/usr/bin:/bin', HOME: home } };
  f.git('init', '-q', '-b', 'main');
  f.git('remote', 'add', 'origin', bare);
  f.git('commit', '-q', '--allow-empty', '-m', 'first');
  init({ cwd: root, env: f.env, branch: 'main' });
  const key = createKeyPair(f.env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'mirai');
  f.git('switch', '-q', '-c', 'their-merge');
  writeFileSync(join(f.root, 'merged.md'), 'x\n');
  f.git('add', 'merged.md');
  f.git('commit', '-qm', 'merged on the host');
  f.git('push', '-q', 'origin', 'their-merge:main');
  f.git('fetch', '-q', 'origin');
  f.git('switch', '-q', 'main');
  const x = { ...f, io: { cwd: f.root, env: f.env }, store: openStore({ cwd: f.root, env: f.env }) };
  x.at = (ref) => f.git('rev-parse', ref).trim();
  x.go = () => catchUp({ store: x.store, env: f.env })[0] ?? null;
  assert.throws(() => snapshot(x.io), /differ/, 'the refusal it is for');
  return x;
}

test('58j: behind and not checked out: the branch goes forward, your checkout stays as it is, also with changes in it', () => {
  const f = behind();
  f.git('switch', '-q', '-c', 'tickets-x');
  writeFileSync(join(f.root, 'mine.txt'), 'x\n');
  assert.equal(f.go(), 'brought main up to date (1 new commit)');
  assert.equal(f.at('main'), f.at('origin/main'));
  assert.equal(f.git('branch', '--show-current').trim(), 'tickets-x');
  assert.equal(existsSync(join(f.root, 'merged.md')), false);
  assert.match(f.git('status', '--porcelain'), /mine\.txt/);
  assert.doesNotThrow(() => snapshot(f.io));
  assert.equal(f.go(), null, 'nothing more to do');
});

test('58j: another run going: nothing moves; one that waits here is no reason to stay behind', () => {
  const f = behind();
  const was = f.at('main');
  startRun(f.store, { runId: 'r-20261225-010203-abcd', preset: 'autonomous', queue: { names: ['SAMPLE-50'] } });
  const lock = acquireRunLock(f.store, 'r-20261225-010203-abcd', f.env);
  try {
    assert.equal(f.go(), null);
    assert.equal(f.at('main'), was);
    writeRunState(f.store, 'waiting');
    assert.match(f.go(), /up to date/);
  } finally {
    lock.release();
  }
});

test('58j: behind and checked out: mirai run brings the files too, with a clean tree; with changes it says what to do and moves nothing', async () => {
  const f = behind();
  const was = f.at('main');
  writeFileSync(join(f.root, 'mine.txt'), 'x\n');
  const run = async () => {
    let out = '';
    const stdin = Readable.from([]);
    stdin.isTTY = true;
    const write = (s) => (out += s);
    await main(['run', 'SAMPLE-50'], { stdin, stdout: { isTTY: true, write }, stderr: { write }, env: f.env, cwd: f.root });
    return out;
  };
  assert.match(await run(), /main is 1 commit behind origin\/main, and MIRAI brings it up to date only with a clean work tree; 1 uncommitted change: untracked: mine\.txt\ncommit or stash them, then run it again/);
  assert.equal(f.at('main'), was);
  f.git('stash', '-q', '-u');
  const out = await run();
  assert.match(out, /^note: brought main up to date \(1 new commit\)$/m);
  assert.doesNotMatch(out, /pull/);
  assert.equal(f.at('HEAD'), f.at('origin/main'));
  assert.ok(existsSync(join(f.root, 'merged.md')));
  assert.equal(f.git('status', '--porcelain'), '');
  assert.equal(f.git('rev-list', '--merges', '--count', 'main').trim(), '0');
});

test('58j: both moved on, commits of your own, or checked out in another work tree: nothing moves, and the refusal stands', () => {
  const f = behind();
  f.git('commit', '-q', '--allow-empty', '-m', 'mine');
  const mine = f.at('main');
  assert.equal(f.go(), null);
  assert.equal(f.at('main'), mine);
  assert.throws(() => snapshot(f.io), (e) => /have both moved on: bring them together first/.test(e.hint));
  const g = behind();
  const was = g.at('main');
  g.git('switch', '-q', '-c', 'tickets-x');
  g.git('worktree', 'add', '-q', join(tempDir('other58j'), 'w'), 'main');
  assert.equal(g.go(), null);
  assert.equal(g.at('main'), was);
  assert.throws(() => snapshot(g.io), (e) => /pull them/.test(e.hint));
});

test('58j: the baseline of an unattended start, from another branch: recorded at main\'s commit, and back; growth, an incomplete one or a dirty tree: no start, with the way on', async () => {
  const f = behind();
  f.git('switch', '-q', '-c', 'docs-x');
  f.go();
  const at = [];
  const go = (recordBaseline) => startBaseline({ ...f.io, store: f.store, steps: { recordBaseline: async (o) => {
    at.push([f.at('HEAD'), o.commit, o.refuseGrowth]);
    return recordBaseline();
  } } });
  const back = () => assert.equal(f.git('branch', '--show-current').trim(), 'docs-x');
  await go(() => ({ baseline: { complete: true } }));
  assert.deepEqual(at, [[f.at('main'), f.at('main'), true]]);
  back();
  const bad = await go(() => ({ baseline: { complete: false } }));
  assert.equal(bad.why, 'the baseline of main is incomplete');
  assert.equal(bad.next, 'mirai baseline show, then mirai baseline (on main: git switch main first)');
  const check = queueStartCheck({ plan: { unapproved: [], epic: false, autonomy: { on: false, why: 'off' } }, night: (o) => o.beforeSmoke(), ready: () => true });
  await assert.rejects(check({ store: f.store, ...f.io, beforeSmoke: async () => bad }), (e) => e.code === 'unattended-preflight' && e.message === "the unattended run didn't start: the baseline of main is incomplete" && e.hint === bad.next);
  back();
  assert.match((await go(() => { throw Object.assign(new Error('1 new known failure'), { hint: 'record it yourself' }); })).why, /1 new known failure/);
  back();
  writeFileSync(join(f.root, 'mine.txt'), 'x\n');
  await assert.rejects(go(() => assert.fail('nothing runs')), (e) => e.code === 'dirty-tree');
  back();
  assert.ok(existsSync(join(f.root, 'mine.txt')));
});

// Run as a child: the start is killed while it records.
const KILLED = `
const { startBaseline } = await import(process.argv[1]);
const { openStore } = await import(process.argv[2]);
const [cwd, HOME] = process.argv.slice(3);
const env = { PATH: '/usr/bin:/bin', HOME };
await startBaseline({ cwd, env, store: openStore({ cwd, env }), steps: { recordBaseline: () => process.kill(process.pid, 'SIGKILL') } });
`;
const killedStart = (f) => spawnSync(process.execPath, ['--input-type=module', '-e', KILLED, ...['drive.js', '../store/home.js'].map((p) => new URL(`../../src/run/${p}`, import.meta.url).href), f.root, f.env.HOME], { env: { PATH: process.env.PATH, HOME: f.env.HOME }, encoding: 'utf8' });

test('58j: a start killed while it records its baseline: the next start is back on your branch; a commit made meanwhile is never lost', () => {
  const f = behind();
  f.git('switch', '-q', '-c', 'docs-x');
  f.go();
  assert.equal(killedStart(f).signal, 'SIGKILL');
  assert.equal(f.git('branch', '--show-current').trim(), '', 'on no branch, so no command commits there');
  assert.equal(f.git('for-each-ref', 'refs/heads/mirai/'), '');
  assert.equal(f.go(), null);
  assert.equal(f.git('branch', '--show-current').trim(), 'docs-x');
  killedStart(f);
  const refusal = (e) => e.code === 'no-branch' && /git switch docs-x/.test(e.hint);
  assert.throws(() => yourBranch(f.store), refusal);
  f.git('commit', '-q', '--allow-empty', '-m', 'yours');
  assert.throws(() => yourBranch(f.store), (e) => refusal(e) && /keep them first: git switch -c <name>/.test(e.hint));
  const yours = f.at('HEAD');
  assert.throws(f.go, (e) => e.code === 'wrong-branch' && /git switch -c <name>/.test(e.hint));
  assert.equal(f.at('HEAD'), yours, 'nothing moved');
  f.git('switch', '-q', '-c', 'kept');
  assert.equal(f.go(), null);
  assert.equal(f.git('branch', '--show-current').trim(), 'kept');
});

test('58j: from a detached HEAD the start comes back to that very commit', async () => {
  const f = behind();
  f.go();
  const at = f.at('HEAD~1');
  f.git('switch', '-q', '--detach', at);
  assert.equal(await startBaseline({ ...f.io, store: f.store, steps: { recordBaseline: async () => ({ baseline: { complete: true } }) } }), null);
  assert.equal(f.at('HEAD'), at);
  assert.equal(f.git('branch', '--show-current').trim(), '');
});

test('58j: a queue\'s start that can\'t reach the host says so, and goes on with the local refs', () => {
  const f = behind();
  const notes = catchUp({ ...f.io, store: f.store, fetch: true, hostOf: () => { throw new Error('no route to host'); } });
  assert.deepEqual(notes, ["couldn't reach the host (no route to host): using the local refs", 'brought main up to date (1 new commit)']);
});

test('58j: a start that records its baseline keeps the checkout, whatever the last run\'s state says', () => {
  const f = behind();
  f.git('switch', '-q', '-c', 'docs-x');
  startRun(f.store, { runId: 'r-20261225-010203-abcd', preset: 'autonomous', queue: { names: ['SAMPLE-50'] } });
  writeRunState(f.store, 'waiting');
  f.go();
  assert.equal(killedStart(f).signal, 'SIGKILL');
  const lock = acquireRunLock(f.store, 'r-20261225-020203-abcd', f.env, { starting: true });
  try {
    f.go();
    assert.equal(f.git('branch', '--show-current').trim(), '', 'not moved under it');
  } finally {
    lock.release();
  }
  f.go();
  assert.equal(f.git('branch', '--show-current').trim(), 'docs-x');
});

test('58j: a file of yours that git ignores is never overwritten by a switch or by going forward; the refusal names it', async () => {
  const f = behind();
  f.git('switch', '-q', 'their-merge');
  writeFileSync(join(f.root, '.env.mine'), 'theirs\n');
  f.git('add', '-f', '.env.mine');
  f.git('commit', '-qm', 'tracked there');
  f.git('push', '-q', 'origin', 'their-merge:main');
  f.git('fetch', '-q', 'origin');
  f.git('switch', '-q', 'main');
  writeFileSync(join(f.root, '.git', 'info', 'exclude'), '.env.mine\n');
  const mine = join(f.root, '.env.mine');
  writeFileSync(mine, 'my values\n');
  const refused = (e) => /it would overwrite \.env\.mine/.test(e.message) && /^move that file out of the project/.test(e.hint);
  assert.throws(f.go, refused, 'main checked out');
  f.git('switch', '-q', '-c', 'docs-x');
  f.go();
  await assert.rejects(startBaseline({ ...f.io, store: f.store, steps: { recordBaseline: () => assert.fail('nothing runs') } }), refused);
  assert.throws(() => switchBranch(f.root, 'main', null, f.store.gitEnv), refused);
  assert.equal(readFileSync(mine, 'utf8'), 'my values\n');
  assert.equal(f.git('branch', '--show-current').trim(), 'docs-x');
});

test('58j: the update after a merge doesn\'t overwrite it either: the merge is recorded, and a note names the file', () => {
  for (const kind of ['ticket', 'epic', 'docs']) {
    const f = behind();
    writeFileSync(join(f.root, '.git', 'info', 'exclude'), 'merged.md\n');
    writeFileSync(join(f.root, 'merged.md'), 'my values\n');
    const [store, was, head] = [f.store, f.at('main'), f.at('origin/main')];
    const signer = loadSigner(f.env, store);
    const host = { pushUrl: f.git('remote', 'get-url', 'origin').trim(), mergeMr: () => ({ mergeSha: head }), deleteBranch: () => {} };
    const notes = {
      ticket: () => mergeTicket({ ...f.io, ticket: 'SAMPLE-1', signer, checks: { store, host, facts: { number: 1 }, head, branch: null, codeHash: `sha256:${'a'.repeat(64)}`, integration: 'main' } }).notes,
      epic: () => mergeEpic({ signer, checks: { store, host, epic: 'SAMPLE-9', problems: [], unreviewed: [], rows: [{ key: 'SAMPLE-1', head }], tip: head, mr: { number: 1 }, trust: { branch: 'main' }, branch: 'epic/x' } }).notes,
      docs: () => landCheckout({ store, host, integration: 'main' }),
    }[kind]();
    assert.match(notes.join(), /it would overwrite merged\.md \(move it away first\)/, kind);
    assert.equal(readFileSync(join(f.root, 'merged.md'), 'utf8'), 'my values\n');
    assert.equal(f.at('main'), was);
    const done = readJournal(store).events.map((e) => e.type);
    assert.deepEqual(done.filter((t) => /merged/.test(t)), { ticket: ['mr_merged'], epic: ['mr_merged', 'epic_merged'], docs: [] }[kind]);
  }
});
