import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { main } from '../../src/cli/main.js';
import { PACKAGE_ROOT } from '../../src/install/parts.js';
import { frameworkProblem } from '../../src/cli/commands/ci.js';
import { trustedAt } from '../../src/ci/base.js';
import { ciRepo } from '../helpers/ci.js';

// Unit 54 (54-2): `mirai ci verify`: exit 0 green, 1 red, 2 a usage or setup error; one line per
// finding; --json; the annotation lines each host's reader takes; refuses to run when the running
// framework copy isn't the one the base's lock lists.

const sink = () => {
  let text = '';
  return { write: (s) => { text += s; }, get text() { return text; } };
};
async function cli(f, args, extra = {}) {
  const stdout = sink();
  const stderr = sink();
  const code = await main(['ci', 'verify', ...args], { stdin: null, stdout, stderr, env: Object.freeze({ ...f.env }), cwd: f.root, ...extra });
  return { code, out: stdout.text, err: stderr.text };
}
const argsFor = (f, head, { branch = null, target = 'main' } = {}) => ['--base', f.sha('main'), '--target', `${target}:${f.sha(target)}`, '--head', `${branch ? `${branch}:` : ''}${head}`];

test('54-2: a green ticket MR exits 0 with its line; --json gives the result; --annotate github adds the result notice', async () => {
  const f = ciRepo();
  const t = f.ticket('BKT-1');
  const g = await cli(f, argsFor(f, t.head, { branch: t.branch }));
  assert.equal(g.code, 0, g.out + g.err);
  assert.match(g.out, /^mirai-verify: green \(ticket\)/);
  assert.match(g.out, /BKT-1: /);
  const j = await cli(f, [...argsFor(f, t.head, { branch: t.branch }), '--json']);
  const r = JSON.parse(j.out);
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'ticket');
  assert.equal(r.head, t.head);
  const a = await cli(f, [...argsFor(f, t.head, { branch: t.branch }), '--annotate', 'github']);
  assert.match(a.out, /^::notice title=mirai-verify result::\{"base":"[0-9a-f]{40}","head":"[0-9a-f]{40}","verifier":"[^"]+"\}$/m);
  assert.doesNotMatch(a.out, /mirai-verify red/);
});

test('54-2: a red MR exits 1, one line per finding with its rule; --annotate gitlab prints the red line and the result line; a summary file gets the lines', async () => {
  const f = ciRepo();
  const head = f.plain('fix/x', { '.mirai/mirai.lock': '{}\n' });
  const summary = join(mkdtempSync(join(tmpdir(), 'mirai-sum-')), 'summary.md');
  writeFileSync(summary, '');
  const r = await cli(f, [...argsFor(f, head, { branch: 'fix/x' }), '--annotate', 'gitlab', '--summary', summary]);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^ {2}red mirai-files: /m);
  assert.match(r.out, /^mirai-verify: red mirai-files /m);
  assert.match(r.out, /^mirai-verify result: \{"base":/m);
  assert.match(readFileSync(summary, 'utf8'), /### mirai-verify: red/);
  const gh = await cli(f, [...argsFor(f, head, { branch: 'fix/x' }), '--annotate', 'github']);
  assert.match(gh.out, /^::error title=mirai-verify red::mirai-files /m);
});

test('54-2: usage errors exit 2: no --target, a short sha, an unknown --annotate', async () => {
  const f = ciRepo();
  assert.equal((await cli(f, ['--base', f.sha('main'), '--head', f.sha('main')])).code, 2);
  assert.equal((await cli(f, ['--base', 'abc', '--target', `main:${f.sha('main')}`, '--head', f.sha('main')])).code, 2);
  assert.equal((await cli(f, [...argsFor(f, f.sha('main')), '--annotate', 'bitbucket'])).code, 2);
});

test('54-2: a base with no lock, or a running MIRAI that isn\'t the lock\'s framework copy, exits 2 and judges nothing', async () => {
  const f = ciRepo();
  const t = f.ticket('BKT-1');
  // Another framework copy: one file changed.
  const other = mkdtempSync(join(tmpdir(), 'mirai-fw-'));
  cpSync(PACKAGE_ROOT, other, { recursive: true, filter: (s) => !/\/(node_modules|\.git|test|implementation|docs)(\/|$)/.test(s.slice(PACKAGE_ROOT.length - 1)) });
  writeFileSync(join(other, 'src/ci/verify.js'), `${readFileSync(join(other, 'src/ci/verify.js'), 'utf8')}\n// changed\n`);
  assert.match(frameworkProblem(trustedAt({ root: f.root, env: f.store.gitEnv, base: f.sha('main') }).lock, other), /src\/ci\/verify\.js/);
  const r = await cli(f, argsFor(f, t.head, { branch: t.branch }), { packageRoot: other });
  assert.equal(r.code, 2);
  assert.match(r.err, /isn't the framework copy the integration branch's lock lists/);
  assert.equal(r.out, '');
  const noLock = await cli(f, ['--base', f.sha('main~2'), '--target', `main:${f.sha('main')}`, '--head', t.head].map((x, i, a) => (a[i - 1] === '--base' ? f.git('rev-list', '--max-parents=0', 'main') : x)));
  assert.equal(noLock.code, 2);
  assert.match(noLock.err, /can't run/);
});
